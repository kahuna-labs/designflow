import { resourceBudgets } from "./resource-budgets.js";

export function rasterPixelDimensions(size: { width: number; height: number }, scale: number) {
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

export function rasterDimensionsWithinBudget(size: { width: number; height: number }): boolean {
  const { width, height } = rasterPixelDimensions(size, 1);
  return Number.isFinite(width) && Number.isFinite(height) && width <= resourceBudgets.maxRasterExportDimension &&
    height <= resourceBudgets.maxRasterExportDimension && width * height * 4 <= resourceBudgets.maxRasterExportBytes;
}

export function rasterExportBudgetMessage(): string {
  return `PNG output exceeds the configured raster budget (${resourceBudgets.maxRasterExportDimension.toLocaleString()} pixels per axis and ${(resourceBudgets.maxRasterExportBytes / 1048576).toLocaleString()} MiB of RGBA pixels). Reduce export scale or export SVG/PDF.`;
}

/** Changes raster sampling only; logical bounds and authored geometry remain intact. */
export function fittedRasterExportScale(sizes: readonly { width: number; height: number }[]): number {
  let scale = 1;
  for (const size of sizes) {
    const width = Math.max(1, size.width), height = Math.max(1, size.height);
    const axisBudget = resourceBudgets.maxRasterExportDimension;
    const memoryScale = Math.sqrt(resourceBudgets.maxRasterExportBytes / 4) / Math.sqrt(width + 1) / Math.sqrt(height + 1);
    scale = Math.min(scale, axisBudget / width, axisBudget / height, memoryScale);
  }
  return scale;
}
