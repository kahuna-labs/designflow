import { collectBooleanOperandIds } from "../../../../../packages/design-core/geometry/boolean-operands.js";
import { componentRenderProjection } from "./component-render-projection";
import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index";
import { produce } from "immer";
import { recordSceneEdit } from "../../../../../packages/design-core/scene/scene-edits";
import type { AuthoredDesignLayerRecord } from "../../models/authored-design";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { DesignPoint, DesignRect } from "../../models/design-primitives";
import { PaperJsGeometryAdapter } from "../../../../../packages/renderer/geometry/paper-js-geometry-adapter";
import { SharedTextLayoutRules } from "../../../../../packages/design-core/text/shared-text-layout-rules";

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const resizeHandles: ResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
export type CanvasMatrix = { a: number; b: number; c: number; d: number; e: number; f: number };
const identity: CanvasMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
export function composeCanvasMatrices(parent: CanvasMatrix, own: CanvasMatrix): CanvasMatrix {
  return {
    a: parent.a * own.a + parent.c * own.b, b: parent.b * own.a + parent.d * own.b,
    c: parent.a * own.c + parent.c * own.d, d: parent.b * own.c + parent.d * own.d,
    e: parent.a * own.e + parent.c * own.f + parent.e, f: parent.b * own.e + parent.d * own.f + parent.f,
  };
}
export function inverseCanvasMatrix(matrix: CanvasMatrix): CanvasMatrix {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  return { a: matrix.d / determinant, b: -matrix.b / determinant, c: -matrix.c / determinant, d: matrix.a / determinant,
    e: (matrix.c * matrix.f - matrix.d * matrix.e) / determinant, f: (matrix.b * matrix.e - matrix.a * matrix.f) / determinant };
}
const geometry = new PaperJsGeometryAdapter();
function isSizedLayer(layer: AuthoredDesignLayerRecord): layer is Extract<AuthoredDesignLayerRecord,
  { kind: "frame" | "component-definition" | "rectangle" | "ellipse" | "polygon" | "image" }> {
  return layer.kind === "frame" || layer.kind === "component-definition" || layer.kind === "rectangle" ||
    layer.kind === "ellipse" || layer.kind === "polygon" || layer.kind === "image";
}
export function canvasTransformPoint(matrix: CanvasMatrix, point: DesignPoint): DesignPoint {
  return { x: matrix.a * point.x + matrix.c * point.y + matrix.e, y: matrix.b * point.x + matrix.d * point.y + matrix.f };
}
export function canvasLayerMatrix(layer: AuthoredDesignLayerRecord): CanvasMatrix {
  const angle = layer.transform.rotationDegrees * Math.PI / 180;
  return { a: Math.cos(angle), b: Math.sin(angle), c: -Math.sin(angle), d: Math.cos(angle), e: layer.transform.x, f: layer.transform.y };
}
export function canvasWorldMatrix(design: DesignCompositionSnapshot, id: string): CanvasMatrix {
  const layer = design.layers[id];
  if (layer === undefined) throw new Error("The transform target no longer exists.");
  const parent = layer.parentLayerId === null ? identity : canvasWorldMatrix(design, layer.parentLayerId);
  // Boolean contours already contain the retained operands' parent-space transforms.
  if (layer.kind === "boolean") return parent;
  const own = canvasLayerMatrix(layer);
  return {
    a: parent.a * own.a + parent.c * own.b, b: parent.b * own.a + parent.d * own.b,
    c: parent.a * own.c + parent.c * own.d, d: parent.b * own.c + parent.d * own.d,
    e: parent.a * own.e + parent.c * own.f + parent.e, f: parent.b * own.e + parent.d * own.f + parent.f,
  };
}
export function rectCorners(bounds: DesignRect): DesignPoint[] {
  return [{ x: bounds.x, y: bounds.y }, { x: bounds.x + bounds.width, y: bounds.y },
    { x: bounds.x + bounds.width, y: bounds.y + bounds.height }, { x: bounds.x, y: bounds.y + bounds.height }];
}
function boundsOf(points: DesignPoint[]): DesignRect {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
export function canvasLocalBounds(design: DesignCompositionSnapshot, id: string, text = new SharedTextLayoutRules()): DesignRect {
  const layer = design.layers[id];
  if (layer === undefined) throw new Error("The transform target no longer exists.");
  if (isSizedLayer(layer)) return { x: 0, y: 0, ...layer.size };
  if (layer.kind === "text") return { x: 0, y: 0, ...text.measureTextDraft(layer, layer.text).size };
  if (layer.kind === "line") return boundsOf([layer.start, layer.end]);
  if (layer.kind === "vector-path" || layer.kind === "boolean") return geometry.getEditableLayerBounds(design, layer.layerId);
  if (layer.kind === "component-instance") {
    const reference = layer.component;
    const definitionId = reference.kind === "definition" ? reference.definitionId
      : design.variantFamilies[reference.familyId]?.definitionIdsByMemberId[reference.memberId];
    const definition = Object.values(design.componentDefinitions).find(item => item.definitionId === definitionId);
    if (definition === undefined) return { x: 0, y: 0, width: 0, height: 0 };
    const occurrence = componentRenderProjection(design, layer, definition.rootLayerId);
    return canvasLocalBounds(occurrence, definition.rootLayerId, text);
  }
  const retained = getDesignIndex(design).booleanByOperand;
  const children = (getDesignIndex(design).children.get(id) ?? []).filter(child => child.visible &&
    (layer.kind === "mask-group" ? child.layerId === layer.boundaryLayerId : !retained.has(child.layerId)));
  return boundsOf(children.flatMap(child => rectCorners(canvasLocalBounds(design, child.layerId, text))
    .map(point => canvasTransformPoint(child.kind === "boolean" ? identity : canvasLayerMatrix(child), point))));
}
export function canvasBoundsThroughMatrix(bounds: DesignRect, matrix: CanvasMatrix): DesignRect {
  return boundsOf(rectCorners(bounds).map(point => canvasTransformPoint(matrix, point)));
}
export function canvasWorldBounds(design: DesignCompositionSnapshot, id: string, text?: SharedTextLayoutRules): DesignRect {
  return canvasBoundsThroughMatrix(canvasLocalBounds(design, id, text), canvasWorldMatrix(design, id));
}
export function canvasResizeMode(design: DesignCompositionSnapshot, layer: AuthoredDesignLayerRecord): "free" | "uniform" | "none" {
  if (layer.kind === "component-instance") return "none";
  if (layer.kind !== "group" && layer.kind !== "mask-group" && layer.kind !== "boolean") return "free";
  const visited = new Set<string>();
  let uniform = false, blocked = false;
  const inspect = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    const item = design.layers[id];
    if (item === undefined) { blocked = true; return; }
    if (item.locked || item.kind === "component-instance") blocked = true;
    if (item.kind === "text" || Math.abs(item.transform.rotationDegrees % 360) > 1e-8 ||
      ((item.kind === "frame" || item.kind === "component-definition") && item.layout.kind === "auto")) uniform = true;
    for (const child of (getDesignIndex(design).children.get(id) ?? [])) inspect(child.layerId);
    if (item.kind === "boolean") item.operandLayerIds.forEach(inspect);
  };
  for (const child of (getDesignIndex(design).children.get(layer.layerId) ?? [])) inspect(child.layerId);
  if (layer.kind === "boolean") layer.operandLayerIds.forEach(inspect);
  return blocked ? "none" : uniform ? "uniform" : "free";
}
export function supportedResizeHandles(layer: AuthoredDesignLayerRecord, bounds: DesignRect, design?: DesignCompositionSnapshot): ResizeHandle[] {
  if (layer.locked || !layer.visible || layer.kind === "component-instance") return [];
  if (layer.kind === "text") return ["e", "w"];
  const mode = design === undefined ? "free" : canvasResizeMode(design, layer);
  if (mode === "none") return [];
  if (mode === "uniform") return bounds.width > 0 && bounds.height > 0 ? ["nw", "ne", "se", "sw"] : [];
  return resizeHandles.filter(handle =>
    (bounds.width > 0 || !/[ew]/.test(handle)) && (bounds.height > 0 || !/[ns]/.test(handle)));
}
export function resizedBounds(bounds: DesignRect, handle: ResizeHandle, delta: DesignPoint, proportional: boolean): DesignRect {
  let width = bounds.width + (handle.includes("e") ? delta.x : handle.includes("w") ? -delta.x : 0);
  let height = bounds.height + (handle.includes("s") ? delta.y : handle.includes("n") ? -delta.y : 0);
  if (proportional && bounds.width > 0 && bounds.height > 0) {
    const sx = width / bounds.width, sy = height / bounds.height;
    const factor = !/[ns]/.test(handle) || Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
    width = bounds.width * factor; height = bounds.height * factor;
  }
  return {
    x: bounds.x + (handle.includes("w") ? bounds.width - width : proportional && !/[ew]/.test(handle) ? (bounds.width - width) / 2 : 0),
    y: bounds.y + (handle.includes("n") ? bounds.height - height : proportional && !/[ns]/.test(handle) ? (bounds.height - height) / 2 : 0), width, height,
  };
}

/** Scales editable geometry, retaining identities, hierarchy, paths and source references. */
function scaleLayer(design: DesignCompositionSnapshot, id: string, sx: number, sy: number, visited = new Set<string>()): void {
  if (visited.has(id)) return;
  visited.add(id);
  const layer = design.layers[id];
  if (layer === undefined || layer.locked) throw new Error("Unlock the affected layers before resizing their geometry.");
  if (layer.kind === "component-instance") throw new Error("Resize this component's main definition instead.");
  if (isSizedLayer(layer)) layer.size = { width: layer.size.width * sx, height: layer.size.height * sy };
  if (layer.kind === "text") {
    layer.style.fontSize *= sx;
    layer.style.letterSpacing *= sx;
    if (layer.fixedWidth !== null) layer.fixedWidth *= sx;
  }
  if (layer.kind === "line") {
    layer.start = { x: layer.start.x * sx, y: layer.start.y * sy };
    layer.end = { x: layer.end.x * sx, y: layer.end.y * sy };
  }
  if (layer.kind === "vector-path") layer.subpaths = layer.subpaths.map(subpath => ({ ...subpath,
    anchors: subpath.anchors.map(anchor => ({ ...anchor,
      point: { x: anchor.point.x * sx, y: anchor.point.y * sy },
      incomingHandle: anchor.incomingHandle === null ? null : { x: anchor.incomingHandle.x * sx, y: anchor.incomingHandle.y * sy },
      outgoingHandle: anchor.outgoingHandle === null ? null : { x: anchor.outgoingHandle.x * sx, y: anchor.outgoingHandle.y * sy },
    })),
  }));
  if ((layer.kind === "frame" || layer.kind === "component-definition") && layer.layout.kind === "auto") {
    layer.layout.gap *= sx;
    layer.layout.padding = Object.fromEntries(Object.entries(layer.layout.padding).map(([side, value]) => [side, value * sx])) as typeof layer.layout.padding;
  }
  const children = (getDesignIndex(design).children.get(id) ?? []);
  for (const child of children) {
    child.transform = { ...child.transform, x: child.transform.x * sx, y: child.transform.y * sy };
    scaleLayer(design, child.layerId, sx, sy, visited);
  }
}
export function resizeCanvasGeometry(base: DesignCompositionSnapshot, id: string, bounds: DesignRect, next: DesignRect): DesignCompositionSnapshot {
  if (!Object.values(next).every(Number.isFinite) || next.width < 0 || next.height < 0 ||
    (bounds.width > 0 && next.width < 1) || (bounds.height > 0 && next.height < 1))
    throw new Error("Keep the resize handle on its side of the opposite edge; dimensions must be at least 1.");
  const original = base.layers[id];
  if (original?.kind === "frame" && original.containerRole === "section") {
    const children = getDesignIndex(base).children.get(id) ?? [];
    const candidate = produce(base, draft => {
      const section = draft.layers[id]!;
      const dx = next.x - bounds.x, dy = next.y - bounds.y, own = canvasLayerMatrix(section);
      section.transform.x += own.a * dx + own.c * dy; section.transform.y += own.b * dx + own.d * dy;
      if (section.kind === "frame") section.size = { width: next.width, height: next.height };
      for (const child of children) { const item = draft.layers[child.layerId]!; item.transform.x -= dx; item.transform.y -= dy; }
    });
    return recordSceneEdit(candidate, base, [id, ...children.map(child => child.layerId)]);
  }
  const design = structuredClone(base), layer = design.layers[id];
  if (layer === undefined) throw new Error("The resized layer no longer exists.");
  const dx = next.x - bounds.x, dy = next.y - bounds.y;
  const sx = bounds.width === 0 ? 1 : next.width / bounds.width, sy = bounds.height === 0 ? 1 : next.height / bounds.height;
  const own = canvasLayerMatrix(layer);
  if (layer.kind === "boolean") {
    for (const operandId of collectBooleanOperandIds(design.layers, layer.operandLayerIds)) {
      const operand = design.layers[operandId];
      if (operand === undefined) throw new Error("A Boolean operand no longer exists.");
      if (operand.kind === "boolean") continue;
      operand.transform = { ...operand.transform, x: next.x + (operand.transform.x - bounds.x) * sx, y: next.y + (operand.transform.y - bounds.y) * sy };
      scaleLayer(design, operandId, sx, sy);
    }
    return design;
  }
  layer.transform = { ...layer.transform, x: layer.transform.x + own.a * dx + own.c * dy, y: layer.transform.y + own.b * dx + own.d * dy };
  if (isSizedLayer(layer)) layer.size = { width: next.width, height: next.height };
  else if (layer.kind === "text") {
    layer.widthMode = "fixed";
    layer.fixedWidth = next.width;
    const parent = layer.parentLayerId === null ? undefined : design.layers[layer.parentLayerId];
    if ((parent?.kind === "frame" || parent?.kind === "component-definition") &&
        parent.layout.kind === "auto" && Math.abs(next.width - bounds.width) > 1e-8) {
      layer.responsiveRules = {
        ...layer.responsiveRules,
        flowSizing: { width: "fixed", height: layer.responsiveRules?.flowSizing?.height ?? "fixed" },
      };
    }
  }
  else if (layer.kind === "vector-path") {
    const result = geometry.resizeVectorPath(layer, { width: next.width, height: next.height });
    if (result.status === "failure") throw new Error(result.reason);
    design.layers[id] = result.value;
  } else if (layer.kind === "line") {
    layer.start = { x: bounds.x + (layer.start.x - bounds.x) * sx, y: bounds.y + (layer.start.y - bounds.y) * sy };
    layer.end = { x: bounds.x + (layer.end.x - bounds.x) * sx, y: bounds.y + (layer.end.y - bounds.y) * sy };
  } else if (layer.kind === "group" || layer.kind === "mask-group") {
    for (const child of (getDesignIndex(design).children.get(id) ?? [])) {
      child.transform = { ...child.transform, x: bounds.x + (child.transform.x - bounds.x) * sx, y: bounds.y + (child.transform.y - bounds.y) * sy };
      scaleLayer(design, child.layerId, sx, sy);
    }
  }
  return design;
}
export function rotateCanvasGeometry(base: DesignCompositionSnapshot, id: string, bounds: DesignRect, deltaDegrees: number): DesignCompositionSnapshot {
  const design = structuredClone(base), layer = design.layers[id];
  if (layer === undefined || !Number.isFinite(deltaDegrees)) throw new Error("The rotation is invalid.");
  const localCenter = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const center = layer.kind === "boolean" ? localCenter : canvasTransformPoint(canvasLayerMatrix(layer), localCenter);
  if (layer.kind === "boolean") {
    const angle = deltaDegrees * Math.PI / 180;
    for (const operandId of collectBooleanOperandIds(design.layers, layer.operandLayerIds)) {
      const operand = design.layers[operandId];
      if (operand === undefined || operand.locked) throw new Error("Unlock the Boolean operands before rotating.");
      if (operand.kind === "boolean") continue;
      const x = operand.transform.x - center.x, y = operand.transform.y - center.y;
      operand.transform = { x: center.x + Math.cos(angle) * x - Math.sin(angle) * y,
        y: center.y + Math.sin(angle) * x + Math.cos(angle) * y, rotationDegrees: operand.transform.rotationDegrees + deltaDegrees };
    }
  }
  const rotationDegrees = ((layer.transform.rotationDegrees + deltaDegrees) % 360 + 360) % 360;
  const radians = rotationDegrees * Math.PI / 180;
  layer.transform = { rotationDegrees,
    x: center.x - Math.cos(radians) * localCenter.x + Math.sin(radians) * localCenter.y,
    y: center.y - Math.sin(radians) * localCenter.x - Math.cos(radians) * localCenter.y };
  return design;
}
