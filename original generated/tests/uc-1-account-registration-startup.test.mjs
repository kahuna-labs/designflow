import assert from "node:assert/strict";
import { access, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer as createTcpServer } from "node:net";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const browserEntry = path.join(repositoryRoot, "tests/uc-1-account-registration-startup.browser.tsx");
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
assert.ok(chromiumPath, "UC-1 browser verification requires Chromium.");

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
assert.ok(apiDependencyRoot, "UC-1 integration verification requires API workspace dependencies.");
const requireFromDependencies = createRequire(path.join(apiDependencyRoot, "package.json"));
const { createServer } = requireFromDependencies("vite");
const Database = requireFromDependencies("better-sqlite3");
const argon2 = requireFromDependencies("argon2");

const portProbe = createTcpServer();
await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
const vitePort = portProbe.address().port;
await new Promise((resolve, reject) => portProbe.close((error) => error ? reject(error) : resolve()));
const viteOrigin = `http://localhost:${vitePort}`;
const testDirectory = await mkdtemp(path.join(tmpdir(), "uc1-registration-"));
const apiBuildDirectory = path.join(testDirectory, "api-build");
const apiTsconfigPath = path.join(testDirectory, "api-tsconfig.json");
const databasePath = path.join(testDirectory, "uc1.sqlite");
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
    throw new Error(`The UC-1 API integration build failed:\n${stdout}${stderr}`);
  }
  await writeFile(path.join(apiBuildDirectory, "package.json"), JSON.stringify({ type: "module" }));
  await symlink(apiDependencyRoot, path.join(apiBuildDirectory, "node_modules"), "dir");
  await cp(path.join(repositoryRoot, "apps/api/src/persistence"), path.join(apiBuildDirectory, "apps/api/src/persistence"), { recursive: true });
  await cp(path.join(repositoryRoot, "apps/api/src/db/migrations"), path.join(apiBuildDirectory, "apps/api/src/db/migrations"), { recursive: true });
  await cp(path.join(repositoryRoot, "apps/api/src/export-worker/export-worker.js"), path.join(apiBuildDirectory, "apps/api/src/export-worker/export-worker.js"));
  await cp(path.join(repositoryRoot, "packages/fonts"), path.join(apiBuildDirectory, "packages/fonts"), { recursive: true });

  // These isolated temporary paths establish the SQLite and file-storage prerequisites; no application data is modified.
  process.env.BACKEND_SQLITE_DATABASE_LOCATION = databasePath;
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = path.join(testDirectory, "sources");
  const { BackendRuntimeBootstrap } = await import(pathToFileURL(path.join(apiBuildDirectory, "apps/api/src/backend-runtime-bootstrap.js")).href);
  const apiRuntime = new BackendRuntimeBootstrap();
  await apiRuntime.initialize();
  apiApplication = apiRuntime.getFastifyApplication();
  const apiOrigin = await apiApplication.listen({ host: "127.0.0.1", port: 0 });

  let rejectFirstCurrentSessionResponse = true;
  const testPagePlugin = {
    name: "uc-1-account-registration-test-page",
    configureServer(viteServer) {
      viteServer.middlewares.use((request, response, next) => {
        if (
          rejectFirstCurrentSessionResponse &&
          request.url === "/api/auth/session"
        ) {
          rejectFirstCurrentSessionResponse = false;
          response.statusCode = 200;
          response.setHeader("Content-Type", "application/json");
          response.end("{");
          return;
        }

        next();
      });
      viteServer.middlewares.use("/__uc1_test__", (_request, response) => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(`<!doctype html><html><head><meta charset="utf-8"><title>UC-1 verification</title></head><body><pre id="uc1-result" data-status="pending">PENDING</pre><div id="root"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`);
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
  const testUrl = `${viteOrigin}/__uc1_test__`;
  const page = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /uc1-result/);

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

  await command("Runtime.enable");
  await command("Page.enable");
  await command("Page.navigate", { url: testUrl });

  let report;
  const browserDeadline = Date.now() + 30_000;
  while (Date.now() < browserDeadline) {
    const evaluation = await command("Runtime.evaluate", {
      expression: "({status: document.querySelector('#uc1-result')?.dataset.status, text: document.querySelector('#uc1-result')?.textContent})",
      returnByValue: true,
    });
    report = evaluation.result?.value;
    if (report?.status === "passed") break;
    if (report?.status === "failed") throw new Error(`UC-1 browser flow failed:\n${report.text}`);
    if (runtimeErrors.length > 0) throw new Error(`UC-1 browser module failed:\n${runtimeErrors.join("\n")}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(report?.status, "passed", `UC-1 browser flow did not complete: ${report?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`);

  // These API-boundary requests exercise processor-side validation and trimming when the browser email input has already sanitized its displayed value.
  const invalidRegistration = await apiApplication.inject({
    method: "POST",
    url: "/api/accounts",
    headers: { origin: viteOrigin, host: `localhost:${vitePort}` },
    payload: { email: "   ", password: "registration test password" },
  });
  assert.equal(invalidRegistration.statusCode, 422, "The API accepted an email that is empty after trimming.");
  assert.equal(invalidRegistration.json().code, "invalid_registration_details");

  const trimmedDuplicate = await apiApplication.inject({
    method: "POST",
    url: "/api/accounts",
    headers: { origin: viteOrigin, host: `localhost:${vitePort}` },
    payload: {
      email: "  ALICE.EXAMPLE@EXAMPLE.TEST  ",
      password: "duplicate test credential",
    },
  });
  assert.equal(trimmedDuplicate.statusCode, 409, "The API did not trim and ASCII-normalize the duplicate email.");
  assert.equal(trimmedDuplicate.json().code, "email_already_registered");

  const database = new Database(databasePath, { readonly: true });
  let accounts;
  let sessionCount;
  try {
    accounts = database.prepare(
      "SELECT account_id, email, normalized_email, password_scheme, password_salt, password_digest, password_memory_kib, password_passes FROM accounts",
    ).all();
    sessionCount = database.prepare("SELECT COUNT(*) AS count FROM account_sessions").get().count;
  } finally {
    database.close();
  }
  assert.equal(accounts.length, 1, "The successful form submission did not persist exactly one account.");
  const account = accounts[0];
  assert.equal(account.email, "Alice.Example@Example.Test");
  assert.equal(account.normalized_email, "alice.example@example.test");
  assert.equal(account.password_scheme, "argon2id");
  assert.ok(Buffer.from(account.password_salt).length >= 16);
  assert.ok(Buffer.from(account.password_digest).length > 0);
  assert.ok(account.password_memory_kib >= 19 * 1024);
  assert.ok(account.password_passes >= 2);
  const expectedDigest = await argon2.hash("registration test password", {
    type: argon2.argon2id,
    salt: Buffer.from(account.password_salt),
    memoryCost: account.password_memory_kib,
    timeCost: account.password_passes,
    raw: true,
  });
  assert.deepEqual(Buffer.from(account.password_digest), expectedDigest, "The persisted verifier did not match its salted Argon2id derivation.");
  assert.equal(sessionCount, 0, "Registration created a session despite the use case leaving sign-in separate.");

  console.log(`${report.text}; SQLite contains one trimmed, ASCII-normalized Argon2id account and no session.`);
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

// BackendRuntimeBootstrap owns a worker thread without a shutdown hook; this isolated startup test exits after its test-only resources are cleaned up.
process.exit(0);
