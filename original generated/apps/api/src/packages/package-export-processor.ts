import { createHash } from "node:crypto";
import type { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import type { PackageExportTransportRequest } from "../contracts/transportSchemas.js";
import type { SavedRevisionRetrievalProcessor } from "../documents/saved-revision-retrieval-processor.js";
import type { ServerValidatedAuthenticationEvidence } from "../domain/primitives.js";
import type { SQLiteDatastore } from "../db/sqlite-datastore.js";
import { BackendSourceFileStorage } from "../storage/backend-source-file-storage.js";
import {
  encodePortablePackage,
  PORTABLE_PACKAGE_FORMAT,
  PORTABLE_PACKAGE_VERSION,
  portablePackageAssetId,
  remapDesignImageSourceIds,
  type PortablePackageManifest,
} from "./portable-package-format.js";

export class PackageExportProcessor {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly savedRevisionRetrievalProcessor: SavedRevisionRetrievalProcessor,
    private readonly dataStore: SQLiteDatastore,
  ) {}

  public async exportPackage(
    input: PackageExportTransportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<Uint8Array> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      const authorizationDecision =
        await this.authorizationProducer.AuthorizeOwnedResourceOperation(
          authenticationEvidence,
          input.documentId,
          "EXPORT_PACKAGE",
        );

      if (authorizationDecision !== "permitted") {
        throw new Error("The requested package is unavailable.");
      }

      const savedRevision =
        await this.savedRevisionRetrievalProcessor.readSavedRevision(
          input.documentId,
          input.revisionId,
          authenticationEvidence,
        );

      if (
        savedRevision.documentId !== input.documentId ||
        savedRevision.revisionId !== input.revisionId
      ) {
        throw new Error("The requested package is unavailable.");
      }

      const sourceRecords = await this.dataStore.listImageSourcesByRevision(
        input.revisionId,
      );
      const sourceIds = savedRevision.design.imageSourceIds;
      const referencedSourceIds = new Set(sourceIds);

      if (
        sourceRecords.length !== referencedSourceIds.size ||
        sourceRecords.some((sourceRecord) => !referencedSourceIds.has(sourceRecord.sourceId))
      ) {
        throw new Error("The requested package is unavailable.");
      }

      const document = await this.dataStore.findDocument(input.documentId);
      if (document === null) {
        throw new Error("The requested package is unavailable.");
      }

      const sourceRecordById = new Map(
        sourceRecords.map((sourceRecord) => [sourceRecord.sourceId, sourceRecord] as const),
      );
      const sourceAssetIds = new Map(
        sourceIds.map((sourceId, index) => [sourceId, portablePackageAssetId(index)] as const),
      );
      const portableDesign = remapDesignImageSourceIds(
        savedRevision.design,
        sourceAssetIds,
      );
      const sourceBytesByAssetId = new Map<string, Uint8Array>();
      const portableSources: PortablePackageManifest["sources"] = [];

      for (const [index, sourceId] of sourceIds.entries()) {
        const sourceRecord = sourceRecordById.get(sourceId);
        const assetId = portablePackageAssetId(index);
        if (sourceRecord === undefined) {
          throw new Error("The requested package is unavailable.");
        }

        const bytes = await BackendSourceFileStorage.readSourceBytes(sourceId);
        const digest = createHash("sha256").update(bytes).digest("hex");
        if (bytes.byteLength !== sourceRecord.byteSize || digest !== sourceRecord.sha256) {
          throw new Error("The requested package is unavailable.");
        }

        sourceBytesByAssetId.set(assetId, bytes);
        portableSources.push({
          assetId,
          filename: sourceRecord.filename,
          mediaType: sourceRecord.mediaType,
          byteSize: sourceRecord.byteSize,
          width: sourceRecord.width,
          height: sourceRecord.height,
          sha256: sourceRecord.sha256,
        });
      }

      const manifest: PortablePackageManifest = {
        format: PORTABLE_PACKAGE_FORMAT,
        version: PORTABLE_PACKAGE_VERSION,
        documentName: document.name,
        design: portableDesign,
        sources: portableSources,
      };
      return encodePortablePackage(manifest, sourceBytesByAssetId);
    });
  }
}

// 
