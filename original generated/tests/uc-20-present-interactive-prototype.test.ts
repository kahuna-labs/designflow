import assert from "node:assert/strict";
import { after, afterEach, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
} from "../apps/web/src/models/design-primitives";
import { PrototypePresentationController } from "../apps/web/src/prototype/prototype-presentation-controller";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition.ts";
import type {
  BrowserEditorContinuityProjection,
  PrototypePlaybackRuntimeProjection,
} from "../apps/web/src/models/runtime-projections.ts";

// These authored pages, layers, actions, and component variants are test-only
// fixtures. Pointer inputs call the real presentation controller and geometry
// hit tester; the setState adapter supplies React's mounted update behavior
// while keeping this test independent of a browser DOM.
const priorWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const priorRequestAnimationFrame = Object.getOwnPropertyDescriptor(
  globalThis,
  "requestAnimationFrame",
);
const priorCancelAnimationFrame = Object.getOwnPropertyDescriptor(
  globalThis,
  "cancelAnimationFrame",
);
let nextAnimationFrameId = 1;
const animationFrames = new Map<number, FrameRequestCallback>();
const controllers = new Set<PrototypePresentationController>();

Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: { innerWidth: 900, innerHeight: 600 },
});
Object.defineProperty(globalThis, "requestAnimationFrame", {
  configurable: true,
  value: (callback: FrameRequestCallback): number => {
    const id = nextAnimationFrameId++;
    animationFrames.set(id, callback);
    return id;
  },
});
Object.defineProperty(globalThis, "cancelAnimationFrame", {
  configurable: true,
  value: (id: number): void => {
    animationFrames.delete(id);
  },
});

interface PresentationStateForTest {
  active: boolean;
  presentationSnapshot: DesignCompositionSnapshot | null;
  startFrameId: string | null;
  runtime: PrototypePlaybackRuntimeProjection | null;
  feedback: string | null;
}

function color(red: number, green: number, blue: number) {
  return { red, green, blue, alpha: 1 };
}

function solid(red: number, green: number, blue: number) {
  return { kind: "solid" as const, enabled: true, color: color(red, green, blue) };
}

function baseLayer(layerId: string, pageId: string, parentLayerId: string | null, siblingOrder: number) {
  return {
    layerId,
    pageId,
    parentLayerId,
    siblingOrder,
    name: layerId,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
  };
}

function frame(layerId: string, pageId: string, siblingOrder: number, width = 320, height = 240) {
  return {
    ...baseLayer(layerId, pageId, null, siblingOrder),
    kind: "frame" as const,
    size: { width, height },
    background: solid(248, 249, 252),
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: true,
    layout: { kind: "free" as const },
  };
}

function rectangle(layerId: string, parentLayerId: string, siblingOrder: number, x: number, y: number, width: number, height: number, fill = solid(20, 128, 74)) {
  return {
    ...baseLayer(layerId, "page-a", parentLayerId, siblingOrder),
    kind: "rectangle" as const,
    transform: { x, y, rotationDegrees: 0 },
    size: { width, height },
    appearance: {
      fill,
      stroke: null,
      shadow: null,
      cornerRadius: 0,
    },
  };
}

function makeDesign(
  navigationAnimation: { kind: "instant" } | { kind: "dissolve"; durationMs: number; easing: "linear" } = { kind: "dissolve", durationMs: 200, easing: "linear" },
): DesignCompositionSnapshot {
  const defRoot = (layerId: string, definitionId: string) => ({
    ...baseLayer(layerId, "page-a", null, 10),
    kind: "component-definition" as const,
    definitionId,
    size: { width: 80, height: 60 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: true,
    layout: { kind: "free" as const },
  });

  const design = {
    pages: [
      { pageId: "page-a", name: "Page A", guides: [] },
      { pageId: "page-b", name: "Page B", guides: [] },
    ],
    layers: {
      "frame-a": frame("frame-a", "page-a", 0),
      "frame-b": frame("frame-b", "page-b", 0),
      overlay: frame("overlay", "page-a", 0, 120, 80),
      "hotspot-nav": rectangle("hotspot-nav", "frame-a", 0, 20, 20, 80, 40),
      "hotspot-overlay": rectangle("hotspot-overlay", "frame-a", 1, 120, 20, 80, 40),
      "variant-instance": {
        ...baseLayer("variant-instance", "page-a", "frame-a", 2),
        transform: { x: 160, y: 120, rotationDegrees: 0 },
        kind: "component-instance" as const,
        component: { kind: "variant-member" as const, familyId: "family", memberId: "member-a" },
        overrides: [],
      },
      "hotspot-back": rectangle("hotspot-back", "frame-b", 0, 20, 20, 80, 40),
      "hotspot-close-overlay": rectangle("hotspot-close-overlay", "overlay", 0, 20, 20, 80, 40),
      "definition-root-a": defRoot("definition-root-a", "definition-a"),
      "definition-root-b": defRoot("definition-root-b", "definition-b"),
      "variant-hit-a": rectangle("variant-hit-a", "definition-root-a", 0, 10, 10, 50, 40),
      "variant-hit-b": rectangle("variant-hit-b", "definition-root-b", 0, 10, 10, 57, 40, solid(180, 40, 40)),
    },
    imageSourceIds: [],
    componentDefinitions: {
      "definition-a": { definitionId: "definition-a", rootLayerId: "definition-root-a" },
      "definition-b": { definitionId: "definition-b", rootLayerId: "definition-root-b" },
    },
    variantFamilies: {
      family: {
        familyId: "family",
        name: "State",
        propertyName: "state",
        memberValues: { "member-a": "A", "member-b": "B" },
        definitionIdsByMemberId: { "member-a": "definition-a", "member-b": "definition-b" },
        defaultMemberId: "member-a",
      },
    },
    prototype: {
      startFrameId: "frame-a",
      interactions: {
        navigate: {
          interactionId: "navigate",
          sourceLayerId: "hotspot-nav",
          action: { kind: "navigate-to" as const, destinationFrameId: "frame-b", animation: navigationAnimation },
        },
        back: {
          interactionId: "back",
          sourceLayerId: "hotspot-back",
          action: { kind: "back" as const, animation: { kind: "instant" as const } },
        },
        openOverlay: {
          interactionId: "open-overlay",
          sourceLayerId: "hotspot-overlay",
          action: {
            kind: "open-overlay" as const,
            destinationFrameId: "overlay",
            position: { kind: "centered" as const },
            dimmingPercent: 35,
            closeOnOutsideClick: true,
            animation: { kind: "instant" as const },
          },
        },
        closeOverlay: {
          interactionId: "close-overlay",
          sourceLayerId: "hotspot-close-overlay",
          action: { kind: "close-overlay" as const, animation: { kind: "instant" as const } },
        },
        changeVariant: {
          interactionId: "change-variant",
          sourceLayerId: "variant-instance",
          action: { kind: "change-variant" as const, memberId: "member-b" },
        },
      },
    },
  };

  return design as unknown as DesignCompositionSnapshot;
}

function launchContext(selection: string[], activePageId = "page-a"): BrowserEditorContinuityProjection {
  return {
    activePageId: activePageId as AuthoredDesignPageIdentity,
    selection: selection.map((layerId) => ({
      kind: "authored-layer" as const,
      layerId: layerId as AuthoredDesignLayerIdentity,
    })),
    activeTool: "select",
    mode: "design",
    view: { center: { x: 18, y: 22 }, zoomPercent: 137 },
    panels: { leftOpen: true, rightOpen: true, leftWidth: 240, rightWidth: 320, leftView: "layers" },
    expandedLayerIds: [],
    grid: { visible: false, spacing: 16 },
    rulersVisible: false,
  };
}

function makeController(onClose?: () => void): PrototypePresentationController {
  const controller = new PrototypePresentationController({ onClose });
  const mutable = controller as unknown as {
    state: Record<string, unknown>;
    props: unknown;
    setState(update: unknown): void;
  };
  mutable.setState = (update) => {
    const patch = typeof update === "function"
      ? Reflect.apply(update, controller, [mutable.state, mutable.props])
      : update;
    Object.assign(mutable.state, patch);
  };
  controllers.add(controller);
  return controller;
}

function stateOf(controller: PrototypePresentationController): PresentationStateForTest {
  return (controller as unknown as { state: PresentationStateForTest }).state;
}

function clickWorldPoint(controller: PrototypePresentationController, x: number, y: number): void {
  const runtime = stateOf(controller).runtime;
  assert.ok(runtime);
  controller.handleScreenPointerUp({
    x: (x - runtime.view.scrollX) * runtime.view.scale,
    y: (y - runtime.view.scrollY) * runtime.view.scale,
  });
}

function runNextAnimationFrame(timestamp: number): void {
  const next = animationFrames.entries().next().value as [number, FrameRequestCallback] | undefined;
  assert.ok(next, "the transition should have a scheduled animation frame");
  animationFrames.delete(next[0]);
  next[1](timestamp);
}

afterEach(() => {
  animationFrames.clear();
  for (const controller of controllers) {
    controller.componentWillUnmount();
  }
  controllers.clear();
});

after(() => {
  if (priorWindow === undefined) {
    Reflect.deleteProperty(globalThis, "window");
  } else {
    Object.defineProperty(globalThis, "window", priorWindow);
  }
  if (priorRequestAnimationFrame === undefined) {
    Reflect.deleteProperty(globalThis, "requestAnimationFrame");
  } else {
    Object.defineProperty(globalThis, "requestAnimationFrame", priorRequestAnimationFrame);
  }
  if (priorCancelAnimationFrame === undefined) {
    Reflect.deleteProperty(globalThis, "cancelAnimationFrame");
  } else {
    Object.defineProperty(globalThis, "cancelAnimationFrame", priorCancelAnimationFrame);
  }
});

test("presentation launches the selected authored frame and renders it with usable controls", () => {
  const design = makeDesign({ kind: "instant" });
  const context = launchContext(["frame-b"], "page-b");
  const controller = makeController();

  assert.equal(controller.launch(design, context), true);
  assert.equal(stateOf(controller).active, true);
  assert.equal(stateOf(controller).startFrameId, "frame-b");
  assert.equal(stateOf(controller).runtime?.view.scale, 2.5);

  const markup = renderToStaticMarkup(controller.render() as ReactElement);
  assert.match(markup, /aria-label="Prototype presentation screen"/);
  assert.match(markup, /data-start-frame-id="frame-b"/);
  assert.match(markup, /width="80" height="40"/);
  assert.match(markup, /Prototype presentation controls/);
  assert.match(markup, />Fit</);
  assert.match(markup, />100%</);
  assert.match(markup, />Restart</);
  assert.match(markup, />Close</);
  assert.doesNotMatch(markup, /data-designflow-canvas/);

  controller.handle100Percent();
  assert.equal(stateOf(controller).runtime?.view.scale, 1);
  controller.handleFit({ x: 0, y: 0, width: 320, height: 240 }, { width: 900, height: 600 });
  assert.equal(stateOf(controller).runtime?.view.scale, 2.5);
});

test("hotspots navigate, go back, open and close overlays, and change runtime variants", () => {
  const design = makeDesign();
  const unchangedDesign = structuredClone(design);
  const context = launchContext([]);
  let closeRequested = false;
  const controller = makeController(() => { closeRequested = true; });

  assert.equal(controller.launch(design, context), true);
  clickWorldPoint(controller, 35, 35);
  assert.equal(stateOf(controller).runtime?.transition.state, "active");
  runNextAnimationFrame(1000);
  runNextAnimationFrame(1100);
  const transition = stateOf(controller).runtime?.transition;
  assert.equal(transition?.state, "active");
  assert.equal(transition?.state === "active" ? transition.progress : -1, 0.5);
  runNextAnimationFrame(1200);
  assert.equal(stateOf(controller).runtime?.currentFrameId, "frame-b");
  assert.deepEqual(stateOf(controller).runtime?.navigationHistory, ["frame-a"]);

  clickWorldPoint(controller, 35, 35);
  assert.equal(stateOf(controller).runtime?.currentFrameId, "frame-a");
  assert.deepEqual(stateOf(controller).runtime?.navigationHistory, []);

  clickWorldPoint(controller, 135, 35);
  assert.equal(stateOf(controller).runtime?.overlayFrameId, "overlay");
  controller.handle_escape();
  assert.equal(stateOf(controller).active, true);
  assert.equal(stateOf(controller).runtime?.overlayFrameId, null);

  clickWorldPoint(controller, 135, 35);
  assert.equal(stateOf(controller).runtime?.overlayFrameId, "overlay");
  controller.handleOverlayOutsidePointerUp(
    { x: 20, y: 20 },
    { x: 300, y: 200, width: 300, height: 200 },
  );
  assert.equal(stateOf(controller).runtime?.overlayFrameId, null);

  clickWorldPoint(controller, 135, 35);
  assert.equal(stateOf(controller).runtime?.overlayFrameId, "overlay");
  clickWorldPoint(controller, 160, 120);
  assert.equal(stateOf(controller).runtime?.overlayFrameId, null);

  clickWorldPoint(controller, 185, 145);
  assert.equal(stateOf(controller).runtime?.runtimeVariantByInstanceId["variant-instance"], "member-b");
  assert.match(renderToStaticMarkup(controller.render() as ReactElement), /width="57" height="40"/);

  assert.deepEqual(design, unchangedDesign);
  assert.deepEqual(context, launchContext([]));
  controller.handleRestart();
  assert.equal(stateOf(controller).runtime?.currentFrameId, "frame-a");
  assert.deepEqual(stateOf(controller).runtime?.navigationHistory, []);
  assert.equal(stateOf(controller).runtime?.overlayFrameId, null);
  assert.deepEqual(stateOf(controller).runtime?.runtimeVariantByInstanceId, {});
  controller.handle_escape();
  assert.equal(stateOf(controller).active, false);
  assert.equal(stateOf(controller).presentationSnapshot, null);
  assert.equal(closeRequested, true);
});

test("restart cancels an active transition and no selection uses the configured start frame", () => {
  const design = makeDesign();
  let closeRequested = false;
  const controller = makeController(() => { closeRequested = true; });

  assert.equal(controller.launch(design, launchContext([])), true);
  assert.equal(stateOf(controller).startFrameId, "frame-a");
  clickWorldPoint(controller, 35, 35);
  runNextAnimationFrame(500);
  controller.handleRestart();

  assert.equal(animationFrames.size, 0);
  assert.equal(stateOf(controller).runtime?.currentFrameId, "frame-a");
  assert.equal(stateOf(controller).runtime?.transition.state, "idle");
  assert.deepEqual(stateOf(controller).runtime?.navigationHistory, []);

  clickWorldPoint(controller, 35, 35);
  runNextAnimationFrame(700);
  controller.handleClose();
  assert.equal(animationFrames.size, 0);
  assert.equal(closeRequested, true);
});

test("ineligible explicit selection reports the cause without falling back to the start frame", () => {
  const controller = makeController();

  assert.equal(controller.launch(makeDesign(), launchContext(["hotspot-nav"])), false);
  assert.equal(stateOf(controller).active, false);
  assert.equal(stateOf(controller).startFrameId, null);
  assert.match(stateOf(controller).feedback ?? "", /not an authored frame/);
});
