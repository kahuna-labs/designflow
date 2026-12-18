import { FrontendRuntimeConfig } from "./frontend-runtime-config";
import type { HttpErrorTransportBody, HttpJsonMediaType } from "../../contracts/http";
import type { GetApiImageSourceContent } from "../../contracts/api-routes-image-assets";
import type { PostApiPackagesExport } from "../../contracts/api-routes";
import type { PackageExportTransportRequest } from "../../contracts/package-export-transport";
import type { ImageSourceIdentity } from "../../models/design-primitives";

const JSON_CONTENT_TYPE: HttpJsonMediaType = "application/json";
const IMAGE_SOURCE_CONTENT_PATH: GetApiImageSourceContent["path"] =
  "/api/image-sources/{source_id}/content";
const PACKAGE_EXPORT_PATH: PostApiPackagesExport["path"] =
  "/api/packages/export";

class FrontendHttpApiConfigurationError extends Error {
  constructor() {
    super("Frontend HTTP API configuration is missing or invalid; no request was sent.");
    this.name = "FrontendHttpApiConfigurationError";
  }
}

class HttpApiError extends Error {
  readonly status: number;
  readonly headers: Headers;
  readonly body: HttpErrorTransportBody;
  readonly code: string;
  readonly correlationId: string;

  constructor(
    status: number,
    headers: Headers,
    body: HttpErrorTransportBody,
  ) {
    super(body.message);
    this.name = "HttpApiError";
    this.status = status;
    this.headers = headers;
    this.body = body;
    this.code = body.code;
    this.correlationId = body.correlationId;
  }
}

function resolvePath(
  path: string,
  pathParams: Record<string, string> | undefined,
): string {
  const parameters = pathParams ?? {};
  const usedParameters = new Set<string>();

  const resolvedPath = path.replace(
    /\{\s*([^{}]+?)\s*\}|:([A-Za-z_][A-Za-z0-9_]*)/g,
    (_placeholder, bracedName: string | undefined, colonName: string | undefined) => {
      const name = (bracedName ?? colonName)?.trim();

      if (name === undefined || !Object.prototype.hasOwnProperty.call(parameters, name)) {
        throw new TypeError(`Missing path parameter: ${name ?? "unknown"}`);
      }

      usedParameters.add(name);
      return encodeURIComponent(parameters[name]);
    },
  );

  if (/\{[^}]*\}|(^|\/):[A-Za-z_]/.test(resolvedPath)) {
    throw new TypeError("The request path contains an unresolved path parameter.");
  }

  for (const name of Object.keys(parameters)) {
    if (!usedParameters.has(name)) {
      throw new TypeError(`Path parameter is not present in the request path: ${name}`);
    }
  }

  return resolvedPath;
}

function headersToRecord(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, name) => {
    result[name] = value;
  });
  return result;
}

export class HttpApiClient {
  // 
  // 
  // 
  async request<TResponse, TRequestBody = void>(request: {
    method: string;
    path: string;
    pathParams?: Record<string, string>;
    queryParams?: Record<string, string>;
    body?: TRequestBody;
    binaryResponse?: boolean;
    signal?: AbortSignal;
  }): Promise<{ status: number; headers: Headers; body: TResponse }> {
    const apiBase = FrontendRuntimeConfig.getFrontendHttpApiBase();
    if (apiBase === null) {
      throw new FrontendHttpApiConfigurationError();
    }

    const resolvedPath = resolvePath(request.path, request.pathParams);
    const url = new URL(`${apiBase}/${resolvedPath.replace(/^\/+/, "")}`);

    for (const [name, value] of Object.entries(request.queryParams ?? {})) {
      url.searchParams.set(name, value);
    }

    const headers = new Headers();
    let requestBody: BodyInit | undefined;

    if (request.body !== undefined) {
      if (request.body instanceof FormData) {
        // Let the browser set the multipart boundary for FormData.
        requestBody = request.body;
      } else {
        headers.set("Content-Type", JSON_CONTENT_TYPE);
        requestBody = JSON.stringify(request.body);
      }
    }

    const response = await fetch(url, {
      method: request.method,
      headers,
      body: requestBody,
      credentials: "include",
      signal: request.signal,
    });

    if (!response.ok) {
      const errorBody = (await response.json()) as HttpErrorTransportBody;
      throw new HttpApiError(response.status, response.headers, errorBody);
    }

    let body: TResponse;

    if (response.status === 204 || response.status === 205 || response.body === null) {
      body = undefined as TResponse;
    } else if (request.binaryResponse === true) {
      body = new Uint8Array(await response.arrayBuffer()) as TResponse;
    } else {
      const responseText = await response.text();
      body = responseText.length === 0
        ? (undefined as TResponse)
        : (JSON.parse(responseText) as TResponse);
    }

    return {
      status: response.status,
      headers: response.headers,
      body,
    };
  }

  // 
  async get(
    sourceId: ImageSourceIdentity,
  ): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
    const response = await this.request<Uint8Array>({
      method: "GET",
      path: IMAGE_SOURCE_CONTENT_PATH,
      pathParams: { source_id: sourceId },
      binaryResponse: true,
    });

    return {
      status: response.status,
      headers: headersToRecord(response.headers),
      body: response.body,
    };
  }

  // 
  async post(
    path: "/api/packages/export",
    body: PackageExportTransportRequest,
  ): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
    return this.postBinary(path, body);
  }

  // 
  async postBinary(
    path: "/api/packages/export",
    body: PackageExportTransportRequest,
  ): Promise<{ status: number; headers: Record<string, string>; body: unknown }> {
    const response = await this.request<Uint8Array, PackageExportTransportRequest>({
      method: "POST",
      path: PACKAGE_EXPORT_PATH,
      body,
      binaryResponse: true,
    });

    return {
      status: response.status,
      headers: headersToRecord(response.headers),
      body: response.body,
    };
  }
}

// 
