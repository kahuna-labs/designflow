import assert from "node:assert/strict";
import test from "node:test";

import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
} from "../apps/web/src/models/design-primitives";
import type { AuthoredFrameLayer } from "../apps/web/src/models/authored-design";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";

const pageId = "page-uc21" as AuthoredDesignPageIdentity;
const parentId = "parent-uc21" as AuthoredDesignLayerIdentity;
const childId = "child-uc21" as AuthoredDesignLayerIdentity;

function fixture(): DesignCompositionSnapshot {
  return {
    pages: [{ pageId, name: "Page 1", guides: [] }],
    layers: {
      [parentId]: {
        kind: "frame",
        layerId: parentId,
        pageId,
        parentLayerId: null,
        siblingOrder: 0,
        name: "Phone",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 20, y: 20, rotationDegrees: 0 },
        size: { width: 360, height: 640 },
        background: null,
        stroke: null,
        shadow: null,
        cornerRadius: 0,
        clipContent: false,
        layout: {
          kind: "auto",
          direction: "vertical",
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          gap: 0,
          mainAxisAlignment: "start",
          crossAxisAlignment: "start",
          widthSizing: "fixed",
          heightSizing: "fixed",
        },
      },
      [childId]: {
        kind: "frame",
        layerId: childId,
        pageId,
        parentLayerId: parentId,
        siblingOrder: 0,
        name: "Fill child",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 0, y: 0, rotationDegrees: 0 },
        size: { width: 360, height: 120 },
        background: null,
        stroke: null,
        shadow: null,
        cornerRadius: 0,
        clipContent: false,
        layout: { kind: "free" },
        responsiveRules: { flowSizing: { width: "fill", height: "fixed" } },
      },
    },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  };
}

function childFrame(
  layerId: AuthoredDesignLayerIdentity,
  siblingOrder: number,
  size: { width: number; height: number },
  options: {
    visible?: boolean;
    locked?: boolean;
    flowSizing?: { width: "fixed" | "hug" | "fill"; height: "fixed" | "hug" | "fill" };
  } = {},
): AuthoredFrameLayer {
  return {
    kind: "frame",
    layerId,
    pageId,
    parentLayerId: parentId,
    siblingOrder,
    name: layerId,
    visible: options.visible ?? true,
    locked: options.locked ?? false,
    opacityPercent: 100,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
    size,
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: { kind: "free" },
    ...(options.flowSizing === undefined
      ? {}
      : { responsiveRules: { flowSizing: options.flowSizing } }),
  };
}

test("responsive layout resize and sizing changes resolve atomically", async () => {
  // The imported shared text rules load bundled fonts at module startup. These
  // browser API shims are test setup only; no text is in this fixture, and the
  // real responsive processor and its geometry calculations run below.
  const originalFontFace = Object.getOwnPropertyDescriptor(globalThis, "FontFace");
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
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
    value: { fonts: { add: () => undefined } },
  });

  try {
    const [{ ResponsiveLayoutProcessor }, { bundledTextFontsReady }] =
      await Promise.all([
        import("../packages/design-core/layout/responsive-layout-processor"),
        import("../packages/design-core/text/shared-text-layout-rules"),
      ]);
    await bundledTextFontsReady;

    const design = fixture();
    const processor = new ResponsiveLayoutProcessor(undefined, design);
    const result = processor.resolvePlacementProposal({
    frameId: childId,
    size: { width: 240, height: 120 },
    fixedAxes: ["width"],
    });

    assert.equal(result.accepted, true, result.reason);
    const command = result.resolvedProposal;
    assert.ok(command);
    assert.equal(command.resolvedGeometry[childId]?.width, 240);
    assert.equal(
      command.design.layers[childId]?.responsiveRules?.flowSizing?.width,
      "fixed",
    );
    assert.equal(
      design.layers[childId]?.responsiveRules?.flowSizing?.width,
      "fill",
      "Preview calculation must not mutate the authored base design.",
    );

    const flowSizingEdit = new ResponsiveLayoutProcessor(
      undefined,
      design,
    ).resolvePropertyCommand({
      kind: "flow-sizing",
      layerId: childId,
      axis: "width",
      sizing: "hug",
    });
    assert.equal(flowSizingEdit.accepted, true, flowSizingEdit.reason);
    assert.equal(
      flowSizingEdit.command?.design.layers[childId]?.responsiveRules?.flowSizing?.width,
      "hug",
      "The inspector's sizing command must produce a complete responsive command.",
    );
    assert.equal(design.layers[childId]?.responsiveRules?.flowSizing?.width, "fill");

    const settingsDesign = fixture();
    const settingsChild = settingsDesign.layers[childId];
    assert.equal(settingsChild?.kind, "frame");
    if (settingsChild?.kind === "frame") {
      settingsChild.size = { width: 120, height: 80 };
      settingsChild.responsiveRules = {
        flowSizing: { width: "fixed", height: "fixed" },
      };
    }
    const settingsChildId = "settings-child-uc21" as AuthoredDesignLayerIdentity;
    settingsDesign.layers[settingsChildId] = childFrame(
      settingsChildId,
      1,
      { width: 80, height: 40 },
      { flowSizing: { width: "fixed", height: "fixed" } },
    );
    const settingsResult = new ResponsiveLayoutProcessor(
      undefined,
      settingsDesign,
    ).resolveLayoutSettings(parentId, {
      direction: "horizontal",
      padding: { top: 12, right: 10, bottom: 14, left: 10 },
      gap: 8,
      mainAxisAlignment: "center",
      crossAxisAlignment: "end",
    });
    assert.equal(settingsResult.accepted, true, settingsResult.reason);
    assert.equal(
      settingsResult.command?.resolvedGeometry[childId]?.x,
      76,
      "Direction, padding, gap, and main-axis alignment must resolve together.",
    );
    assert.equal(settingsResult.command?.resolvedGeometry[childId]?.y, 546);
    assert.equal(settingsResult.command?.resolvedGeometry[settingsChildId]?.x, 204);
    assert.equal(settingsResult.command?.resolvedGeometry[settingsChildId]?.y, 586);
    const authoredSettingsFrame = settingsDesign.layers[parentId];
    assert.equal(
      authoredSettingsFrame?.kind === "frame" && authoredSettingsFrame.layout.kind === "auto"
        ? authoredSettingsFrame.layout.direction
        : undefined,
      "vertical",
      "A layout preview command must not mutate its authored frame.",
    );

    const cycleDesign = fixture();
    const cycleParent = cycleDesign.layers[parentId];
    const cycleChild = cycleDesign.layers[childId];
    assert.equal(cycleParent?.kind, "frame");
    assert.equal(cycleChild?.kind, "frame");
    if (cycleParent?.kind === "frame" && cycleChild?.kind === "frame") {
      if (cycleParent.layout.kind === "auto") {
        cycleParent.layout = { ...cycleParent.layout, widthSizing: "hug" };
      }
      cycleChild.responsiveRules = {
        flowSizing: { width: "fixed", height: "fixed" },
      };
    }
    const cycleResult = new ResponsiveLayoutProcessor(
      undefined,
      cycleDesign,
    ).resolveFlowSizingChange(childId, "width", "fill");
    assert.equal(cycleResult.accepted, false);
    assert.match(cycleResult.reason ?? "", /Hug\/Fill sizing dependency cycle/u);
    assert.equal(
      cycleDesign.layers[childId]?.responsiveRules?.flowSizing?.width,
      "fixed",
      "A rejected cycle must leave the authored sizing unchanged.",
    );

    const hugDesign = fixture();
    const hugParent = hugDesign.layers[parentId];
    const hugChild = hugDesign.layers[childId];
    assert.equal(hugParent?.kind, "frame");
    assert.equal(hugChild?.kind, "frame");
    if (hugParent?.kind === "frame" && hugChild?.kind === "frame") {
      if (hugParent.layout.kind === "auto") {
        hugParent.layout = { ...hugParent.layout, widthSizing: "hug" };
      }
      hugChild.responsiveRules = {
        flowSizing: { width: "fixed", height: "fixed" },
      };
    }
    const hugResize = new ResponsiveLayoutProcessor(
      undefined,
      hugDesign,
    ).resolvePlacementProposal({
      frameId: parentId,
      size: { width: 300, height: 640 },
      fixedAxes: ["width"],
    });
    assert.equal(hugResize.accepted, true, hugResize.reason);
    assert.equal(hugResize.resolvedProposal?.design.layers[parentId]?.kind, "frame");
    const resizedHugParent = hugResize.resolvedProposal?.design.layers[parentId];
    assert.equal(
      resizedHugParent?.kind === "frame" && resizedHugParent.layout.kind === "auto"
        ? resizedHugParent.layout.widthSizing
        : undefined,
      "fixed",
      "The resize proposal must show a pending Hug-to-Fixed container change.",
    );
    assert.equal(
      hugDesign.layers[parentId]?.kind === "frame" &&
        hugDesign.layers[parentId].layout.kind === "auto"
        ? hugDesign.layers[parentId].layout.widthSizing
        : undefined,
      "hug",
      "Preview calculation must not commit the pending Hug-to-Fixed change.",
    );

    const constraintEditDesign = fixture();
    const constraintEditParent = constraintEditDesign.layers[parentId];
    const constraintEditChild = constraintEditDesign.layers[childId];
    assert.equal(constraintEditParent?.kind, "frame");
    assert.equal(constraintEditChild?.kind, "frame");
    if (
      constraintEditParent?.kind === "frame" &&
      constraintEditChild?.kind === "frame"
    ) {
      constraintEditParent.layout = { kind: "free" };
      constraintEditChild.responsiveRules = {
        constraints: { horizontal: "left", vertical: "top" },
      };
    }
    const constraintEdit = new ResponsiveLayoutProcessor(
      undefined,
      constraintEditDesign,
    ).resolveConstraintChange(childId, "horizontal", "stretch");
    assert.equal(constraintEdit.accepted, true, constraintEdit.reason);
    assert.equal(
      constraintEdit.command?.design.layers[childId]?.responsiveRules?.constraints?.horizontal,
      "stretch",
    );
    assert.equal(
      constraintEditDesign.layers[childId]?.responsiveRules?.constraints?.horizontal,
      "left",
      "A responsive constraint proposal must not mutate the authored base design.",
    );

    const constraintDesign = fixture();
    const constraintParent = constraintDesign.layers[parentId];
    const constrainedChild = constraintDesign.layers[childId];
    assert.equal(constraintParent?.kind, "frame");
    assert.equal(constrainedChild?.kind, "frame");
    if (constraintParent?.kind === "frame" && constrainedChild?.kind === "frame") {
      constraintParent.layout = { kind: "free" };
      constrainedChild.size = { width: 120, height: 80 };
      constrainedChild.responsiveRules = {
        constraints: { horizontal: "stretch", vertical: "top" },
      };
    }
    const constrainedResize = new ResponsiveLayoutProcessor(
      undefined,
      constraintDesign,
    ).resolvePlacementProposal({
      frameId: parentId,
      size: { width: 480, height: 640 },
      fixedAxes: ["width"],
    });
    assert.equal(constrainedResize.accepted, true, constrainedResize.reason);
    assert.equal(constrainedResize.resolvedProposal?.resolvedGeometry[childId]?.width, 240);
    assert.equal(constraintDesign.layers[childId]?.kind, "frame");
    const constrainedBase = constraintDesign.layers[childId];
    assert.equal(
      constrainedBase?.kind === "frame" ? constrainedBase.size.width : undefined,
      120,
      "Responsive resize preview must not mutate the authored child dimensions.",
    );

    const flowDesign = fixture();
    const flowParent = flowDesign.layers[parentId];
    const flowChild = flowDesign.layers[childId];
    assert.equal(flowParent?.kind, "frame");
    assert.equal(flowChild?.kind, "frame");
    if (flowParent?.kind === "frame" && flowChild?.kind === "frame") {
      if (flowParent.layout.kind === "auto") {
        flowParent.layout = {
          ...flowParent.layout,
          direction: "vertical",
          heightSizing: "fixed",
        };
      }
      flowParent.size.height = 640;
      flowChild.responsiveRules = {
        flowSizing: { width: "fixed", height: "fill" },
      };
    }
    const lockedChildId = "locked-uc21" as AuthoredDesignLayerIdentity;
    const hiddenChildId = "hidden-uc21" as AuthoredDesignLayerIdentity;
    flowDesign.layers[lockedChildId] = childFrame(
      lockedChildId,
      1,
      { width: 360, height: 100 },
      { locked: true, flowSizing: { width: "fixed", height: "fixed" } },
    );
    flowDesign.layers[hiddenChildId] = childFrame(
      hiddenChildId,
      2,
      { width: 360, height: 500 },
      { visible: false, flowSizing: { width: "fixed", height: "fixed" } },
    );
    const flowGeometry = new ResponsiveLayoutProcessor(undefined, flowDesign)
      .resolvePreview({ snapshot: flowDesign }).geometry;
    assert.equal(flowGeometry[childId]?.height, 540);
    assert.equal(flowGeometry[lockedChildId]?.y, 540);
    assert.equal(
      flowGeometry[hiddenChildId]?.height,
      500,
      "Hidden layers retain geometry while remaining outside visible flow allocation.",
    );
    const reorderedFlow = new ResponsiveLayoutProcessor(
      undefined,
      flowDesign,
    ).resolveDropLayout(
      { parentLayerId: parentId, insertionIndex: 1 },
      [childId],
    );
    assert.equal(reorderedFlow.accepted, true);
    if (reorderedFlow.accepted) {
      assert.equal(reorderedFlow.geometry[lockedChildId]?.y, 0);
      assert.equal(
        reorderedFlow.geometry[childId]?.y,
        100,
        "The indicated insertion position must resolve the moved Fill child and surrounding flow immediately.",
      );
    }
    assert.equal(
      flowDesign.layers[childId]?.siblingOrder,
      0,
      "An insertion preview must not mutate authored layer order.",
    );

    if (flowParent?.kind === "frame") {
      flowParent.size.height = 100;
    }
    assert.throws(
      () => new ResponsiveLayoutProcessor(undefined, flowDesign)
        .resolvePreview({ snapshot: flowDesign }),
      /nonpositive Fill child size/u,
      "A Fill allocation without positive space must be rejected.",
    );

    const disableDesign = fixture();
    const disabled = new ResponsiveLayoutProcessor(
      undefined,
      disableDesign,
    ).setAutoLayoutEnabled(parentId, false);
    assert.equal(disabled.accepted, true, disabled.reason);
    const disabledParent = disabled.command?.design.layers[parentId];
    const disabledChild = disabled.command?.design.layers[childId];
    assert.equal(disabledParent?.kind, "frame");
    assert.deepEqual(
      disabledParent?.kind === "frame" ? disabledParent.layout : undefined,
      { kind: "free" },
    );
    assert.equal(
      disabledChild?.responsiveRules?.flowSizing?.width,
      "fixed",
      "Disabling Auto layout must materialize flow sizing as Fixed.",
    );
  } finally {
    if (originalFontFace === undefined) {
      Reflect.deleteProperty(globalThis, "FontFace");
    } else {
      Object.defineProperty(globalThis, "FontFace", originalFontFace);
    }
    if (originalDocument === undefined) {
      Reflect.deleteProperty(globalThis, "document");
    } else {
      Object.defineProperty(globalThis, "document", originalDocument);
    }
  }
});
