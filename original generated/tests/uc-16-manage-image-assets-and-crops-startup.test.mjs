// UC-16 integration check. Run with: node --test tests/uc-16-manage-image-assets-and-crops-startup.test.mjs
// The fixture database, accounts, documents, and source files are test-only.
// Requests still pass through the production Fastify guards, routes, processors,
// SQLite datastore, source storage, and browser image interface.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer as createTcpServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { File } from "node:buffer";
import Fastify from "fastify";
import sharp from "sharp";
import { createServer as createViteServer } from "vite";

const repositoryRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function loadWorkingSqliteBinding() {
  for (const nodeModules of [
    join(repositoryRoot, "node_modules"),
    join(repositoryRoot, "apps/api/node_modules"),
    resolve(repositoryRoot, "../../repo/node_modules"),
  ]) {
    try {
      const requireFromDependencies = createRequire(
        join(nodeModules, "..", "package.json"),
      );
      const Database = requireFromDependencies("better-sqlite3");
      const probe = new Database(":memory:");
      probe.close();
      return Database;
    } catch {
      // A package tree can contain the JS wrapper without its Node ABI binding.
    }
  }
  throw new Error("UC-16 integration requires a working better-sqlite3 binding.");
}

async function reservePort() {
  const server = createTcpServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
  return address.port;
}

function imageLayer(layerId, pageId, sourceId, siblingOrder) {
  return {
    layerId,
    kind: "image",
    pageId,
    parentLayerId: null,
    siblingOrder,
    name: `Image ${siblingOrder + 1}`,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 10 + siblingOrder, y: 20, rotationDegrees: 0 },
    sourceId,
    size: { width: 160, height: 90 },
    fitting: "cover",
    cropSourceOffset: { x: 2, y: -3 },
    stroke: null,
    shadow: null,
  };
}

function multipartFilePayload(filename, mediaType, bytes) {
  const boundary = `uc16-${randomUUID()}`;
  return {
    boundary,
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mediaType}\r\n\r\n`,
      ),
      Buffer.from(bytes),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

async function dispatchLocalFileDrop(target, filename, mediaType, bytes) {
  return target.evaluate(
    (element, file) => {
      const contents = Uint8Array.from(atob(file.base64), (character) =>
        character.charCodeAt(0),
      );
      const localFile = new File([contents], file.filename, {
        type: file.mediaType,
      });
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(localFile);
      const rect = element.getBoundingClientRect();
      const point = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
      const eventDetails = {
        bubbles: true,
        cancelable: true,
        dataTransfer,
        clientX: point.x,
        clientY: point.y,
      };
      element.dispatchEvent(new DragEvent("dragover", eventDetails));
      element.dispatchEvent(new DragEvent("drop", eventDetails));
      return point;
    },
    {
      base64: Buffer.from(bytes).toString("base64"),
      filename,
      mediaType,
    },
  );
}

async function registerAndSignIn(api, apiOrigin, email) {
  const headers = { origin: apiOrigin, host: new URL(apiOrigin).host };
  const registration = await api.inject({
    method: "POST",
    url: "/api/accounts",
    headers,
    payload: { email, password: "uc16-local-fixture-password" },
  });
  assert.equal(registration.statusCode, 201, registration.body);

  const signIn = await api.inject({
    method: "POST",
    url: "/api/auth/sign-in",
    headers,
    payload: { email, password: "uc16-local-fixture-password" },
  });
  assert.equal(signIn.statusCode, 204, signIn.body);
  return signIn.headers["set-cookie"].split(";", 1)[0];
}

test("UC-16 owner image lifecycle, replacement references, and removal (startup)", { timeout: 120_000 }, async (t) => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), "uc16-image-assets-"));
  const originalFetch = globalThis.fetch;
  const previousApiBase = process.env.VITE_FRONTEND_HTTP_API_BASE;
  const previousStorage = process.env.BACKEND_SOURCE_STORAGE_LOCATION;
  let api;
  let vite;
  let browserVite;
  let browser;
  let database;

  t.after(async () => {
    globalThis.fetch = originalFetch;
    if (browser !== undefined) await browser.close();
    if (browserVite !== undefined) await browserVite.close();
    if (vite !== undefined) await vite.close();
    if (api !== undefined) await api.close();
    if (database?.open) database.close();
    if (previousApiBase === undefined) {
      delete process.env.VITE_FRONTEND_HTTP_API_BASE;
    } else {
      process.env.VITE_FRONTEND_HTTP_API_BASE = previousApiBase;
    }
    if (previousStorage === undefined) {
      delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    } else {
      process.env.BACKEND_SOURCE_STORAGE_LOCATION = previousStorage;
    }
    await rm(temporaryRoot, { recursive: true, force: true });
  });

  const apiPort = await reservePort();
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  process.env.VITE_FRONTEND_HTTP_API_BASE = apiOrigin;
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(
    temporaryRoot,
    "source-objects",
  );
  const loadApi = (modulePath) =>
    vite.ssrLoadModule(join(repositoryRoot, modulePath));
  vite = await createViteServer({
    configFile: join(repositoryRoot, "apps/web/vite.config.ts"),
    root: join(repositoryRoot, "apps/web"),
    cacheDir: join(temporaryRoot, "vite-cache"),
    envPrefix: "VITE_",
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });

  const Database = loadWorkingSqliteBinding();
  database = new Database(join(temporaryRoot, "uc16.sqlite"));
  database.pragma("foreign_keys = ON");
  database.exec(
    await readFile(
      join(repositoryRoot, "apps/api/src/persistence/schema.sql"),
      "utf8",
    ),
  );

  const [
    { SQLiteDatastore },
    { SqliteTransactionScope },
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
    { FastifyApiRouteHandlers },
    { FastifyCsrfOriginGuard },
    { FastifyErrorResponseMapper },
    { FastifyRouteRegistrationHost },
    { ReadinessEndpoint },
    { ImageAssetInterface },
    { useDesignStore },
  ] = await Promise.all([
    loadApi("apps/api/src/db/sqlite-datastore.ts"),
    loadApi("apps/api/src/db/sqlite-transaction-scope.ts"),
    loadApi("apps/api/src/auth/account-authentication-producer.ts"),
    loadApi("apps/api/src/auth/account-owned-resource-authorization-producer.ts"),
    loadApi("apps/api/src/auth/account-registration-processor.ts"),
    loadApi("apps/api/src/auth/account-session-management-processor.ts"),
    loadApi("apps/api/src/auth/application-server-to-browser-authenticated-principal-relay.ts"),
    loadApi("apps/api/src/auth/fastify-session-authentication-guard.ts"),
    loadApi("apps/api/src/auth/fastify-session-cookie-adapter.ts"),
    loadApi("apps/api/src/documents/design-document-operation-processor.ts"),
    loadApi("apps/api/src/documents/document-library-retrieval-processor.ts"),
    loadApi("apps/api/src/documents/saved-revision-retrieval-processor.ts"),
    loadApi("apps/api/src/media/image-asset-processor.ts"),
    loadApi("apps/api/src/http/fastify-api-route-handlers.ts"),
    loadApi("apps/api/src/http/fastify-csrf-origin-guard.ts"),
    loadApi("apps/api/src/http/fastify-error-response-mapper.ts"),
    loadApi("apps/api/src/http/fastify-route-registration-host.ts"),
    loadApi("apps/api/src/http/readiness-endpoint.ts"),
    loadApi("apps/web/src/data/api/image-asset-interface.ts"),
    loadApi("apps/web/src/state/useDesignStore.ts"),
  ]);

  const transactionScope = new SqliteTransactionScope(database);
  const dataStore = new SQLiteDatastore(database, transactionScope);
  const authentication = new AccountAuthenticationProducer(dataStore);
  const authorization = new AccountOwnedResourceAuthorizationProducer(
    dataStore,
    authentication,
  );
  const authorizationTrace = [];
  const authorize = authorization.AuthorizeOwnedResourceOperation.bind(
    authorization,
  );
  authorization.AuthorizeOwnedResourceOperation = async (...args) => {
    const entry = { resourceId: args[1], operation: args[2] };
    authorizationTrace.push(entry);
    entry.decision = await authorize(...args);
    return entry.decision;
  };

  const cookieAdapter = new FastifySessionCookieAdapter();
  const savedRevisionProcessor = new SavedRevisionRetrievalProcessor(
    authorization,
    dataStore,
  );
  const documentProcessor = new DesignDocumentOperationProcessor(
    authorization,
    dataStore,
    transactionScope,
  );
  const imageProcessor = new ImageAssetProcessor(
    authorization,
    dataStore,
    transactionScope,
  );
  const handlers = new FastifyApiRouteHandlers(
    new AccountRegistrationProcessor(dataStore, transactionScope),
    new AccountSessionManagementProcessor(
      authentication,
      dataStore,
      transactionScope,
    ),
    new ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
    cookieAdapter,
    documentProcessor,
    new DocumentLibraryRetrievalProcessor(authorization, dataStore),
    savedRevisionProcessor,
    undefined,
    imageProcessor,
    undefined,
    undefined,
    undefined,
    undefined,
  );

  api = Fastify({ logger: false });
  const sessionGuard = new FastifySessionAuthenticationGuard(
    authentication,
    cookieAdapter,
  );
  new FastifyRouteRegistrationHost(api).register_fastify_participants(
    handlers,
    new ReadinessEndpoint({ isReady: () => true }),
    sessionGuard,
    new FastifyCsrfOriginGuard(),
    cookieAdapter,
    new FastifyErrorResponseMapper(),
  );
  await api.listen({ host: "127.0.0.1", port: apiPort });
  const apiHost = new URL(apiOrigin).host;

  const ownerCookie = await registerAndSignIn(
    api,
    apiOrigin,
    "uc16.owner@example.test",
  );
  const otherCookie = await registerAndSignIn(
    api,
    apiOrigin,
    "uc16.other@example.test",
  );
  const apiRequest = (cookie, method, path, payload, headers = {}) =>
    api.inject({
      method,
      url: path,
      headers: {
        origin: apiOrigin,
        host: apiHost,
        cookie,
        ...headers,
      },
      ...(payload === undefined ? {} : { payload }),
    });
  const uploadOverHttp = async (cookie, documentId, filename, mediaType, bytes) => {
    const multipart = multipartFilePayload(filename, mediaType, bytes);
    return apiRequest(
      cookie,
      "POST",
      `/api/documents/${documentId}/assets/images`,
      multipart.payload,
      { "content-type": `multipart/form-data; boundary=${multipart.boundary}` },
    );
  };

  const created = await apiRequest(ownerCookie, "POST", "/api/documents", {
    kind: "blank",
    name: "Image lifecycle",
  });
  assert.equal(created.statusCode, 201, created.body);
  const createdDocument = created.json();

  let activeCookie = ownerCookie;
  const nativeFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set("Cookie", activeCookie);
    const method = (init.method ?? "GET").toUpperCase();
    if (!["GET", "HEAD", "OPTIONS", "TRACE"].includes(method)) {
      headers.set("Origin", apiOrigin);
    }
    return nativeFetch(input, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(8000),
    });
  };

  const imageAssets = new ImageAssetInterface();
  const exifJpeg = await sharp({
    create: {
      width: 2,
      height: 3,
      channels: 3,
      background: { r: 70, g: 130, b: 220 },
    },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const originalDescriptor = await imageAssets.uploadSource(
    new File([exifJpeg], "original.jpg", { type: "image/jpeg" }),
    createdDocument.documentId,
    { kind: "asset-import", documentId: createdDocument.documentId },
  );
  assert.equal(originalDescriptor.width, 3);
  assert.equal(originalDescriptor.height, 2);
  assert.deepEqual(
    (await imageAssets.readSourceBytes(originalDescriptor.sourceId)).bytes,
    new Uint8Array(exifJpeg),
    "accepted source bytes remain immutable while the descriptor reports oriented dimensions",
  );
  assert.ok(
    authorizationTrace.some(
      (entry) =>
        entry.resourceId === createdDocument.documentId &&
        entry.operation === "add_image_source_to_document" &&
        entry.decision === "permitted",
    ),
  );

  const countBeforeInvalid = (await dataStore.listImageSourcesByDocument(
    createdDocument.documentId,
  )).length;
  await assert.rejects(
    imageAssets.uploadSource(
      new File([Buffer.from("not an image")], "invalid.png", {
        type: "image/png",
      }),
      createdDocument.documentId,
      { kind: "asset-import", documentId: createdDocument.documentId },
    ),
    (error) => error.status === 422 && error.code === "INVALID_IMAGE_SOURCE",
  );
  assert.equal(
    (await dataStore.listImageSourcesByDocument(createdDocument.documentId)).length,
    countBeforeInvalid,
    "rejected bytes create neither a source nor a document association",
  );

  const smallPng = await sharp({
    create: {
      width: 1,
      height: 1,
      channels: 4,
      background: { r: 40, g: 80, b: 120, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const commitFailureDocumentResponse = await apiRequest(
    ownerCookie,
    "POST",
    "/api/documents",
    { kind: "blank", name: "Image persistence failure boundary" },
  );
  assert.equal(commitFailureDocumentResponse.statusCode, 201);
  const commitFailureDocument = commitFailureDocumentResponse.json();
  database.exec(`
    CREATE TRIGGER fail_image_source_commit
    BEFORE INSERT ON image_sources
    WHEN NEW.filename = 'persistence-failure.png'
    BEGIN
      SELECT RAISE(ABORT, 'forced image persistence failure');
    END;
  `);
  const acceptedFilesBeforeFailure = await readdir(
    join(temporaryRoot, "source-objects", "source-objects"),
  ).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const stagedFilesBeforeFailure = await readdir(
    join(temporaryRoot, "source-objects", ".staged-source-objects"),
  ).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const failedCommitUpload = await uploadOverHttp(
    ownerCookie,
    commitFailureDocument.documentId,
    "persistence-failure.png",
    "image/png",
    smallPng,
  );
  assert.equal(failedCommitUpload.statusCode, 503);
  assert.equal(
    (await dataStore.listImageSourcesByDocument(commitFailureDocument.documentId)).length,
    0,
  );
  assert.equal(
    database.prepare("SELECT COUNT(*) AS count FROM image_sources WHERE filename = ?")
      .get("persistence-failure.png").count,
    0,
  );
  assert.deepEqual(
    await readdir(join(temporaryRoot, "source-objects", "source-objects")),
    acceptedFilesBeforeFailure,
    "failed image commit leaves no promoted source bytes",
  );
  assert.deepEqual(
    await readdir(join(temporaryRoot, "source-objects", ".staged-source-objects")),
    stagedFilesBeforeFailure,
    "failed image commit leaves no staged source bytes",
  );
  database.exec("DROP TRIGGER fail_image_source_commit");

  const maxSourceBytes = 20 * 1024 * 1024;
  const maxSizePng = Buffer.concat([
    smallPng,
    Buffer.alloc(maxSourceBytes - smallPng.length),
  ]);
  const mismatchedFormat = await uploadOverHttp(
    ownerCookie,
    createdDocument.documentId,
    "png-claimed-as-jpeg.jpg",
    "image/jpeg",
    smallPng,
  );
  assert.equal(mismatchedFormat.statusCode, 422);
  assert.equal(mismatchedFormat.json().code, "INVALID_IMAGE_SOURCE");
  const oversizedDimensions = await sharp({
    create: {
      width: 4097,
      height: 1,
      channels: 4,
      background: { r: 90, g: 120, b: 150, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const oversizedImage = await uploadOverHttp(
    ownerCookie,
    createdDocument.documentId,
    "too-wide.png",
    "image/png",
    oversizedDimensions,
  );
  assert.equal(oversizedImage.statusCode, 422);
  assert.equal(oversizedImage.json().code, "INVALID_IMAGE_SOURCE");
  const overByteLimit = await uploadOverHttp(
    ownerCookie,
    createdDocument.documentId,
    "too-large.png",
    "image/png",
    Buffer.alloc(20 * 1024 * 1024 + 1),
  );
  assert.equal(overByteLimit.statusCode, 413);
  assert.equal(overByteLimit.json().code, "IMAGE_SOURCE_TOO_LARGE");
  assert.equal(
    (await dataStore.listImageSourcesByDocument(createdDocument.documentId)).length,
    countBeforeInvalid,
    "type, dimension, and byte-limit rejections leave the collection unchanged",
  );
  const atByteLimit = await uploadOverHttp(
    ownerCookie,
    createdDocument.documentId,
    "at-byte-limit.png",
    "image/png",
    maxSizePng,
  );
  assert.equal(atByteLimit.statusCode, 201, atByteLimit.body);
  assert.equal(atByteLimit.json().byteSize, maxSourceBytes);
  const removeAtByteLimit = await apiRequest(
    ownerCookie,
    "DELETE",
    `/api/documents/${createdDocument.documentId}/assets/images/${atByteLimit.json().sourceId}`,
  );
  assert.equal(removeAtByteLimit.statusCode, 204);
  const maxWidthBytes = await sharp({
    create: {
      width: 4096,
      height: 1,
      channels: 4,
      background: { r: 90, g: 120, b: 150, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const atDimensionLimit = await uploadOverHttp(
    ownerCookie,
    createdDocument.documentId,
    "at-dimension-limit.png",
    "image/png",
    maxWidthBytes,
  );
  assert.equal(atDimensionLimit.statusCode, 201, atDimensionLimit.body);
  assert.equal(atDimensionLimit.json().width, 4096);
  const removeAtDimensionLimit = await apiRequest(
    ownerCookie,
    "DELETE",
    `/api/documents/${createdDocument.documentId}/assets/images/${atDimensionLimit.json().sourceId}`,
  );
  assert.equal(removeAtDimensionLimit.statusCode, 204);

  // Seed lightweight committed metadata rows to establish the source-count
  // boundary. The upload itself still passes through the production route and
  // processor; these fixture rows are only the required pre-existing state.
  const countLimitedDocumentResponse = await apiRequest(
    ownerCookie,
    "POST",
    "/api/documents",
    { kind: "blank", name: "Image source count boundary" },
  );
  assert.equal(countLimitedDocumentResponse.statusCode, 201);
  const countLimitedDocument = countLimitedDocumentResponse.json();
  const ownerDocument = await dataStore.findDocument(createdDocument.documentId);
  assert.ok(ownerDocument);
  const insertFixtureSource = database.prepare(
    `INSERT INTO image_sources (
       source_id, owner_account_id, filename, media_type,
       byte_size, width, height, sha256
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertFixtureDocumentReference = database.prepare(
    "INSERT INTO document_image_sources (document_id, source_id) VALUES (?, ?)",
  );
  const seedCountBoundary = database.transaction(() => {
    for (let index = 0; index < 39; index += 1) {
      const sourceId = randomUUID();
      insertFixtureSource.run(
        sourceId,
        ownerDocument.ownerAccountId,
        `committed-${index}.png`,
        "image/png",
        1,
        1,
        1,
        "0".repeat(64),
      );
      insertFixtureDocumentReference.run(countLimitedDocument.documentId, sourceId);
    }
  });
  seedCountBoundary();
  const atSourceLimit = await uploadOverHttp(
    ownerCookie,
    countLimitedDocument.documentId,
    "at-source-limit.png",
    "image/png",
    smallPng,
  );
  assert.equal(atSourceLimit.statusCode, 201, atSourceLimit.body);
  assert.equal(
    (await dataStore.listImageSourcesByDocument(countLimitedDocument.documentId)).length,
    40,
  );
  const countLimitedUpload = await uploadOverHttp(
    ownerCookie,
    countLimitedDocument.documentId,
    "over-source-count.png",
    "image/png",
    smallPng,
  );
  assert.equal(countLimitedUpload.statusCode, 429);
  assert.equal(
    countLimitedUpload.json().code,
    "IMAGE_SOURCE_DOCUMENT_LIMIT_REACHED",
  );
  assert.equal(
    (await dataStore.listImageSourcesByDocument(countLimitedDocument.documentId)).length,
    40,
  );

  // Fill the other fixture account's committed quota with referenced metadata
  // rows, then submit one real small image through the same owner upload route.
  const quotaDocumentResponse = await apiRequest(
    otherCookie,
    "POST",
    "/api/documents",
    { kind: "blank", name: "Image storage quota boundary" },
  );
  assert.equal(quotaDocumentResponse.statusCode, 201);
  const quotaDocument = quotaDocumentResponse.json();
  const quotaOwnerDocument = await dataStore.findDocument(quotaDocument.documentId);
  assert.ok(quotaOwnerDocument);
  const quotaLimitBytes = 300 * 1024 * 1024;
  const seedQuotaBoundary = database.transaction(() => {
    for (let index = 0; index < 14; index += 1) {
      const sourceId = randomUUID();
      insertFixtureSource.run(
        sourceId,
        quotaOwnerDocument.ownerAccountId,
        `quota-committed-${index}.png`,
        "image/png",
        20 * 1024 * 1024,
        1,
        1,
        "1".repeat(64),
      );
      insertFixtureDocumentReference.run(quotaDocument.documentId, sourceId);
    }
  });
  seedQuotaBoundary();
  assert.equal(
    await dataStore.committedDistinctSourceBytesByOwner(
      quotaOwnerDocument.ownerAccountId,
    ),
    14 * 20 * 1024 * 1024,
  );
  const atQuotaLimit = await uploadOverHttp(
    otherCookie,
    quotaDocument.documentId,
    "at-account-quota.png",
    "image/png",
    maxSizePng,
  );
  assert.equal(atQuotaLimit.statusCode, 201, atQuotaLimit.body);
  assert.equal(atQuotaLimit.json().byteSize, maxSourceBytes);
  assert.equal(
    await dataStore.committedDistinctSourceBytesByOwner(
      quotaOwnerDocument.ownerAccountId,
    ),
    quotaLimitBytes,
    "an accepted 20 MiB source reaches the exact 300 MiB account limit",
  );
  const overQuotaUpload = await uploadOverHttp(
    otherCookie,
    quotaDocument.documentId,
    "over-account-quota.png",
    "image/png",
    smallPng,
  );
  assert.equal(overQuotaUpload.statusCode, 429);
  assert.equal(overQuotaUpload.json().code, "IMAGE_SOURCE_ACCOUNT_QUOTA_EXCEEDED");
  assert.equal(
    (await dataStore.listImageSourcesByDocument(quotaDocument.documentId)).length,
    15,
  );

  activeCookie = otherCookie;
  const sourceCountBeforeDeniedUpload = (
    await dataStore.listImageSourcesByDocument(createdDocument.documentId)
  ).length;
  const unauthorizedMultipart = multipartFilePayload(
    "unauthorized.png",
    "image/png",
    await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 4,
        background: { r: 10, g: 20, b: 30, alpha: 1 },
      },
    })
      .png()
      .toBuffer(),
  );
  const deniedUpload = await apiRequest(
    otherCookie,
    "POST",
    `/api/documents/${createdDocument.documentId}/assets/images`,
    unauthorizedMultipart.payload,
    {
      "content-type": `multipart/form-data; boundary=${unauthorizedMultipart.boundary}`,
    },
  );
  assert.equal(deniedUpload.statusCode, 404);
  assert.equal(
    (await dataStore.listImageSourcesByDocument(createdDocument.documentId)).length,
    sourceCountBeforeDeniedUpload,
    "denied document ownership does not associate or commit the uploaded source",
  );
  assert.ok(
    authorizationTrace.some(
      (entry) =>
        entry.resourceId === createdDocument.documentId &&
        entry.operation === "add_image_source_to_document" &&
        entry.decision === "denied",
    ),
  );
  const deniedRead = await apiRequest(
    otherCookie,
    "GET",
    `/api/image-sources/${originalDescriptor.sourceId}/metadata`,
  );
  assert.equal(deniedRead.statusCode, 404);
  const deniedRemoval = await apiRequest(
    otherCookie,
    "DELETE",
    `/api/documents/${createdDocument.documentId}/assets/images/${originalDescriptor.sourceId}`,
  );
  assert.equal(deniedRemoval.statusCode, 404);
  assert.equal(
    (await dataStore.listImageSourcesByDocument(createdDocument.documentId)).length,
    sourceCountBeforeDeniedUpload,
    "denied source ownership leaves the document asset collection unchanged",
  );
  assert.ok(
    authorizationTrace.some(
      (entry) =>
        entry.resourceId === originalDescriptor.sourceId &&
        entry.operation === "remove_image_source" &&
        entry.decision === "denied",
    ),
  );
  activeCookie = ownerCookie;

  const savedResponse = await apiRequest(
    ownerCookie,
    "GET",
    `/api/documents/${createdDocument.documentId}`,
  );
  assert.equal(savedResponse.statusCode, 200, savedResponse.body);
  const saved = savedResponse.json();
  const pageId = saved.design.pages[0].pageId;
  const firstLayerId = randomUUID();
  const secondLayerId = randomUUID();
  const designWithImages = {
    ...saved.design,
    imageSourceIds: [originalDescriptor.sourceId],
    layers: {
      [firstLayerId]: imageLayer(
        firstLayerId,
        pageId,
        originalDescriptor.sourceId,
        0,
      ),
      [secondLayerId]: imageLayer(
        secondLayerId,
        pageId,
        originalDescriptor.sourceId,
        1,
      ),
    },
  };
  const initialImageSave = await apiRequest(
    ownerCookie,
    "PATCH",
    `/api/documents/${createdDocument.documentId}/design`,
    { baseRevisionId: saved.revisionId, design: designWithImages },
  );
  assert.equal(initialImageSave.statusCode, 200, initialImageSave.body);

  const currentSaved = await apiRequest(
    ownerCookie,
    "GET",
    `/api/documents/${createdDocument.documentId}`,
  );
  assert.equal(currentSaved.statusCode, 200, currentSaved.body);
  const editorStore = useDesignStore.getState();
  editorStore.hydrateSavedDocument(currentSaved.json());

  const replacementBytes = await sharp({
    create: {
      width: 4,
      height: 2,
      channels: 4,
      background: { r: 180, g: 70, b: 25, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  const firstReplacement = await imageAssets.uploadSource(
    new File([replacementBytes], "replacement-one.png", { type: "image/png" }),
    createdDocument.documentId,
    {
      kind: "replacement",
      documentId: createdDocument.documentId,
      layerId: firstLayerId,
    },
  );
  await imageAssets.reconcileAcceptedDescriptor(firstReplacement, {
    kind: "replacement",
    documentId: createdDocument.documentId,
    layerId: firstLayerId,
  });

  let currentDesign = useDesignStore.getState().currentDesign;
  assert.ok(currentDesign);
  assert.ok(
    currentDesign.imageSourceIds.includes(originalDescriptor.sourceId),
    "the old source stays referenced while the second image layer still uses it",
  );
  assert.equal(currentDesign.layers[firstLayerId].sourceId, firstReplacement.sourceId);
  assert.deepEqual(currentDesign.layers[firstLayerId].size, { width: 160, height: 90 });
  assert.deepEqual(currentDesign.layers[firstLayerId].transform, {
    x: 10,
    y: 20,
    rotationDegrees: 0,
  });
  assert.deepEqual(currentDesign.layers[firstLayerId].cropSourceOffset, {
    x: 2,
    y: -3,
  });

  const secondReplacement = await imageAssets.uploadSource(
    new File([replacementBytes], "replacement-two.png", { type: "image/png" }),
    createdDocument.documentId,
    {
      kind: "replacement",
      documentId: createdDocument.documentId,
      layerId: secondLayerId,
    },
  );
  await imageAssets.reconcileAcceptedDescriptor(secondReplacement, {
    kind: "replacement",
    documentId: createdDocument.documentId,
    layerId: secondLayerId,
  });
  currentDesign = useDesignStore.getState().currentDesign;
  assert.ok(currentDesign);
  assert.deepEqual(
    [...currentDesign.imageSourceIds].sort(),
    [firstReplacement.sourceId, secondReplacement.sourceId].sort(),
    "replacement removes only the source that no remaining layer or image override uses",
  );
  assert.equal(currentDesign.layers[firstLayerId].layerId, firstLayerId);
  assert.equal(currentDesign.layers[secondLayerId].layerId, secondLayerId);

  const currentDraft = useDesignStore.getState().getOpenDesignDraftProjection();
  assert.ok(currentDraft);
  const replacementSave = await apiRequest(
    ownerCookie,
    "PATCH",
    `/api/documents/${createdDocument.documentId}/design`,
    {
      baseRevisionId: currentDraft.acknowledgedRevisionId,
      design: currentDraft.currentDesign,
    },
  );
  assert.equal(replacementSave.statusCode, 200, replacementSave.body);

  const referencedRemoval = await apiRequest(
    ownerCookie,
    "DELETE",
    `/api/documents/${createdDocument.documentId}/assets/images/${firstReplacement.sourceId}`,
  );
  assert.equal(referencedRemoval.statusCode, 409);
  assert.equal(referencedRemoval.json().code, "IMAGE_SOURCE_IN_USE");
  assert.ok(
    authorizationTrace.some(
      (entry) =>
        entry.resourceId === firstReplacement.sourceId &&
        entry.operation === "remove_image_source" &&
        entry.decision === "permitted",
    ),
  );

  const removedOldSource = await apiRequest(
    ownerCookie,
    "DELETE",
    `/api/documents/${createdDocument.documentId}/assets/images/${originalDescriptor.sourceId}`,
  );
  assert.equal(removedOldSource.statusCode, 204, removedOldSource.body);
  assert.ok(
    authorizationTrace.some(
      (entry) =>
        entry.resourceId === originalDescriptor.sourceId &&
        entry.operation === "remove_image_source" &&
        entry.decision === "permitted",
    ),
  );
  const remainingAssets = await imageAssets.listDocumentSources(
    createdDocument.documentId,
  );
  assert.deepEqual(
    remainingAssets.assets.map((asset) => asset.sourceId).sort(),
    [firstReplacement.sourceId, secondReplacement.sourceId].sort(),
  );

  // This optional browser pass uses an externally supplied test driver and the
  // machine's Chromium executable. It exercises the actual React shell/editor;
  // production has no Playwright dependency or test-only UI hook.
  const playwrightEntry = process.env.UC16_PLAYWRIGHT_ENTRY;
  if (playwrightEntry !== undefined) {
    const chromiumExecutable = process.env.UC16_CHROMIUM_EXECUTABLE;
    assert.ok(chromiumExecutable, "UC16_CHROMIUM_EXECUTABLE is required for browser verification.");

    const browserDocumentResponse = await apiRequest(
      ownerCookie,
      "POST",
      "/api/documents",
      { kind: "blank", name: "UC-16 browser image flow" },
    );
    assert.equal(browserDocumentResponse.statusCode, 201);
    const browserDocument = browserDocumentResponse.json();
    const cropSourceBytes = await sharp({
      create: {
        width: 400,
        height: 200,
        channels: 4,
        background: { r: 210, g: 90, b: 45, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const cropSource = await imageAssets.uploadSource(
      new File([cropSourceBytes], "crop-original.png", { type: "image/png" }),
      browserDocument.documentId,
      { kind: "asset-import", documentId: browserDocument.documentId },
    );
    const blankBrowserDesign = (
      await apiRequest(
        ownerCookie,
        "GET",
        `/api/documents/${browserDocument.documentId}`,
      )
    ).json();
    const cropLayerId = randomUUID();
    const cropLayer = {
      ...imageLayer(
        cropLayerId,
        blankBrowserDesign.design.pages[0].pageId,
        cropSource.sourceId,
        0,
      ),
      name: "Crop target",
      size: { width: 180, height: 180 },
      cropSourceOffset: { x: 0, y: 0 },
    };
    const seededDesign = {
      ...blankBrowserDesign.design,
      imageSourceIds: [cropSource.sourceId],
      layers: { [cropLayerId]: cropLayer },
    };
    const seedSave = await apiRequest(
      ownerCookie,
      "PATCH",
      `/api/documents/${browserDocument.documentId}/design`,
      {
        baseRevisionId: blankBrowserDesign.revisionId,
        design: seededDesign,
      },
    );
    assert.equal(seedSave.statusCode, 200, seedSave.body);

    const frontendPort = await reservePort();
    const frontendOrigin = `http://localhost:${frontendPort}`;
    process.env.VITE_FRONTEND_HTTP_API_BASE = frontendOrigin;
    browserVite = await createViteServer({
      configFile: join(repositoryRoot, "apps/web/vite.config.ts"),
      root: join(repositoryRoot, "apps/web"),
      cacheDir: join(temporaryRoot, "vite-browser-cache"),
      envPrefix: "VITE_",
      server: {
        host: "127.0.0.1",
        port: frontendPort,
        strictPort: true,
        proxy: { "/api": { target: apiOrigin, changeOrigin: false } },
      },
      appType: "spa",
    });
    await browserVite.listen();

    const { chromium } = await import(playwrightEntry);
    browser = await chromium.launch({
      executablePath: chromiumExecutable,
      headless: true,
      args: ["--no-sandbox"],
    });
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
    });
    await context.addCookies([
      {
        name: "designflow_session",
        value: ownerCookie.slice("designflow_session=".length),
        url: frontendOrigin,
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ]);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const pageErrors = [];
    const browserApiResponses = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("response", (response) => {
      if (response.url().includes("/api/")) {
        browserApiResponses.push({
          method: response.request().method(),
          status: response.status(),
          url: response.url(),
        });
      }
    });

    await page.goto(frontendOrigin);
    await page
      .getByRole("button", {
        name: `Open ${browserDocument.name}`,
        exact: true,
      })
      .waitFor({ state: "visible", timeout: 15_000 });
    await page
      .getByRole("button", { name: `Open ${browserDocument.name}`, exact: true })
      .click();
    await page
      .getByRole("button", { name: "Design editor", exact: true })
      .click();
    await page
      .getByRole("application", { name: /Design canvas/ })
      .waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Images", exact: true }).click();
    await page.getByText("crop-original.png", { exact: true }).waitFor({
      state: "visible",
    });

    const cropLayerLocator = page.locator(
      `[data-designflow-canvas] [data-layer-id="${cropLayerId}"]`,
    );
    await cropLayerLocator.click();
    const fitControl = page.locator('[aria-label="Image fitting"]');
    if ((await fitControl.count()) !== 1) {
      throw new Error(
        `Selected image inspector is unavailable. body=${(await page.locator("body").innerText()).slice(0, 1600)}; pageErrors=${JSON.stringify(pageErrors)}`,
      );
    }
    await fitControl.click();
    await page.getByRole("option", { name: "Contain", exact: true }).click();
    assert.equal(
      await page.getByRole("button", { name: "Crop", exact: true }).isDisabled(),
      true,
      "Contain keeps crop editing unavailable",
    );
    const containSaveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().endsWith(
          `/api/documents/${browserDocument.documentId}/design`,
        ),
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    assert.equal((await containSaveResponse).status(), 200);
    let browserSaved = (
      await apiRequest(
        ownerCookie,
        "GET",
        `/api/documents/${browserDocument.documentId}`,
      )
    ).json();
    assert.equal(browserSaved.design.layers[cropLayerId].fitting, "contain");
    await fitControl.click();
    await page.getByRole("option", { name: "Cover", exact: true }).click();
    const canvas = page.getByRole("application", { name: /Design canvas/ });
    const cropBounds = await cropLayerLocator.boundingBox();
    assert.ok(cropBounds, "the saved image layer is visible in the editor canvas");
    await page.getByRole("button", { name: "Crop", exact: true }).click();
    await page.waitForFunction(
      () =>
        document
          .querySelector("[data-designflow-canvas]")
          ?.getAttribute("style")
          ?.includes("cursor: move") === true,
    );
    await page.mouse.move(
      cropBounds.x + cropBounds.width / 2,
      cropBounds.y + cropBounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      cropBounds.x + cropBounds.width / 2 + 35,
      cropBounds.y + cropBounds.height / 2,
      { steps: 3 },
    );
    await page.mouse.up();
    await page.getByRole("button", { name: "Finish crop", exact: true }).click();

    const saveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().endsWith(
          `/api/documents/${browserDocument.documentId}/design`,
        ),
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    assert.equal((await saveResponse).status(), 200);
    browserSaved = (
      await apiRequest(
        ownerCookie,
        "GET",
        `/api/documents/${browserDocument.documentId}`,
      )
    ).json();
    const croppedLayer = browserSaved.design.layers[cropLayerId];
    assert.equal(croppedLayer.fitting, "cover");
    assert.deepEqual(croppedLayer.size, { width: 180, height: 180 });
    assert.notDeepEqual(croppedLayer.cropSourceOffset, { x: 0, y: 0 });

    const replacementBytes = await sharp({
      create: {
        width: 300,
        height: 180,
        channels: 4,
        background: { r: 25, g: 100, b: 190, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const replacementChooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Replace image", exact: true }).click();
    await (await replacementChooser).setFiles({
      name: "crop-replacement.png",
      mimeType: "image/png",
      buffer: replacementBytes,
    });
    try {
      await page
        .getByText("The image source was replaced.", { exact: true })
        .waitFor({ state: "visible" });
    } catch (error) {
      throw new Error(
        `Browser image replacement did not settle: ${error.message}; body=${(await page.locator("body").innerText()).slice(-1600)}; api=${JSON.stringify(browserApiResponses.slice(-10))}; pageErrors=${JSON.stringify(pageErrors)}`,
      );
    }
    const replaceSaveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().endsWith(
          `/api/documents/${browserDocument.documentId}/design`,
        ),
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    assert.equal((await replaceSaveResponse).status(), 200);
    browserSaved = (
      await apiRequest(
        ownerCookie,
        "GET",
        `/api/documents/${browserDocument.documentId}`,
      )
    ).json();
    const replacedLayer = browserSaved.design.layers[cropLayerId];
    assert.equal(replacedLayer.layerId, cropLayerId);
    assert.notEqual(replacedLayer.sourceId, cropSource.sourceId);
    assert.deepEqual(replacedLayer.size, croppedLayer.size);
    assert.deepEqual(replacedLayer.cropSourceOffset, croppedLayer.cropSourceOffset);
    assert.deepEqual(replacedLayer.transform, croppedLayer.transform);

    const removalResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.url().endsWith(
          `/api/documents/${browserDocument.documentId}/assets/images/${cropSource.sourceId}`,
        ),
    );
    await page
      .getByRole("button", { name: "Remove crop-original.png", exact: true })
      .click();
    assert.equal((await removalResponse).status(), 204);
    await page.getByText("crop-original.png", { exact: true }).waitFor({
      state: "detached",
    });

    const canvasLayerCount = await page
      .locator("[data-designflow-canvas] [data-layer-id]")
      .count();
    const selectedImportBytes = await sharp({
      create: {
        width: 120,
        height: 80,
        channels: 4,
        background: { r: 70, g: 180, b: 90, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const panelImportChooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Import image", exact: true }).click();
    await (await panelImportChooser).setFiles({
      name: "panel-import.png",
      mimeType: "image/png",
      buffer: selectedImportBytes,
    });
    let importedAsset;
    let importedAssetCard;
    try {
      importedAsset = page.getByText("panel-import.png", { exact: true });
      await importedAsset.waitFor({ state: "visible" });
      importedAssetCard = importedAsset.locator("xpath=ancestor::li");
    } catch (error) {
      throw new Error(
        `Browser panel import did not settle: ${error.message}; body=${(await page.locator("body").innerText()).slice(-1600)}; api=${JSON.stringify(browserApiResponses.slice(-10))}; pageErrors=${JSON.stringify(pageErrors)}`,
      );
    }
    await importedAssetCard
      .getByText(/120 × 80 · image\/png/)
      .waitFor({ state: "visible" });
    await importedAssetCard.getByText("Ready", { exact: true }).waitFor({
      state: "visible",
    });
    const previewPixel = await importedAssetCard
      .getByLabel("Authorized image preview")
      .evaluate((canvas) =>
        Array.from(
          canvas
            .getContext("2d")
            .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data,
        ),
      );
    assert.deepEqual(
      previewPixel,
      [70, 180, 90, 255],
      "the asset card renders the bytes returned by the authorized thumbnail request",
    );
    assert.equal(
      await page.locator("[data-designflow-canvas] [data-layer-id]").count(),
      canvasLayerCount,
      "panel file selection imports an asset without creating a layer",
    );
    const panelDropBytes = await sharp({
      create: {
        width: 100,
        height: 70,
        channels: 4,
        background: { r: 120, g: 60, b: 180, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    await dispatchLocalFileDrop(
      page.getByRole("button", { name: "Import image", exact: true }),
      "panel-drop.png",
      "image/png",
      panelDropBytes,
    );
    const droppedPanelAsset = page.getByText("panel-drop.png", { exact: true });
    await droppedPanelAsset.waitFor({ state: "visible" });
    await droppedPanelAsset
      .locator("xpath=ancestor::li")
      .getByText("Ready", { exact: true })
      .waitFor({ state: "visible" });
    assert.equal(
      await page.locator("[data-designflow-canvas] [data-layer-id]").count(),
      canvasLayerCount,
      "dropping into the asset panel imports without creating a layer",
    );
    await importedAssetCard
      .getByRole("button", { name: "Insert", exact: true })
      .click();
    await page.waitForFunction(
      (previousCount) =>
        document.querySelectorAll("[data-designflow-canvas] [data-layer-id]")
          .length === previousCount + 1,
      canvasLayerCount,
    );

    const canvasDropBytes = await sharp({
      create: {
        width: 90,
        height: 60,
        channels: 4,
        background: { r: 210, g: 180, b: 40, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const beforeCanvasDrop = await page
      .locator("[data-designflow-canvas] [data-layer-id]")
      .count();
    const canvasDropPoint = await dispatchLocalFileDrop(
      canvas,
      "canvas-drop.png",
      "image/png",
      canvasDropBytes,
    );
    await page.waitForFunction(
      (previousCount) =>
        document.querySelectorAll("[data-designflow-canvas] [data-layer-id]")
          .length === previousCount + 1,
      beforeCanvasDrop,
    );
    await page.locator('[title="canvas-drop.png"]').waitFor({
      state: "visible",
    });
    const canvasDropPlacement = await page.evaluate(() => {
      const svg = document.querySelector("[data-designflow-canvas]");
      if (!(svg instanceof SVGSVGElement)) {
        throw new Error("Canvas SVG is unavailable after image placement.");
      }
      const viewGroup = Array.from(svg.querySelectorAll("g[transform]")).find(
        (element) =>
          element.getAttribute("transform")?.includes("scale(") === true &&
          element.querySelector(":scope > [data-layer-id]") !== null,
      );
      const lastLayer = Array.from(
        svg.querySelectorAll("g[data-layer-id]"),
      ).at(-1);
      const viewTransform = viewGroup?.getAttribute("transform");
      const layerTransform = lastLayer?.getAttribute("transform");
      const matrix = lastLayer?.getScreenCTM();
      if (matrix === null || matrix === undefined) {
        throw new Error(
          `Canvas image placement transform is unavailable: view=${viewTransform}; layer=${layerTransform}`,
        );
      }
      return {
        actual: { x: matrix.e, y: matrix.f },
        viewTransform,
        layerTransform,
      };
    });
    assert.ok(
      Math.abs(
        canvasDropPlacement.actual.x - canvasDropPoint.x,
      ) < 1 &&
        Math.abs(
          canvasDropPlacement.actual.y - canvasDropPoint.y,
        ) < 1,
      `the canvas file drop creates its image layer at the indicated center point: ${JSON.stringify(canvasDropPlacement)}`,
    );
    assert.deepEqual(pageErrors, []);
    assert.ok(
      browserApiResponses.some(
        (response) =>
          response.method === "POST" &&
          response.status === 201 &&
          response.url.endsWith(
            `/api/documents/${browserDocument.documentId}/assets/images`,
          ),
      ),
    );
    await context.close();
  }
});
