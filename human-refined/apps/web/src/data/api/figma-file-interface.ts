import type { ImportedDocumentTransportResponse } from "../../contracts/document-transport";
import type { PackageExportTransportRequest } from "../../contracts/package-export-transport";
import type { FigmaCompatibilityReport } from "../../../../../packages/design-core/types/figma-compatibility";
import { HttpApiClient } from "./http-api-client";

export type ImportedFigmaDocument = ImportedDocumentTransportResponse & { compatibilityReport: FigmaCompatibilityReport };
export class FigmaFileInterface {
  private readonly http = new HttpApiClient();
  async importFile(file: File): Promise<ImportedFigmaDocument> {
    const body = new FormData(); body.append("file", file, file.name);
    return (await this.http.request<ImportedFigmaDocument, FormData>({ method: "POST", path: "/api/figma/import", body })).body;
  }
  async exportFile(request: PackageExportTransportRequest): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const response = await this.http.request<Uint8Array, PackageExportTransportRequest>({ method: "POST", path: "/api/figma/export", body: request, binaryResponse: true });
    if (response.status !== 200 || !(response.body instanceof Uint8Array)) throw new Error("The Figma local-copy response did not contain file bytes.");
    return { bytes: response.body, mimeType: response.headers.get("content-type") ?? "application/octet-stream" };
  }
}
