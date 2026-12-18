import type { BrowserEditorContinuityProjection } from "../../models/runtime-projections";

/** Use the widest view in each zoom band to cull ahead of the live transform. */
export function canvasViewportTile(view: NonNullable<BrowserEditorContinuityProjection["view"]>): {
  key: string; center: { x: number; y: number }; scale: number;
} {
  const level = Math.floor(Math.log2(view.zoomPercent / 100) * 8);
  const scale = 2 ** (level / 8);
  const step = 128 / scale;
  const x = Math.round(view.center.x / step);
  const y = Math.round(view.center.y / step);
  return { key: `${level}:${x}:${y}`, center: { x: x * step, y: y * step }, scale };
}
