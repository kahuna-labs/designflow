import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  PrototypeConfigurationProcessor,
  type PrototypeConnectionProposal,
} from "../apps/web/src/editor/prototype/prototype-configuration-processor.ts";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  SavedRevisionIdentity,
} from "../apps/web/src/models/design-primitives.ts";
import type { AuthoredFrameLayer } from "../apps/web/src/models/authored-design.ts";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition.ts";
import { useDesignStore } from "../apps/web/src/state/useDesignStore.ts";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore.ts";

const pageA = "page-a" as AuthoredDesignPageIdentity;
const pageB = "page-b" as AuthoredDesignPageIdentity;
const frameA = "frame-a" as AuthoredDesignLayerIdentity;
const frameB = "frame-b" as AuthoredDesignLayerIdentity;
const hotspot = "hotspot" as AuthoredDesignLayerIdentity;
const groupB = "group-b" as AuthoredDesignLayerIdentity;

// These authored records are isolated test fixtures, not required application data.
function makeDesign(): DesignCompositionSnapshot {
  const frame = (
    layerId: AuthoredDesignLayerIdentity,
    pageId: AuthoredDesignPageIdentity,
    siblingOrder: number,
  ): AuthoredFrameLayer => ({
    layerId,
    pageId,
    kind: "frame",
    parentLayerId: null,
    siblingOrder,
    name: layerId,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
    size: { width: 320, height: 240 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: { kind: "free" },
  });

  return {
    pages: [
      { pageId: pageA, name: "Page A", guides: [] },
      { pageId: pageB, name: "Page B", guides: [] },
    ],
    layers: {
      [frameA]: frame(frameA, pageA, 0),
      [frameB]: frame(frameB, pageB, 0),
      [hotspot]: {
        layerId: hotspot,
        pageId: pageA,
        kind: "rectangle",
        parentLayerId: frameA,
        siblingOrder: 0,
        name: "Hotspot",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 20, y: 20, rotationDegrees: 0 },
        size: { width: 80, height: 40 },
        appearance: {
          fill: null,
          stroke: null,
          shadow: null,
          cornerRadius: 0,
        },
      },
    },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  };
}

function connectionProposal(
  processor: PrototypeConfigurationProcessor,
  sourceLayerId: AuthoredDesignLayerIdentity,
  targetFrameId: AuthoredDesignLayerIdentity,
): PrototypeConnectionProposal {
  // The source hotspot is centered at (60, 40), and the target frame is
  // centered at (160, 120); these are the canvas preview positions carried
  // with the validated target when the editor commits a connection.
  return {
    ...processor.validateConnectionTarget(sourceLayerId, targetFrameId),
    sourcePosition: { x: 60, y: 40 },
    targetPosition: { x: 160, y: 120 },
  };
}

function openFixture(
  selectionLayerId: AuthoredDesignLayerIdentity = hotspot,
): void {
  const design = makeDesign();
  useDesignStore.setState({
    documentId: "doc-uc-6" as AuthoredDocumentIdentity,
    documentName: "Prototype fixture",
    acknowledgedRevisionId: "revision-1" as SavedRevisionIdentity,
    acknowledgedDesign: structuredClone(design),
    currentDesign: structuredClone(design),
  });
  useDesignStore.temporal.getState().clear();

  const currentUi = useEditorUiStore.getState();
  useEditorUiStore.setState({
    prototypeSourceLayerId: null,
    prototypeInteractionDraft: null,
    prototypeConnectionProposal: null,
    continuity: {
      ...currentUi.continuity,
      mode: "design",
      activePageId: pageA,
      selection: [{ kind: "authored-layer", layerId: selectionLayerId }],
      selectedPrototypeInteractionId: undefined,
    },
  });
}

afterEach(() => {
  useDesignStore.temporal.getState().clear();
  useDesignStore.setState({
    documentId: null,
    documentName: null,
    acknowledgedRevisionId: null,
    acknowledgedDesign: null,
    currentDesign: null,
  });
  const currentUi = useEditorUiStore.getState();
  useEditorUiStore.setState({
    prototypeSourceLayerId: null,
    prototypeInteractionDraft: null,
    prototypeConnectionProposal: null,
    continuity: {
      ...currentUi.continuity,
      mode: "design",
      selection: [],
      selectedPrototypeInteractionId: undefined,
    },
  });
});

test("prototype entry creates one local click connection to a cross-page frame", () => {
  openFixture();
  const processor = new PrototypeConfigurationProcessor();

  processor.enterPrototypeMode();
  assert.equal(useEditorUiStore.getState().continuity.mode, "prototype");
  assert.equal(useEditorUiStore.getState().prototypeSourceLayerId, hotspot);
  assert.equal(processor.canStartConnection(hotspot), true);

  const proposal = connectionProposal(processor, hotspot, frameB);
  assert.equal(proposal.valid, true);
  assert.equal(proposal.targetFrameId, frameB);
  const ineligibleTarget = processor.validateConnectionTarget(
    hotspot,
    hotspot,
  );
  assert.equal(ineligibleTarget.valid, false);
  assert.deepEqual(
    useDesignStore.getState().getOpenDesignDraftProjection()?.currentDesign
      .prototype.interactions,
    {},
  );

  const result = processor.commitPrototypeConnection(proposal);
  if (result.accepted === false) {
    throw new Error(result.issue.message);
  }
  assert.equal(result.accepted, true);

  const projection = useDesignStore.getState().getOpenDesignDraftProjection();
  assert.ok(projection);
  const connection = projection.currentDesign.prototype.interactions[result.interactionId];
  assert.equal(connection.sourceLayerId, hotspot);
  assert.equal(connection.trigger, "click");
  assert.equal(connection.action.kind, "navigate-to");
  assert.equal(connection.action.destinationFrameId, frameB);
  assert.equal(projection.isDirty, true);
  assert.equal(
    useEditorUiStore.getState().continuity.selectedPrototypeInteractionId,
    result.interactionId,
  );

  const repeated = processor.validateConnectionTarget(hotspot, frameA);
  assert.equal(repeated.valid, false);
  assert.match(repeated.reason ?? "", /already owns/);
  assert.equal(processor.canStartConnection(hotspot), false);
});

test("prototype settings and start-frame designation update authored draft state", () => {
  openFixture();
  const processor = new PrototypeConfigurationProcessor();
  processor.enterPrototypeMode();

  const connection = processor.commitPrototypeConnection(
    connectionProposal(processor, hotspot, frameB),
  );
  if (connection.accepted === false) {
    throw new Error(connection.issue.message);
  }
  assert.equal(connection.accepted, true);

  const overlay = processor.updateInteractionSetting(
    hotspot,
    "action",
    "open-overlay",
  );
  if (overlay.accepted === false) {
    throw new Error(overlay.issue.message);
  }
  assert.equal(overlay.accepted, true);
  const overlayAction = overlay.interaction.action;
  assert.equal(overlayAction.kind, "open-overlay");
  if (overlayAction.kind !== "open-overlay") {
    throw new Error("The overlay setting must create an open-overlay action.");
  }
  assert.equal(overlayAction.position.kind, "centered");
  assert.equal(overlayAction.dimmingPercent, 0);
  assert.equal(overlayAction.closeOnOutsideClick, false);

  const position = processor.updateInteractionSetting(hotspot, "position", {
    kind: "explicit",
    x: 24,
    y: 36,
  });
  if (position.accepted === false) {
    throw new Error(position.issue.message);
  }
  const positionedAction = position.interaction.action;
  assert.equal(positionedAction.kind, "open-overlay");
  if (positionedAction.kind !== "open-overlay") {
    throw new Error("The position setting must retain the open-overlay action.");
  }
  assert.equal(positionedAction.position.kind, "explicit");
  if (positionedAction.position.kind !== "explicit") {
    throw new Error("The explicit overlay position was not retained.");
  }
  assert.equal(positionedAction.position.x, 24);
  assert.equal(positionedAction.position.y, 36);

  const dimming = processor.updateInteractionSetting(
    hotspot,
    "dimmingPercent",
    45,
  );
  if (dimming.accepted === false) {
    throw new Error(dimming.issue.message);
  }
  const dimmedAction = dimming.interaction.action;
  assert.equal(dimmedAction.kind, "open-overlay");
  if (dimmedAction.kind !== "open-overlay") {
    throw new Error("The dimming setting must retain the open-overlay action.");
  }
  assert.equal(dimmedAction.dimmingPercent, 45);

  const outsideClick = processor.updateInteractionSetting(
    hotspot,
    "closeOnOutsideClick",
    true,
  );
  if (outsideClick.accepted === false) {
    throw new Error(outsideClick.issue.message);
  }
  const outsideClickAction = outsideClick.interaction.action;
  assert.equal(outsideClickAction.kind, "open-overlay");
  if (outsideClickAction.kind !== "open-overlay") {
    throw new Error("Outside-click settings must retain the open-overlay action.");
  }
  assert.equal(outsideClickAction.closeOnOutsideClick, true);

  const animation = processor.updateInteractionSetting(hotspot, "animation", {
    kind: "dissolve",
    durationMs: 300,
    easing: "ease-in-out",
  });
  if (animation.accepted === false) {
    throw new Error(animation.issue.message);
  }
  const animatedAction = animation.interaction.action;
  assert.equal(animatedAction.kind, "open-overlay");
  if (animatedAction.kind !== "open-overlay") {
    throw new Error("The animation setting must retain the open-overlay action.");
  }
  assert.equal(animatedAction.animation.kind, "dissolve");
  if (animatedAction.animation.kind !== "dissolve") {
    throw new Error("The dissolve animation was not retained.");
  }
  assert.equal(animatedAction.animation.durationMs, 300);

  const duration = processor.commitInteractionNumericDraft(
    hotspot,
    "durationMs",
    "450",
  );
  if (duration.accepted === false) {
    throw new Error(duration.issue.message);
  }
  const durationAction = duration.interaction.action;
  assert.equal(durationAction.kind, "open-overlay");
  if (durationAction.kind !== "open-overlay") {
    throw new Error("The duration edit must retain the open-overlay action.");
  }
  assert.equal(durationAction.animation.kind, "dissolve");
  if (durationAction.animation.kind !== "dissolve") {
    throw new Error("The duration edit must retain a dissolve animation.");
  }
  assert.equal(durationAction.animation.durationMs, 450);

  const invalidDuration = processor.commitInteractionNumericDraft(
    hotspot,
    "durationMs",
    "99",
  );
  assert.equal(invalidDuration.accepted, false);
  const afterInvalidDuration =
    useDesignStore.getState().getOpenDesignDraftProjection();
  assert.ok(afterInvalidDuration);
  const retained = Object.values(
    afterInvalidDuration.currentDesign.prototype.interactions,
  )[0];
  assert.equal(
    retained.action.kind === "open-overlay"
      ? retained.action.animation.durationMs
      : undefined,
    450,
  );

  const invalidTrigger = processor.updateInteractionSetting(
    hotspot,
    "trigger",
    "tap",
  );
  assert.equal(invalidTrigger.accepted, false);

  const startFrame = processor.setStartFrame(frameB);
  assert.equal(startFrame.accepted, true);
  const current = useDesignStore.getState().getOpenDesignDraftProjection();
  assert.ok(current);
  assert.equal(current.currentDesign.prototype.startFrameId, frameB);
  assert.equal(current.isDirty, true);
});

test("prototype references are cleaned when their frame is deleted or becomes ineligible", () => {
  openFixture();
  const processor = new PrototypeConfigurationProcessor();
  const connection = processor.commitPrototypeConnection(
    connectionProposal(processor, hotspot, frameB),
  );
  if (connection.accepted === false) {
    throw new Error(connection.issue.message);
  }
  assert.equal(connection.accepted, true);
  const startFrame = processor.setStartFrame(frameB);
  assert.equal(startFrame.accepted, true);

  const base = useDesignStore.getState().getOpenDesignDraftProjection();
  assert.ok(base);
  const deleted = structuredClone(base.currentDesign);
  delete deleted.layers[frameB];
  const cleanup = processor.cleanupDeletedReferences(base.currentDesign, deleted);
  if (cleanup.accepted === false) {
    throw new Error(cleanup.issue.message);
  }
  assert.equal(cleanup.accepted, true);
  assert.equal(cleanup.command.prototype.startFrameId, null);
  assert.deepEqual(cleanup.command.prototype.interactions, {});

  const deletedSource = structuredClone(base.currentDesign);
  delete deletedSource.layers[hotspot];
  const sourceCleanup = processor.cleanupDeletedReferences(
    base.currentDesign,
    deletedSource,
  );
  if (sourceCleanup.accepted === false) {
    throw new Error(sourceCleanup.issue.message);
  }
  assert.equal(sourceCleanup.accepted, true);
  assert.deepEqual(sourceCleanup.command.prototype.interactions, {});

  const ineligibleSource = structuredClone(base.currentDesign);
  ineligibleSource.layers[hotspot].parentLayerId = null;
  const sourceReconciliation =
    processor.reconcileEligibilityAfterHierarchyChange(ineligibleSource);
  assert.deepEqual(sourceReconciliation.prototype.interactions, {});

  const nested = structuredClone(base.currentDesign);
  nested.layers["group-b"] = {
    layerId: groupB,
    pageId: pageB,
    kind: "group",
    parentLayerId: null,
    siblingOrder: 1,
    name: "Group",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
  };
  nested.layers[frameB].parentLayerId = groupB;
  const reconciled = processor.reconcileEligibilityAfterHierarchyChange(nested);
  assert.equal(reconciled.prototype.startFrameId, null);
  assert.deepEqual(reconciled.prototype.interactions, {});
});
