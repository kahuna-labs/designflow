import type { DesignCompositionSnapshot } from "../types/design-composition";
import type { AuthoredDesignLayerRecord } from "../types/design-layers";
import { freeze } from "immer";
import { recordSceneEdit } from "./scene-edits.js";

export interface DesignIndex {
  layers: ReadonlyMap<string, AuthoredDesignLayerRecord>;
  keys: ReadonlyMap<string, string>;
  children: ReadonlyMap<string, readonly AuthoredDesignLayerRecord[]>;
  roots: ReadonlyMap<string, readonly AuthoredDesignLayerRecord[]>;
  maskByMember: ReadonlyMap<string, Extract<AuthoredDesignLayerRecord, { kind: "mask-group" }>>;
  booleanByOperand: ReadonlyMap<string, Extract<AuthoredDesignLayerRecord, { kind: "boolean" }>>;
  autoLayoutIds: readonly string[];
}
const indexes = new WeakMap<DesignCompositionSnapshot["layers"], DesignIndex>();
/** One linear index per immutable authored snapshot; mutable proposals are never cached. */
export function getDesignIndex(design: DesignCompositionSnapshot): DesignIndex {
  const cached = indexes.get(design.layers); if (cached !== undefined) return cached;
  const layers = new Map<string, AuthoredDesignLayerRecord>(); const keys = new Map<string, string>();
  const children = new Map<string, AuthoredDesignLayerRecord[]>(); const roots = new Map<string, AuthoredDesignLayerRecord[]>();
  const maskByMember = new Map<string, Extract<AuthoredDesignLayerRecord, { kind: "mask-group" }>>();
  const booleanByOperand = new Map<string, Extract<AuthoredDesignLayerRecord, { kind: "boolean" }>>(); const autoLayoutIds: string[] = [];
  for (const [key, layer] of Object.entries(design.layers)) {
    if (layers.has(layer.layerId)) throw new Error(`Layer identity ${layer.layerId} is duplicated.`);
    layers.set(layer.layerId, layer); keys.set(layer.layerId, key);
    const map = layer.parentLayerId === null ? roots : children; const parent = layer.parentLayerId ?? layer.pageId;
    const siblings = map.get(parent) ?? []; siblings.push(layer); map.set(parent, siblings);
    if ((layer.kind === "frame" || layer.kind === "component-definition") && layer.layout.kind === "auto") autoLayoutIds.push(layer.layerId);
    if (layer.kind === "mask-group") for (const id of [layer.boundaryLayerId, ...layer.contentLayerIds]) maskByMember.set(id, layer);
    if (layer.kind === "boolean") for (const id of layer.operandLayerIds) booleanByOperand.set(id, layer);
  }
  const order = (a: AuthoredDesignLayerRecord, b: AuthoredDesignLayerRecord): number => a.siblingOrder - b.siblingOrder || a.layerId.localeCompare(b.layerId);
  for (const siblings of [...children.values(), ...roots.values()]) siblings.sort(order);
  const index = { layers, keys, children, roots, maskByMember, booleanByOperand, autoLayoutIds };
  if (Object.isFrozen(design.layers)) indexes.set(design.layers, index);
  return index;
}
export function replaceDesignLayer(design: DesignCompositionSnapshot, layer: AuthoredDesignLayerRecord): DesignCompositionSnapshot {
  const key = design.layers[layer.layerId]?.layerId === layer.layerId ? layer.layerId : getDesignIndex(design).keys.get(layer.layerId);
  if (key === undefined) throw new Error(`Layer ${layer.layerId} is unavailable.`);
  const candidate = Object.isFrozen(design.layers)
    ? Object.freeze({ ...design, layers: Object.freeze({ ...design.layers, [key]: freeze(layer, true) }) })
    : { ...design, layers: { ...design.layers, [key]: layer } };
  return recordSceneEdit(candidate, design, [layer.layerId]);
}
