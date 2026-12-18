import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { EditorLayerSelectionReference } from "../../models/runtime-projections";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor";

/** UI eligibility only; the layout processor still validates the complete command. */
export function autoLayoutSelectionAction(
  design: DesignCompositionSnapshot,
  selection: readonly EditorLayerSelectionReference[],
): { kind: "enable" | "wrap" | "existing"; reason?: undefined } | { kind?: undefined; reason: string } {
  if (selection.length === 0) return { reason: "Select a frame or sibling layers." };
  if (selection.some((reference) => reference.kind !== "authored-layer")) {
    return { reason: "Linked component descendants cannot be wrapped." };
  }
  const layers = selection.map((reference) => reference.kind === "authored-layer"
    ? getDesignIndex(design).layers.get(reference.layerId) : undefined);
  const first = layers[0];
  if (first === undefined || layers.some((layer) => layer === undefined)) {
    return { reason: "The selected layers are unavailable." };
  }
  if (new Set(selection.map((reference) => reference.kind === "authored-layer" ? reference.layerId : "")).size !== selection.length) {
    return { reason: "Select distinct sibling layers." };
  }
  for (const layer of layers) {
    let current = layer;
    const visited = new Set<string>();
    while (current !== undefined && !visited.has(current.layerId)) {
      if (current.locked) return { reason: "Unlock the selection and its parent containers first." };
      visited.add(current.layerId);
      const parentId = current.parentLayerId;
      current = parentId === null ? undefined : getDesignIndex(design).layers.get(parentId);
    }
  }
  if (layers.some(layer => layer?.kind === "frame" && layer.containerRole === "section")) return { reason: "Sections organize canvas content; use a frame for auto layout." };
  if (layers.length === 1 && (first.kind === "frame" || first.kind === "component-definition")) {
    return { kind: first.layout.kind === "auto" ? "existing" : "enable" };
  }
  if (layers.some((layer) => layer?.kind === "component-instance" || layer?.kind === "component-definition")) {
    return { reason: "Linked component layers cannot be wrapped." };
  }
  if (layers.some((layer) => layer?.pageId !== first.pageId || layer.parentLayerId !== first.parentLayerId)) {
    return { reason: "Select layers from the same page and parent." };
  }
  return { kind: "wrap" };
}

export function resolveAddAutoLayout(
  design: DesignCompositionSnapshot,
  selection: readonly EditorLayerSelectionReference[],
) {
  const action = autoLayoutSelectionAction(design, selection);
  if (action.reason !== undefined) return { accepted: false as const, reason: action.reason };
  const ids = selection.flatMap((reference) => reference.kind === "authored-layer" ? [reference.layerId] : []);
  const processor = new ResponsiveLayoutProcessor(undefined, design);
  if (action.kind === "wrap") {
    const result = processor.wrapSelectedSiblings(ids);
    return result.accepted
      ? { accepted: true as const, command: result.command, frameId: result.frame.layerId }
      : { accepted: false as const, reason: result.issue?.message ?? "The selection cannot be wrapped." };
  }
  const frameId = ids[0]!;
  if (action.kind === "existing") return { accepted: true as const, frameId, command: undefined };
  const result = processor.setAutoLayoutEnabled(frameId, true);
  return result.accepted
    ? { accepted: true as const, command: result.command, frameId }
    : { accepted: false as const, reason: result.reason ?? "Auto layout cannot be added to this frame." };
}
