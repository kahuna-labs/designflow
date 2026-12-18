import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer as createTcpServer } from "node:net";
import { createServer } from "vite";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const browserEntry = path.join(
  repositoryRoot,
  "tests/uc-8-reusable-component-variants.browser.tsx",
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
    // Try the next locally installed browser executable.
  }
}
assert.ok(chromiumPath, "UC-8 browser verification requires Chromium.");

const testPagePlugin = {
  name: "uc-8-reusable-component-variants-test-page",
  configureServer(server) {
    server.middlewares.use("/__uc8_test__", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>UC-8 verification</title></head><body><pre id="uc8-result" data-status="pending">PENDING</pre><div id="root"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
      );
    });
  },
};

const portProbe = createTcpServer();
await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve));
const reservedPort = portProbe.address().port;
await new Promise((resolve, reject) =>
  portProbe.close((error) => (error ? reject(error) : resolve())),
);

const server = await createServer({
  configFile: path.join(repositoryRoot, "apps/web/vite.config.ts"),
  plugins: [testPagePlugin],
  logLevel: "silent",
  server: {
    host: "127.0.0.1",
    port: reservedPort,
    strictPort: true,
    fs: { allow: [repositoryRoot] },
  },
});

const profile = await mkdtemp(path.join(tmpdir(), "uc8-chromium-profile-"));
let browserProcess;
let browserSocket;
let closeBrowser = async () => undefined;

try {
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  const testUrl = `http://127.0.0.1:${address.port}/__uc8_test__`;
  const testPage = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  const testPageText = await testPage.text();
  assert.equal(testPage.status, 200);
  assert.match(testPageText, /uc-8-reusable-component-variants\.browser\.tsx/);
  const browserModule = await fetch(
    `http://127.0.0.1:${address.port}/@fs${browserEntry}`,
    { signal: AbortSignal.timeout(10000) },
  );
  const browserModuleText = await browserModule.text();
  assert.equal(browserModule.status, 200, browserModuleText.slice(0, 2000));
  process.stdout.write(
    `UC-8 test page and browser entry served (${browserModuleText.length} bytes).\n`,
  );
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

  const browserDeadline = Date.now() + 20_000;
  let pageReport;
  while (Date.now() < browserDeadline) {
    const evaluation = await command("Runtime.evaluate", {
      expression:
        "({status: document.querySelector('#uc8-result')?.dataset.status, text: document.querySelector('#uc8-result')?.textContent})",
      returnByValue: true,
    });
    pageReport = evaluation.result?.value;
    if (pageReport?.status === "passed") {
      break;
    }
    if (pageReport?.status === "failed") {
      throw new Error(`UC-8 browser flow failed:\n${pageReport.text}`);
    }
    if (runtimeErrors.length > 0) {
      throw new Error(`UC-8 browser module failed:\n${runtimeErrors.join("\n")}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  assert.equal(
    pageReport?.status,
    "passed",
    `UC-8 browser flow did not complete: ${pageReport?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`,
  );
  console.log(`UC-8 browser flow passed: ${pageReport.text}`);
} finally {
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
  await rm(profile, { recursive: true, force: true });
}
