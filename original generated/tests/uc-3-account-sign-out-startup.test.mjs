import assert from "node:assert/strict";
import { access, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer as createTcpServer } from "node:net";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const browserEntry = path.join(repositoryRoot, "tests/uc-3-account-sign-out-startup.browser.tsx");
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
  try { await access(candidate); chromiumPath = candidate; break; } catch { /* Try the next installed browser. */ }
}
assert.ok(chromiumPath, "UC-3 browser verification requires Chromium.");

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
  } catch { /* Try the next installed dependency tree. */ }
}
assert.ok(apiDependencyRoot, "UC-3 integration verification requires the API workspace dependencies.");
const requireFromDependencies = createRequire(path.join(apiDependencyRoot, "package.json"));
const { createServer } = requireFromDependencies("vite");

const portProbe = createTcpServer();
await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
const vitePort = portProbe.address().port;
await new Promise((resolve, reject) => portProbe.close((error) => error ? reject(error) : resolve()));
const viteOrigin = `http://localhost:${vitePort}`;
const testDirectory = await mkdtemp(path.join(tmpdir(), "uc3-signout-"));
const apiBuildDirectory = path.join(testDirectory, "api-build");
const apiTsconfigPath = path.join(testDirectory, "api-tsconfig.json");
const profile = path.join(testDirectory, "chromium-profile");
await mkdir(profile);
let server;
let apiApplication;
let browserProcess;
let browserSocket;
let closeBrowser = async () => undefined;
let rootModulesSymlinkCreated = false;

try {
  const worktreeModules = path.join(repositoryRoot, "node_modules");
  try {
    await access(worktreeModules);
  } catch {
    await symlink(apiDependencyRoot, worktreeModules, "dir");
    rootModulesSymlinkCreated = true;
  }
  await writeFile(apiTsconfigPath, JSON.stringify({
    extends: path.join(repositoryRoot, "apps/api/tsconfig.json"),
    compilerOptions: {
      baseUrl: repositoryRoot,
      paths: {
        "*": [path.join(apiDependencyRoot, "*")],
        "better-sqlite3": [path.join(apiDependencyRoot, "@types/better-sqlite3")],
        fontkit: [path.join(apiDependencyRoot, "@types/fontkit")],
      },
      typeRoots: [path.join(apiDependencyRoot, "@types"), path.join(apiDependencyRoot, "node_modules/@types")],
      noEmit: false,
      rootDir: repositoryRoot,
      outDir: apiBuildDirectory,
    },
    include: [path.join(repositoryRoot, "apps/api/src/**/*.ts"), path.join(repositoryRoot, "packages/**/*.ts")],
  }, null, 2));
  try {
    execFileSync(path.join(apiDependencyRoot, ".bin/tsc"), ["--project", apiTsconfigPath], {
      cwd: repositoryRoot,
      stdio: "pipe",
      timeout: 90_000,
      maxBuffer: 8_000_000,
    });
  } catch (error) {
    const stdout = error?.stdout ? String(error.stdout) : "";
    const stderr = error?.stderr ? String(error.stderr) : "";
    throw new Error(`The temporary UC-3 API integration build failed:\n${stdout}${stderr}`);
  }
  await writeFile(path.join(apiBuildDirectory, "package.json"), JSON.stringify({ type: "module" }));
  await symlink(apiDependencyRoot, path.join(apiBuildDirectory, "node_modules"), "dir");
  await cp(path.join(repositoryRoot, "apps/api/src/persistence"), path.join(apiBuildDirectory, "apps/api/src/persistence"), { recursive: true });
  await cp(path.join(repositoryRoot, "apps/api/src/db/migrations"), path.join(apiBuildDirectory, "apps/api/src/db/migrations"), { recursive: true });
  await cp(path.join(repositoryRoot, "apps/api/src/export-worker/export-worker.js"), path.join(apiBuildDirectory, "apps/api/src/export-worker/export-worker.js"));
  await cp(path.join(repositoryRoot, "packages/fonts"), path.join(apiBuildDirectory, "packages/fonts"), { recursive: true });

  process.env.BACKEND_SQLITE_DATABASE_LOCATION = path.join(testDirectory, "uc3.sqlite");
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = path.join(testDirectory, "sources");
  const { BackendRuntimeBootstrap } = await import(pathToFileURL(path.join(apiBuildDirectory, "apps/api/src/backend-runtime-bootstrap.js")).href);
  const apiRuntime = new BackendRuntimeBootstrap();
  await apiRuntime.initialize();
  apiApplication = apiRuntime.getFastifyApplication();
  const apiOrigin = await apiApplication.listen({ host: "127.0.0.1", port: 0 });

  const sameOriginHeaders = { origin: viteOrigin, host: `localhost:${vitePort}` };
  const registration = await apiApplication.inject({
    method: "POST",
    url: "/api/accounts",
    headers: sameOriginHeaders,
    payload: { email: "uc3.owner@example.test", password: "correct horse battery staple" },
  });
  assert.equal(registration.statusCode, 201, registration.body);

  async function createSession() {
    const response = await apiApplication.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: sameOriginHeaders,
      payload: { email: "uc3.owner@example.test", password: "correct horse battery staple" },
    });
    assert.equal(response.statusCode, 204, response.body);
    const cookieHeader = response.headers["set-cookie"];
    assert.equal(typeof cookieHeader, "string");
    const cookiePair = cookieHeader.split(";")[0];
    const current = await apiApplication.inject({ method: "GET", url: "/api/auth/session", headers: { cookie: cookiePair } });
    assert.equal(current.statusCode, 200);
    assert.equal(current.json().kind, "authenticated");
    return { cookiePair, accountId: current.json().accountId };
  }
  // The second session is a test-only privacy fixture used to prove sign-out revokes only the active browser session.
  const signedOutSession = await createSession();
  const retainedSession = await createSession();
  assert.equal(signedOutSession.accountId, retainedSession.accountId);

  const testPagePlugin = {
    name: "uc-3-account-sign-out-test-page",
    configureServer(viteServer) {
      viteServer.middlewares.use("/__uc3_test__", (_request, response) => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(`<!doctype html><html><head><meta charset="utf-8"><title>UC-3 verification</title></head><body><pre id="uc3-result" data-status="pending">PENDING</pre><div id="root"></div><script>window.__uc3Fixture=${JSON.stringify({ accountId: signedOutSession.accountId })};</script><script type="module" src="/@fs${browserEntry}"></script></body></html>`);
      });
    },
  };
  server = await createServer({
    configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
    define: { "import.meta.env.VITE_FRONTEND_HTTP_API_BASE": JSON.stringify(viteOrigin) },
    plugins: [testPagePlugin],
    logLevel: "silent",
    server: { host: "127.0.0.1", port: vitePort, strictPort: true, fs: { allow: [repositoryRoot] }, proxy: { "/api": { target: apiOrigin, changeOrigin: false } } },
  });

  await server.listen();
  const testUrl = `${viteOrigin}/__uc3_test__`;
  const page = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /uc3-result/);

  browserProcess = spawn(chromiumPath, [
    "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--disable-background-networking", "--no-zygote", "--single-process",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
  ], { detached: true, stdio: ["ignore", "ignore", "pipe"] });
  let browserStderr = "";
  browserProcess.stderr.setEncoding("utf8");
  browserProcess.stderr.on("data", (chunk) => { browserStderr = `${browserStderr}${chunk}`.slice(-6000); });

  let devtoolsPort;
  const startupDeadline = Date.now() + 8_000;
  while (Date.now() < startupDeadline) {
    try { devtoolsPort = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
    catch {
      if (browserProcess.exitCode !== null) throw new Error(`Chromium exited during startup: ${browserStderr}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  assert.ok(devtoolsPort, `Chromium DevTools did not start: ${browserStderr}`);
  const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
  const pageTarget = targets.find((target) => target.type === "page");
  assert.ok(pageTarget, "Chromium did not create a browser page target.");
  browserSocket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    browserSocket.addEventListener("open", resolve, { once: true });
    browserSocket.addEventListener("error", () => reject(new Error("Chromium DevTools WebSocket failed.")), { once: true });
  });

  let nextCommandId = 0;
  const pending = new Map();
  const runtimeErrors = [];
  browserSocket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") runtimeErrors.push(message.params.exceptionDetails.text);
    if (message.id !== undefined && pending.has(message.id)) {
      const operation = pending.get(message.id);
      pending.delete(message.id);
      message.error ? operation.reject(new Error(message.error.message)) : operation.resolve(message.result);
    }
  });
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextCommandId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Chromium command timed out: ${method}`)); }, 5000);
    pending.set(id, {
      resolve: (result) => { clearTimeout(timer); resolve(result); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    browserSocket.send(JSON.stringify({ id, method, params }));
  });
  closeBrowser = () => command("Browser.close");

  await command("Network.enable");
  const cookie = signedOutSession.cookiePair;
  const equals = cookie.indexOf("=");
  assert.ok(equals > 0);
  const cookieInstalled = await command("Network.setCookie", {
    url: testUrl,
    name: cookie.slice(0, equals),
    value: cookie.slice(equals + 1),
    path: "/", secure: true, httpOnly: true, sameSite: "Lax",
  });
  assert.equal(cookieInstalled.success, true);
  await command("Runtime.enable");
  await command("Page.enable");
  await command("Page.navigate", { url: testUrl });

  let report;
  const browserDeadline = Date.now() + 25_000;
  while (Date.now() < browserDeadline) {
    const evaluation = await command("Runtime.evaluate", {
      expression: "({status: document.querySelector('#uc3-result')?.dataset.status, text: document.querySelector('#uc3-result')?.textContent})",
      returnByValue: true,
    });
    report = evaluation.result?.value;
    if (report?.status === "passed") break;
    if (report?.status === "failed") throw new Error(`UC-3 browser flow failed:\n${report.text}`);
    if (runtimeErrors.length > 0) throw new Error(`UC-3 browser module failed:\n${runtimeErrors.join("\n")}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(report?.status, "passed", `UC-3 browser flow did not complete: ${report?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`);

  const signedOutSessionResult = await apiApplication.inject({
    method: "GET", url: "/api/auth/session", headers: { cookie: signedOutSession.cookiePair },
  });
  assert.deepEqual(signedOutSessionResult.json(), { kind: "no_authenticated_principal" });
  const retainedSessionResult = await apiApplication.inject({
    method: "GET", url: "/api/auth/session", headers: { cookie: retainedSession.cookiePair },
  });
  assert.deepEqual(retainedSessionResult.json(), { kind: "authenticated", accountId: retainedSession.accountId });
  console.log(`${report.text}; the signed-out session resolves unauthenticated and the owner's second session remains authenticated.`);
} finally {
  if (browserProcess?.exitCode === null && browserSocket?.readyState === WebSocket.OPEN) {
    try { await closeBrowser(); } catch { /* The browser may close before acknowledging. */ }
  }
  browserSocket?.close();
  if (browserProcess?.exitCode === null) {
    browserProcess.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => browserProcess.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 2000))]);
    if (browserProcess.exitCode === null) {
      try { process.kill(-browserProcess.pid, "SIGKILL"); } catch { /* Chromium already exited. */ }
    }
  }
  await server?.close();
  await apiApplication?.close();
  if (rootModulesSymlinkCreated) await rm(path.join(repositoryRoot, "node_modules"), { force: true });
  await rm(testDirectory, { recursive: true, force: true });
}

// BackendRuntimeBootstrap owns a worker thread without a shutdown hook; this isolated startup test exits after owned resources and fixtures are cleaned up.
process.exit(0);
