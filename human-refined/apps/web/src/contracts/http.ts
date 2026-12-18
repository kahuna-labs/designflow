import type { ImageSourceMediaType } from "../models/design-primitives";

export type MultipartMediaType = "multipart/form-data";

export type HttpJsonMediaType = "application/json";

export interface AccountRegistrationTransportRequest {
  email: string;
  password: string;
}

export type ExportArtifactMediaType =
  | "image/jpeg"
  | "image/png"
  | "image/svg+xml"
  | "application/pdf";

export interface SignInTransportRequest {
  email: string;
  password: string;
}

export interface RuntimeIssue {
  code: string;
  message: string;
  correlationId: string;
}

export type ImageBinaryMediaType = ImageSourceMediaType;

export type PackageExportMediaType = "application/zip";

export type HttpErrorTransportBody = RuntimeIssue;
