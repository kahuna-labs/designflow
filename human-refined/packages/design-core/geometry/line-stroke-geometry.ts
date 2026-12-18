import type { DesignPoint, LayerStroke, VectorSubpath } from "../types/design-geometry.js";
import { roundedRectangleSubpath } from "./rounded-rectangle.js";

export function isStraightOpenSubpath(path: VectorSubpath): boolean {
  if (path.closed || path.anchors.length !== 2) return false;
  const [a, b] = path.anchors, dx = b.point.x - a.point.x, dy = b.point.y - a.point.y;
  const squared = dx * dx + dy * dy;
  return [a.outgoingHandle, b.incomingHandle].every((handle, index) => {
    if (handle === null) return true;
    if (squared === 0) return handle.x === 0 && handle.y === 0;
    const projection = index + (handle.x * dx + handle.y * dy) / squared;
    return Math.abs(handle.x * dy - handle.y * dx) <= 1e-8 * Math.max(1, Math.sqrt(squared)) && projection >= -1e-8 && projection <= 1 + 1e-8;
  });
}

/** Derived painted areas; the editable line endpoints and stroke stay authored. */
export function lineStrokeSubpaths(start: DesignPoint, end: DesignPoint, stroke: LayerStroke): VectorSubpath[] {
  if (stroke.enabled === false || stroke.width === 0) return [];
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy), half = stroke.width / 2;
  const ux = length === 0 ? 1 : dx / length, uy = length === 0 ? 0 : dy / length;
  const cap = stroke.cap ?? "butt";
  if (length === 0 && cap === "butt") return [];
  const contour = (from: number, to: number): VectorSubpath => {
    const extension = cap === "butt" ? 0 : half;
    const path = roundedRectangleSubpath({ width: to - from + 2 * extension, height: stroke.width }, cap === "round" ? half : 0);
    const rotate = (p: DesignPoint): DesignPoint => ({ x: p.x * ux - p.y * uy, y: p.x * uy + p.y * ux });
    return { ...path, anchors: path.anchors.map(anchor => {
      const p = rotate({ x: anchor.point.x + from - extension, y: anchor.point.y - half });
      return { ...anchor, point: { x: start.x + p.x, y: start.y + p.y },
        incomingHandle: anchor.incomingHandle === null ? null : rotate(anchor.incomingHandle),
        outgoingHandle: anchor.outgoingHandle === null ? null : rotate(anchor.outgoingHandle) };
    }) };
  };
  const dash = stroke.dash;
  if (dash === null || dash.gapLength === 0 || dash.dashLength >= length || length === 0) return [contour(0, length)];
  const period = dash.dashLength + dash.gapLength;
  if (period === 0 || dash.dashLength === 0 && cap === "butt") return [];
  const paths: VectorSubpath[] = [];
  for (let i = 0; i * period <= length; i++) {
    const from = i * period, to = Math.min(length, from + dash.dashLength);
    if (to > from || cap !== "butt") paths.push(contour(from, to));
  }
  return paths;
}
