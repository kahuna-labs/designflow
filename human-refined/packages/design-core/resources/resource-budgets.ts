/** Shared installation budgets; the authenticated API publishes its configured values. */
export interface ResourceBudgets {
  maxDocumentLayers: number;
  maxDocumentPages: number;
  maxComponentDefinitions: number;
  maxVariantFamilies: number;
  maxVariantsPerFamily: number;
  maxComponentInstances: number;
  maxResolvedOccurrences: number;
  maxDocumentJsonBytes: number;
  maxAssetMetadataBytes: number;
  maxDocumentSourceBytes: number;
  maxAccountStorageBytes: number;
  maxImportMemoryBytes: number;
  maxImageSourceBytes: number;
  maxDecodedImageBytes: number;
  maxThumbnailCacheBytes: number;
  maxRasterExportDimension: number;
  maxRasterExportBytes: number;
  maxRasterEffectDimension: number;
}
const MiB = 1024 * 1024;
export const defaultResourceBudgets: Readonly<ResourceBudgets> = Object.freeze({
  maxDocumentLayers: 50_000, maxDocumentPages: 1_000,
  maxComponentDefinitions: 5_000, maxVariantFamilies: 1_000, maxVariantsPerFamily: 1_000,
  maxComponentInstances: 20_000, maxResolvedOccurrences: 500_000,
  maxDocumentJsonBytes: 128 * MiB, maxAssetMetadataBytes: 32 * MiB,
  maxDocumentSourceBytes: 512 * MiB, maxAccountStorageBytes: 2 * 1024 * MiB,
  maxImportMemoryBytes: 2 * 1024 * MiB, maxImageSourceBytes: 20 * MiB,
  maxDecodedImageBytes: 64 * MiB, maxThumbnailCacheBytes: 32 * MiB,
  maxRasterExportDimension: 8192, maxRasterExportBytes: 256 * MiB, maxRasterEffectDimension: 4096,
});
export function resourceBudgetsFromEnvironment(environment: Readonly<Record<string, string | undefined>>): ResourceBudgets {
  const result = { ...defaultResourceBudgets };
  for (const key of Object.keys(result) as Array<keyof ResourceBudgets>) {
    const variable = `DESIGNFLOW_${key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`;
    const raw = environment[variable]; if (raw === undefined || raw === "") continue;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${variable} must be a positive safe integer.`);
    result[key] = value;
  }
  return result;
}
const environment = (globalThis as typeof globalThis & { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
export const resourceBudgets: ResourceBudgets = resourceBudgetsFromEnvironment(environment);
export function configureResourceBudgets(values: ResourceBudgets): void {
  const normalized = { ...values };
  // These additive raster settings are absent from older API responses.
  for (const key of ["maxRasterExportDimension", "maxRasterExportBytes", "maxRasterEffectDimension"] as const) {
    if (normalized[key] === undefined) normalized[key] = defaultResourceBudgets[key];
  }
  for (const key of Object.keys(defaultResourceBudgets) as Array<keyof ResourceBudgets>) {
    if (!Number.isSafeInteger(normalized[key]) || normalized[key] < 1) throw new Error(`The server returned an invalid resource budget: ${key}.`);
  }
  Object.assign(resourceBudgets, normalized);
}
export function assertDocumentResourceBudget(design: { layers: Record<string, unknown>; pages: unknown[]; imageSourceIds: unknown[]; componentDefinitions?: Record<string, unknown>; variantFamilies?: Record<string, { memberValues: Record<string, unknown>; definitionIdsByMemberId?: Record<string, string> }> }): void {
  if (Object.keys(design.layers).length > resourceBudgets.maxDocumentLayers) throw new Error(`The document exceeds the ${resourceBudgets.maxDocumentLayers.toLocaleString()}-layer installation budget.`);
  if (design.pages.length > resourceBudgets.maxDocumentPages) throw new Error("The document exceeds the installation page budget.");
  const layers = Object.values(design.layers) as Array<{ layerId: string; kind: string; parentLayerId: string | null; component?: { kind: string; definitionId?: string; familyId?: string; memberId?: string } }>;
  const instances = layers.filter(layer => layer.kind === "component-instance");
  if (instances.length > resourceBudgets.maxComponentInstances) throw new Error("Component instances exceed the installation budget.");
  if (Object.keys(design.componentDefinitions ?? {}).length > resourceBudgets.maxComponentDefinitions) throw new Error("Component definitions exceed the installation budget.");
  if (Object.keys(design.variantFamilies ?? {}).length > resourceBudgets.maxVariantFamilies) throw new Error("Variant families exceed the installation budget.");
  for (const family of Object.values(design.variantFamilies ?? {})) if (Object.keys(family.memberValues).length > resourceBudgets.maxVariantsPerFamily) throw new Error("Variant members exceed the installation budget.");
  if (instances.length) {
    const byId = new Map(layers.map(layer => [layer.layerId, layer]));
    const children = new Map<string, string[]>();
    for (const layer of layers) if (layer.parentLayerId !== null) { const siblings = children.get(layer.parentLayerId) ?? []; siblings.push(layer.layerId); children.set(layer.parentLayerId, siblings); }
    const counts = new Map<string, number>(); const active = new Set<string>();
    const reference = (layer: typeof layers[number]): string | undefined => layer.component?.kind === "definition" ? layer.component.definitionId
      : design.variantFamilies?.[layer.component?.familyId ?? ""]?.definitionIdsByMemberId?.[layer.component?.memberId ?? ""];
    const count = (id: string): number => {
      const cached = counts.get(id); if (cached !== undefined) return cached;
      if (active.has(id)) throw new Error("Component occurrence hierarchy contains a cycle.");
      active.add(id); let total = 1;
      for (const child of children.get(id) ?? []) total += count(child);
      const layer = byId.get(id); const definitionId = layer?.kind === "component-instance" ? reference(layer) : undefined;
      const definition = design.componentDefinitions?.[definitionId ?? ""] as { rootLayerId: string } | undefined;
      if (definition !== undefined) total += count(definition.rootLayerId);
      active.delete(id); counts.set(id, total); return total;
    };
    let resolved = 0;
    for (const instance of instances) {
      const definition = design.componentDefinitions?.[reference(instance) ?? ""] as { rootLayerId: string } | undefined;
      if (definition !== undefined) resolved += count(definition.rootLayerId);
      if (resolved > resourceBudgets.maxResolvedOccurrences) throw new Error("Resolved component occurrences exceed the installation memory budget.");
    }
  }
  if (design.imageSourceIds.length * 128 > resourceBudgets.maxAssetMetadataBytes) throw new Error("Image references exceed the asset metadata memory budget.");
}
