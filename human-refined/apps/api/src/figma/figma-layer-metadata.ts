import type { NodeChange } from "@open-pencil/kiwi/fig/codec";
import type { LayerExportPreset, PluginMetadataFields } from "../../../../packages/design-core/types/layer-compatibility.js";

export function importPluginMetadata(node: NodeChange): PluginMetadataFields {
  return {
    ...(node.pluginData === undefined ? {} : { pluginData: structuredClone(node.pluginData) }),
    ...(node.pluginRelaunchData === undefined ? {} : { pluginRelaunchData: structuredClone(node.pluginRelaunchData) }),
  };
}
export function exportPluginMetadata(node: NodeChange, metadata: PluginMetadataFields): void {
  if (metadata.pluginData !== undefined) node.pluginData = structuredClone(metadata.pluginData);
  if (metadata.pluginRelaunchData !== undefined) node.pluginRelaunchData = structuredClone(metadata.pluginRelaunchData);
}
export function importExportPresets(node: NodeChange, warn: (property: string, message: string) => void): LayerExportPreset[] | undefined {
  if (node.exportSettings === undefined) return undefined;
  return node.exportSettings.flatMap(value => {
    const raw = value as Record<string, unknown>;
    const formats = { PNG: "png", JPEG: "jpg", SVG: "svg", PDF: "pdf", 0: "png", 1: "jpg", 2: "svg", 3: "pdf" } as const;
    const format = formats[raw.imageType as keyof typeof formats];
    if (!format) { warn("exportSettings.imageType", "This export preset format is unsupported."); return []; }
    const constraint = raw.constraint as { type?: unknown; value?: unknown } | undefined;
    const types = { CONTENT_SCALE: "scale", CONTENT_WIDTH: "width", CONTENT_HEIGHT: "height", 0: "scale", 1: "width", 2: "height" } as const;
    const type = types[(constraint?.type ?? "CONTENT_SCALE") as keyof typeof types];
    const amount = constraint?.value ?? 1;
    if (!type || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
      warn("exportSettings.constraint", "This export preset has an unsupported size constraint."); return [];
    }
    return [{ format, constraint: { type, value: amount }, suffix: typeof raw.suffix === "string" ? raw.suffix : "",
      contentsOnly: raw.contentsOnly !== false, useAbsoluteBounds: raw.useAbsoluteBounds === true, native: structuredClone(raw) }];
  });
}
export function exportPresets(presets: readonly LayerExportPreset[]): unknown[] {
  return presets.map(preset => ({ ...preset.native,
    imageType: { png: "PNG", jpg: "JPEG", svg: "SVG", pdf: "PDF" }[preset.format], suffix: preset.suffix,
    constraint: { type: { scale: "CONTENT_SCALE", width: "CONTENT_WIDTH", height: "CONTENT_HEIGHT" }[preset.constraint.type], value: preset.constraint.value },
    contentsOnly: preset.contentsOnly, useAbsoluteBounds: preset.useAbsoluteBounds,
  }));
}
