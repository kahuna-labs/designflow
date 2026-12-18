import type { CornerRadii, LayerExportPreset, PluginMetadataFields } from "../../../../packages/design-core/types/layer-compatibility";
import type { TextStyleRange } from "../../../../packages/design-core/typography/text-runs";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  BooleanGeometryOperation,
  ComponentDefinitionIdentity,
  ComponentInstanceOverride,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  DesignPoint,
  DesignSize,
  FrameLayoutConfiguration,
  ImageFittingMode,
  ImageSourceIdentity,
  LayerDropShadow,
  LayerFill,
  LayerStroke,
  LogicalComponentDescendantIdentity,
  ParentRelativeLayerTransform,
  ShapeAppearance,
  TextLayerStyle,
  VectorSubpath,
} from "./design-primitives";
import type { ResponsiveChildRules } from "./design-domain";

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
  kind: "frame";
  containerRole?: "section";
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
