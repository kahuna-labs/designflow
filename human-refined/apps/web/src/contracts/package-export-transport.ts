import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  ExportOperationIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";
import type { RuntimeIssue } from "./http";

export interface PackageExportTransportRequest {
  documentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  filename: string;
}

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

/** Multipart field accepted by `POST /api/packages/import`. */
export const PACKAGE_IMPORT_FILE_FIELD_NAME = "file" as const;

export type PackageImportMultipartRequest = FormData;

export interface AcceptedExportTransportResponse {
  exportOperationId: ExportOperationIdentity;
}
