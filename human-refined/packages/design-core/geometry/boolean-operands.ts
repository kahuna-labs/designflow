/** Retained operand closure for compound edits; no geometry is flattened. */
export function collectBooleanOperandIds<T extends string>(
  layers: Readonly<Record<string, { kind: string; operandLayerIds?: readonly T[] }>>,
  operandIds: readonly T[],
): T[] {
  const ids = new Set<T>(), active = new Set<T>();
  const visit = (id: T): void => {
    if (active.has(id)) throw new TypeError("The Boolean operand relationships contain a cycle.");
    if (ids.has(id)) return;
    const layer = layers[id];
    if (layer === undefined) throw new TypeError(`Boolean operand ${id} does not exist.`);
    active.add(id);
    if (layer.kind === "boolean") for (const child of layer.operandLayerIds ?? []) visit(child);
    active.delete(id);
    ids.add(id);
  };
  operandIds.forEach(visit);
  return [...ids];
}
