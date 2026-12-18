import type { ResizeHandle } from "./canvas-transform-geometry";

const rotateGlyph = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10a7 7 0 1 1 1 7M5 5v5h5" stroke="white" stroke-width="4"/><path d="M5 10a7 7 0 1 1 1 7M5 5v5h5" stroke="#20242b" stroke-width="2"/></g></svg>';

export const rotateCursor = `url("data:image/svg+xml,${encodeURIComponent(rotateGlyph)}") 12 12, alias`;
export const vectorAnchorCursor = "cell";

const resizeHandleAngles: Record<ResizeHandle, number> = {
  nw: 45, n: 90, ne: 135, e: 0, se: 45, s: 90, sw: 135, w: 0,
};

export function resizeHandleCursor(handle: ResizeHandle, angle: number): string {
  const direction = ((Math.round((angle + resizeHandleAngles[handle]) / 45) % 4) + 4) % 4;
  return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][direction]!;
}
