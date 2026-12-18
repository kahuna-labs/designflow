import { create } from "zustand";
import type { EditorThemeMode } from "../theme/editor-design-tokens";

export type ThemePreference = EditorThemeMode | "system";
export const themePreferenceStorageKey = "designflow.theme-preference";
const systemDarkQuery = "(prefers-color-scheme: dark)";

function isPreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}
function storedPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(themePreferenceStorageKey);
    return isPreference(value) ? value : "system";
  } catch { return "system"; }
}
function systemDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(systemDarkQuery).matches;
}

/** Appearance is local UI state, separate from document data and edit history. */
export const useThemePreferenceStore = create<{
  preference: ThemePreference;
  systemDark: boolean;
  setPreference(preference: ThemePreference): void;
}>(set => ({
  preference: storedPreference(), systemDark: systemDark(),
  setPreference: preference => {
    try { localStorage.setItem(themePreferenceStorageKey, preference); } catch { /* Switching still works if storage is unavailable. */ }
    set({ preference });
  },
}));

export function synchronizeThemePreference(): () => void {
  const media = window.matchMedia(systemDarkQuery);
  const onSystemChange = (): void => { useThemePreferenceStore.setState({ systemDark: media.matches }); };
  const onStorage = (event: StorageEvent): void => {
    if (event.key === themePreferenceStorageKey || event.key === null) {
      useThemePreferenceStore.setState({ preference: isPreference(event.newValue) ? event.newValue : "system" });
    }
  };
  onSystemChange();
  media.addEventListener("change", onSystemChange);
  window.addEventListener("storage", onStorage);
  return () => { media.removeEventListener("change", onSystemChange); window.removeEventListener("storage", onStorage); };
}

export function useEditorThemeMode(): EditorThemeMode {
  return useThemePreferenceStore(state => state.preference === "system" ? (state.systemDark ? "dark" : "light") : state.preference);
}
