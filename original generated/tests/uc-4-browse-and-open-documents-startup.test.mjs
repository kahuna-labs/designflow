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
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer as createTcpServer } from "node:net";
import { createServer } from "vite";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const browserEntry = path.join(
  repositoryRoot,
  "tests/uc-4-browse-and-open-documents-startup.browser.tsx",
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
    // Try the next locally installed browser executable.
  }
}
assert.ok(chromiumPath, "UC-4 browser verification requires Chromium.");

const dependencyCandidates = [
  path.join(repositoryRoot, "apps/api/node_modules"),
  path.join(repositoryRoot, "node_modules"),
  path.resolve(repositoryRoot, "../../repo/node_modules"),
];
let apiDependencyRoot;
for (const candidate of dependencyCandidates) {
  try {
    await access(path.join(candidate, "fastify/package.json"));
    await access(path.join(candidate, "better-sqlite3/package.json"));
    apiDependencyRoot = candidate;
    break;
  } catch {
    // Try the next installed workspace dependency tree.
  }
}
assert.ok(apiDependencyRoot, "UC-4 verification requires API workspace dependencies.");

const portProbe = createTcpServer();
await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
const reservedPort = portProbe.address().port;
await new Promise((resolve, reject) =>
  portProbe.close((error) => (error ? reject(error) : resolve())),
);
const viteOrigin = `http://127.0.0.1:${reservedPort}`;

// Test-only setup: compile the real API sources into a temporary ESM tree and
// provision isolated accounts/documents. These fixtures establish UC-4's
// authenticated-owner starting state; fixture creation is not library behavior.
const testDirectory = await mkdtemp(path.join(tmpdir(), "uc4-browse-open-"));
const apiBuildDirectory = path.join(testDirectory, "api-build");
const apiTsconfigPath = path.join(testDirectory, "api-tsconfig.json");
let apiApplication;
let apiRuntime;
let viteServer;
let browserProcess;
let browserSocket;
let closeBrowser = async () => undefined;
let resultError;

try {
  await writeFile(
    apiTsconfigPath,
    JSON.stringify(
      {
        extends: path.join(repositoryRoot, "apps/api/tsconfig.json"),
        compilerOptions: {
          baseUrl: repositoryRoot,
          paths: {
            "*": [path.join(apiDependencyRoot, "*")],
            "better-sqlite3": [
              path.join(apiDependencyRoot, "@types/better-sqlite3"),
            ],
            fontkit: [path.join(repositoryRoot, "node_modules/@types/fontkit")],
          },
          typeRoots: [
            path.join(repositoryRoot, "node_modules/@types"),
            path.join(apiDependencyRoot, "@types"),
          ],
          noEmit: false,
          rootDir: repositoryRoot,
          outDir: apiBuildDirectory,
        },
        include: [
          path.join(repositoryRoot, "apps/api/src/**/*.ts"),
          path.join(repositoryRoot, "packages/**/*.ts"),
        ],
      },
      null,
      2,
    ),
  );
  execFileSync(
    path.join(repositoryRoot, "node_modules/.bin/tsc"),
    ["--project", apiTsconfigPath],
    {
      cwd: repositoryRoot,
      stdio: "pipe",
      timeout: 90_000,
      maxBuffer: 8_000_000,
    },
  );
  await writeFile(
    path.join(apiBuildDirectory, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  await symlink(apiDependencyRoot, path.join(apiBuildDirectory, "node_modules"), "dir");
  for (const [source, destination] of [
    ["apps/api/src/persistence", "apps/api/src/persistence"],
    ["apps/api/src/db/migrations", "apps/api/src/db/migrations"],
    ["packages/fonts", "packages/fonts"],
  ]) {
    await cp(
      path.join(repositoryRoot, source),
      path.join(apiBuildDirectory, destination),
      { recursive: true },
    );
  }
  await cp(
    path.join(repositoryRoot, "apps/api/src/export-worker/export-worker.js"),
    path.join(apiBuildDirectory, "apps/api/src/export-worker/export-worker.js"),
  );

  process.env.BACKEND_SQLITE_DATABASE_LOCATION = path.join(
    testDirectory,
    "uc4.sqlite",
  );
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = path.join(testDirectory, "sources");
  const { BackendRuntimeBootstrap } = await import(
    pathToFileURL(
      path.join(apiBuildDirectory, "apps/api/src/backend-runtime-bootstrap.js"),
    ).href
  );
  apiRuntime = new BackendRuntimeBootstrap();
  await apiRuntime.initialize();
  apiApplication = apiRuntime.getFastifyApplication();
  const apiBase = await apiApplication.listen({ host: "127.0.0.1", port: 0 });

  const sameOriginHeaders = {
    origin: viteOrigin,
    host: `127.0.0.1:${reservedPort}`,
  };
  async function registerAndSignIn(email) {
    const registration = await apiApplication.inject({
      method: "POST",
      url: "/api/accounts",
      headers: sameOriginHeaders,
      payload: { email, password: "correct horse battery staple" },
    });
    assert.equal(registration.statusCode, 201, registration.body);

    const signIn = await apiApplication.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: sameOriginHeaders,
      payload: { email, password: "correct horse battery staple" },
    });
    assert.equal(signIn.statusCode, 204, signIn.body);
    const setCookie = signIn.headers["set-cookie"];
    assert.equal(typeof setCookie, "string");
    const cookiePair = setCookie.split(";")[0];
    const separator = cookiePair.indexOf("=");
    assert.ok(separator > 0);
    return {
      cookiePair,
      cookie: {
        name: cookiePair.slice(0, separator),
        value: cookiePair.slice(separator + 1),
      },
      headers: { ...sameOriginHeaders, cookie: cookiePair },
    };
  }

  async function createBlankDocument(session, name) {
    const response = await apiApplication.inject({
      method: "POST",
      url: "/api/documents",
      headers: session.headers,
      payload: { kind: "blank", name },
    });
    assert.equal(response.statusCode, 201, response.body);
    return response.json();
  }

  const ownerA = await registerAndSignIn("uc4.owner-a@example.test");
  const oldestDocument = await createBlankDocument(ownerA, "First Project");
  const ownerB = await registerAndSignIn("uc4.owner-b@example.test");
  const privateDocument = await createBlankDocument(ownerB, "Private Archive");
  const newestDocument = await createBlankDocument(ownerA, "Second Project");

  // Fixed timestamps make the local sort assertions deterministic; this write is test fixture setup.
  const { default: Database } = await import("better-sqlite3");
  const fixtureDatabase = new Database(process.env.BACKEND_SQLITE_DATABASE_LOCATION);
  try {
    fixtureDatabase
      .prepare("UPDATE documents SET modified_at = ? WHERE document_id = ?")
      .run("2025-01-01T00:00:00.000Z", oldestDocument.documentId);
    fixtureDatabase
      .prepare("UPDATE documents SET modified_at = ? WHERE document_id = ?")
      .run("2025-02-01T00:00:00.000Z", newestDocument.documentId);
  } finally {
    fixtureDatabase.close();
  }

  const ownerACollection = await apiApplication.inject({
    method: "GET",
    url: "/api/documents",
    headers: { cookie: ownerA.cookiePair },
  });
  assert.equal(ownerACollection.statusCode, 200, ownerACollection.body);
  const ownerARows = ownerACollection.json();
  assert.deepEqual(
    ownerARows.map((row) => row.documentId).sort(),
    [oldestDocument.documentId, newestDocument.documentId].sort(),
    "The collection route must filter candidates to the authenticated owner.",
  );
  assert.deepEqual(
    ownerARows
      .map(({ documentId, modifiedAt, pageCount, previewAvailable }) => ({
        documentId,
        modifiedAt,
        pageCount,
        previewAvailable,
      }))
      .sort((left, right) => left.documentId.localeCompare(right.documentId)),
    [oldestDocument, newestDocument]
      .map((document) => ({
        documentId: document.documentId,
        modifiedAt:
          document.documentId === oldestDocument.documentId
            ? "2025-01-01T00:00:00.000Z"
            : "2025-02-01T00:00:00.000Z",
        pageCount: 1,
        // Normal creation produces no preview artifact. This test fixture exercises the unavailable branch.
        previewAvailable: false,
      }))
      .sort((left, right) => left.documentId.localeCompare(right.documentId)),
    "The authorized collection must return the documented metadata and preview availability.",
  );
  assert.ok(!ownerACollection.body.includes(privateDocument.name));

  const ownerBCollection = await apiApplication.inject({
    method: "GET",
    url: "/api/documents",
    headers: { cookie: ownerB.cookiePair },
  });
  assert.equal(ownerBCollection.statusCode, 200, ownerBCollection.body);
  assert.deepEqual(
    ownerBCollection.json().map((row) => row.documentId),
    [privateDocument.documentId],
    "The other account's own collection confirms the private fixture is valid.",
  );

  const deniedPrivateRead = await apiApplication.inject({
    method: "GET",
    url: `/api/documents/${privateDocument.documentId}`,
    headers: { cookie: ownerA.cookiePair },
  });
  assert.ok(deniedPrivateRead.statusCode >= 400, "A different account read a private saved document.");
  assert.ok(!deniedPrivateRead.body.includes(privateDocument.name));
  const allowedOwnerRead = await apiApplication.inject({
    method: "GET",
    url: `/api/documents/${newestDocument.documentId}`,
    headers: { cookie: ownerA.cookiePair },
  });
  assert.equal(allowedOwnerRead.statusCode, 200, allowedOwnerRead.body);
  assert.equal(allowedOwnerRead.json().documentId, newestDocument.documentId);
  assert.equal(allowedOwnerRead.json().revisionId, newestDocument.revisionId);

  const browserFixture = {
    oldestDocumentId: oldestDocument.documentId,
    oldestDocumentName: oldestDocument.name,
    newestDocumentId: newestDocument.documentId,
    newestDocumentName: newestDocument.name,
    newestModifiedAt: "2025-02-01T00:00:00.000Z",
  };
  const testPagePlugin = {
    name: "uc-4-browse-open-test-page",
    configureServer(server) {
      server.middlewares.use("/__uc4_test__", (_request, response) => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(
          `<!doctype html><html><head><meta charset="utf-8"><title>UC-4 verification</title></head><body><pre id="uc4-result" data-status="pending">PENDING</pre><div id="root"></div><script>window.__uc4Fixture=${JSON.stringify(browserFixture)};</script><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
        );
      });
    },
  };

  viteServer = await createServer({
    configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
    define: {
      "import.meta.env.VITE_FRONTEND_HTTP_API_BASE": JSON.stringify(viteOrigin),
    },
    plugins: [testPagePlugin],
    logLevel: "silent",
    server: {
      host: "127.0.0.1",
      port: reservedPort,
      strictPort: true,
      fs: { allow: [repositoryRoot] },
      proxy: { "/api": { target: apiBase, changeOrigin: false } },
    },
  });
  const profile = path.join(testDirectory, "chromium-profile");
  await mkdir(profile);
  await viteServer.listen();
  const testUrl = `${viteOrigin}/__uc4_test__`;
  const pageResponse = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  assert.equal(pageResponse.status, 200);
  const moduleResponse = await fetch(`${viteOrigin}/@fs${browserEntry}`, {
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(moduleResponse.status, 200, (await moduleResponse.text()).slice(0, 2000));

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

  await command("Network.enable");
  const cookieInstalled = await command("Network.setCookie", {
    url: testUrl,
    name: ownerA.cookie.name,
    value: ownerA.cookie.value,
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
  });
  assert.equal(cookieInstalled.success, true, "Chromium rejected the authenticated session fixture cookie.");
  await command("Runtime.enable");
  await command("Page.enable");
  await command("Page.navigate", { url: testUrl });

  const browserDeadline = Date.now() + 25_000;
  let pageReport;
  while (Date.now() < browserDeadline) {
    const evaluation = await command("Runtime.evaluate", {
      expression:
        "({status: document.querySelector('#uc4-result')?.dataset.status, text: document.querySelector('#uc4-result')?.textContent})",
      returnByValue: true,
    });
    pageReport = evaluation.result?.value;
    if (pageReport?.status === "passed") {
      break;
    }
    if (pageReport?.status === "failed") {
      throw new Error(`UC-4 browser flow failed:\n${pageReport.text}`);
    }
    if (runtimeErrors.length > 0) {
      throw new Error(`UC-4 browser module failed:\n${runtimeErrors.join("\n")}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(
    pageReport?.status,
    "passed",
    `UC-4 browser flow did not complete: ${pageReport?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`,
  );
  process.stdout.write(`PASS UC-4 ${pageReport.text}\n`);
} catch (error) {
  resultError = error;
} finally {
  if (
    browserProcess?.exitCode === null &&
    browserSocket?.readyState === WebSocket.OPEN
  ) {
    try {
      await closeBrowser();
    } catch {
      // Chromium may close the debugging socket before acknowledging shutdown.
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
        // Chromium already exited during cleanup.
      }
    }
  }
  await viteServer?.close();
  await apiApplication?.close();
  await rm(testDirectory, { recursive: true, force: true });
}

// The bootstrap currently owns an export worker without a shutdown hook. Exit this isolated test process after all test-owned browser, server, and fixture cleanup.
if (resultError !== undefined) {
  process.stderr.write(`${resultError instanceof Error ? resultError.stack : String(resultError)}\n`);
  process.exit(1);
}
process.exit(0);
