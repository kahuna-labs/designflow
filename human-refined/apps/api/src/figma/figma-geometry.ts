import type { NodeChange } from "@open-pencil/kiwi/fig/codec";
import { encodePathCommandsBlob, encodeVectorNetworkBlob, resolveVectorNetwork } from "@open-pencil/fig/node-change";
import type { DesignPoint, VectorAnchor, VectorSubpath } from "../domain/designModels.js";

export interface FigmaMatrix { m00: number; m01: number; m02: number; m10: number; m11: number; m12: number }
export const IDENTITY: FigmaMatrix = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
export function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
export function guid(value: unknown): string | null {
  const candidate = record(value);
  return Number.isInteger(candidate.sessionID) && Number.isInteger(candidate.localID)
    ? `${String(candidate.sessionID)}:${String(candidate.localID)}` : null;
}
export function matrix(value: unknown): FigmaMatrix {
  const raw = record(value);
  return { m00: finite(raw.m00, 1), m01: finite(raw.m01), m02: finite(raw.m02),
    m10: finite(raw.m10), m11: finite(raw.m11, 1), m12: finite(raw.m12) };
}
export function multiply(a: FigmaMatrix, b: FigmaMatrix): FigmaMatrix {
  return { m00: a.m00 * b.m00 + a.m01 * b.m10, m01: a.m00 * b.m01 + a.m01 * b.m11,
    m02: a.m00 * b.m02 + a.m01 * b.m12 + a.m02,
    m10: a.m10 * b.m00 + a.m11 * b.m10, m11: a.m10 * b.m01 + a.m11 * b.m11,
    m12: a.m10 * b.m02 + a.m11 * b.m12 + a.m12 };
}
export function inverse(m: FigmaMatrix): FigmaMatrix {
  const determinant = m.m00 * m.m11 - m.m01 * m.m10;
  if (Math.abs(determinant) < 1e-12) throw new Error("A Figma transform is singular.");
  return { m00: m.m11 / determinant, m01: -m.m01 / determinant, m10: -m.m10 / determinant,
    m11: m.m00 / determinant, m02: (m.m01 * m.m12 - m.m11 * m.m02) / determinant,
    m12: (m.m10 * m.m02 - m.m00 * m.m12) / determinant };
}
export function transform(m: FigmaMatrix, p: DesignPoint, vector = false): DesignPoint {
  return { x: m.m00 * p.x + m.m01 * p.y + (vector ? 0 : m.m02),
    y: m.m10 * p.x + m.m11 * p.y + (vector ? 0 : m.m12) };
}
export function layerMatrix(value: { x: number; y: number; rotationDegrees: number }): FigmaMatrix {
  const radians = value.rotationDegrees * Math.PI / 180;
  return { m00: Math.cos(radians), m01: -Math.sin(radians), m02: value.x,
    m10: Math.sin(radians), m11: Math.cos(radians), m12: value.y };
}
export function layerTransform(m: FigmaMatrix): { x: number; y: number; rotationDegrees: number } {
  return { x: m.m02, y: m.m12, rotationDegrees: Math.atan2(m.m10, m.m00) * 180 / Math.PI };
}

function point(value: { x: number; y: number }): DesignPoint { return { x: value.x, y: value.y }; }
function anchor(p: DesignPoint): VectorAnchor { return { point: p, incomingHandle: null, outgoingHandle: null, type: "corner" }; }
function ensureClosedAnchorCount(subpath: VectorSubpath): VectorSubpath {
  if (!subpath.closed || subpath.anchors.length !== 2) return subpath;
  const [a, b] = subpath.anchors;
  const average = (p: DesignPoint, q: DesignPoint): DesignPoint => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const relative = (p: DesignPoint, origin: DesignPoint): DesignPoint => ({ x: p.x - origin.x, y: p.y - origin.y });
  const c1 = { x: a.point.x + (a.outgoingHandle?.x ?? 0), y: a.point.y + (a.outgoingHandle?.y ?? 0) };
  const c2 = { x: b.point.x + (b.incomingHandle?.x ?? 0), y: b.point.y + (b.incomingHandle?.y ?? 0) };
  const q0 = average(a.point, c1); const q1 = average(c1, c2); const q2 = average(c2, b.point);
  const r0 = average(q0, q1); const r1 = average(q1, q2); const midpoint = average(r0, r1);
  a.outgoingHandle = relative(q0, a.point); b.incomingHandle = relative(q2, b.point);
  subpath.anchors.splice(1, 0, { point: midpoint, incomingHandle: relative(r0, midpoint), outgoingHandle: relative(r1, midpoint), type: "smooth" });
  return subpath;
}

/** Convert connected Bézier segments, including holes, into native editable subpaths. */
export function importVector(node: NodeChange, blobs: Uint8Array[], residual = IDENTITY): VectorSubpath[] {
  const network = resolveVectorNetwork(node, blobs);
  if (network !== null && network.segments.length > 0) {
    if (network.vertices.length > 100_000 || network.segments.length > 100_000) throw new Error("The Figma vector exceeds the supported geometry limit.");
    const used = new Set<number>();
    const subpaths: VectorSubpath[] = [];
    const walk = (indices: number[]): void => {
      if (indices.length === 0) return;
      const first = network.segments[indices[0]];
      if (first === undefined) throw new Error("A Figma vector references a missing segment.");
      const next = network.segments[indices[1]];
      const reverse = next !== undefined && next.start !== first.end && next.end !== first.end;
      const start = reverse ? first.end : first.start;
      let vertexIndex = start;
      const startVertex = network.vertices[start];
      if (startVertex === undefined) throw new Error("A Figma vector references a missing vertex.");
      const anchors = [anchor(transform(residual, point(startVertex)))];
      anchors[0].type = startVertex.handleMirroring === "NONE" ? "corner" : "smooth";
      for (const index of indices) {
        const segment = network.segments[index];
        if (segment === undefined) throw new Error("A Figma vector references a missing segment.");
        const forward = segment.start === vertexIndex;
        if (!forward && segment.end !== vertexIndex) throw new Error("A Figma vector region contains disconnected segments.");
        const destination = forward ? segment.end : segment.start;
        const vertex = network.vertices[destination];
        if (vertex === undefined) throw new Error("A Figma vector references a missing vertex.");
        const current = anchors[anchors.length - 1];
        current.outgoingHandle = transform(residual, forward ? segment.tangentStart : segment.tangentEnd, true);
        const incoming = transform(residual, forward ? segment.tangentEnd : segment.tangentStart, true);
        if (destination === start && index === indices[indices.length - 1]) anchors[0].incomingHandle = incoming;
        else anchors.push({ ...anchor(transform(residual, point(vertex))), incomingHandle: incoming, type: vertex.handleMirroring === "NONE" ? "corner" : "smooth" });
        used.add(index);
        vertexIndex = destination;
      }
      const closed = vertexIndex === start;
      if (anchors.length >= 2) subpaths.push(ensureClosedAnchorCount({ closed, anchors }));
    };
    for (const region of network.regions) for (const loop of region.loops) walk(loop);
    // Open paths and networks without explicit filled regions remain editable.
    while (used.size < network.segments.length) {
      const indices: number[] = [];
      let index = network.segments.findIndex((_segment, i) => !used.has(i));
      const first = network.segments[index];
      let end = first.end;
      indices.push(index);
      const localUsed = new Set(indices);
      while ((index = network.segments.findIndex((segment, i) => !used.has(i) && !localUsed.has(i) && (segment.start === end || segment.end === end))) >= 0) {
        const segment = network.segments[index];
        end = segment.start === end ? segment.end : segment.start;
        indices.push(index); localUsed.add(index);
      }
      walk(indices);
    }
    return subpaths;
  }
  return (node.fillGeometry?.length ? node.fillGeometry : node.strokeGeometry ?? [])
    .flatMap((geometry) => geometry.commandsBlob === undefined ? [] : decodeCommands(blobs[geometry.commandsBlob], residual));
}

function decodeCommands(bytes: Uint8Array | undefined, residual: FigmaMatrix): VectorSubpath[] {
  if (bytes === undefined) throw new Error("A Figma vector is missing its geometry bytes.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  let current: VectorSubpath | undefined;
  const result: VectorSubpath[] = [];
  const readPoint = (): DesignPoint => {
    if (offset + 8 > bytes.length) throw new Error("Truncated Figma path geometry.");
    const p = { x: view.getFloat32(offset, true), y: -view.getFloat32(offset + 4, true) };
    offset += 8; return transform(residual, p);
  };
  while (offset < bytes.length) {
    const command = bytes[offset++];
    if (command === 0) {
      if (current !== undefined) {
        current.closed = true;
        const first = current.anchors[0]; const last = current.anchors[current.anchors.length - 1];
        if (current.anchors.length > 2 && first.point.x === last.point.x && first.point.y === last.point.y) { first.incomingHandle = last.incomingHandle; current.anchors.pop(); }
      }
      continue;
    }
    if (command === 1) { current = { closed: false, anchors: [anchor(readPoint())] }; result.push(current); continue; }
    if (current === undefined) throw new Error("A Figma path has no starting point.");
    if (command === 2) current.anchors.push(anchor(readPoint()));
    else if (command === 4) {
      const control1 = readPoint(); const control2 = readPoint(); const end = readPoint();
      const previous = current.anchors[current.anchors.length - 1];
      previous.outgoingHandle = { x: control1.x - previous.point.x, y: control1.y - previous.point.y };
      current.anchors.push({ ...anchor(end), incomingHandle: { x: control2.x - end.x, y: control2.y - end.y } });
    } else throw new Error(`Unsupported Figma path command ${command}.`);
  }
  return result.filter((subpath) => subpath.anchors.length >= 2).map(ensureClosedAnchorCount);
}

export function exportVector(subpaths: VectorSubpath[], blobs: Uint8Array[]): Pick<NodeChange, "vectorData" | "fillGeometry" | "strokeGeometry"> {
  const network: Parameters<typeof encodeVectorNetworkBlob>[0] = { vertices: [], segments: [], regions: [] };
  const geometry: NonNullable<NodeChange["fillGeometry"]> = [];
  const fillCommands: Parameters<typeof encodePathCommandsBlob>[0] = [];
  const fillLoops: number[][] = [];
  for (const subpath of subpaths) {
    if (subpath.anchors.length < 2) continue;
    const start = network.vertices.length;
    network.vertices.push(...subpath.anchors.map((entry) => ({ ...entry.point, handleMirroring: entry.type === "smooth" ? "ANGLE" as const : "NONE" as const })));
    const loop: number[] = [];
    const segmentCount = subpath.closed ? subpath.anchors.length : subpath.anchors.length - 1;
    const commands: Parameters<typeof encodePathCommandsBlob>[0] = [{ type: "M", ...subpath.anchors[0].point }];
    for (let i = 0; i < segmentCount; i++) {
      const nextIndex = (i + 1) % subpath.anchors.length;
      const a = subpath.anchors[i]; const b = subpath.anchors[nextIndex];
      loop.push(network.segments.length);
      network.segments.push({ start: start + i, end: start + nextIndex,
        tangentStart: a.outgoingHandle ?? { x: 0, y: 0 }, tangentEnd: b.incomingHandle ?? { x: 0, y: 0 } });
      if (a.outgoingHandle !== null || b.incomingHandle !== null) commands.push({ type: "C",
        x1: a.point.x + (a.outgoingHandle?.x ?? 0), y1: a.point.y + (a.outgoingHandle?.y ?? 0),
        x2: b.point.x + (b.incomingHandle?.x ?? 0), y2: b.point.y + (b.incomingHandle?.y ?? 0), ...b.point });
      else commands.push({ type: "L", ...b.point });
    }
    if (subpath.closed) { fillLoops.push(loop); commands.push({ type: "Z" }); fillCommands.push(...commands); }
    const path = { windingRule: "ODD", commandsBlob: blobs.length };
    geometry.push(path);
    blobs.push(encodePathCommandsBlob(commands));
  }
  const fillGeometry: NonNullable<NodeChange["fillGeometry"]> = [];
  if (fillLoops.length) {
    network.regions.push({ windingRule: "EVENODD", loops: fillLoops });
    fillGeometry.push({ windingRule: "ODD", commandsBlob: blobs.length });
    blobs.push(encodePathCommandsBlob(fillCommands));
  }
  const vectorNetworkBlob = blobs.length;
  blobs.push(encodeVectorNetworkBlob(network));
  return { vectorData: { vectorNetworkBlob }, fillGeometry, strokeGeometry: geometry };
}
