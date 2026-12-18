import { Box, Checkbox, FormControlLabel, Stack } from "@mui/material";
import { useEffect, useState, type ReactNode } from "react";
import type { AuthoredDesignLayerRecord } from "../../models/authored-design";
import type { CornerRadii } from "../../../../../packages/design-core/types/layer-compatibility.js";
import { CompactPropertyField } from "../components/CompactPropertyField";
import { supportsCornerRadius, type LayerAppearancePatch } from "./layer-appearance";

function RadiusInput({ label, title, value, disabled, preview, commit }: {
  label: string; title: string; value: number; disabled: boolean; preview(value: number | null): void; commit(value: number): void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const valid = draft.trim() !== "" && Number.isFinite(Number(draft)) && Number(draft) >= 0;
  return <CompactPropertyField label={label} labelTitle={title} type="number" fullWidth value={draft} displayPrecision={2}
    disabled={disabled} error={!valid} inputProps={{ min: 0, step: 0.1, "aria-label": title }}
    onChange={event => { const text = event.target.value; setDraft(text); preview(text.trim() !== "" && Number.isFinite(Number(text)) && Number(text) >= 0 ? Number(text) : null); }}
    onBlur={() => { preview(null); if (valid && Number(draft) !== value) commit(Number(draft)); else setDraft(String(value)); }}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.querySelector("input")?.blur(); if (event.key === "Escape") { event.stopPropagation(); setDraft(String(value)); preview(null); } }} />;
}

export function CornerRadiusControls({ layer, disabledReason, preview, commit, uniformControl }: {
  layer: AuthoredDesignLayerRecord; disabledReason?: string;
  preview(patch: LayerAppearancePatch | null): void; commit(patch: LayerAppearancePatch): void;
  uniformControl?: ReactNode;
}) {
  if (!supportsCornerRadius(layer)) return null;
  const radius = layer.kind === "rectangle" ? layer.appearance.cornerRadius ?? 0 : (layer as Extract<AuthoredDesignLayerRecord, { kind: "frame" | "component-definition" }>).cornerRadius;
  const independent = layer.kind === "rectangle" ? layer.appearance.cornerRadii : (layer as Extract<AuthoredDesignLayerRecord, { kind: "frame" | "component-definition" }>).cornerRadii;
  const all = (value: number): CornerRadii => ({ topLeft: value, topRight: value, bottomRight: value, bottomLeft: value });
  const uniform = (value: number): LayerAppearancePatch => ({ cornerRadius: value, ...(independent ? { cornerRadii: all(value) } : {}) });
  return <Stack spacing={0.5}>
    {!independent && uniformControl != null ? uniformControl : <RadiusInput label="Radius" title="Corner radius" value={radius} disabled={disabledReason !== undefined}
      preview={value => preview(value === null ? null : uniform(value))} commit={value => commit(uniform(value))} />}
    <FormControlLabel label="Independent corners" control={<Checkbox checked={independent !== undefined} disabled={disabledReason !== undefined}
      onChange={(_event, checked) => commit({ cornerRadii: checked ? all(radius) : null, ...(checked || independent === undefined ? {} : { cornerRadius: independent.topLeft }) })} />} />
    {independent ? <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 1 }}>
      {([ ["topLeft", "TL", "Top left"], ["topRight", "TR", "Top right"], ["bottomLeft", "BL", "Bottom left"], ["bottomRight", "BR", "Bottom right"] ] as const).map(([key, label, title]) =>
        <RadiusInput key={key} label={label} title={`${title} corner radius`} value={independent[key]} disabled={disabledReason !== undefined}
          preview={value => preview(value === null ? null : { cornerRadii: { ...independent, [key]: value } })}
          commit={value => commit({ cornerRadii: { ...independent, [key]: value } })} />)}
    </Box> : null}
  </Stack>;
}
