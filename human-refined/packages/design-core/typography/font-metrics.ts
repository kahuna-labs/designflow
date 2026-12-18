import type { Font } from "fontkit";
import type { TextLayerStyle } from "../types/design-geometry.js";
import { normalizedFontFamily, type FontFaceRecord, type InstalledFontFamily } from "./font-catalog.js";
import { textFontWeight } from "./text-style.js";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function selectFontFace(family: InstalledFontFamily, style: TextLayerStyle): FontFaceRecord | undefined {
  const weight = textFontWeight(style);
  const distance = (face: FontFaceRecord) => {
    const axis = face.axes.wght;
    const nearest = axis ? Math.min(axis.max, Math.max(axis.min, weight)) : face.weight;
    return Math.abs(weight - nearest) + (face.italic === style.italic ? 0 : 1000);
  };
  return [...family.faces].sort((a, b) => distance(a) - distance(b))[0];
}

export class FontMetricsRegistry {
  private readonly fonts = new Map<string, Font>();
  private readonly variations = new Map<string, Font>();

  register(face: FontFaceRecord, font: Font): void {
    this.fonts.set(face.id, font);
  }

  resolve(face: FontFaceRecord, style: TextLayerStyle): Font | undefined {
    const font = this.fonts.get(face.id);
    if (!font || Object.keys(face.axes).length === 0) return font;
    const axes = Object.fromEntries(Object.entries(face.axes).map(([tag, axis]) => [tag,
      Math.min(axis.max, Math.max(axis.min, style.fontAxes?.[tag] ?? (tag === "wght" ? textFontWeight(style) : axis.default))),
    ]));
    const key = JSON.stringify([face.id, axes]);
    const existing = this.variations.get(key);
    if (existing) return existing;
    const variant = font.getVariation(axes);
    if (this.variations.size >= 128) this.variations.delete(this.variations.keys().next().value!);
    this.variations.set(key, variant);
    return variant;
  }
}

interface FontRunMetrics {
  width: number;
  ascent: number;
  descent: number;
  lineGap: number;
}

const runMetrics = new WeakMap<Font, Map<string, FontRunMetrics>>();

export function measureFontRun(text: string, style: TextLayerStyle, font: Font): FontRunMetrics {
  let cache = runMetrics.get(font);
  if (!cache) {
    cache = new Map();
    runMetrics.set(font, cache);
  }
  const key = JSON.stringify([text, style.fontSize, style.letterSpacing, style.fontFeatures]);
  const existing = cache.get(key);
  if (existing) return existing;
  const scale = style.fontSize / font.unitsPerEm;
  const spacingCount = style.letterSpacing === 0 ? 0 : Math.max(0, Array.from(graphemes.segment(text)).length - 1);
  const metrics = {
    width: font.layout(text, style.fontFeatures).advanceWidth * scale + spacingCount * style.letterSpacing,
    ascent: font.ascent * scale,
    descent: Math.abs(font.descent) * scale,
    lineGap: font.lineGap * scale,
  };
  if (cache.size >= 4096) cache.delete(cache.keys().next().value!);
  cache.set(key, metrics);
  return metrics;
}

const browserFamilies = new Map<string, InstalledFontFamily>();
const browserFonts = new FontMetricsRegistry();

export function registerBrowserFont(family: InstalledFontFamily, face: FontFaceRecord, font: Font): void {
  browserFonts.register(face, font);
  browserFamilies.set(normalizedFontFamily(family.name), family);
}

export function measureBrowserFont(text: string, style: TextLayerStyle) {
  if (!style.fontFamily) return undefined;
  const family = browserFamilies.get(normalizedFontFamily(style.fontFamily));
  const face = family && selectFontFace(family, style);
  const font = face && browserFonts.resolve(face, style);
  return font && measureFontRun(text, style, font);
}
