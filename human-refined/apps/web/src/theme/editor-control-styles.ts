import { editorDesignTokens as ui, editorFocusStyle } from "./editor-design-tokens";

export const editorControlStyles = {
  property: {
    display: "grid", alignItems: "center", gap: "4px", minWidth: 0,
    "&:focus-within > label:not(.Mui-error):not(.Mui-disabled)": { color: ui.color.accent },
  },
  propertyLabel: {
    position: "static", transform: "none", fontSize: ui.type.label, fontWeight: ui.weight.medium, lineHeight: "16px",
    color: "text.secondary", minWidth: 0, maxWidth: "100%", whiteSpace: "nowrap",
    overflow: "hidden", textOverflow: "ellipsis",
    "&.Mui-disabled": { color: "text.disabled" }, "&.Mui-error": { color: "error.main" },
  },
  propertyInput: { minWidth: 0, flex: "1 1 0", "& input[type='number']": { fontVariantNumeric: "tabular-nums" } },
  command: {
    width: ui.size.control, minWidth: ui.size.control, height: ui.size.control, minHeight: ui.size.control, padding: "4px", borderRadius: `${ui.radius.control}px`,
    flexShrink: 0, "&.Mui-disabled": { color: ui.color.disabled, opacity: 1 },
    "&[aria-pressed='true']": { backgroundColor: ui.color.selected, color: ui.color.accent },
    "&[aria-pressed='true']:hover": { backgroundColor: ui.color.selectedHover },
  },
  tool: {
    width: ui.size.tool, height: ui.size.tool, padding: "4px", flexShrink: 0, border: "1px solid transparent", borderRadius: `${ui.radius.control}px`,
    color: ui.color.icon, "&:hover": { backgroundColor: ui.color.hover },
    "&[aria-pressed='true']": { color: ui.color.accentDark, backgroundColor: ui.color.selected, borderColor: "var(--df-accent-border)" },
    "&[aria-pressed='true']:hover": { backgroundColor: ui.color.selectedHover },
  },
  dropdown: { width: 20, height: ui.size.tool, padding: "2px", borderRadius: `${ui.radius.control}px` },
  menuItem: { minHeight: ui.size.control, padding: "4px 8px", gap: "8px" },
  menuShortcut: { marginLeft: "16px", color: "text.secondary", fontSize: ui.type.label, fontVariantNumeric: "tabular-nums" },
} as const;

export const editorChromeStyles = {
  workspace: {
    display: "flex", flexDirection: "column", width: "100%", height: "100%",
    minWidth: 0, minHeight: 0, overflow: "hidden", backgroundColor: "background.default",
    "& [data-designflow-canvas]": { outline: "none" },
    "& [data-designflow-canvas]:focus-visible": { outline: `1px solid ${ui.color.borderHover}`, outlineOffset: -1 },
    // These attributes belong to editor chrome; authored SVG has none of them.
    "& [data-editor-icon='true']": { width: ui.size.icon, height: ui.size.icon },
    "& [data-layer-row], & [data-page-row]": { minHeight: ui.size.row, color: ui.color.text, fontSize: ui.type.control },
    "& [data-layer-row]:hover, & [data-page-row]:hover": { backgroundColor: ui.color.hover },
    "& [data-layer-row][aria-selected='true']": { backgroundColor: ui.color.selected, color: ui.color.accentDark,
      "& .MuiTypography-root": { fontWeight: ui.weight.medium }, "& [data-layer-type-icon]": { color: "inherit" } },
    "& [data-layer-row][aria-selected='true']:hover": { backgroundColor: ui.color.selectedHover },
    "& [data-layer-row]:focus-visible": { ...editorFocusStyle, outlineOffset: -2 },
    "& [data-page-row]:has([aria-current='page'])": { backgroundColor: ui.color.selected,
      "& .MuiTypography-root": { color: ui.color.accentDark, fontWeight: ui.weight.medium } },
  },
  header: { flexShrink: 0, borderBottom: "1px solid", borderColor: "divider", backgroundColor: "background.paper",
    padding: "4px 8px" },
  headerRow: { minHeight: ui.size.section, flexWrap: "wrap", rowGap: "4px",
    "& > .MuiButton-root": { flexShrink: 0, whiteSpace: "nowrap" } },
  dock: { padding: "4px", backgroundColor: "background.paper", border: "1px solid", borderColor: "divider",
    borderRadius: `${ui.radius.surface}px`, boxShadow: ui.shadow, overflowX: "auto" },
  contextualDock: { width: "max-content", maxWidth: "100%", marginInline: "auto", marginBottom: "8px",
    padding: "4px", backgroundColor: "background.paper", border: "1px solid",
    borderColor: "divider", borderRadius: `${ui.radius.surface}px`, overflowX: "auto",
    "&:empty": { display: "none" },
    "& .MuiButton-root": { flexShrink: 0, whiteSpace: "nowrap" } },
} as const;
