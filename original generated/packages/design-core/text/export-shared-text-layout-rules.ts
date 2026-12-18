import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as fontkit from "fontkit";
import type { Font, FontCollection } from "fontkit";
import type { DesignSize, TextLayerStyle } from "../types/design-geometry.js";
import type { TextLayoutResult } from "../types/design-text-layout.js";

export type { TextLayoutResult } from "../types/design-text-layout.js";

type FontAssetKey =
  | "sans-serif:regular:normal"
  | "sans-serif:regular:italic"
  | "sans-serif:bold:normal"
  | "sans-serif:bold:italic"
  | "serif:regular:normal"
  | "serif:regular:italic"
  | "serif:bold:normal"
  | "serif:bold:italic"
  | "monospace:regular:normal"
  | "monospace:regular:italic"
  | "monospace:bold:normal"
  | "monospace:bold:italic";
type FontFace = Font;

interface LoadedFontAsset {
  font: FontFace;
  bytes: Buffer;
  filePath: string;
  familyName: string;
}

export interface BundledTextFontAsset {
  familyName: string;
  filePath: string;
  bytes: Uint8Array;
}

interface TextToken {
  value: string;
  isWhitespace: boolean;
}

const fontAssetUrls: Record<FontAssetKey, URL> = {
  "sans-serif:regular:normal": new URL("../../fonts/LiberationSans-Regular.ttf", import.meta.url),
  "sans-serif:regular:italic": new URL("../../fonts/LiberationSans-Italic.ttf", import.meta.url),
  "sans-serif:bold:normal": new URL("../../fonts/LiberationSans-Bold.ttf", import.meta.url),
  "sans-serif:bold:italic": new URL("../../fonts/LiberationSans-BoldItalic.ttf", import.meta.url),
  "serif:regular:normal": new URL("../../fonts/LiberationSerif-Regular.ttf", import.meta.url),
  "serif:regular:italic": new URL("../../fonts/LiberationSerif-Italic.ttf", import.meta.url),
  "serif:bold:normal": new URL("../../fonts/LiberationSerif-Bold.ttf", import.meta.url),
  "serif:bold:italic": new URL("../../fonts/LiberationSerif-BoldItalic.ttf", import.meta.url),
  "monospace:regular:normal": new URL("../../fonts/LiberationMono-Regular.ttf", import.meta.url),
  "monospace:regular:italic": new URL("../../fonts/LiberationMono-Italic.ttf", import.meta.url),
  "monospace:bold:normal": new URL("../../fonts/LiberationMono-Bold.ttf", import.meta.url),
  "monospace:bold:italic": new URL("../../fonts/LiberationMono-BoldItalic.ttf", import.meta.url),
};

const combiningMarkPattern = /\p{Mark}/u;
const whitespacePattern = /^\s+$/u;
let loadedFontAssets: Map<FontAssetKey, LoadedFontAsset> | null = null;

function isStandaloneFont(
  font: Font | FontCollection,
): font is Font {
  return (
    font.type === "TTF" ||
    font.type === "WOFF" ||
    font.type === "WOFF2"
  );
}

function resolveFontAssetKey(properties: TextLayerStyle): FontAssetKey {
  const slant = properties.italic ? "italic" : "normal";
  return (properties.family + ":" + properties.weight + ":" + slant) as FontAssetKey;
}

function isGraphemeExtension(codePoint: string): boolean {
  const value = codePoint.codePointAt(0)!;

  return (
    combiningMarkPattern.test(codePoint) ||
    (value >= 0xfe00 && value <= 0xfe0f) ||
    (value >= 0xe0100 && value <= 0xe01ef) ||
    (value >= 0x1f3fb && value <= 0x1f3ff) ||
    (value >= 0xe0020 && value <= 0xe007f)
  );
}

function isRegionalIndicator(codePoint: string): boolean {
  const value = codePoint.codePointAt(0)!;
  return value >= 0x1f1e6 && value <= 0x1f1ff;
}

function splitGraphemes(value: string): string[] {
  const codePoints = Array.from(value);
  const graphemes: string[] = [];
  let current = "";
  let regionalIndicatorCount = 0;

  for (const codePoint of codePoints) {
    const shouldJoin =
      current.length === 0 ||
      isGraphemeExtension(codePoint) ||
      codePoint === "\u200d" ||
      current.endsWith("\u200d") ||
      (isRegionalIndicator(codePoint) && regionalIndicatorCount % 2 === 1);

    if (!shouldJoin) {
      graphemes.push(current);
      current = "";
      regionalIndicatorCount = 0;
    }

    current += codePoint;

    if (isRegionalIndicator(codePoint)) {
      regionalIndicatorCount += 1;
    } else if (!isGraphemeExtension(codePoint) && codePoint !== "\u200d") {
      regionalIndicatorCount = 0;
    }
  }

  if (current.length > 0) {
    graphemes.push(current);
  }

  return graphemes;
}

function tokenizeParagraph(paragraph: string): TextToken[] {
  const tokens: TextToken[] = [];

  for (const grapheme of splitGraphemes(paragraph)) {
    const isWhitespace = whitespacePattern.test(grapheme);
    const previousToken = tokens[tokens.length - 1];

    if (previousToken?.isWhitespace === isWhitespace) {
      previousToken.value += grapheme;
    } else {
      tokens.push({ value: grapheme, isWhitespace });
    }
  }

  return tokens;
}

function wrapParagraph(
  paragraph: string,
  width: number,
  measure: (value: string) => number,
): string[] {
  const lines: string[] = [];
  let line = "";

  for (const token of tokenizeParagraph(paragraph)) {
    if (measure(line + token.value) <= width) {
      line += token.value;
      continue;
    }

    if (line.length > 0) {
      lines.push(line);
      line = "";
    }

    for (const grapheme of splitGraphemes(token.value)) {
      if (line.length > 0 && measure(line + grapheme) > width) {
        lines.push(line);
        line = "";
      }

      line += grapheme;
    }
  }

  lines.push(line);
  return lines;
}

function resolveLines(
  text: string,
  assignedWidth: number | null,
  measure: (value: string) => number,
): string[] {
  const paragraphs = text.split(/\r\n|[\r\n\u2028\u2029]/u);

  if (assignedWidth === null) {
    return paragraphs;
  }

  return paragraphs.flatMap((paragraph) =>
    wrapParagraph(paragraph, assignedWidth, measure),
  );
}

function validateStyle(properties: TextLayerStyle): void {
  if (!Number.isFinite(properties.fontSize) || properties.fontSize <= 0) {
    throw new RangeError("Text font size must be a finite positive value.");
  }
  if (
    !Number.isFinite(properties.lineHeightPercent) ||
    properties.lineHeightPercent <= 0
  ) {
    throw new RangeError("Text line height must be a finite positive percentage.");
  }
  if (!Number.isFinite(properties.letterSpacing)) {
    throw new RangeError("Text letter spacing must be finite.");
  }
}

function validateAssignedWidth(assignedWidth: number | null): void {
  if (
    assignedWidth !== null &&
    (!Number.isFinite(assignedWidth) || assignedWidth <= 0)
  ) {
    throw new RangeError("Assigned text width must be a finite positive value.");
  }
}

function getLoadedFont(properties: TextLayerStyle): LoadedFontAsset {
  SharedTextLayoutRules_A.initializeBundledFonts();
  const font = loadedFontAssets?.get(resolveFontAssetKey(properties));

  if (font === undefined) {
    throw new Error("The requested bundled text font is unavailable.");
  }

  return font;
}

function measureWithFont(
  text: string,
  properties: TextLayerStyle,
  font: FontFace,
): number {
  const scale = properties.fontSize / font.unitsPerEm;
  const advanceWidth = font.layout(text).advanceWidth * scale;
  const spacingCount = Math.max(0, splitGraphemes(text).length - 1);
  return advanceWidth + spacingCount * properties.letterSpacing;
}

function layoutText(
  text: string,
  properties: TextLayerStyle,
  assignedWidth: number | null,
): TextLayoutResult {
  validateStyle(properties);
  validateAssignedWidth(assignedWidth);

  const asset = getLoadedFont(properties);
  const measure = (value: string): number =>
    measureWithFont(value, properties, asset.font);
  const lineTexts = resolveLines(text, assignedWidth, measure);
  const measuredLines = lineTexts.map((lineText) => ({
    text: lineText,
    width: measure(lineText),
  }));
  const width =
    assignedWidth ??
    measuredLines.reduce(
      (maximum, line) => Math.max(maximum, line.width),
      0,
    );
  const lineHeight =
    properties.fontSize * (properties.lineHeightPercent / 100);
  const metricScale = properties.fontSize / asset.font.unitsPerEm;
  const ascent = asset.font.ascent * metricScale;
  const descent = Math.abs(asset.font.descent) * metricScale;
  const firstBaseline = (lineHeight - ascent - descent) / 2 + ascent;
  const lines = measuredLines.map((line, index) => {
    const x =
      properties.horizontalAlignment === "left"
        ? 0
        : properties.horizontalAlignment === "center"
          ? (width - line.width) / 2
          : width - line.width;

    return {
      ...line,
      x,
      baseline: firstBaseline + index * lineHeight,
    };
  });
  const height = lines.length * lineHeight;
  const size: DesignSize = { width, height };

  return {
    text,
    lines,
    size,
    bounds: { x: 0, y: 0, ...size },
    lineHeight,
    fontMetrics: { ascent, descent },
  };
}

export class SharedTextLayoutRules_A {
  static initializeBundledFonts(): void {
    if (loadedFontAssets !== null) {
      return;
    }

    const loaded = new Map<FontAssetKey, LoadedFontAsset>();

    for (const [key, assetUrl] of Object.entries(fontAssetUrls) as [
      FontAssetKey,
      URL,
    ][]) {
      const bytes = readFileSync(assetUrl);
      const parsedFont = fontkit.create(bytes);
      if (!isStandaloneFont(parsedFont)) {
        throw new Error(
          "Bundled text font assets must contain one standalone font face.",
        );
      }
      loaded.set(key, {
        font: parsedFont,
        bytes,
        filePath: fileURLToPath(assetUrl),
        familyName: parsedFont.familyName,
      });
    }

    loadedFontAssets = loaded;
  }

  static getBundledFontAsset(
    properties: TextLayerStyle,
  ): BundledTextFontAsset {
    const asset = getLoadedFont(properties);
    return {
      familyName: asset.familyName,
      filePath: asset.filePath,
      bytes: new Uint8Array(asset.bytes),
    };
  }

  static measureText(
    text: string,
    properties: TextLayerStyle,
  ): number {
    validateStyle(properties);
    const font = getLoadedFont(properties).font;
    return measureWithFont(text, properties, font);
  }

  static resolveTextBounds(
    text: string,
    properties: TextLayerStyle,
    assignedWidth: number | null,
  ): DesignSize {
    return layoutText(text, properties, assignedWidth).size;
  }

  static resolveTextLayout(
    text: string,
    properties: TextLayerStyle,
    assignedWidth: number,
  ): TextLayoutResult {
    return layoutText(text, properties, assignedWidth);
  }

  static layoutCapturedText(
    text: string,
    properties: TextLayerStyle,
    assignedWidth: number,
  ): TextLayoutResult {
    return SharedTextLayoutRules_A.resolveTextLayout(
      text,
      properties,
      assignedWidth,
    );
  }
}
