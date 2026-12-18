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
  "tests/uc-21-responsive-layout.browser.tsx",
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
assert.ok(chromiumPath, "UC-21 browser verification requires Chromium.");

const testPagePlugin = {
  name: "uc-21-responsive-layout-test-page",
  configureServer(server) {
    server.middlewares.use("/__uc21_test__", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>UC-21 verification</title></head><body style="margin:0"><pre id="uc21-result" data-status="pending">PENDING</pre><div id="root" style="width:1440px;height:900px"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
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

const profile = await mkdtemp(path.join(tmpdir(), "uc21-chromium-profile-"));
let browserProcess;
let browserSocket;
let closeBrowser = async () => undefined;

try {
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  const testUrl = `http://127.0.0.1:${address.port}/__uc21_test__`;
  const browser = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  assert.equal(browser.status, 200);
  assert.match(await browser.text(), /uc-21-responsive-layout\.browser\.tsx/);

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
      "--window-size=1440,900",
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

  const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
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
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      browserSocket.send(JSON.stringify({ id, method, params }));
    });
  closeBrowser = () => command("Browser.close");

  const evaluate = async (expression) => {
    const response = await command("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.exceptionDetails !== undefined) {
      throw new Error(response.exceptionDetails.text);
    }
    return response.result?.value;
  };

  await command("Runtime.enable");
  await command("Page.enable");
  await command("Page.navigate", { url: testUrl });

  const readyDeadline = Date.now() + 25_000;
  let pageStatus;
  while (Date.now() < readyDeadline) {
    pageStatus = await evaluate(
      "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
    );
    if (pageStatus?.status === "ready" || pageStatus?.status === "failed") {
      break;
    }
    if (runtimeErrors.length > 0) {
      throw new Error(`UC-21 browser entry failed:\n${runtimeErrors.join("\n")}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(
    pageStatus?.status,
    "ready",
    `UC-21 browser flow did not prepare: ${pageStatus?.text ?? "no result marker"}\n${runtimeErrors.join("\n")}\n${browserStderr}`,
  );

  await command("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await command("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await new Promise((resolve) => setTimeout(resolve, 250));
  const point = await evaluate("window.__uc21?.resizePoint");
  assert.ok(point && Number.isFinite(point.x) && Number.isFinite(point.y));
  assert.equal(
    await evaluate("window.__uc21?.hitsResizeHandle()"),
    true,
    `The calculated resize point must hit the frame's SVG handle: ${JSON.stringify(await evaluate("window.__uc21?.hitDebug()"))}`,
  );
  await command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: point.x,
    y: point.y,
  });
  await command("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: point.x - 120,
    y: point.y,
    button: "left",
    buttons: 1,
  });

  const previewDeadline = Date.now() + 8_000;
  while (Date.now() < previewDeadline) {
    const previewReady = await evaluate("window.__uc21?.previewReady()");
    if (previewReady === true) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate("window.__uc21?.previewReady()"),
    true,
    "UC-21 responsive resize preview did not become available.",
  );
  await evaluate("window.__uc21?.verifyPreview()");

  await command("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x - 120,
    y: point.y,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  const commitDeadline = Date.now() + 8_000;
  while (Date.now() < commitDeadline) {
    if (await evaluate("window.__uc21?.commitReady()")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate("window.__uc21?.commitReady()"),
    true,
    "UC-21 pointer release did not commit the resize.",
  );
  await evaluate("window.__uc21?.complete()");
  pageStatus = await evaluate(
    "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
  );
  assert.equal(
    pageStatus?.status,
    "flow-passed",
    `UC-21 flow-child browser assertions failed: ${pageStatus?.text ?? "no result marker"}`,
  );

  await evaluate(
    "window.__uc21?.prepareConstraintScenario().catch(error => { const result = document.querySelector('#uc21-result'); result.dataset.status = 'failed'; result.textContent = error?.stack ?? String(error); }); 'started'",
  );
  const constraintReadyDeadline = Date.now() + 12_000;
  while (Date.now() < constraintReadyDeadline) {
    pageStatus = await evaluate(
      "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
    );
    if (pageStatus?.status === "constraint-ready" || pageStatus?.status === "failed") {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    pageStatus?.status,
    "constraint-ready",
    `UC-21 constraint scenario did not prepare: ${pageStatus?.text ?? "no result marker"}`,
  );
  await command("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await command("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await new Promise((resolve) => setTimeout(resolve, 150));
  const constraintPoint = await evaluate("window.__uc21?.constraintPoint");
  assert.ok(
    constraintPoint &&
      Number.isFinite(constraintPoint.x) &&
      Number.isFinite(constraintPoint.y),
  );
  assert.equal(
    await evaluate("window.__uc21?.hitsConstraintHandle()"),
    true,
    "The calculated point must hit the selected free parent's SVG resize handle.",
  );
  await command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: constraintPoint.x,
    y: constraintPoint.y,
  });
  await command("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: constraintPoint.x,
    y: constraintPoint.y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: constraintPoint.x + 120,
    y: constraintPoint.y + 40,
    button: "left",
    buttons: 1,
  });
  const constraintPreviewDeadline = Date.now() + 8_000;
  while (Date.now() < constraintPreviewDeadline) {
    if (await evaluate("window.__uc21?.constraintPreviewReady()")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate("window.__uc21?.constraintPreviewReady()"),
    true,
    `UC-21 constrained parent resize preview did not become available: ${JSON.stringify(await evaluate("window.__uc21?.debugConstraintGesture()"))}`,
  );
  await evaluate("window.__uc21?.verifyConstraintPreview()");
  await command("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: constraintPoint.x + 120,
    y: constraintPoint.y + 40,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  const constraintCommitDeadline = Date.now() + 8_000;
  while (Date.now() < constraintCommitDeadline) {
    if (await evaluate("window.__uc21?.constraintCommitReady()")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate("window.__uc21?.constraintCommitReady()"),
    true,
    "UC-21 constrained parent resize did not commit child geometry.",
  );
  await evaluate("window.__uc21?.completeConstraintScenario()");
  pageStatus = await evaluate(
    "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
  );
  assert.equal(
    pageStatus?.status,
    "constraint-passed",
    `UC-21 constraint browser assertions failed: ${pageStatus?.text ?? "no result marker"}`,
  );

  await evaluate(
    "window.__uc21?.prepareTextScenario().catch(error => { const result = document.querySelector('#uc21-result'); result.dataset.status = 'failed'; result.textContent = error?.stack ?? String(error); }); 'started'",
  );
  const textReadyDeadline = Date.now() + 12_000;
  while (Date.now() < textReadyDeadline) {
    pageStatus = await evaluate(
      "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
    );
    if (pageStatus?.status === "text-ready" || pageStatus?.status === "failed") {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    pageStatus?.status,
    "text-ready",
    `UC-21 inspector text scenario did not start: ${pageStatus?.text ?? "no result marker"}`,
  );
  await command("Input.insertText", { text: "A responsive sentence that wraps across several lines inside its fixed width." });
  await evaluate("document.activeElement?.blur(); 'blurred'");
  const textCommitDeadline = Date.now() + 8_000;
  while (Date.now() < textCommitDeadline) {
    if (await evaluate("window.__uc21?.textCommitReady()")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate("window.__uc21?.textCommitReady()"),
    true,
    `The inspector text change did not reflow its Hug container: ${JSON.stringify(await evaluate("window.__uc21?.debugTextCommit()"))}`,
  );
  await evaluate("window.__uc21?.verifyTextCommit()");
  await evaluate("window.__uc21?.completeTextScenario()");
  pageStatus = await evaluate(
    "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
  );
  assert.equal(
    pageStatus?.status,
    "text-passed",
    `UC-21 text reflow assertions failed: ${pageStatus?.text ?? "no result marker"}`,
  );

  await evaluate(
    "window.__uc21?.prepareHugResizeScenario().catch(error => { const result = document.querySelector('#uc21-result'); result.dataset.status = 'failed'; result.textContent = error?.stack ?? String(error); }); 'started'",
  );
  const hugReadyDeadline = Date.now() + 12_000;
  while (Date.now() < hugReadyDeadline) {
    pageStatus = await evaluate(
      "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
    );
    if (pageStatus?.status === "hug-ready" || pageStatus?.status === "failed") {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    pageStatus?.status,
    "hug-ready",
    `UC-21 Hug resize scenario did not prepare: ${pageStatus?.text ?? "no result marker"}`,
  );
  await command("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await command("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  const hugPoint = await evaluate("window.__uc21?.hugPoint");
  assert.ok(hugPoint && Number.isFinite(hugPoint.x) && Number.isFinite(hugPoint.y));
  assert.equal(
    await evaluate("window.__uc21?.hitsHugHandle()"),
    true,
    "The calculated point must hit the selected Hug container resize handle.",
  );
  await command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: hugPoint.x,
    y: hugPoint.y,
  });
  await command("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: hugPoint.x,
    y: hugPoint.y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await command("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: hugPoint.x + 60,
    y: hugPoint.y + 40,
    button: "left",
    buttons: 1,
  });
  const hugPreviewDeadline = Date.now() + 8_000;
  while (Date.now() < hugPreviewDeadline) {
    if (await evaluate("window.__uc21?.hugPreviewReady()")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate("window.__uc21?.hugPreviewReady()"),
    true,
    "UC-21 Hug container resize preview did not become available.",
  );
  await evaluate("window.__uc21?.verifyHugPreview()");
  await command("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: hugPoint.x + 60,
    y: hugPoint.y + 40,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  const hugCommitDeadline = Date.now() + 8_000;
  while (Date.now() < hugCommitDeadline) {
    if (await evaluate("window.__uc21?.hugCommitReady()")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate("window.__uc21?.hugCommitReady()"),
    true,
    "UC-21 Hug container resize did not commit Fixed sizing.",
  );
  await evaluate("window.__uc21?.completeHugResizeScenario()");
  pageStatus = await evaluate(
    "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
  );
  assert.equal(
    pageStatus?.status,
    "hug-passed",
    `UC-21 Hug resize assertions failed: ${pageStatus?.text ?? "no result marker"}`,
  );
  await evaluate(
    "window.__uc21?.disableAutoLayoutScenario().catch(error => { const result = document.querySelector('#uc21-result'); result.dataset.status = 'failed'; result.textContent = error?.stack ?? String(error); }); 'started'",
  );
  const disableLayoutDeadline = Date.now() + 12_000;
  while (Date.now() < disableLayoutDeadline) {
    pageStatus = await evaluate(
      "({status: document.querySelector('#uc21-result')?.dataset.status, text: document.querySelector('#uc21-result')?.textContent})",
    );
    if (pageStatus?.status === "passed" || pageStatus?.status === "failed") {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    pageStatus?.status,
    "passed",
    `UC-21 Auto layout materialization assertions failed: ${pageStatus?.text ?? "no result marker"}`,
  );
  assert.deepEqual(runtimeErrors, [], runtimeErrors.join("\n"));
  console.log(pageStatus.text);
} finally {
  if (
    browserProcess?.exitCode === null &&
    typeof WebSocket !== "undefined" &&
    browserSocket?.readyState === WebSocket.OPEN
  ) {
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
  await rm(profile, { recursive: true, force: true });
  await server.close();
}
