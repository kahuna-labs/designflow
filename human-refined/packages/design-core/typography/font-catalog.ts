export interface FontAxis {
  name: string;
  min: number;
  max: number;
  default: number;
}

export interface FontFaceRecord {
  id: string;
  filename: string;
  weight: number;
  italic: boolean;
  axes: Record<string, FontAxis>;
  features: string[];
}

export interface InstalledFontFamily {
  id: string;
  name: string;
  source: "bundled" | "google" | "local" | "package";
  hasLicense?: boolean;
  faces: FontFaceRecord[];
}

export interface GoogleFontCatalogEntry {
  id: string;
  name: string;
  directory: string;
  files: string[];
  license?: string;
}

export function normalizedFontFamily(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function googleFamilyDisplayName(filename: string): string {
  return filename.replace(/\.(ttf|otf|woff2)$/iu, "").split(/[-[]/, 1)[0]!
    .replace(/([A-Z])([A-Z][a-z])/gu, "$1 $2").replace(/([a-z0-9])([A-Z])/gu, "$1 $2");
}
