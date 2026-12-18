import { Box, IconButton, Stack, Tooltip } from "@mui/material";
import { useRef } from "react";
import type { AutoLayoutFrameConfiguration, CrossAxisAlignment, MainAxisAlignment } from "../../models/design-primitives";
import { EditorUiIcon } from "../../components/EditorUiIcon";
import { editorControlStyles } from "../../theme/editor-control-styles";

const positions = ["start", "center", "end"] as const;
const horizontalLabels = ["left", "center", "right"];
const verticalLabels = ["top", "center", "bottom"];

export function AutoLayoutIcon({ vertical = false, between = false, add = false }: { vertical?: boolean; between?: boolean; add?: boolean }) {
  return <EditorUiIcon>
    <g transform={vertical ? "rotate(90 12 12)" : undefined}>
      {between ? <><path d="M4 4v16M20 4v16" /><rect x="6" y="8" width="4" height="8" rx="1" /><rect x="14" y="8" width="4" height="8" rx="1" /></> : <><rect x="3" y="7" width="5" height="10" rx="1" /><rect x="11" y="7" width="5" height="10" rx="1" /><path d="M19 12h3m-2-2 2 2-2 2" /></>}
    </g>
    {add ? <path d="M18 3v6m-3-3h6" /> : null}
  </EditorUiIcon>;
}

export function AutoLayoutAlignmentControls({ layout, disabledReason, onDirection, onAlignment }: {
  layout: AutoLayoutFrameConfiguration;
  disabledReason?: string;
  onDirection(direction: AutoLayoutFrameConfiguration["direction"]): void;
  onAlignment(main: MainAxisAlignment, cross: CrossAxisAlignment): void;
}) {
  const packedAlignment = useRef<Exclude<MainAxisAlignment, "space-between">>("start");
  if (layout.mainAxisAlignment !== "space-between") packedAlignment.current = layout.mainAxisAlignment;
  const between = layout.mainAxisAlignment === "space-between";
  const horizontal = layout.direction === "horizontal";
  const disabled = disabledReason !== undefined;
  return <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
    <Stack spacing={0.5}>
      <Stack direction="row" role="group" aria-label="Layout direction" spacing={0.25}>
        {(["horizontal", "vertical"] as const).map((direction) => <Tooltip key={direction} title={disabledReason ?? `${direction === "horizontal" ? "Horizontal" : "Vertical"} layout`}>
          <span><IconButton size="small" aria-label={`${direction === "horizontal" ? "Horizontal" : "Vertical"} layout`} aria-pressed={layout.direction === direction} disabled={disabled}
            onClick={() => onDirection(direction)} sx={editorControlStyles.command}>
            <AutoLayoutIcon vertical={direction === "vertical"} />
          </IconButton></span>
        </Tooltip>)}
      </Stack>
      <Tooltip title={disabledReason ?? "Space between items"}>
        <span><IconButton size="small" aria-label="Space between items" aria-pressed={between} disabled={disabled}
          onClick={() => onAlignment(between ? packedAlignment.current : "space-between", layout.crossAxisAlignment)}
          sx={editorControlStyles.command}>
          <AutoLayoutIcon vertical={!horizontal} between />
        </IconButton></span>
      </Tooltip>
    </Stack>
    <Box role="group" aria-label="Content alignment" sx={{ display: "grid", gridTemplateColumns: "repeat(3, 24px)", p: 0.25, border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
      {positions.flatMap((row, rowIndex) => positions.map((column, columnIndex) => {
        const main = horizontal ? column : row;
        const cross = horizontal ? row : column;
        const incompatible = between && main !== "center";
        const selected = cross === layout.crossAxisAlignment && (between ? main === "center" : main === layout.mainAxisAlignment);
        const label = between ? `Space between, align ${horizontal ? verticalLabels[rowIndex] : horizontalLabels[columnIndex]}` : `Align ${verticalLabels[rowIndex]} ${horizontalLabels[columnIndex]}`;
        return <Tooltip key={`${row}-${column}`} title={disabledReason ?? (incompatible ? "Space between controls main-axis alignment" : label)}>
          <span><IconButton aria-label={label} aria-pressed={selected} disabled={disabled || incompatible} size="small"
            onClick={() => onAlignment(between ? "space-between" : main, cross)}
            sx={{ width: 24, height: 24, borderRadius: 0.5, color: selected ? "primary.main" : "text.secondary", bgcolor: selected ? "action.selected" : undefined }}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
              <rect x={2 + columnIndex * 3} y={2 + rowIndex * 3} width={horizontal ? 4 : 2} height={horizontal ? 2 : 4} rx="0.6" />
            </svg>
          </IconButton></span>
        </Tooltip>;
      }))}
    </Box>
  </Stack>;
}
