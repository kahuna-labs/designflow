import type { DesignPoint, DesignRect, DesignSize } from "../../models/design-primitives";
import type { BrowserEditorContinuityProjection } from "../../models/runtime-projections";

type CanvasView = BrowserEditorContinuityProjection["view"];

export const minCanvasZoom = 0.01;
export const maxCanvasZoom = 800;
export const canvasZoomRangeMessage = `Zoom must be between ${minCanvasZoom}% and ${maxCanvasZoom}%.`;

export function isSupportedCanvasZoom(zoom: number): boolean {
  return Number.isFinite(zoom) && zoom >= minCanvasZoom && zoom <= maxCanvasZoom;
}

export function clampCanvasZoom(zoom: number): number {
  return Math.max(minCanvasZoom, Math.min(maxCanvasZoom, zoom));
}

export function fitCanvasBounds(bounds: DesignRect, viewport: DesignSize, padding = 32): CanvasView {
  const scale = Math.min(
    Math.max(1, viewport.width - padding * 2) / Math.max(1, bounds.width),
    Math.max(1, viewport.height - padding * 2) / Math.max(1, bounds.height),
  );
  return {
    center: { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
    zoomPercent: bounds.width === 0 && bounds.height === 0 ? 100 : clampCanvasZoom(scale * 100),
  };
}

export function zoomCanvasAt(view: CanvasView, zoomPercent: number, anchorOffset: DesignPoint = { x: 0, y: 0 }): CanvasView {
  if (zoomPercent === view.zoomPercent) return view;
  const displacement = 100 / view.zoomPercent - 100 / zoomPercent;
  return { zoomPercent, center: {
    x: view.center.x + anchorOffset.x * displacement,
    y: view.center.y + anchorOffset.y * displacement,
  } };
}

type CanvasNavigationAction = "zoom-in" | "zoom-out" | "fit-page" | "fit-selection" | "zoom-100" | "pan";

export function canvasNavigationShortcut(
  event: Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">,
): CanvasNavigationAction | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  if (event.shiftKey) {
    if (event.code === "Digit1" || event.key === "1" || event.key === "!") return "fit-page";
    if (event.code === "Digit2" || event.key === "2" || event.key === "@") return "fit-selection";
    if (event.code === "Digit0" || event.key === "0" || event.key === ")") return "zoom-100";
  }
  if (event.key === "+" || event.key === "=" || event.code === "NumpadAdd") return "zoom-in";
  if (event.key === "-" || event.key === "−" || event.code === "NumpadSubtract") return "zoom-out";
  if (event.code === "Space" || event.key === " ") return "pan";
  return undefined;
}
