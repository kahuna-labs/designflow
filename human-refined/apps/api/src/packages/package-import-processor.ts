import { inspectFont } from "../../../../packages/design-core/typography/server-font-library.js";
import { normalizedFontFamily } from "../../../../packages/design-core/typography/font-catalog.js";
import { installPackagedFont, type PortableFontPayload } from "../fonts/font-library.js";
import { portableFontPath, portableFontLicensePath } from "./portable-package-format.js";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import type { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import { resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";
import { BackendRuntimeConfig } from "../config/backend-runtime-config.js";
import {
  DesignDocumentOperationProcessor,
  validateDesignCompositionSnapshot,
} from "../documents/design-document-operation-processor.js";
import type { CapturedImmutableImageSourceBytes } from "../contracts/exportContracts.js";
import type { ImportedDocumentTransportResponse } from "../contracts/transportSchemas.js";
import type {
  AccountOwnedImmutableImageSourceRecord,
} from "../domain/accountModels.js";
import type {
  ImmutableSavedDesignRevisionRecord,
  PersonalEditableDesignDocumentAggregate,
  DesignCompositionSnapshot,
} from "../domain/designModels.js";
import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
  SavedRevisionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import {
  AccountImageSourceQuotaExceededError,
  type SQLiteDatastore,
} from "../db/sqlite-datastore.js";
import { SqliteStorageFailureMapper } from "../db/sqlite-storage-failure-mapper.js";
import type { SqliteTransactionScope } from "../db/sqlite-transaction-scope.js";
import { BackendSourceFileStorage } from "../storage/backend-source-file-storage.js";
import { PACKAGE_IMPORT_BOUNDARY_RULES } from "../validation/boundaryRules.js";
import {
  decodePortablePackageManifest,
  extractPortablePackageEntries,
  parsePortablePackageManifest,
  portablePackageAssetId,
  portablePackageSourcePath,
  PORTABLE_PACKAGE_MANIFEST_PATH,
  remapDesignImageSourceIds,
} from "./portable-package-format.js";

interface ValidatedPackageSource extends CapturedImmutableImageSourceBytes {
  filename: string;
  width: number;
  height: number;
}

interface ValidatedPackageImportCandidate {
  documentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  documentName: string;
  design: DesignCompositionSnapshot;
  sources: ValidatedPackageSource[];
  fonts?: PortableFontPayload[];
}

interface StagedPackageSource {
  sourceId: ImageSourceIdentity;
  promotionAttempted: boolean;
}

export type PackageImportFailureKind =
  | "authentication_denied"
  | "invalid_package"
  | "quota_exceeded"
  | "source_staging_unavailable";

export type PackageImportFailure = Error & {
  readonly kind: PackageImportFailureKind;
};

class PackageImportOperationFailure extends Error {
  public constructor(public readonly kind: PackageImportFailureKind) {
    super("Package import failed.");
    this.name = "PackageImportOperationFailure";
  }
}

function isPackageImportFailure(
  error: unknown,
): error is PackageImportFailure {
  return (
    error instanceof Error &&
    "kind" in error &&
    (error.kind === "authentication_denied" ||
      error.kind === "invalid_package" ||
      error.kind === "quota_exceeded" ||
      error.kind === "source_staging_unavailable")
  );
}

function packageImportFailure(
  kind: PackageImportFailureKind,
): PackageImportFailure {
  return new PackageImportOperationFailure(kind);
}

const acceptedImageMediaTypes: readonly ImageSourceMediaType[] = [
  "image/png",
  "image/jpeg",
];

const maxImageDimension = 4096;

export class PackageImportProcessor {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly dataStore: SQLiteDatastore,
    private readonly transactionScope: SqliteTransactionScope,
  ) {}

  public importPackage(
    packageBytes: Uint8Array,
    authenticatedAccountId: AccountIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<ImportedDocumentTransportResponse>;
  public async importPackage(
    packageBytes: Uint8Array,
    authenticatedAccountId: AccountIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<ImportedDocumentTransportResponse> {
    const decision =
      await this.authorizationProducer.AuthorizeAuthenticatedAccountOperation(
        authenticationEvidence,
        "import_portable_package",
      );

    if (decision !== "permitted") {
      throw packageImportFailure("authentication_denied");
    }

    const authenticatedEvidenceAccountId =
      await this.authorizationProducer.resolveAuthenticatedAccountId(
        authenticationEvidence,
      );
    if (authenticatedEvidenceAccountId !== authenticatedAccountId) {
      throw packageImportFailure("authentication_denied");
    }

    const candidate = await this.validateAndRemapPackage(packageBytes);
    try {
      this.validateCandidateSourceMetadata(candidate);
    } catch {
      throw packageImportFailure("invalid_package");
    }

    for (const font of candidate.fonts ?? []) await installPackagedFont(font);
    const stagedSources = await this.stagePackageSources(candidate.sources);

    return this.commitValidatedPackageImport(
      candidate,
      stagedSources,
      authenticatedAccountId,
    );
  }

  public async validateAndRemapPackage(
    packageBytes: Uint8Array,
  ): Promise<ValidatedPackageImportCandidate> {
    try {
      if (packageBytes.byteLength > PACKAGE_IMPORT_BOUNDARY_RULES.maxArchiveBytes) {
        throw packageImportFailure("invalid_package");
      }

      const entries = await extractPortablePackageEntries(packageBytes, {
        maxEntryCount: PACKAGE_IMPORT_BOUNDARY_RULES.maxSources + 1 + 256 * 65,
        maxExpandedBytes: PACKAGE_IMPORT_BOUNDARY_RULES.maxExpandedBytes,
        maxManifestBytes: PACKAGE_IMPORT_BOUNDARY_RULES.maxManifestBytes,
        maxSourceBytes: PACKAGE_IMPORT_BOUNDARY_RULES.maxSourceBytes,
      });
      for (const archivePath of entries.keys()) {
        this.validateArchivePath(archivePath);
      }
      const manifestBytes = entries.get(PORTABLE_PACKAGE_MANIFEST_PATH);
      if (
        manifestBytes === undefined ||
        manifestBytes.byteLength > PACKAGE_IMPORT_BOUNDARY_RULES.maxManifestBytes
      ) {
        throw packageImportFailure("invalid_package");
      }

      const manifest = parsePortablePackageManifest(
        decodePortablePackageManifest(manifestBytes),
      );
      validateDesignCompositionSnapshot(manifest.design);

      const sourceDescriptors = new Map(
        manifest.sources.map((source) => [source.assetId, source] as const),
      );
      if (sourceDescriptors.size !== manifest.sources.length) {
        throw packageImportFailure("invalid_package");
      }

      const packageSourceIds = new Set(manifest.design.imageSourceIds);
      if (
        packageSourceIds.size !== manifest.design.imageSourceIds.length ||
        packageSourceIds.size !== sourceDescriptors.size ||
        [...packageSourceIds].some((sourceId) => !sourceDescriptors.has(sourceId))
      ) {
        throw packageImportFailure("invalid_package");
      }

      const expectedPaths = new Set<string>([PORTABLE_PACKAGE_MANIFEST_PATH]);
      const importedSources: ValidatedPackageSource[] = [];
      let totalSourceBytes = 0;
      for (const [index, descriptor] of manifest.sources.entries()) {
        if (descriptor.assetId !== portablePackageAssetId(index)) {
          throw packageImportFailure("invalid_package");
        }
        const sourcePath = portablePackageSourcePath(descriptor.assetId);
        expectedPaths.add(sourcePath);
        const sourceBytes = entries.get(sourcePath);
        if (sourceBytes === undefined) {
          throw packageImportFailure("invalid_package");
        }
        const source = await this.validatePackageSource(
          descriptor,
          sourceBytes,
        );
        importedSources.push(source);
        totalSourceBytes += source.byteSize;
      }

      const fonts: PortableFontPayload[] = (manifest.fonts ?? []).map((font, familyIndex) => {
        const licensePath = portableFontLicensePath(familyIndex);
        expectedPaths.add(licensePath);
        const license = entries.get(licensePath);
        if (!license?.length) throw packageImportFailure("invalid_package");
        const faces = font.faces.map((face, faceIndex) => {
          const path = portableFontPath(familyIndex, faceIndex, face.extension);
          expectedPaths.add(path);
          const bytes = entries.get(path);
          if (!bytes || createHash("sha256").update(bytes).digest("hex") !== face.sha256 ||
            normalizedFontFamily(inspectFont(bytes, path).name) !== normalizedFontFamily(font.name)) {
            throw packageImportFailure("invalid_package");
          }
          return { bytes: Buffer.from(bytes), extension: `.${face.extension}` };
        });
        return { name: font.name, license: Buffer.from(license), faces };
      });

      if (
        entries.size !== expectedPaths.size ||
        [...entries.keys()].some((archivePath) => !expectedPaths.has(archivePath))
      ) {
        throw packageImportFailure("invalid_package");
      }
      if (totalSourceBytes > PACKAGE_IMPORT_BOUNDARY_RULES.maxTotalSourceBytes) {
        throw packageImportFailure("quota_exceeded");
      }

      const remappedAuthoredDesign =
        DesignDocumentOperationProcessor.remapDesignIdentities(manifest.design);
      const packageSourceToOwnedSource = new Map(
        manifest.sources.map((source, index) => [
          source.assetId,
          importedSources[index]?.sourceId,
        ] as const),
      );
      if ([...packageSourceToOwnedSource.values()].some((sourceId) => sourceId === undefined)) {
        throw packageImportFailure("invalid_package");
      }

      const sourceIdentityMap = new Map<string, string>(
        [...packageSourceToOwnedSource].map(([assetId, sourceId]) => [
          assetId,
          sourceId as string,
        ]),
      );
      const design = remapDesignImageSourceIds(
        remappedAuthoredDesign,
        sourceIdentityMap,
      );

      return {
        documentId: randomUUID() as AuthoredDocumentIdentity,
        revisionId: randomUUID() as SavedRevisionIdentity,
        documentName: manifest.documentName,
        design,
        sources: importedSources,
        ...(fonts.length ? { fonts } : {}),
      };
    } catch (error) {
      if (isPackageImportFailure(error)) {
        throw error;
      }
      throw packageImportFailure("invalid_package");
    }
  }

  private async validatePackageSource(
    descriptor: {
      assetId: string;
      filename: string;
      mediaType: ImageSourceMediaType;
      byteSize: number;
      width: number;
      height: number;
      sha256: string;
    },
    bytes: Uint8Array,
  ): Promise<ValidatedPackageSource> {
    if (
      bytes.byteLength !== descriptor.byteSize ||
      bytes.byteLength < 1 ||
      bytes.byteLength > PACKAGE_IMPORT_BOUNDARY_RULES.maxSourceBytes ||
      descriptor.width < 1 ||
      descriptor.width > maxImageDimension ||
      descriptor.height < 1 ||
      descriptor.height > maxImageDimension ||
      createHash("sha256").update(bytes).digest("hex") !== descriptor.sha256
    ) {
      throw packageImportFailure("invalid_package");
    }

    try {
      const metadata = await sharp(bytes, {
        failOn: "error",
        limitInputPixels: Math.min(maxImageDimension * maxImageDimension, Math.floor(resourceBudgets.maxDecodedImageBytes / 4)),
      }).metadata();
      const decodedMediaType = metadata.format === "png"
        ? "image/png"
        : metadata.format === "jpeg" || metadata.format === "jpg"
          ? "image/jpeg"
          : undefined;
      const metadataWidth = metadata.width;
      const metadataHeight = metadata.height;
      const swapsDimensions = [5, 6, 7, 8].includes(metadata.orientation ?? 1);
      const width = swapsDimensions ? metadataHeight : metadataWidth;
      const height = swapsDimensions ? metadataWidth : metadataHeight;

      if (
        decodedMediaType !== descriptor.mediaType ||
        width !== descriptor.width ||
        height !== descriptor.height
      ) {
        throw packageImportFailure("invalid_package");
      }

      // Metadata inspection alone does not prove the complete image stream decodes.
      await sharp(bytes, {
        failOn: "error",
        limitInputPixels: Math.min(maxImageDimension * maxImageDimension, Math.floor(resourceBudgets.maxDecodedImageBytes / 4)),
      }).stats();
    } catch {
      throw packageImportFailure("invalid_package");
    }

    return {
      sourceId: randomUUID() as ImageSourceIdentity,
      mediaType: descriptor.mediaType,
      byteSize: bytes.byteLength,
      sha256: descriptor.sha256,
      bytes,
      filename: descriptor.filename,
      width: descriptor.width,
      height: descriptor.height,
    };
  }

  public async stagePackageSources(
    sources: CapturedImmutableImageSourceBytes[],
  ): Promise<StagedPackageSource[]> {
    // 
    if (sources.length * 256 > resourceBudgets.maxAssetMetadataBytes) {
      throw packageImportFailure("invalid_package");
    }

    const sourceIds = new Set<ImageSourceIdentity>();

    for (const source of sources) {
      if (sourceIds.has(source.sourceId)) {
        throw packageImportFailure("invalid_package");
      }
      sourceIds.add(source.sourceId);

      if (
        !acceptedImageMediaTypes.includes(source.mediaType) ||
        !Number.isSafeInteger(source.byteSize) ||
        source.byteSize < 1 ||
        source.byteSize > PACKAGE_IMPORT_BOUNDARY_RULES.maxSourceBytes ||
        source.bytes.byteLength !== source.byteSize
      ) {
        throw packageImportFailure("invalid_package");
      }

      const actualSha256 = createHash("sha256")
        .update(source.bytes)
        .digest("hex");

      if (actualSha256 !== source.sha256) {
        throw packageImportFailure("invalid_package");
      }
    }

    // Reading the configured location validates the required configuration;
    // BackendSourceFileStorage owns the identity-to-path mapping.
    let configuredStorageLocation: string;
    try {
      configuredStorageLocation =
        BackendRuntimeConfig.backendSourceStorageLocation;
    } catch {
      throw packageImportFailure("source_staging_unavailable");
    }

    if (configuredStorageLocation.length === 0) {
      throw packageImportFailure("source_staging_unavailable");
    }

    const stagedSources: StagedPackageSource[] = [];

    try {
      for (const source of sources) {
        const stagedSource: StagedPackageSource = {
          sourceId: source.sourceId,
          promotionAttempted: false,
        };
        stagedSources.push(stagedSource);

        await BackendSourceFileStorage.stageSourceBytes(
          source.sourceId,
          source.bytes,
        );
      }
    } catch (error) {
      return this.stagedImportFailure(
        error,
        stagedSources,
        "source_staging_unavailable",
      );
    }

    return stagedSources;
  }

  public async commitValidatedPackageImport(
    candidate: ValidatedPackageImportCandidate,
    stagedSources: StagedPackageSource[],
    ownerAccountId: AccountIdentity,
  ): Promise<ImportedDocumentTransportResponse> {
    try {
      if (candidate.sources.length !== stagedSources.length) {
        throw new Error("The staged source set does not match the validated package.");
      }

      for (const [index, source] of candidate.sources.entries()) {
        const stagedSource = stagedSources[index];

        if (stagedSource === undefined || stagedSource.sourceId !== source.sourceId) {
          throw new Error("The staged source identities do not match the package.");
        }
      }
    } catch (error) {
      return this.stagedImportFailure(error, stagedSources);
    }

    const createdAt = new Date().toISOString();

    const document: PersonalEditableDesignDocumentAggregate = {
      documentId: candidate.documentId,
      ownerAccountId,
      name: candidate.documentName,
      currentRevisionId: candidate.revisionId,
      createdAt,
      modifiedAt: createdAt,
    };

    const revision: ImmutableSavedDesignRevisionRecord = {
      revisionId: candidate.revisionId,
      documentId: candidate.documentId,
      revisionNumber: 1,
      design: candidate.design,
      createdAt,
    };

    const sources: AccountOwnedImmutableImageSourceRecord[] =
      candidate.sources.map((source) => ({
        sourceId: source.sourceId,
        ownerAccountId,
        filename: source.filename,
        mediaType: source.mediaType,
        byteSize: source.byteSize,
        width: source.width,
        height: source.height,
        sha256: source.sha256,
      }));

    try {
      return await this.transactionScope.run(async () => {
        for (const stagedSource of stagedSources) {
          stagedSource.promotionAttempted = true;

          try {
            await BackendSourceFileStorage.promoteStagedSource(
              stagedSource.sourceId,
            );
          } catch {
            throw packageImportFailure("source_staging_unavailable");
          }
        }

        return this.dataStore.commitPackageImport(
          { document, revision, sources },
          stagedSources,
        );
      });
    } catch (error) {
      return this.stagedImportFailure(error, stagedSources);
    }
  }

  public async stagedImportFailure(
    error: unknown,
    stagedSources: StagedPackageSource[],
    failureKind?: PackageImportFailureKind,
  ): Promise<never> {
    try {
      // Configuration failure has no fallback; cleanup remains outside SQLite rollback.
      const configuredStorageLocation =
        BackendRuntimeConfig.backendSourceStorageLocation;

      if (configuredStorageLocation.length === 0) {
        throw new Error("Source storage location must not be empty.");
      }

      const cleanupRequests = stagedSources.map((source) =>
        BackendSourceFileStorage.removeStagedSource(source.sourceId),
      );
      cleanupRequests.push(
        ...stagedSources
          .filter((source) => source.promotionAttempted)
          .map((source) =>
            BackendSourceFileStorage.removeUnreferencedSource(source.sourceId),
          ),
      );

      const cleanupResults = await Promise.allSettled(cleanupRequests);
      if (cleanupResults.some((result) => result.status === "rejected")) {
        throw packageImportFailure("source_staging_unavailable");
      }
    } catch {
      throw packageImportFailure("source_staging_unavailable");
    }

    const normalizedError =
      error instanceof Error
        ? SqliteStorageFailureMapper.normalizePersistenceFailure(error)
        : error;

    if (failureKind !== undefined) {
      throw packageImportFailure(failureKind);
    }

    if (isPackageImportFailure(normalizedError)) {
      throw normalizedError;
    }

    if (normalizedError instanceof AccountImageSourceQuotaExceededError) {
      throw packageImportFailure("quota_exceeded");
    }

    if (normalizedError instanceof Error) {
      throw normalizedError;
    }

    throw new Error("The package import could not be completed.");
  }

  private validateCandidateSourceMetadata(
    candidate: ValidatedPackageImportCandidate,
  ): void {
    if (new TextEncoder().encode(JSON.stringify(candidate.sources.map(({ bytes: _bytes, ...metadata }) => metadata))).byteLength > resourceBudgets.maxAssetMetadataBytes) {
      throw new Error("The package exceeds the asset metadata memory budget.");
    }

    const sourceIds = new Set(
      candidate.sources.map((source) => source.sourceId),
    );

    if (sourceIds.size !== candidate.sources.length) {
      throw new Error("The package contains duplicate image-source identities.");
    }

    for (const source of candidate.sources) {
      if (
        !acceptedImageMediaTypes.includes(source.mediaType) ||
        !Number.isSafeInteger(source.width) ||
        !Number.isSafeInteger(source.height) ||
        source.width < 1 ||
        source.width > maxImageDimension ||
        source.height < 1 ||
        source.height > maxImageDimension
      ) {
        throw new Error("The package contains invalid image dimensions or media.");
      }
    }

    const designSourceIds = new Set(candidate.design.imageSourceIds);

    if (designSourceIds.size !== candidate.design.imageSourceIds.length) {
      throw new Error("The design contains duplicate image-source references.");
    }

    if (
      designSourceIds.size !== sourceIds.size ||
      [...designSourceIds].some((sourceId) => !sourceIds.has(sourceId))
    ) {
      throw new Error("The package image sources do not match the design references.");
    }
  }

  private validateArchivePath(archivePath: string): void {
    const segments = archivePath.split("/");
    const isDirectoryPath = archivePath.endsWith("/");

    if (isDirectoryPath) {
      segments.pop();
    }

    if (
      archivePath.length === 0 ||
      archivePath.startsWith("/") ||
      archivePath.includes("\\") ||
      archivePath.includes("\0") ||
      /^[A-Za-z]:/.test(archivePath) ||
      segments.length === 0 ||
      segments.some(
        (segment) =>
          segment.length === 0 || segment === "." || segment === "..",
      )
    ) {
      throw new Error("The package contains an unsafe archive path.");
    }
  }
}

// 
