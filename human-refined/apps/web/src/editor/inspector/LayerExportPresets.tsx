import { Box, Button, Checkbox, FormControlLabel, IconButton, MenuItem, Select, Stack, Tooltip } from "@mui/material";
import { useEffect, useState } from "react";
import type { LayerExportPreset } from "../../../../../packages/design-core/types/layer-compatibility.js";
import { CompactPropertyField } from "../components/CompactPropertyField";
import { EditorCommandIcon } from "../components/EditorCommandButton";

function PresetInput({ value, label, numeric = false, disabled, commit }: {
  value: string | number; label: string; numeric?: boolean; disabled: boolean; commit(value: string): void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return <CompactPropertyField label={label} value={draft} type={numeric ? "number" : "text"} fullWidth disabled={disabled}
    inputProps={{ "aria-label": `Export ${label.toLowerCase()}`, ...(numeric ? { min: 0.01, step: 0.1 } : {}) }}
    onChange={event => setDraft(event.target.value)}
    onBlur={() => { if (draft !== String(value) && (!numeric || draft.trim() !== "" && Number.isFinite(Number(draft)) && Number(draft) > 0)) commit(draft); else setDraft(String(value)); }}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.querySelector("input")?.blur(); }} />;
}

export function LayerExportPresets({ presets, disabledReason, onChange, onExport }: {
  presets: readonly LayerExportPreset[]; disabledReason?: string;
  onChange(presets: LayerExportPreset[]): void; onExport(preset: LayerExportPreset): void;
}) {
  const disabled = disabledReason !== undefined;
  const change = (index: number, patch: Partial<LayerExportPreset>) => onChange(presets.map((preset, i) => i === index ? { ...preset, ...patch } : preset));
  return <Stack spacing={1}>
    {presets.map((preset, index) => <Box key={index} sx={{ borderBottom: "1px solid", borderColor: "divider", pb: 1 }}>
      <Stack direction="row" spacing={0.5} alignItems="center">
        <Select size="small" value={preset.format} disabled={disabled} inputProps={{ "aria-label": "Export preset format" }} onChange={event => change(index, { format: event.target.value as LayerExportPreset["format"] })}>
          {(["png", "jpg", "svg", "pdf"] as const).map(format => <MenuItem key={format} value={format}>{format === "jpg" ? "JPEG" : format.toUpperCase()}</MenuItem>)}
        </Select>
        <Select size="small" value={preset.constraint.type} disabled={disabled} inputProps={{ "aria-label": "Export preset sizing" }} onChange={event => change(index, { constraint: { ...preset.constraint, type: event.target.value as LayerExportPreset["constraint"]["type"] } })}>
          <MenuItem value="scale">Scale</MenuItem><MenuItem value="width">Width</MenuItem><MenuItem value="height">Height</MenuItem>
        </Select>
        <Tooltip title="Remove export preset"><span><IconButton aria-label="Remove export preset" disabled={disabled} onClick={() => onChange(presets.filter((_entry, i) => i !== index))}><EditorCommandIcon name="trash" /></IconButton></span></Tooltip>
      </Stack>
      <PresetInput label={preset.constraint.type === "scale" ? "Scale" : "Size"} numeric value={preset.constraint.value} disabled={disabled} commit={text => change(index, { constraint: { ...preset.constraint, value: Number(text) } })} />
      <PresetInput label="Suffix" value={preset.suffix} disabled={disabled} commit={suffix => change(index, { suffix })} />
      <FormControlLabel label="Contents only" control={<Checkbox checked={preset.contentsOnly} disabled={disabled} onChange={(_event, checked) => change(index, { contentsOnly: checked })} />} />
      <FormControlLabel label="Include bounds beyond frame" control={<Checkbox checked={preset.useAbsoluteBounds} disabled={disabled} onChange={(_event, checked) => change(index, { useAbsoluteBounds: checked })} />} />
      <Button variant="outlined" onClick={() => onExport(preset)}>Export {preset.format === "jpg" ? "JPEG" : preset.format.toUpperCase()}</Button>
    </Box>)}
    <Button disabled={disabled} onClick={() => onChange([...presets, { format: "png", constraint: { type: "scale", value: 1 }, suffix: "", contentsOnly: true, useAbsoluteBounds: false }])}>Add export preset</Button>
  </Stack>;
}
