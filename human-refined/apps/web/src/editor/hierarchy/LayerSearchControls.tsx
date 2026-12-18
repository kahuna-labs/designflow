import { IconButton, InputAdornment, Menu, MenuItem, Select, Stack, Tooltip, Typography } from "@mui/material";
import { useState } from "react";
import { CompactPropertyField } from "../components/CompactPropertyField";
import type { LayerFilter } from "./layer-tree-projection";
import { EditorCommandIcon } from "../components/EditorCommandButton";

export function LayerSearchControls({ value, onChange, matches }: { value: LayerFilter; onChange(value: LayerFilter): void; matches: number }): React.JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return <Stack spacing={0.5} sx={{ px: 0.75, py: 0.5, position: "sticky", top: 0, zIndex: 2, bgcolor: "background.paper", borderBottom: "1px solid", borderColor: "divider" }}>
    <CompactPropertyField fullWidth placeholder="Search layers" value={value.query} onChange={(event) => onChange({ ...value, query: event.target.value })}
      inputProps={{ "aria-label": "Search layers" }} InputProps={{ startAdornment: <InputAdornment position="start"><EditorCommandIcon name="search" /></InputAdornment>,
        endAdornment: <InputAdornment position="end">
          {value.query && <Tooltip title="Clear search"><IconButton size="small" aria-label="Clear layer search" onClick={() => onChange({ ...value, query: "" })}><EditorCommandIcon name="close" /></IconButton></Tooltip>}
          <Tooltip title="Filter layers"><IconButton size="small" aria-label="Filter layers" aria-haspopup="menu" aria-expanded={anchor !== null} onClick={(event) => setAnchor(event.currentTarget)}>
            <EditorCommandIcon name="filter" />
          </IconButton></Tooltip>
        </InputAdornment> }} />
    {(value.query || value.type !== "all" || value.visibility !== "all" || value.locking !== "all") && <Typography variant="caption" color="text.secondary">{matches.toLocaleString()} matching layers</Typography>}
    <Menu open={anchor !== null} anchorEl={anchor} onClose={() => setAnchor(null)}>
      <Stack spacing={1} sx={{ p: 1, width: 190 }}>
        {([
          ["type", "Layer type", ["all", "frame", "section", "group", "rectangle", "ellipse", "polygon", "line", "vector-path", "text", "image", "boolean", "mask-group", "component-definition", "component-instance"]],
          ["visibility", "Visibility", ["all", "visible", "hidden"]], ["locking", "Locking", ["all", "locked", "unlocked"]],
        ] as const).map(([key, label, choices]) => <Stack key={key} spacing={0.25}><Typography variant="caption">{label}</Typography>
          <Select size="small" value={value[key]} inputProps={{ "aria-label": label }} onChange={(event) => onChange({ ...value, [key]: event.target.value })}>
            {choices.map((choice) => <MenuItem key={choice} value={choice}>{choice === "all" ? "All" : choice.replaceAll("-", " ")}</MenuItem>)}
          </Select>
        </Stack>)}
      </Stack>
    </Menu>
  </Stack>;
}
