import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { deflateSync } from "node:zlib";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const apiRequire = createRequire(path.join(repositoryRoot, "apps/api/package.json"));
const Fastify = apiRequire("fastify");
const Database = apiRequire("better-sqlite3");
const browserEntry = path.join(
  repositoryRoot,
  "tests/uc-23-component-instances-and-overrides.browser.tsx",
);
const chromiumCandidates = [
  process.env.CHROMIUM_BIN,
  "/root/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell",
  "/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome",
].filter(Boolean);

let chromiumPath;
for (const candidate of chromiumCandidates) {
  try {
    await readFile(candidate);
    chromiumPath = candidate;
    break;
  } catch {
    // Try the next locally installed browser executable.
  }
}
assert.ok(chromiumPath, "UC-23 browser verification requires Chromium.");

const documentId = "document-uc23";
const sourceIds = [
  "image-default-source-uc23",
  "image-alternate-source-uc23",
];
function pngCrc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) === 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(pngCrc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

const imageHeader = Buffer.alloc(13);
imageHeader.writeUInt32BE(1, 0);
imageHeader.writeUInt32BE(1, 4);
imageHeader[8] = 8;
imageHeader[9] = 6;
const pngBytes = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk("IHDR", imageHeader),
  pngChunk("IDAT", deflateSync(Buffer.from([0, 40, 90, 210, 255]))),
  pngChunk("IEND", Buffer.alloc(0)),
]);
const imageDescriptors = sourceIds.map((sourceId, index) => ({
  sourceId,
  filename: index === 0 ? "default-uc23.png" : "alternate-uc23.png",
  mediaType: "image/png",
  byteSize: pngBytes.length,
  width: 1,
  height: 1,
  sha256: `${index}`.repeat(64),
}));
const savedRequests = [];

const apiFixture = createHttpServer(async (request, response) => {
  const origin = request.headers.origin ?? "*";
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Credentials", "true");
  response.setHeader("Access-Control-Allow-Methods", "GET, PATCH, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "content-type");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }

  if (
    request.method === "GET" &&
    request.url === `/api/documents/${documentId}/assets/images`
  ) {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ documentId, assets: imageDescriptors }));
    return;
  }

  const contentMatch = request.url?.match(/^\/api\/image-sources\/([^/]+)\/content$/);
  if (request.method === "GET" && contentMatch !== null) {
    const sourceId = decodeURIComponent(contentMatch[1]);
    if (!sourceIds.includes(sourceId)) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": "image/png",
      "Content-Length": pngBytes.length,
    });
    response.end(pngBytes);
    return;
  }

  if (
    request.method === "PATCH" &&
    request.url === `/api/documents/${documentId}/design`
  ) {
    let body = "";
    for await (const chunk of request) {
      body += chunk.toString();
    }
    savedRequests.push(JSON.parse(body));
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ revisionId: `revision-uc23-saved-${savedRequests.length}` }));
    return;
  }

  response.writeHead(404, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ code: "test_route_missing", message: request.url }));
});

await new Promise((resolve, reject) => {
  apiFixture.once("error", reject);
  apiFixture.listen(0, "127.0.0.1", resolve);
});
const apiAddress = apiFixture.address();
assert.ok(apiAddress && typeof apiAddress === "object");
const apiOrigin = `http://127.0.0.1:${apiAddress.port}`;
const previousApiBase = process.env.VITE_FRONTEND_HTTP_API_BASE;
process.env.VITE_FRONTEND_HTTP_API_BASE = apiOrigin;

const portProbe = createTcpServer();
await new Promise((resolve, reject) => {
  portProbe.once("error", reject);
  portProbe.listen(0, "127.0.0.1", resolve);
});
const viteAddress = portProbe.address();
assert.ok(viteAddress && typeof viteAddress === "object");
const vitePort = viteAddress.port;
await new Promise((resolve, reject) =>
  portProbe.close((error) => (error ? reject(error) : resolve())),
);

const testPagePlugin = {
  name: "uc-23-component-instances-and-overrides-test-page",
  configureServer(server) {
    server.middlewares.use("/__uc23_test__", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>UC-23 verification</title></head><body><pre id="uc23-result" data-status="pending">PENDING</pre><div id="root"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
      );
    });
  },
};

const server = await createViteServer({
  configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
  plugins: [testPagePlugin],
  logLevel: "silent",
  server: {
    host: "127.0.0.1",
    port: vitePort,
    strictPort: true,
    fs: { allow: [repositoryRoot] },
  },
});
const profile = await mkdtemp(path.join(tmpdir(), "uc23-chromium-profile-"));
let browserProcess;
let browserSocket;
let closeBrowser = async () => undefined;
let persistenceApi;
let persistenceDatabase;

try {
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  const testUrl = `http://127.0.0.1:${address.port}/__uc23_test__`;
  const testPage = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  const testPageText = await testPage.text();
  assert.equal(testPage.status, 200);
  assert.match(testPageText, /uc23-result/);
  const browserModule = await fetch(
    `http://127.0.0.1:${address.port}/@fs${browserEntry}`,
    { signal: AbortSignal.timeout(10000) },
  );
  const browserModuleText = await browserModule.text();
  assert.equal(browserModule.status, 200, browserModuleText.slice(0, 2000));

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

  const targetsResponse = await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`);
  const targets = await targetsResponse.json();
  const pageTarget = targets.find((target) => target.type === "page");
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
    new Promise((resolve, reject) => {
      const id = ++nextCommandId;
      const timer = setTimeout(() => {
        pendingCommands.delete(id);
        reject(new Error(`Chromium command timed out: ${method}`));
      }, 5000);
      pendingCommands.set(id, {
        resolve: (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      browserSocket.send(JSON.stringify({ id, method, params }));
    });
  closeBrowser = () => command("Browser.close");
  await command("Runtime.enable");
  await command("Page.enable");
  await command("Page.navigate", { url: testUrl });

  const browserDeadline = Date.now() + 35_000;
  let pageReport;
  while (Date.now() < browserDeadline) {
    const evaluation = await command("Runtime.evaluate", {
      expression:
        "({status: document.querySelector('#uc23-result')?.dataset.status, text: document.querySelector('#uc23-result')?.textContent})",
      returnByValue: true,
    });
    pageReport = evaluation.result?.value;
    if (pageReport?.status === "passed") {
      break;
    }
    if (pageReport?.status === "failed") {
      throw new Error(`UC-23 browser flow failed:\n${pageReport.text}`);
    }
    if (runtimeErrors.length > 0) {
      throw new Error(`UC-23 browser module failed:\n${runtimeErrors.join("\n")}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  assert.equal(
    pageReport?.status,
    "passed",
    `UC-23 browser flow did not complete: ${pageReport?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`,
  );
  assert.equal(savedRequests.length, 2, "The existing Save action did not persist both the overridden and detached design states.");
  const overrideSaveRequest = savedRequests[0];
  const finalSaveRequest = savedRequests[1];
  assert.equal(overrideSaveRequest.baseRevisionId, "revision-uc23");
  const savedOverriddenInstance = Object.values(overrideSaveRequest.design.layers).find(
    (layer) => layer.kind === "component-instance" && layer.component.kind === "variant-member" && layer.component.memberId === "member-active-uc23",
  );
  assert.ok(savedOverriddenInstance, "The first saved design omitted its linked variant instance.");
  assert.deepEqual(
    new Set(savedOverriddenInstance.overrides.map((override) => override.property)),
    new Set(["text", "solid-fill", "image-source", "visibility"]),
    "The first saved revision must include every supported instance override.",
  );
  const savedFillOverride = savedOverriddenInstance.overrides.find(
    (override) => override.property === "solid-fill",
  );
  assert.ok(savedFillOverride && Math.abs(savedFillOverride.value.alpha - 0.35) < 0.001, "The saved solid-fill override must retain its per-instance alpha.");
  assert.equal(finalSaveRequest.baseRevisionId, "revision-uc23-saved-1");
  assert.ok(
    Object.values(finalSaveRequest.design.layers).some(
      (layer) =>
        layer.kind === "component-instance" &&
        layer.component.kind === "variant-member" &&
        layer.component.memberId === "member-default-uc23",
    ),
    "The saved revision request omitted its linked variant relationship.",
  );
  assert.ok(
    Object.values(finalSaveRequest.design.layers).some(
      (layer) => layer.kind === "frame" && layer.name === "Active Card",
    ),
    "The saved revision request omitted the detached authored hierarchy.",
  );

  // The browser fixture returns deterministic HTTP responses so its UI state can be isolated.
  // Submit those exact captured UC-23 design snapshots to the real Fastify save route as a
  // separate integration check; its in-memory SQLite data is test-only and is always closed.
  const apiSource = path.join(repositoryRoot, "apps/api/src");
  const loadApiModule = (relativePath) =>
    server.ssrLoadModule(`/@fs${path.join(apiSource, relativePath)}`);
  const [
    { AccountAuthenticationProducer },
    { AccountOwnedResourceAuthorizationProducer },
    { AccountRegistrationProcessor },
    { AccountSessionManagementProcessor },
    { FastifySessionAuthenticationGuard },
    { FastifySessionCookieAdapter },
    { ApplicationServerToBrowserAuthenticatedPrincipalRelay },
    { SqliteTransactionScope },
    { SQLiteDatastore },
    { DesignDocumentOperationProcessor },
    { DocumentLibraryRetrievalProcessor },
    { SavedRevisionRetrievalProcessor },
    { FastifyApiRouteHandlers },
    { FastifyCsrfOriginGuard },
    { FastifyErrorResponseMapper },
    { FastifyRouteRegistrationHost },
    { ReadinessEndpoint },
  ] = await Promise.all([
    loadApiModule("auth/account-authentication-producer.ts"),
    loadApiModule("auth/account-owned-resource-authorization-producer.ts"),
    loadApiModule("auth/account-registration-processor.ts"),
    loadApiModule("auth/account-session-management-processor.ts"),
    loadApiModule("auth/fastify-session-authentication-guard.ts"),
    loadApiModule("auth/fastify-session-cookie-adapter.ts"),
    loadApiModule("auth/application-server-to-browser-authenticated-principal-relay.ts"),
    loadApiModule("db/sqlite-transaction-scope.ts"),
    loadApiModule("db/sqlite-datastore.ts"),
    loadApiModule("documents/design-document-operation-processor.ts"),
    loadApiModule("documents/document-library-retrieval-processor.ts"),
    loadApiModule("documents/saved-revision-retrieval-processor.ts"),
    loadApiModule("http/fastify-api-route-handlers.ts"),
    loadApiModule("http/fastify-csrf-origin-guard.ts"),
    loadApiModule("http/fastify-error-response-mapper.ts"),
    loadApiModule("http/fastify-route-registration-host.ts"),
    loadApiModule("http/readiness-endpoint.ts"),
  ]);
  persistenceDatabase = new Database(":memory:");
  persistenceDatabase.pragma("foreign_keys = ON");
  persistenceDatabase.exec(
    await readFile(
      path.join(repositoryRoot, "apps/api/src/persistence/schema.sql"),
      "utf8",
    ),
  );
  const transactionScope = new SqliteTransactionScope(persistenceDatabase);
  const datastore = new SQLiteDatastore(persistenceDatabase, transactionScope);
  const authentication = new AccountAuthenticationProducer(datastore);
  const authorization = new AccountOwnedResourceAuthorizationProducer(
    datastore,
    authentication,
  );
  const registration = new AccountRegistrationProcessor(datastore, transactionScope);
  const sessions = new AccountSessionManagementProcessor(
    authentication,
    datastore,
    transactionScope,
  );
  const cookieAdapter = new FastifySessionCookieAdapter();
  const persistenceFailures = [];
  class CapturingFastifyErrorResponseMapper extends FastifyErrorResponseMapper {
    mapOperationError(error, correlationId) {
      persistenceFailures.push(
        error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      );
      return super.mapOperationError(error, correlationId);
    }
  }
  const designOperations = new DesignDocumentOperationProcessor(
    authorization,
    datastore,
    transactionScope,
  );
  const fastify = Fastify();
  persistenceApi = fastify;
  const routeHandlers = new FastifyApiRouteHandlers(
    registration,
    sessions,
    new ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
    cookieAdapter,
    designOperations,
    new DocumentLibraryRetrievalProcessor(authorization, datastore),
    new SavedRevisionRetrievalProcessor(authorization, datastore),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  );
  new FastifyRouteRegistrationHost(fastify).register_fastify_participants(
    routeHandlers,
    new ReadinessEndpoint({ isReady: () => true }),
    new FastifySessionAuthenticationGuard(authentication, cookieAdapter),
    new FastifyCsrfOriginGuard(),
    cookieAdapter,
    new CapturingFastifyErrorResponseMapper(),
  );
  const persistenceOrigin = await fastify.listen({ host: "127.0.0.1", port: 0 });
  const persistenceRequest = async (method, url, body, cookie) => {
    const response = await fetch(new URL(url, persistenceOrigin), {
      method,
      headers: {
        origin: new URL(persistenceOrigin).origin,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(cookie === undefined ? {} : { cookie }),
      },
      signal: AbortSignal.timeout(8000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      body: await response.text(),
      headers: response.headers,
    };
  };
  const registrationResponse = await persistenceRequest(
    "POST",
    "/api/accounts",
    { email: "uc23-owner@example.test", password: "uc23-test-password" },
  );
  assert.equal(registrationResponse.status, 201, registrationResponse.body);
  const signInResponse = await persistenceRequest("POST", "/api/auth/sign-in", {
    email: "uc23-owner@example.test",
    password: "uc23-test-password",
  });
  assert.equal(signInResponse.status, 204, signInResponse.body);
  const sessionCookie = signInResponse.headers.get("set-cookie")?.split(";", 1)[0];
  assert.ok(sessionCookie, "The real UC-23 save fixture did not create an owner session.");
  const documentResponse = await persistenceRequest(
    "POST",
    "/api/documents",
    { kind: "blank", name: "UC-23 saved component design" },
    sessionCookie,
  );
  assert.equal(documentResponse.status, 201, documentResponse.body);
  const createdDocument = JSON.parse(documentResponse.body);
  const owner = await datastore.findAccountByNormalizedEmail(
    "uc23-owner@example.test",
  );
  assert.ok(owner, "The real UC-23 save owner was not persisted.");
  for (const asset of imageDescriptors) {
    await datastore.insertImageSourceAndDocumentReference(
      {
        ...asset,
        ownerAccountId: owner.accountId,
      },
      createdDocument.documentId,
    );
  }

  let realRevisionId = createdDocument.revisionId;
  for (const request of savedRequests) {
    const saveResponse = await persistenceRequest(
      "PATCH",
      `/api/documents/${createdDocument.documentId}/design`,
      {
        baseRevisionId: realRevisionId,
        design: request.design,
      },
      sessionCookie,
    );
    assert.equal(
      saveResponse.status,
      200,
      `${saveResponse.body}; underlying operation errors=${JSON.stringify(persistenceFailures)}`,
    );
    realRevisionId = JSON.parse(saveResponse.body).revisionId;
    const readResponse = await persistenceRequest(
      "GET",
      `/api/documents/${createdDocument.documentId}`,
      undefined,
      sessionCookie,
    );
    assert.equal(readResponse.status, 200, readResponse.body);
    const savedRevision = JSON.parse(readResponse.body);
    assert.equal(savedRevision.revisionId, realRevisionId);
    assert.deepEqual(
      savedRevision.design,
      request.design,
      "The real application server must retain the complete UC-23 saved design snapshot.",
    );
  }
  assert.match(pageReport.text, /^PASS:/);
  console.log(`UC-23 browser flow passed: ${pageReport.text}`);
} finally {
  if (persistenceApi !== undefined) {
    await persistenceApi.close();
  }
  persistenceDatabase?.close();
  if (browserProcess?.exitCode === null && browserSocket?.readyState === WebSocket.OPEN) {
    try {
      await closeBrowser();
    } catch {
      // Chromium may close the debugging socket before acknowledging shutdown.
    }
    await Promise.race([
      new Promise((resolve) => browserProcess.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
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
        // Chromium already exited during cleanup.
      }
    }
  }
  await server.close();
  await new Promise((resolve, reject) =>
    apiFixture.close((error) => (error ? reject(error) : resolve())),
  );
  await rm(profile, { recursive: true, force: true });
  if (previousApiBase === undefined) {
    delete process.env.VITE_FRONTEND_HTTP_API_BASE;
  } else {
    process.env.VITE_FRONTEND_HTTP_API_BASE = previousApiBase;
  }
}
