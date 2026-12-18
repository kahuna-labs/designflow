import assert from "node:assert/strict";
import { rmSync } from "node:fs";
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
  "tests/uc-24-leave-editor-without-losing-unsaved-work-startup.browser.tsx",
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
assert.ok(chromiumPath, "UC-24 browser verification requires Chromium.");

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
assert.ok(apiDependencyRoot, "UC-24 integration verification requires the API workspace dependencies.");

const portProbe = createTcpServer();
await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
const reservedPort = portProbe.address().port;
await new Promise((resolve, reject) =>
  portProbe.close((error) => (error ? reject(error) : resolve())),
);
const viteOrigin = `http://localhost:${reservedPort}`;

// Compile the actual API sources into a temporary ESM tree so the browser scenario can use the real Fastify and SQLite implementation without changing repository build output.
const testDirectory = await mkdtemp(path.join(tmpdir(), "uc24-integration-"));
process.on("exit", () => rmSync(testDirectory, { recursive: true, force: true }));
const apiBuildDirectory = path.join(testDirectory, "api-build");
const apiTsconfigPath = path.join(testDirectory, "api-tsconfig.json");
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
try {
  execFileSync(
    path.join(repositoryRoot, "node_modules/.bin/tsc"),
    ["--project", apiTsconfigPath],
    { cwd: repositoryRoot, stdio: "pipe", timeout: 90_000, maxBuffer: 8_000_000 },
  );
} catch (error) {
  const output =
    typeof error === "object" && error !== null && "stdout" in error
      ? String(error.stdout)
      : "";
  const errorOutput =
    typeof error === "object" && error !== null && "stderr" in error
      ? String(error.stderr)
      : "";
  throw new Error(`The temporary API integration build failed:\n${output}${errorOutput}`);
}
await writeFile(
  path.join(apiBuildDirectory, "package.json"),
  JSON.stringify({ type: "module" }),
);
await symlink(apiDependencyRoot, path.join(apiBuildDirectory, "node_modules"), "dir");
await cp(
  path.join(repositoryRoot, "apps/api/src/persistence"),
  path.join(apiBuildDirectory, "apps/api/src/persistence"),
  { recursive: true },
);
await cp(
  path.join(repositoryRoot, "apps/api/src/db/migrations"),
  path.join(apiBuildDirectory, "apps/api/src/db/migrations"),
  { recursive: true },
);
await cp(
  path.join(repositoryRoot, "apps/api/src/export-worker/export-worker.js"),
  path.join(apiBuildDirectory, "apps/api/src/export-worker/export-worker.js"),
);
await cp(
  path.join(repositoryRoot, "packages/fonts"),
  path.join(apiBuildDirectory, "packages/fonts"),
  { recursive: true },
);

process.env.BACKEND_SQLITE_DATABASE_LOCATION = path.join(
  testDirectory,
  "uc24.sqlite",
);
process.env.BACKEND_SOURCE_STORAGE_LOCATION = path.join(testDirectory, "sources");
const { BackendRuntimeBootstrap } = await import(
  pathToFileURL(
    path.join(apiBuildDirectory, "apps/api/src/backend-runtime-bootstrap.js"),
  ).href
);
const apiRuntime = new BackendRuntimeBootstrap();
await apiRuntime.initialize();
const apiApplication = apiRuntime.getFastifyApplication();
const apiAddress = await apiApplication.listen({ host: "127.0.0.1", port: 0 });
const apiBase = apiAddress;

// The isolated account and blank document establish UC-24's AccountOwner and open-saved-document preconditions in a temporary SQLite database. This test-only fixture never touches application data.
const sameOriginHeaders = {
  origin: viteOrigin,
  host: `localhost:${reservedPort}`,
};
const registration = await apiApplication.inject({
  method: "POST",
  url: "/api/accounts",
  headers: sameOriginHeaders,
  payload: {
    email: "uc24.owner@example.test",
    password: "correct horse battery staple",
  },
});
assert.equal(registration.statusCode, 201, registration.body);
const signIn = await apiApplication.inject({
  method: "POST",
  url: "/api/auth/sign-in",
  headers: sameOriginHeaders,
  payload: {
    email: "uc24.owner@example.test",
    password: "correct horse battery staple",
  },
});
assert.equal(signIn.statusCode, 204, signIn.body);
const setCookie = signIn.headers["set-cookie"];
assert.equal(typeof setCookie, "string");
const cookiePair = setCookie.split(";")[0];
const cookieSeparator = cookiePair.indexOf("=");
assert.ok(cookieSeparator > 0);
const sessionCookie = {
  name: cookiePair.slice(0, cookieSeparator),
  value: cookiePair.slice(cookieSeparator + 1),
};
const cookieHeaders = { ...sameOriginHeaders, cookie: cookiePair };
const sessionResponse = await apiApplication.inject({
  method: "GET",
  url: "/api/auth/session",
  headers: { cookie: cookiePair },
});
assert.equal(sessionResponse.statusCode, 200);
const sessionResult = sessionResponse.json();
assert.equal(sessionResult.kind, "authenticated");
assert.equal(typeof sessionResult.accountId, "string");
const createdDocument = await apiApplication.inject({
  method: "POST",
  url: "/api/documents",
  headers: cookieHeaders,
  payload: { kind: "blank", name: "UC-24 fixture" },
});
assert.equal(createdDocument.statusCode, 201, createdDocument.body);
const createdDocumentResult = createdDocument.json();
assert.equal(typeof createdDocumentResult.documentId, "string");
assert.equal(typeof createdDocumentResult.revisionId, "string");
const browserFixture = {
  documentId: createdDocumentResult.documentId,
  documentName: createdDocumentResult.name,
  baseRevisionId: createdDocumentResult.revisionId,
};

const testPagePlugin = {
  name: "uc-24-leave-editor-test-page",
  configureServer(server) {
    server.middlewares.use("/__uc24_test__", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>UC-24 verification</title></head><body><pre id="uc24-result" data-status="pending">PENDING</pre><div id="root"></div><script>window.__uc24Fixture=${JSON.stringify(browserFixture)};</script><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
      );
    });
  },
};

const server = await createServer({
  configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
  define: { "import.meta.env.VITE_FRONTEND_HTTP_API_BASE": JSON.stringify(viteOrigin) },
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
let browserProcess;
let browserSocket;
let closeBrowser = async () => undefined;

try {
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  const testUrl = `http://localhost:${address.port}/__uc24_test__`;
  const localTestUrl = `http://127.0.0.1:${address.port}/__uc24_test__`;
  const testPage = await fetch(localTestUrl, { signal: AbortSignal.timeout(5000) });
  const testPageText = await testPage.text();
  assert.equal(testPage.status, 200);
  assert.match(testPageText, /uc24-result/);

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

  await command("Network.enable");
  const cookieInstalled = await command("Network.setCookie", {
    url: testUrl,
    name: sessionCookie.name,
    value: sessionCookie.value,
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
        "({status: document.querySelector('#uc24-result')?.dataset.status, text: document.querySelector('#uc24-result')?.textContent, savedRevision: window.__uc24SavedRevision})",
      returnByValue: true,
    });
    pageReport = evaluation.result?.value;
    if (pageReport?.status === "passed") {
      break;
    }
    if (pageReport?.status === "failed") {
      throw new Error(`UC-24 browser flow failed:\n${pageReport.text}`);
    }
    if (runtimeErrors.length > 0) {
      throw new Error(`UC-24 browser module failed:\n${runtimeErrors.join("\n")}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  assert.equal(
    pageReport?.status,
    "passed",
    `UC-24 browser flow did not complete: ${pageReport?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`,
  );
  assert.equal(typeof pageReport.savedRevision, "string");
  const persistedDocument = await apiApplication.inject({
    method: "GET",
    url: `/api/documents/${browserFixture.documentId}`,
    headers: cookieHeaders,
  });
  assert.equal(persistedDocument.statusCode, 200, persistedDocument.body);
  const persistedDocumentResult = persistedDocument.json();
  assert.equal(persistedDocumentResult.revisionId, pageReport.savedRevision);
  assert.equal(
    persistedDocumentResult.design.pages[0].name,
    "Saved through UC-24",
    "The successful Save navigation did not persist the captured design revision.",
  );
  console.log(`PASS ${pageReport.text}; saved revision ${pageReport.savedRevision} persisted through Fastify and SQLite.`);
} finally {
  if (browserProcess?.exitCode === null && browserSocket?.readyState === WebSocket.OPEN) {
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
  await server.close();
  await apiApplication.close();
  await rm(testDirectory, { recursive: true, force: true });
}

// BackendRuntimeBootstrap owns its worker thread without an application shutdown hook; terminate this isolated test process after all browser, server, and temporary-file cleanup.
process.exit(0);
