import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  ExportOperationIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
  OwnedResourceOperationDecision,
  RuntimeIssue,
  SavedRevisionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "./domain-identities";
import type { DesignCompositionSnapshot } from "./design-composition";

export interface ExportTargetReference {
  layerId: AuthoredDesignLayerIdentity;
}

export type ExportSettings = (
  | { format: "png"; scale: number }
  | { format: "jpg"; scale: number }
  | { format: "svg" }
  | { format: "pdf" }) & { preset?: import("./layer-compatibility.js").LayerExportPreset };

export interface CapturedImmutableImageSourceBytes {
  sourceId: ImageSourceIdentity;
  mediaType: ImageSourceMediaType;
  byteSize: number;
  sha256: string;
  bytes: Uint8Array;
}

export interface CapturedExportRenderRequest {
  exportOperationId: ExportOperationIdentity;
  documentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  revisionSnapshot: DesignCompositionSnapshot;
  sources: CapturedImmutableImageSourceBytes[];
  targets: ExportTargetReference[];
  pageId?: AuthoredDesignPageIdentity;
  settings: ExportSettings;
  filename: string;
  mimeType: string;
  authenticationEvidence: ServerValidatedAuthenticationEvidence;
}

export interface ExportWorkerRenderRequestMessage
  extends CapturedExportRenderRequest {
  type: "render_request";
}

export interface ExportWorkerReadyMessage {
  type: "worker_ready";
}

export interface ExportWorkerAuthorizationRequest {
  type: "authorization_request";
  exportOperationId: ExportOperationIdentity;
  authenticationEvidence: ServerValidatedAuthenticationEvidence;
  resourceId: AuthoredDocumentIdentity;
  operationIdentifier: "export_design";
}

export interface ExportWorkerAuthorizationDecision {
  type: "authorization_decision";
  exportOperationId: ExportOperationIdentity;
  decision: OwnedResourceOperationDecision;
}

export interface ExportWorkerAuthorizationError {
  type: "authorization_error";
  exportOperationId: ExportOperationIdentity;
  message: string;
}

export type ExportWorkerResultMessage =
  | {
      type: "progress";
      exportOperationId: ExportOperationIdentity;
      sequence: number;
      progressPercent: number;
    }
  | {
      type: "completion";
      exportOperationId: ExportOperationIdentity;
      sequence: number;
      artifactBytes: Uint8Array;
    }
  | {
      type: "failure";
      exportOperationId: ExportOperationIdentity;
      sequence: number;
      issue: RuntimeIssue;
    };
