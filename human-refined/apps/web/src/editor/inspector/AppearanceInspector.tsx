import {
  Box, Button, ButtonBase, Checkbox, FormControlLabel, IconButton,
  Paper, Popper, Stack, Tooltip, Typography,
} from "@mui/material";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AuthoredDesignLayerRecord } from "../../models/authored-design";
import type { DesignRect, LayerFill, SrgbColor } from "../../models/design-primitives";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import { EditorCommandIcon } from "../components/EditorCommandButton";
import { AppearanceColorPicker, paintColor, swatchPaint } from "./AppearanceColorPicker";
import { gradientPaint, GradientStopsEditor } from "./GradientStopsEditor";
import {
  colorToHex, readLayerFill, readLayerShadow, readLayerStroke,
  type AppearanceColorTarget, type LayerAppearancePatch,
} from "./layer-appearance";

type Section = "fill" | "stroke" | "effects";

interface AppearanceInspectorProps {
  layer: AuthoredDesignLayerRecord;
  displayedLayer: AuthoredDesignLayerRecord;
  bounds: DesignRect;
  disabledReason?: string;
  section(key: string, label: string, content: ReactNode): ReactNode;
  numberField(field: string, label: string): ReactNode;
  preview(patch: LayerAppearancePatch | null): void;
  commit(patch: LayerAppearancePatch): void;
  changeColor(target: AppearanceColorTarget, color: SrgbColor, commit: boolean): void;
}

const defaultColor = { red: 0, green: 0, blue: 0, alpha: 1 };

function solidPaint(color: SrgbColor) {
  return `linear-gradient(${paintColor(color)}, ${paintColor(color)})`;
}

function enabledRow({
  label,
  value,
  paint,
  disabledReason,
  onOpen,
  onHide,
  onEditAxis,
  axisActive,
  expanded,
}: {
  label: string;
  value: string;
  paint: string;
  disabledReason?: string;
  onOpen(element: HTMLElement): void;
  onHide?: () => void;
  onEditAxis?: () => void;
  axisActive?: boolean;
  expanded: boolean;
}) {
  return (
    <Stack direction="row" spacing={0.25} alignItems="center">
      <ButtonBase
        aria-label={`Edit ${label.toLowerCase()}`}
        aria-expanded={expanded}
        aria-haspopup="dialog"
        disabled={disabledReason !== undefined}
        title={disabledReason}
        onClick={(event) => onOpen(event.currentTarget)}
        sx={{
          justifyContent: "space-between", flex: 1, minWidth: 0, py: 0.5, px: 0.5,
          borderRadius: 1, gap: 1, "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
        }}
      >
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
          <Box sx={{ width: 21, height: 17, flexShrink: 0, border: "1px solid", borderColor: "divider", borderRadius: 0.5, ...swatchPaint(paint) }} />
          <Typography variant="body2" noWrap>{label}</Typography>
        </Stack>
        <Typography variant="caption" color="text.secondary" noWrap>{value}</Typography>
      </ButtonBase>
      {onEditAxis === undefined ? null : (
        <Tooltip title={disabledReason ?? "Edit gradient on canvas"}>
          <span>
            <IconButton
              size="small"
              aria-label="Edit gradient on canvas"
              aria-pressed={axisActive === true}
              color={axisActive ? "primary" : "default"}
              disabled={disabledReason !== undefined}
              onClick={onEditAxis}
            >
              <EditorCommandIcon name="gradientAxis" />
            </IconButton>
          </span>
        </Tooltip>
      )}
      {onHide === undefined ? null : (
        <Tooltip title={disabledReason ?? `Hide ${label.toLowerCase()}`}>
          <span>
            <IconButton
              size="small"
              aria-label={`Hide ${label.toLowerCase()}`}
              disabled={disabledReason !== undefined}
              onClick={onHide}
            >
              <EditorCommandIcon name="eye" />
            </IconButton>
          </span>
        </Tooltip>
      )}
    </Stack>
  );
}

function addRow(label: string, disabledReason: string | undefined, onClick: () => void) {
  return (
    <Button
      size="small"
      disabled={disabledReason !== undefined}
      title={disabledReason}
      startIcon={<EditorCommandIcon name="add" />}
      onClick={onClick}
      sx={{ alignSelf: "flex-start", justifyContent: "flex-start" }}
    >
      {label}
    </Button>
  );
}

export function AppearanceInspector({
  layer, displayedLayer, bounds, disabledReason, section, numberField, preview, commit, changeColor,
}: AppearanceInspectorProps): React.JSX.Element {
  const [popover, setPopover] = useState<{ section: Section; anchor: HTMLElement } | null>(null);
  const [canvasEditing, setCanvasEditing] = useState(false);
  const paper = useRef<HTMLDivElement>(null);
  const fill = readLayerFill(layer);
  const shownFill = readLayerFill(displayedLayer);
  const stroke = readLayerStroke(layer);
  const shownStroke = readLayerStroke(displayedLayer) ?? stroke;
  const shadow = readLayerShadow(layer);
  const shownShadow = readLayerShadow(displayedLayer) ?? shadow;
  const textColor = displayedLayer.kind === "text" ? displayedLayer.style.color : undefined;
  const editing = popover?.section;
  const gradientEditing = (editing === "fill" || canvasEditing) && fill?.kind === "linear-gradient" && fill.enabled && disabledReason === undefined;
  const [focusOnOpen, setFocusOnOpen] = useState(false);

  useEffect(() => {
    if (!gradientEditing) {
      return;
    }
    const owner = document;
    function leaveCanvasOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !(event.target instanceof Element) ||
          event.target.closest("[data-designflow-canvas]") === null) {
        return;
      }
      queueMicrotask(() => {
        if (!event.defaultPrevented) {
          preview(null);
          setPopover(null);
          setCanvasEditing(false);
        }
      });
    }
    useEditorUiStore.setState({ gradientEditLayerId: layer.layerId });
    owner.addEventListener("keydown", leaveCanvasOnEscape);
    return () => {
      owner.removeEventListener("keydown", leaveCanvasOnEscape);
      if (useEditorUiStore.getState().gradientEditLayerId === layer.layerId) {
        useEditorUiStore.setState({ gradientEditLayerId: null });
      }
    };
  }, [gradientEditing, layer.layerId, preview]);

  useEffect(() => {
    if (popover === null) {
      return;
    }
    const owner = popover.anchor.ownerDocument;
    function closeOutside(event: PointerEvent) {
      if (!(event.target instanceof Node)) {
        return;
      }
      if (popover!.anchor.contains(event.target) || paper.current?.contains(event.target) ||
          (event.target instanceof Element && event.target.closest("[data-gradient-endpoint]") !== null)) {
        return;
      }
      const focused = owner.activeElement;
      if (focused instanceof HTMLElement && paper.current?.contains(focused)) {
        focused.blur();
      }
      preview(null);
      setPopover(null);
    }
    owner.addEventListener("pointerdown", closeOutside, true);
    return () => owner.removeEventListener("pointerdown", closeOutside, true);
  }, [popover, preview]);

  useEffect(() => {
    if (popover !== null && focusOnOpen) {
      paper.current?.focus({ preventScroll: true });
      setFocusOnOpen(false);
    }
  }, [popover, focusOnOpen]);

  function open(section: Section, anchor: HTMLElement) {
    setCanvasEditing(false);
    if (popover?.section === section) {
      preview(null);
      setPopover(null);
      return;
    }
    setFocusOnOpen(true);
    setPopover({ section, anchor });
  }

  function changeFillKind(kind: string) {
    if (kind === "none") {
      commit({ fill: null });
      setPopover(null);
      return;
    }
    if (kind === fill?.kind) {
      return;
    }
    const color = fill?.kind === "solid" ? fill.color : fill?.stops[0]?.color ?? defaultColor;
    const nextFill: LayerFill = kind === "linear-gradient"
      ? {
          kind: "linear-gradient", enabled: true, angleDegrees: 0,
          start: { x: bounds.x, y: bounds.y + bounds.height / 2 },
          end: { x: bounds.x + Math.max(1, bounds.width), y: bounds.y + bounds.height / 2 },
          stops: [
            { positionPercent: 0, color },
            { positionPercent: 100, color: fill === null ? { red: 1, green: 1, blue: 1, alpha: 1 } : { ...color, alpha: 0 } },
          ],
        }
      : { kind: "solid", enabled: true, color };
    commit({ fill: nextFill });
  }

  function renderColor(color: SrgbColor, label: string, target: AppearanceColorTarget) {
    return <AppearanceColorPicker
      color={color}
      label={label}
      onPreview={(value) => changeColor(target, value, false)}
      onCommit={(value) => changeColor(target, value, true)}
      onCancel={() => preview(null)}
    />;
  }

  const showFill = fill !== null && fill !== undefined && fill.enabled;
  const showStroke = stroke !== null && stroke !== undefined && stroke.enabled !== false;
  const showShadow = shadow !== null && shadow !== undefined && shadow.enabled !== false;

  return (
    <>
      {fill !== undefined || textColor !== undefined ? section("fill", "Fill",
        <Box data-canvas-text-inspector={textColor === undefined ? undefined : "true"}>
          {textColor !== undefined
            ? enabledRow({ label: "Text color", value: colorToHex(textColor), paint: solidPaint(textColor), disabledReason, expanded: editing === "fill", onOpen: (el) => open("fill", el) })
            : showFill && shownFill != null
              ? enabledRow({
                  label: shownFill.kind === "solid" ? "Solid fill" : "Linear gradient",
                  value: shownFill.kind === "solid" ? colorToHex(shownFill.color) : `${shownFill.stops.length} stops`,
                  paint: shownFill.kind === "solid" ? solidPaint(shownFill.color) : gradientPaint(shownFill.stops),
                  disabledReason, expanded: editing === "fill", onOpen: (el) => open("fill", el),
                  onHide: () => {
                    setCanvasEditing(false);
                    setPopover(null);
                    commit({ fill: { ...fill, enabled: false } });
                  },
                  axisActive: canvasEditing,
                  onEditAxis: fill.kind === "linear-gradient" ? () => {
                    setPopover(null);
                    setCanvasEditing((active) => !active);
                  } : undefined,
                })
              : addRow("Add fill", disabledReason, () => commit({ fill: fill == null ? { kind: "solid", enabled: true, color: defaultColor } : { ...fill, enabled: true } }))}
        </Box>,
      ) : null}
      {stroke !== undefined ? section("stroke", "Stroke",
        showStroke && shownStroke != null
          ? enabledRow({
              label: "Stroke", value: `${Number(shownStroke.width.toFixed(2))} px`, paint: solidPaint(shownStroke.color),
              disabledReason, expanded: editing === "stroke", onOpen: (el) => open("stroke", el),
              onHide: () => { setPopover(null); commit({ stroke: { ...stroke, enabled: false } }); },
            })
          : addRow("Add stroke", disabledReason, () => commit({ stroke: stroke === null
              ? { color: defaultColor, width: 1, dash: null }
              : { ...stroke, enabled: true } })),
      ) : null}
      {shadow !== undefined ? section("effects", "Effects",
        showShadow && shownShadow != null
          ? enabledRow({
              label: "Drop shadow", value: `${Number(shownShadow.blur.toFixed(2))} px`, paint: solidPaint(shownShadow.color),
              disabledReason, expanded: editing === "effects", onOpen: (el) => open("effects", el),
              onHide: () => { setPopover(null); commit({ shadow: { ...shadow, enabled: false } }); },
            })
          : addRow("Add drop shadow", disabledReason, () => commit({ shadow: shadow === null
              ? { offsetX: 0, offsetY: 4, blur: 8, color: { ...defaultColor, alpha: 0.25 } }
              : { ...shadow, enabled: true } })),
      ) : null}
      <Popper
        open={popover !== null && disabledReason === undefined}
        anchorEl={popover?.anchor}
        placement="left-start"
        modifiers={[{ name: "offset", options: { offset: [0, 9] } }]}
        sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}
      >
        <Paper
          ref={paper}
          role="dialog"
          aria-label={editing === "fill" ? "Fill settings" : editing === "stroke" ? "Stroke settings" : "Drop shadow settings"}
          data-canvas-text-inspector={textColor === undefined ? undefined : "true"}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              preview(null);
              setPopover(null);
              popover?.anchor.focus();
            }
          }}
          sx={{ width: 268, maxWidth: "calc(100vw - 24px)", maxHeight: "calc(100vh - 24px)", overflowY: "auto", p: 1.25, border: "1px solid", borderColor: "divider", boxShadow: 6 }}
        >
          <Stack spacing={0.75}>
            {editing === "fill" && textColor !== undefined
              ? renderColor(textColor, "Text color", { kind: "text" }) : null}
            {editing === "fill" && showFill && shownFill != null ? (
              <>
                <Box component="select"
                  value={fill.kind}
                  aria-label="Fill type"
                  onChange={(event) => changeFillKind(event.target.value)}
                  sx={{ font: "inherit", fontSize: 13, minHeight: 28, px: 0.75, border: "1px solid", borderColor: "divider", borderRadius: 0.75, bgcolor: "background.paper", color: "text.primary" }}
                >
                  <option value="solid">Solid fill</option>
                  <option value="linear-gradient">Linear gradient</option>
                  <option value="none">No fill</option>
                </Box>
                {shownFill.kind === "solid" ? renderColor(shownFill.color, "Solid fill color", { kind: "solid-fill" }) : null}
                {shownFill.kind === "linear-gradient" && fill.kind === "linear-gradient" ? (
                  <>
                    <GradientStopsEditor
                      fill={fill} displayedFill={shownFill}
                      onPreview={(stops) => preview({ fill: { ...fill, stops } })}
                      onCommit={(stops) => commit({ fill: { ...fill, stops } })}
                      onCancel={() => preview(null)}
                    />
                    {numberField("appearance.fill.angle", "Angle (°)")}
                    <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75 }}>
                      {numberField("appearance.fill.start.x", "Start X")}
                      {numberField("appearance.fill.start.y", "Start Y")}
                      {numberField("appearance.fill.end.x", "End X")}
                      {numberField("appearance.fill.end.y", "End Y")}
                    </Box>
                  </>
                ) : null}
              </>
            ) : null}
            {editing === "stroke" && showStroke && shownStroke != null ? (
              <>
                {renderColor(shownStroke.color, "Stroke color", { kind: "stroke" })}
                {numberField("appearance.stroke.width", "Stroke width")}
                <Box component="select" aria-label="Stroke alignment" value={stroke.alignment ?? "center"}
                  disabled={disabledReason !== undefined} onChange={(event) => commit({ stroke: { ...stroke, alignment: event.target.value as "inside" | "center" | "outside" } })}>
                  <option value="inside">Inside</option><option value="center">Center</option><option value="outside">Outside</option>
                </Box>
                <FormControlLabel
                  label="Dashed stroke"
                  control={<Checkbox checked={stroke.dash !== null}
                    onChange={(event) => commit({ stroke: { ...stroke, dash: event.target.checked ? { dashLength: 4, gapLength: 4 } : null } })} />}
                />
                {stroke.dash !== null ? (
                  <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75 }}>
                    {numberField("appearance.stroke.dashLength", "Dash length")}
                    {numberField("appearance.stroke.gapLength", "Dash gap")}
                  </Box>
                ) : null}
              </>
            ) : null}
            {editing === "effects" && showShadow && shownShadow != null ? (
              <>
                {renderColor(shownShadow.color, "Shadow color", { kind: "shadow" })}
                <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0.75 }}>
                  {numberField("appearance.shadow.offsetX", "Shadow X")}
                  {numberField("appearance.shadow.offsetY", "Shadow Y")}
                </Box>
                {numberField("appearance.shadow.blur", "Shadow blur")}
              </>
            ) : null}
          </Stack>
        </Paper>
      </Popper>
    </>
  );
}
