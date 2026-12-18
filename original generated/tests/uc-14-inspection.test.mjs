// UC-14 runs through real Chromium, browser interfaces, Fastify routes, and
// SQLite. Accounts, revisions, and the source-metadata row are isolated test
// fixtures; source upload and mutation behavior are outside this read use case.

import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createServer as createTcpServer } from "node:net";
import { fileURLToPath } from "node:url";

import Database from "better-sqlite3";
import Fastify from "fastify";
import { createServer as createViteServer } from "vite";

const repositoryRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const savedEnvironment = {
  database: process.env.BACKEND_SQLITE_DATABASE_LOCATION,
  storage: process.env.BACKEND_SOURCE_STORAGE_LOCATION,
  frontendApi: process.env.VITE_FRONTEND_HTTP_API_BASE,
};
const chromiumCandidates = [
  process.env.CHROMIUM_BIN,
  "/root/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell",
  "/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome",
].filter(Boolean);
const temporaryRoot = await mkdtemp(join(tmpdir(), "designflow-uc14-"));
let vite;
let api;
let database;
let browserProcess;
let browserSocket;
let nextCommandId = 0;
const pendingCommands = new Map();
const requestTrace = [];
const runtimeErrors = [];
const serverErrors = [];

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

function accountFixture(database, email) {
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
  return { accountId, sessionToken, cookie: `designflow_session=${sessionToken}` };
}

function makeInspectorDesign(baseDesign, sourceId) {
  const design = structuredClone(baseDesign);
  const pageId = design.pages[0].pageId;
  const frameId = randomUUID();
  const childId = randomUUID();
  const imageId = randomUUID();
  const definitionId = randomUUID();
  const definitionRootId = randomUUID();
  const componentDescendantId = randomUUID();
  const logicalDescendantId = randomUUID();
  const instanceId = randomUUID();
  const interactionId = randomUUID();

  design.imageSourceIds = [sourceId];
  design.layers = {
    [frameId]: {
      kind: "frame",
      layerId: frameId,
      pageId,
      parentLayerId: null,
      siblingOrder: 0,
      name: "Flow frame",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 10, y: 20, rotationDegrees: 0 },
      size: { width: 240, height: 320 },
      background: null,
      stroke: null,
      shadow: null,
      cornerRadius: 0,
      clipContent: false,
      layout: {
        kind: "auto",
        direction: "vertical",
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        gap: 0,
        mainAxisAlignment: "start",
        crossAxisAlignment: "start",
        widthSizing: "fixed",
        heightSizing: "fixed",
      },
    },
    [childId]: {
      kind: "rectangle",
      layerId: childId,
      pageId,
      parentLayerId: frameId,
      siblingOrder: 0,
      name: "Fill child",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 0, y: 0, rotationDegrees: 0 },
      size: { width: 360, height: 80 },
      appearance: {
        fill: {
          kind: "solid",
          enabled: true,
          color: { red: 0.1, green: 0.4, blue: 0.8, alpha: 1 },
        },
        stroke: null,
        shadow: null,
      },
      responsiveRules: { flowSizing: { width: "fill", height: "fixed" } },
    },
    [imageId]: {
      kind: "image",
      layerId: imageId,
      pageId,
      parentLayerId: null,
      siblingOrder: 1,
      name: "Source image",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 300, y: 20, rotationDegrees: 0 },
      sourceId,
      size: { width: 24, height: 16 },
      fitting: "contain",
      cropSourceOffset: { x: 0, y: 0 },
      stroke: null,
      shadow: null,
    },
    [definitionRootId]: {
      kind: "component-definition",
      layerId: definitionRootId,
      pageId,
      parentLayerId: null,
      siblingOrder: 2,
      name: "Badge definition",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 500, y: 20, rotationDegrees: 0 },
      definitionId,
      size: { width: 120, height: 48 },
      background: null,
      stroke: null,
      shadow: null,
      cornerRadius: 4,
      clipContent: true,
      layout: { kind: "free" },
    },
    [componentDescendantId]: {
      kind: "rectangle",
      layerId: componentDescendantId,
      pageId,
      parentLayerId: definitionRootId,
      siblingOrder: 0,
      name: "Badge content",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 0, y: 0, rotationDegrees: 0 },
      logicalDescendantId,
      size: { width: 100, height: 32 },
      appearance: { fill: null, stroke: null, shadow: null },
    },
    [instanceId]: {
      kind: "component-instance",
      layerId: instanceId,
      pageId,
      parentLayerId: null,
      siblingOrder: 3,
      name: "Badge instance",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 700, y: 20, rotationDegrees: 0 },
      component: { kind: "definition", definitionId },
      overrides: [
        {
          descendantId: logicalDescendantId,
          property: "solid-fill",
          value: { red: 0.8, green: 0.2, blue: 0.2, alpha: 1 },
        },
      ],
    },
  };

  design.componentDefinitions = {
    [definitionId]: { definitionId, rootLayerId: definitionRootId },
  };
  design.prototype = {
    startFrameId: frameId,
    interactions: {
      [interactionId]: {
        interactionId,
        sourceLayerId: childId,
        trigger: "click",
        action: {
          kind: "navigate-to",
          destinationFrameId: frameId,
          animation: { kind: "instant" },
        },
      },
    },
  };

  return {
    design,
    pageId,
    frameId,
    childId,
    imageId,
    definitionId,
    definitionRootId,
    componentDescendantId,
    instanceId,
    interactionId,
  };
}

async function startInfrastructure() {
  process.env.BACKEND_SQLITE_DATABASE_LOCATION = join(temporaryRoot, "uc14.sqlite");
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(temporaryRoot, "source-storage");

  database = new Database(process.env.BACKEND_SQLITE_DATABASE_LOCATION);
  database.pragma("foreign_keys = ON");
  database.exec(
    await readFile(
      join(repositoryRoot, "apps/api/src/persistence/schema.sql"),
      "utf8",
    ),
  );

  const port = await reservePort();
  const apiBase = `http://127.0.0.1:${port}`;
  const viteSsr = await createViteServer({
    configFile: join(repositoryRoot, "apps/web/vite.config.ts"),
    root: join(repositoryRoot, "apps/web"),
    cacheDir: join(temporaryRoot, "vite-cache"),
    envPrefix: "VITE_",
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
  const load = (path) => viteSsr.ssrLoadModule(join(repositoryRoot, path));
  const [
    datastoreModule,
    transactionModule,
    authModule,
    authorizationModule,
    registrationModule,
    sessionModule,
    relayModule,
    cookieModule,
    operationModule,
    libraryRetrievalModule,
    revisionRetrievalModule,
    handlersModule,
    authGuardModule,
    csrfModule,
    routeHostModule,
    readinessModule,
    errorMapperModule,
    imageProcessorModule,
    sourceStorageModule,
  ] = await Promise.all([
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
    load("apps/api/src/media/image-asset-processor.ts"),
    load("apps/api/src/storage/backend-source-file-storage.ts"),
  ]);
  await viteSsr.close();

  const transactionScope = new transactionModule.SqliteTransactionScope(database);
  const datastore = new datastoreModule.SQLiteDatastore(database, transactionScope);
  const authentication = new authModule.AccountAuthenticationProducer(datastore);
  const authorization = new authorizationModule.AccountOwnedResourceAuthorizationProducer(
    datastore,
    authentication,
  );
  const cookieAdapter = new cookieModule.FastifySessionCookieAdapter();
  const routeHandlers = new handlersModule.FastifyApiRouteHandlers(
    new registrationModule.AccountRegistrationProcessor(datastore, transactionScope),
    new sessionModule.AccountSessionManagementProcessor(
      authentication,
      datastore,
      transactionScope,
    ),
    new relayModule.ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
    cookieAdapter,
    new operationModule.DesignDocumentOperationProcessor(
      authorization,
      datastore,
      transactionScope,
    ),
    new libraryRetrievalModule.DocumentLibraryRetrievalProcessor(authorization, datastore),
    new revisionRetrievalModule.SavedRevisionRetrievalProcessor(authorization, datastore),
    undefined,
    new imageProcessorModule.ImageAssetProcessor(
      authorization,
      datastore,
      transactionScope,
    ),
    undefined,
    undefined,
    undefined,
    undefined,
  );

  api = Fastify({ logger: false });
  api.addHook("onError", async (request, _reply, error) => {
    serverErrors.push({
      method: request.method,
      url: request.url,
      message: error.message,
      stack: error.stack,
    });
  });
  api.addHook("onRequest", async (request) => {
    requestTrace.push({
      method: request.method,
      url: request.url.split("?", 1)[0],
      cookie: request.headers.cookie ?? "",
    });
  });
  const sessionGuard = new authGuardModule.FastifySessionAuthenticationGuard(
    authentication,
    cookieAdapter,
  );
  new routeHostModule.FastifyRouteRegistrationHost(api).register_fastify_participants(
    routeHandlers,
    new readinessModule.ReadinessEndpoint({ isReady: () => true }),
    sessionGuard,
    new csrfModule.FastifyCsrfOriginGuard(),
    cookieAdapter,
    new errorMapperModule.FastifyErrorResponseMapper(),
  );
  await api.listen({ host: "127.0.0.1", port });

  const owner = accountFixture(database, "uc14-owner@example.test");
  const other = accountFixture(database, "uc14-other@example.test");
  const apiRequest = async (method, path, body) => {
    const headers = new Headers({ Cookie: owner.cookie });
    if (!new Set(["GET", "HEAD", "OPTIONS", "TRACE"]).has(method)) {
      headers.set("Origin", apiBase);
    }
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await fetch(`${apiBase}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(8_000),
    });
    return {
      response,
      body: response.status === 204 ? undefined : await response.json(),
    };
  };

  const created = await apiRequest("POST", "/api/documents", {
    kind: "blank",
    name: "UC-14 inspection fixture",
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));

  const sourceId = randomUUID();
  // The real canvas loads original bytes for the authored image layer, so this
  // test-only source fixture includes its immutable 1×1 PNG file as well as the
  // metadata row. It does not exercise source-upload behavior.
  const sourceBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nxoAAAAASUVORK5CYII=",
    "base64",
  );
  const expectedDigest = createHash("sha256").update(sourceBytes).digest("hex");
  await sourceStorageModule.BackendSourceFileStorage.stageSourceBytes(
    sourceId,
    sourceBytes,
  );
  await sourceStorageModule.BackendSourceFileStorage.promoteStagedSource(sourceId);
  await datastore.insertImageSourceAndDocumentReference(
    {
      sourceId,
      ownerAccountId: owner.accountId,
      filename: "inspection-source.png",
      mediaType: "image/png",
      byteSize: sourceBytes.byteLength,
      width: 1,
      height: 1,
      sha256: expectedDigest,
    },
    created.body.documentId,
  );

  const inspectorFixture = makeInspectorDesign(created.body.design, sourceId);
  const firstSave = await apiRequest(
    "PATCH",
    `/api/documents/${created.body.documentId}/design`,
    { baseRevisionId: created.body.revisionId, design: inspectorFixture.design },
  );
  assert.equal(firstSave.response.status, 200, JSON.stringify(firstSave.body));
  const latestDesign = structuredClone(inspectorFixture.design);
  latestDesign.pages[0].name = "Latest saved page";
  const secondSave = await apiRequest(
    "PATCH",
    `/api/documents/${created.body.documentId}/design`,
    { baseRevisionId: firstSave.body.revisionId, design: latestDesign },
  );
  assert.equal(secondSave.response.status, 200, JSON.stringify(secondSave.body));

  const frontendPort = await reservePort();
  const frontendBase = `http://localhost:${frontendPort}`;
  process.env.VITE_FRONTEND_HTTP_API_BASE = frontendBase;
  const browserEntry = join(repositoryRoot, "tests/uc-14-inspection.browser.tsx");
  const testPagePlugin = {
    name: "uc-14-inspection-test-page",
    configureServer(server) {
      server.middlewares.use("/__uc14_test__", (_request, response) => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(
          `<!doctype html><html><head><meta charset="utf-8"><title>UC-14</title></head><body style="margin:0"><pre id="uc14-result" data-status="pending">PENDING</pre><div id="root" style="width:1440px;height:900px"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
        );
      });
    },
  };
  vite = await createViteServer({
    configFile: join(repositoryRoot, "apps/web/vite.config.ts"),
    root: join(repositoryRoot, "apps/web"),
    plugins: [testPagePlugin],
    cacheDir: join(temporaryRoot, "vite-browser-cache"),
    envPrefix: "VITE_",
    logLevel: "silent",
    server: {
      host: "127.0.0.1",
      port: frontendPort,
      strictPort: true,
      fs: { allow: [repositoryRoot] },
      proxy: { "/api": { target: apiBase, changeOrigin: false } },
    },
    appType: "spa",
  });
  await vite.listen();

  return {
    owner,
    other,
    apiBase,
    frontendBase,
    documentId: created.body.documentId,
    initialRevisionId: created.body.revisionId,
    inspectedRevisionId: firstSave.body.revisionId,
    latestRevisionId: secondSave.body.revisionId,
    sourceId,
    expectedDigest,
    pageId: inspectorFixture.pageId,
    frameId: inspectorFixture.frameId,
    childId: inspectorFixture.childId,
    definitionId: inspectorFixture.definitionId,
    definitionRootId: inspectorFixture.definitionRootId,
    componentDescendantId: inspectorFixture.componentDescendantId,
    instanceId: inspectorFixture.instanceId,
    interactionId: inspectorFixture.interactionId,
  };
}

async function startBrowser(frontendBase, ownerSessionToken, fixture) {
  let chromiumPath;
  for (const candidate of chromiumCandidates) {
    try {
      await access(candidate);
      chromiumPath = candidate;
      break;
    } catch {
      // Try the next installed Chromium binary.
    }
  }
  assert.ok(chromiumPath, "UC-14 browser verification requires Chromium.");

  const profile = join(temporaryRoot, "chromium-profile");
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
  const startupDeadline = Date.now() + 8_000;
  while (Date.now() < startupDeadline) {
    try {
      devtoolsPort = Number((await readFile(activePortFile, "utf8")).split("\n")[0]);
      break;
    } catch {
      if (browserProcess.exitCode !== null) {
        throw new Error(`Chromium exited during startup: ${browserStderr}`);
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
  }
  assert.ok(devtoolsPort, `Chromium DevTools did not start: ${browserStderr}`);

  const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
  const pageTarget = targets.find((target) => target.type === "page");
  assert.ok(pageTarget, "Chromium did not create a browser page target.");
  browserSocket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolveOpen, reject) => {
    browserSocket.addEventListener("open", resolveOpen, { once: true });
    browserSocket.addEventListener(
      "error",
      () => reject(new Error("Chromium DevTools WebSocket could not be opened.")),
      { once: true },
    );
  });

  browserSocket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") {
      runtimeErrors.push(message.params.exceptionDetails.text);
    }
    if (message.id !== undefined) {
      const pending = pendingCommands.get(message.id);
      if (pending !== undefined) {
        pendingCommands.delete(message.id);
        if (message.error !== undefined) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      }
    }
  });

  const command = (method, params = {}) =>
    new Promise((resolveCommand, reject) => {
      const id = ++nextCommandId;
      const timer = setTimeout(() => {
        pendingCommands.delete(id);
        reject(new Error(`Chromium command timed out: ${method}`));
      }, 5_000);
      pendingCommands.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolveCommand(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      browserSocket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const response = await command("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (response.exceptionDetails !== undefined) {
      throw new Error(response.exceptionDetails.text);
    }
    return response.result?.value;
  };

  await command("Network.enable");
  await command("Page.enable");
  await command("Runtime.enable");
  const setSessionCookie = async (sessionToken) => {
    await command("Network.setCookie", {
      name: "designflow_session",
      value: sessionToken,
      url: frontendBase,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    });
  };
  await setSessionCookie(ownerSessionToken);
  const testUrl = new URL("/__uc14_test__", frontendBase);
  for (const [key, value] of Object.entries({
    documentId: fixture.documentId,
    inspectedRevisionId: fixture.inspectedRevisionId,
    latestRevisionId: fixture.latestRevisionId,
    sourceId: fixture.sourceId,
    expectedDigest: fixture.expectedDigest,
    pageId: fixture.pageId,
    frameId: fixture.frameId,
    childId: fixture.childId,
    definitionId: fixture.definitionId,
    definitionRootId: fixture.definitionRootId,
    componentDescendantId: fixture.componentDescendantId,
    instanceId: fixture.instanceId,
    interactionId: fixture.interactionId,
  })) {
    testUrl.searchParams.set(key, value);
  }
  await command("Page.navigate", { url: testUrl.href });

  const readSessionToken = async () => {
    const result = await command("Network.getCookies", { urls: [frontendBase] });
    return result.cookies.find((cookie) => cookie.name === "designflow_session")?.value;
  };
  return { command, evaluate, setSessionCookie, readSessionToken, frontendBase };
}

async function waitForStatus(evaluate, expected, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let state;
  while (Date.now() < deadline) {
    state = await evaluate(`({status: document.querySelector('#uc14-result')?.dataset.status, text: document.querySelector('#uc14-result')?.textContent})`);
    if (expected.includes(state?.status) || state?.status === "failed") return state;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  return state;
}

async function main() {
  const fixture = await startInfrastructure();
  const browser = await startBrowser(
    fixture.frontendBase,
    fixture.owner.sessionToken,
    fixture,
  );
  const startResult = await fetch(`${fixture.frontendBase}/__uc14_test__`, {
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(startResult.status, 200);
  const ownerState = await waitForStatus(browser.evaluate, ["owner-passed"]);
  assert.equal(
    ownerState?.status,
    "owner-passed",
    `UC-14 browser flow failed: ${ownerState?.text ?? "no result marker"}`,
  );

  await browser.setSessionCookie(fixture.other.sessionToken);
  assert.equal(await browser.readSessionToken(), fixture.other.sessionToken);
  await browser.evaluate("window.__uc14CheckOtherAccount()");
  const otherState = await waitForStatus(browser.evaluate, ["other-passed"]);
  assert.equal(
    otherState?.status,
    "other-passed",
    `UC-14 owner-denial checks failed: ${otherState?.text ?? "no result marker"}`,
  );

  await browser.command("Network.deleteCookies", {
    name: "designflow_session",
    url: fixture.frontendBase,
  });
  assert.equal(await browser.readSessionToken(), undefined);
  await browser.evaluate("window.__uc14CheckUnauthenticated()");
  const unauthenticatedState = await waitForStatus(browser.evaluate, ["unauthenticated-passed"]);
  assert.equal(
    unauthenticatedState?.status,
    "unauthenticated-passed",
    `UC-14 unauthenticated denial check failed: ${unauthenticatedState?.text ?? "no result marker"}`,
  );

  const readRevisionPath = `/api/documents/${fixture.documentId}/revisions/${fixture.inspectedRevisionId}`;
  const metadataPath = `/api/image-sources/${fixture.sourceId}/metadata`;
  assert.ok(
    requestTrace.some(
      (request) =>
        request.method === "GET" &&
        request.url === readRevisionPath &&
        request.cookie.includes(fixture.owner.sessionToken),
    ),
    "The specified-revision browser call did not reach Fastify with owner session evidence.",
  );
  assert.ok(
    requestTrace.some(
      (request) =>
        request.method === "GET" &&
        request.url === metadataPath &&
        request.cookie.includes(fixture.owner.sessionToken),
    ),
    "The metadata browser call did not reach Fastify with owner session evidence.",
  );
  assert.ok(
    requestTrace.some(
      (request) =>
        request.url === readRevisionPath &&
        request.cookie.includes(fixture.other.sessionToken),
    ),
    "The other account did not reach the saved-revision ownership check.",
  );
  assert.ok(
    requestTrace.some(
      (request) =>
        request.url === metadataPath &&
        request.cookie.includes(fixture.other.sessionToken),
    ),
    "The other account did not reach the source-metadata ownership check.",
  );
  assert.ok(
    requestTrace.some(
      (request) => request.url === metadataPath && request.cookie === "",
    ),
    "The unauthenticated metadata request did not reach the session guard.",
  );
  assert.deepEqual(runtimeErrors, []);
}

try {
  await main();
  process.stdout.write(
    "PASS UC-14: Chromium verified resolved inspector geometry and authorized saved-state/source-metadata reads.\n",
  );
} catch (error) {
  process.stderr.write(`UC-14 Fastify errors: ${JSON.stringify(serverErrors)}\n`);
  process.stderr.write(
    `UC-14 request trace: ${JSON.stringify(requestTrace.map(({ method, url, cookie }) => ({ method, url, hasCookie: cookie !== "" })))}\n`,
  );
  throw error;
} finally {
  if (browserSocket !== undefined) browserSocket.close();
  if (browserProcess !== undefined && browserProcess.exitCode === null) {
    browserProcess.kill("SIGTERM");
    await Promise.race([
      once(browserProcess, "exit"),
      new Promise((resolveWait) => setTimeout(resolveWait, 2_000)),
    ]);
    if (browserProcess.exitCode === null) browserProcess.kill("SIGKILL");
  }
  if (vite !== undefined) await vite.close().catch(() => undefined);
  if (api !== undefined) await api.close().catch(() => undefined);
  if (database !== undefined && database.open) database.close();
  if (savedEnvironment.database === undefined) delete process.env.BACKEND_SQLITE_DATABASE_LOCATION;
  else process.env.BACKEND_SQLITE_DATABASE_LOCATION = savedEnvironment.database;
  if (savedEnvironment.storage === undefined) delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
  else process.env.BACKEND_SOURCE_STORAGE_LOCATION = savedEnvironment.storage;
  if (savedEnvironment.frontendApi === undefined) delete process.env.VITE_FRONTEND_HTTP_API_BASE;
  else process.env.VITE_FRONTEND_HTTP_API_BASE = savedEnvironment.frontendApi;
  await rm(temporaryRoot, { recursive: true, force: true });
}
