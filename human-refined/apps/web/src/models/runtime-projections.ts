import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  CanvasDrawingTool,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  DesignPoint,
  EditorDesignMode,
  ExportOperationIdentity,
  ExportOperationStatus,
  ImageSourceIdentity,
  ImageSourceMediaType,
  LogicalComponentDescendantIdentity,
  PrototypeAnimation,
  PrototypeInteractionIdentity,
  SavedRevisionIdentity,
} from "./design-primitives";
import type { PersonalTemplateIdentity } from "./design-domain";
import type { DesignCompositionSnapshot } from "./design-composition";
import type { RuntimeIssue } from "../contracts/http";
import type { CapturedDesignExportRequest } from "../contracts/package-export-transport";

export type CurrentSessionPrincipalResult =
  | { kind: "authenticated"; accountId: AccountIdentity; email?: string }
  | { kind: "no_authenticated_principal" };

export interface AuthenticatedAccountIdentityProjection {
  result: CurrentSessionPrincipalResult;
  issue?: RuntimeIssue;
}

export interface OwnerScopedDocumentLibraryProjection {
  ownerAccountId: AccountIdentity;
  state: "loading" | "available" | "unavailable";
  stale: boolean;
  documents: Array<{
    documentId: AuthoredDocumentIdentity;
    name: string;
    modifiedAt: string;
    pageCount: number;
    previewAvailable: boolean;
  }>;
  issue?: RuntimeIssue;
}

export interface OpenDesignDraftProjection {
  documentId: AuthoredDocumentIdentity;
  documentName: string;
  acknowledgedRevisionId: SavedRevisionIdentity;
  acknowledgedDesign: DesignCompositionSnapshot;
  currentDesign: DesignCompositionSnapshot;
  isDirty: boolean;
}

export type EditorLayerSelectionReference =
  | { kind: "authored-layer"; layerId: AuthoredDesignLayerIdentity }
  | {
      kind: "component-descendant";
      instanceId: AuthoredDesignLayerIdentity;
      descendantId: LogicalComponentDescendantIdentity;
    };

export interface BrowserEditorContinuityProjection {
  activePageId: AuthoredDesignPageIdentity;
  selection: EditorLayerSelectionReference[];
  activeTool: CanvasDrawingTool;
  mode: EditorDesignMode;
  view: {
    center: DesignPoint;
    zoomPercent: number;
  };
  panels: {
    leftOpen: boolean;
    rightOpen: boolean;
    leftWidth: number;
    rightWidth: number;
    leftView: "layers" | "assets" | "components";
  };
  expandedLayerIds: AuthoredDesignLayerIdentity[];
  grid: { visible: boolean; spacing: number };
  rulersVisible: boolean;
  selectedPrototypeInteractionId?: PrototypeInteractionIdentity;
  selectedComponentAssetId?: ComponentDefinitionIdentity | ComponentVariantFamilyIdentity;
}

export interface DocumentImageAssetCollectionProjection {
  documentId: AuthoredDocumentIdentity;
  state: "loading" | "available" | "unavailable";
  assets: Array<{
    sourceId: ImageSourceIdentity;
    filename: string;
    mediaType: ImageSourceMediaType;
    byteSize: number;
    width: number;
    height: number;
    sha256: string;
    previewState: "loading" | "ready" | "failed";
  }>;
  issue?: RuntimeIssue;
}

export interface OwnerScopedTemplateCandidateProjection {
  ownerAccountId: AccountIdentity;
  state: "loading" | "available" | "unavailable";
  stale: boolean;
  selectedTemplateId: PersonalTemplateIdentity | null;
  templates: Array<{ templateId: PersonalTemplateIdentity; name: string }>;
  issue?: RuntimeIssue;
}

export interface PrototypePlaybackRuntimeProjection {
  startFrameId: AuthoredDesignLayerIdentity;
  currentFrameId: AuthoredDesignLayerIdentity;
  navigationHistory: AuthoredDesignLayerIdentity[];
  overlayFrameId: AuthoredDesignLayerIdentity | null;
  runtimeVariantByInstanceId: Record<string, ComponentVariantMemberIdentity>;
  transition:
    | { state: "idle" }
    | {
        state: "active";
        outgoingFrameId: AuthoredDesignLayerIdentity;
        incomingFrameId: AuthoredDesignLayerIdentity;
        animation: PrototypeAnimation;
        progress: number;
      };
  view: { scale: number; scrollX: number; scrollY: number };
}

export interface ExportOperationStatusProjection {
  exportOperationId: ExportOperationIdentity;
  request: CapturedDesignExportRequest;
  status: ExportOperationStatus;
  sequence: number;
  progressPercent?: number;
  terminalIssue?: RuntimeIssue;
  artifactAvailable: boolean;
}

export interface ExportOperationStatusLedger {
  operations: Record<string, ExportOperationStatusProjection>;
}

export type ComponentAssetPanelRuntimeProjection =
  | {
      kind: "component-definition";
      assetId: ComponentDefinitionIdentity;
      definitionId: ComponentDefinitionIdentity;
      name: string;
    }
  | {
      kind: "variant-family";
      assetId: ComponentVariantFamilyIdentity;
      familyId: ComponentVariantFamilyIdentity;
      name: string;
      propertyName: string;
      defaultMemberId: ComponentVariantMemberIdentity;
      members: Array<{
        memberId: ComponentVariantMemberIdentity;
        value: string;
      }>;
    };
