import type {
  ChildSizingMode,
  ContainerSizingMode,
  CrossAxisAlignment,
  HorizontalFrameConstraint,
  LayoutDirection,
  MainAxisAlignment,
  VerticalFrameConstraint,
} from "./domain-identities";

export interface FreePositionedFrameLayout {
  kind: "free";
}

export interface AutoLayoutFrameConfiguration {
  kind: "auto";
  direction: LayoutDirection;
  padding: { top: number; right: number; bottom: number; left: number };
  gap: number;
  mainAxisAlignment: MainAxisAlignment;
  crossAxisAlignment: CrossAxisAlignment;
  widthSizing: ContainerSizingMode;
  heightSizing: ContainerSizingMode;
}

export type FrameLayoutConfiguration =
  | FreePositionedFrameLayout
  | AutoLayoutFrameConfiguration;

export interface ResponsiveChildRules {
  constraints?: {
    horizontal: HorizontalFrameConstraint;
    vertical: VerticalFrameConstraint;
  };
  flowSizing?: {
    width: ChildSizingMode;
    height: ChildSizingMode;
  };
}
