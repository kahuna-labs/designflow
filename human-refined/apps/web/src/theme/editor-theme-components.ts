import type { ThemeOptions } from "@mui/material/styles";
import { darken } from "@mui/material/styles";
import { createElement } from "react";
import { EditorDropdownIcon, EditorUiIcon } from "../components/EditorUiIcon";
import { editorDesignTokens as t, editorFocusStyle, editorColorPalettes } from "./editor-design-tokens";

const inputState = {
  backgroundColor: t.color.field,
  color: t.color.text,
  "&:hover": { backgroundColor: t.color.fieldHover },
  "&.Mui-focused": { backgroundColor: t.color.panel },
  "&.Mui-disabled": { backgroundColor: t.color.field, color: t.color.disabled },
};
const inputText = {
  padding: "5px 8px", fontSize: t.type.control, lineHeight: "16px",
  fontVariantNumeric: "tabular-nums",
  "&::placeholder": { color: t.color.secondary, opacity: 1 },
  "&.Mui-disabled": { WebkitTextFillColor: t.color.disabled },
};
const controlState = {
  "&:hover": { backgroundColor: t.color.hover },
  "&:active": { backgroundColor: t.color.pressed },
  "&[aria-pressed='true'], &[aria-selected='true'], &[aria-expanded='true']": { color: t.color.accent, backgroundColor: t.color.selected },
  "&[aria-pressed='true']:hover, &[aria-selected='true']:hover, &[aria-expanded='true']:hover": { backgroundColor: t.color.selectedHover },
  "&.Mui-disabled": { color: t.color.disabled, opacity: 1 },
  "&.Mui-focusVisible, &:focus-visible": editorFocusStyle,
};

/** The same MUI controls serve panels, toolbars, menus and editor dialogs. */
export const editorControlThemeOptions: ThemeOptions = {
  shape: { borderRadius: t.radius.control },
  typography: {
    fontFamily: t.fontFamily, fontSize: t.type.control,
    fontWeightLight: t.weight.regular, fontWeightRegular: t.weight.regular,
    fontWeightMedium: t.weight.medium, fontWeightBold: t.weight.strong,
    body1: { fontSize: t.type.control, fontWeight: t.weight.regular, lineHeight: 1.5 },
    body2: { fontSize: t.type.control, fontWeight: t.weight.regular, lineHeight: 1.5 },
    subtitle1: { fontSize: t.type.heading, fontWeight: t.weight.strong, lineHeight: "20px" },
    subtitle2: { fontSize: t.type.heading, fontWeight: t.weight.strong, lineHeight: "20px" },
    button: { fontSize: t.type.control, fontWeight: t.weight.medium, lineHeight: "16px", textTransform: "none", letterSpacing: 0 },
    caption: { fontSize: t.type.label, fontWeight: t.weight.regular, lineHeight: "16px", letterSpacing: 0 },
    overline: { fontSize: t.type.label, fontWeight: t.weight.medium, lineHeight: "16px", letterSpacing: 0, textTransform: "none" },
  },
  components: {
    MuiButtonBase: { defaultProps: { disableRipple: true }, styleOverrides: { root: {
      fontFamily: t.fontFamily, "&.Mui-focusVisible, &:focus-visible": editorFocusStyle,
    } } },
    MuiButton: { defaultProps: { disableElevation: true, size: "small" }, styleOverrides: {
      root: { minHeight: t.size.control, borderRadius: t.radius.control, padding: "4px 8px", fontWeight: t.weight.medium, fontSize: t.type.control,
        transition: "background-color 100ms ease, border-color 100ms ease, color 100ms ease",
        "&.Mui-disabled": { color: t.color.disabled, opacity: 1 } },
      sizeSmall: { minHeight: t.size.control, padding: "4px 8px", fontSize: t.type.control },
      text: ({ ownerState, theme }) => ({ ...controlState,
        color: ownerState.color === "inherit" ? "inherit" : ownerState.color && ownerState.color !== "primary"
          ? theme.palette[ownerState.color].main : t.color.icon }),
      outlined: ({ ownerState, theme }) => ({ ...controlState, borderColor: t.color.borderHover,
        color: ownerState.color === "inherit" ? "inherit" : ownerState.color && ownerState.color !== "primary"
          ? theme.palette[ownerState.color].main : t.color.text }),
      contained: ({ ownerState, theme }) => {
        const palette = ownerState.color === "inherit" ? undefined : theme.palette[ownerState.color ?? "primary"];
        const colors = editorColorPalettes[theme.palette.mode];
        const backgrounds = { primary: colors.primary, secondary: colors.primary,
          error: colors.errorButton, success: colors.successButton, warning: colors.warningButton, info: colors.infoButton };
        const background = ownerState.color === "inherit" ? undefined : backgrounds[ownerState.color ?? "primary"];
        return {
          "&.MuiButton-contained:not(.Mui-disabled)": {
            color: palette === undefined ? "inherit" : t.color.onAccent,
            ...(background === undefined ? {} : { backgroundColor: background }),
            "&:hover": { backgroundColor: background === undefined ? undefined : darken(background, 0.15) },
          },
          "&.Mui-disabled": { backgroundColor: t.color.fieldHover, color: t.color.disabled },
        };
      },
    } },
    MuiIconButton: { defaultProps: { size: "small" }, styleOverrides: {
      root: { width: t.size.tool, height: t.size.tool, padding: 4, borderRadius: t.radius.control, color: t.color.icon, ...controlState },
      sizeSmall: { width: t.size.control, height: t.size.control, padding: 4 },
    } },
    MuiInputBase: { styleOverrides: {
      root: { minHeight: t.size.control, borderRadius: t.radius.control, fontFamily: t.fontFamily, fontSize: t.type.control, lineHeight: "16px" },
      input: inputText, inputSizeSmall: inputText,
      multiline: { padding: "5px 8px", height: "auto" },
      inputMultiline: { padding: 0, lineHeight: "18px" },
    } },
    MuiInput: { styleOverrides: {
      root: { ...inputState, border: "1px solid transparent", minHeight: t.size.control,
        "&:hover": { backgroundColor: t.color.fieldHover, borderColor: t.color.borderHover },
        "&.Mui-focused": { backgroundColor: t.color.panel, borderColor: t.color.accent },
        "&.Mui-error": { borderColor: t.color.danger },
        "&.Mui-disabled": { borderColor: "transparent", backgroundColor: t.color.field } },
      input: { ...inputText, "&[type='color']": { height: 22, minWidth: 24, padding: "2px 4px" } },
    } },
    MuiOutlinedInput: { styleOverrides: {
      root: { ...inputState, minHeight: t.size.control, borderRadius: t.radius.control,
        "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" },
        "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: t.color.borderHover },
        "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderWidth: 1, borderColor: t.color.accent },
        "&.Mui-error .MuiOutlinedInput-notchedOutline": { borderColor: t.color.danger },
        "&.Mui-disabled .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" } },
      input: inputText, inputSizeSmall: inputText,
    } },
    MuiFilledInput: { styleOverrides: { root: { ...inputState, borderRadius: t.radius.control }, input: inputText } },
    MuiTextField: { defaultProps: { size: "small" } },
    MuiSelect: { defaultProps: { size: "small", IconComponent: EditorDropdownIcon }, styleOverrides: {
      select: { minHeight: "16px", padding: "5px 28px 5px 8px", fontSize: t.type.control, lineHeight: "16px" },
      icon: { width: 16, height: 16, right: 8, top: "calc(50% - 8px)", color: t.color.icon },
    } },
    MuiAutocomplete: { defaultProps: {
      popupIcon: createElement(EditorDropdownIcon),
      clearIcon: createElement(EditorUiIcon, { size: 16 }, createElement("path", { d: "m5 5 14 14M19 5 5 19" })),
    }, styleOverrides: {
      inputRoot: { minHeight: t.size.control, padding: "0 4px",
        "& .MuiAutocomplete-input": { padding: "5px 8px", fontSize: t.type.control, lineHeight: "16px" } },
      popupIndicator: { width: 20, height: 20, padding: 2, color: t.color.icon },
      clearIndicator: { width: 20, height: 20, padding: 2, color: t.color.icon },
      endAdornment: { right: "4px !important", top: "calc(50% - 10px)" },
      listbox: { padding: 4 },
      option: { minHeight: t.size.control, padding: "4px 8px", fontSize: t.type.control, lineHeight: "20px",
        "&[aria-selected='true']": { backgroundColor: t.color.selected },
        "&.Mui-focused": { backgroundColor: t.color.hover } },
      paper: { border: `1px solid ${t.color.border}`, borderRadius: t.radius.surface, boxShadow: t.shadow },
    } },
    MuiInputAdornment: { styleOverrides: { root: { color: t.color.secondary, marginLeft: 4, marginRight: 4,
      "& .MuiTypography-root": { fontSize: t.type.control } } } },
    MuiFormLabel: { styleOverrides: { root: { fontSize: t.type.label, fontWeight: t.weight.medium, color: t.color.secondary,
      "&.Mui-focused": { color: t.color.accent }, "&.Mui-disabled": { color: t.color.disabled } } } },
    MuiInputLabel: { styleOverrides: { root: { fontSize: t.type.control, fontWeight: t.weight.regular, color: t.color.secondary,
      "&.Mui-error": { color: t.color.danger }, "&.Mui-disabled": { color: t.color.disabled } },
      outlined: { transform: "translate(8px, 6px) scale(1)", "&.MuiInputLabel-shrink": { transform: "translate(8px, -8px) scale(0.85)" } } } },
    MuiFormHelperText: { styleOverrides: { root: { fontSize: t.type.label, lineHeight: "16px", margin: "4px 0 0",
      "&.Mui-error": { color: t.color.danger } } } },
    MuiFormControlLabel: { styleOverrides: { root: { marginLeft: -4, marginRight: 8 }, label: { fontSize: t.type.control } } },
    MuiCheckbox: { styleOverrides: { root: { padding: 4, color: t.color.icon,
      "& .MuiSvgIcon-root": { fontSize: 18 } } } },
    MuiRadio: { styleOverrides: { root: { padding: 4, color: t.color.icon,
      "& .MuiSvgIcon-root": { fontSize: 18 } } } },
    MuiSwitch: { styleOverrides: { root: { margin: 0 }, track: { backgroundColor: t.color.disabled } } },
    MuiTabs: { styleOverrides: { root: { minHeight: t.size.section }, indicator: { height: 2, borderRadius: 1, backgroundColor: t.color.accent } } },
    MuiTab: { styleOverrides: { root: { minHeight: t.size.section, minWidth: 64, padding: "8px 12px", fontSize: t.type.control,
      fontWeight: t.weight.medium, lineHeight: "16px", color: t.color.secondary, textTransform: "none",
      "&:hover": { backgroundColor: t.color.hover }, "&.Mui-selected": { color: t.color.text, fontWeight: t.weight.strong } } } },
    MuiToggleButton: { styleOverrides: { root: { minHeight: t.size.control, padding: "4px 8px", fontSize: t.type.control,
      fontWeight: t.weight.medium, lineHeight: "16px", borderRadius: t.radius.control, borderColor: t.color.border,
      textTransform: "none", color: t.color.icon, ...controlState,
      "&.Mui-selected": { color: t.color.accent, backgroundColor: t.color.selected },
      "&.Mui-selected:hover": { backgroundColor: t.color.selectedHover } } } },
    MuiMenu: { styleOverrides: { paper: { border: `1px solid ${t.color.border}`, borderRadius: 8, boxShadow: t.shadow } } },
    MuiMenuItem: { styleOverrides: { root: { minHeight: t.size.control, padding: "4px 8px", gap: 8,
      fontSize: t.type.control, lineHeight: "20px", borderRadius: t.radius.control, margin: "0 4px", color: t.color.text,
      "&:hover": { backgroundColor: t.color.hover },
      "&.Mui-selected": { backgroundColor: t.color.selected, color: t.color.accent },
      "&.Mui-selected:hover": { backgroundColor: t.color.selectedHover },
      "&.Mui-focusVisible": { backgroundColor: t.color.hover, ...editorFocusStyle },
      "&.Mui-disabled": { color: t.color.disabled, opacity: 1 } } } },
    MuiList: { styleOverrides: { padding: { paddingTop: 4, paddingBottom: 4 } } },
    MuiListItemIcon: { styleOverrides: { root: { minWidth: t.size.control, color: "inherit" } } },
    MuiListItemText: { styleOverrides: { primary: { fontSize: t.type.control, lineHeight: "20px" }, secondary: { fontSize: t.type.label } } },
    MuiListItemButton: { styleOverrides: { root: { minHeight: t.size.control, borderRadius: t.radius.control, padding: "4px 8px",
      "&:hover": { backgroundColor: t.color.hover }, "&.Mui-selected": { backgroundColor: t.color.selected },
      "&.Mui-selected:hover": { backgroundColor: t.color.selectedHover } } } },
    MuiTooltip: { defaultProps: { arrow: false }, styleOverrides: { tooltip: {
      fontSize: t.type.label, fontWeight: t.weight.medium, lineHeight: "16px", padding: "4px 8px", borderRadius: t.radius.control,
      color: "var(--df-tooltip-text)", backgroundColor: "var(--df-tooltip-bg)", boxShadow: t.shadow,
    } } },
    MuiDivider: { styleOverrides: { root: { borderColor: t.color.border } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" }, outlined: { borderColor: t.color.border } } },
    MuiPopover: { styleOverrides: { paper: { border: `1px solid ${t.color.border}`, borderRadius: t.radius.surface, boxShadow: t.shadow,
      "& select": { minHeight: t.size.control, padding: "4px 8px", fontFamily: t.fontFamily, fontSize: t.type.control,
        color: t.color.text, backgroundColor: t.color.field, border: "1px solid transparent", borderRadius: t.radius.control,
        "&:hover": { backgroundColor: t.color.fieldHover, borderColor: t.color.borderHover },
        "&:focus-visible": { outline: `1px solid ${t.color.accent}`, outlineOffset: -1, backgroundColor: t.color.panel } },
    } } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: t.radius.surface, border: `1px solid ${t.color.border}`, boxShadow: t.shadow } } },
    MuiDialogTitle: { styleOverrides: { root: { padding: "12px 16px", fontSize: t.type.heading, fontWeight: t.weight.strong, lineHeight: "20px" } } },
    MuiDialogContent: { styleOverrides: { root: { padding: "12px 16px", fontSize: t.type.control } } },
    MuiDialogActions: { styleOverrides: { root: { padding: "12px 16px", gap: 8 } } },
    MuiChip: { styleOverrides: { root: { height: 24, borderRadius: t.radius.control, fontSize: t.type.label, fontWeight: t.weight.medium } } },
  },
};
