/** Opaque strings owned by plugins. They are never interpreted or executed. */
export interface PluginDataEntry { pluginID: string; key: string; value: string }
export interface PluginRelaunchEntry { pluginID: string; command: string; message: string; isDeleted: boolean }
export interface PluginMetadataFields {
  pluginData?: PluginDataEntry[];
  pluginRelaunchData?: PluginRelaunchEntry[];
}
export interface CornerRadii { topLeft: number; topRight: number; bottomRight: number; bottomLeft: number }
export type StrokeAlignment = "inside" | "center" | "outside";
export interface LayerExportPreset {
  format: "png" | "svg" | "pdf" | "jpg";
  constraint: { type: "scale" | "width" | "height"; value: number };
  suffix: string;
  contentsOnly: boolean;
  useAbsoluteBounds: boolean;
  /** Additional native options remain portable even when not renderable yet. */
  native?: Record<string, unknown>;
}
