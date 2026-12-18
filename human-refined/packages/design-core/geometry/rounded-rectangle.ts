import type { CornerRadii } from "../types/layer-compatibility.js";
import type { DesignSize, VectorSubpath } from "../types/design-geometry.js";

/** Authored radii remain untouched. Only the derived outline is constrained. */
export function effectiveCornerRadii(size: DesignSize, radius = 0, independent?: CornerRadii): CornerRadii {
  const uniform = Math.max(0, Math.min(radius, size.width / 2, size.height / 2));
  const r = independent === undefined ? { topLeft: uniform, topRight: uniform, bottomRight: uniform, bottomLeft: uniform } : independent;
  const ratio = (length: number, sum: number) => sum === 0 ? 1 : length / sum;
  const scale = Math.min(1, ratio(size.width, r.topLeft + r.topRight), ratio(size.width, r.bottomLeft + r.bottomRight),
    ratio(size.height, r.topLeft + r.bottomLeft), ratio(size.height, r.topRight + r.bottomRight));
  return { topLeft: r.topLeft * scale, topRight: r.topRight * scale, bottomRight: r.bottomRight * scale, bottomLeft: r.bottomLeft * scale };
}

export function roundedRectangleSubpath(size: DesignSize, radius = 0, independent?: CornerRadii): VectorSubpath {
  const r = effectiveCornerRadii(size, radius, independent), { width: w, height: h } = size;
  const anchors: VectorSubpath["anchors"] = [];
  const line = (x: number, y: number) => {
    if (anchors.at(-1)?.point.x === x && anchors.at(-1)?.point.y === y) return;
    anchors.push({ point: { x, y }, incomingHandle: null, outgoingHandle: null, type: "corner" });
  };
  const arc = (cx: number, cy: number, radius: number, start: number) => {
    if (radius === 0) return;
    let pieces = 1;
    while (radius * 0.000273 / pieces ** 6 > 0.01 && pieces < 64) pieces *= 2;
    const angle = Math.PI / (2 * pieces), k = 4 / 3 * Math.tan(angle / 4);
    for (let i = 0; i < pieces; i++) {
      const a = start + i * angle, b = a + angle;
      const previous = anchors.at(-1)!;
      previous.outgoingHandle = { x: -Math.sin(a) * radius * k, y: Math.cos(a) * radius * k };
      previous.type = "smooth";
      anchors.push({ point: { x: cx + Math.cos(b) * radius, y: cy + Math.sin(b) * radius },
        incomingHandle: { x: Math.sin(b) * radius * k, y: -Math.cos(b) * radius * k }, outgoingHandle: null, type: "smooth" });
    }
  };
  line(r.topLeft, 0); line(w - r.topRight, 0); arc(w - r.topRight, r.topRight, r.topRight, -Math.PI / 2);
  line(w, h - r.bottomRight); arc(w - r.bottomRight, h - r.bottomRight, r.bottomRight, 0);
  line(r.bottomLeft, h); arc(r.bottomLeft, h - r.bottomLeft, r.bottomLeft, Math.PI / 2);
  line(0, r.topLeft); arc(r.topLeft, r.topLeft, r.topLeft, Math.PI);
  if (anchors.length > 1 && Math.hypot(anchors.at(-1)!.point.x - anchors[0].point.x, anchors.at(-1)!.point.y - anchors[0].point.y) < 1e-8) {
    anchors[0].incomingHandle = anchors.pop()!.incomingHandle;
  }
  return { closed: true, anchors };
}

export function roundedRectanglePath(size: DesignSize, radius = 0, independent?: CornerRadii): string {
  const { anchors } = roundedRectangleSubpath(size, radius, independent);
  if (!anchors.length) return "";
  let d = `M${anchors[0].point.x} ${anchors[0].point.y}`;
  for (let i = 1; i <= anchors.length; i++) {
    const a = anchors[i - 1], b = anchors[i % anchors.length];
    if (a.outgoingHandle || b.incomingHandle) {
      d += `C${a.point.x + (a.outgoingHandle?.x ?? 0)} ${a.point.y + (a.outgoingHandle?.y ?? 0)} ${b.point.x + (b.incomingHandle?.x ?? 0)} ${b.point.y + (b.incomingHandle?.y ?? 0)} ${b.point.x} ${b.point.y}`;
    } else d += `L${b.point.x} ${b.point.y}`;
  }
  return d + "Z";
}
