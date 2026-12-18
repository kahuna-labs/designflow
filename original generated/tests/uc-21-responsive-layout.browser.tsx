import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  SavedRevisionIdentity,
} from "../apps/web/src/models/design-primitives";
import type { AuthoredTextLayer } from "../apps/web/src/models/authored-design";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";

declare global {
  interface Window {
    __uc21?: {
      resizePoint: { x: number; y: number };
      hitDebug(): { point: { x: number; y: number }; target: string; rect: string };
      hitsResizeHandle(): boolean;
      previewReady(): boolean;
      verifyPreview(): void;
      commitReady(): boolean;
      verifyCommit(): void;
      complete(): void;
      prepareConstraintScenario(): Promise<void>;
      constraintPoint: { x: number; y: number };
      hitsConstraintHandle(): boolean;
      debugConstraintGesture(): unknown;
      constraintPreviewReady(): boolean;
      verifyConstraintPreview(): void;
      constraintCommitReady(): boolean;
      completeConstraintScenario(): void;
      prepareTextScenario(): Promise<void>;
      textStartHeight: number;
      textCommitReady(): boolean;
      debugTextCommit(): unknown;
      verifyTextCommit(): void;
      completeTextScenario(): void;
      prepareHugResizeScenario(): Promise<void>;
      hugPoint: { x: number; y: number };
      hugOriginalHeight: number;
      hitsHugHandle(): boolean;
      hugPreviewReady(): boolean;
      verifyHugPreview(): void;
      hugCommitReady(): boolean;
      completeHugResizeScenario(): void;
      disableAutoLayoutScenario(): Promise<void>;
    };
  }
}

const result = document.querySelector<HTMLPreElement>("#uc21-result");
const pageId = "page-uc21-browser" as AuthoredDesignPageIdentity;
const parentId = "parent-uc21-browser" as AuthoredDesignLayerIdentity;
const childId = "child-uc21-browser" as AuthoredDesignLayerIdentity;
const textId = "text-uc21-browser" as AuthoredDesignLayerIdentity;
const expandedText = "A responsive sentence that wraps across several lines inside its fixed width.";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function isSelectedAuthoredLayer(layerId: AuthoredDesignLayerIdentity): boolean {
  const reference = useEditorUiStore.getState().continuity.selection?.[0];
  return reference?.kind === "authored-layer" && reference.layerId === layerId;
}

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

function constrainedFixture(): DesignCompositionSnapshot {
  const design = fixture();
  const parent = design.layers[parentId];
  const child = design.layers[childId];
  check(parent?.kind === "frame", "The constraint fixture parent must be a frame.");
  check(child?.kind === "frame", "The constraint fixture child must be a frame.");
  parent.layout = { kind: "free" };
  child.transform = { x: 10, y: 20, rotationDegrees: 0 };
  child.size = { width: 120, height: 80 };
  child.responsiveRules = {
    constraints: { horizontal: "left", vertical: "top" },
  };
  return design;
}

function textFixture(): DesignCompositionSnapshot {
  const design = fixture();
  const parent = design.layers[parentId];
  check(parent?.kind === "frame", "The text fixture parent must be a frame.");
  parent.layout = {
    kind: "auto",
    direction: "vertical",
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    gap: 0,
    mainAxisAlignment: "start",
    crossAxisAlignment: "start",
    widthSizing: "fixed",
    heightSizing: "hug",
  };
  parent.size = { width: 120, height: 20 };
  delete design.layers[childId];
  const textLayer: AuthoredTextLayer = {
    kind: "text",
    layerId: textId,
    pageId,
    parentLayerId: parentId,
    siblingOrder: 0,
    name: "Responsive copy",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 0, y: 0, rotationDegrees: 0 },
    responsiveRules: { flowSizing: { width: "fixed", height: "fixed" } },
    text: "Short",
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
    widthMode: "fixed",
    fixedWidth: 60,
  };
  design.layers[textId] = textLayer;
  return design;
}

function layerMode(): string | undefined {
  return useDesignStore
    .getState()
    .getOpenDesignDraftProjection()
    ?.currentDesign.layers[childId]?.responsiveRules?.flowSizing?.width;
}

async function selectOption(label: string, optionLabel: string): Promise<void> {
  const control = document.querySelector<HTMLElement>(
    `[aria-label="${label}"] [role="combobox"]`,
  );
  check(control !== null, `The ${label} control is missing.`);
  control.dispatchEvent(
    new MouseEvent("mousedown", { bubbles: true, button: 0, buttons: 1 }),
  );
  await waitFor(
    () =>
      [...document.querySelectorAll('[role="option"]')].some(
        (option) => option.textContent?.trim() === optionLabel,
      ),
    `${label} option ${optionLabel}`,
  );
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
    .find((option) => option.textContent?.trim() === optionLabel)!
  check(option !== undefined, `The ${optionLabel} option is missing.`);
  option.click();
}

async function waitFor(
  predicate: () => boolean,
  description: string,
): Promise<void> {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(
    `Timed out waiting for ${description}. Page text: ${document.body.textContent?.slice(-1200) ?? "<empty>"}. Sizing control: ${document.querySelector('[aria-label="Child width sizing"]')?.outerHTML ?? "<missing>"}`,
  );
}

async function runUC21(): Promise<void> {
  check(result !== null, "The UC-21 result marker is missing.");
  const design = fixture();

  // This installs an isolated in-memory draft for the browser scenario. The
  // Canvas controller, DesignInspector, processor, history, and SVG are real;
  // no server operation is required for the local resize or property edit.
  useDesignStore.setState({
    documentId: "document-uc21-browser" as AuthoredDocumentIdentity,
    documentName: "UC-21 fixture",
    acknowledgedRevisionId: "revision-uc21-browser" as SavedRevisionIdentity,
    acknowledgedDesign: structuredClone(design),
    currentDesign: design,
  });
  check(
    useEditorUiStore.getState().setEditorContext(
      {
        activePageId: pageId,
        selection: [{ kind: "authored-layer", layerId: parentId }],
        view: { center: { x: 200, y: 100 }, zoomPercent: 100 },
      },
      design,
    ),
    "The UC-21 child frame must be selectable.",
  );
  useDesignStore.temporal.getState().clear();

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter([
    {
      path: "/",
      element: React.createElement(CanvasEditingController, {
        onPresent: () => undefined,
      }),
    },
  ]);
  createRoot(document.querySelector("#root")!).render(
    React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(RouterProvider, { router }),
    ),
  );

  await waitFor(
    () => document.querySelector('[aria-label="Layout direction"]') !== null,
    "the selected frame's Auto layout controls",
  );

  for (const control of [
    "Layout direction",
    "Main axis alignment",
    "Cross axis alignment",
    "Frame width sizing",
    "Frame height sizing",
  ]) {
    check(
      document.querySelector(`[aria-label="${control}"]`) !== null,
      `The selected frame must expose ${control}.`,
    );
  }
  for (const labelText of ["Gap", "Padding top", "Padding right", "Padding bottom", "Padding left"]) {
    check(
      [...document.querySelectorAll("label")].some((label) =>
        label.textContent?.trim().startsWith(labelText),
      ),
      `The selected frame must expose ${labelText}.`,
    );
  }

  const expandParent = document.querySelector<HTMLElement>(
    '[aria-label="Expand Phone"]',
  );
  expandParent?.click();
  await waitFor(
    () => document.querySelector(`[data-layer-row="${childId}"]`) !== null,
    "expansion of the frame in the layer hierarchy",
  );
  const childRow = document.querySelector<HTMLElement>(
    `[data-layer-row="${childId}"]`,
  );
  check(childRow !== null, "The child frame must be visible in the layer hierarchy.");
  childRow.click();
  await waitFor(
    () => isSelectedAuthoredLayer(childId),
    "selection of the child from the layer hierarchy",
  );
  await waitFor(
    () => document.querySelector('[aria-label="Child width sizing"]') !== null,
    "the Auto layout child sizing controls",
  );

  const widthSizingControl = document.querySelector<HTMLElement>(
    '[aria-label="Child width sizing"] [role="combobox"]',
  );
  check(widthSizingControl !== null, "The child width sizing control is missing.");
  widthSizingControl.dispatchEvent(
    new MouseEvent("mousedown", { bubbles: true, button: 0, buttons: 1 }),
  );
  await waitFor(
    () =>
      [...document.querySelectorAll('[role="option"]')].some(
        (option) => option.textContent?.trim() === "Width hug",
      ),
    "the Hug sizing option",
  );
  const hugOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
    .find((option) => option.textContent?.trim() === "Width hug")!
  check(hugOption !== undefined, "The Width hug option is missing.");
  hugOption.click();
  await waitFor(() => layerMode() === "hug", "the committed Hug child sizing");
  check(
    useDesignStore.temporal.getState().pastStates.length === 1,
    "A child sizing edit must create one undoable local operation.",
  );

  const undo = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Undo",
  );
  check(undo !== undefined, "The editor Undo control is missing.");
  undo.click();
  await waitFor(() => layerMode() === "fill", "Undo to restore Fill sizing");
  check(
    useDesignStore.temporal.getState().pastStates.length === 0,
    "Undo must remove the single child sizing history operation.",
  );

  const handle = document.querySelector<SVGCircleElement>(
    `[data-frame-resize-handle="${childId}"]`,
  );
  check(handle !== null, "The selected child resize handle is missing.");
  const handleBounds = handle.getBoundingClientRect();
  const resizePoint = {
    x: handleBounds.left + handleBounds.width / 2,
    y: handleBounds.top + handleBounds.height / 2,
  };
  let constraintPoint = { x: 0, y: 0 };
  let hugPoint = { x: 0, y: 0 };

  window.__uc21 = {
    resizePoint,
    hitDebug() {
      const target = document.elementFromPoint(resizePoint.x, resizePoint.y);
      return {
        point: resizePoint,
        target: target?.outerHTML.slice(0, 500) ?? "<none>",
        rect: JSON.stringify(handle.getBoundingClientRect().toJSON()),
      };
    },
    hitsResizeHandle() {
      return document
        .elementFromPoint(resizePoint.x, resizePoint.y)
        ?.closest(`[data-frame-resize-handle="${childId}"]`) === handle;
    },
    previewReady() {
      return (
        useEditorUiStore.getState().gesturePreviewProposal?.responsiveLayout !==
        undefined
      );
    },
    verifyPreview() {
      const gesture = useEditorUiStore.getState().gesturePreviewProposal;
      const candidate = gesture?.responsiveLayout?.candidateDesign;
      check(
        document.body.textContent?.includes(
          "Pending resize: child width sizing will become Fixed.",
        ),
        "The inspector must show the pending Fixed sizing change during resize.",
      );
      check(layerMode() === "fill", "A resize preview must not change authored sizing.");
      check(
        useDesignStore.temporal.getState().pastStates.length === 0,
        "A resize preview must not create a history operation.",
      );
      check(
        candidate?.layers[childId]?.responsiveRules?.flowSizing?.width ===
          "fixed",
        "The resize proposal must carry Fixed flow sizing.",
      );
      check(
        Math.abs((gesture?.geometry[childId]?.width ?? 0) - 240) < 1,
        "The canvas resize preview must show the requested child width.",
      );
    },
    commitReady() {
      return layerMode() === "fixed" &&
        useDesignStore.temporal.getState().pastStates.length === 1;
    },
    verifyCommit() {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection()?.currentDesign;
      const resizedLayer = current?.layers[childId];
      check(layerMode() === "fixed", "Pointer release must commit Fixed sizing.");
      check(
        resizedLayer?.kind === "frame" &&
          Math.abs(resizedLayer.size.width - 240) < 1,
        "Pointer release must commit the resized child dimensions.",
      );
      check(
        useDesignStore.temporal.getState().pastStates.length === 1,
        "A completed resize must create one undoable local operation.",
      );
      check(
        useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty === true,
        "The resize must remain a local unsaved draft edit.",
      );
      check(
        !document.body.textContent?.includes("Pending resize:"),
        "The pending sizing notice must clear after commit.",
      );
    },
    complete() {
      this.verifyCommit();
      result!.dataset.status = "flow-passed";
      result!.textContent =
        "PASS: flow sizing control, one-step undo, responsive resize preview, pending Fixed sizing, and commit";
    },
    async prepareConstraintScenario() {
      const design = constrainedFixture();
      useDesignStore.setState({
        documentId: "document-uc21-constraint" as AuthoredDocumentIdentity,
        documentName: "UC-21 constraint fixture",
        acknowledgedRevisionId: "revision-uc21-constraint" as SavedRevisionIdentity,
        acknowledgedDesign: structuredClone(design),
        currentDesign: design,
      });
      check(
        useEditorUiStore.getState().setEditorContext(
          {
            activePageId: pageId,
            selection: [{ kind: "authored-layer", layerId: childId }],
            view: { center: { x: 200, y: 340 }, zoomPercent: 100 },
          },
          design,
        ),
        "The constrained child must be selectable.",
      );
      useDesignStore.temporal.getState().clear();
      await waitFor(
        () => isSelectedAuthoredLayer(childId),
        "selection of the constrained child fixture",
      );
      const constrainedDraft = useDesignStore
        .getState()
        .getOpenDesignDraftProjection()?.currentDesign;
      const constrainedParent = constrainedDraft?.layers[parentId];
      const constrainedChild = constrainedDraft?.layers[childId];
      check(
        constrainedParent?.kind === "frame" &&
          constrainedParent.layout.kind === "free" &&
          constrainedChild?.parentLayerId === parentId &&
          constrainedChild.responsiveRules?.constraints?.horizontal === "left",
        `The browser fixture must reach the constraint state: ${JSON.stringify({
          parent: constrainedParent,
          child: constrainedChild,
          selection: useEditorUiStore.getState().continuity.selection,
        })}`,
      );
      await waitFor(
        () => document.querySelector('[aria-label="Horizontal constraint"]') !== null,
        "the selected child's horizontal constraint control",
      );
      await selectOption("Horizontal constraint", "Horizontal stretch");
      await selectOption("Vertical constraint", "Vertical bottom");
      await waitFor(
        () => {
          const child = useDesignStore
            .getState()
            .getOpenDesignDraftProjection()?.currentDesign.layers[childId];
          return (
            child?.responsiveRules?.constraints?.horizontal === "stretch" &&
            child.responsiveRules.constraints.vertical === "bottom"
          );
        },
        "the inspector constraint edits",
      );
      check(
        useDesignStore.temporal.getState().pastStates.length === 2,
        "Each accepted constraint change must create one local undo operation.",
      );
      const parentRow = document.querySelector<HTMLElement>(
        `[data-layer-row="${parentId}"]`,
      );
      check(parentRow !== null, "The free-positioned parent row is missing.");
      parentRow.click();
      await waitFor(
        () => isSelectedAuthoredLayer(parentId),
        "selection of the free-positioned parent",
      );
      const parentHandle = document.querySelector<SVGCircleElement>(
        `[data-frame-resize-handle="${parentId}"]`,
      );
      check(parentHandle !== null, "The free parent resize handle is missing.");
      const bounds = parentHandle.getBoundingClientRect();
      constraintPoint = {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      };
      result!.dataset.status = "constraint-ready";
      result!.textContent = "READY: constraint controls and parent resize handle are available";
    },
    get constraintPoint() {
      return constraintPoint;
    },
    hitsConstraintHandle() {
      const handle = document
        .elementFromPoint(constraintPoint.x, constraintPoint.y)
        ?.closest(`[data-frame-resize-handle="${parentId}"]`);
      return handle !== null && handle !== undefined;
    },
    debugConstraintGesture() {
      const proposal = useEditorUiStore.getState().gesturePreviewProposal;
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection()?.currentDesign;
      return {
        point: constraintPoint,
        selection: useEditorUiStore.getState().continuity.selection,
        parent: current?.layers[parentId],
        child: current?.layers[childId],
        proposal: proposal === null ? null : {
          valid: proposal.valid,
          reason: proposal.reason,
          responsiveLayout: proposal.responsiveLayout !== undefined,
          childGeometry: proposal.geometry[childId],
          parentGeometry: proposal.geometry[parentId],
        },
        handle: document
          .querySelector(`[data-frame-resize-handle="${parentId}"]`)
          ?.outerHTML,
      };
    },
    constraintPreviewReady() {
      return useEditorUiStore.getState().gesturePreviewProposal?.responsiveLayout !== undefined;
    },
    verifyConstraintPreview() {
      const gesture = useEditorUiStore.getState().gesturePreviewProposal;
      const childGeometry = gesture?.geometry[childId];
      check(childGeometry !== undefined, "The constrained child geometry must preview during resize.");
      check(Math.abs(childGeometry.width - 240) < 1, "Stretch constraint preview must expand the child width with its parent.");
      check(Math.abs(childGeometry.height - 80) < 1, "Bottom constraint preview must preserve child height.");
      check(Math.abs(childGeometry.x - 10) < 1, "Stretch constraint preview must preserve the child's left inset.");
      check(Math.abs(childGeometry.y - 60) < 1, "Bottom constraint preview must follow the resized parent's bottom edge.");
      check(useDesignStore.temporal.getState().pastStates.length === 2, "A constraint resize preview must not add history.");
      const candidate = gesture?.responsiveLayout?.candidateDesign.layers[childId];
      check(candidate?.responsiveRules?.constraints?.horizontal === "stretch", "The resize proposal must preserve the authored stretch constraint.");
    },
    constraintCommitReady() {
      const current = useDesignStore.getState().getOpenDesignDraftProjection()?.currentDesign;
      const parent = current?.layers[parentId];
      const child = current?.layers[childId];
      return parent?.kind === "frame" && child?.kind === "frame" &&
        Math.abs(parent.size.width - 480) < 1 && Math.abs(parent.size.height - 680) < 1 &&
        Math.abs(child.size.width - 240) < 1 && Math.abs(child.transform.y - 60) < 1 &&
        useDesignStore.temporal.getState().pastStates.length === 3;
    },
    completeConstraintScenario() {
      check(this.constraintCommitReady(), "The parent resize and constrained child geometry must commit as one operation.");
      result!.dataset.status = "constraint-passed";
      result!.textContent = "PASS: inspector constraints, parent canvas resize preview, constrained child stretch/move, and one-step commit";
    },
    async prepareTextScenario() {
      const design = textFixture();
      useDesignStore.setState({
        documentId: "document-uc21-text" as AuthoredDocumentIdentity,
        documentName: "UC-21 text fixture",
        acknowledgedRevisionId: "revision-uc21-text" as SavedRevisionIdentity,
        acknowledgedDesign: structuredClone(design),
        currentDesign: design,
      });
      check(
        useEditorUiStore.getState().setEditorContext(
          {
            activePageId: pageId,
            selection: [{ kind: "authored-layer", layerId: textId }],
            view: { center: { x: 200, y: 100 }, zoomPercent: 100 },
          },
          design,
        ),
        "The responsive text child must be selectable.",
      );
      useDesignStore.temporal.getState().clear();
      const frame = design.layers[parentId];
      check(frame?.kind === "frame", "The text fixture frame is missing.");
      this.textStartHeight = frame.size.height;
      await waitFor(
        () =>
          [...document.querySelectorAll("textarea")].some((field) =>
            [...(field.labels ?? [])].some(
              (label) => label.textContent?.trim() === "Text",
            ),
          ),
        "the selected text layer's inspector field",
      );
      const field = [...document.querySelectorAll<HTMLTextAreaElement>("textarea")]
        .find((candidate) =>
          [...(candidate.labels ?? [])].some(
            (label) => label.textContent?.trim() === "Text",
          ),
        );
      check(field !== undefined, "The text content field is missing.");
      field.focus();
      field.select();
      result!.dataset.status = "text-ready";
      result!.textContent = "READY: text inspector field focused for browser input";
    },
    textStartHeight: 20,
    textCommitReady() {
      const current = useDesignStore.getState().getOpenDesignDraftProjection();
      const text = current?.currentDesign.layers[textId];
      const frame = current?.currentDesign.layers[parentId];
      return text?.kind === "text" && text.text === expandedText &&
        frame?.kind === "frame" && frame.size.height > this.textStartHeight + 1 &&
        useDesignStore.temporal.getState().pastStates.length === 1;
    },
    debugTextCommit() {
      const current = useDesignStore.getState().getOpenDesignDraftProjection();
      return {
        text: current?.currentDesign.layers[textId],
        frame: current?.currentDesign.layers[parentId],
        history: useDesignStore.temporal.getState().pastStates.length,
        dirty: current?.isDirty,
        textarea: [...document.querySelectorAll("textarea")].map((field) => ({
          value: field.value,
          labels: [...(field.labels ?? [])].map((label) => label.textContent),
        })),
        feedback: document.body.textContent?.slice(-600),
      };
    },
    verifyTextCommit() {
      const current = useDesignStore.getState().getOpenDesignDraftProjection();
      const text = current?.currentDesign.layers[textId];
      const frame = current?.currentDesign.layers[parentId];
      check(text?.kind === "text" && text.text === expandedText, "The inspector must commit the text content.");
      check(frame?.kind === "frame" && frame.size.height > this.textStartHeight + 1, "Wrapped text must reflow the Hug container height immediately.");
      check(useDesignStore.temporal.getState().pastStates.length === 1, "A text-driven reflow must remain one undoable local edit.");
      check(current?.isDirty === true, "The text reflow must remain a local draft for the normal save path.");
    },
    completeTextScenario() {
      this.verifyTextCommit();
      result!.dataset.status = "text-passed";
      result!.textContent = "PASS: flow sizing, constrained parent resize, inspector text edit, immediate text reflow, and local history";
    },
    async prepareHugResizeScenario() {
      const parentRow = document.querySelector<HTMLElement>(
        `[data-layer-row="${parentId}"]`,
      );
      check(parentRow !== null, "The Hug container row is missing.");
      parentRow.click();
      await waitFor(
        () => isSelectedAuthoredLayer(parentId),
        "selection of the Hug container",
      );
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection()?.currentDesign;
      const frame = current?.layers[parentId];
      check(
        frame?.kind === "frame" && frame.layout.kind === "auto" &&
          frame.layout.heightSizing === "hug",
        "The text reflow fixture must still have a Hug-height container.",
      );
      this.hugOriginalHeight = frame.size.height;
      const handle = document.querySelector<SVGCircleElement>(
        `[data-frame-resize-handle="${parentId}"]`,
      );
      check(handle !== null, "The Hug container resize handle is missing.");
      hugPoint = {
        x: handle.getBoundingClientRect().left + handle.getBoundingClientRect().width / 2,
        y: handle.getBoundingClientRect().top + handle.getBoundingClientRect().height / 2,
      };
      result!.dataset.status = "hug-ready";
      result!.textContent = "READY: Hug container resize handle is available";
    },
    get hugPoint() {
      return hugPoint;
    },
    hitsHugHandle() {
      const handle = document
        .elementFromPoint(hugPoint.x, hugPoint.y)
        ?.closest(`[data-frame-resize-handle="${parentId}"]`);
      return handle !== null && handle !== undefined;
    },
    hugOriginalHeight: 0,
    hugPreviewReady() {
      return useEditorUiStore.getState().gesturePreviewProposal?.responsiveLayout !== undefined;
    },
    verifyHugPreview() {
      const gesture = useEditorUiStore.getState().gesturePreviewProposal;
      const candidate = gesture?.responsiveLayout?.candidateDesign.layers[parentId];
      const base = gesture?.responsiveLayout?.baseDesign.layers[parentId];
      check(
        candidate?.kind === "frame" && candidate.layout.kind === "auto" &&
          candidate.layout.heightSizing === "fixed",
        "The pending Hug container resize must preview Fixed sizing.",
      );
      check(
        base?.kind === "frame" && base.layout.kind === "auto" &&
          base.layout.heightSizing === "hug",
        "The Hug-to-Fixed proposal must leave authored sizing unchanged until release.",
      );
      check(
        Math.abs((gesture?.geometry[parentId]?.height ?? 0) - (this.hugOriginalHeight + 40)) < 1,
        "The Hug container's resized height must preview on Canvas.",
      );
      check(
        document.body.textContent?.includes("Pending resize: frame height sizing will become Fixed."),
        "The inspector must show the pending Hug-to-Fixed change.",
      );
      check(useDesignStore.temporal.getState().pastStates.length === 1, "A Hug resize preview must not create history.");
    },
    hugCommitReady() {
      const frame = useDesignStore
        .getState()
        .getOpenDesignDraftProjection()?.currentDesign.layers[parentId];
      return frame?.kind === "frame" && frame.layout.kind === "auto" &&
        frame.layout.heightSizing === "fixed" &&
        Math.abs(frame.size.height - (this.hugOriginalHeight + 40)) < 1 &&
        useDesignStore.temporal.getState().pastStates.length === 2;
    },
    completeHugResizeScenario() {
      check(this.hugCommitReady(), "The Hug-to-Fixed resize must commit as one local operation.");
      result!.dataset.status = "hug-passed";
      result!.textContent = "PASS: Hug container preview, pending Fixed sizing, and single resize commit";
    },
    async disableAutoLayoutScenario() {
      const autoLayoutLabel = [...document.querySelectorAll("label")].find(
        (label) => label.textContent?.trim() === "Auto layout",
      );
      const control = autoLayoutLabel?.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      check(control?.checked === true, "The Auto layout control must be enabled before disabling it.");
      control.click();
      await waitFor(
        () => {
          const current = useDesignStore
            .getState()
            .getOpenDesignDraftProjection()?.currentDesign;
          const frame = current?.layers[parentId];
          const text = current?.layers[textId];
          return frame?.kind === "frame" && frame.layout.kind === "free" &&
            text?.responsiveRules?.flowSizing?.width === "fixed" &&
            text.responsiveRules.flowSizing.height === "fixed" &&
            useDesignStore.temporal.getState().pastStates.length === 3;
        },
        "the one-step Auto layout materialization",
      );
      const projection = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();
      check(projection?.isDirty === true, "Auto layout materialization must remain in the unsaved local draft.");
      const save = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Save",
      );
      check(save !== undefined && !save.disabled, "The materialized draft must be available to the normal save flow.");
      result!.dataset.status = "passed";
      result!.textContent = "PASS: Fixed/Hug/Fill sizing, constrained canvas resize, text reflow, Hug-to-Fixed preview, and Auto layout materialization";
    },
  };
  result.dataset.status = "ready";
  result.textContent = "READY: child sizing UI and resize handle are available";
}

void runUC21().catch((error: unknown) => {
  if (result !== null) {
    result.dataset.status = "failed";
    result.textContent =
      error instanceof Error ? error.stack ?? error.message : String(error);
  }
});
