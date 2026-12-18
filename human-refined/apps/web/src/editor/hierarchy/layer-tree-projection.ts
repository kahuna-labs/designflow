import type { AuthoredDesignLayerRecord, AuthoredComponentInstanceLayer } from "../../models/authored-design";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index";

export interface LayerFilter { query: string; type: string; visibility: string; locking: string }
export const emptyLayerFilter: LayerFilter = { query: "", type: "all", visibility: "all", locking: "all" };
export interface LayerTreeRow { key: string; layer: AuthoredDesignLayerRecord; parent: string | null; depth: number; instance?: AuthoredComponentInstanceLayer }
export function layerTreeProjection(design: DesignCompositionSnapshot, pageId: string, expanded: ReadonlySet<string>, filter: LayerFilter): { rows: LayerTreeRow[]; matches: number } {
  const index = getDesignIndex(design); const rows: LayerTreeRow[] = [];
  const filtering = Object.entries(filter).some(([key, value]) => key === "query" ? Boolean(value.trim()) : value !== "all");
  const visit = (layer: AuthoredDesignLayerRecord, parent: string | null, depth: number, instance?: AuthoredComponentInstanceLayer): void => {
    const key = instance === undefined ? layer.layerId : `${instance.layerId}:${layer.logicalDescendantId ?? layer.layerId}`;
    rows.push({ key, layer, parent, depth, ...(instance === undefined ? {} : { instance }) });
    if (!filtering && !expanded.has(layer.layerId)) return;
    for (const child of index.children.get(layer.layerId) ?? []) visit(child, key, depth + 1, instance);
    if (layer.kind === "component-instance") {
      const ref = layer.component; const definitionId = ref.kind === "definition" ? ref.definitionId : design.variantFamilies[ref.familyId]?.definitionIdsByMemberId[ref.memberId];
      const definition = definitionId === undefined ? undefined : design.componentDefinitions[definitionId];
      if (definition !== undefined) for (const child of index.children.get(definition.rootLayerId) ?? []) visit(child, key, depth + 1, layer);
    }
  };
  for (const layer of index.roots.get(pageId) ?? []) visit(layer, null, 0);
  if (!filtering) return { rows, matches: rows.length };
  const query = filter.query.trim().toLocaleLowerCase(); const byKey = new Map(rows.map((row) => [row.key, row])); const included = new Set<string>(); let matches = 0;
  for (const row of rows) {
    const layer = row.layer; const type = layer.kind === "frame" && layer.containerRole === "section" ? "section" : layer.kind;
    if ((query && !layer.name.toLocaleLowerCase().includes(query)) || (filter.type !== "all" && filter.type !== type) ||
        (filter.visibility !== "all" && (filter.visibility === "visible") !== layer.visible) ||
        (filter.locking !== "all" && (filter.locking === "locked") !== layer.locked)) continue;
    matches++;
    let current: LayerTreeRow | undefined = row;
    while (current !== undefined && !included.has(current.key)) { included.add(current.key); current = current.parent === null ? undefined : byKey.get(current.parent); }
  }
  return { rows: rows.filter((row) => included.has(row.key)), matches };
}
