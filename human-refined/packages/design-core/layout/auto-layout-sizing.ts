import type { AuthoredDesignLayerRecord } from "../types/design-layers.js";
import type { ChildSizingMode } from "../types/domain-identities.js";

export function autoLayoutChildSizing(layer: AuthoredDesignLayerRecord, axis: "width" | "height"): ChildSizingMode {
  const flow = layer.responsiveRules?.flowSizing?.[axis];
  if (flow !== undefined) return flow;
  if ((layer.kind === "frame" || layer.kind === "component-definition") && layer.layout.kind === "auto") {
    return axis === "width" ? layer.layout.widthSizing : layer.layout.heightSizing;
  }
  if (layer.kind === "text") {
    return (axis === "width" ? layer.widthMode === "auto" : layer.fixedHeight === undefined) ? "hug" : "fixed";
  }
  return "fixed";
}

export function participatesInAutoLayout(parent: AuthoredDesignLayerRecord | undefined): boolean {
  return (parent?.kind === "frame" || parent?.kind === "component-definition") && parent.layout.kind === "auto";
}
