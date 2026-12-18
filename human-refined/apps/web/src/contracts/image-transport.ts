import type {
  AuthoredDocumentIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
} from "../models/design-primitives";

export type ImageSourceUploadMultipartRequest = FormData;

export interface ImageSourceDescriptorTransportResponse {
  sourceId: ImageSourceIdentity;
  filename: string;
  mediaType: ImageSourceMediaType;
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
}

export interface DocumentImageAssetsTransportResponse {
  documentId: AuthoredDocumentIdentity;
  assets: ImageSourceDescriptorTransportResponse[];
}
