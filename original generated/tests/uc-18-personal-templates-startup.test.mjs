import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("UC-18 owner-scoped template lifecycle and saved-content independence (startup)", async () => {
  // Test-only setup: compile the production API TypeScript into a temporary
  // directory, provision an isolated SQLite database and two accounts, then
  // remove all generated files. The exercised HTTP routes, guards, processors,
  // image storage, datastore, transactions, and saved-document operations are
  // production code. Inert values satisfy unrelated export/package dependencies because
  // this one-action integration test never invokes those routes.
  const temporaryRoot = await mkdtemp(join(tmpdir(), "uc18-templates-"));
  const buildRoot = join(temporaryRoot, "build");
  const databasePath = join(temporaryRoot, "uc18.sqlite");
  const previousStorageLocation = process.env.BACKEND_SOURCE_STORAGE_LOCATION;
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(temporaryRoot, "sources");

  let app;
  const applicationErrors = [];
  let connection;

  try {
    execFileSync(
      process.execPath,
      [
        resolve(repositoryRoot, "node_modules/typescript/bin/tsc"),
        "--noEmit",
        "false",
        "--pretty",
        "false",
        "--target",
        "ES2022",
        "--module",
        "ESNext",
        "--moduleResolution",
        "Bundler",
        "--strict",
        "--skipLibCheck",
        "--esModuleInterop",
        "--allowSyntheticDefaultImports",
        "--isolatedModules",
        "--resolveJsonModule",
        "--types",
        "node",
        "--rootDir",
        repositoryRoot,
        "--outDir",
        buildRoot,
        ...[
          "apps/api/src/http/fastify-api-route-handlers.ts",
          "apps/api/src/http/fastify-route-registration-host.ts",
          "apps/api/src/http/fastify-csrf-origin-guard.ts",
          "apps/api/src/http/fastify-error-response-mapper.ts",
          "apps/api/src/http/readiness-endpoint.ts",
          "apps/api/src/auth/account-registration-processor.ts",
          "apps/api/src/auth/account-session-management-processor.ts",
          "apps/api/src/auth/application-server-to-browser-authenticated-principal-relay.ts",
          "apps/api/src/auth/fastify-session-authentication-guard.ts",
          "apps/api/src/auth/fastify-session-cookie-adapter.ts",
          "apps/api/src/auth/account-owned-resource-authorization-producer.ts",
          "apps/api/src/auth/account-authentication-producer.ts",
          "apps/api/src/documents/design-document-operation-processor.ts",
          "apps/api/src/documents/document-library-retrieval-processor.ts",
          "apps/api/src/documents/saved-revision-retrieval-processor.ts",
          "apps/api/src/media/image-asset-processor.ts",
          "apps/api/src/db/sqlite-datastore.ts",
          "apps/api/src/db/sqlite-transaction-scope.ts",
          "apps/api/src/db/sqlite-persistence-composition-host.ts",
          "apps/api/src/storage/backend-source-file-storage.ts",
          "apps/api/src/templates/personal-template-processor.ts",
          "apps/api/src/templates/template-collection-retrieval-processor.ts",
        ].map((file) => resolve(repositoryRoot, file)),
      ],
      { cwd: repositoryRoot, stdio: "inherit" },
    );
    await writeFile(join(buildRoot, "package.json"), '{"type":"module"}\n');
    await symlink(
      resolve(repositoryRoot, "node_modules"),
      join(buildRoot, "node_modules"),
      "dir",
    );

    const loadApi = async (modulePath) =>
      import(pathToFileURL(join(buildRoot, modulePath)).href);
    const [
      { default: Fastify },
      { default: Database },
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
      { FastifyApiRouteHandlers },
      { FastifyCsrfOriginGuard },
      { FastifyErrorResponseMapper },
      { FastifyRouteRegistrationHost },
      { ReadinessEndpoint },
      { BackendSourceFileStorage },
      { PersonalTemplateProcessor },
      { TemplateCollectionRetrievalProcessor },
    ] = await Promise.all([
      import("fastify"),
      import("better-sqlite3"),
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
      loadApi("apps/api/src/http/fastify-api-route-handlers.js"),
      loadApi("apps/api/src/http/fastify-csrf-origin-guard.js"),
      loadApi("apps/api/src/http/fastify-error-response-mapper.js"),
      loadApi("apps/api/src/http/fastify-route-registration-host.js"),
      loadApi("apps/api/src/http/readiness-endpoint.js"),
      loadApi("apps/api/src/storage/backend-source-file-storage.js"),
      loadApi("apps/api/src/templates/personal-template-processor.js"),
      loadApi("apps/api/src/templates/template-collection-retrieval-processor.js"),
    ]);

    connection = new Database(databasePath);
    connection.pragma("foreign_keys = ON");
    connection.exec(
      await readFile(
        join(repositoryRoot, "apps/api/src/persistence/schema.sql"),
        "utf8",
      ),
    );
    const transactionScope = new SqliteTransactionScope(connection);
    const dataStore = new SQLiteDatastore(connection, transactionScope);
    SqlitePersistenceCompositionHost.register_sqlite_participants(
      connection,
      dataStore,
      transactionScope,
    );

    const authentication = new AccountAuthenticationProducer(dataStore);
    const authorization = new AccountOwnedResourceAuthorizationProducer(
      dataStore,
      authentication,
    );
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
    const templateProcessor = new PersonalTemplateProcessor(
      authorization,
      BackendSourceFileStorage,
      savedRevisionProcessor,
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
      {},
      new ImageAssetProcessor(authorization, dataStore, transactionScope),
      {},
      {},
      templateProcessor,
      new TemplateCollectionRetrievalProcessor(authorization, dataStore),
    );

    app = Fastify();
    // Test-only observation preserves the production mapper while exposing the
    // cause of a failed HTTP operation in this isolated run.
    app.addHook("onError", async (_request, _reply, error) => {
      applicationErrors.push(error);
    });
    new FastifyRouteRegistrationHost(app).register_fastify_participants(
      handlers,
      new ReadinessEndpoint({ isReady: () => true }),
      new FastifySessionAuthenticationGuard(authentication, cookieAdapter),
      new FastifyCsrfOriginGuard(),
      cookieAdapter,
      new FastifyErrorResponseMapper(),
    );
    await app.ready();

    const sameOrigin = { origin: "http://localhost" };
    const request = (method, url, { session, payload, headers = {} } = {}) =>
      app.inject({
        method,
        url,
        headers: {
          ...(method === "GET" ? {} : sameOrigin),
          ...(session === undefined ? {} : { cookie: session }),
          ...headers,
        },
        ...(payload === undefined ? {} : { payload }),
      });

    const createAccountAndSignIn = async (email, password) => {
      const registered = await request("POST", "/api/accounts", {
        payload: { email, password },
      });
      assert.equal(registered.statusCode, 201, "test account is registered");
      const signedIn = await request("POST", "/api/auth/sign-in", {
        payload: { email, password },
      });
      assert.equal(signedIn.statusCode, 204, "test account is authenticated");
      const setCookie = signedIn.headers["set-cookie"];
      assert.ok(setCookie, "sign-in sets the normal session cookie");
      return String(setCookie).split(";", 1)[0];
    };

    const ownerSession = await createAccountAndSignIn(
      "owner@example.test",
      "owner-password-18",
    );
    const otherSession = await createAccountAndSignIn(
      "other@example.test",
      "other-password-18",
    );

    const ownerSessionProjection = await request("GET", "/api/auth/session", {
      session: ownerSession,
    });
    assert.equal(ownerSessionProjection.statusCode, 200);
    assert.equal(ownerSessionProjection.json().kind, "authenticated");

    const ownerDocumentResponse = await request("POST", "/api/documents", {
      session: ownerSession,
      payload: { kind: "blank", name: "Source" },
    });
    assert.equal(ownerDocumentResponse.statusCode, 201);
    let source = ownerDocumentResponse.json();

    const imageBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/1u8AAAAASUVORK5CYII=",
      "base64",
    );
    const multipartBoundary = "uc18-template-source-boundary";
    const imageUploadBody = Buffer.concat([
      Buffer.from(
        `--${multipartBoundary}\r\nContent-Disposition: form-data; name="file"; filename="pixel.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      imageBytes,
      Buffer.from(`\r\n--${multipartBoundary}--\r\n`),
    ]);
    const sourceUpload = await request(
      "POST",
      `/api/documents/${source.documentId}/assets/images`,
      {
        session: ownerSession,
        headers: {
          "content-type": `multipart/form-data; boundary=${multipartBoundary}`,
        },
        payload: imageUploadBody,
      },
    );
    assert.equal(
      sourceUpload.statusCode,
      201,
      applicationErrors.at(-1)?.stack ?? sourceUpload.body,
    );
    const sourceAsset = sourceUpload.json();
    const sourceDesignWithImage = structuredClone(source.design);
    sourceDesignWithImage.imageSourceIds = [sourceAsset.sourceId];
    const savedImageSourceRevision = await request(
      "PATCH",
      `/api/documents/${source.documentId}/design`,
      {
        session: ownerSession,
        payload: {
          baseRevisionId: source.revisionId,
          design: sourceDesignWithImage,
        },
      },
    );
    assert.equal(savedImageSourceRevision.statusCode, 200);
    source = {
      ...source,
      revisionId: savedImageSourceRevision.json().revisionId,
      design: sourceDesignWithImage,
    };

    const otherDocumentResponse = await request("POST", "/api/documents", {
      session: otherSession,
      payload: { kind: "blank", name: "Other source" },
    });
    assert.equal(otherDocumentResponse.statusCode, 201);
    const otherDocument = otherDocumentResponse.json();

    const ownerEvidence = ownerSession.slice(ownerSession.indexOf("=") + 1);
    const ownerAccountId = await authentication.resolveAuthenticatedAccountId(
      ownerEvidence,
    );
    assert.ok(ownerAccountId);
    assert.equal(
      await dataStore.findDocumentOwner(source.documentId),
      ownerAccountId,
    );
    assert.equal(
      await authorization.AuthorizeOwnedResourceOperation(
        ownerEvidence,
        source.revisionId,
        "read_saved_revision",
      ),
      "permitted",
    );
    assert.equal(
      await authorization.AuthorizeOwnedResourceOperation(
        ownerEvidence,
        source.documentId,
        "read_document",
      ),
      "permitted",
    );
    assert.equal(
      await dataStore.findRevision(source.documentId, source.revisionId)
        .then((revision) => revision?.documentId),
      source.documentId,
    );

    const selectedSourceResponse = await request(
      "GET",
      `/api/documents/${source.documentId}`,
      { session: ownerSession },
    );
    assert.equal(
      selectedSourceResponse.statusCode,
      200,
      applicationErrors.at(-1)?.stack ?? selectedSourceResponse.body,
    );

    const sourceRevisionResponse = await request(
      "GET",
      `/api/documents/${source.documentId}/revisions/${source.revisionId}`,
      { session: ownerSession },
    );
    assert.equal(
      sourceRevisionResponse.statusCode,
      200,
      applicationErrors.at(-1)?.stack ?? sourceRevisionResponse.body,
    );

    const createTemplate = await request("POST", "/api/templates", {
      session: ownerSession,
      payload: {
        sourceDocumentId: source.documentId,
        revisionId: source.revisionId,
        name: "  Reusable layout  ",
      },
    });
    assert.equal(
      createTemplate.statusCode,
      204,
      applicationErrors.at(-1)?.stack ?? createTemplate.body,
    );

    const ownerCandidates = await request("GET", "/api/templates", {
      session: ownerSession,
    });
    const ownerCandidateRows = ownerCandidates.json();
    assert.equal(ownerCandidateRows.length, 1);
    assert.equal(ownerCandidateRows[0].name, "Reusable layout");
    const templateId = ownerCandidateRows[0].templateId;

    const otherCandidatesBefore = await request("GET", "/api/templates", {
      session: otherSession,
    });
    assert.deepEqual(otherCandidatesBefore.json(), []);

    const deniedCreate = await request("POST", "/api/templates", {
      session: otherSession,
      payload: {
        sourceDocumentId: source.documentId,
        revisionId: source.revisionId,
        name: "Unauthorized copy",
      },
    });
    assert.notEqual(deniedCreate.statusCode, 204);
    assert.equal(deniedCreate.body.includes("Unauthorized copy"), false);

    const deniedMismatchedRevision = await request("POST", "/api/templates", {
      session: ownerSession,
      payload: {
        sourceDocumentId: source.documentId,
        revisionId: otherDocument.revisionId,
        name: "Mismatched revision",
      },
    });
    assert.notEqual(deniedMismatchedRevision.statusCode, 204);

    const deniedRename = await request(
      "PATCH",
      `/api/templates/${templateId}`,
      { session: otherSession, payload: { name: "Stolen name" } },
    );
    assert.notEqual(deniedRename.statusCode, 204);
    const deniedDelete = await request(
      "DELETE",
      `/api/templates/${templateId}`,
      { session: otherSession },
    );
    assert.notEqual(deniedDelete.statusCode, 204);
    assert.deepEqual(
      (await request("GET", "/api/templates", { session: ownerSession })).json(),
      [{ templateId, name: "Reusable layout" }],
      "denied operations leave the owner's template unchanged",
    );

    const firstDerivedResponse = await request("POST", "/api/documents", {
      session: ownerSession,
      payload: {
        kind: "from-template",
        name: "First derived document",
        templateId,
      },
    });
    assert.equal(firstDerivedResponse.statusCode, 201);
    const firstDerived = firstDerivedResponse.json();

    const changedDesign = structuredClone(source.design);
    changedDesign.pages[0].name = "Changed source page";
    const sourceSave = await request(
      "PATCH",
      `/api/documents/${source.documentId}/design`,
      {
        session: ownerSession,
        payload: { baseRevisionId: source.revisionId, design: changedDesign },
      },
    );
    assert.equal(sourceSave.statusCode, 200);

    const secondDerivedResponse = await request("POST", "/api/documents", {
      session: ownerSession,
      payload: {
        kind: "from-template",
        name: "Second derived document",
        templateId,
      },
    });
    assert.equal(secondDerivedResponse.statusCode, 201);
    const secondDerived = secondDerivedResponse.json();
    assert.equal(secondDerived.design.pages[0].name, "Page 1");
    assert.equal(
      (await request("GET", `/api/documents/${firstDerived.documentId}`, {
        session: ownerSession,
      })).json().design.pages[0].name,
      "Page 1",
      "editing the source leaves an earlier derived document unchanged",
    );

    const sourceDelete = await request(
      "DELETE",
      `/api/documents/${source.documentId}`,
      { session: ownerSession },
    );
    assert.equal(sourceDelete.statusCode, 204);
    assert.deepEqual(
      (await request("GET", "/api/templates", { session: ownerSession })).json(),
      [{ templateId, name: "Reusable layout" }],
      "deleting the source leaves the template available",
    );
    assert.deepEqual(
      (await dataStore.listImageSourcesByTemplate(templateId)).map(
        (asset) => asset.sourceId,
      ),
      [sourceAsset.sourceId],
      "the template retains its saved image-source reference",
    );
    const retainedTemplateSource = await request(
      "GET",
      `/api/image-sources/${sourceAsset.sourceId}/content`,
      { session: ownerSession },
    );
    assert.equal(retainedTemplateSource.statusCode, 200);
    assert.deepEqual(retainedTemplateSource.rawPayload, imageBytes);

    const thirdDerivedResponse = await request("POST", "/api/documents", {
      session: ownerSession,
      payload: {
        kind: "from-template",
        name: "Derived after source deletion",
        templateId,
      },
    });
    assert.equal(thirdDerivedResponse.statusCode, 201);
    const thirdDerived = thirdDerivedResponse.json();
    assert.equal(thirdDerived.design.pages[0].name, "Page 1");

    const rename = await request("PATCH", `/api/templates/${templateId}`, {
      session: ownerSession,
      payload: { name: "Renamed template" },
    });
    assert.equal(rename.statusCode, 204);
    assert.deepEqual(
      (await request("GET", "/api/templates", { session: ownerSession })).json(),
      [{ templateId, name: "Renamed template" }],
    );

    const deletion = await request("DELETE", `/api/templates/${templateId}`, {
      session: ownerSession,
    });
    assert.equal(deletion.statusCode, 204);
    assert.deepEqual(
      (await request("GET", "/api/templates", { session: ownerSession })).json(),
      [],
    );
    for (const derived of [firstDerived, secondDerived, thirdDerived]) {
      const persisted = await request(
        "GET",
        `/api/documents/${derived.documentId}`,
        { session: ownerSession },
      );
      assert.equal(persisted.statusCode, 200);
      assert.equal(persisted.json().design.pages[0].name, "Page 1");
      assert.deepEqual(persisted.json().design.imageSourceIds, [sourceAsset.sourceId]);
    }
    const retainedDerivedSource = await request(
      "GET",
      `/api/image-sources/${sourceAsset.sourceId}/content`,
      { session: ownerSession },
    );
    assert.equal(retainedDerivedSource.statusCode, 200);
    assert.deepEqual(retainedDerivedSource.rawPayload, imageBytes);
  } finally {
    if (app !== undefined) {
      await app.close();
    }
    if (connection?.open === true) {
      connection.close();
    }
    if (previousStorageLocation === undefined) {
      delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    } else {
      process.env.BACKEND_SOURCE_STORAGE_LOCATION = previousStorageLocation;
    }
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
