import assert from "node:assert/strict";
import { access, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer as createTcpServer } from "node:net";
import { createServer } from "vite";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const browserEntry = path.join(repositoryRoot, "tests/uc-15-manage-document-pages.browser.tsx");
const chromiumCandidates = [
  process.env.CHROMIUM_BIN,
  "/root/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell",
  "/root/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome",
].filter(Boolean);

let chromiumPath;
for (const candidate of chromiumCandidates) {
  try {
    await access(candidate);
    chromiumPath = candidate;
    break;
  } catch {
    // Try another locally installed Chromium build.
  }
}
assert.ok(chromiumPath, "UC-15 browser verification requires Chromium.");

const testPagePlugin = {
  name: "uc-15-document-pages-test-page",
  configureServer(server) {
    server.middlewares.use("/__uc15_test__", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>UC-15 verification</title></head><body><pre id="uc15-result" data-status="pending">PENDING</pre><div id="root"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
      );
    });
  },
};

const portProbe = createTcpServer();
await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
const port = portProbe.address().port;
await new Promise((resolve, reject) =>
  portProbe.close((error) => (error ? reject(error) : resolve())),
);

const server = await createServer({
  configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
  plugins: [testPagePlugin],
  logLevel: "silent",
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    fs: { allow: [repositoryRoot] },
  },
});
// Test-only infrastructure: this server exposes one local fixture page to Chromium; the user flow, stores, and editor processors are application code.
const profile = await mkdtemp(path.join(tmpdir(), "uc15-chromium-profile-"));

try {
  await server.listen();
  const testUrl = `http://127.0.0.1:${server.httpServer.address().port}/__uc15_test__`;
  const served = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  assert.equal(served.status, 200);
  assert.match(await served.text(), /uc-15-manage-document-pages\.browser\.tsx/);

  const browserOutput = await new Promise((resolve, reject) => {
    const browserProcess = spawn(chromiumPath, [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--no-zygote",
      "--single-process",
      "--virtual-time-budget=35000",
      `--user-data-dir=${profile}`,
      "--dump-dom",
      testUrl,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      browserProcess.kill("SIGKILL");
      reject(new Error(`Chromium exceeded 40 seconds. ${stderr.slice(-2000)}`));
    }, 40_000);
    browserProcess.stdout.setEncoding("utf8");
    browserProcess.stderr.setEncoding("utf8");
    browserProcess.stdout.on("data", (chunk) => { stdout = `${stdout}${chunk}`; });
    browserProcess.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-6000); });
    browserProcess.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    browserProcess.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
  assert.equal(browserOutput.code, 0, `Chromium failed: ${browserOutput.stderr}`);
  const pageStatus = browserOutput.stdout.match(/<pre id="uc15-result" data-status="([^"]+)">([\s\S]*?)<\/pre>/);
  assert.equal(
    pageStatus?.[1],
    "passed",
    `UC-15 browser flow did not complete: ${pageStatus?.[2] ?? "no result marker"}\n${browserOutput.stderr}`,
  );
  console.log(pageStatus[2]);
} finally {
  // Test-only cleanup removes the local Vite server and Chromium profile; the application flow itself leaves only its in-memory test fixture.
  await server.close();
  await rm(profile, { recursive: true, force: true });
}

