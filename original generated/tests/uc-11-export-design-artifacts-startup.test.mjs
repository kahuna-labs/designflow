import assert from "node:assert/strict";
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { once } from "node:events";
import { createServer as createTcpServer } from "node:net";
import test from "node:test";
import { createServer as createViteServer } from "vite";

import sharp from "sharp";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

function deferred() {
  let resolve;
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function frame(layerId, name, siblingOrder, x, width, height, color) {
  return {
    layerId,
    pageId: "uc11-page",
    parentLayerId: null,
    siblingOrder,
    name,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x, y: 0, rotationDegrees: 0 },
    kind: "frame",
    size: { width, height },
    background: { kind: "solid", enabled: true, color },
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: true,
    layout: { kind: "free" },
  };
}

function multipartFilePayload(filename, mediaType, bytes) {
  const boundary = "uc11-local-image-source";
  return {
    boundary,
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mediaType}\r\n\r\n`),
      Buffer.from(bytes),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

function makeDesign() {
  // Test-only geometry keeps the real worker busy with a nontrivial vector render.
  const renderAnchors = Array.from({ length: 6000 }, (_, index) => {
    const angle = (index / 6000) * Math.PI * 2;
    return {
      point: {
        x: 48 + Math.cos(angle) * 38,
        y: 32 + Math.sin(angle) * 24,
      },
      incomingHandle: null,
      outgoingHandle: null,
      type: "corner",
    };
  });

  return {
    pages: [{ pageId: "uc11-page", name: "Page 1", guides: [] }],
    layers: {
      "uc11-frame-a": frame(
        "uc11-frame-a",
        "Frame A",
        0,
        0,
        96,
        64,
        { red: 1, green: 0, blue: 0, alpha: 1 },
      ),
      "uc11-frame-b": frame(
        "uc11-frame-b",
        "Frame B",
        1,
        120,
        48,
        32,
        { red: 0, green: 0, blue: 1, alpha: 1 },
      ),
      "uc11-complex-path": {
        layerId: "uc11-complex-path",
        pageId: "uc11-page",
        parentLayerId: "uc11-frame-a",
        siblingOrder: 0,
        name: "Complex render detail",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 0, y: 0, rotationDegrees: 0 },
        kind: "vector-path",
        subpaths: [{ closed: true, anchors: renderAnchors }],
        appearance: {
          fill: {
            kind: "solid",
            enabled: true,
            color: { red: 0, green: 1, blue: 0, alpha: 1 },
          },
          stroke: null,
          shadow: null,
        },
      },
    },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  };
}

async function waitFor(predicate, description, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = predicate();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

test("UC-11 renders only owner-authorized saved exports and serves decodable artifacts (startup)", async () => {
  // Test-only setup compiles the production API and worker into a temporary ESM tree,
  // creates isolated accounts and a saved two-frame design, and pauses one real
  // authorization check so ownership can change deterministically between submit and render.
  // Account ownership, the HTTP export route, worker IPC, authorization producer and relay,
  // renderer, event coordinator, durable artifact store, and artifact route are production code.
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "uc11-export-startup-"));
  const buildRoot = path.join(temporaryRoot, "api-build");
  const previousStorageRoot = process.env.BACKEND_SOURCE_STORAGE_LOCATION;
  const storageRoot = path.join(temporaryRoot, "sources");
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = storageRoot;

  let app;
  let worker;
  let connection;
  let gateRelease;
  let workerAuthorizationSeen;
  const workerTimeline = [];
  const workerErrors = [];
  const observedAuthorizationCalls = [];
  let denialGateArmed = false;
  let denialGatePhase = 0;
  let authorizationErrorArmed = false;
  let authorizationErrorPhase = 0;
  let authorizationErrorSeen;

  try {
    execFileSync(
      path.join(repositoryRoot, "node_modules/.bin/tsc"),
      [
        "--project",
        path.join(repositoryRoot, "apps/api/tsconfig.json"),
        "--noEmit",
        "false",
        "--pretty",
        "false",
        "--rootDir",
        repositoryRoot,
        "--outDir",
        buildRoot,
      ],
      { cwd: repositoryRoot, stdio: "pipe", timeout: 120_000, maxBuffer: 8_000_000 },
    );
    await writeFile(path.join(buildRoot, "package.json"), '{"type":"module"}\n');
    await symlink(path.join(repositoryRoot, "node_modules"), path.join(buildRoot, "node_modules"), "dir");
    await cp(
      path.join(repositoryRoot, "packages/fonts"),
      path.join(buildRoot, "packages/fonts"),
      { recursive: true },
    );
    await cp(
      path.join(repositoryRoot, "apps/api/src/persistence"),
      path.join(buildRoot, "apps/api/src/persistence"),
      { recursive: true },
    );
    await cp(
      path.join(repositoryRoot, "apps/api/src/db/migrations"),
      path.join(buildRoot, "apps/api/src/db/migrations"),
      { recursive: true },
    );
    await cp(
      path.join(repositoryRoot, "apps/api/src/export-worker/export-worker.js"),
      path.join(buildRoot, "apps/api/src/export-worker/export-worker.js"),
    );

    const loadApi = (relativePath) =>
      import(pathToFileURL(path.join(buildRoot, relativePath)).href);
    const [
      { default: Fastify },
      { default: Database },
      { Worker },
      { SQLiteDatastore },
      { SqliteTransactionScope },
      { SqlitePersistenceCompositionHost },
      { AccountAuthenticationProducer },
      { AccountOwnedResourceAuthorizationProducer },
      { AccountRegistrationProcessor },
      { AccountSessionManagementProcessor },
      { ApplicationServerToBrowserAuthenticatedPrincipalRelay },
      { FastifySessionAuthenticationGuard },
      { FastifySessionCookieAdapter },
      { DesignDocumentOperationProcessor },
      { DocumentLibraryRetrievalProcessor },
      { SavedRevisionRetrievalProcessor },
      { ImageAssetProcessor },
      { ExportJobCoordinator },
      { ExportWorkerRenderResultHandler },
      { ApplicationServerWorkerMessageListener },
      { ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay },
      { ApplicationServerWorkerMessageRegistrationHost },
      { FastifyApiRouteHandlers },
      { FastifyCsrfOriginGuard },
      { FastifyErrorResponseMapper },
      { FastifyRouteRegistrationHost },
      { ReadinessEndpoint },
    ] = await Promise.all([
      import("fastify"),
      import("better-sqlite3"),
      import("node:worker_threads"),
      loadApi("apps/api/src/db/sqlite-datastore.js"),
      loadApi("apps/api/src/db/sqlite-transaction-scope.js"),
      loadApi("apps/api/src/db/sqlite-persistence-composition-host.js"),
      loadApi("apps/api/src/auth/account-authentication-producer.js"),
      loadApi("apps/api/src/auth/account-owned-resource-authorization-producer.js"),
      loadApi("apps/api/src/auth/account-registration-processor.js"),
      loadApi("apps/api/src/auth/account-session-management-processor.js"),
      loadApi("apps/api/src/auth/application-server-to-browser-authenticated-principal-relay.js"),
      loadApi("apps/api/src/auth/fastify-session-authentication-guard.js"),
      loadApi("apps/api/src/auth/fastify-session-cookie-adapter.js"),
      loadApi("apps/api/src/documents/design-document-operation-processor.js"),
      loadApi("apps/api/src/documents/document-library-retrieval-processor.js"),
      loadApi("apps/api/src/documents/saved-revision-retrieval-processor.js"),
      loadApi("apps/api/src/media/image-asset-processor.js"),
      loadApi("apps/api/src/exports/export-job-coordinator.js"),
      loadApi("apps/api/src/exports/export-worker-render-result-handler.js"),
      loadApi("apps/api/src/export-worker/application-server-worker-message-listener.js"),
      loadApi("apps/api/src/exports/application-server-to-export-worker-owned-resource-authorization-relay.js"),
      loadApi("apps/api/src/exports/application-server-worker-message-registration-host.js"),
      loadApi("apps/api/src/http/fastify-api-route-handlers.js"),
      loadApi("apps/api/src/http/fastify-csrf-origin-guard.js"),
      loadApi("apps/api/src/http/fastify-error-response-mapper.js"),
      loadApi("apps/api/src/http/fastify-route-registration-host.js"),
      loadApi("apps/api/src/http/readiness-endpoint.js"),
    ]);

    connection = new Database(":memory:");
    connection.pragma("foreign_keys = ON");
    connection.exec(await readFile(path.join(buildRoot, "apps/api/src/persistence/schema.sql"), "utf8"));
    const transactionScope = new SqliteTransactionScope(connection);
    const datastore = new SQLiteDatastore(connection, transactionScope);
    SqlitePersistenceCompositionHost.register_sqlite_participants(
      connection,
      datastore,
      transactionScope,
    );
    const authentication = new AccountAuthenticationProducer(datastore);
    const actualAuthorization = new AccountOwnedResourceAuthorizationProducer(
      datastore,
      authentication,
    );

    let gatedResourceId;
    const authorizationProducer = {
      AuthorizeAuthenticatedAccountOperation: actualAuthorization.AuthorizeAuthenticatedAccountOperation.bind(actualAuthorization),
      resolveAuthenticatedAccountId: actualAuthorization.resolveAuthenticatedAccountId.bind(actualAuthorization),
      async AuthorizeOwnedResourceOperation(evidence, resourceId, operationIdentifier) {
        observedAuthorizationCalls.push({ evidence, resourceId, operationIdentifier });
        if (authorizationErrorArmed && resourceId === documentId) {
          authorizationErrorPhase += 1;
          if (authorizationErrorPhase === 2) {
            authorizationErrorSeen.resolve();
            throw new Error("UC-11 authorization relay failure");
          }
        }
        if (denialGateArmed && resourceId === gatedResourceId) {
          denialGatePhase += 1;
          if (denialGatePhase === 2) {
            workerAuthorizationSeen.resolve();
            await gateRelease.promise;
          }
        }
        return actualAuthorization.AuthorizeOwnedResourceOperation(
          evidence,
          resourceId,
          operationIdentifier,
        );
      },
    };

    worker = new Worker(
      pathToFileURL(path.join(buildRoot, "apps/api/src/export-worker/export-worker.js")),
      { execArgv: [] },
    );
    worker.on("message", (message) => workerTimeline.push(message));
    worker.on("error", (error) => workerErrors.push(error.message));

    const coordinator = new ExportJobCoordinator(
      authorizationProducer,
      datastore,
      worker,
    );
    const resultHandler = new ExportWorkerRenderResultHandler(coordinator);
    const workerMessageListener = new ApplicationServerWorkerMessageListener(
      coordinator,
      resultHandler,
    );
    const authorizationRelay =
      new ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay(
        authorizationProducer,
      );
    new ApplicationServerWorkerMessageRegistrationHost().register_worker_message_participants(
      worker,
      workerMessageListener,
      authorizationRelay,
    );
    await once(worker, "online");

    const sessionCookieAdapter = new FastifySessionCookieAdapter();
    const documentProcessor = new DesignDocumentOperationProcessor(
      authorizationProducer,
      datastore,
      transactionScope,
    );
    const imageAssetProcessor = new ImageAssetProcessor(
      authorizationProducer,
      datastore,
      transactionScope,
    );
    app = Fastify();
    const handlers = new FastifyApiRouteHandlers(
      new AccountRegistrationProcessor(datastore, transactionScope),
      new AccountSessionManagementProcessor(authentication, datastore, transactionScope),
      new ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
      sessionCookieAdapter,
      documentProcessor,
      new DocumentLibraryRetrievalProcessor(authorizationProducer, datastore),
      new SavedRevisionRetrievalProcessor(authorizationProducer, datastore),
      coordinator,
      imageAssetProcessor,
      undefined,
      undefined,
      undefined,
      undefined,
    );
    const readiness = new ReadinessEndpoint({ isReady: () => true });
    new FastifyRouteRegistrationHost(app).register_fastify_participants(
      handlers,
      readiness,
      new FastifySessionAuthenticationGuard(authentication, sessionCookieAdapter),
      new FastifyCsrfOriginGuard(),
      sessionCookieAdapter,
      new FastifyErrorResponseMapper(),
    );
    const apiOrigin = await app.listen({ host: "127.0.0.1", port: 0 });
    const baseHeaders = {
      origin: apiOrigin,
      host: new URL(apiOrigin).host,
    };

    async function registerAndSignIn(email) {
      const registered = await app.inject({
        method: "POST",
        url: "/api/accounts",
        headers: baseHeaders,
        payload: { email, password: "uc11-export-test-password" },
      });
      assert.equal(registered.statusCode, 201, registered.body);
      const signedIn = await app.inject({
        method: "POST",
        url: "/api/auth/sign-in",
        headers: baseHeaders,
        payload: { email, password: "uc11-export-test-password" },
      });
      assert.equal(signedIn.statusCode, 204, signedIn.body);
      const setCookie = signedIn.headers["set-cookie"];
      assert.equal(typeof setCookie, "string");
      return {
        cookiePair: setCookie.split(";", 1)[0],
        headers: { ...baseHeaders, cookie: setCookie.split(";", 1)[0] },
      };
    }

    const owner = await registerAndSignIn("uc11-owner@example.test");
    const other = await registerAndSignIn("uc11-other@example.test");
    const ownerEvidence = owner.cookiePair.slice(owner.cookiePair.indexOf("=") + 1);
    const ownerAccount = await datastore.findAccountByNormalizedEmail("uc11-owner@example.test");
    const otherAccount = await datastore.findAccountByNormalizedEmail("uc11-other@example.test");
    assert.ok(ownerAccount && otherAccount);

    const createdResponse = await app.inject({
      method: "POST",
      url: "/api/documents",
      headers: owner.headers,
      payload: {
        kind: "save-as-new",
        name: "UC-11 export fixture",
        design: makeDesign(),
      },
    });
    assert.equal(createdResponse.statusCode, 201, createdResponse.body);
    const created = createdResponse.json();
    const documentId = created.documentId;

    const ownerDecision = await actualAuthorization.AuthorizeOwnedResourceOperation(
      ownerEvidence,
      documentId,
      "export_design",
    );
    const otherDecision = await actualAuthorization.AuthorizeOwnedResourceOperation(
      other.cookiePair.slice(other.cookiePair.indexOf("=") + 1),
      documentId,
      "export_design",
    );
    assert.equal(ownerDecision, "permitted");
    assert.equal(otherDecision, "denied");

    const imageBytes = await sharp({
      create: {
        width: 8,
        height: 8,
        channels: 4,
        background: { r: 20, g: 220, b: 40, alpha: 1 },
      },
    }).png().toBuffer();
    const multipart = multipartFilePayload("uc11-source.png", "image/png", imageBytes);
    const imageUpload = await app.inject({
      method: "POST",
      url: `/api/documents/${documentId}/assets/images`,
      headers: {
        ...owner.headers,
        "content-type": `multipart/form-data; boundary=${multipart.boundary}`,
      },
      payload: multipart.payload,
    });
    assert.equal(imageUpload.statusCode, 201, imageUpload.body);
    const imageSourceId = imageUpload.json().sourceId;

    const updatedDesign = structuredClone(created.design);
    updatedDesign.imageSourceIds = [imageSourceId];
    updatedDesign.layers["uc11-image"] = {
      layerId: "uc11-image",
      pageId: "uc11-page",
      parentLayerId: "uc11-frame-b",
      siblingOrder: 0,
      name: "Local source image",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 0, y: 0, rotationDegrees: 0 },
      kind: "image",
      sourceId: imageSourceId,
      size: { width: 24, height: 24 },
      fitting: "cover",
      cropSourceOffset: { x: 0, y: 0 },
      stroke: null,
      shadow: null,
    };
    updatedDesign.prototype.startFrameId = "uc11-frame-a";
    const savedResponse = await app.inject({
      method: "PATCH",
      url: `/api/documents/${documentId}/design`,
      headers: owner.headers,
      payload: { baseRevisionId: created.revisionId, design: updatedDesign },
    });
    assert.equal(savedResponse.statusCode, 200, savedResponse.body);
    const savedRevisionId = savedResponse.json().revisionId;
    assert.notEqual(savedRevisionId, created.revisionId);
    const capturedRevision = await datastore.findRevision(documentId, savedRevisionId);
    assert.equal(capturedRevision.design.prototype.startFrameId, "uc11-frame-a");
    assert.equal(capturedRevision.design.imageSourceIds[0], imageSourceId);

    async function requestExport(request, session = owner) {
      const response = await app.inject({
        method: "POST",
        url: "/api/exports",
        headers: session.headers,
        payload: request,
      });
      return response;
    }

    async function waitForStatus(operationId, terminal) {
      return waitFor(() => {
        const projection = coordinator.getOperationStatus(operationId);
        return projection !== null && (!terminal || ["succeeded", "failed"].includes(projection.status))
          ? projection
          : false;
      }, `export operation ${operationId} to become ${terminal ? "terminal" : "available"}`);
    }

    async function exportAndReadArtifact(request, expectedMimeType) {
      const acceptedResponse = await requestExport(request);
      assert.equal(acceptedResponse.statusCode, 202, acceptedResponse.body);
      const { exportOperationId } = acceptedResponse.json();
      let status;
      try {
        status = await waitForStatus(exportOperationId, true);
      } catch (error) {
        throw new Error(
          `${error.message} Current operation: ${JSON.stringify(coordinator.getOperationStatus(exportOperationId))}; worker messages: ${JSON.stringify(workerTimeline.filter((message) => message.exportOperationId === exportOperationId))}; worker errors: ${JSON.stringify(workerErrors)}`,
          { cause: error },
        );
      }
      assert.equal(status.status, "succeeded", JSON.stringify(status.terminalIssue));
      assert.equal(status.artifactAvailable, true);

      const eventResponse = await app.inject({
        method: "GET",
        url: `/api/exports/${exportOperationId}/events`,
        headers: owner.headers,
      });
      assert.equal(eventResponse.statusCode, 200, eventResponse.body);
      assert.match(eventResponse.headers["content-type"], /text\/event-stream/);
      assert.match(eventResponse.body, /event: terminal/);
      assert.match(eventResponse.body, /"status":"succeeded"/);

      const replayResponse = await app.inject({
        method: "GET",
        url: `/api/exports/${exportOperationId}/events`,
        headers: { ...owner.headers, "last-event-id": "0" },
      });
      assert.equal(replayResponse.statusCode, 200, replayResponse.body);
      const replayedIds = [...replayResponse.body.matchAll(/^id: (\d+)$/gm)].map((match) => Number(match[1]));
      assert.ok(replayedIds.length > 0, "The owner reconnect received no later export events.");
      assert.ok(replayedIds.every((sequence) => sequence > 0), "Replay included an event at or before Last-Event-ID.");
      assert.ok(replayedIds.includes(status.sequence), "Replay omitted the terminal event.");

      const artifactResponse = await app.inject({
        method: "GET",
        url: `/api/exports/${exportOperationId}/artifact`,
        headers: owner.headers,
      });
      assert.equal(artifactResponse.statusCode, 200, artifactResponse.body);
      assert.equal(artifactResponse.headers["content-type"], expectedMimeType);
      assert.match(artifactResponse.headers["content-disposition"], /attachment;/);
      return {
        operationId: exportOperationId,
        status,
        bytes: new Uint8Array(artifactResponse.rawPayload),
      };
    }

    const png = await exportAndReadArtifact(
      {
        documentId,
        revisionId: savedRevisionId,
        targets: [{ layerId: "uc11-frame-a" }],
        settings: { format: "png", scale: 2 },
        filename: "Frame A.png",
        mimeType: "image/png",
      },
      "image/png",
    );
    const completedPngProjection = coordinator.getOperationStatus(png.operationId);
    await workerMessageListener.onWorkerMessage({
      type: "progress",
      exportOperationId: png.operationId,
      sequence: completedPngProjection.sequence + 1,
      progressPercent: 95,
    });
    await workerMessageListener.onWorkerMessage({
      type: "progress",
      exportOperationId: png.operationId,
      sequence: Number.NaN,
      progressPercent: 50,
    });
    assert.deepEqual(coordinator.getOperationStatus(png.operationId), completedPngProjection);
    const pngMetadata = await sharp(png.bytes).metadata();
    assert.equal(pngMetadata.format, "png");
    assert.equal(pngMetadata.width, 192);
    assert.equal(pngMetadata.height, 128);
    const { data: pngPixels, info: pngInfo } = await sharp(png.bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const redPixelOffset = (8 * pngInfo.width + 8) * pngInfo.channels;
    assert.ok(pngPixels[redPixelOffset] > 230, "PNG did not preserve the saved red frame fill.");
    assert.ok(pngPixels[redPixelOffset + 1] < 20);
    assert.ok(pngPixels[redPixelOffset + 2] < 20);

    const svg = await exportAndReadArtifact(
      {
        documentId,
        revisionId: savedRevisionId,
        targets: [{ layerId: "uc11-frame-a" }, { layerId: "uc11-frame-b" }],
        settings: { format: "svg" },
        filename: "Two frames.svg",
        mimeType: "image/svg+xml",
      },
      "image/svg+xml",
    );
    const svgText = new TextDecoder().decode(svg.bytes);
    assert.match(svgText, /^<svg\b/);
    assert.match(svgText, /viewBox=/);
    assert.match(svgText, /rgba\(255,0,0,1\)/i);
    const svgMetadata = await sharp(svg.bytes).metadata();
    assert.equal(svgMetadata.format, "svg");
    assert.equal(svgMetadata.width, 168);
    assert.equal(svgMetadata.height, 64);

    const pdf = await exportAndReadArtifact(
      {
        documentId,
        revisionId: savedRevisionId,
        targets: [{ layerId: "uc11-frame-a" }, { layerId: "uc11-frame-b" }],
        settings: { format: "pdf" },
        filename: "Two frames.pdf",
        mimeType: "application/pdf",
      },
      "application/pdf",
    );
    assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 5)), "%PDF-");
    const pdfPath = path.join(temporaryRoot, "verified-export.pdf");
    await writeFile(pdfPath, pdf.bytes);
    const pdfInfo = execFileSync("pdfinfo", [pdfPath], { encoding: "utf8", timeout: 3000 });
    assert.match(pdfInfo, /Pages:\s+2\b/);
    assert.match(pdfInfo, /Page size:\s+96 x 64 pts/);
    assert.match(Buffer.from(pdf.bytes).toString("latin1"), /\/Subtype\s*\/Image\b/);

    const imageExport = await exportAndReadArtifact(
      {
        documentId,
        revisionId: savedRevisionId,
        targets: [{ layerId: "uc11-image" }],
        settings: { format: "png", scale: 1 },
        filename: "Captured local image.png",
        mimeType: "image/png",
      },
      "image/png",
    );
    const imageMetadata = await sharp(imageExport.bytes).metadata();
    assert.equal(imageMetadata.width, 24);
    assert.equal(imageMetadata.height, 24);
    const { data: imagePixels, info: imageInfo } = await sharp(imageExport.bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const imagePixelOffset = (12 * imageInfo.width + 12) * imageInfo.channels;
    assert.ok(imagePixels[imagePixelOffset + 1] > 200, "Captured source bytes were not rendered into the saved image target.");

    for (const result of [png, svg, pdf]) {
      const correlatedMessages = workerTimeline.filter(
        (message) => message.exportOperationId === result.operationId,
      );
      const authorizationIndex = correlatedMessages.findIndex(
        (message) => message.type === "authorization_request",
      );
      const firstProgressIndex = correlatedMessages.findIndex(
        (message) => message.type === "progress",
      );
      const completionIndex = correlatedMessages.findIndex(
        (message) => message.type === "completion",
      );
      assert.ok(authorizationIndex >= 0, "The worker did not request pre-render authorization.");
      assert.ok(firstProgressIndex > authorizationIndex, "Rendering progress preceded owner authorization.");
      assert.ok(completionIndex > firstProgressIndex, "The worker did not complete the authorized render.");
    }

    const authorizationErrorReady = deferred();
    authorizationErrorSeen = authorizationErrorReady;
    authorizationErrorArmed = true;
    authorizationErrorPhase = 0;
    const relayErrorResponse = await requestExport({
      documentId,
      revisionId: savedRevisionId,
      targets: [{ layerId: "uc11-frame-a" }],
      settings: { format: "png", scale: 1 },
      filename: "Authorization error.png",
      mimeType: "image/png",
    });
    assert.equal(relayErrorResponse.statusCode, 202, relayErrorResponse.body);
    const { exportOperationId: relayErrorOperationId } = relayErrorResponse.json();
    await authorizationErrorSeen.promise;
    authorizationErrorArmed = false;
    const relayErrorStatus = await waitForStatus(relayErrorOperationId, true);
    assert.equal(relayErrorStatus.status, "failed");
    assert.equal(relayErrorStatus.artifactAvailable, false);
    assert.equal(
      workerTimeline.some((message) => message.exportOperationId === relayErrorOperationId && message.type === "failure"),
      true,
      "The worker did not convert the correlated authorization IPC error to a terminal failure.",
    );
    assert.equal(
      workerTimeline.some((message) => message.exportOperationId === relayErrorOperationId && (message.type === "progress" || message.type === "completion")),
      false,
      "The worker rendered after an authorization IPC error.",
    );
    const relayErrorArtifact = await app.inject({
      method: "GET",
      url: `/api/exports/${relayErrorOperationId}/artifact`,
      headers: owner.headers,
    });
    assert.equal(relayErrorArtifact.statusCode, 404);

    const blockedStorageRoot = path.join(temporaryRoot, "blocked-storage");
    const blockedSourceDirectory = path.join(blockedStorageRoot, "source-objects");
    await mkdir(blockedSourceDirectory, { recursive: true });
    await cp(
      path.join(storageRoot, "source-objects", Buffer.from(imageSourceId).toString("hex")),
      path.join(blockedSourceDirectory, Buffer.from(imageSourceId).toString("hex")),
    );
    await writeFile(path.join(blockedStorageRoot, "export-artifacts"), "block artifact directory");
    const activeStorageRoot = process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    process.env.BACKEND_SOURCE_STORAGE_LOCATION = blockedStorageRoot;
    let storageErrorOperationId;
    try {
      const storageErrorResponse = await requestExport({
        documentId,
        revisionId: savedRevisionId,
        targets: [{ layerId: "uc11-image" }],
        settings: { format: "png", scale: 1 },
        filename: "Storage error.png",
        mimeType: "image/png",
      });
      assert.equal(storageErrorResponse.statusCode, 202, storageErrorResponse.body);
      storageErrorOperationId = storageErrorResponse.json().exportOperationId;
      const storageErrorStatus = await waitForStatus(storageErrorOperationId, true);
      assert.equal(storageErrorStatus.status, "failed");
      assert.equal(storageErrorStatus.artifactAvailable, false);
    } finally {
      process.env.BACKEND_SOURCE_STORAGE_LOCATION = activeStorageRoot;
    }
    const storageErrorArtifact = await app.inject({
      method: "GET",
      url: `/api/exports/${storageErrorOperationId}/artifact`,
      headers: owner.headers,
    });
    assert.equal(storageErrorArtifact.statusCode, 404);

    const unauthorizedArtifact = await app.inject({
      method: "GET",
      url: `/api/exports/${png.operationId}/artifact`,
      headers: other.headers,
    });
    assert.ok(unauthorizedArtifact.statusCode >= 400);
    const unauthorizedEvents = await app.inject({
      method: "GET",
      url: `/api/exports/${png.operationId}/events`,
      headers: other.headers,
    });
    assert.ok(unauthorizedEvents.statusCode >= 400);

    // The browser test uses the real ExportJobInterface in Chromium with its normal
    // format, target, filename, dimension, save, status, and download behavior.
    const browserEntry = path.join(
      repositoryRoot,
      "tests/uc-11-export-design-artifacts-startup.browser.tsx",
    );
    const chromiumCandidates = [
      process.env.CHROMIUM_BIN,
      "/root/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell",
      "/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/google-chrome",
    ].filter(Boolean);
    let chromiumPath;
    for (const candidate of chromiumCandidates) {
      try {
        await access(candidate);
        chromiumPath = candidate;
        break;
      } catch {
        // Try the next installed browser executable.
      }
    }
    assert.ok(chromiumPath, "UC-11 browser verification requires Chromium.");

    const portProbe = createTcpServer();
    await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
    const vitePort = portProbe.address().port;
    await new Promise((resolve, reject) =>
      portProbe.close((error) => (error ? reject(error) : resolve())),
    );
    const viteOrigin = `http://127.0.0.1:${vitePort}`;
    const browserFixture = {
      documentId,
      documentName: created.name,
      revisionId: savedRevisionId,
      design: capturedRevision.design,
      pageId: "uc11-page",
      frameA: "uc11-frame-a",
      frameB: "uc11-frame-b",
    };
    const testPagePlugin = {
      name: "uc-11-export-test-page",
      configureServer(server) {
        server.middlewares.use("/__uc11_test__", (_request, response) => {
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(
            `<!doctype html><html><head><meta charset="utf-8"><title>UC-11 export verification</title></head><body><pre id="uc11-result" data-status="pending">PENDING</pre><div id="root"></div><script>window.__uc11Fixture=${JSON.stringify(browserFixture)};</script><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
          );
        });
      },
    };
    let viteServer;
    let browserProcess;
    let browserSocket;
    let closeBrowser = async () => undefined;
    let browserStderr = "";
    const runtimeErrors = [];
    try {
      viteServer = await createViteServer({
        configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
        cacheDir: path.join(temporaryRoot, "vite-cache"),
        define: {
          "import.meta.env.VITE_FRONTEND_HTTP_API_BASE": JSON.stringify(viteOrigin),
        },
        plugins: [testPagePlugin],
        logLevel: "silent",
        server: {
          host: "127.0.0.1",
          port: vitePort,
          strictPort: true,
          fs: { allow: [repositoryRoot] },
          proxy: { "/api": { target: apiOrigin, changeOrigin: false } },
        },
      });
      await viteServer.listen();
      const testUrl = `${viteOrigin}/__uc11_test__`;
      assert.equal((await fetch(testUrl, { signal: AbortSignal.timeout(5000) })).status, 200);
      const browserModuleResponse = await fetch(`${viteOrigin}/@fs${browserEntry}`, {
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(browserModuleResponse.status, 200, (await browserModuleResponse.text()).slice(0, 2000));

      const profile = path.join(temporaryRoot, "chromium-profile");
      await mkdir(profile);
      browserProcess = spawn(
        chromiumPath,
        [
          "--headless",
          "--no-sandbox",
          "--disable-gpu",
          "--disable-dev-shm-usage",
          "--disable-background-networking",
          "--no-zygote",
          "--single-process",
          "--remote-debugging-port=0",
          `--user-data-dir=${profile}`,
          "about:blank",
        ],
        { detached: true, stdio: ["ignore", "ignore", "pipe"] },
      );
      browserProcess.stderr.setEncoding("utf8");
      browserProcess.stderr.on("data", (chunk) => {
        browserStderr = `${browserStderr}${chunk}`.slice(-6000);
      });
      const activePortFile = path.join(profile, "DevToolsActivePort");
      let devtoolsPort;
      const startupDeadline = Date.now() + 8_000;
      while (Date.now() < startupDeadline) {
        try {
          devtoolsPort = Number((await readFile(activePortFile, "utf8")).split("\n")[0]);
          break;
        } catch {
          if (browserProcess.exitCode !== null) {
            throw new Error(`Chromium exited during startup: ${browserStderr}`);
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      assert.ok(devtoolsPort, `Chromium DevTools did not start: ${browserStderr}`);
      const browserTargets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
      const pageTarget = browserTargets.find((target) => target.type === "page");
      assert.ok(pageTarget, "Chromium did not create a browser page target.");
      browserSocket = new WebSocket(pageTarget.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        browserSocket.addEventListener("open", resolve, { once: true });
        browserSocket.addEventListener(
          "error",
          () => reject(new Error("Chromium DevTools WebSocket could not be opened.")),
          { once: true },
        );
      });

      let nextCommandId = 0;
      const pendingCommands = new Map();
      browserSocket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data);
        if (message.method === "Runtime.exceptionThrown") {
          runtimeErrors.push(JSON.stringify({
            text: message.params.exceptionDetails.text,
            description: message.params.exceptionDetails.exception?.description,
            url: message.params.exceptionDetails.url,
            line: message.params.exceptionDetails.lineNumber,
          }));
        }
        if (message.id !== undefined) {
          const pending = pendingCommands.get(message.id);
          if (pending !== undefined) {
            pendingCommands.delete(message.id);
            clearTimeout(pending.timer);
            if (message.error !== undefined) pending.reject(new Error(message.error.message));
            else pending.resolve(message.result);
          }
        }
      });
      const command = (method, params = {}) =>
        new Promise((resolve, reject) => {
          const id = ++nextCommandId;
          const timer = setTimeout(() => {
            pendingCommands.delete(id);
            reject(new Error(`Chromium command timed out: ${method}`));
          }, 8_000);
          pendingCommands.set(id, { resolve, reject, timer });
          browserSocket.send(JSON.stringify({ id, method, params }));
        });
      closeBrowser = () => command("Browser.close");

      await command("Network.enable");
      const cookiePair = owner.cookiePair;
      const cookieSeparator = cookiePair.indexOf("=");
      const cookieInstalled = await command("Network.setCookie", {
        url: testUrl,
        name: cookiePair.slice(0, cookieSeparator),
        value: cookiePair.slice(cookieSeparator + 1),
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "Lax",
      });
      assert.equal(cookieInstalled.success, true, "Chromium rejected the owner session cookie.");
      await command("Runtime.enable");
      await command("Page.enable");
      await command("Page.navigate", { url: testUrl });

      const browserDeadline = Date.now() + 50_000;
      let pageReport;
      while (Date.now() < browserDeadline) {
        const evaluation = await command("Runtime.evaluate", {
          expression: "({status: document.querySelector('#uc11-result')?.dataset.status, text: document.querySelector('#uc11-result')?.textContent})",
          returnByValue: true,
        });
        pageReport = evaluation.result?.value;
        if (pageReport?.status === "passed") break;
        if (pageReport?.status === "failed") {
          const workerSummary = workerTimeline.map(({ type, exportOperationId, sequence, progressPercent }) => ({ type, exportOperationId, sequence, progressPercent }));
          throw new Error(`UC-11 browser flow failed:\n${pageReport.text}\nWorker messages: ${JSON.stringify(workerSummary)}\nWorker errors: ${JSON.stringify(workerErrors)}`);
        }
        if (runtimeErrors.length > 0) {
          throw new Error(`UC-11 browser module failed:\n${runtimeErrors.join("\n")}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.equal(
        pageReport?.status,
        "passed",
        `UC-11 browser flow did not complete: ${pageReport?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}\nWorker messages: ${JSON.stringify(workerTimeline)}\nWorker errors: ${JSON.stringify(workerErrors)}\nAuthorization calls: ${JSON.stringify(observedAuthorizationCalls.map(({ evidence, ...call }) => call))}`,
      );
      process.stdout.write("PASS UC-11 ExportJobInterface save-dependent PNG/SVG/PDF dialog and downloads.\n");
    } finally {
      if (
        browserProcess?.exitCode === null &&
        browserSocket?.readyState === WebSocket.OPEN
      ) {
        try {
          await closeBrowser();
        } catch {
          // Chromium may close the DevTools socket before acknowledging shutdown.
        }
      }
      browserSocket?.close();
      if (browserProcess?.exitCode === null) {
        browserProcess.kill("SIGTERM");
        await Promise.race([
          new Promise((resolve) => browserProcess.once("exit", resolve)),
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
        if (browserProcess.exitCode === null) {
          try {
            process.kill(-browserProcess.pid, "SIGKILL");
          } catch {
            // Chromium exited during cleanup.
          }
        }
      }
      await viteServer?.close();
    }

    // Revoke the captured session after HTTP acceptance, while the real worker's second
    // authorization request is paused, then let the real producer deny the operation.
    gatedResourceId = documentId;
    denialGatePhase = 0;
    denialGateArmed = true;
    gateRelease = deferred();
    workerAuthorizationSeen = deferred();
    const deniedRequest = await requestExport({
      documentId,
      revisionId: savedRevisionId,
      targets: [{ layerId: "uc11-frame-b" }],
      settings: { format: "png", scale: 1 },
      filename: "Denied.png",
      mimeType: "image/png",
    });
    assert.equal(deniedRequest.statusCode, 202, deniedRequest.body);
    const { exportOperationId: deniedOperationId } = deniedRequest.json();
    await workerAuthorizationSeen.promise;
    const pendingStatus = coordinator.getOperationStatus(deniedOperationId);
    assert.equal(pendingStatus.status, "accepted");
    assert.equal(pendingStatus.artifactAvailable, false);
    await workerMessageListener.onWorkerMessage({
      type: "progress",
      exportOperationId: "unknown-export-operation",
      sequence: 1,
      progressPercent: 10,
    });
    await workerMessageListener.onWorkerMessage({
      type: "progress",
      exportOperationId: deniedOperationId,
      sequence: Number.NaN,
      progressPercent: 10,
    });
    await workerMessageListener.onWorkerMessage({
      type: "progress",
      exportOperationId: deniedOperationId,
      sequence: pendingStatus.sequence,
      progressPercent: 10,
    });
    assert.deepEqual(coordinator.getOperationStatus(deniedOperationId), pendingStatus);
    assert.equal(
      workerTimeline.some((message) => message.exportOperationId === deniedOperationId && (message.type === "progress" || message.type === "completion")),
      false,
      "The worker rendered while its authorization response was pending.",
    );
    const pendingArtifact = await app.inject({
      method: "GET",
      url: `/api/exports/${deniedOperationId}/artifact`,
      headers: owner.headers,
    });
    assert.equal(pendingArtifact.statusCode, 404);
    const signOutResponse = await app.inject({
      method: "POST",
      url: "/api/auth/sign-out",
      headers: owner.headers,
    });
    assert.equal(signOutResponse.statusCode, 204, signOutResponse.body);
    gateRelease.resolve();

    const deniedStatus = await waitForStatus(deniedOperationId, true);
    assert.equal(deniedStatus.status, "failed");
    assert.equal(deniedStatus.artifactAvailable, false);
    assert.equal(
      workerTimeline.some(
        (message) =>
          message.exportOperationId === deniedOperationId &&
          (message.type === "progress" || message.type === "completion"),
      ),
      false,
      "A denied worker request began rendering or emitted artifact bytes.",
    );
    assert.equal(
      workerTimeline.some(
        (message) =>
          message.exportOperationId === deniedOperationId &&
          message.type === "failure",
      ),
      true,
      "A denied export did not produce a terminal failure result.",
    );
    const workerAuthorizationRequest = workerTimeline.find(
      (message) =>
        message.exportOperationId === deniedOperationId &&
        message.type === "authorization_request",
    );
    assert.deepEqual(
      {
        evidence: workerAuthorizationRequest.authenticationEvidence,
        resourceId: workerAuthorizationRequest.resourceId,
        operationIdentifier: workerAuthorizationRequest.operationIdentifier,
      },
      {
        evidence: ownerEvidence,
        resourceId: documentId,
        operationIdentifier: "export_design",
      },
    );
    const deniedDecisionCall = observedAuthorizationCalls.filter(
      (call) => call.resourceId === documentId && call.operationIdentifier === "export_design",
    ).at(-1);
    assert.deepEqual(
      {
        evidence: deniedDecisionCall.evidence,
        resourceId: deniedDecisionCall.resourceId,
        operationIdentifier: deniedDecisionCall.operationIdentifier,
      },
      {
        evidence: ownerEvidence,
        resourceId: documentId,
        operationIdentifier: "export_design",
      },
    );

    denialGateArmed = false;
    const deniedArtifactResponse = await app.inject({
      method: "GET",
      url: `/api/exports/${deniedOperationId}/artifact`,
      headers: owner.headers,
    });
    assert.equal(deniedArtifactResponse.statusCode, 401);
    assert.notEqual(deniedArtifactResponse.headers["content-type"], "image/png");

    const workerAuthorizationCalls = observedAuthorizationCalls.filter(
      (call) => call.resourceId === documentId && call.operationIdentifier === "export_design",
    );
    assert.ok(
      workerAuthorizationCalls.some((call) => call.evidence === ownerEvidence),
      "The application-server relay did not forward the owner authentication evidence to the producer.",
    );

    process.stdout.write(
      "PASS UC-11 owner-gated PNG/SVG/PDF rendering, saved revision capture, and denied artifact suppression.\n",
    );
  } finally {
    gateRelease?.resolve();
    if (connection?.open) {
      if (denialGateArmed && typeof gatedResourceId === "string") {
        try {
          const ownerAccount = connection
            .prepare("SELECT account_id FROM accounts WHERE normalized_email = ?")
            .get("uc11-owner@example.test");
          if (ownerAccount) {
            connection
              .prepare("UPDATE documents SET owner_account_id = ? WHERE document_id = ?")
              .run(ownerAccount.account_id, gatedResourceId);
          }
        } catch {
          // Preserve the test failure and continue cleanup of test-only state.
        }
      }
    }
    await app?.close().catch(() => undefined);
    await worker?.terminate().catch(() => undefined);
    if (connection?.open) connection.close();
    if (previousStorageRoot === undefined) {
      delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    } else {
      process.env.BACKEND_SOURCE_STORAGE_LOCATION = previousStorageRoot;
    }
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
