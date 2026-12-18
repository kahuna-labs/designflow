import { DesignDocumentDraft } from "../../editor/design-document-draft";
import type { IImageAssetInterface } from "../../contracts/dependency-injection";
import type {
  ImageAssetOperationState,
} from "../../contracts/operation-state";
import type {
  DocumentImageAssetsTransportResponse,
  ImageSourceDescriptorTransportResponse,
  ImageSourceUploadMultipartRequest,
} from "../../contracts/image-transport";
import type {
  RuntimeIssue,
} from "../../contracts/http";
import type {
  DeleteApiDocumentImageAsset,
  DocumentImageAssetsQueryResult,
  GetApiDocumentImageAssets,
  GetApiImageSourceContent,
  GetApiImageSourceMetadata,
  PostApiDocumentImageAssets,
} from "../../contracts/api-routes-image-assets";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  DesignPoint,
  ImageSourceIdentity,
  ImageSourceMediaType,
} from "../../models/design-primitives";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type {
  DocumentImageAssetCollectionProjection,
} from "../../models/runtime-projections";
import { FrontendRuntimeConfig } from "./frontend-runtime-config";
import { HttpApiClient } from "./http-api-client";

type UploadIntent = Extract<
  ImageAssetOperationState,
  { state: "uploading" }
>["intent"];

type CanvasPlacementIntent = Extract<UploadIntent, { kind: "canvas-placement" }>;
type ImagePreviewState = "loading" | "ready" | "failed";

function imageSourceUsedOutsideLayer(
  design: DesignCompositionSnapshot,
  sourceId: ImageSourceIdentity,
  excludedLayerId: AuthoredDesignLayerIdentity,
): boolean {
  return Object.values(design.layers).some((layer) => {
    if (layer.kind === "image") {
      return layer.layerId !== excludedLayerId && layer.sourceId === sourceId;
    }

    return (
      layer.kind === "component-instance" &&
      layer.overrides.some(
        (override) =>
          override.property === "image-source" && override.value === sourceId,
      )
    );
  });
}

type CanvasImagePlacementBinding = (
  sourceId: ImageSourceIdentity,
  placement: {
    documentId: AuthoredDocumentIdentity;
    pageId: AuthoredDesignPageIdentity;
    position: DesignPoint;
    parentLayerId?: AuthoredDesignLayerIdentity;
    insertionIndex: number;
  },
  ) => Promise<void>;

type SourceBytesResponse = {
  sourceId: ImageSourceIdentity;
  ok: boolean;
  bytes?: Uint8Array;
  mediaType?: ImageSourceMediaType;
  issue?: RuntimeIssue;
};

type SourceBytesResult = {
  sourceId: ImageSourceIdentity;
  bytes: Uint8Array;
  mediaType: ImageSourceMediaType;
};

type SourceMetadataProjection =
  | {
      state: "available";
      metadata: ImageSourceDescriptorTransportResponse;
    }
  | {
      state: "unavailable";
      issue: RuntimeIssue;
    };

class ImageAssetOperationError extends Error {
  readonly issue: RuntimeIssue;

  constructor(issue: RuntimeIssue) {
    super(issue.message);
    this.name = "ImageAssetOperationError";
    this.issue = issue;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMediaType(value: unknown): ImageSourceMediaType {
  if (value !== "image/png" && value !== "image/jpeg") {
    throw new TypeError("The image-source response has an unsupported media type.");
  }

  return value;
}

function parseDescriptor(
  value: unknown,
): ImageSourceDescriptorTransportResponse {
  if (!isRecord(value)) {
    throw new TypeError("The image-source response is not an object.");
  }

  const sourceId = value.sourceId;
  const filename = value.filename;
  const mediaType = value.mediaType;
  const byteSize = value.byteSize;
  const width = value.width;
  const height = value.height;
  const sha256 = value.sha256;

  if (
    typeof sourceId !== "string" ||
    typeof filename !== "string" ||
    typeof byteSize !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    typeof sha256 !== "string"
  ) {
    throw new TypeError("The image-source response is missing required descriptor fields.");
  }

  return {
    sourceId: sourceId as ImageSourceIdentity,
    filename,
    mediaType: parseMediaType(mediaType),
    byteSize,
    width,
    height,
    sha256,
  };
}

function parseDocumentImageAssets(
  value: unknown,
  expectedDocumentId: AuthoredDocumentIdentity,
): DocumentImageAssetsTransportResponse {
  if (!isRecord(value)) {
    throw new TypeError("The document image-assets response is not an object.");
  }

  if (value.documentId !== expectedDocumentId) {
    throw new Error("The image-assets response belongs to a different document.");
  }

  if (!Array.isArray(value.assets)) {
    throw new TypeError("The document image-assets response has no asset collection.");
  }

  return {
    documentId: expectedDocumentId,
    assets: value.assets.map(parseDescriptor),
  };
}

export class ImageAssetInterface implements IImageAssetInterface {
  private readonly httpApiClient = new HttpApiClient();
  private readonly designDocumentDraft = new DesignDocumentDraft();
  private readonly inFlightRemovals = new Map<string, Promise<void>>();
  private readonly documentAssetCollectionProjections = new Map<
    AuthoredDocumentIdentity,
    DocumentImageAssetCollectionProjection
  >();
  private sourceMetadataProjection: SourceMetadataProjection | null = null;

  private requireConfiguredApiBase(): void {
    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      throw new Error(
        "Image asset requests cannot be sent because the frontend HTTP API configuration is missing or invalid.",
      );
    }
  }

  private removalKey(
    documentId: AuthoredDocumentIdentity,
    sourceId: ImageSourceIdentity,
  ): string {
    return JSON.stringify([documentId, sourceId]);
  }

  async uploadSource(
    file: File,
    documentId: AuthoredDocumentIdentity,
    intent: UploadIntent,
  ): Promise<ImageSourceDescriptorTransportResponse> {
    // 
    if (intent.documentId !== documentId) {
      throw new Error("The upload intent does not match the target document.");
    }

    this.requireConfiguredApiBase();

    const body: ImageSourceUploadMultipartRequest = new FormData();
    body.append("file", file, file.name);

    const route: PostApiDocumentImageAssets = {
      method: "POST",
      path: "/api/documents/{document_id}/assets/images",
      pathParams: { document_id: documentId },
      queryParams: {},
      requestBody: body,
      responseBody: {} as ImageSourceDescriptorTransportResponse,
    };

    const response = await this.httpApiClient.request<
      unknown,
      ImageSourceUploadMultipartRequest
    >({
      method: route.method,
      path: route.path,
      pathParams: route.pathParams,
      body: route.requestBody,
    });

    return parseDescriptor(response.body);
  }

  async reconcileAcceptedDescriptor(
    descriptor: ImageSourceDescriptorTransportResponse,
    intent: UploadIntent,
    commitCanvasImage?: CanvasImagePlacementBinding,
  ): Promise<void> {
    // 
    const acceptedDescriptor = parseDescriptor(descriptor);
    const collection = await this.listDocumentSources(intent.documentId);

    if (
      !collection.assets.some(
        (asset) => asset.sourceId === acceptedDescriptor.sourceId,
      )
    ) {
      throw new Error(
        `Accepted image source ${acceptedDescriptor.sourceId} is absent from its document collection.`,
      );
    }

    if (intent.kind === "asset-import") {
      return;
    }

    const content = await this.readSourceBytes(acceptedDescriptor.sourceId);
    await this.applyCapturedImageIntent(
      acceptedDescriptor,
      intent,
      content,
      commitCanvasImage,
    );
  }

  async applyCapturedImageIntent(
    descriptor: ImageSourceDescriptorTransportResponse,
    intent: UploadIntent,
    content: SourceBytesResult,
    commitCanvasImage?: CanvasImagePlacementBinding,
  ): Promise<void> {
    // 
    const acceptedDescriptor = parseDescriptor(descriptor);

    if (
      content.sourceId !== acceptedDescriptor.sourceId ||
      !(content.bytes instanceof Uint8Array) ||
      content.bytes.byteLength === 0 ||
      content.mediaType !== acceptedDescriptor.mediaType
    ) {
      throw new Error("The accepted image source content is not ready for use.");
    }

    if (intent.kind === "asset-import") {
      return;
    }

    if (intent.kind === "canvas-placement") {
      await this.commitCapturedCanvasPlacement(
        acceptedDescriptor.sourceId,
        intent,
        commitCanvasImage,
      );
      return;
    }

    const draft = this.designDocumentDraft.getOpenDesignDraftProjection();

    if (draft === null || draft.documentId !== intent.documentId) {
      throw new Error(
        "The captured replacement document is no longer the open design.",
      );
    }

    const layerEntry = Object.entries(draft.currentDesign.layers).find(
      ([, layer]) => layer.layerId === intent.layerId,
    );

    if (layerEntry === undefined || layerEntry[1].kind !== "image") {
      throw new Error(
        "The captured replacement target is no longer an image layer in the open design.",
      );
    }

    const [layerKey, imageLayer] = layerEntry;

    if (imageLayer.sourceId === acceptedDescriptor.sourceId) {
      return;
    }

    const previousSourceId = imageLayer.sourceId;
    const previousSourceRemainsUsed = imageSourceUsedOutsideLayer(
      draft.currentDesign,
      previousSourceId,
      imageLayer.layerId,
    );
    const imageSourceIds = draft.currentDesign.imageSourceIds.filter(
      (sourceId) =>
        sourceId !== previousSourceId || previousSourceRemainsUsed,
    );

    if (!imageSourceIds.includes(acceptedDescriptor.sourceId)) {
      imageSourceIds.push(acceptedDescriptor.sourceId);
    }

    const nextDesign = {
      ...draft.currentDesign,
      imageSourceIds,
      layers: {
        ...draft.currentDesign.layers,
        [layerKey]: {
          ...imageLayer,
          sourceId: acceptedDescriptor.sourceId,
        },
      },
    };

    // Apply one complete authored snapshot while preserving the target layer's identity
    // and every property other than its accepted source reference.
    this.designDocumentDraft.applyValidatedCommand(nextDesign);
  }

  removeSource(
    sourceId: ImageSourceIdentity,
    documentId: AuthoredDocumentIdentity,
  ): Promise<void> {
    // 
    const key = this.removalKey(documentId, sourceId);
    const existingRemoval = this.inFlightRemovals.get(key);

    if (existingRemoval !== undefined) {
      return existingRemoval;
    }

    const trackedRemoval = this.performSourceRemoval(sourceId, documentId).finally(
      () => {
        if (this.inFlightRemovals.get(key) === trackedRemoval) {
          this.inFlightRemovals.delete(key);
        }
      },
    );
    this.inFlightRemovals.set(key, trackedRemoval);

    return trackedRemoval;
  }

  private async performSourceRemoval(
    sourceId: ImageSourceIdentity,
    documentId: AuthoredDocumentIdentity,
  ): Promise<void> {
    this.requireConfiguredApiBase();

    const route: DeleteApiDocumentImageAsset = {
      method: "DELETE",
      path: "/api/documents/{document_id}/assets/images/{source_id}",
      pathParams: {
        document_id: documentId,
        source_id: sourceId,
      },
      queryParams: {},
      requestBody: undefined,
      responseBody: undefined,
    };

    await this.httpApiClient.request<void>({
      method: route.method,
      path: route.path,
      pathParams: route.pathParams,
    });

    this.reconcileRemovalResult({ ok: true }, documentId, sourceId);
  }

  reconcileRemovalResult(
    result: { ok: boolean; issue?: RuntimeIssue },
    documentId: AuthoredDocumentIdentity,
    sourceId: ImageSourceIdentity,
  ): void {
    // 
    this.inFlightRemovals.delete(this.removalKey(documentId, sourceId));

    if (!result.ok) {
      const issue = result.issue;

      if (issue === undefined) {
        throw new Error(
          "A rejected image-source removal did not include its required issue.",
        );
      }

      throw new ImageAssetOperationError(issue);
    }

    // ImageAssetsPanel owns the observed TanStack Query projection and refreshes it after
    // this successful request; the interface never removes an asset optimistically.
  }

  async listDocumentSources(
    documentId: AuthoredDocumentIdentity,
  ): Promise<DocumentImageAssetsTransportResponse> {
    // 
    this.requireConfiguredApiBase();

    const route: GetApiDocumentImageAssets = {
      method: "GET",
      path: "/api/documents/{document_id}/assets/images",
      pathParams: { document_id: documentId },
      queryParams: {},
      requestBody: undefined,
      responseBody: {} as DocumentImageAssetsTransportResponse,
    };

    const response = await this.httpApiClient.request<unknown>({
      method: route.method,
      path: route.path,
      pathParams: route.pathParams,
    });

    const collection = parseDocumentImageAssets(response.body, documentId);
    this.projectDocumentImageAssetCollection(collection);
    return collection;
  }

  getDocumentImageAssetCollectionProjection(
    documentId: AuthoredDocumentIdentity,
  ): DocumentImageAssetCollectionProjection {
    const projection = this.documentAssetCollectionProjections.get(documentId);

    if (projection === undefined) {
      return { documentId, state: "loading", assets: [] };
    }

    return {
      ...projection,
      assets: projection.assets.map((asset) => ({ ...asset })),
      ...(projection.issue === undefined ? {} : { issue: { ...projection.issue } }),
    };
  }

  projectSourcePreviewState(
    documentId: AuthoredDocumentIdentity,
    sourceId: ImageSourceIdentity,
    previewState: ImagePreviewState,
  ): void {
    const projection = this.documentAssetCollectionProjections.get(documentId);

    if (projection === undefined || projection.state !== "available") {
      return;
    }

    const assetIndex = projection.assets.findIndex(
      (asset) => asset.sourceId === sourceId,
    );

    if (assetIndex === -1) {
      return;
    }

    this.documentAssetCollectionProjections.set(documentId, {
      ...projection,
      assets: projection.assets.map((asset) =>
        asset.sourceId === sourceId ? { ...asset, previewState } : asset,
      ),
    });
  }

  private projectDocumentImageAssetCollection(
    collection: DocumentImageAssetsTransportResponse,
  ): void {
    const previous = this.documentAssetCollectionProjections.get(
      collection.documentId,
    );
    const previousPreviewStates = new Map<
      ImageSourceIdentity,
      ImagePreviewState
    >();

    for (const asset of previous?.assets ?? []) {
      previousPreviewStates.set(asset.sourceId, asset.previewState);
    }

    this.documentAssetCollectionProjections.set(collection.documentId, {
      documentId: collection.documentId,
      state: "available",
      assets: collection.assets.map((asset) => ({
        ...asset,
        previewState: previousPreviewStates.get(asset.sourceId) ?? "loading",
      })),
    });
  }

  private async commitCapturedCanvasPlacement(
    sourceId: ImageSourceIdentity,
    intent: CanvasPlacementIntent,
    commitCanvasImage?: CanvasImagePlacementBinding,
  ): Promise<void> {
    if (commitCanvasImage === undefined) {
      throw new Error(
        "Accepted canvas image placement requires the editor's placement binding.",
      );
    }

    await commitCanvasImage(sourceId, {
      documentId: intent.documentId,
      pageId: intent.pageId,
      position: intent.position,
      insertionIndex: intent.insertionIndex,
      ...(intent.parentLayerId === null
        ? {}
        : { parentLayerId: intent.parentLayerId }),
    });
  }

  async readSourceMetadata(
    sourceId: ImageSourceIdentity,
    signal?: AbortSignal,
  ): Promise<ImageSourceDescriptorTransportResponse> {
    // 
    this.requireConfiguredApiBase();

    const route: GetApiImageSourceMetadata = {
      method: "GET",
      path: "/api/image-sources/{source_id}/metadata",
      pathParams: { source_id: sourceId },
      queryParams: {},
      requestBody: undefined,
      responseBody: {} as ImageSourceDescriptorTransportResponse,
    };

    const response = await this.httpApiClient.request<unknown>({
      method: route.method,
      path: route.path,
      pathParams: route.pathParams,
      signal,
    });
    const metadata = parseDescriptor(response.body);

    if (metadata.sourceId !== sourceId) {
      throw new Error("The image-source metadata response has a different identity.");
    }

    this.projectSourceMetadata(metadata);
    return metadata;
  }

  projectSourceMetadata(
    metadata: ImageSourceDescriptorTransportResponse,
  ): void {
    // 
    this.sourceMetadataProjection = {
      state: "available",
      metadata: parseDescriptor(metadata),
    };
  }

  projectSourceMetadataError(issue: RuntimeIssue): void {
    // 
    this.sourceMetadataProjection = {
      state: "unavailable",
      issue,
    };
  }

  getSourceMetadataProjection(): SourceMetadataProjection | null {
    return this.sourceMetadataProjection;
  }

  async readThumbnailBytes(sourceId: ImageSourceIdentity): Promise<SourceBytesResult> {
    this.requireConfiguredApiBase();
    const response = await this.httpApiClient.request<Uint8Array>({ method: "GET",
      path: "/api/image-sources/{source_id}/thumbnail", pathParams: { source_id: sourceId }, binaryResponse: true });
    if (!(response.body instanceof Uint8Array) || response.body.byteLength === 0) throw new Error("The image thumbnail has no bytes.");
    return { sourceId, bytes: response.body, mediaType: "image/png" };
  }

  async readCanvasPreview(sourceId: ImageSourceIdentity, longEdge: number, signal: AbortSignal): Promise<Blob> {
    const response = await this.httpApiClient.request<Uint8Array>({
      method: "GET",
      path: "/api/image-sources/{source_id}/preview",
      pathParams: { source_id: sourceId },
      queryParams: { longEdge: String(longEdge) },
      binaryResponse: true,
      signal,
    });
    if (response.headers.get("Content-Type") !== "image/webp" || response.body.byteLength === 0) {
      throw new Error("The canvas image preview is unavailable.");
    }
    return new Blob([new Uint8Array(response.body)], { type: "image/webp" });
  }

  async readSourceBytes(
    sourceId: ImageSourceIdentity,
  ): Promise<SourceBytesResult> {
    // 
    this.requireConfiguredApiBase();

    const route: GetApiImageSourceContent = {
      method: "GET",
      path: "/api/image-sources/{source_id}/content",
      pathParams: { source_id: sourceId },
      queryParams: {},
      requestBody: undefined,
      responseBody: {} as Uint8Array,
      responseHeaders: { "Content-Type": "image/png" },
    };

    const response = await this.httpApiClient.request<Uint8Array>({
      method: route.method,
      path: route.path,
      pathParams: route.pathParams,
      binaryResponse: true,
    });

    if (!(response.body instanceof Uint8Array) || response.body.byteLength === 0) {
      throw new Error("The authorized image-source content response has no bytes.");
    }

    const contentType = response.headers.get("Content-Type");

    if (contentType === null) {
      throw new Error("The authorized image-source response has no Content-Type.");
    }

    const result = this.handleSourceBytesResponse({
      sourceId,
      ok: true,
      bytes: response.body,
      mediaType: parseMediaType(contentType),
    });

    return result;
  }

  retrieveSourceContent(
    sourceId: ImageSourceIdentity,
  ): Promise<SourceBytesResult> {
    // 
    return this.readSourceBytes(sourceId);
  }

  handleSourceBytesResponse(response: SourceBytesResponse): SourceBytesResult {
    // 
    if (!response.ok) {
      const issue = response.issue;

      if (issue === undefined) {
        throw new Error(
          "A failed image-source content response did not include its required issue.",
        );
      }

      throw new ImageAssetOperationError(issue);
    }

    const bytes = response.bytes;
    const mediaType = response.mediaType;

    if (bytes === undefined || mediaType === undefined) {
      throw new Error(
        "A successful image-source content response did not include bytes and media type.",
      );
    }

    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
      throw new Error("The successful image-source content response has no bytes.");
    }

    return {
      sourceId: response.sourceId,
      bytes,
      mediaType: parseMediaType(mediaType),
    };
  }

  upload_source(
    file: File,
    document_id: string,
    layer_id?: string,
  ): Promise<unknown> {
    const documentId = document_id as AuthoredDocumentIdentity;
    const intent: UploadIntent =
      layer_id === undefined
        ? {
            kind: "asset-import",
            documentId,
          }
        : {
            kind: "replacement",
            documentId,
            layerId: layer_id as AuthoredDesignLayerIdentity,
          };

    return this.uploadSource(file, documentId, intent);
  }

  remove_source(
    document_id: string,
    source_id: string,
  ): Promise<void> {
    return this.removeSource(
      source_id as ImageSourceIdentity,
      document_id as AuthoredDocumentIdentity,
    );
  }

  list_document_sources(
    document_id: string,
  ): Promise<DocumentImageAssetsQueryResult> {
    return this.listDocumentSources(document_id as AuthoredDocumentIdentity);
  }

  read_source_bytes(source_id: string): Promise<{
    sourceId: ImageSourceIdentity;
    bytes: Uint8Array;
    mediaType: ImageSourceMediaType;
  }> {
    return this.readSourceBytes(source_id as ImageSourceIdentity);
  }
}

// 
