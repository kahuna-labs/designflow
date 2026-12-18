import type { TextLayerStyle } from "../types/design-geometry.js";

export function textFontWeight(style: TextLayerStyle): number {
  return style.fontWeight ?? (style.weight === "bold" ? 700 : 400);
}

export function textLineHeight(style: TextLayerStyle, automaticHeight: number): number {
  const lineHeight = style.lineHeight;
  if (lineHeight?.unit === "auto") return automaticHeight;
  if (lineHeight?.unit === "px") return lineHeight.value;
  return style.fontSize * ((lineHeight?.value ?? style.lineHeightPercent) / 100);
}

export function fontSettings(settings: Record<string, number | boolean> | undefined): string | undefined {
  return settings === undefined ? undefined : Object.entries(settings)
    .map(([tag, value]) => `${JSON.stringify(tag)} ${Number(value)}`).join(", ") || undefined;
}

export function layoutTextRows(
  text: string,
  rows: string[][],
  measure: (text: string) => number,
  style: TextLayerStyle,
  width: number | null,
  fixedHeight: number | undefined,
  metrics: { ascent: number; descent: number; lineGap?: number },
): import("../types/design-text-layout.js").TextLayoutResult {
  const { ascent, descent } = metrics;
  const lineHeight = textLineHeight(style, ascent + descent + (metrics.lineGap ?? 0));
  const paragraphSpacing = style.paragraphSpacing ?? 0;
  const measured = rows.map((paragraph) => paragraph.map((line) => ({ text: line, width: measure(line) })));
  const measuredWidth = width ?? Math.max(1, ...measured.flat().map((line) => line.width));
  const contentHeight = measured.flat().length * lineHeight + (rows.length - 1) * paragraphSpacing;
  const height = fixedHeight ?? contentHeight;
  const emptySpace = Math.max(0, height - contentHeight);
  let baseline = (lineHeight - ascent - descent) / 2 + ascent + (
    style.verticalAlignment === "center" ? emptySpace / 2 : style.verticalAlignment === "bottom" ? emptySpace : 0
  );
  const lines = measured.flatMap((paragraph) => {
    const result = paragraph.map((line, index) => {
      const x = style.horizontalAlignment === "center" ? (measuredWidth - line.width) / 2
        : style.horizontalAlignment === "right" ? measuredWidth - line.width : 0;
      const spaces = [...line.text.matchAll(/ /gu)].length;
      const wordSpacing = style.horizontalAlignment === "justify" && index < paragraph.length - 1 && spaces > 0
        ? Math.max(0, measuredWidth - line.width) / spaces : 0;
      const row = { ...line, x, baseline, ...(wordSpacing ? { wordSpacing } : {}) };
      baseline += lineHeight;
      return row;
    });
    baseline += paragraphSpacing;
    return result;
  });
  const size = { width: measuredWidth, height };
  return { text, lines, size, bounds: { x: 0, y: 0, ...size }, lineHeight, fontMetrics: { ascent, descent } };
}
