import { imagePreviewSize, maxImageSourceDimension } from "../../../../packages/design-core/images/image-preview-size.js";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import { BackendRuntimeConfig } from "../config/backend-runtime-config.js";
import type { AccountOwnedImmutableImageSourceRecord, AccountImageSourceQuotaUsage } from "../domain/accountModels.js";
import type { AuthoredDesignLayerRecord, DesignCompositionSnapshot } from "../domain/designModels.js";
import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
  OwnedResourceOperationDecision,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type {
  DocumentImageAssetsTransportResponse,
  ImageSourceDescriptorTransportResponse,
} from "../contracts/transportSchemas.js";
import type { ImageSourceUploadBoundaryRules } from "../validation/boundaryRules.js";
import { resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";
import { SQLiteDatastore } from "../db/sqlite-datastore.js";
import { SqliteTransactionScope } from "../db/sqlite-transaction-scope.js";
import { BackendSourceFileStorage } from "../storage/backend-source-file-storage.js";

const IMAGE_SOURCE_UPLOAD_RULES: ImageSourceUploadBoundaryRules = {
  acceptedMediaTypes: ["image/png", "image/jpeg"],
  maxWidth: maxImageSourceDimension,
  maxHeight: maxImageSourceDimension,
  maxSourceBytes: resourceBudgets.maxImageSourceBytes,
  maxCommittedDistinctSourceBytesPerAccount: resourceBudgets.maxAccountStorageBytes,
  validateDecodedImageContent: true,
  normalizeJpegOrientation: true,
};

class ImageAssetProcessorError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  public constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "ImageAssetProcessorError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface DecodedImage {
  bytes: Uint8Array;
  mediaType: ImageSourceMediaType;
  width: number;
  height: number;
}

export class ImageAssetProcessor {
  private readonly previews = new Map<string, Uint8Array>();
  private readonly previewJobs = new Map<string, Promise<Uint8Array>>();
  private previewCacheBytes = 0;
  private activePreviewJobs = 0;
  private readonly previewWaiters: Array<() => void> = [];

  public readThumbnail(sourceId: ImageSourceIdentity, evidence: ServerValidatedAuthenticationEvidence): Promise<Uint8Array> {
    return this.readPreview(sourceId, 96, "png", evidence);
  }

  public readCanvasPreview(
    sourceId: ImageSourceIdentity,
    longEdge: number,
    evidence: ServerValidatedAuthenticationEvidence,
  ): Promise<Uint8Array> {
    return this.readPreview(sourceId, longEdge, "webp", evidence);
  }

  private async readPreview(
    sourceId: ImageSourceIdentity,
    longEdge: number,
    format: "png" | "webp",
    evidence: ServerValidatedAuthenticationEvidence,
  ): Promise<Uint8Array> {
    // Check ownership on every request, including in-flight and cached results.
    const source = await this.readSourceMetadata(sourceId, evidence);
    const size = imagePreviewSize(source, longEdge);
    const key = `${sourceId}:${format}:${size.width}x${size.height}`;
    const cached = this.previews.get(key);
    if (cached !== undefined) {
      this.previews.delete(key);
      this.previews.set(key, cached);
      return cached;
    }
    const existing = this.previewJobs.get(key);
    if (existing !== undefined) return existing;

    const job = (async () => {
      if (this.activePreviewJobs >= 2) {
        await new Promise<void>((resolve) => this.previewWaiters.push(resolve));
      } else {
        this.activePreviewJobs++;
      }
      try {
        const content = await this.readSourceBytes(sourceId, evidence);
        // Existing sources may have been accepted under a higher canvas budget.
        // The source dimension cap and shared worker queue bound these decodes.
        const preview = sharp(content.bytes, { limitInputPixels: maxImageSourceDimension ** 2 })
          .rotate().resize(size.width, size.height, { fit: "fill" });
        const bytes = await (format === "png" ? preview.png() : preview.webp({ quality: 90 })).toBuffer();
        const limit = resourceBudgets.maxThumbnailCacheBytes;
        if (bytes.byteLength <= limit) {
          while (this.previewCacheBytes + bytes.byteLength > limit) {
            const oldest = this.previews.keys().next().value!;
            this.previewCacheBytes -= this.previews.get(oldest)!.byteLength;
            this.previews.delete(oldest);
          }
          this.previews.set(key, bytes);
          this.previewCacheBytes += bytes.byteLength;
        }
        return bytes;
      } finally {
        const next = this.previewWaiters.shift();
        if (next === undefined) this.activePreviewJobs--;
        else next();
      }
    })();
    this.previewJobs.set(key, job);
    try {
      return await job;
    } finally {
      this.previewJobs.delete(key);
    }
  }

  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly dataStore: SQLiteDatastore,
    private readonly transactionScope: SqliteTransactionScope,
  ) {}

  /**
   * Accepts an upload only after the target document has been authorized.
   * 
   */
  public async acceptSource(input: {
    documentId: AuthoredDocumentIdentity;
    filename: string;
    submittedMediaType: string;
    bytes: Uint8Array;
    authenticationEvidence: ServerValidatedAuthenticationEvidence;
  }): Promise<ImageSourceDescriptorTransportResponse> {
    await this.authorizeResource(
      input.authenticationEvidence,
      input.documentId,
      "add_image_source_to_document",
    );

    const document = await this.dataStore.findDocument(input.documentId);
    if (document === null) {
      throw this.notFoundError();
    }

    if (input.bytes.byteLength > IMAGE_SOURCE_UPLOAD_RULES.maxSourceBytes) {
      throw new ImageAssetProcessorError(
        413,
        "IMAGE_SOURCE_TOO_LARGE",
        "The image source exceeds the permitted size.",
      );
    }

    const submittedMediaType = this.parseSubmittedMediaType(input.submittedMediaType);
    const decoded = await this.decodeImage(input.bytes, submittedMediaType);
    const sourceId = randomUUID() as ImageSourceIdentity;
    const sha256 = createHash("sha256").update(decoded.bytes).digest("hex");

    await this.assertSourceCapacity(
      input.documentId,
      document.ownerAccountId,
      decoded.bytes.byteLength,
    );

    return this.persistAcceptedSource({
      documentId: input.documentId,
      sourceId,
      ownerAccountId: document.ownerAccountId,
      filename: input.filename,
      mediaType: decoded.mediaType,
      bytes: decoded.bytes,
      width: decoded.width,
      height: decoded.height,
      sha256,
    });
  }

  /**
   * Alias for callers that use the upload operation name.
   * 
   */
  public uploadSource(input: {
    documentId: AuthoredDocumentIdentity;
    filename: string;
    submittedMediaType: string;
    bytes: Uint8Array;
    authenticationEvidence: ServerValidatedAuthenticationEvidence;
  }): Promise<ImageSourceDescriptorTransportResponse> {
    return this.acceptSource(input);
  }

  /**
   * Stages source bytes and commits their metadata and document association together.
   * 
   */
  public async persistAcceptedSource(input: {
    documentId: AuthoredDocumentIdentity;
    sourceId: ImageSourceIdentity;
    ownerAccountId: AccountIdentity;
    filename: string;
    mediaType: ImageSourceMediaType;
    bytes: Uint8Array;
    width: number;
    height: number;
    sha256: string;
  }): Promise<ImageSourceDescriptorTransportResponse> {
    BackendRuntimeConfig.getBackendSourceStorageLocation();

    const source: AccountOwnedImmutableImageSourceRecord = {
      sourceId: input.sourceId,
      ownerAccountId: input.ownerAccountId,
      filename: input.filename,
      mediaType: input.mediaType,
      byteSize: input.bytes.byteLength,
      width: input.width,
      height: input.height,
      sha256: input.sha256,
    };

    try {
      await BackendSourceFileStorage.stageSourceBytes(input.sourceId, input.bytes);

      await this.transactionScope.runTransaction(async () => {
        await this.assertSourceCapacity(
          input.documentId,
          input.ownerAccountId,
          source.byteSize,
        );

        await this.dataStore.insertImageSourceAndDocumentReference(
          source,
          input.documentId,
        );

        await BackendSourceFileStorage.promoteStagedSource(input.sourceId);
      });
    } catch (error) {
      let cleanupFailed = false;
      let cleanupFailure: unknown = undefined;

      try {
        await BackendSourceFileStorage.removeStagedSource(input.sourceId);
      } catch (cleanupError) {
        cleanupFailed = true;
        cleanupFailure = cleanupError;
      }

      try {
        const isRetained = await this.dataStore.hasRetainedImageSourceReferences(
          input.sourceId,
        );

        if (!isRetained) {
          await BackendSourceFileStorage.removeUnreferencedSource(input.sourceId);
        }
      } catch (cleanupError) {
        if (!cleanupFailed) {
          cleanupFailed = true;
          cleanupFailure = cleanupError;
        }
      }

      if (cleanupFailed) {
        throw cleanupFailure;
      }

      throw error;
    }

    return this.descriptorFromRecord(source);
  }

  /**
   * Removes the requested document reference only when the current design does not use the source.
   * 
   */
  public async removeSource(
    documentId: AuthoredDocumentIdentity,
    sourceId: ImageSourceIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    await this.authorizeResource(
      authenticationEvidence,
      sourceId,
      "remove_image_source",
    );

    const documentSources = await this.dataStore.listImageSourcesByDocument(documentId);
    const sourceIsAssociated = documentSources.some(
      (source) => source.sourceId === sourceId,
    );

    if (!sourceIsAssociated) {
      throw this.notFoundError();
    }

    const currentRevision = await this.dataStore.findCurrentRevision(documentId);
    if (currentRevision === null) {
      throw this.notFoundError();
    }

    if (this.compositionUsesSource(currentRevision.design, sourceId)) {
      throw new ImageAssetProcessorError(
        409,
        "IMAGE_SOURCE_IN_USE",
        "The image source is used by the current design and cannot be removed.",
      );
    }

    BackendRuntimeConfig.getBackendSourceStorageLocation();
    await this.releaseDocumentAssetReference(documentId, sourceId);
  }

  /**
   * Removes one document association and requests reclamation only when persisted references are absent.
   * 
   */
  public async releaseDocumentAssetReference(
    documentId: AuthoredDocumentIdentity,
    sourceId: ImageSourceIdentity,
  ): Promise<void> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      BackendRuntimeConfig.getBackendSourceStorageLocation();

      await this.transactionScope.runTransaction(async () => {
        await this.dataStore.removeDocumentAssetReference(documentId, sourceId);
      });

      const hasRetainedReferences =
        await this.dataStore.hasRetainedImageSourceReferences(sourceId);

      if (!hasRetainedReferences) {
        await BackendSourceFileStorage.removeUnreferencedSource(sourceId);
      }
    });
  }

  /**
   * Returns authorized source metadata without exposing bytes or storage paths.
   * 
   */
  public async readSourceMetadata(
    sourceId: ImageSourceIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<ImageSourceDescriptorTransportResponse> {
    await this.authorizeResource(
      authenticationEvidence,
      sourceId,
      "read_source_metadata",
    );

    const source = await this.dataStore.findImageSource(sourceId);
    if (source === null) {
      throw this.notFoundError();
    }

    return this.descriptorFromRecord(source);
  }

  /**
   * Reads immutable bytes only after source ownership has been authorized.
   * 
   */
  public async readSourceBytes(
    sourceId: ImageSourceIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<{ bytes: Uint8Array; mediaType: ImageSourceMediaType }> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      await this.authorizeResource(
        authenticationEvidence,
        sourceId,
        "read_image_source_bytes",
      );

      const source = await this.dataStore.findImageSource(sourceId);
      if (source === null) {
        throw this.notFoundError();
      }

      BackendRuntimeConfig.getBackendSourceStorageLocation();

      const bytes = await BackendSourceFileStorage.readSourceBytes(sourceId);
      return { bytes, mediaType: source.mediaType };
    });
  }

  /**
   * Lists descriptors associated with one authorized document.
   * 
   */
  public async listDocumentSources(
    documentId: AuthoredDocumentIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<DocumentImageAssetsTransportResponse> {
    await this.authorizeResource(
      authenticationEvidence,
      documentId,
      "read_document",
    );

    const sources = await this.dataStore.listImageSourcesByDocument(documentId);
    return {
      documentId,
      assets: sources.map((source) => this.descriptorFromRecord(source)),
    };
  }

  private async authorizeResource(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    resourceId: string,
    operationIdentifier: string,
  ): Promise<void> {
    const decision: OwnedResourceOperationDecision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        authenticationEvidence,
        resourceId,
        operationIdentifier,
      );

    if (decision !== "permitted") {
      throw this.notFoundError();
    }
  }

  private async assertSourceCapacity(
    documentId: AuthoredDocumentIdentity,
    ownerAccountId: AccountIdentity,
    additionalBytes: number,
  ): Promise<void> {
    const documentSources =
      await this.dataStore.listImageSourcesByDocument(documentId);

    if (
      documentSources.reduce((sum, source) => sum + source.byteSize, 0) + additionalBytes > resourceBudgets.maxDocumentSourceBytes ||
      new TextEncoder().encode(JSON.stringify(documentSources.map(source => this.descriptorFromRecord(source)))).byteLength + 1024 > resourceBudgets.maxAssetMetadataBytes
    ) {
      throw new ImageAssetProcessorError(
        429,
        "IMAGE_SOURCE_DOCUMENT_LIMIT_REACHED",
        "The document exceeds its configured image storage or metadata memory budget.",
      );
    }

    const usage: AccountImageSourceQuotaUsage = {
      accountId: ownerAccountId,
      committedDistinctSourceBytes:
        await this.dataStore.committedDistinctSourceBytesByOwner(ownerAccountId),
      limitBytes:
        IMAGE_SOURCE_UPLOAD_RULES.maxCommittedDistinctSourceBytesPerAccount,
    };

    if (
      usage.committedDistinctSourceBytes + additionalBytes >
      usage.limitBytes
    ) {
      throw new ImageAssetProcessorError(
        429,
        "IMAGE_SOURCE_ACCOUNT_QUOTA_EXCEEDED",
        "The account has reached its image-source storage quota.",
      );
    }
  }

  private parseSubmittedMediaType(
    submittedMediaType: string,
  ): ImageSourceMediaType {
    if (
      submittedMediaType === "image/png" ||
      submittedMediaType === "image/jpeg"
    ) {
      return submittedMediaType;
    }

    throw this.invalidImageError();
  }

  private async decodeImage(
    submittedBytes: Uint8Array,
    submittedMediaType: ImageSourceMediaType,
  ): Promise<DecodedImage> {
    let inputMetadata: sharp.Metadata;

    try {
      inputMetadata = await sharp(submittedBytes, { failOn: "error", limitInputPixels: Math.floor(resourceBudgets.maxDecodedImageBytes / 4) }).metadata();
    } catch {
      throw this.invalidImageError();
    }

    const detectedMediaType = this.mediaTypeForFormat(inputMetadata.format);
    if (detectedMediaType === undefined || detectedMediaType !== submittedMediaType) {
      throw this.invalidImageError();
    }

    let normalizedMetadata: sharp.Metadata;

    try {
      const normalizedBytes = await sharp(submittedBytes, { failOn: "error", limitInputPixels: Math.floor(resourceBudgets.maxDecodedImageBytes / 4) })
        .rotate()
        .toBuffer();
      normalizedMetadata = await sharp(normalizedBytes, {
        failOn: "error",
      }).metadata();
    } catch {
      throw this.invalidImageError();
    }

    const normalizedMediaType = this.mediaTypeForFormat(normalizedMetadata.format);
    const width = normalizedMetadata.width;
    const height = normalizedMetadata.height;

    if (
      normalizedMediaType !== detectedMediaType ||
      width === undefined ||
      height === undefined ||
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > IMAGE_SOURCE_UPLOAD_RULES.maxWidth ||
      height > IMAGE_SOURCE_UPLOAD_RULES.maxHeight
    ) {
      throw this.invalidImageError();
    }

    return {
      // Sharp's normalized buffer proves the input decodes and supplies
      // orientation-correct dimensions; persistence keeps the accepted upload
      // bytes unchanged for retrieval, export, and package round-tripping.
      bytes: new Uint8Array(submittedBytes),
      mediaType: normalizedMediaType,
      width,
      height,
    };
  }

  private mediaTypeForFormat(
    format: string | undefined,
  ): ImageSourceMediaType | undefined {
    if (format === "png") {
      return "image/png";
    }

    if (format === "jpeg") {
      return "image/jpeg";
    }

    return undefined;
  }

  private compositionUsesSource(
    design: DesignCompositionSnapshot,
    sourceId: ImageSourceIdentity,
  ): boolean {
    if (design.imageSourceIds.includes(sourceId)) {
      return true;
    }

    return Object.values(design.layers).some((layer) =>
      this.layerUsesSource(layer, sourceId),
    );
  }

  private layerUsesSource(
    layer: AuthoredDesignLayerRecord,
    sourceId: ImageSourceIdentity,
  ): boolean {
    if (layer.kind === "image" && layer.sourceId === sourceId) {
      return true;
    }

    if (layer.kind === "component-instance") {
      return layer.overrides.some(
        (override) =>
          override.property === "image-source" &&
          override.value === sourceId,
      );
    }

    return false;
  }

  private descriptorFromRecord(
    source: AccountOwnedImmutableImageSourceRecord,
  ): ImageSourceDescriptorTransportResponse {
    return {
      sourceId: source.sourceId,
      filename: source.filename,
      mediaType: source.mediaType,
      byteSize: source.byteSize,
      width: source.width,
      height: source.height,
      sha256: source.sha256,
    };
  }

  private invalidImageError(): ImageAssetProcessorError {
    return new ImageAssetProcessorError(
      422,
      "INVALID_IMAGE_SOURCE",
      "The submitted file is not a valid supported PNG or JPEG image.",
    );
  }

  private notFoundError(): ImageAssetProcessorError {
    return new ImageAssetProcessorError(
      404,
      "IMAGE_SOURCE_NOT_FOUND",
      "The requested image resource was not found.",
    );
  }
}

// 
