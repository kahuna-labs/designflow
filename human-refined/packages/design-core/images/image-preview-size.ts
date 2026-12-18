export const maxImageSourceDimension = 4096;

/** The preview and its allocation estimate use the same oriented dimensions. */
export function imagePreviewSize(source: { width: number; height: number }, longEdge: number) {
  const scale = Math.min(1, longEdge / Math.max(source.width, source.height));
  return {
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale)),
  };
}
