import type { AuthoredDesignLayerRecord, DesignCompositionSnapshot } from "../domain/designModels.js";
import type { AuthoredDesignLayerIdentity, ComponentDefinitionIdentity } from "../domain/primitives.js";
import { ReusableComponentProcessor_A } from "../../../../packages/design-core/components/export-reusable-component-processor.js";
import { ResponsiveLayoutProcessor_A } from "../../../../packages/design-core/layout/export-responsive-layout-processor.js";
import { SharedTextLayoutRules_A } from "../../../../packages/design-core/text/export-shared-text-layout-rules.js";
import { IDENTITY, inverse, layerMatrix, multiply, type FigmaMatrix } from "./figma-geometry.js";

/** Measure each instance's overrides independently, without changing or emitting the measurement-only definitions. */
export async function resolveFigmaExportLayout(design: DesignCompositionSnapshot) {
  const occurrences = await new ReusableComponentProcessor_A().resolveCapturedComponents(design);
  const measured = structuredClone(design);
  const scopes = new Map(occurrences.map((occurrence, index) => [occurrence.instance.layerId, {
    definitionId: `figma-measure-definition-${index}` as ComponentDefinitionIdentity,
    layerIds: new Map(occurrence.definitionLayers.map((layer, childIndex) => [layer.layerId, `figma-measure-${index}-${childIndex}` as AuthoredDesignLayerIdentity])),
  }]));
  const rootSizes = new Map<string, NonNullable<(typeof occurrences)[number]["instance"]["sizeOverride"]>>();
  const scopedInstance = (layer: AuthoredDesignLayerRecord): AuthoredDesignLayerRecord => {
    const scope = scopes.get(layer.layerId);
    return layer.kind === "component-instance" && scope !== undefined ? { ...layer, component: { kind: "definition", definitionId: scope.definitionId } } : layer;
  };
  for (const layer of Object.values(measured.layers)) measured.layers[layer.layerId] = scopedInstance(layer);
  for (const occurrence of occurrences) {
    const scope = scopes.get(occurrence.instance.layerId)!;
    const rootLayerId = scope.layerIds.get(occurrence.rootLayerId)!;
    if (occurrence.instance.sizeOverride !== undefined) rootSizes.set(rootLayerId, occurrence.instance.sizeOverride);
    measured.componentDefinitions[scope.definitionId] = { definitionId: scope.definitionId, rootLayerId };
    for (const original of occurrence.definitionLayers) {
      const layer = structuredClone(scopedInstance(original));
      layer.layerId = scope.layerIds.get(original.layerId)!;
      layer.parentLayerId = original.layerId === occurrence.rootLayerId ? null : scope.layerIds.get(original.parentLayerId!)!;
      if (layer.kind === "component-definition") layer.definitionId = scope.definitionId;
      if (layer.kind === "boolean") layer.operandLayerIds = layer.operandLayerIds.map((id) => scope.layerIds.get(id)!);
      if (layer.kind === "mask-group") { layer.boundaryLayerId = scope.layerIds.get(layer.boundaryLayerId)!; layer.contentLayerIds = layer.contentLayerIds.map((id) => scope.layerIds.get(id)!); }
      measured.layers[layer.layerId] = layer;
    }
  }
  const geometry = await ResponsiveLayoutProcessor_A.resolveCapturedLayout(measured, SharedTextLayoutRules_A, rootSizes);
  const rawWorld = (id: string): FigmaMatrix => {
    const raw = geometry[id].transform;
    return { m00: raw.a, m01: raw.c, m02: raw.e, m10: raw.b, m11: raw.d, m12: raw.f };
  };
  const worlds = new Map<string, FigmaMatrix>();
  const world = (id: string): FigmaMatrix => {
    const cached = worlds.get(id); if (cached !== undefined) return cached;
    const layer = measured.layers[id];
    const parentWorld = layer.parentLayerId === null ? IDENTITY : world(layer.parentLayerId);
    let own = layerMatrix(layer.transform);
    const parent = layer.parentLayerId === null ? undefined : measured.layers[layer.parentLayerId];
    if ((parent?.kind === "frame" || parent?.kind === "component-definition") &&
        ((parent.layout.kind === "auto" && layer.visible) ||
          (parent.layout.kind === "free" && layer.responsiveRules?.constraints !== undefined &&
            (geometry[parent.layerId].size.width !== parent.size.width || geometry[parent.layerId].size.height !== parent.size.height)))) {
      // The export renderer rotates around the center and subtracts intrinsic
      // bounds. Recover its flow placement, then use the editor's origin rotation.
      const raw = multiply(inverse(rawWorld(parent.layerId)), rawWorld(id));
      const resolved = geometry[id]; const cx = resolved.size.width / 2; const cy = resolved.size.height / 2;
      const bx = resolved.localBounds.x + cx; const by = resolved.localBounds.y + cy;
      own = { ...own, m02: raw.m02 - cx + raw.m00 * bx + raw.m01 * by, m12: raw.m12 - cy + raw.m10 * bx + raw.m11 * by };
    }
    const result = layer.kind === "boolean" || layer.kind === "mask-group" ? parentWorld : multiply(parentWorld, own);
    worlds.set(id, result); return result;
  };
  return { geometry, occurrences, scopes, world };
}
