import type { DesignCompositionSnapshot } from "../types/design-composition.js";
import type { AuthoredDesignLayerRecord } from "../types/design-layers.js";

/** Convert legacy sibling references into editable mask children without changing world geometry. */
export function normalizeMaskHierarchy(design: DesignCompositionSnapshot): DesignCompositionSnapshot {
  let layers = design.layers;
  const owners = new Map<string, string>();
  for (const mask of Object.values(design.layers)) {
    if (mask.kind !== "mask-group") continue;
    const ids = [mask.boundaryLayerId, ...mask.contentLayerIds];
    if (new Set(ids).size !== ids.length || ids.includes(mask.layerId)) throw new Error("The mask contains invalid or duplicate member references.");
    let changed = false;
    const placed = new Set<string>();
    const place = (id: string, operand = false): void => {
      if (placed.has(id)) return;
      placed.add(id);
      const member = design.layers[id];
      if (member === undefined || member.pageId !== mask.pageId ||
          (member.parentLayerId !== mask.layerId && member.parentLayerId !== mask.parentLayerId)) {
        throw new Error(`Mask ${mask.name} references a layer outside its authored hierarchy.`);
      }
      if (!operand) {
        const owner = owners.get(id);
        if (owner !== undefined && owner !== mask.layerId) throw new Error("A layer cannot belong to two mask groups.");
        owners.set(id, mask.layerId);
      }
      if (member.parentLayerId !== mask.layerId) {
        if (layers === design.layers) layers = { ...design.layers };
        const radians = mask.transform.rotationDegrees * Math.PI / 180;
        const cosine = Math.cos(radians), sine = Math.sin(radians);
        const x = member.transform.x - mask.transform.x, y = member.transform.y - mask.transform.y;
        layers[id] = { ...member, parentLayerId: mask.layerId, transform: {
          x: cosine * x + sine * y, y: -sine * x + cosine * y,
          rotationDegrees: member.transform.rotationDegrees - mask.transform.rotationDegrees,
        } } as AuthoredDesignLayerRecord;
        changed = true;
      }
      // Retained Boolean operands share the result's parent coordinate system.
      if (member.kind === "boolean") for (const operandId of member.operandLayerIds) place(operandId, true);
    };
    ids.forEach(id => place(id));
    if (changed) {
      const children = Object.values(layers).filter(layer => layer.parentLayerId === mask.layerId)
        .sort((a, b) => a.siblingOrder - b.siblingOrder || a.layerId.localeCompare(b.layerId));
      children.forEach((child, siblingOrder) => { layers[child.layerId] = { ...child, siblingOrder }; });
    }
  }
  return layers === design.layers ? design : { ...design, layers };
}
