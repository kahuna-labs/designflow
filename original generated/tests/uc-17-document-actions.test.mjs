// UC-17 integration test. Run with: node tests/uc-17-document-actions.test.mjs
// It starts the real Fastify routes over an isolated temporary SQLite database
// and source directory, then calls them through the real library interface.
// Temporary accounts, documents, and source files are test fixtures only; the
// application requires durable SQLite revisions and owned source references.

import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer as createTcpServer } from "node:net";
import { fileURLToPath } from "node:url";

import Database from "better-sqlite3";
import Fastify from "fastify";
import { QueryClient } from "@tanstack/react-query";
import { createServer as createViteServer } from "vite";

const repositoryRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const savedEnvironment = {
  database: process.env.BACKEND_SQLITE_DATABASE_LOCATION,
  storage: process.env.BACKEND_SOURCE_STORAGE_LOCATION,
  frontendApi: process.env.VITE_FRONTEND_HTTP_API_BASE,
};
const originalFetch = globalThis.fetch;

const temporaryRoot = await mkdtemp(join(tmpdir(), "designflow-uc17-"));
let vite;
let api;
let database;
let ownerQueryClient;
let otherQueryClient;

async function reservePort() {
  const server = createTcpServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolveClose, reject) => {
    server.close((error) => (error ? reject(error) : resolveClose()));
  });
  return address.port;
}

function color(red, green, blue) {
  return { red, green, blue, alpha: 1 };
}

function layerBase(layerId, pageId, parentLayerId, siblingOrder, name, extra = {}) {
  return {
    layerId,
    pageId,
    parentLayerId,
    siblingOrder,
    name,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
    ...extra,
  };
}

function makeDesign(sharedSourceId, historicalSourceId) {
  const pageOne = randomUUID();
  const pageTwo = randomUUID();
  const frameOne = randomUUID();
  const frameTwo = randomUUID();
  const definitionOne = randomUUID();
  const definitionTwo = randomUUID();
  const rootOne = randomUUID();
  const rootTwo = randomUUID();
  const descendantOne = randomUUID();
  const descendantTwo = randomUUID();
  const memberOne = randomUUID();
  const memberTwo = randomUUID();
  const familyId = randomUUID();
  const interactionOne = randomUUID();
  const interactionTwo = randomUUID();
  const sharedImageLayerId = randomUUID();
  const historicalImageLayerId = randomUUID();
  const definitionInstanceId = randomUUID();
  const variantInstanceId = randomUUID();
  const guideId = randomUUID();

  const layers = {
    [frameOne]: {
      ...layerBase(frameOne, pageOne, null, 0, "Main screen"),
      kind: "frame",
      size: { width: 800, height: 600 },
      background: { kind: "solid", enabled: true, color: color(0.1, 0.2, 0.3) },
      stroke: null,
      shadow: null,
      cornerRadius: 0,
      clipContent: true,
      layout: { kind: "free" },
    },
    [frameTwo]: {
      ...layerBase(frameTwo, pageTwo, null, 0, "Details screen"),
      kind: "frame",
      size: { width: 640, height: 480 },
      background: null,
      stroke: null,
      shadow: null,
      cornerRadius: 0,
      clipContent: true,
      layout: { kind: "free" },
    },
    [rootOne]: {
      ...layerBase(rootOne, pageOne, null, 1, "Primary component"),
      kind: "component-definition",
      definitionId: definitionOne,
      size: { width: 120, height: 48 },
      background: null,
      stroke: null,
      shadow: null,
      cornerRadius: 4,
      clipContent: true,
      layout: { kind: "free" },
    },
    [descendantOne]: {
      ...layerBase(descendantOne, pageOne, rootOne, 0, "Primary content", {
        logicalDescendantId: randomUUID(),
      }),
      kind: "rectangle",
      size: { width: 100, height: 32 },
      appearance: {
        fill: { kind: "solid", enabled: true, color: color(0.8, 0.1, 0.2) },
        stroke: null,
        shadow: null,
      },
    },
    [rootTwo]: {
      ...layerBase(rootTwo, pageOne, null, 2, "Secondary component"),
      kind: "component-definition",
      definitionId: definitionTwo,
      size: { width: 120, height: 48 },
      background: null,
      stroke: null,
      shadow: null,
      cornerRadius: 4,
      clipContent: true,
      layout: { kind: "free" },
    },
    [descendantTwo]: {
      ...layerBase(descendantTwo, pageOne, rootTwo, 0, "Secondary content", {
        logicalDescendantId: randomUUID(),
      }),
      kind: "rectangle",
      size: { width: 100, height: 32 },
      appearance: { fill: null, stroke: null, shadow: null },
    },
    [definitionInstanceId]: {
      ...layerBase(definitionInstanceId, pageOne, null, 3, "Definition instance"),
      kind: "component-instance",
      component: { kind: "definition", definitionId: definitionOne },
      overrides: [],
    },
    [variantInstanceId]: {
      ...layerBase(variantInstanceId, pageOne, null, 4, "Variant instance"),
      kind: "component-instance",
      component: { kind: "variant-member", familyId, memberId: memberTwo },
      overrides: [],
    },
    [sharedImageLayerId]: {
      ...layerBase(sharedImageLayerId, pageOne, null, 5, "Shared image"),
      kind: "image",
      sourceId: sharedSourceId,
      size: { width: 64, height: 64 },
      fitting: "contain",
      cropSourceOffset: { x: 0, y: 0 },
      stroke: null,
      shadow: null,
    },
    ...(historicalSourceId === null
      ? {}
      : {
          [historicalImageLayerId]: {
            ...layerBase(historicalImageLayerId, pageTwo, null, 1, "Historical image"),
            kind: "image",
            sourceId: historicalSourceId,
            size: { width: 32, height: 32 },
            fitting: "cover",
            cropSourceOffset: { x: 0, y: 0 },
            stroke: null,
            shadow: null,
          },
        }),
  };

  return {
    pages: [
      { pageId: pageOne, name: "Main", guides: [{ guideId, orientation: "horizontal", coordinate: 40 }] },
      { pageId: pageTwo, name: "Details", guides: [] },
    ],
    layers,
    imageSourceIds: [sharedSourceId, ...(historicalSourceId === null ? [] : [historicalSourceId])],
    componentDefinitions: {
      [definitionOne]: { definitionId: definitionOne, rootLayerId: rootOne },
      [definitionTwo]: { definitionId: definitionTwo, rootLayerId: rootTwo },
    },
    variantFamilies: {
      [familyId]: {
        familyId,
        name: "Emphasis",
        propertyName: "style",
        memberValues: { [memberOne]: "primary", [memberTwo]: "secondary" },
        definitionIdsByMemberId: {
          [memberOne]: definitionOne,
          [memberTwo]: definitionTwo,
        },
        defaultMemberId: memberOne,
      },
    },
    prototype: {
      startFrameId: frameOne,
      interactions: {
        [interactionOne]: {
          interactionId: interactionOne,
          sourceLayerId: frameOne,
          trigger: "click",
          action: {
            kind: "navigate-to",
            destinationFrameId: frameTwo,
            animation: { kind: "instant" },
          },
        },
        [interactionTwo]: {
          interactionId: interactionTwo,
          sourceLayerId: variantInstanceId,
          trigger: "click",
          action: { kind: "change-variant", memberId: memberTwo },
        },
      },
    },
  };
}

async function main() {
  const port = await reservePort();
  const frontendPort = await reservePort();
  const apiBase = `http://127.0.0.1:${port}`;
  // localhost permits Chromium to send the production Secure session cookie
  // over this isolated loopback HTTP fixture.
  const frontendBase = `http://localhost:${frontendPort}`;
  process.env.BACKEND_SQLITE_DATABASE_LOCATION = join(temporaryRoot, "uc17.sqlite");
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(temporaryRoot, "source-storage");
  process.env.VITE_FRONTEND_HTTP_API_BASE = frontendBase;

  vite = await createViteServer({
    configFile: join(repositoryRoot, "apps/web/vite.config.ts"),
    root: join(repositoryRoot, "apps/web"),
    cacheDir: join(temporaryRoot, "vite-cache"),
    envPrefix: "VITE_",
    server: {
      host: "127.0.0.1",
      port: frontendPort,
      strictPort: true,
      proxy: { "/api": { target: apiBase, changeOrigin: false } },
    },
    appType: "spa",
  });

  const load = (path) => vite.ssrLoadModule(join(repositoryRoot, path));
  const [datastoreModule, transactionModule, authModule, authorizationModule,
    registrationModule, sessionModule, relayModule, cookieModule, operationModule,
    libraryRetrievalModule, revisionRetrievalModule, handlersModule, authGuardModule,
    csrfModule, routeHostModule, readinessModule, errorMapperModule, sourceStorageModule,
    libraryInterfaceModule] = await Promise.all([
    load("apps/api/src/db/sqlite-datastore.ts"),
    load("apps/api/src/db/sqlite-transaction-scope.ts"),
    load("apps/api/src/auth/account-authentication-producer.ts"),
    load("apps/api/src/auth/account-owned-resource-authorization-producer.ts"),
    load("apps/api/src/auth/account-registration-processor.ts"),
    load("apps/api/src/auth/account-session-management-processor.ts"),
    load("apps/api/src/auth/application-server-to-browser-authenticated-principal-relay.ts"),
    load("apps/api/src/auth/fastify-session-cookie-adapter.ts"),
    load("apps/api/src/documents/design-document-operation-processor.ts"),
    load("apps/api/src/documents/document-library-retrieval-processor.ts"),
    load("apps/api/src/documents/saved-revision-retrieval-processor.ts"),
    load("apps/api/src/http/fastify-api-route-handlers.ts"),
    load("apps/api/src/auth/fastify-session-authentication-guard.ts"),
    load("apps/api/src/http/fastify-csrf-origin-guard.ts"),
    load("apps/api/src/http/fastify-route-registration-host.ts"),
    load("apps/api/src/http/readiness-endpoint.ts"),
    load("apps/api/src/http/fastify-error-response-mapper.ts"),
    load("apps/api/src/storage/backend-source-file-storage.ts"),
    load("apps/web/src/data/queries/personal-document-library-interface.ts"),
  ]);

  database = new Database(process.env.BACKEND_SQLITE_DATABASE_LOCATION);
  database.pragma("foreign_keys = ON");
  database.exec(await readFile(join(repositoryRoot, "apps/api/src/persistence/schema.sql"), "utf8"));
  const transactionScope = new transactionModule.SqliteTransactionScope(database);
  const datastore = new datastoreModule.SQLiteDatastore(database, transactionScope);
  const authentication = new authModule.AccountAuthenticationProducer(datastore);
  const authorization = new authorizationModule.AccountOwnedResourceAuthorizationProducer(datastore, authentication);
  const cookieAdapter = new cookieModule.FastifySessionCookieAdapter();
  const operationProcessor = new operationModule.DesignDocumentOperationProcessor(authorization, datastore, transactionScope);
  const documentLibraryProcessor = new libraryRetrievalModule.DocumentLibraryRetrievalProcessor(authorization, datastore);
  const revisionProcessor = new revisionRetrievalModule.SavedRevisionRetrievalProcessor(authorization, datastore);
  const routeHandlers = new handlersModule.FastifyApiRouteHandlers(
    new registrationModule.AccountRegistrationProcessor(datastore, transactionScope),
    new sessionModule.AccountSessionManagementProcessor(authentication, datastore, transactionScope),
    new relayModule.ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
    cookieAdapter,
    operationProcessor,
    documentLibraryProcessor,
    revisionProcessor,
    undefined, undefined, undefined, undefined, undefined, undefined,
  );

  api = Fastify({ logger: false });
  const apiOperationTrace = [];
  api.addHook("onRequest", async (request) => {
    if (
      ["PATCH", "POST", "DELETE"].includes(request.method) &&
      request.url.startsWith("/api/documents/")
    ) {
      apiOperationTrace.push({ method: request.method, url: request.url });
    }
  });
  const sessionGuard = new authGuardModule.FastifySessionAuthenticationGuard(authentication, cookieAdapter);
  const csrfGuard = new csrfModule.FastifyCsrfOriginGuard();
  new routeHostModule.FastifyRouteRegistrationHost(api).register_fastify_participants(
    routeHandlers,
    new readinessModule.ReadinessEndpoint({ isReady: () => true }),
    sessionGuard,
    csrfGuard,
    cookieAdapter,
    new errorMapperModule.FastifyErrorResponseMapper(),
  );
  await api.listen({ host: "127.0.0.1", port });
  await vite.listen();

  const nativeFetch = globalThis.fetch.bind(globalThis);
  let browserCookie = "";
  const requestTrace = [];
  globalThis.fetch = async (input, init = {}) => {
    const headers = new Headers(init.headers);
    const method = (init.method ?? "GET").toUpperCase();
    if (browserCookie !== "") headers.set("Cookie", browserCookie);
    if (!["GET", "HEAD", "OPTIONS", "TRACE"].includes(method)) {
      headers.set("Origin", frontendBase);
    }
    requestTrace.push({ method, url: String(input), cookie: browserCookie });
    return nativeFetch(input, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(8000),
    });
  };

  async function apiRequest(cookie, method, path, body) {
    const headers = new Headers();
    if (cookie) headers.set("Cookie", cookie);
    if (!["GET", "HEAD", "OPTIONS", "TRACE"].includes(method)) {
      headers.set("Origin", apiBase);
    }
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await nativeFetch(`${apiBase}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8000),
    });
    const responseBody = response.status === 204 ? undefined : await response.json();
    return { response, body: responseBody };
  }

  function createAuthenticatedFixtureAccount(email) {
    // UC-17 begins with an authenticated actor. These records are test fixtures;
    // every action request still traverses the real active-session guard and uses
    // server-validated evidence for the ownership decision.
    const accountId = randomUUID();
    const sessionToken = randomBytes(32).toString("base64url");
    const sessionId = randomUUID();
    database.prepare(`
      INSERT INTO accounts (
        account_id, email, normalized_email, password_scheme, password_salt,
        password_digest, password_memory_kib, password_passes
      ) VALUES (?, ?, ?, 'argon2id', ?, ?, 19456, 2)
    `).run(accountId, email, email.toLowerCase(), randomBytes(16), randomBytes(32));
    database.prepare(`
      INSERT INTO account_sessions (session_id, account_id, token_verifier, state)
      VALUES (?, ?, ?, 'active')
    `).run(
      sessionId,
      accountId,
      createHash("sha256").update(sessionToken, "utf8").digest(),
    );
    return { accountId, cookie: `designflow_session=${sessionToken}` };
  }

  const owner = createAuthenticatedFixtureAccount("uc17-owner@example.test");
  const other = createAuthenticatedFixtureAccount("uc17-other@example.test");

  // The first protected document request verifies each fixture session through
  // FastifySessionAuthenticationGuard and AccountAuthenticationProducer.
  const created = await apiRequest(owner.cookie, "POST", "/api/documents", {
    kind: "blank",
    name: "Original",
  });
  assert.equal(created.response.status, 201);
  const documentId = created.body.documentId;
  let baseRevisionId = created.body.revisionId;
  const sharedSourceId = randomUUID();
  const historicalSourceId = randomUUID();
  const pngBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nxoAAAAASUVORK5CYII=", "base64");

  // Fixture-only setup: these two valid immutable source objects make duplicate
  // reference sharing and historical-reference deletion observable. Production
  // image upload, validation, and quota workflows are outside UC-17.
  for (const [sourceId, filename] of [
    [sharedSourceId, "shared.png"],
    [historicalSourceId, "historical.png"],
  ]) {
    const source = {
      sourceId,
      ownerAccountId: owner.accountId,
      filename,
      mediaType: "image/png",
      byteSize: pngBytes.byteLength,
      width: 1,
      height: 1,
      sha256: createHash("sha256").update(pngBytes).digest("hex"),
    };
    await sourceStorageModule.BackendSourceFileStorage.stageSourceBytes(sourceId, pngBytes);
    await sourceStorageModule.BackendSourceFileStorage.promoteStagedSource(sourceId);
    await datastore.insertImageSourceAndDocumentReference(source, documentId);
  }

  const historicalDesign = makeDesign(sharedSourceId, historicalSourceId);
  operationModule.validateDesignCompositionSnapshot(historicalDesign);
  const firstSave = await apiRequest(owner.cookie, "PATCH", `/api/documents/${documentId}/design`, {
    baseRevisionId,
    design: historicalDesign,
  });
  assert.equal(firstSave.response.status, 200, JSON.stringify(firstSave.body));
  baseRevisionId = firstSave.body.revisionId;

  const currentDesign = makeDesign(sharedSourceId, null);
  // Keep the IDs and content stable between the source's historical and current revisions.
  currentDesign.pages = historicalDesign.pages;
  currentDesign.layers = Object.fromEntries(
    Object.entries(historicalDesign.layers).filter(([, layer]) => layer.sourceId !== historicalSourceId),
  );
  currentDesign.componentDefinitions = historicalDesign.componentDefinitions;
  currentDesign.variantFamilies = historicalDesign.variantFamilies;
  currentDesign.prototype = historicalDesign.prototype;
  operationModule.validateDesignCompositionSnapshot(currentDesign);
  const secondSave = await apiRequest(owner.cookie, "PATCH", `/api/documents/${documentId}/design`, {
    baseRevisionId,
    design: currentDesign,
  });
  assert.equal(secondSave.response.status, 200, JSON.stringify(secondSave.body));
  baseRevisionId = secondSave.body.revisionId;
  // Test-only fixture date makes the required rename modification-time update observable.
  database.prepare("UPDATE documents SET modified_at = ? WHERE document_id = ?")
    .run("2000-01-01T00:00:00.000Z", documentId);

  ownerQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  otherQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ownerLibrary = new libraryInterfaceModule.PersonalDocumentLibraryInterface(ownerQueryClient);
  const otherLibrary = new libraryInterfaceModule.PersonalDocumentLibraryInterface(otherQueryClient);
  ownerLibrary.enableDocumentCollectionQuery(owner.accountId);
  otherLibrary.enableDocumentCollectionQuery(other.accountId);
  browserCookie = owner.cookie;
  let ownerRows = await ownerLibrary.retrieveCandidates(owner.accountId);
  assert.equal(ownerRows.length, 1);
  assert.equal(ownerRows[0].modifiedAt, "2000-01-01T00:00:00.000Z");

  // The library interface performs the real PATCH and trusts only its authorized refetch.
  await ownerLibrary.documentOperation({ documentId, operation: "rename_document", name: "  Renamed design  " });
  ownerRows = await ownerLibrary.retrieveCandidates(owner.accountId);
  const renamedRow = ownerRows.find((row) => row.documentId === documentId);
  assert.equal(renamedRow?.name, "Renamed design");
  assert.ok(Date.parse(renamedRow.modifiedAt) > Date.parse("2000-01-01T00:00:00.000Z"));

  // The library interface performs the real POST and discovers the copy by refetch.
  await ownerLibrary.documentOperation({ documentId, operation: "duplicate_document" });
  ownerRows = await ownerLibrary.retrieveCandidates(owner.accountId);
  const duplicateRow = ownerRows.find((row) => row.documentId !== documentId);
  assert.ok(duplicateRow);
  assert.equal(duplicateRow.name, "Renamed design (copy)");
  assert.equal(ownerRows.length, 2);

  const duplicateDocument = await datastore.findDocument(duplicateRow.documentId);
  const duplicateRevision = await datastore.findCurrentRevision(duplicateRow.documentId);
  assert.ok(duplicateDocument);
  assert.ok(duplicateRevision);
  assert.equal(duplicateDocument.ownerAccountId, owner.accountId);
  assert.equal(duplicateRevision.revisionNumber, 1);
  const duplicateDesign = duplicateRevision.design;
  assert.notEqual(duplicateRow.documentId, documentId);
  assert.deepEqual(duplicateDesign.pages.map(({ name, guides }) => ({ name, guides: guides.map(({ orientation, coordinate }) => ({ orientation, coordinate })) })), currentDesign.pages.map(({ name, guides }) => ({ name, guides: guides.map(({ orientation, coordinate }) => ({ orientation, coordinate })) })));
  assert.equal(duplicateDesign.layers[Object.keys(duplicateDesign.layers).find((id) => duplicateDesign.layers[id].kind === "frame")].background.color.red, 0.1);
  assert.deepEqual(duplicateDesign.imageSourceIds, currentDesign.imageSourceIds);
  assert.deepEqual(new Set(Object.keys(duplicateDesign.layers)).size, Object.keys(currentDesign.layers).length);
  assert.equal(Object.keys(duplicateDesign.componentDefinitions).length, 2);
  assert.equal(Object.keys(duplicateDesign.variantFamilies).length, 1);
  assert.equal(Object.keys(duplicateDesign.prototype.interactions).length, 2);

  const sourceLayerIds = new Set(Object.keys(currentDesign.layers));
  const copiedLayerIds = new Set(Object.keys(duplicateDesign.layers));
  const sourceLogicalDescendantIds = new Set(
    Object.values(currentDesign.layers)
      .map((layer) => layer.logicalDescendantId)
      .filter((id) => id !== undefined),
  );
  assert.equal([...copiedLayerIds].some((id) => sourceLayerIds.has(id)), false);
  const copiedPageIds = new Set(duplicateDesign.pages.map((page) => page.pageId));
  const sourcePageIds = new Set(currentDesign.pages.map((page) => page.pageId));
  for (const pageId of copiedPageIds) assert.equal(sourcePageIds.has(pageId), false);
  for (const layer of Object.values(duplicateDesign.layers)) {
    if (layer.logicalDescendantId !== undefined) {
      assert.equal(sourceLogicalDescendantIds.has(layer.logicalDescendantId), false);
    }
    assert.ok(copiedPageIds.has(layer.pageId));
    if (layer.parentLayerId !== null) assert.ok(duplicateDesign.layers[layer.parentLayerId]);
    if (layer.kind === "component-instance" && layer.component.kind === "definition") {
      assert.ok(duplicateDesign.componentDefinitions[layer.component.definitionId]);
    }
    if (layer.kind === "component-instance" && layer.component.kind === "variant-member") {
      const family = duplicateDesign.variantFamilies[layer.component.familyId];
      assert.ok(family && Object.hasOwn(family.memberValues, layer.component.memberId));
    }
  }
  for (const sourceId of Object.keys(currentDesign.componentDefinitions)) {
    assert.equal(duplicateDesign.componentDefinitions[sourceId], undefined);
  }
  for (const page of duplicateDesign.pages) {
    assert.equal(currentDesign.pages.some((source) => source.pageId === page.pageId), false);
    for (const guide of page.guides) {
      assert.equal(currentDesign.pages.some((sourcePage) => sourcePage.guides.some((source) => source.guideId === guide.guideId)), false);
    }
  }
  const copiedFamily = Object.values(duplicateDesign.variantFamilies)[0];
  assert.equal(currentDesign.variantFamilies[copiedFamily.familyId], undefined);
  for (const memberId of Object.keys(copiedFamily.memberValues)) {
    assert.equal(Object.values(currentDesign.variantFamilies).some((family) => Object.hasOwn(family.memberValues, memberId)), false);
  }
  for (const interactionId of Object.keys(currentDesign.prototype.interactions)) {
    assert.equal(duplicateDesign.prototype.interactions[interactionId], undefined);
  }
  for (const interaction of Object.values(duplicateDesign.prototype.interactions)) {
    assert.equal(sourceLayerIds.has(interaction.sourceLayerId), false);
    assert.ok(duplicateDesign.layers[interaction.sourceLayerId]);
    if (interaction.action.kind === "navigate-to") assert.ok(duplicateDesign.layers[interaction.action.destinationFrameId]);
    if (interaction.action.kind === "change-variant") {
      assert.ok(Object.values(duplicateDesign.variantFamilies).some((family) => Object.hasOwn(family.memberValues, interaction.action.memberId)));
    }
  }
  assert.equal(duplicateDesign.prototype.startFrameId === currentDesign.prototype.startFrameId, false);

  // A different authenticated account is denied all three operations; none changes durable state.
  browserCookie = other.cookie;
  await assert.rejects(
    otherLibrary.documentOperation({ documentId, operation: "rename_document", name: "Intruded" }),
    (error) => error.status === 403,
  );
  await assert.rejects(
    otherLibrary.documentOperation({ documentId, operation: "duplicate_document" }),
    (error) => error.status === 403,
  );
  await assert.rejects(
    otherLibrary.documentOperation({ documentId, operation: "delete_document" }),
    (error) => error.status === 403,
  );
  browserCookie = owner.cookie;
  const stillOwned = await datastore.findDocument(documentId);
  assert.ok(stillOwned);
  assert.equal(stillOwned.name, "Renamed design");
  assert.equal((await ownerLibrary.retrieveCandidates(owner.accountId)).length, 2);

  // The browser's credentials adapter is test-only. The real client still makes
  // ordinary HTTP requests; it merely carries the test session and same-origin evidence.
  const deleteRequestsBeforeConfirmation = requestTrace.filter(({ method, url, cookie }) =>
    method === "DELETE" && cookie === owner.cookie && url.endsWith(`/api/documents/${documentId}`),
  ).length;
  assert.equal(deleteRequestsBeforeConfirmation, 0);

  // Invoke the confirmed delete through the library interface, then assert the server's
  // transactional reference accounting preserves the duplicated source and frees history.
  await ownerLibrary.documentOperation({ documentId, operation: "delete_document" });
  ownerRows = await ownerLibrary.retrieveCandidates(owner.accountId);
  assert.equal(ownerRows.length, 1);
  assert.equal(ownerRows[0].documentId, duplicateRow.documentId);
  assert.equal(await datastore.hasRetainedImageSourceReferences(historicalSourceId), false);
  assert.equal(await datastore.hasRetainedImageSourceReferences(sharedSourceId), true);
  await assert.rejects(readFile(join(temporaryRoot, "source-storage", "source-objects", Buffer.from(historicalSourceId).toString("hex"))));
  await readFile(join(temporaryRoot, "source-storage", "source-objects", Buffer.from(sharedSourceId).toString("hex")));

  await ownerLibrary.documentOperation({ documentId: duplicateRow.documentId, operation: "delete_document" });
  ownerRows = await ownerLibrary.retrieveCandidates(owner.accountId);
  assert.equal(ownerRows.length, 0);
  assert.equal(await datastore.hasRetainedImageSourceReferences(sharedSourceId), false);
  await assert.rejects(readFile(join(temporaryRoot, "source-storage", "source-objects", Buffer.from(sharedSourceId).toString("hex"))));

  const playwrightEntry = process.env.UC17_PLAYWRIGHT_ENTRY;
  if (playwrightEntry !== undefined) {
    const chromiumExecutable = process.env.UC17_CHROMIUM_EXECUTABLE;
    assert.ok(chromiumExecutable, "UC17_CHROMIUM_EXECUTABLE is required for the browser check.");
    const { chromium } = await import(playwrightEntry);
    const browser = await chromium.launch({
      executablePath: chromiumExecutable,
      headless: true,
      args: ["--no-sandbox"],
    });

    try {
      const context = await browser.newContext();
      await context.addCookies([
        {
          name: "designflow_session",
          value: owner.cookie.slice("designflow_session=".length),
          url: frontendBase,
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
        },
      ]);
      const page = await context.newPage();
      const pageErrors = [];
      const browserApiResponses = [];
      const browserFailedRequests = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      page.on("response", (response) => {
        if (response.url().includes("/api/")) {
          browserApiResponses.push(`${response.status()} ${response.url()}`);
        }
      });
      page.on("requestfailed", (request) => {
        browserFailedRequests.push(`${request.url()}: ${request.failure()?.errorText ?? "failed"}`);
      });

      const browserDocument = await apiRequest(owner.cookie, "POST", "/api/documents", {
        kind: "blank",
        name: "Browser original",
      });
      assert.equal(browserDocument.response.status, 201);
      await ownerLibrary.retrieveCandidates(owner.accountId);
      apiOperationTrace.length = 0;

      await page.goto(frontendBase);
      try {
        await page.getByRole("button", { name: "Open Browser original" }).waitFor({ state: "visible", timeout: 8000 });
      } catch (error) {
        throw new Error(`${error.message}; url=${page.url()}; body=${(await page.locator("body").innerText()).slice(0, 1200)}; pageErrors=${JSON.stringify(pageErrors)}; cookies=${JSON.stringify(await context.cookies())}; api=${JSON.stringify(browserApiResponses)}; failed=${JSON.stringify(browserFailedRequests)}`);
      }

      await page.getByRole("button", { name: "Actions for Browser original", exact: true }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const deleteDialog = page.getByRole("dialog");
      await deleteDialog.getByRole("heading", { name: "Delete document?" }).waitFor({ state: "visible" });
      assert.equal(apiOperationTrace.filter((entry) => entry.method === "DELETE").length, 0);
      await deleteDialog.getByRole("button", { name: "Cancel" }).click();
      await deleteDialog.waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Open Browser original" }).waitFor({ state: "visible" });
      assert.equal(apiOperationTrace.filter((entry) => entry.method === "DELETE").length, 0);

      await page.getByRole("button", { name: "Actions for Browser original" }).click();
      await page.getByRole("menuitem", { name: "Rename" }).click();
      const renameDialog = page.getByRole("dialog");
      const nameInput = renameDialog.getByRole("textbox", { name: "Document name" });
      await nameInput.fill("Browser renamed");
      await renameDialog.getByRole("button", { name: "Rename" }).click();
      await page.getByRole("button", { name: "Open Browser renamed" }).waitFor({ state: "visible" });
      assert.ok(apiOperationTrace.some((entry) =>
        entry.method === "PATCH" && entry.url.endsWith(`/api/documents/${browserDocument.body.documentId}`),
      ));
      assert.ok(browserApiResponses.includes(`204 ${frontendBase}/api/documents/${browserDocument.body.documentId}`));

      await page.getByRole("button", { name: "Actions for Browser renamed", exact: true }).click();
      await page.getByRole("menuitem", { name: "Duplicate" }).click();
      await page.getByRole("button", { name: "Open Browser renamed (copy)" }).waitFor({ state: "visible" });
      assert.ok(apiOperationTrace.some((entry) =>
        entry.method === "POST" && entry.url.endsWith(`/api/documents/${browserDocument.body.documentId}/duplicate`),
      ));
      assert.ok(browserApiResponses.includes(`204 ${frontendBase}/api/documents/${browserDocument.body.documentId}/duplicate`));

      await page.getByRole("button", { name: "Actions for Browser renamed", exact: true }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const confirmedDeleteDialog = page.getByRole("dialog");
      await confirmedDeleteDialog.getByRole("heading", { name: "Delete document?" }).waitFor({ state: "visible" });
      const deleteResponse = page.waitForResponse((response) =>
        response.request().method() === "DELETE" &&
        response.url().endsWith(`/api/documents/${browserDocument.body.documentId}`),
      );
      await confirmedDeleteDialog.getByRole("button", { name: "Delete" }).click();
      assert.equal((await deleteResponse).status(), 204);
      await page.getByRole("button", { name: "Open Browser renamed" }).waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Open Browser renamed (copy)" }).waitFor({ state: "visible" });
      assert.equal(
        apiOperationTrace.filter((entry) => entry.method === "DELETE" && entry.url.endsWith(`/api/documents/${browserDocument.body.documentId}`)).length,
        1,
      );
      assert.ok(browserApiResponses.includes(`204 ${frontendBase}/api/documents/${browserDocument.body.documentId}`));
      assert.deepEqual(pageErrors, []);

      const browserCopy = (await ownerLibrary.retrieveCandidates(owner.accountId))
        .find((row) => row.documentId !== browserDocument.body.documentId);
      assert.ok(browserCopy);
      await ownerLibrary.documentOperation({ documentId: browserCopy.documentId, operation: "delete_document" });
      await page.close();
      await context.close();
    } finally {
      await browser.close();
    }
  }

  // The API integration does not mount React. Guard the UI event wiring here: menu
  // selection opens confirmation, only the confirmation handler submits deletion,
  // and cancellation/close clears the target without a mutation.
  const librarySource = await readFile(join(repositoryRoot, "apps/web/src/library/DocumentLibrary.tsx"), "utf8");
  assert.match(librarySource, /if \(action === "delete"\) \{\s*setDeleteTarget\(target\);\s*return;/);
  assert.match(librarySource, /async function handleDeleteConfirmation\(\)[\s\S]*?operation: "delete_document"/);
  assert.match(librarySource, /function handleCancelDeleteConfirmation\([\s\S]*?setDeleteTarget\(null\)/);
  assert.match(librarySource, /onClick=\{\(\) => void handleDeleteConfirmation\(\)\}/);
  assert.match(librarySource, /onClose=\{\(\) => setDeleteTarget\(null\)\}/);

  console.log("UC-17 document actions: owner operations, denial, duplicate remapping, collection reconciliation, confirmation wiring, and source cleanup passed.");
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  ownerQueryClient?.clear();
  otherQueryClient?.clear();
  if (api) await api.close();
  if (database?.open) database.close();
  if (vite) await vite.close();
  await rm(temporaryRoot, { recursive: true, force: true });
  if (savedEnvironment.database === undefined) delete process.env.BACKEND_SQLITE_DATABASE_LOCATION;
  else process.env.BACKEND_SQLITE_DATABASE_LOCATION = savedEnvironment.database;
  if (savedEnvironment.storage === undefined) delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
  else process.env.BACKEND_SOURCE_STORAGE_LOCATION = savedEnvironment.storage;
  if (savedEnvironment.frontendApi === undefined) delete process.env.VITE_FRONTEND_HTTP_API_BASE;
  else process.env.VITE_FRONTEND_HTTP_API_BASE = savedEnvironment.frontendApi;
}
