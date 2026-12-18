import "./local-fonts.css";
import { createTheme } from "@mui/material/styles";
import type { SxProps, Theme } from "@mui/material/styles";
import { editorCssTokens, editorDesignTokens as ui, editorColorPalettes, getEditorCssTokens, type EditorThemeMode } from "./editor-design-tokens";
import { editorControlThemeOptions } from "./editor-theme-components";

export const globalStylingTokens = {
  ":root": {
    "--df-brand-ink": "#22263c",
    "--df-brand-muted": "#babdca",
    "--df-brand-soft": "#d9dbe2",
    "--df-accent-shadow": "rgba(79, 70, 196, 0.20)",
    "--df-accent-grid": "rgba(79, 70, 196, 0.015)",
    "--df-toolbar-height": "44px",
    "--df-left-panel-width": "240px",
    "--df-right-panel-width": "280px",
    ...editorCssTokens,
  },
} as const;

export const toolbarAndControlsStyles = {
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: "var(--df-space-2)",
    height: "var(--df-toolbar-height)",
    minHeight: "var(--df-toolbar-height)",
    px: "var(--df-space-2)",
    bgcolor: "var(--df-panel-bg)",
    color: "var(--df-text)",
    borderBottom: "1px solid var(--df-border)",
  },
  controlButton: {
    minWidth: "var(--df-control-height)",
    height: "var(--df-control-height)",
    px: "var(--df-space-2)",
    borderRadius: "var(--df-radius-control)",
    fontSize: "0.75rem",
    fontWeight: 500,
    lineHeight: 1,
    textTransform: "none",
    "&:not(.MuiButton-contained)": {
      color: "var(--df-text)",
      "&:hover": { bgcolor: "var(--df-app-bg)" },
    },
    "&:focus-visible": {
      outline: "2px solid var(--df-focus)",
      outlineOffset: "2px",
    },
    "&.Mui-disabled": {
      color: "var(--df-muted)",
      opacity: 0.55,
    },
  },
  iconButton: {
    width: "var(--df-control-height)",
    minWidth: "var(--df-control-height)",
    height: "var(--df-control-height)",
    p: "var(--df-space-1)",
    borderRadius: "var(--df-radius-control)",
    color: "var(--df-text)",
    "&:hover": {
      bgcolor: "var(--df-app-bg)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--df-focus)",
      outlineOffset: "2px",
    },
    "&.Mui-disabled": {
      color: "var(--df-muted)",
      opacity: 0.55,
    },
  },
  toolButton: {
    width: "var(--df-control-height)",
    minWidth: "var(--df-control-height)",
    height: "var(--df-control-height)",
    p: "var(--df-space-1)",
    border: "1px solid transparent",
    borderRadius: "var(--df-radius-control)",
    color: "var(--df-text)",
    "&:hover": {
      bgcolor: "var(--df-app-bg)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--df-focus)",
      outlineOffset: "2px",
    },
  },
  activeToolButton: {
    width: "var(--df-control-height)",
    minWidth: "var(--df-control-height)",
    height: "var(--df-control-height)",
    p: "var(--df-space-1)",
    border: "1px solid var(--df-accent)",
    borderRadius: "var(--df-radius-control)",
    bgcolor: "var(--df-accent-soft)",
    color: "var(--df-accent)",
    "&:hover": {
      bgcolor: "var(--df-accent-hover)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--df-focus)",
      outlineOffset: "2px",
    },
  },
  shapeToolGroup: {
    display: "inline-flex",
    alignItems: "center",
    gap: "2px",
    p: "2px",
    border: "1px solid var(--df-border)",
    borderRadius: "var(--df-radius-control)",
    bgcolor: "var(--df-panel-bg)",
  },
  divider: {
    alignSelf: "stretch",
    my: "var(--df-space-1)",
    borderColor: "var(--df-border)",
  },
  saveStatus: {
    display: "inline-flex",
    alignItems: "center",
    minWidth: 0,
    px: "var(--df-space-1)",
    color: "var(--df-muted)",
    fontSize: "0.75rem",
    whiteSpace: "nowrap",
  },
  zoomControl: {
    display: "inline-flex",
    alignItems: "center",
    gap: "var(--df-space-1)",
    height: "var(--df-control-height)",
    px: "var(--df-space-1)",
    border: "1px solid var(--df-border)",
    borderRadius: "var(--df-radius-control)",
    bgcolor: "var(--df-panel-bg)",
    color: "var(--df-text)",
    fontSize: "0.75rem",
  },
} as const;

export const dialogStyles = {
  paper: {
    width: "calc(100vw - 32px)",
    maxWidth: "min(560px, calc(100vw - 32px))",
    maxHeight: "calc(100vh - 64px)",
    overflow: "hidden",
    border: "1px solid var(--df-border)",
    borderRadius: "12px",
    bgcolor: "var(--df-panel-bg)",
    color: "var(--df-text)",
    boxShadow: "0 12px 36px rgba(32, 36, 43, 0.16)",
  },
  title: {
    px: "var(--df-space-4)",
    py: "var(--df-space-3)",
    borderBottom: "1px solid var(--df-border)",
    fontSize: "0.95rem",
    fontWeight: 600,
    lineHeight: 1.35,
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--df-space-3)",
    px: "var(--df-space-4)",
    py: "var(--df-space-3)",
    overflowY: "auto",
    fontSize: "0.8125rem",
  },
  actions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "var(--df-space-2)",
    px: "var(--df-space-4)",
    py: "var(--df-space-3)",
    borderTop: "1px solid var(--df-border)",
  },
  field: {
    "& .MuiInputBase-root": {
      minHeight: "var(--df-control-height)",
      fontSize: "0.8125rem",
    },
    "& .MuiInputLabel-root": {
      fontSize: "0.8125rem",
    },
  },
  error: {
    color: "var(--df-danger)",
    fontSize: "0.75rem",
    lineHeight: 1.4,
  },
} as const;

export const libraryStyles = {
  workspace: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    minHeight: 0,
    height: "100%",
    bgcolor: "var(--df-app-bg)",
    color: "var(--df-text)",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "var(--df-space-3)",
    width: "100%",
    maxWidth: "1480px",
    mx: "auto",
    px: { xs: "16px", sm: "28px", lg: "44px", xl: "56px" },
    pt: { xs: "20px", md: "26px" },
    pb: { xs: "16px", md: "20px" },
    bgcolor: "transparent",
  },
  headerTitle: {
    minWidth: 0,
    m: 0,
    color: "var(--df-text)",
    fontSize: { xs: "1.5rem", md: "1.75rem" },
    fontWeight: 600,
    letterSpacing: "-0.035em",
    lineHeight: 1.18,
  },
  collectionToolbar: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    width: "100%",
    maxWidth: "1480px",
    mx: "auto",
    px: { xs: "16px", sm: "28px", lg: "44px", xl: "56px" },
    py: "10px",
    gap: "var(--df-space-3)",
    borderTop: "1px solid rgba(32, 38, 50, 0.045)",
    borderBottom: "1px solid var(--df-border)",
    bgcolor: "rgba(255, 255, 255, 0.42)",
  },
  searchField: {
    width: { xs: "100%", sm: "min(100%, 360px)" },
    "& .MuiInputBase-root": {
      minHeight: "var(--df-control-height)",
      fontSize: "0.875rem",
    },
  },
  collection: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    width: "100%",
    maxWidth: "1480px",
    mx: "auto",
    overflowY: "auto",
    px: { xs: "16px", sm: "28px", lg: "44px", xl: "56px" },
    pt: { xs: "16px", md: "20px" },
    pb: "var(--df-space-6)",
  },
  collectionGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))",
    alignContent: "start",
    gap: "14px",
  },
  collectionList: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  listHeader: {
    display: { xs: "none", sm: "grid" },
    gridTemplateColumns: "minmax(0, 1fr) 88px minmax(140px, 190px) 80px",
    alignItems: "center",
    gap: "12px",
    px: "14px",
    py: "4px",
    color: "var(--df-muted)",
    fontSize: "0.6875rem",
    fontWeight: 600,
    letterSpacing: "0.055em",
    textTransform: "uppercase",
  },
  documentCard: {
    minWidth: 0,
    overflow: "hidden",
    border: "1px solid var(--df-border)",
    borderRadius: "var(--df-radius-surface)",
    bgcolor: "var(--df-panel-bg)",
    boxShadow: "none",
    transition: "border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease",
    "&:hover": {
      borderColor: "var(--df-accent-border)",
      boxShadow: "0 6px 18px rgba(32, 38, 50, 0.075)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--df-focus)",
      outlineOffset: "2px",
    },
  },
  documentRow: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    border: "1px solid var(--df-border)",
    borderRadius: "8px",
    bgcolor: "var(--df-panel-bg)",
    transition: "border-color 140ms ease, background-color 140ms ease",
    "&:hover": {
      borderColor: "var(--df-accent-border)",
      bgcolor: "var(--df-panel-bg)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--df-focus)",
      outlineOffset: "2px",
    },
  },
  documentPreview: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    aspectRatio: "16 / 10",
    overflow: "hidden",
    bgcolor: "var(--df-canvas-bg)",
    borderBottom: "1px solid var(--df-border)",
  },
  documentDetails: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: "var(--df-space-2)",
    minWidth: 0,
    p: "var(--df-space-4)",
  },
  documentText: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--df-space-1)",
    minWidth: 0,
  },
  documentName: {
    overflow: "hidden",
    color: "var(--df-text)",
    fontSize: "0.9375rem",
    fontWeight: 600,
    letterSpacing: "-0.01em",
    lineHeight: 1.35,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  documentMetadata: {
    color: "var(--df-muted)",
    fontSize: "0.75rem",
    lineHeight: 1.4,
    fontVariantNumeric: "tabular-nums",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  documentActions: {
    display: "inline-flex",
    alignItems: "center",
    gap: "var(--df-space-1)",
    flexShrink: 0,
  },
  viewControl: {
    display: "inline-flex",
    alignItems: "center",
    gap: "2px",
    p: "2px",
    border: "1px solid var(--df-border)",
    borderRadius: "var(--df-radius-control)",
    bgcolor: "var(--df-panel-bg)",
  },
  selectedViewButton: {
    bgcolor: "var(--df-accent-soft)",
    color: "var(--df-accent)",
    border: "1px solid var(--df-accent)",
    "&:hover": {
      bgcolor: "var(--df-accent-hover)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--df-focus)",
      outlineOffset: "2px",
    },
  },
  emptyState: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "var(--df-space-2)",
    minHeight: "320px",
    px: "var(--df-space-4)",
    color: "var(--df-muted)",
    textAlign: "center",
    fontSize: "0.8125rem",
  },
  statusMessage: {
    px: "var(--df-space-4)",
    py: "var(--df-space-3)",
    color: "var(--df-muted)",
    fontSize: "0.8125rem",
    lineHeight: 1.45,
  },
  errorMessage: {
    px: "var(--df-space-4)",
    py: "var(--df-space-3)",
    color: "var(--df-danger)",
    fontSize: "0.8125rem",
    lineHeight: 1.45,
  },
} as const;

export function createEditorUiTheme(mode: EditorThemeMode) {
  const colors = editorColorPalettes[mode];
  return createTheme({
  // Retain existing 8px MUI units while snapping fractional UI spacing to 4px.
  spacing: (factor: number | string) => typeof factor === "string" ? factor
    : Math.sign(factor) * Math.ceil(Math.abs(factor) * ui.space.small / ui.space.unit) * ui.space.unit,
  palette: {
    mode,
    primary: {
      main: colors.primary,
      dark: colors.primaryDark,
      light: colors.primaryLight,
      contrastText: colors.onAccent,
    },
    error: {
      main: colors.danger,
    },
    success: {
      main: colors.success,
    },
    warning: {
      main: colors.warning,
    },
    info: { main: colors.info },
    secondary: { main: colors.accent },
    background: {
      default: colors.surround,
      paper: colors.panel,
    },
    text: {
      primary: colors.text,
      secondary: colors.secondary,
      disabled: colors.disabled,
    },
    divider: colors.border,
    action: {
      active: colors.icon,
      hover: colors.hover,
      selected: colors.selected,
      disabled: colors.disabled,
      disabledBackground: colors.fieldHover,
      focus: colors.accentFocus,
    },
  },
  typography: {
    fontFamily: ui.fontFamily,
    fontSize: ui.type.control,
    h1: { fontSize: "1.75rem", fontWeight: ui.weight.strong, lineHeight: 1.18, letterSpacing: "-0.035em" },
    h2: { fontSize: "1.5rem", fontWeight: ui.weight.strong, lineHeight: 1.24, letterSpacing: "-0.03em" },
    h3: { fontSize: "1.25rem", fontWeight: ui.weight.strong, lineHeight: 1.3, letterSpacing: "-0.02em" },
    h4: { fontSize: "1.125rem", fontWeight: ui.weight.strong, lineHeight: 1.35 },
    h5: { fontSize: "1rem", fontWeight: ui.weight.strong, lineHeight: 1.4 },
    h6: { fontSize: "0.875rem", fontWeight: ui.weight.strong, lineHeight: 1.45 },
  },
  shape: { borderRadius: ui.radius.control },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ":root": {
          ...globalStylingTokens[":root"],
          ...getEditorCssTokens(mode),
          colorScheme: mode,
        },
        "*, *::before, *::after": {
          boxSizing: "border-box",
        },
        html: {
          minWidth: "320px",
        },
        body: {
          margin: 0,
          backgroundColor: ui.color.surround,
          color: ui.color.text,
          fontFamily: ui.fontFamily,
          fontSize: "12px",
          WebkitFontSmoothing: "antialiased",
          MozOsxFontSmoothing: "grayscale",
        },
        "*": { scrollbarWidth: "thin", scrollbarColor: "var(--df-scrollbar) transparent" },
        "*::-webkit-scrollbar": { width: 8, height: 8 },
        "*::-webkit-scrollbar-track": { backgroundColor: "transparent" },
        "*::-webkit-scrollbar-thumb": { backgroundColor: "var(--df-scrollbar)", border: "2px solid transparent", backgroundClip: "padding-box", borderRadius: 8 },
        "*::-webkit-scrollbar-corner": { backgroundColor: "transparent" },
        "button, input, textarea, select": {
          font: "inherit",
        },
        "::selection": {
          backgroundColor: "var(--df-accent-focus)",
        },
        "@media (prefers-reduced-motion: reduce)": {
          "*, *::before, *::after": {
            scrollBehavior: "auto !important",
            transitionDuration: "0.01ms !important",
            animationDuration: "0.01ms !important",
            animationIterationCount: "1 !important",
          },
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          border: "1px solid transparent",
          borderRadius: 8,
          padding: "2px 10px",
          fontSize: "0.8125rem",
        },
        standardInfo: {
          borderColor: "var(--df-border)", backgroundColor: "var(--df-info-bg)", color: "var(--df-info)",
        },
        standardSuccess: {
          borderColor: "var(--df-border)", backgroundColor: "var(--df-success-bg)", color: "var(--df-success)",
        },
        standardWarning: {
          borderColor: "var(--df-border)", backgroundColor: "var(--df-warning-bg)", color: "var(--df-warning)",
        },
        standardError: {
          borderColor: "var(--df-border)", backgroundColor: "var(--df-error-bg)", color: "var(--df-danger)",
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 10,
        },
      },
    },
  },
}, editorControlThemeOptions);
}

export const editorUiThemes = { light: createEditorUiTheme("light"), dark: createEditorUiTheme("dark") };
export const editorUiTheme = editorUiThemes.light;

export const leftPanelAndInspectorStyles = {
  panel: {
    display: "flex",
    minHeight: 0,
    flexDirection: "column",
    overflow: "hidden",
    backgroundColor: "background.paper",
    color: "text.primary",
  },
  leftPanel: {
    width: "var(--df-left-panel-width)",
    minWidth: "var(--df-left-panel-width)",
    flex: "0 0 var(--df-left-panel-width)",
    borderRight: "1px solid",
    borderColor: "divider",
  },
  inspector: {
    width: "var(--df-right-panel-width)",
    minWidth: "var(--df-right-panel-width)",
    flex: "0 0 var(--df-right-panel-width)",
    borderLeft: "1px solid",
    borderColor: "divider",
  },
  panelHeader: {
    display: "flex",
    minHeight: ui.size.section,
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    flex: "0 0 auto",
    px: "8px",
    borderBottom: "1px solid",
    borderColor: "divider",
    backgroundColor: "background.paper",
  },
  panelContent: {
    minHeight: 0,
    flex: "1 1 auto",
    overflow: "auto",
    overscrollBehavior: "contain",
  },
  pageSelector: {
    display: "flex",
    minHeight: ui.size.section,
    alignItems: "center",
    gap: "8px",
    px: "8px",
    borderBottom: "1px solid",
    borderColor: "divider",
  },
  hierarchyRow: {
    display: "flex",
    minHeight: ui.size.row,
    alignItems: "center",
    gap: "4px",
    px: "8px",
    borderRadius: "4px",
    color: "text.primary",
    "&:hover": {
      backgroundColor: "action.hover",
    },
    "&[aria-selected='true']": {
      backgroundColor: "action.selected",
    },
  },
  propertySection: {
    borderBottom: "1px solid",
    borderColor: "divider",
  },
  propertySectionHeader: {
    display: "flex",
    minHeight: 32,
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    px: "8px",
    fontWeight: 600,
  },
  propertySectionContent: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    px: "8px",
    pb: "8px",
  },
  propertyRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "center",
    gap: "8px",
    minHeight: 28,
  },
  pairedNumericFields: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "8px",
  },
  numericField: {
    "& input": {
      textAlign: "right",
      fontVariantNumeric: "tabular-nums",
    },
  },
  alignmentControls: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
  },
  colorSwatch: {
    width: 18,
    height: 18,
    flex: "0 0 auto",
    border: "1px solid",
    borderColor: "divider",
    borderRadius: "3px",
  },
  contextualError: {
    color: "error.main",
    fontSize: "0.6875rem",
    lineHeight: 1.35,
  },
} satisfies Record<string, SxProps<Theme>>;

export const presentationStyles = {
  root: {
    position: "fixed",
    inset: 0,
    zIndex: (theme: Theme) => theme.zIndex.modal,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    backgroundColor: "background.default",
  },
  viewport: {
    position: "relative",
    display: "flex",
    minWidth: 0,
    minHeight: 0,
    flex: "1 1 auto",
    alignItems: "center",
    justifyContent: "center",
    overflow: "auto",
    p: "16px",
    backgroundColor: "background.default",
  },
  authoredFrame: {
    position: "relative",
    flex: "0 0 auto",
    maxWidth: "100%",
    maxHeight: "100%",
    overflow: "hidden",
    backgroundColor: "#ffffff",
    boxShadow: "0 8px 28px rgba(32, 36, 43, 0.18)",
  },
  controls: {
    position: "absolute",
    left: "50%",
    bottom: "16px",
    zIndex: (theme: Theme) => theme.zIndex.modal + 1,
    display: "flex",
    alignItems: "center",
    gap: "8px",
    maxWidth: "calc(100% - 32px)",
    px: "8px",
    py: "6px",
    transform: "translateX(-50%)",
    border: "1px solid",
    borderColor: "divider",
    borderRadius: "6px",
    backgroundColor: "background.paper",
    boxShadow: "0 4px 16px rgba(32, 36, 43, 0.14)",
  },
} satisfies Record<string, SxProps<Theme>>;

export default editorUiTheme;
