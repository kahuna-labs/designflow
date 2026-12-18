import type { DesignRect, DesignSize, TextLayerStyle } from "./design-geometry";

export interface TextLayoutRun {
  text: string;
  start: number;
  style: TextLayerStyle;
  width: number;
  x: number;
  baseline: number;
  wordSpacing: number;
}

export interface TextLayoutResult {
  text: string;
  lines: Array<{
    text: string;
    width: number;
    x: number;
    baseline: number;
    wordSpacing?: number;
    runs?: TextLayoutRun[];
  }>;
  size: DesignSize;
  bounds: DesignRect;
  lineHeight: number;
  fontMetrics: {
    ascent: number;
    descent: number;
  };
}
