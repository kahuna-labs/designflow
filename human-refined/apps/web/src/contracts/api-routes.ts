import type { HttpErrorTransportBody } from "./http";
import type {
  CreateDocumentTransportRequest,
  CreatedDocumentTransportResponse,
  DocumentLibraryTransportRow,
  ImportedDocumentTransportResponse,
  RenameDocumentTransportRequest,
  SaveDesignTransportRequest,
  SaveDesignTransportResponse,
  SavedDocumentTransportResponse,
} from "./document-transport";
import type {
  PackageExportTransportRequest,
  PackageImportMultipartRequest,
} from "./package-export-transport";
import type { CreateTemplateTransportRequest } from "./template-transport";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";

export interface PostApiTemplates {
  method: "POST";
  path: "/api/templates";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: CreateTemplateTransportRequest;
  responseBody: void | HttpErrorTransportBody;
}

export interface PatchApiDocumentRename {
  method: "PATCH";
  path: "/api/documents/{ document_id }";
  pathParams: { document_id: AuthoredDocumentIdentity };
  queryParams: Record<string, never>;
  requestBody: RenameDocumentTransportRequest;
  responseBody: void | HttpErrorTransportBody;
}

export interface GetApiDocumentRevision {
  method: "GET";
  path: "/api/documents/{document_id}/revisions/{revision_id}";
  pathParams: {
    document_id: AuthoredDocumentIdentity;
    revision_id: SavedRevisionIdentity;
  };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: SavedDocumentTransportResponse | HttpErrorTransportBody;
}

export interface PostApiDocumentDuplicate {
  method: "POST";
  path: "/api/documents/{ document_id }/duplicate";
  pathParams: { document_id: AuthoredDocumentIdentity };
  queryParams: Record<string, never>;
  requestBody: Record<string, never>;
  responseBody: void | HttpErrorTransportBody;
}

export interface GetApiDocumentByDocumentId {
  method: "GET";
  path: "/api/documents/{document_id}";
  pathParams: { document_id: AuthoredDocumentIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: SavedDocumentTransportResponse | HttpErrorTransportBody;
}

export interface GetApiDocuments {
  method: "GET";
  path: "/api/documents";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: DocumentLibraryTransportRow[] | HttpErrorTransportBody;
}

export interface PostApiDocuments {
  method: "POST";
  path: "/api/documents";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: CreateDocumentTransportRequest;
  responseBody: CreatedDocumentTransportResponse | HttpErrorTransportBody;
}

export interface PatchApiDocumentDesign {
  method: "PATCH";
  path: "/api/documents/{document_id}/design";
  pathParams: { document_id: AuthoredDocumentIdentity };
  queryParams: Record<string, never>;
  requestBody: SaveDesignTransportRequest;
  responseBody: SaveDesignTransportResponse | HttpErrorTransportBody;
}

export interface PostApiPackagesExport {
  method: "POST";
  path: "/api/packages/export";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: PackageExportTransportRequest;
  responseBody: Uint8Array | HttpErrorTransportBody;
  responseHeaders: {
    "Content-Type": "application/zip";
    "Content-Disposition": string;
  };
}

export interface PostApiPackagesImport {
  method: "POST";
  path: "/api/packages/import";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: PackageImportMultipartRequest;
  responseBody: ImportedDocumentTransportResponse | HttpErrorTransportBody;
}

export interface DeleteApiDocument {
  method: "DELETE";
  path: "/api/documents/{document_id}";
  pathParams: { document_id: AuthoredDocumentIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: void | HttpErrorTransportBody;
}
