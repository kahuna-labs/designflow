import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

import Fastify from "fastify";
import Database from "better-sqlite3";
import { createServer } from "vite";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

async function sendJson(
  origin,
  method,
  url,
  body,
  cookie = "",
) {
  const target = new URL(url, origin);
  const headers = new Headers({
    origin: target.origin,
    ...(body === undefined ? {} : { "content-type": "application/json" }),
    ...(cookie === "" ? {} : { cookie }),
  });
  const response = await fetch(target, {
    method,
    headers,
    signal: AbortSignal.timeout(8000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.text(), headers: response.headers };
}

async function chooseApiPort() {
  const probe = createNetServer();
  await new Promise((resolveProbe, rejectProbe) => {
    probe.once("error", rejectProbe);
    probe.listen(0, "127.0.0.1", resolveProbe);
  });
  const address = probe.address();
  if (address === null || typeof address === "string") {
    throw new Error("Could not reserve a local API port for the UC-15 save fixture.");
  }
  await new Promise((resolveClose, rejectClose) => {
    probe.close((error) => error ? rejectClose(error) : resolveClose());
  });
  return address.port;
}

async function run() {
  const connection = new Database(":memory:");
  connection.pragma("foreign_keys = ON");
  connection.exec(await readFile(resolve(repositoryRoot, "apps/api/src/persistence/schema.sql"), "utf8"));
  const previousApiBase = process.env.VITE_FRONTEND_HTTP_API_BASE;
  const previousFontFace = Reflect.get(globalThis, "FontFace");
  const previousDocument = Reflect.get(globalThis, "document");
  const originalFetch = globalThis.fetch;
  const temporaryViteCache = await mkdtemp(join(tmpdir(), "uc15-page-save-vite-"));
  const apiPort = await chooseApiPort();
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  let viteServer;
  let app;

  try {
    // Test-only infrastructure: an in-memory database and local Fastify listener provide a disposable account, document, and revision store. The browser acceptance flow remains in uc-15-manage-document-pages.browser.tsx.
    const apiModules = async (path) => viteServer.ssrLoadModule(`/@fs${resolve(repositoryRoot, "apps/api/src", path)}`);
    viteServer = await createServer({
      configFile: resolve(repositoryRoot, "apps/web/vite.config.ts"),
      cacheDir: temporaryViteCache,
      define: { "import.meta.env.VITE_FRONTEND_HTTP_API_BASE": JSON.stringify(apiOrigin) },
      server: { middlewareMode: true, fs: { allow: [repositoryRoot] } },
      appType: "custom",
      logLevel: "silent",
      ssr: { noExternal: ["paper", "react-router-dom"] },
      // Test-only boundaries keep unused canvas geometry and router imports from loading in SSR. Geometry methods throw if reached; the empty page and save path do not use geometry, and neither boundary substitutes page or save behavior.
      plugins: [{
        name: "uc15-save-unused-editor-boundaries",
        enforce: "pre",
        resolveId(source) {
          if (source.endsWith("paper-js-geometry-adapter")) {
            return "\0uc15-save-geometry-boundary";
          }
          if (source === "react-router-dom") return "\0uc15-save-router-boundary";
          return null;
        },
        load(id) {
          if (id === "\0uc15-save-geometry-boundary") {
            return "export class PaperJsGeometryAdapter { getAuthoredLayerBounds() { throw new Error('UC-15 save must not invoke geometry.'); } getEditableLayerBounds() { throw new Error('UC-15 save must not invoke geometry.'); } resizeVectorPath() { throw new Error('UC-15 save must not invoke geometry.'); } }";
          }
          if (id === "\0uc15-save-router-boundary") {
            return "export function useBlocker() { throw new Error('UC-15 save must not invoke editor navigation.'); }";
          }
          return null;
        },
      }],
    });

    const [
      { SqliteTransactionScope },
      { SQLiteDatastore },
      { AccountAuthenticationProducer },
      { AccountOwnedResourceAuthorizationProducer },
      { AccountRegistrationProcessor },
      { AccountSessionManagementProcessor },
      { FastifySessionCookieAdapter },
      { ApplicationServerToBrowserAuthenticatedPrincipalRelay },
      { SavedRevisionRetrievalProcessor },
      { DesignDocumentOperationProcessor },
      { DocumentLibraryRetrievalProcessor },
      { FastifyApiRouteHandlers },
      { FastifyRouteRegistrationHost },
      { FastifySessionAuthenticationGuard },
      { FastifyCsrfOriginGuard },
      { FastifyErrorResponseMapper },
      { ReadinessEndpoint },
    ] = await Promise.all([
      apiModules("db/sqlite-transaction-scope.ts"),
      apiModules("db/sqlite-datastore.ts"),
      apiModules("auth/account-authentication-producer.ts"),
      apiModules("auth/account-owned-resource-authorization-producer.ts"),
      apiModules("auth/account-registration-processor.ts"),
      apiModules("auth/account-session-management-processor.ts"),
      apiModules("auth/fastify-session-cookie-adapter.ts"),
      apiModules("auth/application-server-to-browser-authenticated-principal-relay.ts"),
      apiModules("documents/saved-revision-retrieval-processor.ts"),
      apiModules("documents/design-document-operation-processor.ts"),
      apiModules("documents/document-library-retrieval-processor.ts"),
      apiModules("http/fastify-api-route-handlers.ts"),
      apiModules("http/fastify-route-registration-host.ts"),
      apiModules("auth/fastify-session-authentication-guard.ts"),
      apiModules("http/fastify-csrf-origin-guard.ts"),
      apiModules("http/fastify-error-response-mapper.ts"),
      apiModules("http/readiness-endpoint.ts"),
    ]);

    const transactionScope = new SqliteTransactionScope(connection);
    const datastore = new SQLiteDatastore(connection, transactionScope);
    const authentication = new AccountAuthenticationProducer(datastore);
    const authorization = new AccountOwnedResourceAuthorizationProducer(datastore, authentication);
    const registration = new AccountRegistrationProcessor(datastore, transactionScope);
    const sessions = new AccountSessionManagementProcessor(authentication, datastore, transactionScope);
    const cookieAdapter = new FastifySessionCookieAdapter();
    const savedRevisionRetrieval = new SavedRevisionRetrievalProcessor(authorization, datastore);
    const documentOperations = new DesignDocumentOperationProcessor(authorization, datastore, transactionScope);

    app = Fastify();
    const handlers = new FastifyApiRouteHandlers(
      registration,
      sessions,
      new ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
      cookieAdapter,
      documentOperations,
      new DocumentLibraryRetrievalProcessor(authorization, datastore),
      savedRevisionRetrieval,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    );
    new FastifyRouteRegistrationHost(app).register_fastify_participants(
      handlers,
      new ReadinessEndpoint({ isReady: () => true }),
      new FastifySessionAuthenticationGuard(authentication, cookieAdapter),
      new FastifyCsrfOriginGuard(),
      cookieAdapter,
      new FastifyErrorResponseMapper(),
    );
    await app.listen({ host: "127.0.0.1", port: apiPort });

    const registrationResult = await sendJson(apiOrigin, "POST", "/api/accounts", {
      email: "owner-uc15@example.test",
      password: "owner-password",
    });
    assert.equal(registrationResult.status, 201, registrationResult.body);
    const signIn = await sendJson(apiOrigin, "POST", "/api/auth/sign-in", {
      email: "owner-uc15@example.test",
      password: "owner-password",
    });
    assert.equal(signIn.status, 204, signIn.body);
    const cookie = signIn.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);
    const createdResponse = await sendJson(
      apiOrigin,
      "POST",
      "/api/documents",
      { kind: "blank", name: "UC-15 page persistence fixture" },
      cookie,
    );
    assert.equal(createdResponse.status, 201, createdResponse.body);
    const created = JSON.parse(createdResponse.body);

    process.env.VITE_FRONTEND_HTTP_API_BASE = apiOrigin;
    globalThis.fetch = async (input, init) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const headers = new Headers(init?.headers);
      headers.set("origin", new URL(requestUrl).origin);
      if (!headers.has("cookie")) headers.set("cookie", cookie);
      return originalFetch(input, { ...init, headers });
    };
    // Test-only platform shim: the save interface imports text/font modules but the blank fixture has no text layers and the editor is not rendered.
    Reflect.set(globalThis, "FontFace", class { async load() { return this; } });
    Reflect.set(globalThis, "document", {
      fonts: { add: () => undefined },
      querySelector: () => null,
      createElement: () => ({ setAttribute: () => undefined }),
    });

    const { DesignDocumentInterface } = await viteServer.ssrLoadModule("/src/data/api/design-document-interface.ts");
    const { DocumentPageManagementProcessor } = await viteServer.ssrLoadModule("/src/editor/pages/document-page-management-processor.ts");
    const { useDesignStore } = await viteServer.ssrLoadModule("/src/state/useDesignStore.ts");
    const designDocument = new DesignDocumentInterface();
    designDocument.installCreatedDocument(created);

    new DocumentPageManagementProcessor().createPage();
    const localDraft = useDesignStore.getState().getOpenDesignDraftProjection();
    assert.equal(localDraft?.isDirty, true);
    assert.equal(localDraft?.currentDesign.pages.length, 2);

    const savedRevisionId = await designDocument.saveDocument();
    assert.ok(savedRevisionId);
    const acknowledged = useDesignStore.getState().getOpenDesignDraftProjection();
    assert.equal(acknowledged?.acknowledgedRevisionId, savedRevisionId);
    assert.equal(acknowledged?.acknowledgedDesign.pages.length, 2);
    assert.equal(acknowledged?.isDirty, false);

    const persistedResponse = await sendJson(
      apiOrigin,
      "GET",
      `/api/documents/${created.documentId}`,
      undefined,
      cookie,
    );
    assert.equal(persistedResponse.status, 200, persistedResponse.body);
    const persisted = JSON.parse(persistedResponse.body);
    assert.equal(persisted.revisionId, savedRevisionId);
    assert.equal(persisted.design.pages.length, 2);
    assert.deepEqual(persisted.design.pages, acknowledged.acknowledgedDesign.pages);
    process.stdout.write("UC-15 save passed: the page created by the page processor reached an owned saved revision through DesignDocumentInterface.\n");
  } finally {
    globalThis.fetch = originalFetch;
    if (previousApiBase === undefined) delete process.env.VITE_FRONTEND_HTTP_API_BASE;
    else process.env.VITE_FRONTEND_HTTP_API_BASE = previousApiBase;
    if (previousFontFace === undefined) Reflect.deleteProperty(globalThis, "FontFace");
    else Reflect.set(globalThis, "FontFace", previousFontFace);
    if (previousDocument === undefined) Reflect.deleteProperty(globalThis, "document");
    else Reflect.set(globalThis, "document", previousDocument);
    await viteServer?.close();
    await app?.close();
    connection.close();
    await rm(temporaryViteCache, { recursive: true, force: true });
  }
}

void run().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});

