import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import { bundledTextFontsReady } from "../packages/design-core/text/shared-text-layout-rules";

// Match apps/web/src/main.tsx, which waits for the bundled fonts before mounting the editor.
await bundledTextFontsReady;

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
const result = document.querySelector<HTMLElement>("#uc9-result");

const rectangle = {
  layerId: "rectangle",
  pageId: "page-1",
  parentLayerId: null,
  siblingOrder: 0,
  name: "Rectangle",
  visible: true,
  locked: false,
  opacityPercent: 100,
  transform: { x: 0, y: 0, rotationDegrees: 0 },
  kind: "rectangle" as const,
  size: { width: 100, height: 80 },
  appearance: {
    fill: {
      kind: "solid" as const,
      enabled: true,
      color: { red: 0.2, green: 0.3, blue: 0.4, alpha: 1 },
    },
    stroke: null,
    shadow: null,
    cornerRadius: 0,
  },
};
const text = {
  ...rectangle,
  layerId: "text",
  siblingOrder: 1,
  name: "Text",
  kind: "text" as const,
  text: "Canvas text",
  style: {
    family: "sans-serif" as const,
    weight: "regular" as const,
    italic: false,
    fontSize: 16,
    lineHeightPercent: 120,
    letterSpacing: 0,
    horizontalAlignment: "left" as const,
    color: { red: 0.1, green: 0.1, blue: 0.1, alpha: 1 },
  },
  widthMode: "auto" as const,
  fixedWidth: null,
};

// Test fixture for UC-9's already-open design prerequisite; this remains in browser memory.
useDesignStore.getState().hydrateSavedDocument({
  documentId: "document-uc-9-browser",
  revisionId: "revision-1",
  name: "UC-9 browser fixture",
  design: {
    pages: [{ pageId: "page-1", name: "Page 1", guides: [] }],
    layers: { rectangle, text },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  },
});
CanvasEditingController.initialize_editor_context({
  activePageId: "page-1",
  selection: [{ kind: "authored-layer", layerId: "rectangle" }],
  view: { center: { x: 0, y: 0 }, zoomPercent: 100 },
});

function currentLayer(id: string) {
  const layer = useDesignStore.getState().currentDesign.layers[id];
  if (layer === undefined) throw new Error(`Missing authored layer: ${id}`);
  return layer;
}

function controllerPointer(
  target: Element,
  pointerId: number,
  clientX: number,
  clientY: number,
  type: "pointerdown" | "pointermove" | "pointerup",
) {
  const canvas = document.querySelector<SVGSVGElement>("[data-designflow-canvas]");
  if (canvas === null) throw new Error("The editor canvas is not rendered.");
  // Feed production pointer handlers directly; this test-only adapter supplies capture methods because it does not dispatch a trusted browser pointer.
  const currentTarget = {
    closest: (selector: string) => canvas.closest(selector),
    setPointerCapture() {},
    hasPointerCapture() { return true; },
    releasePointerCapture() {},
  };
  return {
    currentTarget,
    target,
    pointerId,
    clientX,
    clientY,
    type,
    button: 0,
    shiftKey: false,
    altKey: true,
    preventDefault() {},
    stopPropagation() {},
  } as unknown as React.PointerEvent<HTMLElement>;
}

function historyLength(): number {
  return useDesignStore.temporal.getState().pastStates.length;
}

function delay(milliseconds = 20): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function waitFor(check: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (check()) return;
    await delay();
  }
  throw new Error(message);
}

function checkbox(label: string): HTMLInputElement {
  const row = [...document.querySelectorAll("label")].find(
    (element) => element.textContent?.trim() === label,
  );
  const input = row?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (input === undefined || input === null) {
    throw new Error(`The ${label} inspector control is not rendered.`);
  }
  return input;
}

async function toggleCheckbox(label: string): Promise<void> {
  checkbox(label).click();
  await delay();
}

async function setNumericField(label: string, value: number): Promise<void> {
  const input = document.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`,
  );
  if (input === null) throw new Error(`The ${label} inspector field is not rendered.`);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  if (setter === undefined) throw new Error("The browser input setter is unavailable.");
  setter.call(input, String(value));
  input.focus();
  input.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertText",
    data: String(value),
  }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await delay();
  input.blur();
  await delay();
}

async function setColorField(label: string, value: string): Promise<void> {
  const row = [...document.querySelectorAll("label")].find(
    (element) => element.textContent?.trim() === label,
  );
  const inputId = row?.getAttribute("for");
  const input = inputId === null || inputId === undefined
    ? row?.querySelector<HTMLInputElement>('input[type="color"]')
    : document.getElementById(inputId) as HTMLInputElement | null;
  if (input === null || input === undefined) {
    throw new Error(`The ${label} inspector field is not rendered.`);
  }
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  if (setter === undefined) throw new Error("The browser input setter is unavailable.");
  setter.call(input, value);
  input.focus();
  input.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertText",
    data: value,
  }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.blur();
  await delay();
}

async function chooseSelect(label: string, optionText: string): Promise<void> {
  const select = document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (select === null) throw new Error(`The ${label} control is not rendered.`);
  const combo =
    select.getAttribute("role") === "combobox"
      ? select
      : select.closest<HTMLElement>("[role=combobox]") ??
        select.parentElement?.querySelector<HTMLElement>("[role=combobox]") ??
        select;
  combo.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  await delay(60);
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (element) => element.textContent?.trim() === optionText,
  );
  if (option === undefined) throw new Error(`${optionText} is not offered by ${label}.`);
  option.click();
  await delay();
}

function reportFailure(error: unknown): void {
  if (result === null) return;
  result.dataset.status = "failed";
  result.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
}

function runInspectorAssertions(): void {
  void (async () => {
    try {
      await waitFor(
        () => document.querySelector('[aria-label="Fill type"]') !== null,
        "The selected layer's DesignInspector did not render.",
      );
      const initialHistory = historyLength();
      const historyTrace: Array<[string, number]> = [];
      const recordHistory = (label: string): void => {
        historyTrace.push([label, historyLength() - initialHistory]);
      };
      if (
        document.querySelector('[data-layer-row="rectangle"][aria-selected="true"]') === null ||
        document.querySelector('[data-layer-id="rectangle"]') === null
      ) {
        throw new Error("The selected layer is not synchronized across canvas and layer tree.");
      }
      await toggleCheckbox("Stroke enabled");
      if (currentLayer("rectangle").appearance.stroke === null) {
        throw new Error("Enabling stroke did not update the authored layer.");
      }
      if (historyLength() !== initialHistory + 1) {
        throw new Error("The stroke edit did not create one history entry.");
      }
      recordHistory("stroke enabled");

      await toggleCheckbox("Shadow enabled");
      recordHistory("shadow enabled");
      if (currentLayer("rectangle").appearance.shadow === null) {
        throw new Error("Enabling shadow did not update the authored layer.");
      }
      await toggleCheckbox("Dashed stroke");
      recordHistory("dashed stroke");
      await chooseSelect("Fill type", "Linear gradient");
      recordHistory("gradient type");
      await waitFor(
        () => currentLayer("rectangle").appearance.fill.kind === "linear-gradient",
        "Selecting a gradient did not commit the authored fill.",
      );
      await setColorField("Gradient stop 1 color", "#ff0000");
      recordHistory("gradient stop color");
      await setNumericField("End Y", 40);
      recordHistory("gradient endpoint");
      await setNumericField("Stroke width", 3);
      recordHistory("stroke width");
      await setNumericField("Dash length", 6);
      recordHistory("stroke dash length");
      await setNumericField("Dash gap", 2);
      recordHistory("stroke dash gap");
      await setNumericField("Shadow blur", 9);
      recordHistory("shadow blur");
      await setNumericField("Corner radius", 12);
      recordHistory("corner radius");
      await setNumericField("Rotation", 15);
      recordHistory("rotation");
      await setNumericField("Opacity (%)", 75);
      recordHistory("opacity");
      await setNumericField("Width", 125);
      recordHistory("width");

      const rectangleAfter = currentLayer("rectangle");
      if (
        rectangleAfter.appearance.fill.kind !== "linear-gradient" ||
        rectangleAfter.appearance.fill.end.y !== 40 ||
        rectangleAfter.appearance.fill.stops[0].color.red !== 1 ||
        rectangleAfter.appearance.stroke.width !== 3 ||
        rectangleAfter.appearance.stroke.dash.dashLength !== 6 ||
        rectangleAfter.appearance.stroke.dash.gapLength !== 2 ||
        rectangleAfter.appearance.shadow.blur !== 9 ||
        rectangleAfter.appearance.cornerRadius !== 12 ||
        rectangleAfter.transform.rotationDegrees !== 15 ||
        rectangleAfter.opacityPercent !== 75 ||
        rectangleAfter.size.width !== 125
      ) {
        throw new Error(
          `The inspector fields did not apply the requested authored values: ${JSON.stringify(rectangleAfter)}`,
        );
      }
      const rectangleHistory = historyLength();
      if (rectangleHistory !== initialHistory + 14) {
        throw new Error(
          `Inspector actions created ${rectangleHistory - initialHistory} entries; expected 14: ${JSON.stringify(historyTrace)}.`,
        );
      }
      await setNumericField("Shadow blur", -1);
      if (
        currentLayer("rectangle").appearance.shadow.blur !== 9 ||
        historyLength() !== rectangleHistory
      ) {
        throw new Error("An invalid shadow blur changed the authored layer or history.");
      }
      const renderedRectangle = document.querySelector<SVGGElement>(
        '[data-layer-id="rectangle"]',
      );
      const renderedShape = renderedRectangle?.querySelector<SVGRectElement>("rect");
      if (
        renderedRectangle?.getAttribute("opacity") !== "0.75" ||
        renderedRectangle?.querySelector("linearGradient") === null ||
        renderedRectangle?.querySelector("filter") === null ||
        renderedShape?.getAttribute("fill")?.startsWith("url(#") !== true ||
        renderedShape?.getAttribute("rx") !== "12" ||
        renderedShape?.getAttribute("width") !== "125" ||
        renderedShape?.getAttribute("stroke-dasharray") !== "6 2" ||
        renderedRectangle?.getAttribute("transform") !== "translate(0 0) rotate(15)"
      ) {
        throw new Error("The canvas did not render the committed inspector appearance and geometry.");
      }

      const canvas = document.querySelector<SVGSVGElement>("[data-designflow-canvas]");
      const moveTarget = renderedRectangle?.querySelector<SVGRectElement>("rect");
      const hitBounds = moveTarget?.getBoundingClientRect();
      if (canvas === null || moveTarget === null || hitBounds === undefined) {
        throw new Error("The selected authored layer has no canvas hit target.");
      }
      const startX = hitBounds.left + hitBounds.width / 2;
      const startY = hitBounds.top + hitBounds.height / 2;
      const beforeMove = useDesignStore.getState().currentDesign;
      CanvasEditingController.onPointerDown(
        controllerPointer(moveTarget, 30, startX, startY, "pointerdown"),
      );
      CanvasEditingController.onPointerMove(
        controllerPointer(canvas, 30, startX + 27, startY + 11, "pointermove"),
      );
      const moveProposal = useEditorUiStore.getState().gesturePreviewProposal;
      if (
        useDesignStore.getState().currentDesign !== beforeMove ||
        moveProposal?.geometry.rectangle === undefined ||
        document.querySelector('[data-layer-row="rectangle"][aria-selected="true"]') === null
      ) {
        throw new Error("The movement proposal changed authored state or lost the selected layer context.");
      }
      CanvasEditingController.commitValidatedGesture(
        controllerPointer(canvas, 30, startX + 27, startY + 11, "pointerup"),
      );
      await waitFor(
        () =>
          currentLayer("rectangle").transform.x === 27 &&
          currentLayer("rectangle").transform.y === 11 &&
          document.querySelector('[data-layer-row="rectangle"][aria-selected="true"]') !== null &&
          document.querySelector('input[aria-label="X"]')?.value === "27",
        "The move did not keep the canvas, layer tree and inspector on the same authored layer.",
      );
      if (historyLength() !== rectangleHistory + 1) {
        throw new Error("A completed direct move did not create exactly one history entry.");
      }

      CanvasEditingController.activateTool("rectangle");
      const drawBounds = canvas.getBoundingClientRect();
      const drawStart = {
        x: drawBounds.left + drawBounds.width / 2,
        y: drawBounds.top + drawBounds.height / 2,
      };
      const beforeDraw = useDesignStore.getState().currentDesign;
      const drawHistory = historyLength();
      CanvasEditingController.onPointerDown(
        controllerPointer(canvas, 41, drawStart.x, drawStart.y, "pointerdown"),
      );
      CanvasEditingController.onPointerMove(
        controllerPointer(canvas, 41, drawStart.x + 40, drawStart.y + 25, "pointermove"),
      );
      const drawProposal = useEditorUiStore.getState().gesturePreviewProposal;
      const drawing = drawProposal?.drawing;
      if (
        !drawProposal?.valid ||
        drawing?.candidateDesign === undefined ||
        drawing.parentLayerId !== null ||
        useDesignStore.getState().currentDesign !== beforeDraw
      ) {
        throw new Error("Drawing did not retain a valid transient candidate before pointer-up.");
      }
      await waitFor(
        () => document.querySelector(
          'svg[data-canvas-gesture-preview="true"] rect[data-drawing-preview-tool="rectangle"]',
        ) !== null,
        "The drawing candidate did not reach CanvasGesturePreviewFrame.",
      );
      const drawPreviewElement = document.querySelector<SVGRectElement>(
        'svg[data-canvas-gesture-preview="true"] rect[data-drawing-preview-tool="rectangle"]',
      );
      if (
        drawPreviewElement === null ||
        drawPreviewElement.getAttribute("data-drawing-preview-valid") !== "true" ||
        Number(drawPreviewElement.getAttribute("x")) !== drawing.resolvedGeometry?.x ||
        Number(drawPreviewElement.getAttribute("y")) !== drawing.resolvedGeometry?.y
      ) {
        throw new Error(
          `CanvasGesturePreviewFrame did not render the validated drawing geometry: ${drawPreviewElement?.outerHTML ?? "missing preview"}; proposal=${JSON.stringify(drawing)}`,
        );
      }
      const displayedDrawId = drawing.layerId;
      const displayedDrawCandidate = JSON.stringify(drawing.candidateDesign);
      CanvasEditingController.commitValidatedGesture(
        controllerPointer(canvas, 41, drawStart.x + 40, drawStart.y + 25, "pointerup"),
      );
      if (
        JSON.stringify(useDesignStore.getState().currentDesign) !== displayedDrawCandidate ||
        useDesignStore.getState().currentDesign.layers[displayedDrawId] === undefined ||
        historyLength() !== drawHistory + 1
      ) {
        throw new Error("Pointer-up did not commit exactly the displayed draw candidate as one edit.");
      }

      const rectangleForMarquee = currentLayer("rectangle");
      const rotation = (rectangleForMarquee.transform.rotationDegrees * Math.PI) / 180;
      const corners = [
        { x: 0, y: 0 },
        { x: rectangleForMarquee.size.width, y: 0 },
        { x: rectangleForMarquee.size.width, y: rectangleForMarquee.size.height },
        { x: 0, y: rectangleForMarquee.size.height },
      ].map((point) => ({
        x: rectangleForMarquee.transform.x + Math.cos(rotation) * point.x - Math.sin(rotation) * point.y,
        y: rectangleForMarquee.transform.y + Math.sin(rotation) * point.x + Math.cos(rotation) * point.y,
      }));
      const marqueeStart = {
        x: Math.min(...corners.map((point) => point.x)) - 1,
        y: Math.min(...corners.map((point) => point.y)) - 1,
      };
      const marqueeEnd = {
        x: Math.max(...corners.map((point) => point.x)) + 1,
        y: Math.max(...corners.map((point) => point.y)) + 1,
      };
      const marqueeView = useEditorUiStore.getState().continuity.view;
      if (marqueeView === undefined) throw new Error("The canvas view is unavailable for marquee selection.");
      const marqueeCanvasBounds = canvas.getBoundingClientRect();
      const clientPoint = (point: { x: number; y: number }) => ({
        x: marqueeCanvasBounds.left + marqueeCanvasBounds.width / 2 +
          (point.x - marqueeView.center.x) * (marqueeView.zoomPercent / 100),
        y: marqueeCanvasBounds.top + marqueeCanvasBounds.height / 2 +
          (point.y - marqueeView.center.y) * (marqueeView.zoomPercent / 100),
      });
      const marqueeStartClient = clientPoint(marqueeStart);
      const marqueeEndClient = clientPoint(marqueeEnd);
      const beforeMarquee = useDesignStore.getState().currentDesign;
      const marqueeHistory = historyLength();
      CanvasEditingController.setSelectionReferences([]);
      CanvasEditingController.activateTool("select");
      CanvasEditingController.onPointerDown(
        controllerPointer(canvas, 42, marqueeStartClient.x, marqueeStartClient.y, "pointerdown"),
      );
      CanvasEditingController.onPointerMove(
        controllerPointer(canvas, 42, marqueeEndClient.x, marqueeEndClient.y, "pointermove"),
      );
      const marqueeProposal = useEditorUiStore.getState().gesturePreviewProposal?.marquee;
      if (
        useDesignStore.getState().currentDesign !== beforeMarquee ||
        marqueeProposal?.selectedLayerIds.includes("rectangle") !== true
      ) {
        throw new Error("Marquee did not retain a transient transformed-bound selection candidate.");
      }
      await waitFor(
        () => document.querySelector('svg[data-canvas-gesture-preview="true"] rect[data-marquee-selection="true"]') !== null,
        "CanvasGesturePreviewFrame did not render the marquee rectangle.",
      );
      const marqueeElement = document.querySelector<SVGRectElement>(
        'svg[data-canvas-gesture-preview="true"] rect[data-marquee-selection="true"]',
      );
      if (
        marqueeElement === null ||
        Number(marqueeElement.getAttribute("x")) !== marqueeProposal.bounds.x ||
        Number(marqueeElement.getAttribute("y")) !== marqueeProposal.bounds.y
      ) {
        throw new Error("The marquee overlay did not show the proposed transformed bounds.");
      }
      CanvasEditingController.commitValidatedGesture(
        controllerPointer(canvas, 42, marqueeEndClient.x, marqueeEndClient.y, "pointerup"),
      );
      await waitFor(
        () =>
          useEditorUiStore.getState().continuity.selection?.some(
            (reference) => reference.kind === "authored-layer" && reference.layerId === "rectangle",
          ) === true &&
          document.querySelector('[data-layer-row="rectangle"][aria-selected="true"]') !== null,
        "The accepted marquee selection did not synchronize to LayerTree.",
      );
      if (
        useDesignStore.getState().currentDesign !== beforeMarquee ||
        historyLength() !== marqueeHistory
      ) {
        throw new Error("Marquee selection changed authored state or document history.");
      }

      document.querySelector<HTMLElement>('[data-layer-row="text"]')?.click();
      await waitFor(
        () =>
          document.querySelector('[data-layer-row="text"][aria-selected="true"]') !== null &&
          document.querySelector('[data-layer-id="text"]') !== null &&
          document.querySelector('input[aria-label="Font size"]') !== null &&
          useEditorUiStore.getState().continuity.selection?.[0]?.kind === "authored-layer" &&
          useEditorUiStore.getState().continuity.selection?.[0]?.layerId === "text",
        "Layer-tree selection did not synchronize with the canvas and DesignInspector.",
      );
      const textHistory = historyLength();
      await toggleCheckbox("Italic");
      await setNumericField("Font size", 20);
      await setColorField("Text color", "#00ff00");
      const textAfter = currentLayer("text");
      if (
        textAfter.layerId !== "text" ||
        textAfter.style.italic !== true ||
        textAfter.style.fontSize !== 20 ||
        textAfter.style.color.green !== 1 ||
        document.querySelector('[aria-label="Text alignment"]') === null ||
        historyLength() !== textHistory + 3
      ) {
        throw new Error("Text styling did not preserve identity and create one history entry per edit.");
      }
      const renderedTextLayer = document.querySelector<SVGGElement>(
        '[data-layer-id="text"]',
      );
      const renderedText = renderedTextLayer?.querySelector<SVGTextElement>("text");
      if (
        renderedText?.textContent !== "Canvas text" ||
        renderedText?.getAttribute("font-size") !== "20" ||
        renderedText?.getAttribute("font-style") !== "italic" ||
        renderedText?.getAttribute("fill") !== "rgba(0,255,0,1)"
      ) {
        throw new Error("Committed text content and styling did not appear on the canvas.");
      }

      useDesignStore.temporal.getState().undo();
      if (
        currentLayer("text").style.fontSize !== 20 ||
        currentLayer("text").style.color.green !== 0.1
      ) {
        throw new Error("Undo did not restore the prior text color without reverting earlier edits.");
      }
      useDesignStore.temporal.getState().redo();
      if (
        currentLayer("text").style.fontSize !== 20 ||
        currentLayer("text").style.color.green !== 1
      ) {
        throw new Error("Redo did not restore the text color edit.");
      }

      if (result !== null) {
        result.dataset.status = "passed";
        result.textContent = JSON.stringify({
          selection: useEditorUiStore
            .getState()
            .continuity.selection?.map((reference) =>
              reference.kind === "authored-layer" ? reference.layerId : reference.instanceId,
            ),
          fill: currentLayer("rectangle").appearance.fill.kind,
          rotation: currentLayer("rectangle").transform.rotationDegrees,
          textLayerId: currentLayer("text").layerId,
          textFontSize: currentLayer("text").style.fontSize,
        });
      }
    } catch (error) {
      reportFailure(error);
    }
  })();
}

function InspectorRoot(): React.ReactElement {
  useEffect(runInspectorAssertions, []);
  return (
    <QueryClientProvider client={queryClient}>
      <CanvasEditingController onPresent={() => undefined} />
    </QueryClientProvider>
  );
}

if (result === null) throw new Error("The UC-9 browser result marker is unavailable.");
const router = createMemoryRouter([
  { path: "/", element: <InspectorRoot /> },
]);
createRoot(document.querySelector("#root")!).render(
  <RouterProvider router={router} />,
);
