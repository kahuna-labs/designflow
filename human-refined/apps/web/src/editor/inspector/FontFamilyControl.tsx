import { useMemo, useState } from "react";
import { Autocomplete, Box, Button, Checkbox, FormControlLabel, Stack, TextField, Typography, createFilterOptions } from "@mui/material";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { TextLayerStyle } from "../../models/design-primitives";
import { importLocalFont, installGoogleFamily, loadGoogleCatalog, loadGoogleFontPreview, loadInstalledFonts, localFontResourceUrl, syncGoogleCatalog } from "../../data/api/font-library-interface";
import { normalizedFontFamily, type InstalledFontFamily } from "../../../../../packages/design-core/typography/font-catalog";
import { textFontWeight } from "../../../../../packages/design-core/typography/text-style";

interface Choice {
  name: string;
  installed?: InstalledFontFamily;
  googleId?: string;
  fallback?: TextLayerStyle["family"];
}
const fallbacks: Choice[] = [
  { name: "Liberation Sans", fallback: "sans-serif" },
  { name: "Liberation Serif", fallback: "serif" },
  { name: "Liberation Mono", fallback: "monospace" },
];
const filter = createFilterOptions<Choice>({ limit: 60, stringify: (item) => `${item.name} ${item.googleId ?? ""}` });

export function FontFamilyControl({ style, disabled, onChange }: {
  style: TextLayerStyle;
  disabled?: boolean;
  onChange: (patch: Partial<TextLayerStyle>) => void;
}): React.JSX.Element {
  const queryClient = useQueryClient();
  const installed = useQuery({ queryKey: ["installed-fonts"], queryFn: loadInstalledFonts, staleTime: Infinity });
  const catalog = useQuery({ queryKey: ["google-font-catalog"], queryFn: loadGoogleCatalog, staleTime: Infinity });
  const [preview, setPreview] = useState<{ name: string; family: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const options = useMemo(() => {
    const choices = new Map<string, Choice>();
    for (const entry of catalog.data?.families ?? []) choices.set(entry.id, { name: entry.name, googleId: entry.id });
    for (const entry of installed.data ?? []) choices.set(normalizedFontFamily(entry.name), { name: entry.name, installed: entry });
    for (const entry of fallbacks) choices.set(normalizedFontFamily(entry.name), entry);
    return choices;
  }, [catalog.data, installed.data]);
  const choice = useMemo(() => style.fontFamily
    ? options.get(normalizedFontFamily(style.fontFamily)) ?? { name: style.fontFamily }
    : fallbacks.find((entry) => entry.fallback === style.family)!, [options, style.family, style.fontFamily]);
  const missing = style.fontFamily && !choice.installed && !choice.fallback;
  const weight = textFontWeight(style);
  const matchingFaces = choice.installed?.faces.filter((face) => face.italic === style.italic) ?? [];
  const faces = matchingFaces.length ? matchingFaces : choice.installed?.faces ?? [];
  const weights = new Set<number>([weight]);
  for (const face of faces) {
    weights.add(face.weight);
    const axis = face.axes.wght;
    if (axis) {
      weights.add(axis.min); weights.add(axis.max);
      for (let value = 100; value <= 900; value += 100) if (value >= axis.min && value <= axis.max) weights.add(value);
    }
  }
  if (!faces.length) { weights.add(400); weights.add(700); }
  const axes = faces.find((face) => face.weight === weight || face.axes.wght !== undefined)?.axes ?? {};
  const variableWeight = axes.wght;
  const features = [...new Set(faces.flatMap((face) => face.features))].sort();

  function applyFamily(font: InstalledFontFamily): void {
    onChange({ fontFamily: font.name, fontAxes: undefined, fontFeatures: undefined });
  }

  async function run(operation: () => Promise<void>): Promise<void> {
    setBusy(true); setError(undefined);
    try { await operation(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }

  async function previewFont(item: Choice): Promise<void> {
    if (!item.googleId) return;
    setError(undefined);
    try {
      setPreview({ name: item.name, family: await loadGoogleFontPreview(item.googleId) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  async function applyInstalledFont(getFont: () => Promise<InstalledFontFamily>): Promise<void> {
    const font = await getFont();
    queryClient.setQueryData<InstalledFontFamily[]>(["installed-fonts"], (current) => [...(current ?? []).filter((item) => item.id !== font.id), font]);
    applyFamily(font);
  }

  return (
    <Stack spacing={0.75}>
      <Autocomplete
        size="small" slotProps={{ popper: { className: "canvas-text-inspector-menu" } }} options={[...options.values()]} value={choice} filterOptions={filter}
        isOptionEqualToValue={(left, right) => normalizedFontFamily(left.name) === normalizedFontFamily(right.name)}
        getOptionLabel={(item) => item.name} disabled={disabled || busy}
        onChange={(_, item) => {
          if (!item) return;
          if (item.fallback) onChange({ family: item.fallback, fontFamily: item.name, fontAxes: undefined, fontFeatures: undefined });
          else if (item.installed) applyFamily(item.installed);
          else if (item.googleId) void run(() => applyInstalledFont(() => installGoogleFamily(item.googleId!)));
        }}
        renderInput={(props) => <TextField {...props} label="Font family" />}
        renderOption={({ key, ...props }, item) => <li {...props} key={key}>
          <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ width: "100%" }}>
            <span style={{ fontFamily: item.installed ? item.name : preview?.name === item.name ? preview.family : undefined }}>{item.name}</span>
            {item.googleId ? <Button size="small"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                void previewFont(item);
              }}
              onClick={(event) => {
                event.stopPropagation();
                if (event.detail === 0) void previewFont(item);
              }}
            >Preview</Button> : <Typography variant="caption" color="text.secondary">Installed</Typography>}
          </Stack>
        </li>}
      />
      {preview && <Typography sx={{ fontFamily: preview.family }}>{preview.name} · The quick brown fox</Typography>}
      {missing && <Stack direction="row" spacing={0.75} alignItems="center">
        <Typography variant="caption" color="warning.main">{style.fontFamily} is missing.</Typography>
        {choice.googleId && <Button size="small" disabled={disabled || busy}
          onClick={() => void run(() => applyInstalledFont(() => installGoogleFamily(choice.googleId!)))}>Install</Button>}
      </Stack>}
      <Autocomplete size="small" freeSolo={variableWeight !== undefined}
        slotProps={{ popper: { className: "canvas-text-inspector-menu" } }}
        options={[...weights].sort((a, b) => a - b)} value={weight} disabled={disabled || busy}
        getOptionLabel={String} renderInput={(props) => <TextField {...props} label="Font weight" />}
        onChange={(_, value) => {
          if (value === null || typeof value === "string" && value.trim() === "") return;
          const weight = Number(value);
          if (!Number.isFinite(weight) || (variableWeight && (weight < variableWeight.min || weight > variableWeight.max))) return;
          const fontAxes = style.fontAxes ? { ...style.fontAxes } : undefined;
          if (fontAxes) delete fontAxes.wght;
          onChange({ fontWeight: weight, weight: weight >= 600 ? "bold" : "regular", fontAxes });
        }}
        renderOption={({ key, ...props }, value) => <li {...props} key={key} style={{ fontFamily: style.fontFamily, fontWeight: value }}>{value} · Aa</li>}
      />
      <Stack direction="row" spacing={0.75}>
        <Button size="small" component="label" disabled={disabled || busy}>Import font
          <input hidden type="file" accept=".ttf,.otf,.woff2" onChange={(event) => {
            const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
            if (file) void run(() => applyInstalledFont(() => importLocalFont(file)));
          }} />
        </Button>
        <Button size="small" disabled={busy} onClick={() => void run(async () => {
          queryClient.setQueryData(["google-font-catalog"], await syncGoogleCatalog());
        })}>Sync Google Fonts</Button>
        {choice.installed?.hasLicense && <Button component="a" size="small" target="_blank" rel="noreferrer"
          href={localFontResourceUrl(choice.installed, "license")}>License</Button>}
      </Stack>
      {busy && <Typography variant="caption" role="status">Loading fonts…</Typography>}
      {error && <Typography variant="caption" color="error" role="alert">{error}</Typography>}
      {(Object.keys(axes).some((tag) => tag !== "wght") || features.length > 0) && (
        <Box component="details" sx={{ fontSize: 12 }}>
          <summary>Font variations and features</summary>
          <Stack spacing={0.5}>
            {Object.entries(axes).filter(([tag]) => tag !== "wght").map(([tag, axis]) => (
              <TextField key={`${choice.name}:${tag}`} size="small" type="number" label={axis.name}
                defaultValue={style.fontAxes?.[tag] ?? axis.default} disabled={disabled}
                inputProps={{ min: axis.min, max: axis.max, step: "any" }}
                onBlur={(event) => {
                  const value = Number(event.currentTarget.value);
                  if (Number.isFinite(value)) onChange({ fontAxes: { ...style.fontAxes, [tag]: Math.max(axis.min, Math.min(axis.max, value)) } });
                }} />
            ))}
            {features.map((tag) => <FormControlLabel key={tag} label={tag} control={<Checkbox size="small" disabled={disabled}
              checked={style.fontFeatures?.[tag] ?? ["kern", "liga", "clig", "calt"].includes(tag)}
              onChange={(event) => onChange({ fontFeatures: { ...style.fontFeatures, [tag]: event.target.checked } })} />} />)}
          </Stack>
        </Box>
      )}
    </Stack>
  );
}
