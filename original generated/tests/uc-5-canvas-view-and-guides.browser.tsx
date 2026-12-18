import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../apps/web/src/models/design-primitives";
import type { AuthoredFrameLayer } from "../apps/web/src/models/authored-design";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";
import { bundledTextFontsReady } from "../packages/design-core/text/shared-text-layout-rules";

declare global {
  interface Window {
    __uc5?: {
      snapshot(): {
        design: DesignCompositionSnapshot;
        view: unknown;
        grid: unknown;
        rulersVisible: boolean;
        activeTool: string;
        dirty: boolean;
        history: number;
      };
      canvasRect(): { left: number; top: number; width: number; height: number } | null;
      renderedGuides(): Array<{ guideId: string; x1: string | null; x2: string | null; y1: string | null; y2: string | null }>;
      pointerTrace(): string[];
      keyboardTrace(): string[];
    };
  }
}

const result = document.querySelector<HTMLPreElement>("#uc5-result");
const pageId = "page-uc5-canvas" as AuthoredDesignPageIdentity;
const frameId = "frame-uc5-canvas" as AuthoredDesignLayerIdentity;
const documentId = "document-uc5-canvas" as AuthoredDocumentIdentity;
const revisionId = "revision-uc5-canvas" as SavedRevisionIdentity;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function createFixture(): DesignCompositionSnapshot {
  const frame: AuthoredFrameLayer = {
    kind: "frame",
    layerId: frameId,
    pageId,
    parentLayerId: null,
    siblingOrder: 0,
    name: "Fixture frame",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 20, y: 20, rotationDegrees: 0 },
    size: { width: 180, height: 120 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: { kind: "free" },
  };
  return {
    pages: [
      {
        pageId,
        name: "Page 1",
        guides: [
          { guideId: "guide-uc5-vertical", orientation: "vertical", coordinate: 120 },
          { guideId: "guide-uc5-horizontal", orientation: "horizontal", coordinate: 280 },
        ],
      },
    ],
    layers: { [frameId]: frame },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  };
}

function installFixture(): void {
  const design = createFixture();
  useDesignStore.setState({
    documentId,
    documentName: "UC-5 canvas fixture",
    acknowledgedRevisionId: revisionId,
    acknowledgedDesign: structuredClone(design),
    currentDesign: design,
  });
  check(
    useEditorUiStore.getState().setEditorContext(
      {
        activePageId: pageId,
        selection: [],
        view: { center: { x: 200, y: 150 }, zoomPercent: 100 },
      },
      design,
    ),
    "The canvas fixture must initialize its active page and view.",
  );
  useEditorUiStore.setState((state) => ({
    continuity: {
      ...state.continuity,
      activeTool: "select",
      grid: { visible: false, spacing: 8 },
      rulersVisible: false,
    },
  }));
  useDesignStore.temporal.getState().clear();
}

async function waitFor(predicate: () => boolean, description: string): Promise<void> {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

async function runUC5(): Promise<void> {
  check(result !== null, "The UC-5 result marker is missing.");
  await bundledTextFontsReady;
  installFixture();
  const pointerEvents: string[] = [];
  const keyboardEvents: string[] = [];
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) {
    document.addEventListener(type, (event) => {
      const pointer = event as PointerEvent;
      const target = event.target instanceof Element ? event.target.tagName : "unknown";
      pointerEvents.push(`${type}:${target}:${pointer.clientX},${pointer.clientY}:${pointer.pointerId}`);
    }, true);
  }
  document.addEventListener("keydown", (event) => {
    keyboardEvents.push(`capture:${event.key}:${event.code}:${(event.target as Element).tagName}:repeat=${event.repeat}:contentEditable=${(event.target as HTMLElement).isContentEditable}`);
  }, true);
  document.addEventListener("keydown", (event) => {
    keyboardEvents.push(`bubble:${event.key}:${event.code}:prevented=${event.defaultPrevented}`);
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/", element: React.createElement(CanvasEditingController, { onPresent: () => undefined }) },
  ]);
  createRoot(document.querySelector("#root")!).render(
    React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(RouterProvider, { router }),
    ),
  );

  window.__uc5 = {
    snapshot: () => {
      const open = useDesignStore.getState().getOpenDesignDraftProjection();
      const ui = useEditorUiStore.getState();
      return {
        design: structuredClone(open?.currentDesign ?? createFixture()),
        view: structuredClone(ui.continuity.view),
        grid: structuredClone(ui.continuity.grid),
        rulersVisible: ui.continuity.rulersVisible ?? false,
        activeTool: ui.continuity.activeTool ?? "select",
        dirty: open?.isDirty ?? false,
        history: useDesignStore.temporal.getState().pastStates.length,
      };
    },
    canvasRect: () => {
      const rect = document.querySelector<SVGSVGElement>("[data-designflow-canvas]")?.getBoundingClientRect();
      return rect === undefined
        ? null
        : { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    },
    renderedGuides: () => [...document.querySelectorAll<SVGLineElement>("[data-page-guide-id]")].map((line) => ({
      guideId: line.dataset.pageGuideId ?? "",
      x1: line.getAttribute("x1"),
      x2: line.getAttribute("x2"),
      y1: line.getAttribute("y1"),
      y2: line.getAttribute("y2"),
    })),
    pointerTrace: () => [...pointerEvents],
    keyboardTrace: () => [...keyboardEvents],
  };

  await waitFor(
    () => document.querySelector("[data-designflow-canvas]") !== null,
    "the mounted canvas",
  );
  result!.dataset.status = "ready";
  result!.textContent = "READY: CanvasEditingController and fixture are mounted";
  result!.style.display = "none";
}

void runUC5().catch((error: unknown) => {
  if (result !== null) {
    result.dataset.status = "failed";
    result.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  }
});
