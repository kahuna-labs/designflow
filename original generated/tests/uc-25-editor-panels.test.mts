import assert from "node:assert/strict";
import test from "node:test";

import {
  EDITOR_PANEL_RESIZE_HANDLE_WIDTH,
  EDITOR_MIN_CANVAS_WIDTH,
  editorPanelLayoutPercentages,
  editorPanelMinimumPercentages,
  panelLayoutWithVisibleAnchor,
  panelsWithLeftView,
} from "../apps/web/src/editor/editor-panel-layout.ts";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
} from "../apps/web/src/models/design-primitives.ts";
import { useDesignStore } from "../apps/web/src/state/useDesignStore.ts";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore.ts";

// EditorContinuity's module also imports the shared text rules, which load the
// browser's bundled FontFace resources at module initialization. This Node-only
// fixture supplies that unrelated browser API boundary; all panel state and
// continuity operations below run against the real application store/classes.
Object.defineProperty(globalThis, "FontFace", {
  configurable: true,
  value: class {
    async load(): Promise<this> {
      return this;
    }
  },
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    fonts: { add: () => undefined },
    createElement: () => ({ setAttribute: () => undefined }),
    querySelector: () => null,
  },
});

const { EditorContinuity } = await import(
  "../apps/web/src/editor/editor-continuity.ts"
);

// The 1440 × 900 measurements are the documented acceptance reference. The
// in-memory editor context below is test data; no server or saved document is
// needed to exercise these real layout and continuity helpers.
const defaultPanels = {
  leftOpen: true,
  rightOpen: true,
  leftWidth: 240,
  rightWidth: 320,
  leftView: "layers" as const,
};

function panelPixels(sizes: number[], containerWidth: number): number[] {
  const availableWidth =
    containerWidth - EDITOR_PANEL_RESIZE_HANDLE_WIDTH * 2;
  return sizes.map((size) => (size / 100) * availableWidth);
}

test("reference layout keeps both panels open and at least 700px for canvas", () => {
  const sizes = editorPanelLayoutPercentages(defaultPanels, 1440);
  const [left, canvas, right] = panelPixels(sizes, 1440);
  const minimums = editorPanelMinimumPercentages(1440);
  const minimumCanvasWidth = panelPixels([minimums.canvas], 1440)[0];

  assert.ok(Math.abs(left! - 240) < 0.01);
  assert.ok(canvas! >= EDITOR_MIN_CANVAS_WIDTH);
  assert.ok(Math.abs(right! - 320) < 0.01);
  assert.ok(minimumCanvasWidth! >= EDITOR_MIN_CANVAS_WIDTH);
  assert.ok(minimums.left + minimums.canvas + minimums.right <= 100);
});

test("oversized restored panels are constrained to preserve the canvas minimum", () => {
  const sizes = editorPanelLayoutPercentages(
    { ...defaultPanels, leftWidth: 900, rightWidth: 900 },
    1440,
  );
  const [left, canvas, right] = panelPixels(sizes, 1440);

  assert.ok(canvas! >= EDITOR_MIN_CANVAS_WIDTH);
  assert.ok(left! > 0);
  assert.ok(right! > 0);
  assert.ok(left! + canvas! + right! <= 1430.01);
});

test("panel collapse and view helpers preserve their stored widths", () => {
  const collapsed = { ...defaultPanels, leftOpen: false };
  const collapsedSizes = editorPanelLayoutPercentages(collapsed, 1440);
  const restoredSizes = editorPanelLayoutPercentages(
    collapsed,
    1440,
    true,
  );
  const componentView = panelsWithLeftView(defaultPanels, "components");

  assert.equal(collapsedSizes[0], 0);
  assert.ok(restoredSizes[0] > 0);
  assert.equal(collapsed.leftWidth, 240);
  assert.deepEqual(componentView, { ...defaultPanels, leftView: "components" });
});

test("EditorContinuity keeps page, selection, view and hierarchy through panel changes", () => {
  const context = {
    activePageId: "page-current" as AuthoredDesignPageIdentity,
    selection: [
      {
        kind: "authored-layer" as const,
        layerId: "layer-current" as AuthoredDesignLayerIdentity,
      },
    ],
    activeTool: "select" as const,
    mode: "design" as const,
    view: { center: { x: 14, y: 22 }, zoomPercent: 125 },
    panels: defaultPanels,
    expandedLayerIds: ["layer-parent" as AuthoredDesignLayerIdentity],
    grid: { visible: true, spacing: 8 },
    rulersVisible: false,
  };
  const next = panelLayoutWithVisibleAnchor(
    context,
    { ...defaultPanels, leftOpen: false, leftWidth: 275 },
    { x: 14, y: 22 },
  );

  assert.equal(next.activePageId, context.activePageId);
  assert.deepEqual(next.selection, context.selection);
  assert.deepEqual(next.expandedLayerIds, context.expandedLayerIds);
  assert.deepEqual(next.view.center, context.view.center);
  assert.equal(next.view.zoomPercent, context.view.zoomPercent);

  const store = useEditorUiStore;
  const originalContinuity = store.getState().continuity;
  const originalDesign = useDesignStore.getState().currentDesign;
  store.setState({ continuity: { ...originalContinuity, ...context } });

  try {
    const continuity = new EditorContinuity();
    continuity.setPanelLayout(
      { ...defaultPanels, leftOpen: false, leftWidth: 275 },
      context.view.center,
    );
    continuity.setPanelCollapsed("left", true);
    continuity.setPanelCollapsed("left", false);
    continuity.setLeftPanelView("components");
    continuity.setLeftPanelView("layers");

    const result = store.getState().continuity;
    assert.equal(result.activePageId, context.activePageId);
    assert.deepEqual(result.selection, context.selection);
    assert.deepEqual(result.expandedLayerIds, context.expandedLayerIds);
    assert.deepEqual(result.view, context.view);
    assert.equal(result.panels.leftWidth, 275);
    assert.equal(result.panels.leftOpen, true);
    assert.equal(result.panels.leftView, "layers");
    assert.equal(useDesignStore.getState().currentDesign, originalDesign);
  } finally {
    store.setState({ continuity: originalContinuity });
  }
});
