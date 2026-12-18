import { registerBrowserFont } from "../../../../../packages/design-core/typography/font-metrics";
import type { InstalledFontFamily } from "../../../../../packages/design-core/typography/font-catalog";
import { FrontendRuntimeConfig } from "./frontend-runtime-config";

export type GoogleCatalog = { revision: string; families: { id: string; name: string }[] };

function fontApiBase(): string {
  return FrontendRuntimeConfig.getFrontendHttpApiBase() ?? window.location.origin;
}

async function requestFontData<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${fontApiBase()}/api/fonts${path}`, { credentials: "include", ...init });
  if (!response.ok) {
    const error = await response.json().catch(() => undefined);
    throw new Error(error?.message ?? `Font request failed (HTTP ${response.status}).`);
  }
  return response.json() as Promise<T>;
}

const registeredFaces = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;
export const subscribeFontLibrary = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const fontLibraryVersion = () => version;

export function localFontResourceUrl(family: InstalledFontFamily, resource: string): string {
  return `${fontApiBase()}/api/fonts/${encodeURIComponent(family.id)}/${encodeURIComponent(resource)}`;
}

export async function registerLocalFontFamily(family: InstalledFontFamily): Promise<InstalledFontFamily> {
  let changed = false;
  await Promise.all(family.faces.map(async (face) => {
    const key = `${family.id}:${face.id}`;
    if (!registeredFaces.has(key)) {
      const axis = face.axes.wght;
      const pending = (async () => {
        const [response, fontkit] = await Promise.all([
          fetch(localFontResourceUrl(family, face.id), { credentials: "include" }),
          import("fontkit"),
        ]);
        if (!response.ok) throw new Error(`Could not load ${family.name}.`);
        const bytes = await response.arrayBuffer();
        const parsed = fontkit.create(new Uint8Array(bytes) as unknown as Parameters<typeof fontkit.create>[0]);
        if ("familyName" in parsed) registerBrowserFont(family, face, parsed);
        const font = new FontFace(family.name, bytes, {
          weight: axis ? `${axis.min} ${axis.max}` : String(face.weight), style: face.italic ? "italic" : "normal",
        });
        document.fonts.add(await font.load());
        changed = true;
      })().catch((error: unknown) => { registeredFaces.delete(key); throw error; });
      registeredFaces.set(key, pending);
    }
    await registeredFaces.get(key);
  }));
  if (changed) {
    version += 1;
    for (const listener of listeners) listener();
  }
  return family;
}

export async function loadInstalledFonts(): Promise<InstalledFontFamily[]> {
  const { families } = await requestFontData<{ families: InstalledFontFamily[] }>("");
  await Promise.all(families.map(registerLocalFontFamily));
  return families;
}

export const loadGoogleCatalog = () => requestFontData<GoogleCatalog>("/google");
export const syncGoogleCatalog = () => requestFontData<GoogleCatalog>("/google/sync", { method: "POST" });
export async function installGoogleFamily(id: string): Promise<InstalledFontFamily> {
  return registerLocalFontFamily(await requestFontData<InstalledFontFamily>("/google/install", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
  }));
}
export async function importLocalFont(file: File): Promise<InstalledFontFamily> {
  const data = new FormData();
  data.set("file", file);
  return registerLocalFontFamily(await requestFontData<InstalledFontFamily>("/local", { method: "POST", body: data }));
}

const previews = new Map<string, Promise<string>>();
export function loadGoogleFontPreview(id: string): Promise<string> {
  const existing = previews.get(id);
  if (existing) return existing;
  const family = `DesignFlow Preview ${id}`;
  const url = `${fontApiBase()}/api/fonts/google/preview/${encodeURIComponent(id)}`;
  const loaded = (async () => {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) throw new Error("The font preview is unavailable.");
    const font = await new FontFace(family, await response.arrayBuffer()).load();
    document.fonts.add(font);
    return family;
  })().catch((error: unknown) => { previews.delete(id); throw error; });
  previews.set(id, loaded);
  return loaded;
}
