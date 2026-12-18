import { inflateRawSync } from "node:zlib";
import { unzipSync } from "fflate";
import { figFileKind } from "@open-pencil/kiwi/fig/container";
import { PACKAGE_IMPORT_BOUNDARY_RULES } from "../validation/boundaryRules.js";

/** Bound inner compressed chunks before the upstream format decoder allocates them. */
export function validateFigmaCanvasLimits(bytes: Uint8Array, zipped: boolean): void {
  let canvas = bytes;
  if (zipped) {
    let entries = unzipSync(bytes, { filter: ({ name }) => name === "canvas.fig" || name === "canvas" });
    if (!Object.keys(entries).length) entries = unzipSync(bytes);
    const candidates = Object.values(entries).filter((entry) => figFileKind(entry) !== null).sort((a, b) => b.length - a.length);
    canvas = entries["canvas.fig"] ?? entries.canvas ?? candidates[0];
    if (canvas === undefined) throw new Error("The Figma archive has no native canvas data.");
  }
  if (figFileKind(canvas) === null || canvas.length < 20) throw new Error("The file has no valid native Figma canvas.");
  const view = new DataView(canvas.buffer, canvas.byteOffset, canvas.byteLength);
  let offset = 12; let index = 0;
  while (offset < canvas.length) {
    if (offset + 4 > canvas.length) throw new Error("Truncated Figma canvas chunk.");
    const length = view.getUint32(offset, true); offset += 4;
    if (length > canvas.length - offset) throw new Error("Truncated Figma canvas chunk.");
    if (index < 2) {
      const chunk = canvas.subarray(offset, offset + length);
      const limit = index === 0 ? PACKAGE_IMPORT_BOUNDARY_RULES.maxManifestBytes : PACKAGE_IMPORT_BOUNDARY_RULES.maxExpandedBytes;
      if (chunk[0] === 0x28 && chunk[1] === 0xb5 && chunk[2] === 0x2f && chunk[3] === 0xfd) {
        const descriptor = chunk[4]; const single = (descriptor & 0x20) !== 0;
        const flag = descriptor >>> 6; const sizeBytes = flag === 0 ? single ? 1 : 0 : [0, 2, 4, 8][flag];
        const start = 5 + (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3];
        if (!sizeBytes || start + sizeBytes > chunk.length) throw new Error("This Zstandard Figma chunk has no declared content size.");
        let size = 0n;
        for (let i = sizeBytes - 1; i >= 0; i--) size = (size << 8n) | BigInt(chunk[start + i]);
        if (sizeBytes === 2) size += 256n;
        if (size > BigInt(limit)) throw new Error("The Figma canvas exceeds the supported expanded-size limit.");
      } else {
        try { inflateRawSync(chunk, { maxOutputLength: limit }); }
        catch { throw new Error("A Figma canvas chunk is invalid or exceeds the supported expanded-size limit."); }
      }
    }
    offset += length; index++;
  }
  if (index < 2) throw new Error("The Figma canvas is missing its schema or document chunk.");
}
