import type {
  ChildSizingMode,
  HorizontalFrameConstraint,
  VerticalFrameConstraint,
} from "./design-primitives";

export type PersonalTemplateIdentity = string & {
  readonly __brand: "PersonalTemplateIdentity";
};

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
