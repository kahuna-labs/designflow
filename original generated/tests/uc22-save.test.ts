import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { test } from "node:test";

import Fastify from "fastify";
import Database from "better-sqlite3";
import { createServer } from "vite";

import { AccountAuthenticationProducer } from "../apps/api/src/auth/account-authentication-producer.js";
import { AccountOwnedResourceAuthorizationProducer } from "../apps/api/src/auth/account-owned-resource-authorization-producer.js";
import { AccountRegistrationProcessor } from "../apps/api/src/auth/account-registration-processor.js";
import { AccountSessionManagementProcessor } from "../apps/api/src/auth/account-session-management-processor.js";
import { FastifySessionAuthenticationGuard } from "../apps/api/src/auth/fastify-session-authentication-guard.js";
import { FastifySessionCookieAdapter } from "../apps/api/src/auth/fastify-session-cookie-adapter.js";
import { ApplicationServerToBrowserAuthenticatedPrincipalRelay } from "../apps/api/src/auth/application-server-to-browser-authenticated-principal-relay.js";
import { SqliteTransactionScope } from "../apps/api/src/db/sqlite-transaction-scope.js";
import { SQLiteDatastore } from "../apps/api/src/db/sqlite-datastore.js";
import { DesignDocumentOperationProcessor } from "../apps/api/src/documents/design-document-operation-processor.js";
import { DocumentLibraryRetrievalProcessor } from "../apps/api/src/documents/document-library-retrieval-processor.js";
import { SavedRevisionRetrievalProcessor } from "../apps/api/src/documents/saved-revision-retrieval-processor.js";
import { FastifyApiRouteHandlers } from "../apps/api/src/http/fastify-api-route-handlers.js";
import { FastifyCsrfOriginGuard } from "../apps/api/src/http/fastify-csrf-origin-guard.js";
import { FastifyErrorResponseMapper } from "../apps/api/src/http/fastify-error-response-mapper.js";
import { FastifyRouteRegistrationHost } from "../apps/api/src/http/fastify-route-registration-host.js";
import { ReadinessEndpoint } from "../apps/api/src/http/readiness-endpoint.js";

interface JsonResponse {
  statusCode: number;
  payload: string;
  headers: Headers;
}

async function sendJson(
  apiOrigin: string,
  method: "GET" | "POST" | "PATCH",
  url: string,
  body?: unknown,
  cookie?: string,
): Promise<JsonResponse> {
  const headers = new Headers({
    origin: new URL(apiOrigin).origin,
    ...(body === undefined ? {} : { "content-type": "application/json" }),
    ...(cookie === undefined ? {} : { cookie }),
  });
  let response: Response;
  try {
    response = await fetch(new URL(url, apiOrigin), {
      method,
      headers,
      signal: AbortSignal.timeout(8_000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new Error(`${method} ${url} did not complete through Fastify.`, {
      cause: error,
    });
  }
  return {
    statusCode: response.status,
    payload: await response.text(),
    headers: response.headers,
  };
}

test("UC-22 saves, rejects denied and stale writes, reloads the current revision, and retains 20 revisions", async () => {
  // Test-only fixtures: the in-memory SQLite database and two local accounts
  // establish real ownership and session conditions. The Fastify API, auth,
  // save processor, validator, datastore, and browser save interface are real.
  // Unrelated export/media/template collaborators are omitted because these
  // routes are not invoked by UC-22. The local listener and fetch wrapper below
  // supply the cookie jar and same-origin headers a browser supplies itself.
  const connection = new Database(":memory:");
  connection.pragma("foreign_keys = ON");
  connection.exec(
    await readFile(
      new URL("../apps/api/src/persistence/schema.sql", import.meta.url),
      "utf8",
    ),
  );
  const transactionScope = new SqliteTransactionScope(connection);
  const datastore = new SQLiteDatastore(connection, transactionScope);
  const authentication = new AccountAuthenticationProducer(datastore);
  const authorization = new AccountOwnedResourceAuthorizationProducer(
    datastore,
    authentication,
  );
  const registration = new AccountRegistrationProcessor(
    datastore,
    transactionScope,
  );
  const sessions = new AccountSessionManagementProcessor(
    authentication,
    datastore,
    transactionScope,
  );
  const sessionCookieAdapter = new FastifySessionCookieAdapter();
  const savedRevisionRetrieval = new SavedRevisionRetrievalProcessor(
    authorization,
    datastore,
  );
  const designDocumentOperations = new DesignDocumentOperationProcessor(
    authorization,
    datastore,
    transactionScope,
  );
  const app = Fastify();
  const temporaryViteCache = await mkdtemp(join(tmpdir(), "uc22-save-vite-"));
  let viteServer: Awaited<ReturnType<typeof createServer>> | undefined;
  let sessionCookie = "";
  const originalFetch = globalThis.fetch;
  const previousApiBase = process.env.VITE_FRONTEND_HTTP_API_BASE;
  const previousFontFace = Reflect.get(globalThis, "FontFace");
  const previousDocument = Reflect.get(globalThis, "document");

  try {
    const handler = new FastifyApiRouteHandlers(
      registration,
      sessions,
      new ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
      sessionCookieAdapter,
      designDocumentOperations,
      new DocumentLibraryRetrievalProcessor(authorization, datastore),
      savedRevisionRetrieval,
      undefined as never,
      undefined as never,
      undefined as never,
      undefined as never,
      undefined as never,
      undefined as never,
    );
    const readiness = new ReadinessEndpoint({ isReady: () => true } as never);
    new FastifyRouteRegistrationHost(app).register_fastify_participants(
      handler,
      readiness,
      new FastifySessionAuthenticationGuard(authentication, sessionCookieAdapter),
      new FastifyCsrfOriginGuard(),
      sessionCookieAdapter,
      new FastifyErrorResponseMapper(),
    );
    const apiOrigin = await app.listen({ host: "127.0.0.1", port: 0 });

    const ownerRegistration = await sendJson(apiOrigin, "POST", "/api/accounts", {
      email: "owner@example.test",
      password: "owner-password",
    });
    assert.equal(
      ownerRegistration.statusCode,
      201,
      `${apiOrigin}: ${ownerRegistration.payload}`,
    );
    const otherRegistration = await sendJson(apiOrigin, "POST", "/api/accounts", {
      email: "other@example.test",
      password: "other-password",
    });
    assert.equal(otherRegistration.statusCode, 201);

    const ownerSignIn = await sendJson(
      apiOrigin,
      "POST",
      "/api/auth/sign-in",
      { email: "owner@example.test", password: "owner-password" },
    );
    assert.equal(ownerSignIn.statusCode, 204);
    const ownerSetCookie = ownerSignIn.headers.get("set-cookie");
    assert.ok(ownerSetCookie);
    sessionCookie = ownerSetCookie.split(";", 1)[0]!;

    const otherSignIn = await sendJson(
      apiOrigin,
      "POST",
      "/api/auth/sign-in",
      { email: "other@example.test", password: "other-password" },
    );
    assert.equal(otherSignIn.statusCode, 204);
    const otherSetCookie = otherSignIn.headers.get("set-cookie");
    assert.ok(otherSetCookie);
    const otherCookie = otherSetCookie.split(";", 1)[0]!;

    const sessionCheck = await sendJson(
      apiOrigin,
      "GET",
      "/api/auth/session",
      undefined,
      sessionCookie,
    );
    assert.equal(sessionCheck.statusCode, 200);
    assert.equal(
      (JSON.parse(sessionCheck.payload) as { kind: string }).kind,
      "authenticated",
    );

    const createdResponse = await sendJson(
      apiOrigin,
      "POST",
      "/api/documents",
      { kind: "blank", name: "UC-22 save fixture" },
      sessionCookie,
    );
    assert.equal(createdResponse.statusCode, 201);
    const created = JSON.parse(createdResponse.payload) as {
      documentId: string;
      revisionId: string;
      name: string;
      design: { pages: Array<{ pageId: string; name: string }> };
    };

    const competingOwnerAttempt = await sendJson(
      apiOrigin,
      "PATCH",
      `/api/documents/${created.documentId}/design`,
      {
        baseRevisionId: created.revisionId,
        design: created.design,
      },
      otherCookie,
    );
    assert.equal(competingOwnerAttempt.statusCode, 403);
    assert.equal(
      (await datastore.findCurrentRevision(created.documentId as never))?.revisionId,
      created.revisionId,
    );

    const invalidDesignAttempt = await sendJson(
      apiOrigin,
      "PATCH",
      `/api/documents/${created.documentId}/design`,
      { baseRevisionId: created.revisionId, design: { pages: [] } },
      sessionCookie,
    );
    assert.equal(invalidDesignAttempt.statusCode, 400);
    assert.equal(
      (await datastore.findCurrentRevision(created.documentId as never))?.revisionId,
      created.revisionId,
    );

    process.env.VITE_FRONTEND_HTTP_API_BASE = apiOrigin;
    viteServer = await createServer({
      configFile: resolve("apps/web/vite.config.ts"),
      cacheDir: temporaryViteCache,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "silent",
      resolve: {
        alias: [
          {
            find: "react-router-dom",
            replacement: resolve("tests/fixtures/react-router-dom-interop.mjs"),
          },
        ],
      },
      plugins: [
        {
          name: "uc22-unused-editor-boundaries",
          enforce: "pre",
          resolveId(source, importer) {
            if (
              source === "../../editor/export/ExportJobInterface" &&
              importer?.endsWith("/data/api/design-document-interface.ts")
            ) {
              return "\0uc22-save-test-export-boundary";
            }
            if (
              source.endsWith("paper-js-geometry-adapter")
            ) {
              return "\0uc22-save-test-geometry-boundary";
            }
            return null;
          },
          load(id) {
            if (id === "\0uc22-save-test-export-boundary") {
              // Export is outside UC-22. If the save path starts it, the test
              // fails instead of silently substituting export behavior.
              return "export async function submitCapturedExport() { throw new Error('UC-22 save unexpectedly invoked export.'); }";
            }
            if (id === "\0uc22-save-test-geometry-boundary") {
              // Geometry is not exercised by save. A call into this boundary
              // has no implementation and therefore fails the test.
              return "export class PaperJsGeometryAdapter {}";
            }
            return null;
          },
        },
      ],
    });
    globalThis.fetch = async (input, init) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const headers = new Headers(init?.headers);
      headers.set("origin", new URL(requestUrl).origin);
      if (!headers.has("cookie")) {
        headers.set("cookie", sessionCookie);
      }
      return originalFetch(input, { ...init, headers });
    };

    // The Node test runner has no browser DOM/font APIs. This test has no text
    // layers and does not render UI; the small platform shim only lets Vite
    // evaluate the frontend module imports needed to exercise the save flow.
    Reflect.set(
      globalThis,
      "FontFace",
      class TestFontFace {
        async load(): Promise<this> {
          return this;
        }
      },
    );
    Reflect.set(globalThis, "document", {
      fonts: { add: () => undefined },
      querySelector: () => null,
      createElement: () => ({ setAttribute: () => undefined }),
    });

    const { DesignDocumentInterface } = await viteServer.ssrLoadModule(
      "/src/data/api/design-document-interface.ts",
    );
    const { useDesignStore } = await viteServer.ssrLoadModule(
      "/src/state/useDesignStore.ts",
    );
    const { DocumentPageManagementProcessor } = await viteServer.ssrLoadModule(
      "/src/editor/pages/document-page-management-processor.ts",
    );
    const designDocument = new DesignDocumentInterface();
    designDocument.installCreatedDocument(created);

    new DocumentPageManagementProcessor().renamePage(
      created.design.pages[0]!.pageId,
      "Saved by the editor interface",
    );
    const guideDesign = structuredClone(
      useDesignStore.getState().getOpenDesignDraftProjection()!.currentDesign,
    );
    guideDesign.pages[0]!.guides.push({
      guideId: "guide-uc5-save-reload",
      orientation: "vertical",
      coordinate: 48.5,
    });
    useDesignStore.getState().commitValidatedCommand(guideDesign);
    const localBeforeSave = useDesignStore
      .getState()
      .getOpenDesignDraftProjection();
    assert.equal(localBeforeSave?.isDirty, true);

    const acknowledgedRevision = await designDocument.saveDocument();
    assert.ok(acknowledgedRevision);
    const saved = useDesignStore.getState().getOpenDesignDraftProjection();
    assert.equal(saved?.acknowledgedRevisionId, acknowledgedRevision);
    assert.equal(saved?.isDirty, false);
    assert.equal(saved?.acknowledgedDesign.pages[0]?.name, "Saved by the editor interface");
    assert.deepEqual(saved?.acknowledgedDesign.pages[0]?.guides, [
      { guideId: "guide-uc5-save-reload", orientation: "vertical", coordinate: 48.5 },
    ]);

    const externallyEditedDesign = structuredClone(saved!.acknowledgedDesign);
    externallyEditedDesign.pages[0]!.name = "Saved from the other tab";
    const externalSave = await sendJson(
      apiOrigin,
      "PATCH",
      `/api/documents/${created.documentId}/design`,
      {
        baseRevisionId: acknowledgedRevision,
        design: externallyEditedDesign,
      },
      sessionCookie,
    );
    assert.equal(externalSave.statusCode, 200);
    const externalRevisionId = (
      JSON.parse(externalSave.payload) as { revisionId: string }
    ).revisionId;
    const externalRead = await sendJson(
      apiOrigin,
      "GET",
      `/api/documents/${created.documentId}`,
      undefined,
      sessionCookie,
    );
    assert.equal(externalRead.statusCode, 200, externalRead.payload);
    assert.equal(
      (JSON.parse(externalRead.payload) as { revisionId: string }).revisionId,
      externalRevisionId,
    );
    assert.deepEqual(
      (JSON.parse(externalRead.payload) as { design: { pages: Array<{ guides: unknown[] }> } }).design.pages[0]?.guides,
      [{ guideId: "guide-uc5-save-reload", orientation: "vertical", coordinate: 48.5 }],
      "The saved revision read must return the authored page guide.",
    );

    new DocumentPageManagementProcessor().renamePage(
      created.design.pages[0]!.pageId,
      "Unsaved local conflict work",
    );
    const localBeforeConflict = useDesignStore
      .getState()
      .getOpenDesignDraftProjection();
    assert.equal(localBeforeConflict?.isDirty, true);
    const staleSave = await designDocument.saveDocument();
    assert.equal(staleSave, null);
    assert.equal(designDocument.getSnapshot().saveOperation.state, "conflicted");
    assert.equal(
      useDesignStore.getState().getOpenDesignDraftProjection()?.acknowledgedRevisionId,
      acknowledgedRevision,
    );
    assert.equal(
      useDesignStore.getState().getOpenDesignDraftProjection()?.currentDesign.pages[0]?.name,
      "Unsaved local conflict work",
    );

    const currentConflictDesign = structuredClone(
      useDesignStore.getState().getOpenDesignDraftProjection()!.currentDesign,
    );
    const recoveryCopy = await designDocument.createDocument({
      kind: "save-as-new",
      name: "UC-22 recovery copy",
      design: currentConflictDesign,
    });
    assert.notEqual(recoveryCopy.documentId, created.documentId);
    const recoveryCopyRead = await sendJson(
      apiOrigin,
      "GET",
      `/api/documents/${recoveryCopy.documentId}`,
      undefined,
      sessionCookie,
    );
    assert.equal(recoveryCopyRead.statusCode, 200, recoveryCopyRead.payload);
    assert.deepEqual(
      (JSON.parse(recoveryCopyRead.payload) as { design: unknown }).design,
      currentConflictDesign,
    );
    assert.equal(
      (await datastore.findCurrentRevision(created.documentId as never))?.revisionId,
      externalRevisionId,
    );

    await designDocument.prepareConflictReload();
    assert.equal(
      designDocument.getSnapshot().reloadConfirmationOpen,
      true,
      JSON.stringify(designDocument.getSnapshot()),
    );
    designDocument.cancelReloadIntent();
    assert.equal(designDocument.getSnapshot().reloadConfirmationOpen, false);
    assert.equal(designDocument.getSnapshot().saveOperation.state, "conflicted");
    assert.equal(
      useDesignStore.getState().getOpenDesignDraftProjection()?.currentDesign.pages[0]?.name,
      "Unsaved local conflict work",
    );
    await designDocument.prepareConflictReload();
    assert.equal(designDocument.getSnapshot().reloadConfirmationOpen, true);
    await designDocument.confirmConflictReload();
    const reloaded = useDesignStore.getState().getOpenDesignDraftProjection();
    assert.equal(reloaded?.acknowledgedRevisionId, externalRevisionId);
    assert.equal(reloaded?.acknowledgedDesign.pages[0]?.name, "Saved from the other tab");
    assert.equal(reloaded?.currentDesign.pages[0]?.name, "Saved from the other tab");
    assert.deepEqual(reloaded?.currentDesign.pages[0]?.guides, [
      { guideId: "guide-uc5-save-reload", orientation: "vertical", coordinate: 48.5 },
    ]);
    assert.equal(reloaded?.isDirty, false);
    assert.equal(designDocument.getSnapshot().saveOperation.state, "idle");

    const staleBaseRetry = await sendJson(
      apiOrigin,
      "PATCH",
      `/api/documents/${created.documentId}/design`,
      {
        baseRevisionId: acknowledgedRevision,
        design: externallyEditedDesign,
      },
      sessionCookie,
    );
    assert.equal(staleBaseRetry.statusCode, 409);
    assert.equal(
      (await datastore.findCurrentRevision(created.documentId as never))?.revisionId,
      externalRevisionId,
    );

    let baseRevisionId = externalRevisionId;
    let savedDesign = externallyEditedDesign;
    for (let index = 0; index < 20; index += 1) {
      savedDesign = structuredClone(savedDesign);
      savedDesign.pages[0]!.name = `Retained revision ${index + 1}`;
      const response = await sendJson(
        apiOrigin,
        "PATCH",
        `/api/documents/${created.documentId}/design`,
        { baseRevisionId, design: savedDesign },
        sessionCookie,
      );
      assert.equal(response.statusCode, 200);
      baseRevisionId = (
        JSON.parse(response.payload) as { revisionId: string }
      ).revisionId;
    }

    const revisions = connection
      .prepare(
        "SELECT revision_number FROM document_revisions WHERE document_id = ? ORDER BY revision_number",
      )
      .all(created.documentId) as Array<{ revision_number: number }>;
    assert.equal(revisions.length, 20);
    assert.deepEqual(
      revisions.map((revision) => revision.revision_number),
      Array.from({ length: 20 }, (_, index) => index + 4),
    );
    assert.equal(
      (await datastore.findCurrentRevision(created.documentId as never))?.revisionId,
      baseRevisionId,
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (previousApiBase === undefined) {
      delete process.env.VITE_FRONTEND_HTTP_API_BASE;
    } else {
      process.env.VITE_FRONTEND_HTTP_API_BASE = previousApiBase;
    }
    if (previousFontFace === undefined) {
      Reflect.deleteProperty(globalThis, "FontFace");
    } else {
      Reflect.set(globalThis, "FontFace", previousFontFace);
    }
    if (previousDocument === undefined) {
      Reflect.deleteProperty(globalThis, "document");
    } else {
      Reflect.set(globalThis, "document", previousDocument);
    }
    await viteServer?.close();
    await app.close();
    connection.close();
    await rm(temporaryViteCache, { recursive: true, force: true });
  }
});
