import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const browserEntry = join(
  repositoryRoot,
  "tests/uc-7-create-document-from-blank-or-template-startup.browser.tsx",
);
const dependencyCandidates = [
  join(repositoryRoot, "node_modules"),
  resolve(repositoryRoot, "../../repo/node_modules"),
];

async function findDependencyRoot() {
  for (const candidate of dependencyCandidates) {
    try {
      await access(join(candidate, "fastify/package.json"));
      await access(join(candidate, "better-sqlite3/package.json"));
      await access(join(candidate, "typescript/package.json"));
      return candidate;
    } catch {
      // Use the installed workspace dependency tree when this worktree has none.
    }
  }
  throw new Error("UC-7 startup verification requires the API and web dependencies.");
}

async function reservePort() {
  const server = createTcpServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
  return port;
}

test("UC-7 creates blank or owner-template documents and opens CanvasEditor (startup)", async () => {
  assert.equal(
    process.versions.node.split(".")[0],
    "22",
    "UC-7 startup verification uses the repository's Node 22 runtime.",
  );

  const dependencyRoot = await findDependencyRoot();
  const temporaryRoot = await mkdtemp(join(tmpdir(), "uc7-create-document-"));
  const dependencyLink = join(repositoryRoot, "node_modules");
  let createdDependencyLink = false;
  let app;
  let connection;
  let viteServer;
  let browserProcess;
  let browserSocket;
  let browserClose;
  let resultError;
  const previousStorageLocation = process.env.BACKEND_SOURCE_STORAGE_LOCATION;
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(temporaryRoot, "sources");

  try {
    // The temporary SQLite database, owner accounts, source documents, and templates establish UC-7's required starting state. The other account's template exists only to prove that discovery and selected-template authorization exclude foreign resources.
    try {
      await lstat(dependencyLink);
    } catch {
      // Test-only link makes Node and TypeScript resolve the preinstalled modules.
      await symlink(dependencyRoot, dependencyLink, "dir");
      createdDependencyLink = true;
    }

    const buildRoot = join(temporaryRoot, "api-build");
    const databasePath = join(temporaryRoot, "uc7.sqlite");
    execFileSync(
      process.execPath,
      [
        join(dependencyRoot, "typescript/bin/tsc"),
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
      {
        cwd: repositoryRoot,
        stdio: "pipe",
        timeout: 90_000,
        maxBuffer: 8_000_000,
      },
    );
    await writeFile(join(buildRoot, "package.json"), '{"type":"module"}\n');
    await symlink(dependencyRoot, join(buildRoot, "node_modules"), "dir");

    const require = createRequire(import.meta.url);
    const Fastify = require("fastify");
    const Database = require("better-sqlite3");
    const loadApi = async (modulePath) =>
      import(pathToFileURL(join(buildRoot, modulePath)).href);
    const [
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
      await readFile(join(repositoryRoot, "apps/api/src/persistence/schema.sql"), "utf8"),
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
    const authorizationCalls = [];
    const authorizeAccount =
      authorization.AuthorizeAuthenticatedAccountOperation.bind(authorization);
    authorization.AuthorizeAuthenticatedAccountOperation = async (
      evidence,
      operationIdentifier,
    ) => {
      const decision = await authorizeAccount(evidence, operationIdentifier);
      authorizationCalls.push({
        kind: "account",
        operationIdentifier,
        decision,
      });
      return decision;
    };
    const authorizeOwnedResource =
      authorization.AuthorizeOwnedResourceOperation.bind(authorization);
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
      authorizationCalls.push({
        kind: "owned-resource",
        resourceId,
        operationIdentifier,
        decision,
      });
      return decision;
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
      // Export and package handlers are inert test-only dependencies; UC-7 does not invoke those routes.
      {},
      new ImageAssetProcessor(authorization, dataStore, transactionScope),
      {},
      {},
      new PersonalTemplateProcessor(
        authorization,
        BackendSourceFileStorage,
        savedRevisionProcessor,
        dataStore,
        transactionScope,
      ),
      new TemplateCollectionRetrievalProcessor(authorization, dataStore),
    );

    app = Fastify();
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
          ...(session === undefined ? {} : { cookie: session.cookiePair }),
          ...headers,
        },
        ...(payload === undefined ? {} : { payload }),
      });
    const registerAndSignIn = async (email) => {
      const registration = await request("POST", "/api/accounts", {
        payload: { email, password: "uc7-startup-password" },
      });
      assert.equal(registration.statusCode, 201, registration.body);
      const signedIn = await request("POST", "/api/auth/sign-in", {
        payload: { email, password: "uc7-startup-password" },
      });
      assert.equal(signedIn.statusCode, 204, signedIn.body);
      const cookieHeader = signedIn.headers["set-cookie"];
      assert.equal(typeof cookieHeader, "string");
      const cookiePair = cookieHeader.split(";", 1)[0];
      const equalsAt = cookiePair.indexOf("=");
      assert.ok(equalsAt > 0);
      return {
        cookiePair,
        cookieName: cookiePair.slice(0, equalsAt),
        cookieValue: cookiePair.slice(equalsAt + 1),
        authenticationEvidence: cookiePair.slice(equalsAt + 1),
      };
    };

    const owner = await registerAndSignIn("uc7.owner@example.test");
    const other = await registerAndSignIn("uc7.other@example.test");
    const ownerSourceResponse = await request("POST", "/api/documents", {
      session: owner,
      payload: { kind: "blank", name: "Source document" },
    });
    assert.equal(ownerSourceResponse.statusCode, 201, ownerSourceResponse.body);
    const ownerSource = ownerSourceResponse.json();
    const sourceDesign = structuredClone(ownerSource.design);
    sourceDesign.pages[0].name = "Template source page";
    const sourceSave = await request(
      "PATCH",
      `/api/documents/${ownerSource.documentId}/design`,
      {
        session: owner,
        payload: {
          baseRevisionId: ownerSource.revisionId,
          design: sourceDesign,
        },
      },
    );
    assert.equal(sourceSave.statusCode, 200, sourceSave.body);
    const templateCreate = await request("POST", "/api/templates", {
      session: owner,
      payload: {
        sourceDocumentId: ownerSource.documentId,
        revisionId: sourceSave.json().revisionId,
        name: "Owner template",
      },
    });
    assert.equal(templateCreate.statusCode, 204, templateCreate.body);

    const otherSourceResponse = await request("POST", "/api/documents", {
      session: other,
      payload: { kind: "blank", name: "Other account source" },
    });
    assert.equal(otherSourceResponse.statusCode, 201, otherSourceResponse.body);
    const otherSource = otherSourceResponse.json();
    const privateTemplateCreate = await request("POST", "/api/templates", {
      session: other,
      payload: {
        sourceDocumentId: otherSource.documentId,
        revisionId: otherSource.revisionId,
        name: "Private template",
      },
    });
    assert.equal(privateTemplateCreate.statusCode, 204, privateTemplateCreate.body);
    const ownerTemplateRows = await request("GET", "/api/templates", {
      session: owner,
    });
    assert.equal(ownerTemplateRows.statusCode, 200, ownerTemplateRows.body);
    assert.equal(ownerTemplateRows.json().length, 1);
    assert.equal(ownerTemplateRows.json()[0].name, "Owner template");
    const ownerTemplateId = ownerTemplateRows.json()[0].templateId;

    const anonymousBlankDecision =
      await authorization.AuthorizeAuthenticatedAccountOperation(
        "invalid-session-evidence",
        "create_blank_document",
      );
    assert.equal(anonymousBlankDecision, "denied");
    assert.equal(
      await authorization.AuthorizeAuthenticatedAccountOperation(
        owner.authenticationEvidence,
        "create_blank_document",
      ),
      "permitted",
    );
    assert.equal(
      await authorization.AuthorizeOwnedResourceOperation(
        owner.authenticationEvidence,
        ownerTemplateId,
        "create_document_from_template",
      ),
      "permitted",
    );
    assert.equal(
      await authorization.AuthorizeOwnedResourceOperation(
        other.authenticationEvidence,
        ownerTemplateId,
        "create_document_from_template",
      ),
      "denied",
    );

    const apiAddress = await app.listen({ host: "127.0.0.1", port: 0 });
    const port = await reservePort();
    const viteOrigin = `http://127.0.0.1:${port}`;
    const fixture = {
      ownerTemplateId,
      ownerTemplateName: "Owner template",
      sourceDocumentId: ownerSource.documentId,
      sourcePageId: sourceDesign.pages[0].pageId,
      privateTemplateName: "Private template",
    };
    // This test-only Vite page mounts the production App; its local route and cookie fixture provide a browser entry point without changing the application's HTTP routes.
    const browserPagePlugin = {
      name: "uc-7-create-document-test-page",
      configureServer(server) {
        server.middlewares.use("/__uc7_test__", (_request, response) => {
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(
            `<!doctype html><html><head><meta charset="utf-8"><title>UC-7 verification</title></head><body><pre id="uc7-result" data-status="pending">PENDING</pre><div id="root"></div><script>window.__uc7Fixture=${JSON.stringify(fixture)};</script><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
          );
        });
      },
    };
    const { createServer } = await import(
      pathToFileURL(join(dependencyRoot, "vite/dist/node/index.js")).href
    );
    viteServer = await createServer({
      configFile: join(repositoryRoot, "apps/web/vite.config.ts"),
      define: {
        "import.meta.env.VITE_FRONTEND_HTTP_API_BASE": JSON.stringify(viteOrigin),
      },
      plugins: [browserPagePlugin],
      logLevel: "silent",
      server: {
        host: "127.0.0.1",
        port,
        strictPort: true,
        fs: { allow: [repositoryRoot] },
        proxy: { "/api": { target: apiAddress, changeOrigin: false } },
      },
    });
    await viteServer.listen();
    const testUrl = `${viteOrigin}/__uc7_test__`;
    assert.equal(
      (await fetch(testUrl, { signal: AbortSignal.timeout(5000) })).status,
      200,
    );
    const browserModule = await fetch(`${viteOrigin}/@fs${browserEntry}`, {
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(browserModule.status, 200, (await browserModule.text()).slice(0, 2000));

    const chromiumCandidates = [
      process.env.CHROMIUM_BIN,
      "/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome",
      "/root/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell",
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
        // Continue to the next installed browser candidate.
      }
    }
    assert.ok(chromiumPath, "UC-7 startup verification requires Chromium.");

    const profile = join(temporaryRoot, "chromium-profile");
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
    let browserStderr = "";
    browserProcess.stderr.setEncoding("utf8");
    browserProcess.stderr.on("data", (chunk) => {
      browserStderr = `${browserStderr}${chunk}`.slice(-6000);
    });
    const activePortFile = join(profile, "DevToolsActivePort");
    let devtoolsPort;
    const startupDeadline = Date.now() + 8000;
    while (Date.now() < startupDeadline) {
      try {
        devtoolsPort = Number((await readFile(activePortFile, "utf8")).split("\n")[0]);
        break;
      } catch {
        if (browserProcess.exitCode !== null) {
          throw new Error(`Chromium exited during startup: ${browserStderr}`);
        }
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
      }
    }
    assert.ok(devtoolsPort, `Chromium DevTools did not start: ${browserStderr}`);
    const targets = await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`).then(
      (response) => response.json(),
    );
    const pageTarget = targets.find((target) => target.type === "page");
    assert.ok(pageTarget, "Chromium did not create a page target.");
    browserSocket = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      browserSocket.addEventListener("open", resolveOpen, { once: true });
      browserSocket.addEventListener(
        "error",
        () => rejectOpen(new Error("Chromium DevTools WebSocket could not be opened.")),
        { once: true },
      );
    });

    let nextCommandId = 0;
    const pendingCommands = new Map();
    const runtimeErrors = [];
    browserSocket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.method === "Runtime.exceptionThrown") {
        runtimeErrors.push(message.params.exceptionDetails.text);
      }
      if (message.id !== undefined) {
        const pending = pendingCommands.get(message.id);
        if (pending !== undefined) {
          pendingCommands.delete(message.id);
          if (message.error !== undefined) {
            pending.reject(new Error(message.error.message));
          } else {
            pending.resolve(message.result);
          }
        }
      }
    });
    const command = (method, params = {}) =>
      new Promise((resolveCommand, rejectCommand) => {
        const id = ++nextCommandId;
        const timer = setTimeout(() => {
          pendingCommands.delete(id);
          rejectCommand(new Error(`Chromium command timed out: ${method}`));
        }, 5000);
        pendingCommands.set(id, {
          resolve: (result) => {
            clearTimeout(timer);
            resolveCommand(result);
          },
          reject: (error) => {
            clearTimeout(timer);
            rejectCommand(error);
          },
        });
        browserSocket.send(JSON.stringify({ id, method, params }));
      });
    browserClose = () => command("Browser.close");
    await command("Network.enable");
    // The browser receives the normal test account cookie; the production current-session route still establishes its UI identity.
    const cookieInstalled = await command("Network.setCookie", {
      url: testUrl,
      name: owner.cookieName,
      value: owner.cookieValue,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    });
    assert.equal(cookieInstalled.success, true);
    await command("Runtime.enable");
    await command("Page.enable");
    await command("Page.navigate", { url: testUrl });

    const browserDeadline = Date.now() + 40_000;
    let pageReport;
    while (Date.now() < browserDeadline) {
      const evaluation = await command("Runtime.evaluate", {
        expression:
          "({status: document.querySelector('#uc7-result')?.dataset.status, text: document.querySelector('#uc7-result')?.textContent})",
        returnByValue: true,
      });
      pageReport = evaluation.result?.value;
      if (pageReport?.status === "passed") {
        break;
      }
      if (pageReport?.status === "failed") {
        throw new Error(`UC-7 browser flow failed:\n${pageReport.text}`);
      }
      if (runtimeErrors.length > 0) {
        throw new Error(`UC-7 browser module failed:\n${runtimeErrors.join("\n")}`);
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
    }
    assert.equal(
      pageReport?.status,
      "passed",
      `UC-7 browser flow did not complete: ${pageReport?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`,
    );

    const blankAuthorization = authorizationCalls.find(
      (call) =>
        call.kind === "account" &&
        call.operationIdentifier === "create_blank_document" &&
        call.decision === "permitted",
    );
    const templateAuthorization = authorizationCalls.find(
      (call) =>
        call.kind === "owned-resource" &&
        call.resourceId === ownerTemplateId &&
        call.operationIdentifier === "create_document_from_template" &&
        call.decision === "permitted",
    );
    const collectionAuthorization = authorizationCalls.find(
      (call) =>
        call.kind === "account" &&
        call.operationIdentifier === "read_template_collection" &&
        call.decision === "permitted",
    );
    assert.ok(blankAuthorization, "The blank creation route did not use its account authorization decision.");
    assert.ok(templateAuthorization, "The template creation route did not authorize its selected template.");
    assert.ok(collectionAuthorization, "Template discovery did not use the server's account decision.");

    const otherDocumentsBefore = await request("GET", "/api/documents", {
      session: other,
    });
    assert.equal(otherDocumentsBefore.statusCode, 200);
    const deniedTemplateCreate = await request("POST", "/api/documents", {
      session: other,
      payload: {
        kind: "from-template",
        name: "Unauthorized derived document",
        templateId: ownerTemplateId,
      },
    });
    assert.equal(deniedTemplateCreate.statusCode, 403, deniedTemplateCreate.body);
    assert.equal(deniedTemplateCreate.body.includes("Owner template"), false);
    assert.ok(
      authorizationCalls.some(
        (call) =>
          call.kind === "owned-resource" &&
          call.resourceId === ownerTemplateId &&
          call.operationIdentifier === "create_document_from_template" &&
          call.decision === "denied",
      ),
      "Cross-account use of a selected template did not receive a denied ownership decision.",
    );
    const otherDocumentsAfter = await request("GET", "/api/documents", {
      session: other,
    });
    assert.deepEqual(
      otherDocumentsAfter.json().map((document) => document.documentId),
      otherDocumentsBefore.json().map((document) => document.documentId),
      "A denied template-based creation left no document behind.",
    );

    process.stdout.write(`PASS UC-7 ${pageReport.text}\n`);
  } catch (error) {
    resultError = error;
  } finally {
    if (browserProcess?.exitCode === null && browserSocket?.readyState === WebSocket.OPEN) {
      try {
        await browserClose?.();
      } catch {
        // Chromium may close its socket before acknowledging shutdown.
      }
    }
    browserSocket?.close();
    if (browserProcess?.exitCode === null) {
      browserProcess.kill("SIGTERM");
      await Promise.race([
        new Promise((resolveExit) => browserProcess.once("exit", resolveExit)),
        new Promise((resolveTimeout) => setTimeout(resolveTimeout, 2000)),
      ]);
      if (browserProcess.exitCode === null) {
        try {
          process.kill(-browserProcess.pid, "SIGKILL");
        } catch {
          // Chromium has already exited.
        }
      }
    }
    await viteServer?.close();
    await app?.close();
    if (connection?.open === true) {
      connection.close();
    }
    if (previousStorageLocation === undefined) {
      delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    } else {
      process.env.BACKEND_SOURCE_STORAGE_LOCATION = previousStorageLocation;
    }
    await rm(temporaryRoot, { recursive: true, force: true });
    if (createdDependencyLink) {
      await rm(dependencyLink, { force: true });
    }
  }

  if (resultError !== undefined) {
    throw resultError;
  }
});
