import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type { PersonalTemplateIdentity } from "../models/design-domain";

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

export interface SaveDesignTransportRequest {
  baseRevisionId: SavedRevisionIdentity;
  design: DesignCompositionSnapshot;
}

export interface RenameDocumentTransportRequest {
  name: string;
}

export interface SaveDesignTransportResponse {
  revisionId: SavedRevisionIdentity;
}

export interface DocumentLibraryTransportRow {
  documentId: AuthoredDocumentIdentity;
  name: string;
  modifiedAt: string;
  pageCount: number;
  previewAvailable: boolean;
}

export interface SavedDocumentTransportResponse {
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

export type DocumentLibraryQueryResult = DocumentLibraryTransportRow[];
