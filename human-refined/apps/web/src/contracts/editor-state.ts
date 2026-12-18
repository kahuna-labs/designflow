import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  CanvasDrawingTool,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ComponentOverrideProperty,
  DesignPoint,
  DesignRect,
  ImageSourceIdentity,
  LogicalComponentDescendantIdentity,
  PrototypeActionKind,
  PrototypeTrigger,
  VectorAnchor,
  VectorSubpath,
} from "../models/design-primitives";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type { ImageAssetOperationState } from "./operation-state";
import type { AuthoredDesignLayerRecord } from "../models/authored-design";
import type { RuntimeIssue } from "./http";
import type {
  BrowserEditorContinuityProjection,
  ComponentAssetPanelRuntimeProjection,
  EditorLayerSelectionReference,
} from "../models/runtime-projections";

export interface PrototypeInteractionDraft {
  sourceLayerId: AuthoredDesignLayerIdentity;
  actionKind: PrototypeActionKind | null;
  destinationFrameId: AuthoredDesignLayerIdentity | null;
  memberId: ComponentVariantMemberIdentity | null;
  trigger: PrototypeTrigger;
}

export interface ResponsiveLayoutFieldIdentity {
  frameId: AuthoredDesignLayerIdentity;
  setting:
    | "gap"
    | "padding.top"
    | "padding.right"
    | "padding.bottom"
    | "padding.left";
}

export interface ResponsiveLayoutPreview extends ResponsiveLayoutFieldIdentity {
  value: number;
  geometry: Record<string, ResponsiveLayerGeometry>;
  showGeometry: boolean;
}

export interface ResponsiveLayerGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResponsiveLayoutValidatedCommand {
  kind: "responsive-layout";
  design: DesignCompositionSnapshot;
  resolvedGeometry: Record<string, ResponsiveLayerGeometry>;
}

export interface ResponsiveLayoutGestureProposal {
  kind: "responsive-layout-gesture";
  baseDesign: DesignCompositionSnapshot;
  candidateDesign: DesignCompositionSnapshot;
}

/** A caller-validated, complete authored update for one local document edit. */
export type ValidatedDesignCommand =
  | DesignCompositionSnapshot
  | ResponsiveLayoutValidatedCommand;

/** Detached, session-local object clipboard; never part of authored document history. */
export interface LayerClipboardSnapshot {
  documentId: AuthoredDocumentIdentity;
  design: DesignCompositionSnapshot;
  rootIds: AuthoredDesignLayerIdentity[];
  layerIds: AuthoredDesignLayerIdentity[];
}

export interface ComponentPlacementIntent {
  assetId: ComponentDefinitionIdentity | ComponentVariantFamilyIdentity;
  memberId: ComponentVariantMemberIdentity | null;
  documentId: AuthoredDocumentIdentity;
}

export interface ComponentCanvasHit {
  instanceId: AuthoredDesignLayerIdentity;
  descendantId?: LogicalComponentDescendantIdentity;
}

export interface ComponentTreeOccurrenceReference {
  instanceId: AuthoredDesignLayerIdentity;
  descendantId: LogicalComponentDescendantIdentity;
}

export interface ComponentPlacementProposal extends ComponentPlacementIntent {
  pageId: AuthoredDesignPageIdentity;
  position: DesignPoint;
  canvasPosition: DesignPoint;
  parentLayerId: AuthoredDesignLayerIdentity | null;
  insertionPosition: number;
  destinationLayerId: AuthoredDesignLayerIdentity | null;
}

export interface ComponentPlacementPreview {
  instanceId: AuthoredDesignLayerIdentity;
  design: DesignCompositionSnapshot;
}

export interface ComponentPlacementResolution {
  valid: boolean;
  preview?: ComponentPlacementPreview;
  issue?: RuntimeIssue;
}

export interface ComponentOperationResult<Command> {
  accepted: boolean;
  command?: Command;
  issue?: RuntimeIssue;
  instanceId?: AuthoredDesignLayerIdentity;
}

export type ComponentStructureValidationResult =
  | { accepted: true; command: DesignCompositionSnapshot }
  | { accepted: false; issue: RuntimeIssue };

export interface ComponentImageSourceOverrideCommand {
  kind: "component-image-source-override";
  documentId: AuthoredDocumentIdentity;
  instanceId: AuthoredDesignLayerIdentity;
  descendantId: LogicalComponentDescendantIdentity;
  sourceId: ImageSourceIdentity;
  baseDesign: DesignCompositionSnapshot;
  design: DesignCompositionSnapshot;
}

/** Candidate update for a supported component definition or instance property. */
export interface ComponentPropertyEditCommand {
  baseDesign: DesignCompositionSnapshot;
  design: DesignCompositionSnapshot;
  target:
    | {
        kind: "instance-descendant";
        instanceId: AuthoredDesignLayerIdentity;
        descendantId: LogicalComponentDescendantIdentity;
      }
    | {
        kind: "definition-layer";
        layerId: AuthoredDesignLayerIdentity;
      };
  property: ComponentOverrideProperty;
}

export interface CanvasDrawingPreviewProposal {
  pageId: AuthoredDesignPageIdentity;
  layerId: AuthoredDesignLayerIdentity;
  parentLayerId: AuthoredDesignLayerIdentity | null;
  tool: Extract<
    CanvasDrawingTool,
    "frame" | "section" | "rectangle" | "ellipse" | "polygon" | "line" | "text"
  >;
  startPoint: DesignPoint;
  currentPoint: DesignPoint;
  candidateDesign?: DesignCompositionSnapshot;
  resolvedGeometry?: DesignRect;
}

export interface CanvasMarqueePreviewProposal {
  pageId: AuthoredDesignPageIdentity;
  bounds: DesignRect;
  selectedLayerIds: AuthoredDesignLayerIdentity[];
  selection: EditorLayerSelectionReference[];
}

export interface CanvasGuidePreviewProposal {
  pageId: AuthoredDesignPageIdentity;
  guideId: string;
  orientation: "vertical" | "horizontal";
  coordinate: number;
}

export interface SnapPreviewCandidate {
  kind: "guide" | "authored-edge" | "authored-center" | "grid";
  stableIdentity: string;
  screenSpaceDisplacement: DesignPoint;
  geometry: import("../models/design-primitives").DesignRect;
  guide:
    | { orientation: "horizontal" | "vertical"; coordinate: number }
    | null;
}

export interface SnapPreviewProposal {
  proposedGeometry: import("../models/design-primitives").DesignRect;
  candidates: SnapPreviewCandidate[];
}

export interface PrototypeConnectionProposal {
  sourceLayerId: AuthoredDesignLayerIdentity;
  targetFrameId?: AuthoredDesignLayerIdentity;
  sourcePosition: DesignPoint;
  targetPosition: DesignPoint;
  valid: boolean;
  reason?: string;
}

export type PrototypeConnectionValidation = Omit<
  PrototypeConnectionProposal,
  "sourcePosition" | "targetPosition"
>;

export interface MaskPreviewProposal {
  snapshot: DesignCompositionSnapshot;
  boundaryLayerId: AuthoredDesignLayerIdentity;
  contentLayerIds: AuthoredDesignLayerIdentity[];
}

export interface HierarchyPreviewProposal {
  kind: "hierarchy-drop";
  baseDesign: DesignCompositionSnapshot;
  candidateDesign?: DesignCompositionSnapshot;
  draggedLayerIds: AuthoredDesignLayerIdentity[];
  destinationParentLayerId: AuthoredDesignLayerIdentity | null;
  siblingOrder: number;
  insertionLine?: { start: DesignPoint; end: DesignPoint };
  proposedGeometry: Record<string, import("../models/design-primitives").DesignRect>;
  valid: boolean;
  reason?: string;
}

export interface VectorPreviewProposal {
  layerId: AuthoredDesignLayerIdentity;
  subpaths: VectorSubpath[];
  renderSubpaths: VectorSubpath[];
  proposedGeometry: import("../models/design-primitives").DesignRect;
  valid: boolean;
  reason?: string;
}

export interface VectorSegmentHoverProposal {
  vectorId: AuthoredDesignLayerIdentity;
  segmentId: string;
  pointerPosition: DesignPoint;
  canvasPosition: DesignPoint;
}

export interface BooleanPreviewProposal {
  operation: import("../models/design-primitives").BooleanGeometryOperation;
  operands: AuthoredDesignLayerRecord[];
  resultSubpaths: VectorSubpath[];
  proposedGeometry: import("../models/design-primitives").DesignRect;
  valid: boolean;
  reason?: string;
}

export interface CropPreviewProposal {
  layerId: AuthoredDesignLayerIdentity;
  sourceOffset: DesignPoint;
  proposedGeometry: import("../models/design-primitives").DesignRect;
  valid: boolean;
  reason?: string;
}

export interface CanvasGesturePreviewProposal {
  geometry: Record<string, { x: number; y: number; width: number; height: number }>;
  valid: boolean;
  reason?: string;
  responsiveLayout?: ResponsiveLayoutGestureProposal;
  placement?: ComponentPlacementProposal;
  drawing?: CanvasDrawingPreviewProposal;
  marquee?: CanvasMarqueePreviewProposal;
  guide?: CanvasGuidePreviewProposal;
  snap?: SnapPreviewProposal;
  hierarchy?: HierarchyPreviewProposal;
  vector?: VectorPreviewProposal;
  boolean?: BooleanPreviewProposal;
  mask?: MaskPreviewProposal;
  crop?: CropPreviewProposal;
  prototypeConnection?: PrototypeConnectionProposal;
  transformFeedback?: { layerId: AuthoredDesignLayerIdentity; width: number; height: number; rotationDegrees?: number };
}

export interface PenPathProposal {
  pageId: AuthoredDesignPageIdentity;
  parentLayerId?: AuthoredDesignLayerIdentity;
  targetVectorId?: AuthoredDesignLayerIdentity;
  anchors: VectorAnchor[];
  pointerPosition: DesignPoint | null;
  closed: boolean;
}

export interface UseEditorUiStoreAccess {
  setImageAssetOperation(operation: ImageAssetOperationState | null): void;
  tryBeginReplacementUpload(target: {
    documentId: AuthoredDocumentIdentity;
    layerId: AuthoredDesignLayerIdentity;
  }): boolean;
  settleReplacementUpload(target: {
    documentId: AuthoredDocumentIdentity;
    layerId: AuthoredDesignLayerIdentity;
  }): void;
  setViewport(view: BrowserEditorContinuityProjection["view"]): void;
  setGridSpacing(spacing: number): void;
  setEditorContext(context: {
    activePageId: AuthoredDesignPageIdentity;
    selection: EditorLayerSelectionReference[];
    view: BrowserEditorContinuityProjection["view"];
  }, design: DesignCompositionSnapshot): boolean;
  setSelectedComponentAsset(
    assetId: ComponentDefinitionIdentity | ComponentVariantFamilyIdentity,
    assets: ComponentAssetPanelRuntimeProjection[],
  ): boolean;
  setComponentPlacementIntent(intent: ComponentPlacementIntent | null): void;
  setPrototypeInteractionDraft(draft: PrototypeInteractionDraft | null): void;
  setResponsiveLayoutPreview(preview: ResponsiveLayoutPreview | null): void;
  setGesturePreviewProposal(proposal: CanvasGesturePreviewProposal | null): void;
  setPenPathProposal(proposal: PenPathProposal | null): void;
  setHoveredVectorSegment(
    proposal: VectorSegmentHoverProposal | null,
  ): void;
  setPrototypeConnectionProposal(
    proposal: PrototypeConnectionProposal | null,
  ): void;
}
