type ContainerLayer = { kind: string; parentLayerId: string | null; containerRole?: string };

/** Sections organize screens without making them nested prototype screens. */
export function isCanvasScreen(design: { layers: Record<string, ContainerLayer> }, layer: ContainerLayer | undefined | null): boolean {
  if (layer == null || layer.kind !== "frame" || layer.containerRole === "section") return false;
  let parent = layer.parentLayerId; const visited = new Set<string>();
  while (parent !== null) {
    if (visited.has(parent)) return false;
    visited.add(parent); const container = design.layers[parent];
    if (container?.kind !== "frame" || container.containerRole !== "section") return false;
    parent = container.parentLayerId;
  }
  return true;
}
