import type {
  DesignSize,
  TextLayerStyle,
} from "../../../apps/web/src/models/design-primitives";
import type { AuthoredTextLayer } from "../../../apps/web/src/models/authored-design";
import type { TextLayoutResult } from "../types/design-text-layout";
export type { TextLayoutResult } from "../types/design-text-layout";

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

export interface BundledTextFontResource {
  source: string;
  cssFamily: string;
  weight: "400" | "700";
  style: "normal" | "italic";
}

export const bundledTextFontFamilyByStyle: Record<TextLayerStyle["family"], string> = {
  "sans-serif": "DesignFlow Sans",
  serif: "DesignFlow Serif",
  monospace: "DesignFlow Monospace",
};

export const bundledTextFontResources: Record<FontAssetKey, BundledTextFontResource> = {
  "sans-serif:regular:normal": { source: new URL("../../fonts/LiberationSans-Regular.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle["sans-serif"], weight: "400", style: "normal" },
  "sans-serif:regular:italic": { source: new URL("../../fonts/LiberationSans-Italic.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle["sans-serif"], weight: "400", style: "italic" },
  "sans-serif:bold:normal": { source: new URL("../../fonts/LiberationSans-Bold.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle["sans-serif"], weight: "700", style: "normal" },
  "sans-serif:bold:italic": { source: new URL("../../fonts/LiberationSans-BoldItalic.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle["sans-serif"], weight: "700", style: "italic" },
  "serif:regular:normal": { source: new URL("../../fonts/LiberationSerif-Regular.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.serif, weight: "400", style: "normal" },
  "serif:regular:italic": { source: new URL("../../fonts/LiberationSerif-Italic.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.serif, weight: "400", style: "italic" },
  "serif:bold:normal": { source: new URL("../../fonts/LiberationSerif-Bold.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.serif, weight: "700", style: "normal" },
  "serif:bold:italic": { source: new URL("../../fonts/LiberationSerif-BoldItalic.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.serif, weight: "700", style: "italic" },
  "monospace:regular:normal": { source: new URL("../../fonts/LiberationMono-Regular.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.monospace, weight: "400", style: "normal" },
  "monospace:regular:italic": { source: new URL("../../fonts/LiberationMono-Italic.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.monospace, weight: "400", style: "italic" },
  "monospace:bold:normal": { source: new URL("../../fonts/LiberationMono-Bold.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.monospace, weight: "700", style: "normal" },
  "monospace:bold:italic": { source: new URL("../../fonts/LiberationMono-BoldItalic.ttf", import.meta.url).href, cssFamily: bundledTextFontFamilyByStyle.monospace, weight: "700", style: "italic" },
};

let bundledTextFontsLoaded = false;

export const bundledTextFontsReady = Promise.all(
  Object.values(bundledTextFontResources).map(async (resource) => {
    const face = new FontFace(
      resource.cssFamily,
      `url("${resource.source}")`,
      { style: resource.style, weight: resource.weight },
    );
    const loadedFace = await face.load();
    document.fonts.add(loadedFace);
  }),
).then(() => {
  bundledTextFontsLoaded = true;
});

const combiningMarkPattern = /\p{Mark}/u;
const whitespacePattern = /^\s+$/u;

interface TextToken {
  value: string;
  isWhitespace: boolean;
}

type ResolvedTextRows =
  | { kind: "auto"; lines: string[] }
  | { kind: "fixed"; width: number; lines: string[] };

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
  measure: (text: string) => number,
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

function resolveTextRows(
  textLayer: Pick<AuthoredTextLayer, "widthMode" | "fixedWidth">,
  value: string,
  measure: (text: string) => number,
): ResolvedTextRows {
  const paragraphs = value.split(/\r\n|[\r\n\u2028\u2029]/u);

  if (textLayer.widthMode === "auto") {
    return { kind: "auto", lines: paragraphs };
  }

  const width = textLayer.fixedWidth;

  if (width === null) {
    // Without an assigned width, preserve explicit paragraphs and derive intrinsic width.
    return { kind: "auto", lines: paragraphs };
  }

  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    lines.push(...wrapParagraph(paragraph, width, measure));
  }

  return { kind: "fixed", width, lines };
}

function measureTextLayout(
  value: string,
  style: TextLayerStyle,
  widthMode: AuthoredTextLayer["widthMode"],
  fixedWidth: number | null,
): TextLayoutResult {
  if (!bundledTextFontsLoaded) {
    throw new Error(
      "Await bundledTextFontsReady before measuring text with bundled fonts.",
    );
  }

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (context === null) {
    throw new Error("A 2D canvas context is required to measure text.");
  }

  const fontStyle = style.italic ? "italic" : "normal";
  const fontWeight = style.weight === "bold" ? "700" : "400";
  const fontFamily = bundledTextFontFamilyByStyle[style.family];

  context.font = `${fontStyle} ${fontWeight} ${style.fontSize}px "${fontFamily}"`;
  context.textBaseline = "alphabetic";

  const measure = (text: string): number => {
    const measuredWidth = context.measureText(text).width;
    const spacingCount = Math.max(0, splitGraphemes(text).length - 1);
    return measuredWidth + spacingCount * style.letterSpacing;
  };

  const resolvedRows = resolveTextRows({ widthMode, fixedWidth }, value, measure);
  const measuredLines = resolvedRows.lines.map((text) => ({
    text,
    width: measure(text),
  }));

  const width =
    resolvedRows.kind === "fixed"
      ? resolvedRows.width
      : measuredLines.reduce(
          (maximum, line) => Math.max(maximum, line.width),
          0,
        );

  const lineHeight = style.fontSize * (style.lineHeightPercent / 100);
  const fontMeasurement = context.measureText("Mg");
  const ascent = fontMeasurement.actualBoundingBoxAscent;
  const descent = fontMeasurement.actualBoundingBoxDescent;
  const firstBaseline = (lineHeight - ascent - descent) / 2 + ascent;
  const lines = measuredLines.map((line, index) => {
    const x =
      style.horizontalAlignment === "left"
        ? 0
        : style.horizontalAlignment === "center"
          ? (width - line.width) / 2
          : width - line.width;

    return {
      ...line,
      x,
      baseline: firstBaseline + index * lineHeight,
    };
  });
  const height = lines.length * lineHeight;

  return {
    text: value,
    lines,
    size: { width, height },
    bounds: { x: 0, y: 0, width, height },
    lineHeight,
    fontMetrics: { ascent, descent },
  };
}

export class SharedTextLayoutRules {
  /**
   * Measures literal text with the bundled local fonts after the browser bootstrap
   * has awaited `bundledTextFontsReady`.
   */
  measureTextDraft(
    textLayer: AuthoredTextLayer,
    value: string,
  ): TextLayoutResult {
    return measureTextLayout(
      value,
      textLayer.style,
      textLayer.widthMode,
      textLayer.fixedWidth,
    );
  }

  resolveTextBounds(
    text: string,
    style: TextLayerStyle,
    assignedWidth: number | null,
  ): DesignSize {
    return measureTextLayout(
      text,
      style,
      assignedWidth === null ? "auto" : "fixed",
      assignedWidth,
    ).size;
  }
}
