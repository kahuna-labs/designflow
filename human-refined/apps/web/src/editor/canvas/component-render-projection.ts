import { fontLibraryVersion } from "../../data/api/font-library-interface";
import { freeze } from "immer";
import type { AuthoredComponentInstanceLayer, AuthoredDesignLayerRecord } from "../../models/authored-design";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { AuthoredDesignLayerIdentity } from "../../models/design-primitives";
import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index.js";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor.js";

type Cache = { records: AuthoredDesignLayerRecord[]; projections: Map<string, DesignCompositionSnapshot> };
const templates = new WeakMap<AuthoredDesignLayerRecord, Cache>();

/** A transient render projection, never committed to the document or history. */
export function componentRenderProjection(design: DesignCompositionSnapshot, instance: AuthoredComponentInstanceLayer,
  rootId: AuthoredDesignLayerIdentity): DesignCompositionSnapshot {
  const index = getDesignIndex(design); const root = index.layers.get(rootId);
  if (root === undefined) throw new Error("The component render root is unavailable.");
  const records: AuthoredDesignLayerRecord[] = []; const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visited.has(id)) return; visited.add(id); const layer = index.layers.get(id);
    if (layer === undefined) throw new Error("The component render hierarchy is incomplete.");
    records.push(layer);
    for (const child of index.children.get(id) ?? []) visit(child.layerId);
    if (layer.kind === "boolean") for (const operandId of layer.operandLayerIds) visit(operandId);
    if (layer.kind === "mask-group") for (const memberId of [layer.boundaryLayerId, ...layer.contentLayerIds]) visit(memberId);
    if (layer.kind === "component-instance") {
      const reference = layer.component; const definitionId = reference.kind === "definition" ? reference.definitionId
        : design.variantFamilies[reference.familyId]?.definitionIdsByMemberId[reference.memberId];
      const definition = definitionId === undefined ? undefined : design.componentDefinitions[definitionId];
      if (definition === undefined) throw new Error("A nested component definition is unavailable.");
      visit(definition.rootLayerId);
    }
  };
  visit(rootId);
  const immutable = Object.isFrozen(design.layers) && records.every(Object.isFrozen) &&
    [design.pages, design.componentDefinitions, design.variantFamilies, design.imageSourceIds, design.prototype].every(Object.isFrozen);
  let cache = immutable ? templates.get(root) : undefined;
  if (cache === undefined || cache.records.length !== records.length || cache.records.some((record, i) => record !== records[i])) {
    cache = { records, projections: new Map() }; if (immutable) templates.set(root, cache);
  }
  const signature = JSON.stringify([fontLibraryVersion(), instance.sizeOverride, instance.overrides.filter(override => override.property === "text" || override.property === "visibility")]);
  const cached = cache.projections.get(signature); if (cached !== undefined) return cached;
  const selected = { ...design, layers: Object.fromEntries(records.map(layer => [layer.layerId, layer])) };
  const scope = freeze(immutable ? selected : structuredClone(selected), true);
  const projection = freeze(new ResponsiveLayoutProcessor().resolveComponentOccurrence(scope, instance, rootId), true);
  if (cache.projections.size >= 32) cache.projections.delete(cache.projections.keys().next().value!);
  cache.projections.set(signature, projection); return projection;
}
