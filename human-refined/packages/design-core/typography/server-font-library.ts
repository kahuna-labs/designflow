import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fontkit from "fontkit";
import type { Font } from "fontkit";
import type { TextLayerStyle } from "../types/design-geometry.js";
import { FontMetricsRegistry, selectFontFace } from "./font-metrics.js";
import { normalizedFontFamily, type FontAxis, type FontFaceRecord, type InstalledFontFamily } from "./font-catalog.js";

export interface StoredFontFamily extends InstalledFontFamily {
  directory: string;
  license?: string;
  googleId?: string;
}

export const bundledFontDirectories = new URL("../../fonts/", import.meta.url);
const bundled = new Map<string, StoredFontFamily>();

export function inspectFont(bytes: Uint8Array, filename: string): { name: string; face: FontFaceRecord } {
  const parsed = fontkit.create(Buffer.from(bytes));
  if (!("familyName" in parsed)) throw new Error("Choose a single TTF, OTF or WOFF2 font face.");
  const font = parsed as Font;
  if (!font.familyName || !font.unitsPerEm || !font.numGlyphs) throw new Error("The font is missing required OpenType metadata.");
  const id = createHash("sha256").update(bytes).digest("hex");
  const axes: Record<string, FontAxis> = {};
  for (const [tag, axis] of Object.entries(font.variationAxes ?? {})) {
    if (axis !== undefined) axes[tag] = axis;
  }
  return { name: font.getName("preferredFamily", "en") ?? font.familyName, face: {
    id, filename, weight: axes.wght?.default ?? font["OS/2"]?.usWeightClass ?? 400,
    italic: /italic|oblique/iu.test(font.subfamilyName ?? "") || (font.italicAngle ?? 0) !== 0,
    axes, features: font.availableFeatures ?? [],
  } };
}

function bundledFamily(name: string, id: string): StoredFontFamily {
  const previous = bundled.get(id);
  if (previous !== undefined) return previous;
  const path = new URL(`${id}/`, bundledFontDirectories);
  const faces = readdirSync(path).filter((entry) => entry.endsWith(".ttf")).map((filename) =>
    inspectFont(readFileSync(new URL(filename, path)), filename).face,
  );
  const family: StoredFontFamily = { id, name, source: "bundled", directory: fileURLToPath(path), faces, license: "OFL.txt" };
  bundled.set(id, family);
  return family;
}

export function installedFontRoot(storage = process.env.BACKEND_SOURCE_STORAGE_LOCATION): string | undefined {
  return storage ? join(storage, "fonts") : undefined;
}

export function installedFontFamilies(root = installedFontRoot()): StoredFontFamily[] {
  const families = [bundledFamily("Inter", "inter"), bundledFamily("IBM Plex Mono", "ibm-plex-mono")];
  if (root === undefined || !existsSync(root)) return families;
  for (const entry of readdirSync(root)) {
    if (!/^[\da-f]{64}$/u.test(entry)) continue;
    const directory = join(root, entry);
    const manifest = join(directory, "family.json");
    if (existsSync(manifest)) families.push({ ...JSON.parse(readFileSync(manifest, "utf8")), directory });
  }
  return families;
}

const metrics = new FontMetricsRegistry();
const fontFiles = new Map<string, { bytes: Buffer; filePath: string }>();

export function installedFontForStyle(style: TextLayerStyle) {
  if (!style.fontFamily) return undefined;
  const normalized = normalizedFontFamily(style.fontFamily);
  const family = installedFontFamilies().find((item) => normalizedFontFamily(item.name) === normalized);
  if (!family) return undefined;
  const face = selectFontFace(family, style);
  if (!face) return undefined;
  let file = fontFiles.get(face.id);
  if (!file) {
    const filePath = join(family.directory, face.filename);
    const bytes = readFileSync(filePath);
    metrics.register(face, fontkit.create(bytes) as Font);
    file = { bytes, filePath };
    fontFiles.set(face.id, file);
  }
  const font = metrics.resolve(face, style);
  return font && { ...file, font, familyName: family.name };
}
