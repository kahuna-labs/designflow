import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const webRoot = path.join(repoRoot, "apps/web");
const paperInteropPath = path.join(repoRoot, "tests/fixtures/paper-interop.mjs");
const routerInteropPath = path.join(
  repoRoot,
  "tests/fixtures/react-router-dom-interop.mjs",
);
const webRequire = createRequire(path.join(webRoot, "package.json"));
const { createServer } = await import(
  pathToFileURL(webRequire.resolve("vite")).href
);

// These browser API shims only allow the real browser modules to load in
// Node. Assertions below exercise the production canvas controller and
// Zustand stores; no document-editing behavior is replaced by a mock.
class TestElement {
  constructor(attributes = {}, parent = null) {
    this.attributes = attributes;
    this.parentElement = parent;
    this.capturedPointers = new Set();
  }

  closest(selector) {
    for (let current = this; current !== null; current = current.parentElement) {
      if (selector === "[data-designflow-canvas]" &&
          current.attributes["data-designflow-canvas"] !== undefined) {
        return current;
      }
      if (selector === "[data-layer-id]" &&
          current.attributes["data-layer-id"] !== undefined) {
        return current;
      }
      if (selector === "[data-frame-resize-handle]" &&
          current.attributes["data-frame-resize-handle"] !== undefined) {
        return current;
      }
    }
    return null;
  }

  getAttribute(name) {
    return this.attributes[name] ?? null;
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, width: 800, height: 600 };
  }

  setPointerCapture(pointerId) {
    this.capturedPointers.add(pointerId);
  }

  hasPointerCapture(pointerId) {
    return this.capturedPointers.has(pointerId);
  }

  releasePointerCapture(pointerId) {
    this.capturedPointers.delete(pointerId);
  }
}

globalThis.Element ??= TestElement;
globalThis.HTMLElement ??= TestElement;
globalThis.HTMLInputElement ??= class extends TestElement {};
globalThis.HTMLTextAreaElement ??= class extends TestElement {};
globalThis.FontFace ??= class {
  constructor(family, source, descriptors) {
    Object.assign(this, { family, source, descriptors });
  }

  async load() {
    return this;
  }
};
globalThis.document ??= {
  fonts: { add() {} },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  elementFromPoint() { return null; },
  createElement() { return { setAttribute() {} }; },
};
globalThis.requestAnimationFrame ??= (callback) => {
  callback(0);
  return 1;
};
globalThis.cancelAnimationFrame ??= () => {};

let vite;
let CanvasEditingController;
let applyAppearanceNumericEdit;
let applyAppearanceColorEdit;
let applyLayerAppearancePatch;
let applyAuthoredTextStyleEdit;
let useDesignStore;
let useEditorUiStore;

before(async () => {
  vite = await createServer({
    configFile: path.join(webRoot, "vite.config.ts"),
    appType: "custom",
    logLevel: "error",
    optimizeDeps: { noDiscovery: true },
    resolve: {
      alias: [
        { find: "paper", replacement: paperInteropPath },
        { find: "react-router-dom", replacement: routerInteropPath },
      ],
    },
    server: { middlewareMode: true, ws: false },
  });
  ({ CanvasEditingController } = await vite.ssrLoadModule(
    "/src/editor/canvas/CanvasEditingController.tsx",
  ));
  ({
    applyAppearanceNumericEdit,
    applyAppearanceColorEdit,
    applyLayerAppearancePatch,
    applyAuthoredTextStyleEdit,
  } = await vite.ssrLoadModule(
    "/src/editor/inspector/DesignInspector.tsx",
  ));
  ({ useDesignStore } = await vite.ssrLoadModule(
    "/src/state/useDesignStore.ts",
  ));
  ({ useEditorUiStore } = await vite.ssrLoadModule(
    "/src/state/useEditorUiStore.ts",
  ));
});
after(async () => {
  await vite?.close();
});

function rectangleDesign() {
  return {
    pages: [{ pageId: "page-1", name: "Page 1", guides: [] }],
    layers: {
      rect: {
        layerId: "rect",
        pageId: "page-1",
        parentLayerId: null,
        siblingOrder: 0,
        name: "Rectangle",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 0, y: 0, rotationDegrees: 0 },
        kind: "rectangle",
        size: { width: 100, height: 80 },
        appearance: { fill: null, stroke: null, shadow: null, cornerRadius: 0 },
      },
    },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  };
}

function installDesign(design = rectangleDesign()) {
  // This in-memory saved-document response is test setup only; the use case
  // starts after a document is open and does not require a persisted record.
  useDesignStore.getState().hydrateSavedDocument({
    documentId: "document-uc-9",
    revisionId: "revision-1",
    name: "UC-9 editor fixture",
    design,
  });
  CanvasEditingController.initialize_editor_context({
    activePageId: "page-1",
    selection: [],
    view: { center: { x: 0, y: 0 }, zoomPercent: 100 },
  });
  useEditorUiStore.setState((state) => ({
    continuity: {
      ...state.continuity,
      grid: { ...state.continuity.grid, visible: false, spacing: 8 },
      mode: "design",
    },
  }));
  return design;
}

function pointerEvent(svg, target, pointerId, x, y, extra = {}) {
  return {
    currentTarget: svg,
    target,
    pointerId,
    clientX: x,
    clientY: y,
    button: 0,
    shiftKey: false,
    altKey: false,
    preventDefault() {},
    ...extra,
  };
}

test("UC-9 canvas gestures preview, commit once, cancel cleanly, and undo/redo", () => {
  installDesign({
    ...rectangleDesign(),
    layers: {},
  });
  const svg = new TestElement({ "data-designflow-canvas": "true" });
  const original = useDesignStore.getState().currentDesign;

  CanvasEditingController.activateTool("rectangle");
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, svg, 1, 400, 300),
  );
  const pointerDownProposal =
    useEditorUiStore.getState().gesturePreviewProposal;
  assert.equal(pointerDownProposal.valid, true);
  assert.equal(pointerDownProposal.drawing.tool, "rectangle");
  assert.equal(
    pointerDownProposal.drawing.candidateDesign.layers[
      pointerDownProposal.drawing.layerId
    ].transform.x,
    0,
  );
  const drawingLayerId = pointerDownProposal.drawing.layerId;
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 1, 500, 350),
  );

  assert.equal(useDesignStore.getState().currentDesign, original);
  const displayedDrawing =
    useEditorUiStore.getState().gesturePreviewProposal.drawing;
  assert.equal(displayedDrawing.layerId, drawingLayerId);
  assert.ok(displayedDrawing.candidateDesign);
  assert.equal(displayedDrawing.candidateDesign.layers[drawingLayerId].size.width, 100);
  assert.deepEqual(
    useEditorUiStore.getState().gesturePreviewProposal.geometry[drawingLayerId],
    displayedDrawing.resolvedGeometry,
  );
  const displayedCandidate = structuredClone(displayedDrawing.candidateDesign);
  assert.equal(
    useEditorUiStore.getState().gesturePreviewProposal.drawing.currentPoint.x,
    100,
  );
  CanvasEditingController.commitValidatedGesture(
    pointerEvent(svg, svg, 1, 500, 350),
  );

  let design = useDesignStore.getState().currentDesign;
  const created = design.layers[drawingLayerId];
  assert.deepEqual(design, displayedCandidate);
  assert.equal(Object.keys(design.layers).length, 1);
  assert.equal(created.kind, "rectangle");
  assert.deepEqual(
    useEditorUiStore.getState().continuity.selection.map((item) => item.layerId),
    [created.layerId],
  );

  const target = new TestElement({ "data-layer-id": created.layerId }, svg);
  CanvasEditingController.activateTool("select");
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, target, 2, 400, 300),
  );
  assert.deepEqual(
    useEditorUiStore.getState().continuity.selection.map((item) => item.layerId),
    [created.layerId],
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, target, 2, 450, 330),
  );
  assert.equal(useDesignStore.getState().currentDesign.layers[created.layerId].transform.x, 0);
  assert.equal(
    useEditorUiStore.getState().gesturePreviewProposal.geometry[created.layerId].x,
    48,
  );
  assert.equal(
    useEditorUiStore.getState().gesturePreviewProposal.geometry[created.layerId].y,
    30,
  );
  assert.equal(CanvasEditingController.selected_snap_candidate.kind, "grid");
  CanvasEditingController.commitValidatedGesture(
    pointerEvent(svg, target, 2, 450, 330),
  );
  assert.deepEqual(
    useDesignStore.getState().currentDesign.layers[created.layerId].transform,
    { x: 48, y: 30, rotationDegrees: 0 },
  );

  const historySize = useDesignStore.temporal.getState().pastStates.length;
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, target, 3, 450, 330),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, target, 3, 470, 350, { altKey: true }),
  );
  let prevented = false;
  CanvasEditingController.handleEscape({ key: "Escape", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(
    useDesignStore.getState().currentDesign.layers[created.layerId].transform.x,
    48,
  );
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historySize);

  CanvasEditingController.undo();
  assert.deepEqual(
    useDesignStore.getState().currentDesign.layers[created.layerId].transform,
    { x: 0, y: 0, rotationDegrees: 0 },
  );
  CanvasEditingController.redo();
  assert.deepEqual(
    useDesignStore.getState().currentDesign.layers[created.layerId].transform,
    { x: 48, y: 30, rotationDegrees: 0 },
  );

  const historyBeforeNudge = useDesignStore.temporal.getState().pastStates.length;
  CanvasEditingController.handleNudgeKeyDown(
    {
      key: "ArrowRight",
      shiftKey: false,
      altKey: true,
      preventDefault() {},
    },
    [created.layerId],
  );
  assert.deepEqual(
    useDesignStore.getState().currentDesign.layers[created.layerId].transform,
    { x: 49, y: 30, rotationDegrees: 0 },
  );
  assert.equal(
    useDesignStore.temporal.getState().pastStates.length,
    historyBeforeNudge + 1,
  );
  CanvasEditingController.undo();
  CanvasEditingController.redo();

  const afterMove = useDesignStore.getState().currentDesign;
  const historyAfterMove = useDesignStore.temporal.getState().pastStates.length;
  CanvasEditingController.activateTool("rectangle");
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, svg, 5, 400, 300),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 5, 430, 320),
  );
  CanvasEditingController.cancelActiveGesture();
  assert.equal(useDesignStore.getState().currentDesign, afterMove);
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historyAfterMove);
  assert.equal(useEditorUiStore.getState().gesturePreviewProposal, null);
});

test("UC-9 drawing uses the identified container and preserves canvas position", () => {
  const frame = {
    layerId: "frame",
    pageId: "page-1",
    parentLayerId: null,
    siblingOrder: 0,
    name: "Frame",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 40, y: 30, rotationDegrees: 30 },
    kind: "frame",
    size: { width: 300, height: 200 },
    background: { kind: "solid", enabled: true, color: { red: 1, green: 1, blue: 1, alpha: 1 } },
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: { kind: "free" },
  };
  installDesign({ ...rectangleDesign(), layers: { frame } });
  CanvasEditingController.setSelectionReferences([
    { kind: "authored-layer", layerId: "frame" },
  ]);

  const svg = new TestElement({ "data-designflow-canvas": "true" });
  const original = useDesignStore.getState().currentDesign;
  const angle = Math.PI / 6;
  const start = {
    x: frame.transform.x + Math.cos(angle) * 40 - Math.sin(angle) * 40,
    y: frame.transform.y + Math.sin(angle) * 40 + Math.cos(angle) * 40,
  };
  const end = { x: start.x + 50, y: start.y + 30 };
  const toClient = (point) => ({ x: point.x + 400, y: point.y + 300 });

  CanvasEditingController.activateTool("rectangle");
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, svg, 8, ...Object.values(toClient(start))),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 8, ...Object.values(toClient(end))),
  );
  assert.equal(useDesignStore.getState().currentDesign, original);
  const displayedDrawing =
    useEditorUiStore.getState().gesturePreviewProposal.drawing;
  assert.equal(displayedDrawing.parentLayerId, "frame");
  assert.equal(
    displayedDrawing.candidateDesign.layers[displayedDrawing.layerId].parentLayerId,
    "frame",
  );
  const displayedCandidate = structuredClone(displayedDrawing.candidateDesign);
  CanvasEditingController.commitValidatedGesture(
    pointerEvent(svg, svg, 8, ...Object.values(toClient(end))),
  );

  const committed = useDesignStore.getState().currentDesign;
  assert.deepEqual(committed, displayedCandidate);
  const created = Object.values(committed.layers).find(
    (layer) => layer.layerId !== "frame",
  );
  assert.ok(created);
  assert.equal(created.parentLayerId, "frame");
  assert.equal(created.transform.rotationDegrees, -30);
  const worldOrigin = {
    x: frame.transform.x + Math.cos(angle) * created.transform.x - Math.sin(angle) * created.transform.y,
    y: frame.transform.y + Math.sin(angle) * created.transform.x + Math.cos(angle) * created.transform.y,
  };
  assert.ok(Math.abs(worldOrigin.x - start.x) < 1e-9);
  assert.ok(Math.abs(worldOrigin.y - start.y) < 1e-9);
  assert.equal(useDesignStore.temporal.getState().pastStates.length, 1);

  CanvasEditingController.undo();
  assert.equal(Object.keys(useDesignStore.getState().currentDesign.layers).length, 1);
  CanvasEditingController.redo();
  assert.equal(
    Object.values(useDesignStore.getState().currentDesign.layers).find(
      (layer) => layer.layerId !== "frame",
    ).parentLayerId,
    "frame",
  );
});

test("UC-9 drawing into Auto layout inserts at the pointer's flow position", () => {
  const base = rectangleDesign().layers.rect;
  const frame = {
    layerId: "auto-frame",
    pageId: "page-1",
    parentLayerId: null,
    siblingOrder: 0,
    name: "Auto frame",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 20, y: 20, rotationDegrees: 0 },
    kind: "frame",
    size: { width: 300, height: 200 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: {
      kind: "auto",
      direction: "horizontal",
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      gap: 8,
      mainAxisAlignment: "start",
      crossAxisAlignment: "start",
      widthSizing: "fixed",
      heightSizing: "fixed",
    },
  };
  const child = (layerId, siblingOrder) => ({
    ...structuredClone(base),
    layerId,
    pageId: "page-1",
    parentLayerId: "auto-frame",
    siblingOrder,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
    size: { width: 20, height: 10 },
  });
  installDesign({
    ...rectangleDesign(),
    layers: {
      "auto-frame": frame,
      "flow-a": child("flow-a", 0),
      "flow-b": child("flow-b", 1),
    },
  });
  CanvasEditingController.setSelectionReferences([
    { kind: "authored-layer", layerId: "auto-frame" },
  ]);
  const svg = new TestElement({ "data-designflow-canvas": "true" });
  const historySize = useDesignStore.temporal.getState().pastStates.length;

  CanvasEditingController.activateTool("rectangle");
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, svg, 9, 440, 325),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 9, 460, 335),
  );
  const displayedDrawing =
    useEditorUiStore.getState().gesturePreviewProposal.drawing;
  assert.equal(displayedDrawing.parentLayerId, "auto-frame");
  const displayedCandidate = structuredClone(displayedDrawing.candidateDesign);
  const displayedLayerId = displayedDrawing.layerId;
  assert.deepEqual(
    Object.values(displayedCandidate.layers)
      .filter((layer) => layer.parentLayerId === "auto-frame")
      .sort((left, right) => left.siblingOrder - right.siblingOrder)
      .map((layer) => layer.layerId),
    ["flow-a", displayedLayerId, "flow-b"],
  );
  CanvasEditingController.commitValidatedGesture(
    pointerEvent(svg, svg, 9, 460, 335),
  );

  const design = useDesignStore.getState().currentDesign;
  assert.deepEqual(design, displayedCandidate);
  const created = Object.values(design.layers).find(
    (layer) => layer.layerId !== "auto-frame" &&
      layer.layerId !== "flow-a" && layer.layerId !== "flow-b",
  );
  assert.ok(created);
  assert.equal(created.parentLayerId, "auto-frame");
  assert.deepEqual(
    Object.values(design.layers)
      .filter((layer) => layer.parentLayerId === "auto-frame")
      .sort((left, right) => left.siblingOrder - right.siblingOrder)
      .map((layer) => layer.layerId),
    ["flow-a", created.layerId, "flow-b"],
  );
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historySize + 1);
});

test("UC-9 frame resize stays transient until its validated responsive command commits", () => {
  const frame = {
    layerId: "resize-frame",
    pageId: "page-1",
    parentLayerId: null,
    siblingOrder: 0,
    name: "Resize frame",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
    kind: "frame",
    size: { width: 100, height: 80 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: { kind: "free" },
  };
  installDesign({ ...rectangleDesign(), layers: { [frame.layerId]: frame } });
  const svg = new TestElement({ "data-designflow-canvas": "true" });
  const handle = new TestElement({
    "data-frame-resize-handle": frame.layerId,
    "data-layer-id": frame.layerId,
  }, svg);
  const original = useDesignStore.getState().currentDesign;
  const historySize = useDesignStore.temporal.getState().pastStates.length;

  CanvasEditingController.onPointerDown(
    pointerEvent(svg, handle, 10, 500, 380),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 10, 520, 390),
  );
  const displayed = useEditorUiStore.getState().gesturePreviewProposal;
  assert.equal(displayed.valid, true);
  assert.equal(displayed.geometry[frame.layerId].width, 120);
  assert.equal(displayed.geometry[frame.layerId].height, 90);
  assert.equal(useDesignStore.getState().currentDesign, original);
  const displayedCandidate = structuredClone(
    displayed.responsiveLayout.candidateDesign,
  );

  CanvasEditingController.commitValidatedGesture(
    pointerEvent(svg, svg, 10, 520, 390),
  );
  assert.deepEqual(useDesignStore.getState().currentDesign, displayedCandidate);
  assert.deepEqual(
    useDesignStore.getState().currentDesign.layers[frame.layerId].size,
    { width: 120, height: 90 },
  );
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historySize + 1);
  CanvasEditingController.undo();
  assert.deepEqual(
    useDesignStore.getState().currentDesign.layers[frame.layerId].size,
    { width: 100, height: 80 },
  );
});

test("UC-9 marquee selects enclosed visible unlocked layers and preserves Shift selection", () => {
  const shape = rectangleDesign().layers.rect;
  const frame = {
    layerId: "marquee-frame",
    pageId: "page-1",
    parentLayerId: null,
    siblingOrder: 0,
    name: "Container",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 20, y: 20, rotationDegrees: 0 },
    kind: "frame",
    size: { width: 100, height: 80 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: { kind: "free" },
  };
  const child = {
    ...structuredClone(shape),
    layerId: "marquee-child",
    parentLayerId: frame.layerId,
    siblingOrder: 0,
    transform: { x: 5, y: 5, rotationDegrees: 0 },
    size: { width: 20, height: 20 },
  };
  const rectangle = (layerId, siblingOrder, transform, overrides = {}) => ({
    ...structuredClone(shape),
    layerId,
    siblingOrder,
    transform,
    size: { width: 20, height: 20 },
    ...overrides,
  });
  installDesign({
    ...rectangleDesign(),
    layers: {
      [frame.layerId]: frame,
      [child.layerId]: child,
      inside: rectangle("inside", 1, { x: 50, y: 50, rotationDegrees: 0 }),
      locked: rectangle("locked", 2, { x: 60, y: 60, rotationDegrees: 0 }, { locked: true }),
      hidden: rectangle("hidden", 3, { x: 70, y: 70, rotationDegrees: 0 }, { visible: false }),
      partial: rectangle("partial", 4, { x: 125, y: 30, rotationDegrees: 0 }),
      outside: rectangle("outside", 5, { x: 300, y: 20, rotationDegrees: 0 }),
    },
  });
  const svg = new TestElement({ "data-designflow-canvas": "true" });
  const original = useDesignStore.getState().currentDesign;
  const historySize = useDesignStore.temporal.getState().pastStates.length;
  CanvasEditingController.activateTool("select");

  CanvasEditingController.onPointerDown(
    pointerEvent(svg, svg, 11, 410, 310),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 11, 530, 410),
  );
  const proposal = useEditorUiStore.getState().gesturePreviewProposal;
  assert.equal(proposal.valid, true);
  assert.deepEqual(proposal.marquee.selectedLayerIds, [frame.layerId, "inside"]);
  assert.deepEqual(
    proposal.marquee.selection.map((reference) => reference.layerId),
    [frame.layerId, "inside"].filter((layerId) => layerId !== child.layerId),
  );
  assert.equal(useDesignStore.getState().currentDesign, original);
  CanvasEditingController.commitValidatedGesture(
    pointerEvent(svg, svg, 11, 530, 410),
  );
  assert.deepEqual(
    useEditorUiStore.getState().continuity.selection.map((reference) => reference.layerId),
    [frame.layerId, "inside"],
  );
  assert.equal(useDesignStore.getState().currentDesign, original);
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historySize);

  CanvasEditingController.setSelectionReferences([
    { kind: "authored-layer", layerId: "outside" },
  ]);
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, svg, 12, 410, 310, { shiftKey: true }),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 12, 530, 410, { shiftKey: true }),
  );
  CanvasEditingController.commitValidatedGesture(
    pointerEvent(svg, svg, 12, 530, 410, { shiftKey: true }),
  );
  assert.deepEqual(
    useEditorUiStore.getState().continuity.selection.map((reference) => reference.layerId),
    ["outside", frame.layerId, "inside"],
  );

  const selectionBeforeCancel = useEditorUiStore.getState().continuity.selection;
  CanvasEditingController.onPointerDown(
    pointerEvent(svg, svg, 13, 690, 310),
  );
  CanvasEditingController.onPointerMove(
    pointerEvent(svg, svg, 13, 760, 380),
  );
  CanvasEditingController.handleEscape({ key: "Escape", preventDefault() {} });
  assert.deepEqual(
    useEditorUiStore.getState().continuity.selection,
    selectionBeforeCancel,
  );
  assert.equal(useDesignStore.getState().currentDesign, original);
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historySize);
  assert.equal(useEditorUiStore.getState().gesturePreviewProposal, null);
});

test("UC-9 text drafts retain layer identity and commit only when accepted", () => {
  const initial = rectangleDesign();
  const text = {
    ...initial.layers.rect,
    layerId: "text",
    name: "Text",
    kind: "text",
    text: "Before",
    style: {
      family: "sans-serif",
      weight: "regular",
      italic: false,
      fontSize: 16,
      lineHeightPercent: 120,
      letterSpacing: 0,
      horizontalAlignment: "left",
      color: { red: 0, green: 0, blue: 0, alpha: 1 },
    },
  };
  delete text.appearance;
  installDesign({ ...initial, layers: { text } });
  const svg = new TestElement({ "data-designflow-canvas": "true" });
  const historySize = useDesignStore.temporal.getState().pastStates.length;

  CanvasEditingController.editTextContent(text, "Discard this draft");
  CanvasEditingController.handleEscape({ preventDefault() {} });
  assert.equal(useDesignStore.getState().currentDesign.layers.text.text, "Before");
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historySize);

  CanvasEditingController.editTextContent(text, "Committed text");
  CanvasEditingController.commitTextAndContinuePointer(
    pointerEvent(svg, svg, 4, 400, 300),
  );
  assert.equal(useDesignStore.getState().currentDesign.layers.text.layerId, "text");
  assert.equal(useDesignStore.getState().currentDesign.layers.text.text, "Committed text");
  assert.equal(useDesignStore.temporal.getState().pastStates.length, historySize + 1);

  CanvasEditingController.undo();
  assert.equal(useDesignStore.getState().currentDesign.layers.text.text, "Before");
  CanvasEditingController.redo();
  assert.equal(useDesignStore.getState().currentDesign.layers.text.text, "Committed text");
});

test("UC-9 inspector appearance edits preserve authored values and history", () => {
  const initial = rectangleDesign();
  installDesign(initial);

  const gradient = {
    kind: "linear-gradient",
    enabled: true,
    angleDegrees: 0,
    start: { x: 0, y: 0 },
    end: { x: 100, y: 0 },
    stops: [
      {
        positionPercent: 0,
        color: { red: 0.1, green: 0.2, blue: 0.3, alpha: 1 },
      },
      {
        positionPercent: 100,
        color: { red: 0.9, green: 0.8, blue: 0.7, alpha: 1 },
      },
    ],
  };
  let updatedLayer = applyLayerAppearancePatch(initial.layers.rect, {
    fill: gradient,
    stroke: {
      color: { red: 0, green: 0, blue: 0, alpha: 1 },
      width: 2,
      dash: { dashLength: 4, gapLength: 3 },
    },
    shadow: {
      offsetX: 1,
      offsetY: 2,
      blur: 6,
      color: { red: 0, green: 0, blue: 0, alpha: 0.5 },
    },
    cornerRadius: 8,
  });
  updatedLayer = applyAppearanceNumericEdit(
    updatedLayer,
    "appearance.fill.end.y",
    45,
  );
  updatedLayer = applyAppearanceNumericEdit(
    updatedLayer,
    "appearance.fill.stop.1.position",
    85,
  );
  updatedLayer = applyAppearanceColorEdit(
    updatedLayer,
    { kind: "gradient-stop", index: 0 },
    { red: 0.4, green: 0.5, blue: 0.6, alpha: 0.75 },
  );
  updatedLayer = applyAppearanceNumericEdit(
    updatedLayer,
    "appearance.stroke.width",
    3,
  );
  updatedLayer = applyAppearanceNumericEdit(
    updatedLayer,
    "appearance.stroke.dashLength",
    7,
  );
  updatedLayer = applyAppearanceColorEdit(
    updatedLayer,
    { kind: "stroke" },
    { red: 0.2, green: 0.3, blue: 0.4, alpha: 0.9 },
  );
  updatedLayer = applyAppearanceNumericEdit(
    updatedLayer,
    "appearance.shadow.blur",
    10,
  );
  updatedLayer = applyAppearanceColorEdit(
    updatedLayer,
    { kind: "shadow" },
    { red: 0.3, green: 0.2, blue: 0.1, alpha: 0.6 },
  );
  updatedLayer = applyAppearanceNumericEdit(
    updatedLayer,
    "appearance.cornerRadius",
    12,
  );
  const beforeRejectedInput = structuredClone(updatedLayer);
  assert.throws(
    () => applyAppearanceNumericEdit(updatedLayer, "appearance.stroke.width", -1),
    /non-negative/u,
  );
  assert.throws(
    () => applyAppearanceNumericEdit(updatedLayer, "appearance.shadow.blur", -1),
    /non-negative/u,
  );
  assert.deepEqual(updatedLayer, beforeRejectedInput);

  const next = {
    ...initial,
    layers: { rect: updatedLayer },
  };
  useDesignStore.getState().commitValidatedCommand(next);
  const committed = useDesignStore.getState().currentDesign.layers.rect;
  assert.equal(committed.appearance.fill.kind, "linear-gradient");
  assert.deepEqual(committed.appearance.fill.end, { x: 100, y: 45 });
  assert.equal(committed.appearance.fill.angleDegrees, 24.22774531795417);
  assert.equal(committed.appearance.fill.stops[1].positionPercent, 85);
  assert.deepEqual(committed.appearance.fill.stops[0].color, {
    red: 0.4,
    green: 0.5,
    blue: 0.6,
    alpha: 0.75,
  });
  assert.deepEqual(committed.appearance.stroke, {
    color: { red: 0.2, green: 0.3, blue: 0.4, alpha: 0.9 },
    width: 3,
    dash: { dashLength: 7, gapLength: 3 },
  });
  assert.equal(committed.appearance.shadow.blur, 10);
  assert.equal(committed.appearance.cornerRadius, 12);
  assert.equal(
    useDesignStore.getState().getOpenDesignDraftProjection().isDirty,
    true,
  );
  assert.equal(useDesignStore.temporal.getState().pastStates.length, 1);

  useDesignStore.temporal.getState().undo();
  assert.equal(useDesignStore.getState().currentDesign.layers.rect.appearance.fill, null);
  useDesignStore.temporal.getState().redo();
  assert.equal(
    useDesignStore.getState().currentDesign.layers.rect.appearance.stroke.width,
    3,
  );
});

test("UC-9 inspector text style edits preserve layer identity", () => {
  const initial = rectangleDesign();
  const rect = initial.layers.rect;
  const text = {
    ...rect,
    layerId: "text",
    name: "Text",
    siblingOrder: 1,
    kind: "text",
    text: "Canvas text",
    style: {
      family: "sans-serif",
      weight: "regular",
      italic: false,
      fontSize: 16,
      lineHeightPercent: 120,
      letterSpacing: 0,
      horizontalAlignment: "left",
      color: { red: 0, green: 0, blue: 0, alpha: 1 },
    },
  };
  delete text.appearance;
  installDesign({ ...initial, layers: { text } });
  const textLayer = applyAuthoredTextStyleEdit(text, {
    property: "italic",
    value: true,
  });
  const alignedText = applyAuthoredTextStyleEdit(textLayer, {
    property: "horizontalAlignment",
    value: "center",
  });
  const coloredText = applyAppearanceColorEdit(
    alignedText,
    { kind: "text" },
    { red: 0.8, green: 0.1, blue: 0.2, alpha: 0.7 },
  );
  useDesignStore.getState().commitValidatedCommand({
    ...useDesignStore.getState().currentDesign,
    layers: { text: coloredText },
  });
  assert.equal(useDesignStore.getState().currentDesign.layers.text.layerId, "text");
  assert.equal(useDesignStore.getState().currentDesign.layers.text.style.italic, true);
  assert.equal(
    useDesignStore.getState().currentDesign.layers.text.style.horizontalAlignment,
    "center",
  );
  assert.deepEqual(useDesignStore.getState().currentDesign.layers.text.style.color, {
    red: 0.8,
    green: 0.1,
    blue: 0.2,
    alpha: 0.7,
  });
  assert.equal(useDesignStore.temporal.getState().pastStates.length, 1);
  useDesignStore.temporal.getState().undo();
  assert.equal(useDesignStore.getState().currentDesign.layers.text.style.italic, false);
  useDesignStore.temporal.getState().redo();
  assert.equal(useDesignStore.getState().currentDesign.layers.text.style.italic, true);
});
