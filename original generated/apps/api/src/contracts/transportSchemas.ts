import type {
  AuthoredDocumentIdentity,
  ExportOperationIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
  PersonalTemplateIdentity,
  SavedRevisionIdentity,
} from "../domain/primitives.js";
import type { DesignCompositionSnapshot } from "../domain/designModels.js";

export interface PackageExportTransportRequest {
  documentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  filename: string;
}

export interface ImageSourceDescriptorTransportResponse {
  sourceId: ImageSourceIdentity;
  filename: string;
  mediaType: ImageSourceMediaType;
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
}

export interface AccountRegistrationTransportRequest {
  email: string;
  password: string;
}

export interface SavedDocumentTransportResponse {
  documentId: AuthoredDocumentIdentity;
  name: string;
  revisionId: SavedRevisionIdentity;
  design: DesignCompositionSnapshot;
}

export interface RenameTemplateTransportRequest {
  name: string;
}

export interface RenameDocumentTransportRequest {
  name: string;
}

export type PackageImportMultipartRequest = FormData;

export interface DocumentLibraryTransportRow {
  documentId: AuthoredDocumentIdentity;
  name: string;
  modifiedAt: string;
  pageCount: number;
  previewAvailable: boolean;
}

export interface SaveDesignTransportRequest {
  baseRevisionId: SavedRevisionIdentity;
  design: DesignCompositionSnapshot;
}

export interface DocumentImageAssetsTransportResponse {
  documentId: AuthoredDocumentIdentity;
  assets: ImageSourceDescriptorTransportResponse[];
}

export interface AcceptedExportTransportResponse {
  exportOperationId: ExportOperationIdentity;
}

export interface TemplateCandidateTransportRow {
  templateId: PersonalTemplateIdentity;
  name: string;
}

export interface SaveDesignTransportResponse {
  revisionId: SavedRevisionIdentity;
}

export type CreateDocumentTransportRequest =
  | { kind: "blank"; name: string }
  | {
      kind: "from-template";
      name: string;
      templateId: PersonalTemplateIdentity;
    }
  | {
      kind: "save-as-new";
      name: string;
      design: DesignCompositionSnapshot;
    };

export interface ImportedDocumentTransportResponse {
  documentId: AuthoredDocumentIdentity;
  name: string;
  revisionId: SavedRevisionIdentity;
  design: DesignCompositionSnapshot;
}

export interface CreatedDocumentTransportResponse {
  documentId: AuthoredDocumentIdentity;
  name: string;
  revisionId: SavedRevisionIdentity;
  design: DesignCompositionSnapshot;
}

export interface SignInTransportRequest {
  email: string;
  password: string;
}

export type ImageSourceUploadMultipartRequest = FormData;

export interface CreateTemplateTransportRequest {
  sourceDocumentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  name: string;
}
