import { Box, Button, IconButton, Stack, Tooltip } from "@mui/material";
import { useRef, useState, type PointerEvent } from "react";
import type { GradientStop } from "../../models/design-primitives";
import { EditorCommandIcon } from "../components/EditorCommandButton";
import {
  AppearanceColorPicker, AppearanceValueField, paintColor, parseAppearancePercent, swatchPaint,
} from "./AppearanceColorPicker";
import { gradientColorAt, moveGradientStop, orderedGradientStops, type LinearGradientFill } from "./layer-appearance";

export function gradientPaint(stops: GradientStop[]): string {
  return `linear-gradient(to right, ${orderedGradientStops(stops).map(
    (stop) => `${paintColor(stop.color)} ${stop.positionPercent}%`,
  ).join(", ")})`;
}

export function GradientStopsEditor({
  fill,
  displayedFill,
  onPreview,
  onCommit,
  onCancel,
}: {
  fill: LinearGradientFill;
  displayedFill: LinearGradientFill;
  onPreview(stops: GradientStop[]): void;
  onCommit(stops: GradientStop[]): void;
  onCancel(): void;
}): React.JSX.Element {
  const [selected, setSelected] = useState(0);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    width: number;
    index: number;
    stops: GradientStop[];
  } | null>(null);
  const stops = orderedGradientStops(fill.stops);
  const displayed = orderedGradientStops(displayedFill.stops);
  const index = Math.min(selected, displayed.length - 1);
  const stop = displayed[index];

  function addStop(position: number) {
    if (stops.length >= 5) {
      return;
    }
    const nextStop = { positionPercent: position, color: gradientColorAt(stops, position) };
    const next = orderedGradientStops([...stops, nextStop]);
    setSelected(next.indexOf(nextStop));
    onCommit(next);
  }

  function addBetweenStops() {
    const positions = [0, ...stops.map((entry) => entry.positionPercent), 100];
    let bestGap = -1;
    let position = 50;
    for (let i = 1; i < positions.length; i += 1) {
      const gap = positions[i]! - positions[i - 1]!;
      if (gap > bestGap) {
        bestGap = gap;
        position = (positions[i]! + positions[i - 1]!) / 2;
      }
    }
    addStop(position);
  }

  function removeStop(stopIndex: number) {
    if (stops.length <= 2) {
      return;
    }
    setSelected(Math.min(stopIndex, stops.length - 2));
    onCommit(stops.filter((_, i) => i !== stopIndex));
  }

  function cancelDrag() {
    if (drag.current !== null) {
      setSelected(drag.current.index);
      drag.current = null;
      onCancel();
    }
  }

  function moveDrag(event: PointerEvent<HTMLElement>, commit: boolean) {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) {
      return;
    }
    const delta = event.clientX - active.startX;
    if (commit) {
      drag.current = null;
    }
    if (Math.abs(delta) < 1) {
      setSelected(active.index);
      onCancel();
      return;
    }
    const position = Math.max(0, Math.min(100, active.stops[active.index]!.positionPercent + delta / active.width * 100));
    const next = moveGradientStop(active.stops, active.index, position);
    setSelected(next.index);
    if (commit) {
      onCommit(next.stops);
    } else {
      onPreview(next.stops);
    }
  }

  if (stop === undefined) {
    return <Button size="small" onClick={() => onCommit([
      { positionPercent: 0, color: { red: 0, green: 0, blue: 0, alpha: 1 } },
      { positionPercent: 100, color: { red: 1, green: 1, blue: 1, alpha: 1 } },
    ])}>Restore gradient stops</Button>;
  }

  return (
    <Stack spacing={0.75} sx={{ pt: 0.75 }}>
      <Box
        role="group"
        aria-label="Gradient stops"
        data-gradient-stop-strip="true"
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current !== null || !(event.target instanceof Element)) {
            return;
          }
          const bounds = event.currentTarget.getBoundingClientRect();
          const handle = event.target.closest<HTMLElement>("[data-gradient-stop-index]");
          if (handle === null) {
            addStop(Math.round(Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)) * 100));
            return;
          }
          const stopIndex = Number(handle.dataset.gradientStopIndex);
          handle.focus();
          setSelected(stopIndex);
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointerId: event.pointerId, startX: event.clientX, width: bounds.width, index: stopIndex, stops };
        }}
        onPointerMove={(event) => moveDrag(event, false)}
        onPointerUp={(event) => moveDrag(event, true)}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={cancelDrag}
        onKeyDown={(event) => {
          if (event.key === "Escape" && drag.current !== null) {
            event.stopPropagation();
            cancelDrag();
          }
        }}
        sx={{
          position: "relative", height: 22, mx: 0.75, mb: 1.5, borderRadius: 0.5,
          border: "1px solid", borderColor: "divider", touchAction: "none", cursor: "crosshair",
          ...swatchPaint(gradientPaint(displayed)),
        }}
      >
        {displayed.map((entry, placement) => (
          <Box
            key={placement}
            component="button"
            type="button"
            data-gradient-stop-index={placement}
            aria-label={`Gradient stop ${placement + 1}, ${Math.round(entry.positionPercent)}%`}
            aria-pressed={placement === index}
            title={`${Math.round(entry.positionPercent)}%`}
            onFocus={() => { if (drag.current === null) setSelected(placement); }}
            onClick={() => setSelected(placement)}
            onKeyDown={(event) => {
              if (event.key === "Delete" || event.key === "Backspace") {
                event.preventDefault();
                event.stopPropagation();
                removeStop(placement);
              }
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                const increment = event.shiftKey ? 10 : 1;
                const position = entry.positionPercent + (event.key === "ArrowLeft" ? -increment : increment);
                const next = moveGradientStop(stops, placement, Math.max(0, Math.min(100, position)));
                setSelected(next.index);
                onCommit(next.stops);
              }
            }}
            sx={{
              position: "absolute", left: `${entry.positionPercent}%`, top: 16,
              transform: "translateX(-50%)", width: 14, height: 15, p: 0,
              border: placement === index ? "2px solid #4f46c4" : "1px solid #697386",
              borderRadius: 0.5, boxShadow: "0 0 0 1px white", cursor: "ew-resize",
              zIndex: placement === index ? 1 : 0,
              ...swatchPaint(`linear-gradient(${paintColor(entry.color)}, ${paintColor(entry.color)})`),
            }}
          />
        ))}
      </Box>
      <Stack direction="row" spacing={0.5} alignItems="center">
        <AppearanceValueField
          key={`position-${index}`}
          label="Position (%)" value={String(Number(stop.positionPercent.toFixed(2)))} type="number"
          parse={parseAppearancePercent}
          onPreview={() => {}}
          onCommit={(value) => {
            const next = moveGradientStop(stops, index, Number(value));
            setSelected(next.index);
            onCommit(next.stops);
          }}
          onCancel={onCancel}
        />
        <Tooltip title={stops.length >= 5 ? "Gradients support up to five stops" : "Add stop"}>
          <span>
            <IconButton size="small" aria-label="Add gradient stop" disabled={stops.length >= 5} onClick={addBetweenStops}>
              <EditorCommandIcon name="add" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={stops.length <= 2 ? "A gradient needs two stops" : "Remove selected stop"}>
          <span>
            <IconButton size="small" aria-label="Remove gradient stop" disabled={stops.length <= 2} onClick={() => removeStop(index)}>
              <EditorCommandIcon name="minus" />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
      <AppearanceColorPicker
        key={index}
        color={stop.color}
        label={`Stop ${index + 1} color`}
        onPreview={(color) => onPreview(stops.map((entry, i) => i === index ? { ...entry, color } : entry))}
        onCommit={(color) => onCommit(stops.map((entry, i) => i === index ? { ...entry, color } : entry))}
        onCancel={onCancel}
      />
    </Stack>
  );
}
