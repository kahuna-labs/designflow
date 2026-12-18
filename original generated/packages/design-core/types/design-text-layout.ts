import type { DesignRect, DesignSize } from "./design-geometry";

export interface TextLayoutResult {
  text: string;
  lines: Array<{
    text: string;
    width: number;
    x: number;
    baseline: number;
  }>;
  size: DesignSize;
  bounds: DesignRect;
  lineHeight: number;
  fontMetrics: {
    ascent: number;
    descent: number;
  };
}
