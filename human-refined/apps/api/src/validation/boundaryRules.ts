import type { ImageSourceMediaType } from "../domain/primitives.js";
import { resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";

/** Multipart field consumed by the package-import route. */
export const PACKAGE_IMPORT_FILE_FIELD_NAME = "file" as const;
export const PACKAGE_IMPORT_MAX_SOURCE_BYTES = resourceBudgets.maxImageSourceBytes;
// Archive indexing is bounded by its metadata allocation, not an image count.
export const PACKAGE_IMPORT_MAX_SOURCE_COUNT = Math.floor(resourceBudgets.maxAssetMetadataBytes / 128);
export const PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES = resourceBudgets.maxDocumentSourceBytes;
export const PACKAGE_IMPORT_MAX_MANIFEST_BYTES = resourceBudgets.maxDocumentJsonBytes;
export const PACKAGE_IMPORT_MAX_EXPANDED_BYTES =
  Math.min(PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES + PACKAGE_IMPORT_MAX_MANIFEST_BYTES, resourceBudgets.maxImportMemoryBytes / 2);
export const PACKAGE_IMPORT_MAX_ARCHIVE_BYTES =
  PACKAGE_IMPORT_MAX_EXPANDED_BYTES + 1_048_576;

export interface ImageSourceUploadBoundaryRules {
  acceptedMediaTypes: ImageSourceMediaType[];
  maxWidth: 4096;
  maxHeight: 4096;
  maxSourceBytes: number;
  maxCommittedDistinctSourceBytesPerAccount: number;
  validateDecodedImageContent: true;
  normalizeJpegOrientation: true;
}

export interface ConcurrencyAndAtomicityContract {
  joinOrSubmitSave(
    documentId: string,
    baseRevisionId: string,
    snapshot: unknown
  ): Promise<unknown>;

  insertRevisionIfCurrent(
    documentId: string,
    baseRevisionId: string,
    revision: unknown
  ): Promise<string | null>;

  /**
   * Independently submitted transactions on the same SQLite connection wait
   * for the prior callback and its commit or rollback to finish. Nested work
   * reuses the transaction only while that callback is still active.
   */
  runTransaction<T>(work: () => Promise<T>): Promise<T>;

  recheckAccountSourceQuota(accountId: string): Promise<void>;

  acceptWorkerMessage(
    operationId: string,
    sequence: number,
    message: unknown
  ): boolean;
}

export interface PackageImportBoundaryRules {
  fileFieldName: typeof PACKAGE_IMPORT_FILE_FIELD_NAME;
  maxArchiveBytes: number;
  maxExpandedBytes: number;
  maxManifestBytes: number;
  maxSourceBytes: number;
  maxSources: number;
  maxTotalSourceBytes: number;
  validateFormatVersion: true;
  validateArchivePaths: true;
  validateDocumentStructureAndReferences: true;
  validateEmbeddedImageContentAndLimits: true;
  rejectUnsupportedOrMalformedPackages: true;
  remapImportedAuthoredIdentities: true;
  stageSourcesBeforeDatabaseCommit: true;
  commitDocumentRevisionSourcesAndQuotaAtomically: true;
  removeStagedSourcesWhenImportFails: true;
}

export const PACKAGE_IMPORT_BOUNDARY_RULES: PackageImportBoundaryRules = {
  fileFieldName: PACKAGE_IMPORT_FILE_FIELD_NAME,
  maxArchiveBytes: PACKAGE_IMPORT_MAX_ARCHIVE_BYTES,
  maxExpandedBytes: PACKAGE_IMPORT_MAX_EXPANDED_BYTES,
  maxManifestBytes: PACKAGE_IMPORT_MAX_MANIFEST_BYTES,
  maxSourceBytes: PACKAGE_IMPORT_MAX_SOURCE_BYTES,
  maxSources: PACKAGE_IMPORT_MAX_SOURCE_COUNT,
  maxTotalSourceBytes: PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES,
  validateFormatVersion: true,
  validateArchivePaths: true,
  validateDocumentStructureAndReferences: true,
  validateEmbeddedImageContentAndLimits: true,
  rejectUnsupportedOrMalformedPackages: true,
  remapImportedAuthoredIdentities: true,
  stageSourcesBeforeDatabaseCommit: true,
  commitDocumentRevisionSourcesAndQuotaAtomically: true,
  removeStagedSourcesWhenImportFails: true,
};
