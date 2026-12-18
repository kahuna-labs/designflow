import { createHash } from "node:crypto";
import { resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";
import { deflateSync, unzipSync } from "fflate";
import sharp from "sharp";
import { figArchiveMetaJSON, parseFigBuffer, readZipDirectory, writeFigArchive } from "@open-pencil/fig";
import { createNodeChangesMessage, encodeMessage, getSchemaBytes, initCodec } from "@open-pencil/kiwi/fig/codec";
import { loadFigDataCompressor } from "@open-pencil/kiwi/fig/container";
import type { FigmaCompatibilityReport } from "../../../../packages/design-core/types/figma-compatibility.js";
import type { AccountIdentity, ImageSourceIdentity, ServerValidatedAuthenticationEvidence } from "../domain/primitives.js";
import type { ImportedDocumentTransportResponse, PackageExportTransportRequest } from "../contracts/transportSchemas.js";
import type { PackageImportProcessor } from "../packages/package-import-processor.js";
import type { PackageExportProcessor } from "../packages/package-export-processor.js";
import { encodePortablePackage, parsePortablePackageManifest, portablePackageAssetId, PORTABLE_PACKAGE_FORMAT, PORTABLE_PACKAGE_VERSION, type PortablePackageSource } from "../packages/portable-package-format.js";
import { PACKAGE_IMPORT_BOUNDARY_RULES } from "../validation/boundaryRules.js";
import { imageHash, importFigmaModel, type FigmaImageSource } from "./figma-model-import.js";
import { exportFigmaModel, type FigmaExportImage } from "./figma-model-export.js";
import { validateFigmaCanvasLimits } from "./figma-import-limits.js";

export type FigmaImportResult = ImportedDocumentTransportResponse & { compatibilityReport: FigmaCompatibilityReport };
export class FigmaImportError extends Error {
  readonly code = "INVALID_FIGMA_FILE";
  readonly statusCode = 422;
}
let codecReady: Promise<void> | undefined;
function ensureCodec(): Promise<void> {
  codecReady ??= initCodec().catch((error: unknown) => { codecReady = undefined; throw error; });
  return codecReady;
}

/** Native file translation reuses the existing atomic ownership/media/package commit. */
export class FigmaFormatProcessor {
  public constructor(private readonly packages: PackageImportProcessor, private readonly packageExport: PackageExportProcessor) {}

  public async importFile(bytes: Uint8Array, filename: string, accountId: AccountIdentity, evidence: ServerValidatedAuthenticationEvidence): Promise<FigmaImportResult> {
    let prepared: { bytes: Uint8Array; report: FigmaCompatibilityReport };
    try { prepared = await this.prepareImport(bytes, filename); }
    catch (error) { throw new FigmaImportError(error instanceof Error ? error.message.slice(0, 2000) : "The Figma file could not be translated into an editable DesignFlow document."); }
    const imported = await this.packages.importPackage(prepared.bytes, accountId, evidence);
    return { ...imported, compatibilityReport: prepared.report };
  }

  private async prepareImport(bytes: Uint8Array, filename: string): Promise<{ bytes: Uint8Array; report: FigmaCompatibilityReport }> {
    if (bytes.byteLength === 0 || bytes.byteLength > PACKAGE_IMPORT_BOUNDARY_RULES.maxArchiveBytes) throw new Error("The Figma file exceeds the supported archive limit.");
    const directory = readZipDirectory(bytes);
    if (directory !== null) {
      let total = 0; let directoryMetadataBytes = 0;
      if (directory.length > PACKAGE_IMPORT_BOUNDARY_RULES.maxSources + 10) throw new Error("The Figma archive has too many resources.");
      for (const entry of directory) {
        directoryMetadataBytes += Buffer.byteLength(entry.name, "utf8") + 128;
        if (directoryMetadataBytes > resourceBudgets.maxAssetMetadataBytes) throw new Error("The Figma archive index exceeds the metadata memory budget.");
        if (entry.name.startsWith("/") || entry.name.includes("\\") || entry.name.split("/").some((part) => part === "..")) throw new Error("The Figma archive contains an invalid entry name.");
        total += entry.size;
        if (entry.size > PACKAGE_IMPORT_BOUNDARY_RULES.maxManifestBytes || total > PACKAGE_IMPORT_BOUNDARY_RULES.maxExpandedBytes) throw new Error("The Figma archive exceeds the supported expanded-size limit.");
      }
    }
    validateFigmaCanvasLimits(bytes, directory !== null);
    await ensureCodec();
    const copied = new Uint8Array(bytes.byteLength); copied.set(bytes);
    const parsed = parseFigBuffer(copied.buffer);
    if (parsed.kind !== "design") throw new Error("Only Figma design (.fig) documents are supported; FigJam and Slides files use different document models.");
    const rawImages = new Map(parsed.images.map(([name, data]) => [name.replace(/^images\//, "").replace(/\.(png|jpe?g|webp)$/i, ""), data]));
    for (const node of parsed.nodeChanges) {
      const paints = [...node.fillPaints ?? [], ...node.backgroundPaints ?? []];
      const claims = node.symbolData as { symbolOverrides?: Array<{ fillPaints?: typeof node.fillPaints }> } | undefined;
      for (const claim of claims?.symbolOverrides ?? []) paints.push(...claim.fillPaints ?? []);
      for (const paint of paints) {
        const hash = imageHash(paint.image?.hash);
        if (paint.image?.dataBlob !== undefined && !rawImages.has(hash)) {
          const data = parsed.blobs[paint.image.dataBlob];
          if (data !== undefined) { const resolvedHash = hash || createHash("sha1").update(data).digest("hex"); rawImages.set(resolvedHash, data); if (!hash) paint.image.hash = resolvedHash; }
        }
      }
    }
    if (rawImages.size * 256 > resourceBudgets.maxAssetMetadataBytes) throw new Error("The Figma file exceeds the asset metadata memory budget.");
    const imageSources = new Map<string, FigmaImageSource>();
    const sources: PortablePackageSource[] = []; const sourceBytes = new Map<string, Uint8Array>();
    const convertedImages = new Set<string>();
    for (const [index, [hash, rawBytes]] of [...rawImages].entries()) {
      if (rawBytes.byteLength > PACKAGE_IMPORT_BOUNDARY_RULES.maxSourceBytes) throw new Error(`Figma image ${hash} exceeds the 20 MiB image limit.`);
      let data = rawBytes; let metadata = await sharp(data, { limitInputPixels: Math.min(4096 * 4096, Math.floor(resourceBudgets.maxDecodedImageBytes / 4)) }).metadata();
      if (metadata.format !== "png" && metadata.format !== "jpeg") { data = await sharp(data, { limitInputPixels: Math.floor(resourceBudgets.maxDecodedImageBytes / 4) }).png().toBuffer(); metadata = await sharp(data).metadata(); convertedImages.add(hash); }
      if (metadata.width === undefined || metadata.height === undefined || metadata.width > 4096 || metadata.height > 4096) throw new Error(`Figma image ${hash} exceeds the 4096-pixel image dimension limit.`);
      const oriented = [5, 6, 7, 8].includes(metadata.orientation ?? 1);
      const width = oriented ? metadata.height : metadata.width; const height = oriented ? metadata.width : metadata.height;
      const assetId = portablePackageAssetId(index);
      sources.push({ assetId, filename: `image-${index + 1}.${metadata.format === "jpeg" ? "jpg" : "png"}`, mediaType: metadata.format === "jpeg" ? "image/jpeg" : "image/png", byteSize: data.byteLength, width, height, sha256: createHash("sha256").update(data).digest("hex") });
      sourceBytes.set(assetId, data); imageSources.set(hash, { sourceId: assetId as ImageSourceIdentity, width, height });
      imageSources.set(createHash("sha1").update(rawBytes).digest("hex"), { sourceId: assetId as ImageSourceIdentity, width, height });
    }
    const { design, report } = importFigmaModel(parsed, imageSources);
    for (const node of parsed.nodeChanges) for (const paint of node.fillPaints ?? []) if (convertedImages.has(imageHash(paint.image?.hash))) report.issues.push({ sourceLayerId: node.guid ? `${node.guid.sessionID}:${node.guid.localID}` : "image", layerName: node.name ?? "Image", property: "imageFormat", severity: "warning", message: "This image format was converted to PNG for DesignFlow's PNG/JPEG source model." });
    let documentName = filename.replace(/\.fig$/i, "").trim() || "Imported Figma design";
    if (parsed.metaJSON !== null) {
      try { const meta: unknown = JSON.parse(parsed.metaJSON); if (typeof meta === "object" && meta !== null && "file_name" in meta && typeof meta.file_name === "string" && meta.file_name.trim()) documentName = meta.file_name; } catch { /* Optional Figma metadata does not replace valid authored records. */ }
    }
    const packageBytes = encodePortablePackage({ format: PORTABLE_PACKAGE_FORMAT, version: PORTABLE_PACKAGE_VERSION, documentName, design, sources }, sourceBytes);
    return { bytes: packageBytes, report };
  }

  public async exportFile(request: PackageExportTransportRequest, evidence: ServerValidatedAuthenticationEvidence): Promise<Uint8Array> {
    if (!request.filename.toLowerCase().endsWith(".fig")) throw new Error("A Figma local copy must have a .fig filename.");
    // Capturing through the native package operation admits only the owned saved
    // revision and its immutable, referenced source bytes.
    const packageBytes = await this.packageExport.exportPackage({ ...request, filename: request.filename.replace(/\.fig$/i, ".dfpkg") }, evidence);
    const entries = unzipSync(packageBytes);
    const manifest = parsePortablePackageManifest(JSON.parse(new TextDecoder().decode(entries["manifest.json"])));
    const images = new Map<string, FigmaExportImage>();
    const imageEntries: Array<{ name: string; data: Uint8Array }> = [];
    for (const source of manifest.sources) {
      const data = entries[`sources/${source.assetId}.bin`];
      if (data === undefined) throw new Error("A saved image source is missing from the captured document.");
      const hash = createHash("sha1").update(data).digest("hex");
      images.set(source.assetId, { hash, width: source.width, height: source.height });
      if (!imageEntries.some((entry) => entry.name === `images/${hash}`)) imageEntries.push({ name: `images/${hash}`, data });
    }
    await ensureCodec();
    const translated = await exportFigmaModel(manifest.design, images);
    const message = createNodeChangesMessage(1, 1, translated.nodeChanges); message.blobs = translated.blobs.map((bytes) => ({ bytes }));
    const firstFrame = Object.values(manifest.design.layers).find((layer) => layer.kind === "frame" && layer.parentLayerId === null);
    const thumbnail = await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } }).png().toBuffer();
    const metaJSON = figArchiveMetaJSON({ fileName: request.filename.replace(/\.fig$/i, ""), backgroundColor: { r: 1, g: 1, b: 1, a: 1 }, thumbnailSize: { width: 1, height: 1 },
      renderCoordinates: { x: firstFrame?.transform.x ?? 0, y: firstFrame?.transform.y ?? 0, width: firstFrame?.kind === "frame" ? firstFrame.size.width : 1, height: firstFrame?.kind === "frame" ? firstFrame.size.height : 1 }, exportedAt: new Date() });
    return writeFigArchive({ schemaDeflated: deflateSync(getSchemaBytes()), kiwiData: encodeMessage(message), thumbnailPNG: thumbnail, metaJSON, images: imageEntries, compress: await loadFigDataCompressor() });
  }
}
