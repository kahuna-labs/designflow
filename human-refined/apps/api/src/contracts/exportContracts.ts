import type {
  AccountIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  ExportOperationIdentity,
  ExportOperationStatus,
  ImageSourceIdentity,
  ImageSourceMediaType,
  SavedRevisionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives";
import type { DesignCompositionSnapshot } from "../domain/designModels";
import type { RuntimeIssue } from "./errorContracts";

export interface ExportTargetReference {
  layerId: AuthoredDesignLayerIdentity;
}

export type ExportSettings = (
  | { format: "png"; scale: number }
  | { format: "jpg"; scale: number }
  | { format: "svg" }
  | { format: "pdf" }) & { preset?: import("../../../../packages/design-core/types/layer-compatibility.js").LayerExportPreset };

export interface CapturedDesignExportRequest {
  documentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  targets: ExportTargetReference[];
  pageId?: AuthoredDesignPageIdentity;
  settings: ExportSettings;
  filename: string;
  mimeType: string;
}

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
  decision: "permitted" | "denied";
}

export interface ExportWorkerAuthorizationError {
  type: "authorization_error";
  exportOperationId: ExportOperationIdentity;
  message: string;
}

export interface AcceptedExportOperationRecord {
  exportOperationId: ExportOperationIdentity;
  ownerAccountId: AccountIdentity;
  request: CapturedDesignExportRequest;
  status: ExportOperationStatus;
  sequence: number;
  progressPercent?: number;
  terminalIssue?: RuntimeIssue;
  artifact?: {
    filename: string;
    mimeType: string;
    byteSize: number;
    available: true;
  };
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

export interface ExportStatusEvent {
  exportOperationId: ExportOperationIdentity;
  sequence: number;
  status: ExportOperationStatus;
  progressPercent?: number;
  issue?: RuntimeIssue;
  artifactAvailable?: boolean;
}

export type ExportStatusSseEvent =
  | {
      event: "progress";
      id: string;
      data: {
        exportOperationId: ExportOperationIdentity;
        sequence: number;
        status: "accepted" | "running";
        progressPercent?: number;
      };
    }
  | {
      event: "terminal";
      id: string;
      data: {
        exportOperationId: ExportOperationIdentity;
        sequence: number;
        status: "succeeded" | "failed";
        progressPercent?: number;
        issue?: RuntimeIssue;
        artifactAvailable?: boolean;
      };
    };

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

export const EXPORT_OPERATION_TRANSITIONS = {
  accepted: ["running", "succeeded", "failed"],
  running: ["succeeded", "failed"],
  succeeded: [],
  failed: [],
} as const satisfies Record<
  ExportOperationStatus,
  readonly ExportOperationStatus[]
>;
