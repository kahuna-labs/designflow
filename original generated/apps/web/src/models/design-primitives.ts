export type AccountIdentity = string & {
  readonly __brand: "AccountIdentity";
};

export type AuthoredDocumentIdentity = string & {
  readonly __brand: "AuthoredDocumentIdentity";
};

export type SavedRevisionIdentity = string & {
  readonly __brand: "SavedRevisionIdentity";
};

export type AuthoredDesignPageIdentity = string & {
  readonly __brand: "AuthoredDesignPageIdentity";
};

export type AuthoredDesignLayerIdentity = string & {
  readonly __brand: "AuthoredDesignLayerIdentity";
};

export type ComponentDefinitionIdentity = string & {
  readonly __brand: "ComponentDefinitionIdentity";
};

export type ComponentVariantFamilyIdentity = string & {
  readonly __brand: "ComponentVariantFamilyIdentity";
};

export type ComponentVariantMemberIdentity = string & {
  readonly __brand: "ComponentVariantMemberIdentity";
};

export type LogicalComponentDescendantIdentity = string & {
  readonly __brand: "LogicalComponentDescendantIdentity";
};

export type PrototypeInteractionIdentity = string & {
  readonly __brand: "PrototypeInteractionIdentity";
};

export type ImageSourceIdentity = string & {
  readonly __brand: "ImageSourceIdentity";
};

export type ExportOperationIdentity = string & {
  readonly __brand: "ExportOperationIdentity";
};

export type EditorDesignMode = "design" | "prototype";

export type CanvasDrawingTool =
  | "select"
  | "frame"
  | "rectangle"
  | "ellipse"
  | "polygon"
  | "line"
  | "pen"
  | "text"
  | "image"
  | "hand";

export type LayoutDirection = "horizontal" | "vertical";

export type MainAxisAlignment =
  | "start"
  | "center"
  | "end"
  | "space-between";

export type CrossAxisAlignment = "start" | "center" | "end";

export type ContainerSizingMode = "fixed" | "hug" | "fill";

export type ComponentSizingMode = ContainerSizingMode;

export type ChildSizingMode = "fixed" | "hug" | "fill";

export type HorizontalFrameConstraint =
  | "left"
  | "right"
  | "center"
  | "stretch";

export type VerticalFrameConstraint =
  | "top"
  | "bottom"
  | "center"
  | "stretch";

export type BooleanGeometryOperation =
  | "union"
  | "subtract"
  | "intersect"
  | "exclude";

export type ImageFittingMode = "contain" | "cover";

export type ComponentOverrideProperty =
  | "text"
  | "solid-fill"
  | "image-source"
  | "visibility";

export type PrototypeAnimationKind =
  | "instant"
  | "dissolve"
  | "slide-left"
  | "slide-right"
  | "smart-animate";

export type PrototypeEasing = "linear" | "ease-in-out";

export type PrototypeActionKind =
  | "navigate-to"
  | "back"
  | "open-overlay"
  | "close-overlay"
  | "change-variant";

/** The presentation controller currently activates authored interactions on click. */
export type PrototypeTrigger = "click";

export type DesignExportFormat = "png" | "svg" | "pdf";

export type ExportOperationStatus =
  | "accepted"
  | "running"
  | "succeeded"
  | "failed";

export type ImageSourceMediaType = "image/png" | "image/jpeg";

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
  | {
      kind: "solid";
      enabled: boolean;
      color: SrgbColor;
    }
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
  dash: null | {
    dashLength: number;
    gapLength: number;
  };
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

export interface FreePositionedFrameLayout {
  kind: "free";
}

export interface AutoLayoutFrameConfiguration {
  kind: "auto";
  direction: LayoutDirection;
  padding: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  gap: number;
  mainAxisAlignment: MainAxisAlignment;
  crossAxisAlignment: CrossAxisAlignment;
  widthSizing: ContainerSizingMode;
  heightSizing: ContainerSizingMode;
}

export type FrameLayoutConfiguration =
  | FreePositionedFrameLayout
  | AutoLayoutFrameConfiguration;

export type ComponentInstanceOverride =
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "text";
      value: string;
    }
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "solid-fill";
      value: SrgbColor;
    }
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "image-source";
      value: ImageSourceIdentity;
    }
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "visibility";
      value: boolean;
    };

export type PrototypeAnimation =
  | {
      kind: "instant";
    }
  | {
      kind: "dissolve";
      durationMs: number;
      easing: PrototypeEasing;
    }
  | {
      kind: "slide-left";
      durationMs: number;
      easing: PrototypeEasing;
    }
  | {
      kind: "slide-right";
      durationMs: number;
      easing: PrototypeEasing;
    }
  | {
      kind: "smart-animate";
      durationMs: number;
      easing: PrototypeEasing;
    };

export type PrototypeAction =
  | {
      kind: "navigate-to";
      destinationFrameId: AuthoredDesignLayerIdentity;
      animation: PrototypeAnimation;
    }
  | {
      kind: "back";
      animation: PrototypeAnimation;
    }
  | {
      kind: "open-overlay";
      destinationFrameId: AuthoredDesignLayerIdentity;
      position:
        | {
            kind: "centered";
          }
        | {
            kind: "explicit";
            x: number;
            y: number;
          };
      dimmingPercent: number;
      closeOnOutsideClick: boolean;
      animation: {
        kind: "instant" | "dissolve";
        durationMs?: number;
        easing?: PrototypeEasing;
      };
    }
  | {
      kind: "close-overlay";
      animation: {
        kind: "instant" | "dissolve";
        durationMs?: number;
        easing?: PrototypeEasing;
      };
    }
  | {
      kind: "change-variant";
      memberId: ComponentVariantMemberIdentity;
    };
