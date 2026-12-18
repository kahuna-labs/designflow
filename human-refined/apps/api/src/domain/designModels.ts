import type { CornerRadii, LayerExportPreset, PluginMetadataFields } from "../../../../packages/design-core/types/layer-compatibility.js";
import type { TextStyleRange } from "../../../../packages/design-core/typography/text-runs.js";
import type {
  AccountIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  BooleanGeometryOperation,
  ChildSizingMode,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ContainerSizingMode,
  CrossAxisAlignment,
  HorizontalFrameConstraint,
  ImageFittingMode,
  ImageSourceIdentity,
  LayoutDirection,
  LogicalComponentDescendantIdentity,
  MainAxisAlignment,
  PersonalTemplateIdentity,
  PrototypeAnimationKind,
  PrototypeEasing,
  PrototypeInteractionIdentity,
  SavedRevisionIdentity,
  VerticalFrameConstraint,
} from "./primitives";

export interface DesignPoint {
  x: number;
  y: number;
}

export interface DesignSize {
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
  cap?: "butt" | "round" | "square";
  alignment?: import("../../../../packages/design-core/types/layer-compatibility.js").StrokeAlignment;
  enabled?: boolean;
  color: SrgbColor;
  width: number;
  dash: null | { dashLength: number; gapLength: number };
}

export interface LayerDropShadow {
  enabled?: boolean;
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
  cornerRadii?: CornerRadii;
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

type TextLayerStyle = import("../../../../packages/design-core/types/design-geometry.js").TextLayerStyle;
export type { TextLayerStyle };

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
  | { kind: "instant" }
  | {
      kind: Exclude<PrototypeAnimationKind, "instant">;
      durationMs: number;
      easing: PrototypeEasing;
    };

export type PrototypeAction =
  | {
      kind: "navigate-to";
      destinationFrameId: AuthoredDesignLayerIdentity;
      animation: PrototypeAnimation;
    }
  | { kind: "back"; animation: PrototypeAnimation }
  | {
      kind: "open-overlay";
      destinationFrameId: AuthoredDesignLayerIdentity;
      position: { kind: "centered" } | { kind: "explicit"; x: number; y: number };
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

export type PrototypeTrigger = "click";

export interface AuthoredPrototypeInteraction {
  interactionId: PrototypeInteractionIdentity;
  sourceLayerId: AuthoredDesignLayerIdentity;
  trigger?: PrototypeTrigger;
  action: PrototypeAction;
}

export interface AuthoredDesignPageRecord extends PluginMetadataFields {
  pageId: AuthoredDesignPageIdentity;
  name: string;
  guides: AuthoredPageGuideRecord[];
}

export interface AuthoredPageGuideRecord {
  guideId: string;
  orientation: "horizontal" | "vertical";
  coordinate: number;
}

export interface AuthoredLayerBase extends PluginMetadataFields {
  exportPresets?: LayerExportPreset[];
  layerId: AuthoredDesignLayerIdentity;
  pageId: AuthoredDesignPageIdentity;
  parentLayerId: AuthoredDesignLayerIdentity | null;
  siblingOrder: number;
  name: string;
  visible: boolean;
  locked: boolean;
  opacityPercent: number;
  transform: ParentRelativeLayerTransform;
  logicalDescendantId?: LogicalComponentDescendantIdentity;
  responsiveRules?: ResponsiveChildRules;
}

export interface AuthoredFrameLayer extends AuthoredLayerBase {
  containerRole?: "section";
  kind: "frame";
  size: DesignSize;
  background: LayerFill | null;
  stroke: LayerStroke | null;
  shadow: LayerDropShadow | null;
  cornerRadius: number;
  cornerRadii?: CornerRadii;
  clipContent: boolean;
  layout: FrameLayoutConfiguration;
}

export interface AuthoredGroupLayer extends AuthoredLayerBase {
  kind: "group";
}

export interface AuthoredRectangleLayer extends AuthoredLayerBase {
  kind: "rectangle";
  size: DesignSize;
  appearance: ShapeAppearance;
}

export interface AuthoredEllipseLayer extends AuthoredLayerBase {
  kind: "ellipse";
  size: DesignSize;
  appearance: ShapeAppearance;
}

export interface AuthoredPolygonLayer extends AuthoredLayerBase {
  kind: "polygon";
  size: DesignSize;
  sides: number;
  appearance: ShapeAppearance;
}

export interface AuthoredLineLayer extends AuthoredLayerBase {
  kind: "line";
  start: DesignPoint;
  end: DesignPoint;
  stroke: LayerStroke;
}

export interface AuthoredVectorPathLayer extends AuthoredLayerBase {
  kind: "vector-path";
  subpaths: VectorSubpath[];
  appearance: ShapeAppearance;
}

export interface AuthoredTextLayer extends AuthoredLayerBase {
  kind: "text";
  text: string;
  style: TextLayerStyle;
  widthMode: "auto" | "fixed";
  fixedWidth: number | null;
  fixedHeight?: number;
  textRuns?: TextStyleRange[];
}

export interface AuthoredImageLayer extends AuthoredLayerBase {
  kind: "image";
  sourceId: ImageSourceIdentity;
  size: DesignSize;
  fitting: ImageFittingMode;
  cropSourceOffset: DesignPoint;
  stroke: LayerStroke | null;
  shadow: LayerDropShadow | null;
}

export interface AuthoredBooleanLayer extends AuthoredLayerBase {
  kind: "boolean";
  operation: BooleanGeometryOperation;
  operandLayerIds: AuthoredDesignLayerIdentity[];
  appearance: ShapeAppearance;
}

export interface AuthoredMaskGroupLayer extends AuthoredLayerBase {
  kind: "mask-group";
  boundaryLayerId: AuthoredDesignLayerIdentity;
  contentLayerIds: AuthoredDesignLayerIdentity[];
}

export interface AuthoredComponentDefinitionLayer extends AuthoredLayerBase {
  kind: "component-definition";
  definitionId: ComponentDefinitionIdentity;
  size: DesignSize;
  background: LayerFill | null;
  stroke: LayerStroke | null;
  shadow: LayerDropShadow | null;
  cornerRadius: number;
  cornerRadii?: CornerRadii;
  clipContent: boolean;
  layout: FrameLayoutConfiguration;
}

export interface AuthoredComponentInstanceLayer extends AuthoredLayerBase {
  kind: "component-instance";
  component:
    | { kind: "definition"; definitionId: ComponentDefinitionIdentity }
    | {
        kind: "variant-member";
        familyId: ComponentVariantFamilyIdentity;
        memberId: ComponentVariantMemberIdentity;
      };
  overrides: ComponentInstanceOverride[];
  sizeOverride?: Partial<DesignSize>;
}

export type AuthoredDesignLayerRecord =
  | AuthoredFrameLayer
  | AuthoredGroupLayer
  | AuthoredRectangleLayer
  | AuthoredEllipseLayer
  | AuthoredPolygonLayer
  | AuthoredLineLayer
  | AuthoredVectorPathLayer
  | AuthoredTextLayer
  | AuthoredImageLayer
  | AuthoredBooleanLayer
  | AuthoredMaskGroupLayer
  | AuthoredComponentDefinitionLayer
  | AuthoredComponentInstanceLayer;

export interface ComponentDefinitionRecord {
  definitionId: ComponentDefinitionIdentity;
  rootLayerId: AuthoredDesignLayerIdentity;
}

export interface ComponentVariantFamilyRecord {
  familyId: ComponentVariantFamilyIdentity;
  name: string;
  propertyName: string;
  memberValues: Record<string, string>;
  definitionIdsByMemberId: Record<string, ComponentDefinitionIdentity>;
  defaultMemberId: ComponentVariantMemberIdentity;
}

export type PrototypeInteractionRecord = AuthoredPrototypeInteraction;

export interface SavedCompositionPersonalTemplateRecord {
  templateId: PersonalTemplateIdentity;
  ownerAccountId: AccountIdentity;
  name: string;
  design: DesignCompositionSnapshot;
  createdAt: string;
  modifiedAt: string;
}

export interface ImmutableSavedDesignRevisionRecord {
  revisionId: SavedRevisionIdentity;
  documentId: AuthoredDocumentIdentity;
  revisionNumber: number;
  design: DesignCompositionSnapshot;
  createdAt: string;
}

export interface PersonalEditableDesignDocumentAggregate {
  documentId: AuthoredDocumentIdentity;
  ownerAccountId: AccountIdentity;
  name: string;
  currentRevisionId: SavedRevisionIdentity;
  createdAt: string;
  modifiedAt: string;
}

export interface DesignCompositionSnapshot extends PluginMetadataFields {
  pages: AuthoredDesignPageRecord[];
  layers: Record<string, AuthoredDesignLayerRecord>;
  imageSourceIds: ImageSourceIdentity[];
  componentDefinitions: Record<string, ComponentDefinitionRecord>;
  variantFamilies: Record<string, ComponentVariantFamilyRecord>;
  prototype: {
    startFrameId: AuthoredDesignLayerIdentity | null;
    interactions: Record<string, PrototypeInteractionRecord>;
  };
}

export interface PersonalDocumentRevisionAggregate {
  document: PersonalEditableDesignDocumentAggregate;
  currentRevision: ImmutableSavedDesignRevisionRecord;
}
