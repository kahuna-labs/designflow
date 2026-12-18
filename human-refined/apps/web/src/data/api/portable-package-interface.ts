import type {
  PostApiPackagesExport,
  PostApiPackagesImport,
} from "../../contracts/api-routes";
import type { ImportedDocumentTransportResponse } from "../../contracts/document-transport";
import {
  PACKAGE_IMPORT_FILE_FIELD_NAME,
  type PackageExportTransportRequest,
} from "../../contracts/package-export-transport";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../../models/design-primitives";

import { FrontendRuntimeConfig } from "./frontend-runtime-config";
import { HttpApiClient } from "./http-api-client";

const PACKAGE_EXPORT_PATH: PostApiPackagesExport["path"] =
  "/api/packages/export";
const PACKAGE_IMPORT_PATH: PostApiPackagesImport["path"] =
  "/api/packages/import";

function requireResponseHeader(
  headers: Record<string, string>,
  name: string,
): string {
  const value = headers[name];

  if (value === undefined) {
    throw new TypeError(`The package export response is missing ${name}.`);
  }

  return value;
}

export class PortablePackageInterface {
  private readonly httpApiClient = new HttpApiClient();

  private requireConfiguredApiBase(): void {
    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }
  }

  async exportPackage(
    documentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
    filename: string,
  ): Promise<{
    status: number;
    headers: PostApiPackagesExport["responseHeaders"];
    body: PostApiPackagesExport["responseBody"];
  }> {
    this.requireConfiguredApiBase();

    const request: PackageExportTransportRequest = {
      documentId,
      revisionId,
      filename,
    };

    // Submit only the captured saved document and revision.
    const response = await this.httpApiClient.postBinary(
      PACKAGE_EXPORT_PATH,
      request,
    );

    const contentType = requireResponseHeader(
      response.headers,
      "content-type",
    );
    if (contentType !== "application/zip") {
      throw new TypeError(
        "The package export response did not contain application/zip bytes.",
      );
    }

    const contentDisposition = requireResponseHeader(
      response.headers,
      "content-disposition",
    );

    const body = response.body;
    if (!(body instanceof Uint8Array)) {
      throw new TypeError(
        "The successful package export response did not contain binary bytes.",
      );
    }

    // Return the direct artifact response; the controls own downloading.
    return {
      status: response.status,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": contentDisposition,
      },
      body,
    };
  }

  async importPackage(
    candidate: File,
  ): Promise<ImportedDocumentTransportResponse> {
    this.requireConfiguredApiBase();

    const body: PostApiPackagesImport["requestBody"] = new FormData();
    body.append(PACKAGE_IMPORT_FILE_FIELD_NAME, candidate, candidate.name);

    const response = await this.httpApiClient.request<
      ImportedDocumentTransportResponse,
      PostApiPackagesImport["requestBody"]
    >({
      method: "POST",
      path: PACKAGE_IMPORT_PATH,
      body,
    });

    return response.body;
  }

  teardown(): void {
    // This transport has no attached observation or child presentation to detach.
  }
}

// 
