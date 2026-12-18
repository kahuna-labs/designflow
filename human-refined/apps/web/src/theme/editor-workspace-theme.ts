import { createTheme } from "@mui/material/styles";
import { editorUiThemes } from "./editor-ui";
import { editorDesignTokens as ui, type EditorThemeMode } from "./editor-design-tokens";

/** Editor density extends the application design system without styling authored SVG. */
export function createEditorWorkspaceTheme(mode: EditorThemeMode) { return createTheme(editorUiThemes[mode], {
  typography: {
    h1: { fontSize: ui.type.heading, fontWeight: ui.weight.strong, lineHeight: "20px", letterSpacing: 0 },
    h2: { fontSize: ui.type.heading, fontWeight: ui.weight.strong, lineHeight: "20px", letterSpacing: 0 },
    h3: { fontSize: ui.type.heading, fontWeight: ui.weight.strong, lineHeight: "20px", letterSpacing: 0 },
    h4: { fontSize: ui.type.heading, fontWeight: ui.weight.strong, lineHeight: "20px", letterSpacing: 0 },
    h5: { fontSize: ui.type.heading, fontWeight: ui.weight.strong, lineHeight: "20px", letterSpacing: 0 },
    h6: { fontSize: ui.type.heading, fontWeight: ui.weight.strong, lineHeight: "20px", letterSpacing: 0 },
  },
  components: {
    MuiAccordion: { defaultProps: { disableGutters: true, elevation: 0 }, styleOverrides: {
      root: {
        borderRadius: 0, borderBottom: `1px solid ${ui.color.border}`, boxShadow: "none",
        "&:before": { display: "none" }, "&.Mui-expanded": { margin: 0 },
      },
      rounded: { borderRadius: "0 !important" },
    } },
    MuiAccordionSummary: { styleOverrides: {
      root: { minHeight: ui.size.section, padding: "0 12px", "&.Mui-expanded": { minHeight: ui.size.section },
        "&:hover": { backgroundColor: ui.color.hover } },
      content: { margin: "4px 0", "&.Mui-expanded": { margin: "4px 0" } },
      expandIconWrapper: { color: ui.color.icon, "& .MuiSvgIcon-root": { fontSize: 16 } },
    } },
    MuiAccordionDetails: { styleOverrides: { root: { padding: "4px 12px 12px" } } },
  },
});
}

export const editorWorkspaceThemes = { light: createEditorWorkspaceTheme("light"), dark: createEditorWorkspaceTheme("dark") };
export const editorWorkspaceTheme = editorWorkspaceThemes.light;
