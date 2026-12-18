import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { AuthoredDesignLayerIdentity } from "../../models/design-primitives";

export function hasLockedLayerPath(design: DesignCompositionSnapshot, id: string): boolean {
  const visited = new Set<string>();
  let layer = getDesignIndex(design).layers.get(id);
  if (layer === undefined) return true;
  while (layer !== undefined) {
    if (visited.has(layer.layerId) || layer.locked) return true;
    visited.add(layer.layerId);
    layer = layer.parentLayerId === null ? undefined : getDesignIndex(design).layers.get(layer.parentLayerId!);
  }
  return false;
}

export function layerOperationMembers(design: DesignCompositionSnapshot, id: AuthoredDesignLayerIdentity, visited = new Set<AuthoredDesignLayerIdentity>()): Set<AuthoredDesignLayerIdentity> {
  if (visited.has(id)) return visited;
  visited.add(id);
  const layer = getDesignIndex(design).layers.get(id);
  (getDesignIndex(design).children.get(id) ?? []).forEach((item) => layerOperationMembers(design, item.layerId, visited));
  if (layer?.kind === "boolean") layer.operandLayerIds.forEach((operandId) => layerOperationMembers(design, operandId, visited));
  return visited;
}

export function canEditLayerSubtree(design: DesignCompositionSnapshot, id: AuthoredDesignLayerIdentity): boolean {
  return [...layerOperationMembers(design, id)].every((member) => !hasLockedLayerPath(design, member));
}

export function unlockedDeletionRoots(design: DesignCompositionSnapshot, selectedIds: AuthoredDesignLayerIdentity[]): AuthoredDesignLayerIdentity[] {
  const selected = new Set(selectedIds);
  return [...selected].filter((id) => {
    let layer = getDesignIndex(design).layers.get(id);
    const visited = new Set<string>();
    while (layer?.parentLayerId != null) {
      if (selected.has(layer.parentLayerId) || visited.has(layer.parentLayerId)) return false;
      visited.add(layer.parentLayerId);
      layer = getDesignIndex(design).layers.get(layer.parentLayerId!);
    }
    return canEditLayerSubtree(design, id);
  });
}
