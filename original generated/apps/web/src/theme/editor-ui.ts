import "./local-fonts.css";
import { createTheme } from "@mui/material/styles";
import type { SxProps, Theme } from "@mui/material/styles";

export const globalStylingTokens = {
  ":root": {
    "--df-panel-bg": "#ffffff",
    "--df-app-bg": "#f3f4f7",
    "--df-canvas-bg": "#e9ebf1",
    "--df-brand-ink": "#22263c",
    "--df-brand-muted": "#babdca",
    "--df-brand-soft": "#d9dbe2",
    "--df-border": "#dfe3eb",
    "--df-border-strong": "#c7ced9",
    "--df-text": "#202632",
    "--df-muted": "#5e6878",
    "--df-accent": "#4f46c4",
    "--df-accent-dark": "#3935a5",
    "--df-accent-soft": "#efeffb",
    "--df-accent-hover": "rgba(79, 70, 196, 0.08)",
    "--df-accent-border": "rgba(79, 70, 196, 0.30)",
    "--df-accent-selected": "rgba(79, 70, 196, 0.10)",
    "--df-accent-selected-hover": "rgba(79, 70, 196, 0.15)",
    "--df-accent-focus": "rgba(79, 70, 196, 0.18)",
    "--df-accent-shadow": "rgba(79, 70, 196, 0.20)",
    "--df-accent-grid": "rgba(79, 70, 196, 0.015)",
    "--df-danger": "#ad342a",
    "--df-focus": "#4f46c4",
    "--df-success": "#18714f",
    "--df-space-1": "4px",
    "--df-space-2": "8px",
    "--df-space-3": "12px",
    "--df-space-4": "16px",
    "--df-space-5": "24px",
    "--df-space-6": "32px",
    "--df-radius-control": "8px",
    "--df-radius-surface": "10px",
    "--df-control-height": "36px",
    "--df-toolbar-height": "44px",
    "--df-left-panel-width": "240px",
    "--df-right-panel-width": "320px",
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
    color: "var(--df-text)",
    fontSize: "0.75rem",
    fontWeight: 500,
    lineHeight: 1,
    textTransform: "none",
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
    fontWeight: 650,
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
    fontWeight: 700,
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
      bgcolor: "#ffffff",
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

export const editorUiTheme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: "#4f46c4",
      dark: "#3935a5",
      light: "#7672dc",
      contrastText: "#ffffff",
    },
    error: {
      main: "#ad342a",
    },
    success: {
      main: "#18714f",
    },
    warning: {
      main: "#9a6513",
    },
    background: {
      default: "#f3f4f7",
      paper: "#ffffff",
    },
    text: {
      primary: "#202632",
      secondary: "#5e6878",
    },
    divider: "#dfe3eb",
    action: {
      active: "#5e6878",
      hover: "rgba(32, 38, 50, 0.045)",
      selected: "rgba(79, 70, 196, 0.10)",
      disabled: "rgba(32, 38, 50, 0.38)",
      disabledBackground: "rgba(32, 38, 50, 0.06)",
      focus: "rgba(79, 70, 196, 0.18)",
    },
  },
  typography: {
    fontFamily:
      '"DesignFlow Sans", "Helvetica Neue", system-ui, -apple-system, sans-serif',
    fontSize: 14,
    h1: { fontSize: "1.75rem", fontWeight: 650, lineHeight: 1.18, letterSpacing: "-0.035em" },
    h2: { fontSize: "1.5rem", fontWeight: 650, lineHeight: 1.24, letterSpacing: "-0.03em" },
    h3: { fontSize: "1.25rem", fontWeight: 650, lineHeight: 1.3, letterSpacing: "-0.02em" },
    h4: { fontSize: "1.125rem", fontWeight: 650, lineHeight: 1.35 },
    h5: { fontSize: "1rem", fontWeight: 650, lineHeight: 1.4 },
    h6: { fontSize: "0.875rem", fontWeight: 650, lineHeight: 1.45 },
    subtitle1: { fontSize: "0.875rem", fontWeight: 600, lineHeight: 1.4 },
    subtitle2: { fontSize: "0.8125rem", fontWeight: 600, lineHeight: 1.4 },
    body1: { fontSize: "0.875rem", lineHeight: 1.55 },
    body2: { fontSize: "0.8125rem", lineHeight: 1.5 },
    button: { fontSize: "0.8125rem", fontWeight: 600, textTransform: "none" },
    caption: { fontSize: "0.75rem", lineHeight: 1.4 },
    overline: {
      fontSize: "0.625rem",
      fontWeight: 600,
      letterSpacing: "0.06em",
      lineHeight: 1.5,
      textTransform: "uppercase",
    },
  },
  shape: {
    borderRadius: 8,
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ":root": {
          ...globalStylingTokens[":root"],
          colorScheme: "light",
        },
        "*, *::before, *::after": {
          boxSizing: "border-box",
        },
        html: {
          minWidth: "320px",
        },
        body: {
          margin: 0,
          backgroundColor: "#f3f4f7",
          color: "#202632",
          fontFamily: '"DesignFlow Sans", "Helvetica Neue", system-ui, -apple-system, sans-serif',
          fontSize: "14px",
          WebkitFontSmoothing: "antialiased",
          MozOsxFontSmoothing: "grayscale",
        },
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
    MuiButtonBase: {
      styleOverrides: {
        root: {
          "&:focus-visible": {
            outline: "2px solid #4f46c4",
            outlineOffset: 2,
          },
        },
      },
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          minHeight: 36,
          borderRadius: 8,
          padding: "6px 12px",
          transition: "color 140ms ease, background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease",
          "&:focus-visible": {
            outline: "2px solid #4f46c4",
            outlineOffset: 2,
          },
        },
        sizeSmall: {
          minHeight: 34,
          padding: "4px 10px",
          fontSize: "0.8125rem",
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          width: 36,
          height: 36,
          borderRadius: 7,
          "&:focus-visible": {
            outline: "2px solid #4f46c4",
            outlineOffset: 1,
          },
        },
        sizeSmall: {
          width: 36,
          height: 36,
        },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        root: {
          minHeight: 36,
          fontSize: "0.8125rem",
        },
        input: {
          padding: "7px 11px",
          "&::placeholder": {
            color: "#5e6878",
            opacity: 1,
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          backgroundColor: "#ffffff",
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: "#dfe3eb",
          },
          "&:hover .MuiOutlinedInput-notchedOutline": {
            borderColor: "#9ca4b2",
          },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
            borderColor: "#4f46c4",
            borderWidth: 1.5,
          },
          "&.Mui-error .MuiOutlinedInput-notchedOutline": {
            borderColor: "#ad342a",
          },
        },
        input: {
          padding: "7px 11px",
        },
      },
    },
    MuiTextField: {
      defaultProps: {
        size: "small",
        variant: "outlined",
      },
    },
    MuiSelect: {
      defaultProps: {
        size: "small",
        variant: "outlined",
      },
      styleOverrides: {
        select: {
          minHeight: "18px",
          paddingTop: "5px",
          paddingBottom: "5px",
        },
      },
    },
    MuiFormLabel: {
      styleOverrides: {
        root: {
          color: "#5e6878",
          fontSize: "0.75rem",
          "&.Mui-focused": {
            color: "#4f46c4",
          },
          "&.Mui-error": {
            color: "#ad342a",
          },
        },
      },
    },
    MuiFormHelperText: {
      styleOverrides: {
        root: {
          marginLeft: 0,
          fontSize: "0.6875rem",
          lineHeight: 1.35,
          "&.Mui-error": {
            color: "#ad342a",
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
        outlined: {
          borderColor: "#dfe3eb",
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
          borderColor: "#d6e5f4",
          backgroundColor: "#f1f7fc",
          color: "#244764",
        },
        standardSuccess: {
          borderColor: "#cce7db",
          backgroundColor: "#f0f8f4",
          color: "#155b42",
        },
        standardWarning: {
          borderColor: "#f1dfb7",
          backgroundColor: "#fff9ed",
          color: "#6c4b13",
        },
        standardError: {
          borderColor: "#f0d2ce",
          backgroundColor: "#fff5f4",
          color: "#7c271f",
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          height: 26,
          borderRadius: 6,
          fontWeight: 600,
          fontSize: "0.75rem",
        },
        outlined: {
          borderColor: "#dfe3eb",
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
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: "#dfe3eb",
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          minHeight: 34,
          borderRadius: 7,
          paddingTop: 4,
          paddingBottom: 4,
          "&.Mui-selected": {
            backgroundColor: "var(--df-accent-selected)",
          },
          "&.Mui-selected:hover": {
            backgroundColor: "var(--df-accent-selected-hover)",
          },
        },
      },
    },
    MuiTooltip: {
      defaultProps: {
        arrow: true,
      },
      styleOverrides: {
        tooltip: {
          padding: "5px 8px",
          borderRadius: 6,
          fontSize: "0.6875rem",
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          border: "1px solid #dfe3eb",
          borderRadius: 12,
          boxShadow: "0 12px 36px rgba(32, 36, 43, 0.16)",
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: {
          padding: "16px 20px 12px",
          fontSize: "0.9375rem",
          fontWeight: 600,
        },
      },
    },
    MuiDialogContent: {
      styleOverrides: {
        root: {
          padding: "12px 20px 16px",
        },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: {
          padding: "12px 20px 16px",
          gap: 8,
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          minHeight: 34,
          padding: "5px 10px",
          borderColor: "#dfe3eb",
          color: "#5e6878",
          "&.Mui-selected": {
            backgroundColor: "var(--df-accent-selected)",
            color: "#3935a5",
          },
          "&.Mui-selected:hover": {
            backgroundColor: "var(--df-accent-selected-hover)",
          },
        },
      },
    },
  },
});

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
    minHeight: 44,
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    flex: "0 0 auto",
    px: "14px",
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
    minHeight: 36,
    alignItems: "center",
    gap: "8px",
    px: "8px",
    borderBottom: "1px solid",
    borderColor: "divider",
  },
  hierarchyRow: {
    display: "flex",
    minHeight: 32,
    alignItems: "center",
    gap: "4px",
    px: "6px",
    borderRadius: "6px",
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
    minHeight: 36,
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    px: "12px",
    fontWeight: 600,
  },
  propertySectionContent: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    px: "12px",
    pb: "12px",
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
    gap: "6px",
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
    gap: "2px",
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
