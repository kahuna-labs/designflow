/** Logical geometry has no raster-derived maximum dimension. */
export function validLogicalDimensions(size: { width: number; height: number }): boolean {
  return Number.isFinite(size.width) && Number.isFinite(size.height) && size.width >= 0 && size.height >= 0;
}

export function validInstanceSizeOverride(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const { width, height } = value as { width?: unknown; height?: unknown };
  const valid = (axis: unknown) => typeof axis === "number" && Number.isFinite(axis) && axis >= 1;
  return (width !== undefined || height !== undefined) &&
    (width === undefined || valid(width)) && (height === undefined || valid(height));
}
