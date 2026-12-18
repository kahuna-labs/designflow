import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { createServer as createViteServer } from "vite";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const browserEntry = path.join(
  repositoryRoot,
  "tests/uc-12-portable-package-export-startup.browser.tsx",
);
const chromiumCandidates = [
  process.env.CHROMIUM_BIN,
  "/root/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell",
  "/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const apiDependencyCandidates = [
  path.join(repositoryRoot, "apps/api/node_modules"),
  path.join(repositoryRoot, "node_modules"),
  path.resolve(repositoryRoot, "../../repo/node_modules"),
];
let apiDependencyRoot;
for (const candidate of apiDependencyCandidates) {
  try {
    await access(path.join(candidate, "fastify/package.json"));
    await access(path.join(candidate, "better-sqlite3/package.json"));
    apiDependencyRoot = candidate;
    break;
  } catch {
    // Try the next installed API dependency tree.
  }
}
assert.ok(apiDependencyRoot, "UC-12 startup verification requires the API workspace dependencies.");
const apiRequire = createRequire(path.join(apiDependencyRoot, "package.json"));
const Database = apiRequire("better-sqlite3");
const Fastify = apiRequire("fastify");
const sharp = apiRequire("sharp");
const { unzipSync, strFromU8 } = apiRequire("fflate");

async function reservePort() {
  const server = createTcpServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

function packageUpload(bytes) {
  const boundary = `uc12-${randomUUID()}`;
  return {
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\n` +
          'Content-Disposition: form-data; name="file"; filename="export-fixture.dfpkg"\r\n' +
          "Content-Type: application/zip\r\n\r\n",
      ),
      Buffer.from(bytes),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

test("UC-12 saves dirty content and exports only an owner's portable package (startup)", async () => {
  // Test-only fixture state: the isolated account, SQLite file, source directory,
  // and browser cookie bridge establish the UC actor and leave no production data.
  const previousEnvironment = {
    database: process.env.BACKEND_SQLITE_DATABASE_LOCATION,
    storage: process.env.BACKEND_SOURCE_STORAGE_LOCATION,
    frontendApi: process.env.VITE_FRONTEND_HTTP_API_BASE,
  };
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "uc12-package-export-"));
  const databasePath = path.join(temporaryRoot, "uc12.sqlite");
  const sourceStoragePath = path.join(temporaryRoot, "sources");
  const frontendPort = await reservePort();
  const apiPort = await reservePort();
  const frontendOrigin = `http://localhost:${frontendPort}`;
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  let sessionCookieName = "";
  let ownerSessionToken = "";
  let browserFixture;
  process.env.BACKEND_SQLITE_DATABASE_LOCATION = databasePath;
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = sourceStoragePath;
  process.env.VITE_FRONTEND_HTTP_API_BASE = frontendOrigin;

  let vite;
  let api;
  let database;
  let browserProcess;
  let chromiumProfile;
  const temporaryModuleLinks = [];

  try {
    // Test-only runtime setup: this worktree has browser dependencies in its
    // root but the installed Node 22 API dependencies in a sibling repo.
    // Temporary resolver links are removed in finally; they are not app files.
    for (const moduleDirectory of [
      path.join(repositoryRoot, "apps/api/node_modules"),
      path.join(repositoryRoot, "packages/node_modules"),
    ]) {
      try {
        await access(moduleDirectory);
      } catch {
        await symlink(apiDependencyRoot, moduleDirectory, "dir");
        temporaryModuleLinks.push(moduleDirectory);
      }
    }

    vite = await createViteServer({
      configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
      root: path.join(repositoryRoot, "apps/web"),
      cacheDir: path.join(temporaryRoot, "vite-cache"),
      envPrefix: "VITE_",
      define: {
        "import.meta.env.VITE_FRONTEND_HTTP_API_BASE": JSON.stringify(frontendOrigin),
      },
      plugins: [
        {
          name: "uc-12-package-export-fixture-page",
          configureServer(server) {
            server.middlewares.use("/__uc12_test__", (_request, response) => {
              response.setHeader("Content-Type", "text/html; charset=utf-8");
              response.setHeader(
                "Set-Cookie",
                `${sessionCookieName}=${ownerSessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax`,
              );
              response.end(
                `<!doctype html><html><head><meta charset="utf-8"><title>UC-12 verification</title></head><body><pre id="uc12-result" data-status="pending">PENDING</pre><div id="root"></div><script>window.__uc12Fixture=${JSON.stringify(browserFixture)};</script><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
              );
            });
          },
        },
      ],
      logLevel: "silent",
      server: {
        host: "127.0.0.1",
        port: frontendPort,
        strictPort: true,
        fs: { allow: [repositoryRoot] },
        proxy: { "/api": { target: apiOrigin, changeOrigin: false } },
      },
      appType: "spa",
    });

    const load = (sourcePath) => vite.ssrLoadModule(path.join(repositoryRoot, sourcePath));
    const [
      datastoreModule,
      transactionModule,
      persistenceHostModule,
      authenticationModule,
      authorizationModule,
      registrationModule,
      sessionModule,
      principalRelayModule,
      cookieModule,
      authGuardModule,
      designOperationsModule,
      libraryRetrievalModule,
      revisionRetrievalModule,
      packageExportModule,
      packageImportModule,
      packageFormatModule,
      handlersModule,
      csrfModule,
      routeHostModule,
      readinessModule,
      errorMapperModule,
    ] = await Promise.all([
      load("apps/api/src/db/sqlite-datastore.ts"),
      load("apps/api/src/db/sqlite-transaction-scope.ts"),
      load("apps/api/src/db/sqlite-persistence-composition-host.ts"),
      load("apps/api/src/auth/account-authentication-producer.ts"),
      load("apps/api/src/auth/account-owned-resource-authorization-producer.ts"),
      load("apps/api/src/auth/account-registration-processor.ts"),
      load("apps/api/src/auth/account-session-management-processor.ts"),
      load("apps/api/src/auth/application-server-to-browser-authenticated-principal-relay.ts"),
      load("apps/api/src/auth/fastify-session-cookie-adapter.ts"),
      load("apps/api/src/auth/fastify-session-authentication-guard.ts"),
      load("apps/api/src/documents/design-document-operation-processor.ts"),
      load("apps/api/src/documents/document-library-retrieval-processor.ts"),
      load("apps/api/src/documents/saved-revision-retrieval-processor.ts"),
      load("apps/api/src/packages/package-export-processor.ts"),
      load("apps/api/src/packages/package-import-processor.ts"),
      load("apps/api/src/packages/portable-package-format.ts"),
      load("apps/api/src/http/fastify-api-route-handlers.ts"),
      load("apps/api/src/http/fastify-csrf-origin-guard.ts"),
      load("apps/api/src/http/fastify-route-registration-host.ts"),
      load("apps/api/src/http/readiness-endpoint.ts"),
      load("apps/api/src/http/fastify-error-response-mapper.ts"),
    ]);

    database = new Database(databasePath);
    database.pragma("foreign_keys = ON");
    database.exec(
      await readFile(
        path.join(repositoryRoot, "apps/api/src/persistence/schema.sql"),
        "utf8",
      ),
    );
    const transactionScope = new transactionModule.SqliteTransactionScope(database);
    const datastore = new datastoreModule.SQLiteDatastore(database, transactionScope);
    persistenceHostModule.SqlitePersistenceCompositionHost.register_sqlite_participants(
      database,
      datastore,
      transactionScope,
    );
    const authentication = new authenticationModule.AccountAuthenticationProducer(datastore);
    const authorization = new authorizationModule.AccountOwnedResourceAuthorizationProducer(
      datastore,
      authentication,
    );
    const authorizationTrace = [];
    const authorizeOwnedResource = authorization.AuthorizeOwnedResourceOperation.bind(
      authorization,
    );
    authorization.AuthorizeOwnedResourceOperation = async (
      evidence,
      resourceId,
      operationIdentifier,
    ) => {
      const decision = await authorizeOwnedResource(
        evidence,
        resourceId,
        operationIdentifier,
      );
      if (operationIdentifier === "EXPORT_PACKAGE") {
        authorizationTrace.push({ resourceId, operationIdentifier, decision });
      }
      return decision;
    };
    const cookieAdapter = new cookieModule.FastifySessionCookieAdapter();
    const savedRevisionRetrieval = new revisionRetrievalModule.SavedRevisionRetrievalProcessor(
      authorization,
      datastore,
    );
    const designOperations = new designOperationsModule.DesignDocumentOperationProcessor(
      authorization,
      datastore,
      transactionScope,
    );

    // Only UC-12 routes receive processors here; unrelated route collaborators
    // are omitted because this one-action test never invokes those endpoints.
    api = Fastify({ logger: false });
    const operationTrace = [];
    api.addHook("preHandler", async (request) => {
      if (
        (request.method === "PATCH" && request.url.endsWith("/design")) ||
        (request.method === "POST" && request.url === "/api/packages/export")
      ) {
        operationTrace.push({
          method: request.method,
          url: request.url,
          body: request.body,
        });
      }
    });

    const routeHandlers = new handlersModule.FastifyApiRouteHandlers(
      new registrationModule.AccountRegistrationProcessor(datastore, transactionScope),
      new sessionModule.AccountSessionManagementProcessor(authentication, datastore, transactionScope),
      new principalRelayModule.ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
      cookieAdapter,
      designOperations,
      new libraryRetrievalModule.DocumentLibraryRetrievalProcessor(authorization, datastore),
      savedRevisionRetrieval,
      undefined,
      undefined,
      new packageExportModule.PackageExportProcessor(
        authorization,
        savedRevisionRetrieval,
        datastore,
      ),
      new packageImportModule.PackageImportProcessor(authorization, datastore, transactionScope),
      undefined,
      undefined,
    );
    new routeHostModule.FastifyRouteRegistrationHost(api).register_fastify_participants(
      routeHandlers,
      new readinessModule.ReadinessEndpoint({ isReady: () => true }),
      new authGuardModule.FastifySessionAuthenticationGuard(authentication, cookieAdapter),
      new csrfModule.FastifyCsrfOriginGuard(),
      cookieAdapter,
      new errorMapperModule.FastifyErrorResponseMapper(),
    );
    await api.listen({ host: "127.0.0.1", port: apiPort });
    await vite.listen();

    const sameOriginHeaders = {
      origin: frontendOrigin,
      host: `localhost:${frontendPort}`,
    };
    const registration = await api.inject({
      method: "POST",
      url: "/api/accounts",
      headers: sameOriginHeaders,
      payload: {
        email: "uc12.owner@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(registration.statusCode, 201, registration.body);
    const ownerSignIn = await api.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: sameOriginHeaders,
      payload: {
        email: "uc12.owner@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(ownerSignIn.statusCode, 204, ownerSignIn.body);
    const ownerSetCookie = ownerSignIn.headers["set-cookie"];
    assert.equal(typeof ownerSetCookie, "string");
    sessionCookieName = cookieModule.SESSION_COOKIE_NAME;
    const ownerCookie = ownerSetCookie.split(";")[0];
    ownerSessionToken = ownerCookie.slice(ownerCookie.indexOf("=") + 1);
    const authenticatedHeaders = { ...sameOriginHeaders, cookie: ownerCookie };
    const session = await api.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: ownerCookie },
    });
    assert.equal(session.statusCode, 200, session.body);
    const ownerAccountId = session.json().accountId;

    const created = await api.inject({
      method: "POST",
      url: "/api/documents",
      headers: authenticatedHeaders,
      payload: { kind: "blank", name: "UC-12 export fixture" },
    });
    assert.equal(created.statusCode, 201, created.body);
    const blankDocument = created.json();

    // Test-only fixture action: use the real package-import boundary once to
    // establish one accepted source record, original byte object, and revision
    // reference. UC-12 itself starts from the imported committed document below.
    const imageBytes = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 4,
        background: { r: 32, g: 64, b: 96, alpha: 1 },
      },
    }).png().toBuffer();
    const assetId = packageFormatModule.portablePackageAssetId(0);
    const importDesign = structuredClone(blankDocument.design);
    importDesign.imageSourceIds = [assetId];
    const fixtureManifest = {
      format: packageFormatModule.PORTABLE_PACKAGE_FORMAT,
      version: packageFormatModule.PORTABLE_PACKAGE_VERSION,
      documentName: "UC-12 export fixture",
      design: importDesign,
      sources: [
        {
          assetId,
          filename: "uc12-fixture.png",
          mediaType: "image/png",
          byteSize: imageBytes.byteLength,
          width: 1,
          height: 1,
          sha256: createHash("sha256").update(imageBytes).digest("hex"),
        },
      ],
    };
    const fixtureArchive = packageFormatModule.encodePortablePackage(
      fixtureManifest,
      new Map([[assetId, imageBytes]]),
    );
    const multipart = packageUpload(fixtureArchive);
    const imported = await api.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...authenticatedHeaders, ...multipart.headers },
      payload: multipart.payload,
    });
    assert.equal(imported.statusCode, 201, imported.body);
    const packageDocument = imported.json();
    assert.equal(packageDocument.design.imageSourceIds.length, 1);
    assert.notEqual(packageDocument.design.imageSourceIds[0], assetId);
    assert.equal(
      await datastore.findDocumentOwner(packageDocument.documentId),
      ownerAccountId,
      "The browser AccountOwner fixture must own the exported document.",
    );
    browserFixture = {
      documentId: packageDocument.documentId,
      revisionId: packageDocument.revisionId,
      documentName: packageDocument.name,
      accountId: ownerAccountId,
    };

    const anonymousExport = await api.inject({
      method: "POST",
      url: "/api/packages/export",
      headers: sameOriginHeaders,
      payload: {
        documentId: packageDocument.documentId,
        revisionId: packageDocument.revisionId,
        filename: "anonymous.dfpkg",
      },
    });
    assert.equal(anonymousExport.statusCode, 401);

    // Browser startup is isolated to this one control. The downloaded Blob is
    // captured at the browser file-download API boundary; the HTTP request,
    // ownership decision, ZIP creation, and returned bytes remain production code.
    operationTrace.length = 0;
    const chromiumPath = await (async () => {
      for (const candidate of chromiumCandidates) {
        try {
          await access(candidate);
          return candidate;
        } catch {
          // Try the next local browser executable.
        }
      }
      assert.fail("UC-12 browser verification requires Chromium.");
    })();
    chromiumProfile = path.join(temporaryRoot, "chromium-profile");
    await mkdir(chromiumProfile);
    const testUrl = `${frontendOrigin}/__uc12_test__`;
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
        "--virtual-time-budget=35000",
        `--user-data-dir=${chromiumProfile}`,
        "--dump-dom",
        testUrl,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let browserOutput = "";
    let browserErrors = "";
    browserProcess.stdout.setEncoding("utf8");
    browserProcess.stderr.setEncoding("utf8");
    browserProcess.stdout.on("data", (chunk) => {
      browserOutput = `${browserOutput}${chunk}`;
    });
    browserProcess.stderr.on("data", (chunk) => {
      browserErrors = `${browserErrors}${chunk}`.slice(-6000);
    });
    const browserExitCode = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        browserProcess.kill("SIGKILL");
        reject(new Error(`UC-12 Chromium exceeded 40 seconds. ${browserErrors}`));
      }, 40_000);
      browserProcess.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      browserProcess.once("close", (code) => {
        clearTimeout(timeout);
        resolve(code);
      });
    });
    browserProcess = undefined;
    assert.equal(browserExitCode, 0, `Chromium failed: ${browserErrors}`);
    const resultMarkup = browserOutput.match(
      /<pre id="uc12-result" data-status="([^"]+)">([\s\S]*?)<\/pre>/,
    );
    assert.equal(
      resultMarkup?.[1],
      "passed",
      `UC-12 browser export failed: ${resultMarkup?.[2] ?? "no result marker"}\n${browserErrors}`,
    );
    const browserResult = JSON.parse(resultMarkup[2]);
    assert.equal(browserResult.documentId, packageDocument.documentId);
    assert.notEqual(browserResult.revisionId, packageDocument.revisionId);
    assert.equal(browserResult.savedPageName, "UC-12 saved before export");
    assert.equal(browserResult.filename, "UC-12 export fixture.dfpkg");
    assert.equal(browserResult.mediaType, "application/zip");
    assert.equal(browserResult.cleanDownloadFilename, browserResult.filename);
    assert.equal(browserResult.cleanDownloadMediaType, "application/zip");
    assert.equal(browserResult.downloadCount, 2);
    assert.deepEqual(
      operationTrace.map(({ method, url }) => [method, url]),
      [
        ["PATCH", `/api/documents/${packageDocument.documentId}/design`],
        ["POST", "/api/packages/export"],
        ["POST", "/api/packages/export"],
      ],
      "Dirty export must save before package submission; clean export must use its acknowledged revision directly.",
    );
    const saveOperation = operationTrace[0];
    const dirtyExportOperation = operationTrace[1];
    const cleanExportOperation = operationTrace[2];
    assert.equal(saveOperation.body.design.pages[0].name, "UC-12 saved before export");
    assert.equal(dirtyExportOperation.body.revisionId, browserResult.revisionId);
    assert.equal(dirtyExportOperation.body.documentId, packageDocument.documentId);
    assert.equal(cleanExportOperation.body.revisionId, browserResult.revisionId);
    assert.equal(cleanExportOperation.body.documentId, packageDocument.documentId);

    const persistedDocument = await api.inject({
      method: "GET",
      url: `/api/documents/${packageDocument.documentId}`,
      headers: { cookie: ownerCookie },
    });
    assert.equal(persistedDocument.statusCode, 200, persistedDocument.body);
    assert.equal(persistedDocument.json().revisionId, browserResult.revisionId);
    assert.equal(
      persistedDocument.json().design.pages[0].name,
      "UC-12 saved before export",
    );

    const archiveBytes = Buffer.from(browserResult.packageBase64, "base64");
    const archiveEntries = unzipSync(archiveBytes);
    assert.deepEqual(
      Object.keys(archiveEntries).sort(),
      ["manifest.json", `sources/${assetId}.bin`].sort(),
    );
    const manifest = JSON.parse(strFromU8(archiveEntries["manifest.json"]));
    assert.deepEqual(
      Object.keys(manifest).sort(),
      ["design", "documentName", "format", "sources", "version"],
    );
    assert.equal(manifest.format, "designflow.portable-package");
    assert.equal(manifest.version, 1);
    assert.equal(manifest.documentName, "UC-12 export fixture");
    assert.equal(manifest.design.pages[0].name, "UC-12 saved before export");
    assert.deepEqual(manifest.design.imageSourceIds, [assetId]);
    assert.deepEqual(manifest.sources.map(({ assetId: sourceAssetId }) => sourceAssetId), [assetId]);
    assert.deepEqual(Buffer.from(archiveEntries[`sources/${assetId}.bin`]), imageBytes);
    assert.equal(
      JSON.stringify(manifest).includes(packageDocument.design.imageSourceIds[0]),
      false,
      "The package must not disclose source database identities.",
    );

    const otherRegistration = await api.inject({
      method: "POST",
      url: "/api/accounts",
      headers: sameOriginHeaders,
      payload: {
        email: "uc12.other@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(otherRegistration.statusCode, 201, otherRegistration.body);
    const otherSignIn = await api.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: sameOriginHeaders,
      payload: {
        email: "uc12.other@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(otherSignIn.statusCode, 204, otherSignIn.body);
    const otherCookie = otherSignIn.headers["set-cookie"].split(";")[0];
    const otherSession = await api.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: otherCookie },
    });
    assert.equal(otherSession.statusCode, 200, otherSession.body);
    assert.notEqual(otherSession.json().accountId, ownerAccountId);
    const deniedExport = await api.inject({
      method: "POST",
      url: "/api/packages/export",
      headers: { ...sameOriginHeaders, cookie: otherCookie },
      payload: {
        documentId: packageDocument.documentId,
        revisionId: browserResult.revisionId,
        filename: "denied.dfpkg",
      },
    });
    assert.notEqual(deniedExport.statusCode, 200);
    assert.notEqual(deniedExport.headers["content-type"], "application/zip");
    assert.equal(deniedExport.headers["content-disposition"], undefined);
    assert.equal(
      deniedExport.body.includes("manifest.json"),
      false,
      "A denied owner operation must not return package contents.",
    );
    assert.deepEqual(
      authorizationTrace,
      [
        {
          resourceId: packageDocument.documentId,
          operationIdentifier: "EXPORT_PACKAGE",
          decision: "permitted",
        },
        {
          resourceId: packageDocument.documentId,
          operationIdentifier: "EXPORT_PACKAGE",
          decision: "permitted",
        },
        {
          resourceId: packageDocument.documentId,
          operationIdentifier: "EXPORT_PACKAGE",
          decision: "denied",
        },
      ],
      "The server must authorize the document for package export before issuing the direct artifact response.",
    );

    // The account identity is checked against the session fixture as well as
    // the document owner; this assertion documents the test actor relationship.
    assert.equal(typeof ownerAccountId, "string");
    console.log(
      `PASS UC-12 dirty save, owned package download, revision/source contents, and cross-account denial (${browserResult.revisionId}).`,
    );
  } finally {
    if (browserProcess !== undefined && browserProcess.exitCode === null) {
      browserProcess.kill("SIGTERM");
      await new Promise((resolve) => browserProcess.once("close", resolve));
    }
    if (vite !== undefined) await vite.close();
    if (api !== undefined) await api.close();
    if (database !== undefined && database.open) database.close();
    for (const moduleDirectory of temporaryModuleLinks) {
      await rm(moduleDirectory, { recursive: true, force: true });
    }
    await rm(temporaryRoot, { recursive: true, force: true });
    if (previousEnvironment.database === undefined) delete process.env.BACKEND_SQLITE_DATABASE_LOCATION;
    else process.env.BACKEND_SQLITE_DATABASE_LOCATION = previousEnvironment.database;
    if (previousEnvironment.storage === undefined) delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    else process.env.BACKEND_SOURCE_STORAGE_LOCATION = previousEnvironment.storage;
    if (previousEnvironment.frontendApi === undefined) delete process.env.VITE_FRONTEND_HTTP_API_BASE;
    else process.env.VITE_FRONTEND_HTTP_API_BASE = previousEnvironment.frontendApi;
  }
});
