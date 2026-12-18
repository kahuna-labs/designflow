import { Box, InputLabel, TextField, type TextFieldProps } from "@mui/material";
import { useId, useState } from "react";
import { roundUpEditorNumber } from "./editor-number-format";
import { editorControlStyles } from "../../theme/editor-control-styles";

type CompactPropertyFieldProps = TextFieldProps & {
  displayPrecision?: number;
  displayRounding?: "nearest" | "up";
  scrubLabel?: boolean;
  labelTitle?: string;
};

/** A labelled, compact presentation of the existing MUI input contract. */
export function CompactPropertyField({ label, displayPrecision, displayRounding = "nearest", scrubLabel, labelTitle, ...props }: CompactPropertyFieldProps): React.JSX.Element {
  const generatedId = useId();
  const id = props.id ?? generatedId;
  const [focused, setFocused] = useState(false);
  const numericValue = typeof props.value === "string" || typeof props.value === "number"
    ? Number(props.value) : NaN;
  const displayValue = !focused && displayPrecision !== undefined &&
    props.value !== "" && Number.isFinite(numericValue)
    ? (displayRounding === "up" ? roundUpEditorNumber(numericValue, displayPrecision) : numericValue).toFixed(displayPrecision) : props.value;
  const labelWidth = typeof label === "string" && label.length <= 2 ? "24px" : "42%";
  return (
    <Box data-editor-property-field="true" sx={{
      ...editorControlStyles.property,
      alignItems: props.multiline ? "flex-start" : "center",
      gridTemplateColumns: label != null ? `minmax(0, ${labelWidth}) minmax(0, 1fr)` : "minmax(0, 1fr)",
      minWidth: 0, width: props.fullWidth ? "100%" : undefined,
      flex: props.fullWidth ? "1 1 0" : undefined,
    }}>
      {label != null ? (
        <InputLabel
          htmlFor={id}
          onClick={scrubLabel ? (event) => event.preventDefault() : undefined}
          data-value-scrub-handle={scrubLabel ? "true" : undefined}
          title={labelTitle ?? (typeof label === "string" ? label : undefined)}
          error={props.error} disabled={props.disabled} sx={{
          ...editorControlStyles.propertyLabel,
          ...(scrubLabel ? {
            cursor: "ew-resize", touchAction: "none", userSelect: "none",
            textDecoration: "underline dotted", textUnderlineOffset: "3px",
          } : {}),
        }}>{label}</InputLabel>
      ) : null}
      <TextField {...props} id={id} label={undefined} variant="standard"
        value={displayValue}
        onFocus={(event) => { setFocused(true); props.onFocus?.(event); }}
        onBlur={(event) => { setFocused(false); props.onBlur?.(event); }}
        InputProps={{ ...props.InputProps, disableUnderline: true }}
        sx={[
          editorControlStyles.propertyInput,
          ...(Array.isArray(props.sx) ? props.sx : props.sx ? [props.sx] : []),
        ]}
      />
    </Box>
  );
}
