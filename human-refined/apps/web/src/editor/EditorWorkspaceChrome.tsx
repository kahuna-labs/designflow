import { EditorCommandButton as Button } from "./components/EditorCommandButton";
import { useEffect, useState, type ReactNode } from "react";
import {
  Box, Divider, IconButton, Menu, MenuItem, Popover, Stack, Tooltip, Typography,
} from "@mui/material";
import type { CanvasDrawingTool } from "../models/design-primitives";
import { EditorDropdownIcon } from "../components/EditorUiIcon";
import { editorChromeStyles, editorControlStyles } from "../theme/editor-control-styles";

export function EditorWorkspaceHeader({
  documentName, saveStatus, backControl, saveControls, zoomControls,
  presentControls, headerActions, viewControls, editingActions,
}: {
  documentName: string;
  saveStatus: ReactNode;
  backControl: ReactNode;
  saveControls: ReactNode;
  zoomControls: ReactNode;
  presentControls: ReactNode;
  headerActions?: ReactNode;
  viewControls: ReactNode;
  editingActions: ReactNode;
}): React.JSX.Element {
  const [viewAnchor, setViewAnchor] = useState<HTMLElement | null>(null);
  const [actionsAnchor, setActionsAnchor] = useState<HTMLElement | null>(null);
  const hasEditingActions = editingActions != null;

  useEffect(() => {
    if (!hasEditingActions) setActionsAnchor(null);
  }, [hasEditingActions]);

  return (
    <Box component="header" data-editor-header="true" sx={editorChromeStyles.header}>
      <Stack direction="row" alignItems="center" spacing={0.5} sx={editorChromeStyles.headerRow}>
        {backControl}
        <Box sx={{ minWidth: 0, maxWidth: 220, mr: 1 }}>
          <Typography variant="body2" fontWeight={600} noWrap title={documentName}>{documentName}</Typography>
          {saveStatus}
        </Box>
        <Stack direction="row" alignItems="center" spacing={0.25} aria-label="Document actions" role="group">
          {saveControls}
        </Stack>
        <Button size="small" aria-label="View" aria-haspopup="dialog" aria-expanded={viewAnchor !== null}
          aria-controls={viewAnchor === null ? undefined : "editor-view-menu"}
          onClick={(event) => setViewAnchor(event.currentTarget)}>View</Button>
        {hasEditingActions && <Button size="small" aria-label="Actions" aria-haspopup="dialog" aria-expanded={actionsAnchor !== null}
          aria-controls={actionsAnchor === null ? undefined : "editor-actions-menu"}
          onClick={(event) => setActionsAnchor(event.currentTarget)}>Actions</Button>}
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" alignItems="center" spacing={0.25} sx={{ ml: "auto !important", flexWrap: "wrap" }}>
          <Stack direction="row" alignItems="center" role="group" aria-label="Zoom controls">
            {zoomControls}
          </Stack>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.75 }} />
          {presentControls}
          {headerActions}
        </Stack>
      </Stack>
      <Popover id="editor-view-menu" open={viewAnchor !== null} anchorEl={viewAnchor}
        onClose={() => setViewAnchor(null)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }}>
        <Stack role="dialog" aria-label="Canvas view controls" direction="row" spacing={0.5} sx={{
          p: 1, width: 192, flexWrap: "wrap", rowGap: 0.5,
          "& [data-editor-property-field]": { flexBasis: "100%", mt: 0.5 },
        }}>
          {viewControls}
        </Stack>
      </Popover>
      <Popover id="editor-actions-menu" open={hasEditingActions && actionsAnchor !== null} anchorEl={actionsAnchor}
        onClose={() => setActionsAnchor(null)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }}>
        <Stack role="dialog" aria-label="Editing actions" direction="row" spacing={0.5} sx={{
          p: 1, width: 192, flexWrap: "wrap", rowGap: 0.5,
        }}>
          {editingActions}
        </Stack>
      </Popover>
    </Box>
  );
}

const shapeTools = ["rectangle", "ellipse", "polygon", "line"] as const;
type ShapeTool = typeof shapeTools[number];
function isShapeTool(tool: CanvasDrawingTool): tool is ShapeTool {
  return shapeTools.some((shape) => shape === tool);
}

export function EditorToolDock({ activeTool, onActivateTool, renderToolIcon, framePresets, contextualControls }: {
  activeTool: CanvasDrawingTool;
  onActivateTool(tool: CanvasDrawingTool): void;
  renderToolIcon(tool: CanvasDrawingTool): ReactNode;
  framePresets: ReactNode;
  contextualControls: ReactNode;
}): React.JSX.Element {
  const [shapeAnchor, setShapeAnchor] = useState<HTMLElement | null>(null);
  const [frameAnchor, setFrameAnchor] = useState<HTMLElement | null>(null);
  const [lastShape, setLastShape] = useState<ShapeTool>("rectangle");
  const shapeTool = isShapeTool(activeTool) ? activeTool : lastShape;
  useEffect(() => {
    if (isShapeTool(activeTool)) setLastShape(activeTool);
  }, [activeTool]);

  const toolButton = (tool: CanvasDrawingTool, label: string = tool): ReactNode => {
    const active = label === "Shape" ? isShapeTool(activeTool) : activeTool === tool;
    const title = label === "Shape"
      ? `Shape: ${tool[0]!.toUpperCase() + tool.slice(1)}`
      : label[0]!.toUpperCase() + label.slice(1);
    return (
      <Tooltip key={label} title={title}>
        <IconButton aria-label={label} aria-pressed={active} onClick={() => {
          if (isShapeTool(tool)) setLastShape(tool);
          onActivateTool(tool);
        }} size="small" sx={{
          ...editorControlStyles.tool,
        }}>{renderToolIcon(tool)}</IconButton>
      </Tooltip>
    );
  };

  return (
    <Box data-editor-tool-dock="true" sx={{
      position: "absolute", bottom: 28, left: "50%", transform: "translateX(-50%)",
      zIndex: 4, maxWidth: "calc(100% - 24px)",
    }}>
      {framePresets || contextualControls ? (
        <Stack direction="row" alignItems="center" spacing={0.5} sx={editorChromeStyles.contextualDock}>
          {framePresets}
          {contextualControls}
        </Stack>
      ) : null}
      <Stack direction="row" alignItems="center" spacing={0.5} role="toolbar" aria-label="Drawing tools" sx={editorChromeStyles.dock}>
        {toolButton("select")}
        {toolButton("hand")}
        <Divider orientation="vertical" flexItem sx={{ mx: 0.25 }} />
        <Stack direction="row" alignItems="center" spacing={0}>
          {toolButton(activeTool === "section" ? "section" : "frame")}
          <Tooltip title="Choose frame or section"><IconButton size="small" aria-label="Choose frame or section" aria-haspopup="menu" aria-expanded={frameAnchor !== null}
            onClick={(event) => setFrameAnchor(event.currentTarget)} sx={editorControlStyles.dropdown}><EditorDropdownIcon /></IconButton></Tooltip>
        </Stack>
        <Stack direction="row" alignItems="center" spacing={0}>
          {toolButton(shapeTool, "Shape")}
          <Tooltip title="Choose shape"><IconButton size="small" aria-label="Choose shape" aria-haspopup="menu"
            aria-expanded={shapeAnchor !== null} aria-controls={shapeAnchor === null ? undefined : "editor-shape-menu"}
            onClick={(event) => setShapeAnchor(event.currentTarget)} sx={editorControlStyles.dropdown}><EditorDropdownIcon /></IconButton></Tooltip>
        </Stack>
        {toolButton("pen")}
        {toolButton("text")}
        {toolButton("image")}
      </Stack>
      <Menu id="editor-shape-menu" open={shapeAnchor !== null} anchorEl={shapeAnchor}
        onClose={() => setShapeAnchor(null)} anchorOrigin={{ vertical: "top", horizontal: "center" }}
        transformOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {shapeTools.map((tool) => (
          <MenuItem key={tool} aria-label={tool} selected={activeTool === tool} onClick={() => {
            setLastShape(tool);
            onActivateTool(tool);
            setShapeAnchor(null);
          }} sx={editorControlStyles.menuItem}>{renderToolIcon(tool)}{tool[0]!.toUpperCase() + tool.slice(1)}</MenuItem>
        ))}
      </Menu>
      <Menu open={frameAnchor !== null} anchorEl={frameAnchor} onClose={() => setFrameAnchor(null)}
        anchorOrigin={{ vertical: "top", horizontal: "center" }} transformOrigin={{ vertical: "bottom", horizontal: "center" }}>
        {(["frame", "section"] as const).map((tool) => <MenuItem key={tool} selected={activeTool === tool}
          onClick={() => { onActivateTool(tool); setFrameAnchor(null); }} sx={editorControlStyles.menuItem}>
          {renderToolIcon(tool)}{tool === "frame" ? "Frame" : "Section"}{tool === "section" ? "  ⇧S" : ""}
        </MenuItem>)}
      </Menu>
    </Box>
  );
}
