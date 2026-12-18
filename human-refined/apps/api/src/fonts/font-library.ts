import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { googleFamilyDisplayName, normalizedFontFamily, type GoogleFontCatalogEntry } from "../../../../packages/design-core/typography/font-catalog.js";
import { bundledFontDirectories, inspectFont, installedFontFamilies, installedFontRoot, type StoredFontFamily } from "../../../../packages/design-core/typography/server-font-library.js";

interface Catalog {
  revision: string;
  families: GoogleFontCatalogEntry[];
}
const allowedLicenses = new Set(["apache", "ofl", "ufl", "cc-by-sa"]);
const fontExtension = /\.(ttf|otf|woff2)$/iu;
const licenseNames = ["OFL.txt", "LICENSE.txt", "LICENCE.txt", "UFL.txt", "LICENSE"];
export const maxFontBytes = 32 * 1024 * 1024;
const pendingInstalls = new Map<string, Promise<StoredFontFamily>>();
let pendingSync: Promise<Catalog> | undefined;

function root(): string {
  const path = installedFontRoot();
  if (!path) throw new Error("Configure DesignFlow storage to install fonts.");
  return path;
}

async function atomicWrite(destination: string, value: Uint8Array | string): Promise<void> {
  const temp = `${destination}.${randomUUID()}.tmp`;
  await writeFile(temp, value);
  await rename(temp, destination);
}

export async function readGoogleFontCatalog(): Promise<Catalog> {
  const local = await readFile(join(root(), "google-catalog.json"), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  return JSON.parse(local ?? readFileSync(new URL("google-catalog.json", bundledFontDirectories), "utf8"));
}

async function syncCatalog(): Promise<Catalog> {
  const response = await fetch("https://api.github.com/repos/google/fonts/git/trees/main?recursive=1", {
    headers: { "User-Agent": "DesignFlow", Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Google Fonts catalog synchronization failed (HTTP ${response.status}).`);
  const tree = await response.json() as { sha: string; truncated: boolean; tree: { path: string; type: string }[] };
  if (tree.truncated || !Array.isArray(tree.tree) || !/^[a-f0-9]{40}$/u.test(tree.sha)) {
    throw new Error("The Google Fonts repository returned an incomplete catalog.");
  }
  const previous = await readGoogleFontCatalog();
  const previousNames = new Map(previous.families.map((entry) => [entry.directory, entry.name]));
  const familiesByDirectory = new Map<string, string[]>();
  for (const { path, type } of tree.tree) {
    const [license, family, filename, ...tail] = path.split("/");
    if (type !== "blob" || !license || !allowedLicenses.has(license) || !family || !filename || tail.length) continue;
    const directory = `${license}/${family}`;
    const files = familiesByDirectory.get(directory) ?? [];
    files.push(filename);
    familiesByDirectory.set(directory, files);
  }
  const families: GoogleFontCatalogEntry[] = [];
  for (const [directory, files] of familiesByDirectory) {
    if (!files.includes("METADATA.pb")) continue;
    const binaries = files.filter((filename) => fontExtension.test(filename)).sort();
    if (binaries.length === 0) continue;
    const license = licenseNames.find((name) => files.includes(name));
    families.push({ id: directory.split("/")[1]!, directory, files: binaries,
      name: previousNames.get(directory) ?? googleFamilyDisplayName(binaries[0]!), ...(license ? { license } : {}) });
  }
  if (families.length === 0) throw new Error("The repository did not return any font families.");
  const catalog = { revision: tree.sha, families };
  await mkdir(root(), { recursive: true });
  await atomicWrite(join(root(), "google-catalog.json"), JSON.stringify(catalog));
  return catalog;
}

export function synchronizeGoogleFonts(): Promise<Catalog> {
  pendingSync ??= syncCatalog().finally(() => { pendingSync = undefined; });
  return pendingSync;
}

async function repositoryFile(revision: string, directory: string, file: string): Promise<Buffer> {
  const location = `${directory}/${file}`.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`https://raw.githubusercontent.com/google/fonts/${revision}/${location}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Google Fonts download failed (HTTP ${response.status}).`);
  if (Number(response.headers.get("content-length")) > maxFontBytes) throw new Error("The font file is too large.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > maxFontBytes) throw new Error("The font file is too large.");
  return bytes;
}

export function publicFontFamily({ id, name, faces, source, license }: StoredFontFamily) {
  return { id, name, faces, source, hasLicense: Boolean(license) };
}

async function storeFamily(name: string, source: "google" | "local" | "package", files: Buffer[], extensions: string[], license?: Buffer, repositoryMetadata?: { id: string; revision: string; bytes: Buffer }): Promise<StoredFontFamily> {
  const id = createHash("sha256").update(`${source}:${repositoryMetadata?.id ?? normalizedFontFamily(name)}`).digest("hex");
  const directory = join(root(), id);
  const previous = installedFontFamilies().find((font) => font.id === id);
  const faces = new Map(previous?.faces.map((face) => [face.id, face]));
  await mkdir(directory, { recursive: true });
  for (const [index, bytes] of files.entries()) {
    const { face } = inspectFont(bytes, "");
    face.filename = `${face.id}${extensions[index]}`;
    if (!faces.has(face.id)) await atomicWrite(join(directory, face.filename), bytes);
    faces.set(face.id, face);
  }
  if (license !== undefined) await atomicWrite(join(directory, "LICENSE.txt"), license);
  if (repositoryMetadata) await atomicWrite(join(directory, "METADATA.pb"), repositoryMetadata.bytes);
  const metadata = { id, name, source, faces: [...faces.values()],
    ...(repositoryMetadata ? { googleId: repositoryMetadata.id, googleRevision: repositoryMetadata.revision } : {}),
    ...(license || previous?.license ? { license: "LICENSE.txt" } : {}) };
  await atomicWrite(join(directory, "family.json"), JSON.stringify(metadata));
  return { ...metadata, directory };
}

export async function installGoogleFont(id: string): Promise<StoredFontFamily> {
  const previous = pendingInstalls.get(id);
  if (previous) return previous;
  const task = (async () => {
    const installed = installedFontFamilies().find((font) => font.googleId === id || (font.source === "bundled" && normalizedFontFamily(font.name) === id));
    if (installed) return installed;
    const catalog = await readGoogleFontCatalog();
    const entry = catalog.families.find((font) => font.id === id);
    if (!entry) throw new Error("This font family is unavailable in the Google Fonts catalog.");
    const metadata = await repositoryFile(catalog.revision, entry.directory, "METADATA.pb");
    const canonicalName = /^name:\s*"([^"\r\n]+)"/mu.exec(metadata.toString("utf8"))?.[1] ?? entry.name;
    const license = entry.license ? await repositoryFile(catalog.revision, entry.directory, entry.license) : undefined;
    const files: Buffer[] = [];
    for (const file of entry.files) files.push(await repositoryFile(catalog.revision, entry.directory, file));
    return storeFamily(canonicalName, "google", files, entry.files.map((file) => file.match(fontExtension)![0]!.toLowerCase()), license, { id, revision: catalog.revision, bytes: metadata });
  })().finally(() => pendingInstalls.delete(id));
  pendingInstalls.set(id, task);
  return task;
}

export async function installLocalFont(bytes: Buffer, filename: string): Promise<StoredFontFamily> {
  const extension = filename.match(fontExtension)?.[0]?.toLowerCase();
  if (!extension || bytes.length > maxFontBytes) throw new Error("Choose a TTF, OTF or WOFF2 font up to 32 MiB.");
  const { name } = inspectFont(bytes, filename);
  const key = `local:${normalizedFontFamily(name)}`;
  const previous = pendingInstalls.get(key);
  const task = (async () => {
    await previous?.catch(() => undefined);
    return storeFamily(name, "local", [bytes], [extension]);
  })();
  pendingInstalls.set(key, task);
  try { return await task; }
  finally { if (pendingInstalls.get(key) === task) pendingInstalls.delete(key); }
}

export interface PortableFontPayload {
  name: string;
  license: Buffer;
  faces: { bytes: Buffer; extension: string }[];
}

export async function installPackagedFont(font: PortableFontPayload): Promise<void> {
  if (installedFontFamilies().some((family) => normalizedFontFamily(family.name) === normalizedFontFamily(font.name))) return;
  await storeFamily(font.name, "package", font.faces.map((face) => face.bytes), font.faces.map((face) => face.extension), font.license);
}

export async function previewGoogleFont(id: string): Promise<{ bytes: Buffer; extension: string }> {
  const { revision, families } = await readGoogleFontCatalog();
  const family = families.find((font) => font.id === id);
  if (!family) throw new Error("This font family is unavailable in the Google Fonts catalog.");
  const file = family.files.find((filename) => /(?:regular|\[)/iu.test(filename) && !/italic/iu.test(filename)) ?? family.files[0]!;
  return { bytes: await repositoryFile(revision, family.directory, file), extension: file.match(fontExtension)![0]!.toLowerCase() };
}
