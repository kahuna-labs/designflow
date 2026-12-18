import {
  Unzip,
  UnzipInflate,
  UnzipPassThrough,
  strFromU8,
  strToU8,
  zipSync,
} from "fflate";
import { z } from "zod";
import { resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";

import type { DesignCompositionSnapshot } from "../domain/designModels.js";
import {
  PACKAGE_IMPORT_MAX_ARCHIVE_BYTES,
  PACKAGE_IMPORT_MAX_EXPANDED_BYTES,
  PACKAGE_IMPORT_MAX_MANIFEST_BYTES,
  PACKAGE_IMPORT_MAX_SOURCE_BYTES,
  PACKAGE_IMPORT_MAX_SOURCE_COUNT,
  PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES,
} from "../validation/boundaryRules.js";

export const PORTABLE_PACKAGE_FORMAT = "designflow.portable-package" as const;
export const PORTABLE_PACKAGE_VERSION = 1 as const;
export const PORTABLE_PACKAGE_MANIFEST_PATH = "manifest.json" as const;

const packageSourceSchema = z.object({
  assetId: z.string().regex(/^asset-[0-9]{4,}$/),
  filename: z.string().min(1),
  mediaType: z.enum(["image/png", "image/jpeg"]),
  byteSize: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

const packageFontSchema = z.object({
  name: z.string().min(1).max(256),
  faces: z.array(z.object({
    extension: z.enum(["ttf", "otf", "woff2"]),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  }).strict()).min(1).max(64),
}).strict();
export type PortablePackageFont = z.infer<typeof packageFontSchema>;

export function portableFontPath(family: number, face: number, extension: string): string {
  return `fonts/${family}/${face}.${extension}`;
}
export function portableFontLicensePath(family: number): string {
  return `fonts/${family}/LICENSE.txt`;
}

const packageManifestSchema = z.object({
  format: z.literal(PORTABLE_PACKAGE_FORMAT),
  version: z.literal(PORTABLE_PACKAGE_VERSION),
  documentName: z.string().trim().min(1),
  design: z.unknown(),
  sources: z.array(packageSourceSchema),
  fonts: z.array(packageFontSchema).max(256).optional(),
}).strict();

export type PortablePackageSource = z.infer<typeof packageSourceSchema>;

export interface PortablePackageManifest {
  format: typeof PORTABLE_PACKAGE_FORMAT;
  version: typeof PORTABLE_PACKAGE_VERSION;
  documentName: string;
  design: DesignCompositionSnapshot;
  sources: PortablePackageSource[];
  fonts?: PortablePackageFont[];
}

export function parsePortablePackageManifest(
  value: unknown,
): PortablePackageManifest {
  const parsed = packageManifestSchema.parse(value);
  if (!Object.hasOwn(parsed, "design")) {
    throw new TypeError("The portable package manifest has no design.");
  }
  return parsed as PortablePackageManifest;
}

export function portablePackageAssetId(index: number): string {
  return `asset-${String(index).padStart(4, "0")}`;
}

export function portablePackageSourcePath(assetId: string): string {
  return `sources/${assetId}.bin`;
}

export function remapDesignImageSourceIds(
  design: DesignCompositionSnapshot,
  sourceIdMap: ReadonlyMap<string, string>,
): DesignCompositionSnapshot {
  const remapped = structuredClone(design);
  const mappedId = (sourceId: string): string => {
    const result = sourceIdMap.get(sourceId);
    if (result === undefined) {
      throw new TypeError("The portable package design references an unknown source.");
    }
    return result;
  };

  remapped.imageSourceIds = remapped.imageSourceIds.map(mappedId) as typeof remapped.imageSourceIds;
  for (const layer of Object.values(remapped.layers)) {
    if (layer.kind === "image") {
      layer.sourceId = mappedId(layer.sourceId) as typeof layer.sourceId;
    } else if (layer.kind === "component-instance") {
      for (const override of layer.overrides) {
        if (override.property === "image-source") {
          override.value = mappedId(override.value) as typeof override.value;
        }
      }
    }
  }
  return remapped;
}

export function encodePortablePackage(
  manifest: PortablePackageManifest,
  sourceBytesByAssetId: ReadonlyMap<string, Uint8Array>,
  fontFiles: ReadonlyMap<string, Uint8Array> = new Map(),
): Uint8Array {
  const manifestBytes = strToU8(JSON.stringify(manifest));
  if (
    manifestBytes.byteLength > PACKAGE_IMPORT_MAX_MANIFEST_BYTES ||
    strToU8(JSON.stringify(manifest.sources)).byteLength > resourceBudgets.maxAssetMetadataBytes
  ) {
    throw new TypeError("The portable package exceeds its manifest limits.");
  }

  const entries: Record<string, Uint8Array> = {
    [PORTABLE_PACKAGE_MANIFEST_PATH]: manifestBytes,
  };
  let sourceTotalBytes = 0;

  for (const [index, source] of manifest.sources.entries()) {
    if (source.assetId !== portablePackageAssetId(index)) {
      throw new TypeError("The portable package has an invalid source entry name.");
    }
    const bytes = sourceBytesByAssetId.get(source.assetId);
    if (
      bytes === undefined ||
      bytes.byteLength !== source.byteSize ||
      bytes.byteLength > PACKAGE_IMPORT_MAX_SOURCE_BYTES
    ) {
      throw new TypeError("The portable package is missing a declared source.");
    }
    sourceTotalBytes += bytes.byteLength;
    entries[portablePackageSourcePath(source.assetId)] = bytes;
  }

  let fontTotalBytes = 0;
  for (const [familyIndex, family] of (manifest.fonts ?? []).entries()) {
    const paths = [portableFontLicensePath(familyIndex), ...family.faces.map((face, index) => portableFontPath(familyIndex, index, face.extension))];
    for (const path of paths) {
      const bytes = fontFiles.get(path);
      if (!bytes || bytes.byteLength === 0 || bytes.byteLength > PACKAGE_IMPORT_MAX_SOURCE_BYTES) {
        throw new TypeError("The portable package is missing a declared font resource.");
      }
      entries[path] = bytes;
      fontTotalBytes += bytes.byteLength;
    }
  }

  if (
    sourceBytesByAssetId.size !== manifest.sources.length ||
    sourceTotalBytes > PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES ||
    sourceTotalBytes + fontTotalBytes + manifestBytes.byteLength > PACKAGE_IMPORT_MAX_EXPANDED_BYTES
  ) {
    throw new TypeError("The portable package has undeclared source bytes.");
  }

  const archiveBytes = zipSync(entries);
  if (archiveBytes.byteLength > PACKAGE_IMPORT_MAX_ARCHIVE_BYTES) {
    throw new TypeError("The portable package exceeds the archive size limit.");
  }
  return archiveBytes;
}

export function extractPortablePackageEntries(
  archiveBytes: Uint8Array,
  limits: {
    maxEntryCount: number;
    maxExpandedBytes: number;
    maxManifestBytes: number;
    maxSourceBytes: number;
  } = {
    maxEntryCount: PACKAGE_IMPORT_MAX_SOURCE_COUNT + 1,
    maxExpandedBytes: PACKAGE_IMPORT_MAX_EXPANDED_BYTES,
    maxManifestBytes: PACKAGE_IMPORT_MAX_MANIFEST_BYTES,
    maxSourceBytes: PACKAGE_IMPORT_MAX_SOURCE_BYTES,
  },
): Promise<Map<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    const entries = new Map<string, Uint8Array>();
    let entryCount = 0;
    let expandedBytes = 0;
    let pendingFiles = 0;
    let parserFinished = false;
    let settled = false;

    const fail = (error: unknown): void => {
      if (!settled) {
        settled = true;
        reject(error instanceof Error ? error : new Error("Invalid ZIP archive."));
      }
    };
    const completeIfReady = (): void => {
      if (!settled && parserFinished && pendingFiles === 0) {
        settled = true;
        resolve(entries);
      }
    };

    const unzip = new Unzip((file) => {
      if (settled) {
        file.terminate();
        return;
      }

      entryCount += 1;
      if (
        entryCount > limits.maxEntryCount ||
        file.name.length === 0 ||
        file.name.startsWith("/") ||
        file.name.includes("\\") ||
        file.name.includes("\0") ||
        /^[A-Za-z]:/.test(file.name) ||
        file.name.split("/").some((segment) =>
          segment.length === 0 || segment === "." || segment === "..",
        ) ||
        entries.has(file.name)
      ) {
        fail(new TypeError("The portable package contains an unsafe or duplicate path."));
        file.terminate();
        return;
      }

      pendingFiles += 1;
      const chunks: Uint8Array[] = [];
      let fileBytes = 0;
      file.ondata = (error, chunk, final) => {
        if (error !== null) {
          fail(error);
          return;
        }

        fileBytes += chunk.byteLength;
        expandedBytes += chunk.byteLength;
        const fileLimit = file.name === PORTABLE_PACKAGE_MANIFEST_PATH
          ? limits.maxManifestBytes
          : limits.maxSourceBytes;
        if (
          expandedBytes > limits.maxExpandedBytes ||
          fileBytes > fileLimit
        ) {
          file.terminate();
          fail(new TypeError("The portable package exceeds the expanded-size limit."));
          return;
        }
        chunks.push(chunk);

        if (final) {
          const content = new Uint8Array(fileBytes);
          let offset = 0;
          for (const part of chunks) {
            content.set(part, offset);
            offset += part.byteLength;
          }
          entries.set(file.name, content);
          pendingFiles -= 1;
          completeIfReady();
        }
      };

      try {
        file.start();
      } catch (error) {
        fail(error);
      }
    });

    unzip.register(UnzipInflate);
    unzip.register(UnzipPassThrough);
    try {
      unzip.push(archiveBytes, true);
      parserFinished = true;
      completeIfReady();
    } catch (error) {
      fail(error);
    }
  });
}

export function decodePortablePackageManifest(bytes: Uint8Array): unknown {
  return JSON.parse(strFromU8(bytes)) as unknown;
}

