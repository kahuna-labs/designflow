import type { ExportOperationIdentity } from "../models/design-primitives";
import type { HttpErrorTransportBody } from "./http";
import type {
  AcceptedExportTransportResponse,
  CapturedDesignExportRequest,
  ExportStatusSseEvent,
} from "./package-export-transport";

export interface PostApiExports {
  method: "POST";
  path: "/api/exports";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: CapturedDesignExportRequest;
  responseBody: AcceptedExportTransportResponse | HttpErrorTransportBody;
}

export interface GetApiExportEvents {
  method: "GET";
  path: "/api/exports/{export_operation_id}/events";
  pathParams: { export_operation_id: ExportOperationIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  eventPayload: ExportStatusSseEvent;
  responseHeaders: { "Content-Type": "text/event-stream" };
}

export interface GetApiExportArtifact {
  method: "GET";
  path: "/api/exports/:export_operation_id/artifact";
  pathParams: { export_operation_id: ExportOperationIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: Uint8Array | HttpErrorTransportBody;
  responseHeaders: {
    "Content-Type": string;
    "Content-Disposition": string;
  };
}
