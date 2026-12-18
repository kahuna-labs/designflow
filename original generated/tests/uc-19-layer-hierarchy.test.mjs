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

// Test-only setup hydrates the real client store with a small local fixture;
// UC-19 edits stay in that unsaved draft and do not require persisted fixtures.
let vite;
let LayerHierarchyProcessor;
let getLayerHierarchyControlAvailability;
let useDesignStore;
let useEditorUiStore;
let CanvasEditingController;

before(async () => {
  // The client text module eagerly registers bundled fonts at import time.
  // This test has no text layers, so these browser API shims only let Node load
  // the client modules. The frame shim settles controller callbacks; hierarchy
  // and geometry behavior remains real.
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
    createElement() { return { setAttribute() {} }; },
  };
  globalThis.requestAnimationFrame ??= (callback) => {
    callback(0);
    return 1;
  };

  vite = await createServer({
    configFile: path.join(webRoot, "vite.config.ts"),
    appType: "custom",
    logLevel: "error",
    resolve: {
      alias: [
        { find: "paper", replacement: paperInteropPath },
        { find: "react-router-dom", replacement: routerInteropPath },
      ],
    },
    server: { middlewareMode: true, ws: false },
    ssr: { noExternal: ["paper"] },
  });

  ({ LayerHierarchyProcessor } = await vite.ssrLoadModule(
    "/src/editor/hierarchy/layer-hierarchy-processor.ts",
  ));
  ({ getLayerHierarchyControlAvailability } = await vite.ssrLoadModule(
    "/src/editor/hierarchy/layer-hierarchy-control-availability.ts",
  ));
  ({ useDesignStore } = await vite.ssrLoadModule(
    "/src/state/useDesignStore.ts",
  ));
  ({ useEditorUiStore } = await vite.ssrLoadModule(
    "/src/state/useEditorUiStore.ts",
  ));
  ({ CanvasEditingController } = await vite.ssrLoadModule(
    "/src/editor/canvas/CanvasEditingController.tsx",
  ));
});

after(async () => {
  await vite?.close();
});

function layerBase(layerId, siblingOrder, x, y, parentLayerId = null) {
  return {
    layerId,
    pageId: "page-1",
    parentLayerId,
    siblingOrder,
    name: layerId,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x, y, rotationDegrees: 0 },
  };
}

function rectangle(layerId, siblingOrder, x, y, parentLayerId = null) {
  return {
    ...layerBase(layerId, siblingOrder, x, y, parentLayerId),
    kind: "rectangle",
    size: { width: 20, height: 10 },
    appearance: { fill: null, stroke: null, shadow: null },
  };
}

function frame(layerId, siblingOrder, x, y, parentLayerId = null, layout = { kind: "free" }) {
  return {
    ...layerBase(layerId, siblingOrder, x, y, parentLayerId),
    kind: "frame",
    size: { width: 300, height: 200 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout,
  };
}

function designFixture() {
  return {
    pages: [{ pageId: "page-1", name: "Page 1", guides: [] }],
    // Test-only groups have children so responsive bounds are well-defined.
    layers: {
      a: rectangle("a", 0, 40, 30),
      b: rectangle("b", 1, 90, 55),
      c: rectangle("c", 2, 150, 80),
      frame: frame("frame", 3, 100, 70),
      nested: frame("nested", 0, 12, 9, "frame"),
      auto: frame("auto", 4, 500, 300, null, {
        kind: "auto",
        direction: "horizontal",
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        gap: 8,
        mainAxisAlignment: "start",
        crossAxisAlignment: "start",
        widthSizing: "fixed",
        heightSizing: "fixed",
      }),
      flowA: rectangle("flowA", 0, 0, 0, "auto"),
      flowB: rectangle("flowB", 1, 0, 0, "auto"),
      freeGroup: {
        ...layerBase("freeGroup", 5, 0, 0),
        kind: "group",
      },
      freeGroupChild: rectangle("freeGroupChild", 0, 4, 6, "freeGroup"),
      flowGroup: {
        ...layerBase("flowGroup", 2, 0, 0, "auto"),
        kind: "group",
      },
      flowGroupChild: rectangle("flowGroupChild", 0, 0, 0, "flowGroup"),
    },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: {
      startFrameId: "frame",
      interactions: {
        interaction: {
          interactionId: "interaction",
          sourceLayerId: "frame",
          trigger: "click",
          action: {
            kind: "navigate-to",
            destinationFrameId: "auto",
            animation: { kind: "instant" },
          },
        },
      },
    },
  };
}

function installDesign(design = designFixture()) {
  useDesignStore.getState().hydrateSavedDocument({
    documentId: "document-1",
    revisionId: "revision-1",
    name: "UC-19 hierarchy fixture",
    design,
  });
  return design;
}

function commit(result) {
  assert.equal(result.accepted, true, result.reason);
  assert.ok(result.command, "an accepted authored edit returns its complete command");
  useDesignStore.getState().commitValidatedCommand(result.command);
}

function worldPosition(design, layerId) {
  let layer = Object.values(design.layers).find(
    (candidate) => candidate.layerId === layerId,
  );
  assert.ok(layer);
  let x = 0;
  let y = 0;

  while (layer !== undefined) {
    x += layer.transform.x;
    y += layer.transform.y;
    layer = layer.parentLayerId === null
      ? undefined
      : Object.values(design.layers).find(
          (candidate) => candidate.layerId === layer.parentLayerId,
        );
  }

  return { x, y };
}

test("UC-19 hierarchy controls expose the operations permitted by the selection", () => {
  const design = designFixture();

  assert.equal(
    getLayerHierarchyControlAvailability(design, ["a", "b"]).group,
    true,
  );
  assert.equal(
    getLayerHierarchyControlAvailability(design, ["flowA", "flowB"]).group,
    false,
    "Group is not offered for children managed by auto layout",
  );
  assert.equal(
    getLayerHierarchyControlAvailability(design, ["flowGroup"]).ungroup,
    false,
    "Ungroup is not offered for a group managed by auto layout",
  );
  assert.equal(
    getLayerHierarchyControlAvailability(design, ["freeGroup"]).ungroup,
    true,
  );

  const twoSelected = getLayerHierarchyControlAvailability(design, ["a", "b"]);
  assert.equal(twoSelected.align, true);
  assert.equal(twoSelected.distribute, false);
  assert.equal(twoSelected.stack, true);

  const threeSelected = getLayerHierarchyControlAvailability(design, ["a", "b", "c"]);
  assert.equal(threeSelected.distribute, true);
});

test("UC-19 canvas hierarchy handlers reconcile group, ungroup, and frame selection", () => {
  installDesign();
  const setSelection = (layerIds) => {
    useEditorUiStore.setState((state) => ({
      continuity: {
        ...state.continuity,
        selection: layerIds.map((layerId) => ({
          kind: "authored-layer",
          layerId,
        })),
      },
    }));
  };

  setSelection(["a", "b"]);
  CanvasEditingController.handleGroupClick(["a", "b"]);
  let design = useDesignStore.getState().currentDesign;
  const groupId = design.layers.a.parentLayerId;
  assert.ok(groupId);
  assert.equal(design.layers.b.parentLayerId, groupId);
  assert.deepEqual(
    useEditorUiStore.getState().continuity.selection.map((item) => item.layerId),
    ["a", "b"],
  );

  setSelection([groupId]);
  CanvasEditingController.handleUngroupClick(groupId);
  design = useDesignStore.getState().currentDesign;
  assert.equal(design.layers[groupId], undefined);
  assert.deepEqual(
    useEditorUiStore.getState().continuity.selection.map((item) => item.layerId),
    ["a", "b"],
  );

  const scrolledLayerIds = [];
  document.querySelectorAll = (selector) => {
    assert.equal(selector, "[data-layer-row]");
    return Object.keys(useDesignStore.getState().currentDesign.layers).map(
      (layerId) => ({
        dataset: { layerRow: layerId },
        scrollIntoView(options) {
          scrolledLayerIds.push({ layerId, options });
        },
      }),
    );
  };

  CanvasEditingController.handleFrameSelectionClick();
  design = useDesignStore.getState().currentDesign;
  const selectedFrameId = useEditorUiStore.getState().continuity.selection[0].layerId;
  assert.equal(design.layers[selectedFrameId].kind, "frame");
  assert.equal(design.layers.a.parentLayerId, selectedFrameId);
  assert.equal(design.layers.b.parentLayerId, selectedFrameId);
  assert.ok(
    useEditorUiStore.getState().continuity.expandedLayerIds.includes(selectedFrameId),
    "framing expands the new parent so its moved children are visible in the tree",
  );
  assert.deepEqual(scrolledLayerIds.at(-1), {
    layerId: "a",
    options: { block: "nearest", inline: "nearest" },
  });
});

test("UC-19 valid reparenting preserves world geometry and invalid cycles do not commit", () => {
  const design = installDesign();
  const originalPosition = worldPosition(design, "a");
  const processor = new LayerHierarchyProcessor();
  const proposal = processor.resolveDropProposal({
    design,
    draggedLayerIds: ["a"],
    destinationParentLayerId: "frame",
    siblingOrder: 0,
  });

  assert.equal(proposal.valid, true);
  const applied = processor.applyGestureDrop(proposal);
  commit(applied);

  let current = useDesignStore.getState().currentDesign;
  assert.equal(current.layers.a.parentLayerId, "frame");
  assert.deepEqual(worldPosition(current, "a"), originalPosition);
  assert.equal(useDesignStore.getState().getOpenDesignDraftProjection().isDirty, true);

  const lockedDesign = structuredClone(current);
  lockedDesign.layers.b.locked = true;
  useDesignStore.getState().commitValidatedCommand(lockedDesign);
  current = useDesignStore.getState().currentDesign;
  const beforeLockedDrop = JSON.stringify(current);
  const lockedProposal = processor.resolveDropProposal({
    design: current,
    draggedLayerIds: ["b"],
    destinationParentLayerId: "frame",
    siblingOrder: 1,
  });
  assert.equal(lockedProposal.valid, false);
  assert.match(lockedProposal.reason, /lock/i);
  assert.equal(processor.applyGestureDrop(lockedProposal).accepted, false);
  assert.equal(JSON.stringify(useDesignStore.getState().currentDesign), beforeLockedDrop);

  const beforeInvalidDrop = JSON.stringify(current);
  const invalidProposal = processor.resolveDropProposal({
    design: current,
    draggedLayerIds: ["frame"],
    destinationParentLayerId: "nested",
    siblingOrder: 0,
  });
  assert.equal(invalidProposal.valid, false);
  assert.match(invalidProposal.reason, /descendant|cycle/i);

  const rejected = processor.applyGestureDrop(invalidProposal);
  assert.equal(rejected.accepted, false);
  assert.equal(JSON.stringify(useDesignStore.getState().currentDesign), beforeInvalidDrop);
});

test("UC-19 reparenting into auto layout returns resolved child geometry", () => {
  const design = installDesign();
  const processor = new LayerHierarchyProcessor();
  const proposal = processor.resolveDropProposal({
    design,
    draggedLayerIds: ["c"],
    destinationParentLayerId: "auto",
    siblingOrder: 2,
  });

  assert.equal(proposal.valid, true, proposal.reason);
  assert.ok(proposal.candidateDesign);
  assert.equal(proposal.candidateDesign.layers.c.parentLayerId, "auto");
  assert.ok(Number.isFinite(proposal.proposedGeometry.c?.x));
  assert.ok(Number.isFinite(proposal.proposedGeometry.c?.y));

  commit(processor.applyGestureDrop(proposal));
  assert.equal(useDesignStore.getState().currentDesign.layers.c.parentLayerId, "auto");
});

test("UC-19 grouping, framing, and ungrouping preserve authored identities and geometry", () => {
  let design = installDesign();
  const originalPrototype = structuredClone(design.prototype);
  const originalPositions = new Map(
    ["a", "b"].map((layerId) => [layerId, worldPosition(design, layerId)]),
  );
  const processor = new LayerHierarchyProcessor();
  const grouped = processor.groupSelectedSiblings(["a", "b"]);
  commit(grouped);

  design = useDesignStore.getState().currentDesign;
  const groupId = design.layers.a.parentLayerId;
  assert.ok(groupId);
  assert.equal(design.layers.b.parentLayerId, groupId);
  for (const layerId of ["a", "b"]) {
    assert.deepEqual(worldPosition(design, layerId), originalPositions.get(layerId));
  }
  assert.deepEqual(design.prototype, originalPrototype);

  const ungrouped = processor.ungroupSelectedGroup(groupId);
  commit(ungrouped);
  design = useDesignStore.getState().currentDesign;
  assert.equal(design.layers[groupId], undefined);
  assert.deepEqual(design.prototype, originalPrototype);
  for (const layerId of ["a", "b"]) {
    assert.equal(design.layers[layerId].parentLayerId, null);
    assert.deepEqual(worldPosition(design, layerId), originalPositions.get(layerId));
  }

  const framed = processor.createFrameAroundSelection(["a", "b"]);
  commit(framed);
  design = useDesignStore.getState().currentDesign;
  assert.equal(design.layers.a.parentLayerId, framed.frameId);
  assert.equal(design.layers.b.parentLayerId, framed.frameId);
  assert.deepEqual(design.prototype, originalPrototype);
  for (const layerId of ["a", "b"]) {
    assert.deepEqual(worldPosition(design, layerId), originalPositions.get(layerId));
  }
});

test("UC-19 alignment, distribution, and stacking controls commit complete edits", () => {
  installDesign();
  const processor = new LayerHierarchyProcessor();

  commit(processor.alignSelectedLayers(["a", "b"], "left"));
  let design = useDesignStore.getState().currentDesign;
  assert.equal(design.layers.a.transform.x, design.layers.b.transform.x);

  commit(processor.distributeSelectedLayers(["a", "b", "c"], "horizontal"));
  design = useDesignStore.getState().currentDesign;
  const ordered = ["a", "b", "c"]
    .map((layerId) => design.layers[layerId])
    .sort((left, right) => left.transform.x - right.transform.x);
  assert.equal(ordered[1].transform.x - (ordered[0].transform.x + 20),
    ordered[2].transform.x - (ordered[1].transform.x + 20));

  commit(processor.bringSelectedSiblingsToFront(["a"]));
  design = useDesignStore.getState().currentDesign;
  const rootLayers = Object.values(design.layers).filter(
    (layer) => layer.parentLayerId === null,
  );
  assert.equal(
    design.layers.a.siblingOrder,
    Math.max(...rootLayers.map((layer) => layer.siblingOrder)),
  );

  commit(processor.sendSelectedSiblingsToBack(["a"]));
  design = useDesignStore.getState().currentDesign;
  assert.equal(design.layers.a.siblingOrder, 0);

  commit(processor.moveSelectedSiblingsForward(["a"]));
  design = useDesignStore.getState().currentDesign;
  assert.equal(design.layers.a.siblingOrder, 1);

  commit(processor.moveSelectedSiblingsBackward(["a"]));
  design = useDesignStore.getState().currentDesign;
  assert.equal(design.layers.a.siblingOrder, 0);
});
