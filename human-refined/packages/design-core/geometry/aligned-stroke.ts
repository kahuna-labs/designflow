import type { StrokeAlignment } from "../types/layer-compatibility.js";
import { roundedRectanglePath } from "./rounded-rectangle.js";

/** A doubled centered stroke clipped to either side of the authored contour. */
export function alignedStrokeClip(name: string, props: Record<string, unknown>, width: number, alignment: StrokeAlignment) {
  const n = (key: string) => Number(props[key] ?? 0);
  let contour = "", open = "";
  if (name === "rect") {
    const d = roundedRectanglePath({ width: n("width"), height: n("height") }, n("rx"));
    // Existing authored rectangles are local to the origin.
    if (n("x") || n("y")) return undefined;
    contour = d;
  } else if (name === "ellipse" || name === "circle") {
    const rx = name === "circle" ? n("r") : n("rx"), ry = name === "circle" ? n("r") : n("ry"), x = n("cx"), y = n("cy");
    contour = `M${x - rx} ${y}A${rx} ${ry} 0 1 0 ${x + rx} ${y}A${rx} ${ry} 0 1 0 ${x - rx} ${y}Z`;
  } else if (name === "polygon") {
    const points = String(props.points ?? "").trim().split(/[\s,]+/).map(Number);
    if (points.length < 6) return undefined;
    contour = `M${points[0]} ${points[1]}`;
    for (let i = 2; i < points.length; i += 2) contour += `L${points[i]} ${points[i + 1]}`;
    contour += "Z";
  } else if (name === "path") {
    for (const segment of String(props.d ?? "").match(/[Mm][^Mm]*/g) ?? []) {
      if (/[Zz]\s*$/.test(segment)) contour += segment; else open += segment;
    }
  }
  if (!contour) return undefined;
  const numbers = contour.match(/[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [0];
  // Include control points and the maximum default miter extension.
  let minimum = 0, maximum = 0;
  for (const number of numbers) { minimum = Math.min(minimum, number); maximum = Math.max(maximum, number); }
  const lo = minimum - width * 5 - 4, hi = maximum + width * 5 + 4;
  const outer = `M${lo} ${lo}H${hi}V${hi}H${lo}Z`;
  return { contour, open, clip: alignment === "outside" ? outer + contour : contour };
}

export function strokeOutset(width: number, alignment?: StrokeAlignment): number {
  return alignment === "inside" ? 0 : alignment === "outside" ? width : width / 2;
}
