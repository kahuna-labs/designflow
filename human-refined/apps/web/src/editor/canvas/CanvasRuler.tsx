import { Box, Typography } from "@mui/material";
import type { PointerEvent } from "react";
import { editorDesignTokens as ui } from "../../theme/editor-design-tokens";
import { canvasRulerFontSize, canvasRulerSize, type CanvasRulerTick } from "./canvas-ruler-ticks";

/** Screen-space editor overlay; never placed inside the zoomed scene. */
export function CanvasRuler({ axis, ticks, onPointerDown }: {
  axis: "horizontal" | "vertical";
  ticks: readonly CanvasRulerTick[];
  onPointerDown(event: PointerEvent<HTMLDivElement>): void;
}) {
  const horizontal = axis === "horizontal";
  return <Box data-ruler-axis={axis} aria-label={horizontal ? "Horizontal ruler" : "Vertical ruler"}
    onPointerDown={onPointerDown} sx={{
      position: "absolute", zIndex: 2, bgcolor: "background.paper", borderColor: "divider",
      cursor: "crosshair", userSelect: "none", overflow: "hidden",
      ...(horizontal
        ? { top: 0, left: canvasRulerSize, right: 0, height: canvasRulerSize, borderBottom: "1px solid", borderBottomColor: "divider" }
        : { top: canvasRulerSize, bottom: 0, left: 0, width: canvasRulerSize, borderRight: "1px solid", borderRightColor: "divider" }),
    }}>
    {ticks.map(tick => {
      const position = tick.screenPosition - canvasRulerSize;
      return <Box component="span" key={tick.designCoordinate} data-ruler-coordinate={tick.designCoordinate}
        data-ruler-tick={tick.major ? "major" : "minor"} sx={{ pointerEvents: "none" }}>
        <Box sx={{ position: "absolute", bgcolor: tick.major ? ui.color.secondary : ui.color.borderHover,
          ...(horizontal ? { left: position, bottom: 0, width: "1px", height: tick.major ? 6 : 3 }
            : { top: position, right: 0, height: "1px", width: tick.major ? 6 : 3 }),
        }} />
        {tick.label ? <Typography component="span" sx={{
          position: "absolute", width: tick.labelWidth, height: 13, fontFamily: ui.fontFamily,
          fontSize: `${canvasRulerFontSize}px`, fontWeight: ui.weight.medium, lineHeight: "13px",
          fontVariantNumeric: "tabular-nums", textAlign: "center", whiteSpace: "nowrap", color: "text.secondary",
          ...(horizontal ? { left: position - tick.labelWidth / 2, top: 1 }
            : { left: 1, top: position + tick.labelWidth / 2, transform: "rotate(-90deg)", transformOrigin: "top left" }),
        }}>{tick.label}</Typography> : null}
      </Box>;
    })}
  </Box>;
}
