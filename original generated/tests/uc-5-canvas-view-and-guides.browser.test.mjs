import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer as createTcpServer } from "node:net";
import { createServer } from "vite";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const browserEntry = path.join(repositoryRoot, "tests/uc-5-canvas-view-and-guides.browser.tsx");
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
assert.ok(chromiumPath, "UC-5 browser verification requires Chromium.");

const testPagePlugin = {
  name: "uc-5-canvas-view-and-guides-test-page",
  configureServer(server) {
    server.middlewares.use("/__uc5_test__", (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        `<!doctype html><html><head><meta charset="utf-8"><title>UC-5 verification</title><style>body{margin:0}#uc5-result{position:fixed;z-index:100;left:0;top:0;max-width:420px;background:#fff}</style></head><body><pre id="uc5-result" data-status="pending">PENDING</pre><div id="root" style="width:1440px;height:900px"></div><script type="module" src="/@fs${browserEntry}"></script></body></html>`,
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

const profile = await mkdtemp(path.join(tmpdir(), "uc5-chromium-profile-"));
let browserProcess;
let browserSocket;
let closeBrowser = async () => undefined;

try {
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  const testUrl = `http://127.0.0.1:${address.port}/__uc5_test__`;
  const served = await fetch(testUrl, { signal: AbortSignal.timeout(5000) });
  assert.equal(served.status, 200);
  assert.match(await served.text(), /uc-5-canvas-view-and-guides\.browser\.tsx/);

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
      "--window-size=1500,950",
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
    browserSocket.addEventListener("error", () => reject(new Error("Chromium DevTools WebSocket could not be opened.")), { once: true });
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
        if (message.error !== undefined) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result);
      }
    }
  });

  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextCommandId;
    const timer = setTimeout(() => {
      pendingCommands.delete(id);
      reject(new Error(`Chromium command timed out: ${method}`));
    }, 5000);
    pendingCommands.set(id, {
      method,
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    browserSocket.send(JSON.stringify({ id, method, params }));
  });
  closeBrowser = () => command("Browser.close");

  const evaluate = async (expression) => {
    let response;
    try {
      response = await command("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
    } catch (error) {
      throw new Error(`${error instanceof Error ? error.message : String(error)}\nExpression: ${expression}`);
    }
    if (response.exceptionDetails !== undefined) {
      throw new Error(response.exceptionDetails.text);
    }
    return response.result?.value;
  };
  const pause = (duration = 150) => new Promise((resolve) => setTimeout(resolve, duration));
  const waitFor = async (predicate, description, timeout = 8000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const value = await predicate();
      if (value) return value;
      if (runtimeErrors.length > 0) throw new Error(runtimeErrors.join("\n"));
      await pause(50);
    }
    throw new Error(`Timed out waiting for ${description}.`);
  };
  const rectOfButton = async (label) => evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((candidate) =>
      candidate.getAttribute('aria-label') === ${JSON.stringify(label)} || candidate.textContent?.trim() === ${JSON.stringify(label)});
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
  })()`);
  const clickButton = async (label) => {
    const point = await rectOfButton(label);
    assert.ok(point, `Missing canvas control: ${label}`);
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
    await pause();
  };
  const enterGridSpacing = async (spacing) => {
    const point = await evaluate("(() => { const input = document.querySelector('input[aria-label=\"Grid spacing\"]'); const rect = input.getBoundingClientRect(); return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2}; })()");
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
    await command("Input.insertText", { text: String(spacing) });
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await pause();
  };
  const mouseDrag = async (start, end) => {
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: start.x, y: start.y });
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x: start.x, y: start.y, button: "left", buttons: 1, clickCount: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: end.x, y: end.y, button: "left", buttons: 1 });
    await pause(75);
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: end.x, y: end.y, button: "left", buttons: 0, clickCount: 1 });
    await pause();
  };
  const snapshot = () => evaluate("window.__uc5.snapshot()");
  const canvasRect = () => evaluate("window.__uc5.canvasRect()");

  await command("Runtime.enable");
  await command("Page.enable");
  await command("Page.navigate", { url: testUrl });
  const ready = await waitFor(
    async () => {
      const state = await evaluate("({status: document.querySelector('#uc5-result')?.dataset.status, text: document.querySelector('#uc5-result')?.textContent})");
      return state.status === "ready" || state.status === "failed" ? state : null;
    },
    "the canvas fixture",
    25000,
  );
  assert.equal(ready.status, "ready", `Canvas fixture did not mount: ${ready.text}\n${runtimeErrors.join("\n")}\n${browserStderr}`);

  const original = await snapshot();
  assert.equal(original.dirty, false);
  assert.equal(original.history, 0);
  assert.equal(await evaluate("document.querySelectorAll('[data-page-guide-id]').length"), 2, "Saved guides must render while idle.");

  await clickButton("+");
  assert.equal((await snapshot()).view.zoomPercent, 120);
  let viewBeforePan = await snapshot();
  let rect = await canvasRect();
  assert.ok(rect);
  await command("Input.dispatchMouseEvent", { type: "mouseWheel", x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, deltaX: 0, deltaY: 120 });
  await pause();
  const afterWheelPan = await snapshot();
  assert.equal(afterWheelPan.view.center.y, viewBeforePan.view.center.y + 100);

  rect = await canvasRect();
  viewBeforePan = await snapshot();
  const zoomPoint = { x: Math.round(rect.left + rect.width * 0.72), y: Math.round(rect.top + rect.height * 0.28) };
  const designPointBeforeZoom = {
    x: viewBeforePan.view.center.x + (zoomPoint.x - rect.left - rect.width / 2) / (viewBeforePan.view.zoomPercent / 100),
    y: viewBeforePan.view.center.y + (zoomPoint.y - rect.top - rect.height / 2) / (viewBeforePan.view.zoomPercent / 100),
  };
  await command("Input.dispatchMouseEvent", { type: "mouseWheel", x: zoomPoint.x, y: zoomPoint.y, deltaX: 0, deltaY: -100, modifiers: 2 });
  await pause();
  const afterPointerZoom = await snapshot();
  const designPointAfterZoom = {
    x: afterPointerZoom.view.center.x + (zoomPoint.x - rect.left - rect.width / 2) / (afterPointerZoom.view.zoomPercent / 100),
    y: afterPointerZoom.view.center.y + (zoomPoint.y - rect.top - rect.height / 2) / (afterPointerZoom.view.zoomPercent / 100),
  };
  assert.ok(Math.abs(designPointBeforeZoom.x - designPointAfterZoom.x) < 0.01, `Wheel zoom must preserve the design point under the pointer (x): ${JSON.stringify({designPointBeforeZoom, designPointAfterZoom, viewBeforePan, afterPointerZoom, rect, zoomPoint})}`);
  assert.ok(Math.abs(designPointBeforeZoom.y - designPointAfterZoom.y) < 0.01, `Wheel zoom must preserve the design point under the pointer (y): ${JSON.stringify({designPointBeforeZoom, designPointAfterZoom, viewBeforePan, afterPointerZoom, rect, zoomPoint})}`);

  await clickButton("Fit page");
  let fitted = await snapshot();
  assert.ok(Math.abs(fitted.view.center.x - 110) < 0.01 && Math.abs(fitted.view.center.y - 80) < 0.01, "Fit page must center the active page content.");
  assert.ok(fitted.view.zoomPercent > 100);
  await clickButton("100%");
  assert.equal((await snapshot()).view.zoomPercent, 100);

  await clickButton("hand");
  assert.equal((await snapshot()).activeTool, "hand", "The Hand tool control must activate pan mode.");
  rect = await canvasRect();
  const handStart = { x: Math.round(rect.left + rect.width * 0.78), y: Math.round(rect.top + rect.height * 0.78) };
  const handEnd = { x: handStart.x + 35, y: handStart.y + 24 };
  const beforeHandPan = await snapshot();
  await mouseDrag(handStart, handEnd);
  const afterHandPan = await snapshot();
  assert.equal(afterHandPan.view.center.x, beforeHandPan.view.center.x - 35, JSON.stringify({beforeHandPan, afterHandPan, pointerTrace: await evaluate("window.__uc5.pointerTrace()"), point: handStart}));
  assert.equal(afterHandPan.view.center.y, beforeHandPan.view.center.y - 24, JSON.stringify({beforeHandPan, afterHandPan, pointerTrace: await evaluate("window.__uc5.pointerTrace()"), point: handStart}));
  await clickButton("select");

  await evaluate("document.querySelector('[data-designflow-canvas]').focus()");
  assert.equal(await evaluate("document.activeElement === document.querySelector('[data-designflow-canvas]')"), true, "The canvas must be keyboard focusable for Space-drag navigation.");
  await command("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, unmodifiedText: " " });
  await pause();
  assert.equal((await snapshot()).activeTool, "hand", `Space must temporarily activate the Hand tool. ${JSON.stringify(await evaluate("window.__uc5.keyboardTrace()"))}`);
  rect = await canvasRect();
  const spaceStart = { x: rect.left + rect.width * 0.8, y: rect.top + rect.height * 0.8 };
  const spaceEnd = { x: spaceStart.x - 28, y: spaceStart.y + 18 };
  const beforeSpacePan = await snapshot();
  await mouseDrag(spaceStart, spaceEnd);
  await command("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32, unmodifiedText: " " });
  const afterSpacePan = await snapshot();
  assert.equal(afterSpacePan.activeTool, "select", "Space release must restore the prior tool.");
  assert.equal(afterSpacePan.view.center.x, beforeSpacePan.view.center.x + 28);
  assert.equal(afterSpacePan.view.center.y, beforeSpacePan.view.center.y - 18);
  assert.deepEqual(afterSpacePan.design, original.design, "View navigation must not alter authored geometry or guides.");
  assert.equal(afterSpacePan.dirty, false, "View navigation must not dirty the document.");
  assert.equal(afterSpacePan.history, 0, "View navigation must not add design history.");

  const rulersButtonPoint = await rectOfButton("Rulers");
  await clickButton("Rulers");
  const afterRulersClick = await snapshot();
  await clickButton("Grid");
  assert.equal((await snapshot()).rulersVisible, true, JSON.stringify({rulersButtonPoint, afterRulersClick, afterGridClick: await snapshot()}));
  assert.deepEqual((await snapshot()).grid, { visible: true, spacing: 8 });
  assert.equal(await evaluate("Boolean(document.querySelector('[data-ruler-axis=horizontal]') && document.querySelector('[data-ruler-axis=vertical]'))"), true);

  await enterGridSpacing(1);
  assert.equal((await snapshot()).grid.spacing, 1, "The grid accepts its lower supported value.");
  await enterGridSpacing(100);
  assert.equal((await snapshot()).grid.spacing, 100, "The grid accepts its upper supported value.");
  await enterGridSpacing(101);
  assert.equal((await snapshot()).grid.spacing, 100, "An out-of-range grid value must preserve the last valid spacing.");
  assert.match(await evaluate("document.querySelector('[role=alert]')?.textContent ?? ''"), /Grid spacing must be a finite value from 1 to 100/);
  await enterGridSpacing(13);
  await waitFor(async () => (await snapshot()).grid.spacing === 13, "the committed grid spacing");
  const afterPreferences = await snapshot();
  assert.equal(afterPreferences.dirty, false, "View preferences must not dirty the design.");
  assert.equal(afterPreferences.history, 0, "View preferences must not add design history.");

  rect = await canvasRect();
  let current = await snapshot();
  const scale = current.view.zoomPercent / 100;
  const verticalScreenX = rect.left + rect.width * 0.4;
  const expectedVerticalCoordinate = current.view.center.x + (verticalScreenX - rect.left - rect.width / 2) / scale;
  const horizontalRulerStartY = rect.top + 10;
  assert.equal(
    await evaluate(`document.elementFromPoint(${verticalScreenX}, ${horizontalRulerStartY})?.closest('[data-ruler-axis]')?.getAttribute('data-ruler-axis') ?? null`),
    "horizontal",
    "The guide drag fixture must start on an exposed part of the horizontal ruler.",
  );
  await mouseDrag(
    { x: verticalScreenX, y: horizontalRulerStartY },
    { x: verticalScreenX, y: rect.top + 140 },
  );
  current = await snapshot();
  const createdVertical = current.design.pages[0].guides.find((guide) => guide.guideId !== "guide-uc5-vertical" && guide.guideId !== "guide-uc5-horizontal" && guide.orientation === "vertical");
  assert.ok(createdVertical, "Dragging from the horizontal ruler must create a vertical guide.");
  assert.ok(Math.abs(createdVertical.coordinate - expectedVerticalCoordinate) < 0.01);
  assert.equal(current.history, 1, "Creating one guide must create one authored history entry.");
  assert.equal(current.dirty, true, "Creating a guide must dirty the authored design.");

  rect = await canvasRect();
  current = await snapshot();
  const horizontalScreenY = rect.top + rect.height * 0.72;
  const expectedHorizontalCoordinate = current.view.center.y + (horizontalScreenY - rect.top - rect.height / 2) / (current.view.zoomPercent / 100);
  await mouseDrag(
    { x: rect.left + 10, y: horizontalScreenY },
    { x: rect.left + 150, y: horizontalScreenY },
  );
  current = await snapshot();
  const createdHorizontal = current.design.pages[0].guides.find((guide) => guide.orientation === "horizontal" && guide.guideId !== "guide-uc5-horizontal");
  assert.ok(createdHorizontal, "Dragging from the vertical ruler must create a horizontal guide.");
  assert.ok(Math.abs(createdHorizontal.coordinate - expectedHorizontalCoordinate) < 0.01);
  assert.equal(current.history, 2);

  rect = await canvasRect();
  current = await snapshot();
  const verticalGuide = current.design.pages[0].guides.find((guide) => guide.guideId === "guide-uc5-vertical");
  const oldVerticalScreenX = rect.left + rect.width / 2 + (verticalGuide.coordinate - current.view.center.x) * (current.view.zoomPercent / 100);
  const frameInteriorY = 80;
  const moveGuideStart = {
    x: oldVerticalScreenX,
    y: rect.top + rect.height / 2 + (frameInteriorY - current.view.center.y) * (current.view.zoomPercent / 100),
  };
  const moveGuideEnd = { x: oldVerticalScreenX + 30, y: moveGuideStart.y };
  await mouseDrag(moveGuideStart, moveGuideEnd);
  current = await snapshot();
  const movedGuide = current.design.pages[0].guides.find((guide) => guide.guideId === verticalGuide.guideId);
  assert.ok(movedGuide && Math.abs(movedGuide.coordinate - verticalGuide.coordinate - 30 / (current.view.zoomPercent / 100)) < 0.01, "Dragging a visible guide must update its authored coordinate.");
  assert.equal(current.history, 3, "Moving one guide must create one authored history entry.");

  await waitFor(async () => await rectOfButton("Delete guide"), "the selected-guide delete control");
  await clickButton("Delete guide");
  current = await snapshot();
  assert.equal(current.design.pages[0].guides.some((guide) => guide.guideId === verticalGuide.guideId), false, "Deleting the selected guide must remove that guide only.");
  assert.equal(current.design.pages[0].guides.length, 3, "Other page guides must remain authored.");
  assert.equal(current.history, 4, "Deleting one guide must create one authored history entry.");
  assert.equal(current.dirty, true);
  assert.deepEqual(current.design.layers, original.design.layers, "Guide operations must not modify authored layer geometry.");
  assert.deepEqual(await evaluate("window.__uc5.renderedGuides().map(({guideId}) => guideId)"), current.design.pages[0].guides.map((guide) => guide.guideId), "The canvas must render the current authored guide records.");
  assert.deepEqual(runtimeErrors, [], runtimeErrors.join("\n"));
  console.log("PASS: pan, zoom, fit, ruler/grid preferences, and create/move/delete page guides through CanvasEditingController");
} finally {
  if (browserProcess?.exitCode === null && typeof WebSocket !== "undefined" && browserSocket?.readyState === WebSocket.OPEN) {
    try { await closeBrowser(); } catch { /* Chromium may close the socket before acknowledging shutdown. */ }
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
      try { process.kill(-browserProcess.pid, "SIGKILL"); } catch { /* Chromium already exited. */ }
    }
  }
  await rm(profile, { recursive: true, force: true });
  await server.close();
}
