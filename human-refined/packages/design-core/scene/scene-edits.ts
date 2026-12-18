import type { AuthoredDesignLayerRecord } from "../types/design-layers";
import type { DesignCompositionSnapshot } from "../types/design-composition";

const edits = new WeakMap<DesignCompositionSnapshot, { base: DesignCompositionSnapshot; ids: readonly string[]; resolved?: boolean }>();
export function recordSceneEdit(candidate: DesignCompositionSnapshot, base: DesignCompositionSnapshot, ids: readonly string[]): DesignCompositionSnapshot {
  if (Object.isFrozen(base.layers) && Object.isFrozen(candidate.layers)) edits.set(candidate, { base, ids: [...new Set(ids)] });
  return candidate;
}
export function recordedSceneEdit(candidate: DesignCompositionSnapshot, base: DesignCompositionSnapshot): readonly string[] | undefined {
  const edit = edits.get(candidate); return edit?.base === base ? edit.ids : undefined;
}
export function sceneEditBase(candidate: DesignCompositionSnapshot): DesignCompositionSnapshot | undefined { return edits.get(candidate)?.base; }
export function recordResolvedSceneEdit(candidate: DesignCompositionSnapshot, base: DesignCompositionSnapshot, ids: readonly string[]): DesignCompositionSnapshot {
  recordSceneEdit(candidate, base, ids); const edit = edits.get(candidate); if (edit !== undefined) edit.resolved = true; return candidate;
}
export function recordedResolvedSceneEdit(candidate: DesignCompositionSnapshot, base: DesignCompositionSnapshot): readonly string[] | undefined {
  const edit = edits.get(candidate); return edit?.base === base && edit.resolved ? edit.ids : undefined;
}
/** Includes unchanged records recreated while reindexing sibling rows. */
export function onlySiblingOrderChanged(before: AuthoredDesignLayerRecord | undefined, after: AuthoredDesignLayerRecord): boolean {
  if (before === undefined || Object.keys(before).length !== Object.keys(after).length) return false;
  const previous = before as unknown as Record<string, unknown>, next = after as unknown as Record<string, unknown>;
  return Object.keys(next).every(key => key === "siblingOrder" || next[key] === previous[key]);
}
/** Defensive copying with structural sharing keeps bounded history proportional to edits. */
export function captureImmutableTree<T>(previous: T, value: T): T {
  if (Object.is(previous, value)) return previous;
  if (value === null || typeof value !== "object") return value;
  if (previous === null || typeof previous !== "object" || Array.isArray(previous) !== Array.isArray(value)) return structuredClone(value);
  const before = previous as Record<string, unknown>; const after = value as Record<string, unknown>;
  const keys = Object.keys(after); let changed = keys.length !== Object.keys(before).length;
  const result: Record<string, unknown> = Array.isArray(value) ? [] as unknown as Record<string, unknown> : {};
  for (const key of keys) {
    result[key] = captureImmutableTree(before[key], after[key]);
    if (!Object.is(result[key], before[key]) || !Object.hasOwn(before, key)) changed = true;
  }
  return (changed ? result : previous) as T;
}
