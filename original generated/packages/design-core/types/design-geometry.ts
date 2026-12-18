export interface DesignPoint {
  x: number;
  y: number;
}

export interface DesignSize {
  width: number;
  height: number;
}

export interface DesignRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ParentRelativeLayerTransform {
  x: number;
  y: number;
  rotationDegrees: number;
}

export interface SrgbColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

export interface GradientStop {
  positionPercent: number;
  color: SrgbColor;
}

export type LayerFill =
  | { kind: "solid"; enabled: boolean; color: SrgbColor }
  | {
      kind: "linear-gradient";
      enabled: boolean;
      angleDegrees: number;
      start: DesignPoint;
      end: DesignPoint;
      stops: GradientStop[];
    };

export interface LayerStroke {
  color: SrgbColor;
  width: number;
  dash: null | { dashLength: number; gapLength: number };
}

export interface LayerDropShadow {
  offsetX: number;
  offsetY: number;
  blur: number;
  color: SrgbColor;
}

export interface ShapeAppearance {
  fill: LayerFill | null;
  stroke: LayerStroke | null;
  shadow: LayerDropShadow | null;
  cornerRadius?: number;
}

export interface VectorAnchor {
  point: DesignPoint;
  incomingHandle: DesignPoint | null;
  outgoingHandle: DesignPoint | null;
  type: "corner" | "smooth";
}

export interface VectorSubpath {
  closed: boolean;
  anchors: VectorAnchor[];
}

export interface TextLayerStyle {
  family: "sans-serif" | "serif" | "monospace";
  weight: "regular" | "bold";
  italic: boolean;
  fontSize: number;
  lineHeightPercent: number;
  letterSpacing: number;
  horizontalAlignment: "left" | "center" | "right";
  color: SrgbColor;
}
