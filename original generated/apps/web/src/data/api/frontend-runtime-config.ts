export type VITE_FRONTEND_HTTP_API_BASE = string | undefined;

export class FrontendRuntimeConfig {
  // Request callers use this single resolver before sending requests; it provides configuration, not identity or authorization evidence.
  // 
  static getFrontendHttpApiBase(): string | null {
    const configuredValue: unknown =
      import.meta.env.VITE_FRONTEND_HTTP_API_BASE;

    if (typeof configuredValue !== "string" || configuredValue.trim() === "") {
      return null;
    }

    let apiBase: URL;
    try {
      apiBase = new URL(configuredValue.trim());
    } catch {
      return null;
    }

    if (
      (apiBase.protocol !== "http:" && apiBase.protocol !== "https:") ||
      apiBase.username !== "" ||
      apiBase.password !== "" ||
      apiBase.search !== "" ||
      apiBase.hash !== ""
    ) {
      return null;
    }

    return apiBase.href.replace(/\/+$/, "");
  }
}
