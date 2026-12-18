import type { ImageSourceMediaType } from "../domain/primitives.js";

export type WorkerIpcSerialization =
  "Node.js worker_threads structured-clone message payloads";

export type ExportEventsMediaType = "text/event-stream";

export type MultipartMediaType = "multipart/form-data";

export type HttpJsonMediaType = "application/json";

export type ImageBinaryMediaType = ImageSourceMediaType;

export type ExportArtifactMediaType =
  | "image/png"
  | "image/svg+xml"
  | "application/pdf";

export type PackageExportMediaType = "application/zip";
