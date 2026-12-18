import assert from "node:assert/strict";
import { access, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer as createTcpServer } from "node:net";
import { createServer } from "vite";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const browserEntry = path.join(
  repositoryRoot,
  "tests/uc-9-canvas-editing.browser.tsx",
);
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
assert.ok(chromiumPath, "UC-9 browser verification requires Chromium.");

const testPagePlugin = {
  name: "uc-9-canvas-editing-test-page",
  configureServer(server) {
    server.middlewares.use("/__uc9_test__", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>UC-9 verification</title></head><body style="margin:0"><pre id="uc9-result" data-status="pending">PENDING</pre><div id="root" style="width:520px;height:900px"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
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
const profile = await mkdtemp(path.join(tmpdir(), "uc9-chromium-profile-"));

try {
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/__uc9_test__`;
  const served = await fetch(url, { signal: AbortSignal.timeout(5000) });
  assert.equal(served.status, 200);
  assert.match(await served.text(), /uc-9-canvas-editing\.browser\.tsx/);

  const browser = await new Promise((resolve, reject) => {
    const process = spawn(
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
        `--user-data-dir=${profile}`,
        "--dump-dom",
        url,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      process.kill("SIGKILL");
      reject(new Error(`Chromium exceeded 40 seconds. ${stderr.slice(-2000)}`));
    }, 40_000);
    process.stdout.setEncoding("utf8");
    process.stderr.setEncoding("utf8");
    process.stdout.on("data", (chunk) => { stdout += chunk; });
    process.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-6000); });
    process.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    process.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });

  assert.equal(browser.code, 0, `Chromium failed: ${browser.stderr}`);
  const status = browser.stdout.match(
    /<pre id="uc9-result" data-status="([^"]+)">([\s\S]*?)<\/pre>/,
  );
  assert.equal(
    status?.[1],
    "passed",
    `UC-9 inspector browser flow did not complete: ${status?.[2] ?? `no result marker; DOM tail: ${browser.stdout.slice(-2500)}`}\n${browser.stderr}`,
  );
  console.log(status[2]);
} finally {
  // The local Vite page, browser, and profile exist only to exercise the real inspector controls.
  await server.close();
  await rm(profile, { recursive: true, force: true });
}
