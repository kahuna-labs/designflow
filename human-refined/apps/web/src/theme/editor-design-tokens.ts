/** UI tokens only. Authored fonts, dimensions and paint remain document data. */
export const editorDesignTokens = {
  fontFamily: '"DesignFlow UI Inter", system-ui, -apple-system, sans-serif',
  type: { label: 11, control: 12, heading: 13, lineHeight: 16 },
  weight: { regular: 400, medium: 500, strong: 600 },
  space: { unit: 4, small: 8, medium: 12, large: 16, section: 24, wide: 32 },
  size: { control: 28, tool: 32, row: 28, section: 32, icon: 20, chevron: 16 },
  radius: { control: 4, surface: 8 },
  stroke: 1.6,
  color: {
    text: "var(--df-text)", secondary: "var(--df-muted)", icon: "var(--df-icon)", disabled: "var(--df-disabled)",
    panel: "var(--df-panel-bg)", surround: "var(--df-canvas-bg)", field: "var(--df-field-bg)", fieldHover: "var(--df-field-hover)",
    border: "var(--df-border)", borderHover: "var(--df-border-strong)", hover: "var(--df-hover)", pressed: "var(--df-pressed)",
    accent: "var(--df-accent)", accentDark: "var(--df-accent-dark)", onAccent: "var(--df-on-accent)",
    selected: "var(--df-accent-selected)", selectedHover: "var(--df-accent-selected-hover)",
    danger: "var(--df-danger)", success: "var(--df-success)",
  },
  shadow: "var(--df-ui-shadow)",
} as const;

export type EditorThemeMode = "light" | "dark";

const lightColors = {
  text: "#1f2329", secondary: "#49515c", icon: "#4f5661", disabled: "#858c97",
  panel: "#ffffff", surround: "#f2f3f5", field: "#f4f5f7", fieldHover: "#eceef1",
  border: "#e2e5e9", borderHover: "#bdc3cc", hover: "#eef0f3", pressed: "#e4e7ec",
  accent: "#4f46c4", accentDark: "#3935a5", onAccent: "#ffffff", selected: "#efeffb", selectedHover: "#e6e5f8",
  primary: "#4f46c4", primaryDark: "#3935a5", primaryLight: "#7672dc",
  danger: "#ad342a", success: "#18714f", warning: "#9a6513", info: "#276b9a",
  errorButton: "#ad342a", successButton: "#18714f", warningButton: "#9a6513", infoButton: "#276b9a",
  infoBg: "#f1f7fc", successBg: "#f0f8f4", warningBg: "#fff9ed", errorBg: "#fff5f4",
  tooltipBg: "#1f2329", tooltipText: "#ffffff", scrollbar: "#bfc5ce", grid: "#cbd0d8",
  accentBorder: "rgba(79,70,196,0.30)", accentFocus: "rgba(79,70,196,0.18)",
  shadow: "0 4px 16px rgba(31,35,41,0.12)",
};
type EditorColors = typeof lightColors;
export const editorColorPalettes: Record<EditorThemeMode, EditorColors> = {
  light: lightColors,
  dark: {
    text: "#eceef2", secondary: "#b7bec9", icon: "#c9cfd8", disabled: "#737c8b",
    panel: "#292d33", surround: "#1e2126", field: "#353a43", fieldHover: "#404751",
    border: "#414751", borderHover: "#737d8c", hover: "#383f49", pressed: "#484f5b",
    accent: "#b0a6ff", accentDark: "#d0c9ff", onAccent: "#ffffff", selected: "#403957", selectedHover: "#4d4568",
    primary: "#6d5ad5", primaryDark: "#5946ba", primaryLight: "#b0a6ff",
    danger: "#ffaaa0", success: "#a2dfbc", warning: "#f6d28b", info: "#a7d4fa",
    errorButton: "#b94035", successButton: "#23794f", warningButton: "#966311", infoButton: "#28658f",
    infoBg: "#25394a", successBg: "#263b31", warningBg: "#443a27", errorBg: "#472e30",
    tooltipBg: "#444b56", tooltipText: "#f5f6f8", scrollbar: "#656e7c", grid: "#4b5260",
    accentBorder: "rgba(176,166,255,0.45)", accentFocus: "rgba(176,166,255,0.20)",
    shadow: "0 4px 16px rgba(10,12,16,0.40)",
  },
};

export function getEditorCssTokens(mode: EditorThemeMode) {
  const color = editorColorPalettes[mode];
  return {
    "--df-ui-font": editorDesignTokens.fontFamily,
    "--df-panel-bg": color.panel, "--df-app-bg": color.surround, "--df-canvas-bg": color.surround,
    "--df-text": color.text, "--df-muted": color.secondary, "--df-icon": color.icon, "--df-disabled": color.disabled,
    "--df-border": color.border, "--df-border-strong": color.borderHover,
    "--df-field-bg": color.field, "--df-field-hover": color.fieldHover, "--df-hover": color.hover, "--df-pressed": color.pressed,
    "--df-accent": color.accent, "--df-accent-dark": color.accentDark, "--df-on-accent": color.onAccent,
    "--df-accent-soft": color.selected, "--df-accent-selected": color.selected, "--df-accent-selected-hover": color.selectedHover,
    "--df-accent-hover": color.selectedHover, "--df-accent-border": color.accentBorder,
    "--df-accent-focus": color.accentFocus, "--df-focus": color.accent,
    "--df-danger": color.danger, "--df-success": color.success,
    "--df-warning": color.warning, "--df-info": color.info,
    "--df-info-bg": color.infoBg, "--df-success-bg": color.successBg, "--df-warning-bg": color.warningBg, "--df-error-bg": color.errorBg,
    "--df-tooltip-bg": color.tooltipBg, "--df-tooltip-text": color.tooltipText,
    "--df-scrollbar": color.scrollbar, "--df-grid": color.grid, "--df-ui-shadow": color.shadow,
    "--df-feedback-bg": color.primary, "--df-feedback-text": color.onAccent,
    "--df-feedback-error-bg": color.errorButton, "--df-feedback-warning-bg": color.warningButton,
    "--df-control-height": `${editorDesignTokens.size.control}px`,
    "--df-radius-control": `${editorDesignTokens.radius.control}px`, "--df-radius-surface": `${editorDesignTokens.radius.surface}px`,
    "--df-icon-size": `${editorDesignTokens.size.icon}px`,
    "--df-space-1": "4px", "--df-space-2": "8px", "--df-space-3": "12px",
    "--df-space-4": "16px", "--df-space-5": "24px", "--df-space-6": "32px",
  } as const;
}
export const editorCssTokens = getEditorCssTokens("light");

export const editorFocusStyle = {
  outline: `2px solid ${editorDesignTokens.color.accent}`,
  outlineOffset: 1,
} as const;
