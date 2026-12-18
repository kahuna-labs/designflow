import { Box, Slider, Stack, Typography } from "@mui/material";
import { useRef, useState, type PointerEvent } from "react";
import type { SrgbColor } from "../../models/design-primitives";
import { CompactPropertyField } from "../components/CompactPropertyField";
import { colorFromHex, colorToHex } from "./layer-appearance";

export function swatchPaint(paint: string) {
  return {
    backgroundImage: `${paint}, conic-gradient(#d7dbe2 25%, #f5f6f8 0 50%, #d7dbe2 0 75%, #f5f6f8 0)`,
    backgroundSize: "100% 100%, 8px 8px",
  };
}

export function paintColor(color: SrgbColor): string {
  return `rgba(${color.red * 255}, ${color.green * 255}, ${color.blue * 255}, ${color.alpha})`;
}

function toHsv(color: SrgbColor) {
  const { red, green, blue } = color;
  const value = Math.max(red, green, blue);
  const delta = value - Math.min(red, green, blue);
  if (delta === 0) {
    return { hue: 0, saturation: 0, value };
  }
  const sector = value === red ? (green - blue) / delta
    : value === green ? 2 + (blue - red) / delta
      : 4 + (red - green) / delta;
  return { hue: (sector * 60 + 360) % 360, saturation: delta / value, value };
}

function fromHsv(hue: number, saturation: number, value: number, alpha: number): SrgbColor {
  const chroma = value * saturation;
  const sector = (hue % 360) / 60;
  const half = chroma * (1 - Math.abs(sector % 2 - 1));
  const channels = [[chroma, half, 0], [half, chroma, 0], [0, chroma, half], [0, half, chroma], [half, 0, chroma], [chroma, 0, half]];
  const [red, green, blue] = channels[Math.floor(sector)]!;
  const offset = value - chroma;
  return { red: red! + offset, green: green! + offset, blue: blue! + offset, alpha };
}

const unit = (value: number) => Math.max(0, Math.min(1, value));

export function AppearanceValueField({
  label,
  shortLabel,
  value,
  type = "text",
  parse,
  onPreview,
  onCommit,
  onCancel,
}: {
  label: string;
  shortLabel?: string;
  value: string;
  type?: "number" | "text";
  parse(input: string): string | undefined;
  onPreview(value: string): void;
  onCommit(value: string): void;
  onCancel(): void;
}): React.JSX.Element {
  const [draft, setDraft] = useState<string>();
  const pending = useRef<string | undefined>(undefined);

  function finish() {
    if (pending.current === undefined) {
      return;
    }
    const candidate = parse(pending.current);
    pending.current = undefined;
    setDraft(undefined);
    if (candidate === undefined) {
      onCancel();
    } else {
      onCommit(candidate);
    }
  }

  return (
    <CompactPropertyField
      size="small"
      fullWidth
      type={type}
      label={shortLabel ?? label}
      inputProps={{ "aria-label": label, ...(type === "number" ? { step: "any" } : { spellCheck: false }) }}
      value={draft ?? value}
      error={draft !== undefined && parse(draft) === undefined}
      onChange={(event) => {
        const input = event.currentTarget.value;
        pending.current = input;
        setDraft(input);
        const candidate = parse(input);
        if (candidate !== undefined) {
          onPreview(candidate);
        }
      }}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish();
        } else if (event.key === "Escape" && pending.current !== undefined) {
          event.stopPropagation();
          pending.current = undefined;
          setDraft(undefined);
          onCancel();
        }
      }}
    />
  );
}

export function parseAppearancePercent(value: string): string | undefined {
  const number = Number(value);
  return value.trim() !== "" && Number.isFinite(number) && number >= 0 && number <= 100
    ? String(number) : undefined;
}

export function AppearanceColorPicker({
  color,
  label,
  onPreview,
  onCommit,
  onCancel,
}: {
  color: SrgbColor;
  label: string;
  onPreview(color: SrgbColor): void;
  onCommit(color: SrgbColor): void;
  onCancel(): void;
}): React.JSX.Element {
  const hsv = toHsv(color);
  const [rememberedHue, setRememberedHue] = useState(hsv.hue);
  const hue = hsv.saturation > 1e-6 ? hsv.hue : rememberedHue;
  const activePlane = useRef<number | null>(null);
  const activeSlider = useRef<"hue" | "alpha" | null>(null);

  function planeColor(event: PointerEvent<HTMLElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return fromHsv(hue, unit((event.clientX - rect.left) / rect.width),
      1 - unit((event.clientY - rect.top) / rect.height), color.alpha);
  }

  function cancelPlane() {
    if (activePlane.current !== null) {
      activePlane.current = null;
      onCancel();
    }
  }

  const hex = colorToHex(color);
  const rgba = (alpha: number) => paintColor({ ...color, alpha });
  const huePaint = "linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)";

  return (
    <Stack spacing={0.75} onKeyDown={(event) => {
      if (event.key === "Escape" && (activePlane.current !== null || activeSlider.current !== null)) {
        event.stopPropagation();
        activePlane.current = null;
        activeSlider.current = null;
        onCancel();
      }
    }}>
      <Box
        component="button"
        type="button"
        aria-label={`Choose ${label.toLowerCase()} saturation and brightness`}
        aria-description="Use the arrow keys to adjust saturation and brightness."
        onPointerDown={(event) => {
          if (event.button !== 0 || activePlane.current !== null) {
            return;
          }
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          activePlane.current = event.pointerId;
          onPreview(planeColor(event));
        }}
        onPointerMove={(event) => {
          if (activePlane.current === event.pointerId) {
            onPreview(planeColor(event));
          }
        }}
        onPointerUp={(event) => {
          if (activePlane.current === event.pointerId) {
            activePlane.current = null;
            onCommit(planeColor(event));
          }
        }}
        onPointerCancel={cancelPlane}
        onLostPointerCapture={cancelPlane}
        onKeyDown={(event) => {
          const movement = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
            event.key as "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown"
          ];
          if (movement !== undefined) {
            event.preventDefault();
            const step = event.shiftKey ? 0.1 : 0.01;
            onCommit(fromHsv(hue, unit(hsv.saturation + movement[0]! * step),
              unit(hsv.value + movement[1]! * step), color.alpha));
          }
        }}
        sx={{
          position: "relative",
          height: 110,
          width: "100%",
          border: 0,
          borderRadius: 1,
          cursor: "crosshair",
          touchAction: "none",
          background: `linear-gradient(to top, black, transparent), linear-gradient(to right, white, transparent), hsl(${hue} 100% 50%)`,
        }}
      >
        <Box component="span" sx={{
          position: "absolute", left: `${hsv.saturation * 100}%`, top: `${(1 - hsv.value) * 100}%`,
          width: 10, height: 10, transform: "translate(-50%, -50%)", borderRadius: "50%",
          border: "2px solid white", boxShadow: "0 0 0 1px #23262d", pointerEvents: "none",
        }} />
      </Box>
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="caption" sx={{ width: 38 }}>Hue</Typography>
        <Slider
          aria-label={`${label} hue`}
          size="small" min={0} max={359} step={1} track={false} value={Math.round(hue) % 360}
          onPointerDown={() => { activeSlider.current = "hue"; }}
          onPointerCancel={() => { activeSlider.current = null; onCancel(); }}
          onChange={(event, value) => {
            const next = Number(value);
            setRememberedHue(next);
            const nextColor = fromHsv(next, hsv.saturation, hsv.value, color.alpha);
            if (activeSlider.current === "hue") {
              onPreview(nextColor);
            } else if (event.type === "change" || event.type === "keydown") {
              onCommit(nextColor);
            }
          }}
          onChangeCommitted={(_, value) => {
            if (activeSlider.current === "hue") {
              activeSlider.current = null;
              onCommit(fromHsv(Number(value), hsv.saturation, hsv.value, color.alpha));
            }
          }}
          sx={{ "& .MuiSlider-rail": { height: 8, opacity: 1, background: huePaint } }}
        />
      </Stack>
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="caption" sx={{ width: 38 }}>Alpha</Typography>
        <Slider
          aria-label={`${label} alpha slider`}
          size="small" min={0} max={100} step={1} track={false} value={Math.round(color.alpha * 100)}
          onPointerDown={() => { activeSlider.current = "alpha"; }}
          onPointerCancel={() => { activeSlider.current = null; onCancel(); }}
          onChange={(event, value) => {
            const nextColor = { ...color, alpha: Number(value) / 100 };
            if (activeSlider.current === "alpha") {
              onPreview(nextColor);
            } else if (event.type === "change" || event.type === "keydown") {
              onCommit(nextColor);
            }
          }}
          onChangeCommitted={(_, value) => {
            if (activeSlider.current === "alpha") {
              activeSlider.current = null;
              onCommit({ ...color, alpha: Number(value) / 100 });
            }
          }}
          sx={{ "& .MuiSlider-rail": { height: 8, opacity: 1, ...swatchPaint(`linear-gradient(to right, ${rgba(0)}, ${rgba(1)})`) } }}
        />
      </Stack>
      <Box sx={{ display: "grid", gridTemplateColumns: "1.25fr 1fr", gap: 1 }}>
        <AppearanceValueField
          label={label}
          shortLabel="Hex"
          value={hex}
          parse={(input) => /^#?[0-9a-f]{6}$/i.test(input.trim()) ? `#${input.trim().replace(/^#/, "")}` : undefined}
          onPreview={(value) => onPreview(colorFromHex(value, color.alpha)!)}
          onCommit={(value) => onCommit(colorFromHex(value, color.alpha)!)}
          onCancel={onCancel}
        />
        <AppearanceValueField
          label="Alpha (%)" shortLabel="Alpha" type="number" value={String(Number((color.alpha * 100).toFixed(2)))}
          parse={parseAppearancePercent}
          onPreview={(value) => onPreview({ ...color, alpha: Number(value) / 100 })}
          onCommit={(value) => onCommit({ ...color, alpha: Number(value) / 100 })}
          onCancel={onCancel}
        />
      </Box>
    </Stack>
  );
}
