import type {
  DocumentImageAssetsTransportResponse,
  ImageSourceDescriptorTransportResponse,
  ImageSourceUploadMultipartRequest,
} from "./image-transport";
import type {
  AuthoredDocumentIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
} from "../models/design-primitives";
import type { HttpErrorTransportBody } from "./http";

export interface PostApiDocumentImageAssets {
  method: "POST";
  path: "/api/documents/{document_id}/assets/images";
  pathParams: { document_id: AuthoredDocumentIdentity };
  queryParams: Record<string, never>;
  requestBody: ImageSourceUploadMultipartRequest;
  responseBody: ImageSourceDescriptorTransportResponse | HttpErrorTransportBody;
}

export interface DeleteApiDocumentImageAsset {
  method: "DELETE";
  path: "/api/documents/{document_id}/assets/images/{source_id}";
  pathParams: {
    document_id: AuthoredDocumentIdentity;
    source_id: ImageSourceIdentity;
  };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: void | HttpErrorTransportBody;
}

export interface GetApiDocumentImageAssets {
  method: "GET";
  path: "/api/documents/{document_id}/assets/images";
  pathParams: { document_id: AuthoredDocumentIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: DocumentImageAssetsTransportResponse | HttpErrorTransportBody;
}

export interface GetApiImageSourceMetadata {
  method: "GET";
  path: "/api/image-sources/{source_id}/metadata";
  pathParams: { source_id: ImageSourceIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: ImageSourceDescriptorTransportResponse | HttpErrorTransportBody;
}

export interface GetApiImageSourceContent {
  method: "GET";
  path: "/api/image-sources/{source_id}/content";
  pathParams: { source_id: ImageSourceIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: Uint8Array | HttpErrorTransportBody;
  responseHeaders: { "Content-Type": ImageSourceMediaType };
}

export type DocumentImageAssetsQueryResult = DocumentImageAssetsTransportResponse;
