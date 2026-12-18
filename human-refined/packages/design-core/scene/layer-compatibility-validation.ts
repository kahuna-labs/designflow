const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const finitePositive = (value: unknown, zero = true) => typeof value === "number" && Number.isFinite(value) && (zero ? value >= 0 : value > 0);

/** Used at browser, saved-revision and package/server boundaries. */
export function validLayerCompatibility(value: unknown): boolean {
  if (!object(value)) return false;
  if (value.appearance !== undefined && !validLayerCompatibility(value.appearance)) return false;
  if (value.stroke !== undefined && value.stroke !== null && !validLayerCompatibility(value.stroke)) return false;
  if (value.cornerRadius !== undefined && !finitePositive(value.cornerRadius)) return false;
  if (value.cornerRadii !== undefined && (!object(value.cornerRadii) ||
      !["topLeft", "topRight", "bottomRight", "bottomLeft"].every(key => finitePositive((value.cornerRadii as Record<string, unknown>)[key])))) return false;
  if (value.cap !== undefined && !["butt", "round", "square"].includes(String(value.cap))) return false;
  if (value.alignment !== undefined && !["inside", "center", "outside"].includes(String(value.alignment))) return false;
  if (value.pluginData !== undefined && (!Array.isArray(value.pluginData) || !value.pluginData.every(entry => object(entry) &&
      ["pluginID", "key", "value"].every(key => typeof entry[key] === "string")))) return false;
  if (value.pluginRelaunchData !== undefined && (!Array.isArray(value.pluginRelaunchData) || !value.pluginRelaunchData.every(entry => object(entry) &&
      ["pluginID", "command", "message"].every(key => typeof entry[key] === "string") && typeof entry.isDeleted === "boolean"))) return false;
  if (value.exportPresets !== undefined && (!Array.isArray(value.exportPresets) || !value.exportPresets.every(preset => object(preset) &&
      ["png", "jpg", "svg", "pdf"].includes(String(preset.format)) && object(preset.constraint) &&
      ["scale", "width", "height"].includes(String(preset.constraint.type)) && finitePositive(preset.constraint.value, false) &&
      typeof preset.suffix === "string" && typeof preset.contentsOnly === "boolean" && typeof preset.useAbsoluteBounds === "boolean" &&
      (preset.native === undefined || object(preset.native))))) return false;
  return true;
}

export function assertLayerCompatibility(value: unknown): void {
  if (!validLayerCompatibility(value)) throw new TypeError("Invalid plugin metadata, corner radii, stroke alignment or export preset.");
}
