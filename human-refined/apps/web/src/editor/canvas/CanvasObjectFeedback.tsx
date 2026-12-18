import { orderedGradientStops, readLayerFill } from "../inspector/layer-appearance";
import { paintColor } from "../inspector/AppearanceColorPicker";
import type { AuthoredDesignLayerIdentity } from "../../models/design-primitives";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { BrowserEditorContinuityProjection, EditorLayerSelectionReference } from "../../models/runtime-projections";
import type { CanvasGesturePreviewProposal } from "../../contracts/editor-state";
import type { AuthoredDesignLayerRecord } from "../../models/authored-design";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor";
import { resizeHandleCursor, rotateCursor } from "./canvas-cursors";
import {
  canvasLocalBounds, canvasWorldMatrix, canvasTransformPoint, rectCorners,
  composeCanvasMatrices, inverseCanvasMatrix, supportedResizeHandles, type ResizeHandle,
} from "./canvas-transform-geometry";

export function resolveCanvasFeedbackTarget(design: DesignCompositionSnapshot, reference: EditorLayerSelectionReference) {
  if (reference.kind === "authored-layer") {
    const layer = design.layers[reference.layerId];
    return layer === undefined ? null : { layer, bounds: canvasLocalBounds(design, layer.layerId), matrix: canvasWorldMatrix(design, layer.layerId), editable: true };
  }
  const instance = design.layers[reference.instanceId];
  if (instance?.kind !== "component-instance") return null;
  const component = instance.component;
  const definitionId = component.kind === "definition" ? component.definitionId
    : design.variantFamilies[component.familyId]?.definitionIdsByMemberId[component.memberId];
  const definition = Object.values(design.componentDefinitions).find(item => item.definitionId === definitionId);
  if (definition === undefined) return null;
  const occurrence = new ResponsiveLayoutProcessor().resolveComponentOccurrence(design, instance, definition.rootLayerId);
  const layer = Object.values(occurrence.layers).find(item => item.logicalDescendantId === reference.descendantId);
  if (layer === undefined) return null;
  const relative = composeCanvasMatrices(inverseCanvasMatrix(canvasWorldMatrix(occurrence, definition.rootLayerId)), canvasWorldMatrix(occurrence, layer.layerId));
  return { layer, bounds: canvasLocalBounds(occurrence, layer.layerId),
    matrix: composeCanvasMatrices(canvasWorldMatrix(design, instance.layerId), relative), editable: false };
}
function editableThroughParents(design: DesignCompositionSnapshot, layer: AuthoredDesignLayerRecord): boolean {
  let current: AuthoredDesignLayerRecord | undefined = layer;
  while (current !== undefined) {
    if (current.locked || !current.visible) return false;
    current = current.parentLayerId === null ? undefined : design.layers[current.parentLayerId];
  }
  return true;
}
const handleFractions: Record<ResizeHandle, [number, number]> = {
  nw: [0, 0], n: [.5, 0], ne: [1, 0], e: [1, .5], se: [1, 1], s: [.5, 1], sw: [0, 1], w: [0, .5],
};
export function CanvasObjectFeedback({ design, selection, hover, view, viewport, proposal, transformEnabled, gradientEditLayerId }: {
  design: DesignCompositionSnapshot;
  selection: EditorLayerSelectionReference[];
  hover: EditorLayerSelectionReference | null;
  view: BrowserEditorContinuityProjection["view"];
  viewport: { width: number; height: number };
  proposal: CanvasGesturePreviewProposal | null;
  transformEnabled: boolean;
  gradientEditLayerId?: AuthoredDesignLayerIdentity | null;
}): React.JSX.Element {
  const scale = view.zoomPercent / 100;
  const screen = (point: { x: number; y: number }) => ({
    x: viewport.width / 2 + (point.x - view.center.x) * scale,
    y: viewport.height / 2 + (point.y - view.center.y) * scale,
  });
  const polygon = (target: NonNullable<ReturnType<typeof resolveCanvasFeedbackTarget>>) => rectCorners(target.bounds)
    .map(point => screen(canvasTransformPoint(target.matrix, point))).map(point => `${point.x},${point.y}`).join(" ");
  const hovered = hover === null || selection.some(item => JSON.stringify(item) === JSON.stringify(hover)) ? null : resolveCanvasFeedbackTarget(design, hover);
  const feedback = proposal?.transformFeedback;
  const drawing = proposal?.drawing;
  const drawingBounds = drawing === undefined ? undefined : drawing.resolvedGeometry ?? {
    x: Math.min(drawing.startPoint.x, drawing.currentPoint.x), y: Math.min(drawing.startPoint.y, drawing.currentPoint.y),
    width: Math.abs(drawing.currentPoint.x - drawing.startPoint.x), height: Math.abs(drawing.currentPoint.y - drawing.startPoint.y),
  };
  const dimensions = feedback ?? (drawingBounds === undefined ? undefined
    : { layerId: drawing!.layerId, width: drawingBounds.width, height: drawingBounds.height });
  const dimensionBounds = dimensions === undefined ? undefined : proposal?.geometry[dimensions.layerId] ?? drawingBounds;
  const movingLayer = feedback === undefined && drawing === undefined && proposal?.responsiveLayout !== undefined
    ? proposal.responsiveLayout.candidateDesign.layers[Object.keys(proposal.geometry)[0] ?? ""] : undefined;
  const parentId = proposal?.hierarchy?.destinationParentLayerId ?? drawing?.parentLayerId ?? proposal?.placement?.parentLayerId ?? movingLayer?.parentLayerId;
  const parentDesign = proposal?.hierarchy?.candidateDesign ?? drawing?.candidateDesign ?? design;
  const parent = parentId == null ? null : resolveCanvasFeedbackTarget(parentDesign, { kind: "authored-layer", layerId: parentId });
  const drawingLayer = drawing?.candidateDesign?.layers[drawing.layerId];
  const drawParent = parentId == null ? undefined : drawing?.candidateDesign?.layers[parentId];
  const drawingSize = drawingLayer === undefined ? undefined : canvasLocalBounds(drawing!.candidateDesign!, drawingLayer.layerId);

  return <g data-canvas-object-feedback="true">
    {hovered === null ? null : <polygon data-hover-outline={hovered.layer.layerId} points={polygon(hovered)}
      fill="none" stroke="var(--df-accent)" strokeWidth={1} opacity={.7} pointerEvents="none" />}
    {parent === null ? null : <polygon data-proposed-parent={parent.layer.layerId} points={polygon(parent)}
      fill="var(--df-accent)" fillOpacity={.04} stroke={proposal?.valid === false ? "var(--df-danger)" : "var(--df-accent)"}
      strokeWidth={1.5} strokeDasharray="4 3" pointerEvents="none" />}
    {drawingLayer === undefined || drawParent === undefined ||
      (drawParent.kind !== "frame" && drawParent.kind !== "component-definition") || drawParent.layout.kind !== "auto" ? null : (() => {
        const vertical = drawParent.layout.direction === "vertical";
        const start = { x: vertical ? 0 : drawingLayer.transform.x, y: vertical ? drawingLayer.transform.y : 0 };
        const end = vertical ? { ...start, x: drawParent.size.width } : { ...start, y: drawParent.size.height };
        const matrix = canvasWorldMatrix(drawing!.candidateDesign!, drawParent.layerId);
        const a = screen(canvasTransformPoint(matrix, start)), b = screen(canvasTransformPoint(matrix, end));
        return <line data-layout-insertion={drawingLayer.siblingOrder} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
          stroke="var(--df-accent)" strokeWidth={2} pointerEvents="none" />;
      })()}
    {selection.map((reference, index) => {
      const target = resolveCanvasFeedbackTarget(design, reference);
      if (target === null) return null;
      const { layer, bounds, matrix } = target;
      const availableHandles = transformEnabled && target.editable && selection.length === 1 && editableThroughParents(design, layer)
        ? supportedResizeHandles(layer, bounds, design) : [];
      const activeFill = target.editable && layer.layerId === gradientEditLayerId &&
        selection.length === 1 && transformEnabled && editableThroughParents(design, layer)
        ? readLayerFill(layer) : undefined;
      const gradient = activeFill?.kind === "linear-gradient" && activeFill.enabled ? activeFill : undefined;
      const handles = gradient === undefined ? availableHandles.filter(handle => handle.length === 2 || layer.kind === "text" || layer.kind === "line" ||
        Math.min(bounds.width * scale, bounds.height * scale) >= 28) : [];
      const canRotate = gradient === undefined && transformEnabled && target.editable && selection.length === 1 &&
        editableThroughParents(design, layer) && (bounds.width > 0 || bounds.height > 0);
      const top = screen(canvasTransformPoint(matrix, { x: bounds.x + bounds.width / 2, y: bounds.y }));
      const rotation = { x: top.x - matrix.c * 24, y: top.y - matrix.d * 24 };
      return <g key={index} data-selection-feedback={layer.layerId}>
        <polygon data-selection-outline={layer.layerId} points={polygon(target)} fill="none"
          stroke="var(--df-accent)" strokeWidth={1.25} pointerEvents="none" />
        {gradient === undefined ? null : (() => {
          const start = screen(canvasTransformPoint(matrix, gradient.start));
          const end = screen(canvasTransformPoint(matrix, gradient.end));
          const stops = orderedGradientStops(gradient.stops);
          return (
            <g data-gradient-axis={layer.layerId}>
              <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="#fff" strokeWidth={3} pointerEvents="none" />
              <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="var(--df-accent)" strokeWidth={1.5} pointerEvents="none" />
              {(["start", "end"] as const).map((endpoint) => {
                const point = endpoint === "start" ? start : end;
                const stop = endpoint === "start" ? stops[0] : stops.at(-1);
                return (
                  <g key={endpoint}>
                    <circle cx={point.x} cy={point.y} r={5} fill={stop === undefined ? "#fff" : paintColor(stop.color)}
                      stroke="var(--df-accent)" strokeWidth={2} pointerEvents="none" />
                    <circle cx={point.x} cy={point.y} r={10} fill="transparent" pointerEvents="all"
                      data-gradient-layer-id={layer.layerId} data-gradient-endpoint={endpoint}
                      aria-label={`Gradient ${endpoint} endpoint`} style={{ cursor: "move" }} />
                  </g>
                );
              })}
            </g>
          );
        })()}
        {handles.map(handle => {
          const [x, y] = handleFractions[handle];
          const point = screen(canvasTransformPoint(matrix, { x: bounds.x + x * bounds.width, y: bounds.y + y * bounds.height }));
          return <g key={handle}>
            <circle data-transform-layer-id={layer.layerId} data-transform-handle={handle}
              data-frame-resize-handle={handle === "se" && layer.kind === "frame" ? layer.layerId : undefined}
              aria-label={`Resize ${layer.name} ${handle}`} cx={point.x} cy={point.y} r={9}
              fill="transparent" pointerEvents="all" style={{ cursor: resizeHandleCursor(handle, Math.atan2(matrix.b, matrix.a) * 180 / Math.PI) }} />
            <rect x={point.x - 3.5} y={point.y - 3.5} width={7} height={7} fill="#fff"
              stroke="var(--df-accent)" strokeWidth={1.25} pointerEvents="none" />
          </g>;
        })}
        {!canRotate ? null : <g>
          <line x1={top.x} y1={top.y} x2={rotation.x} y2={rotation.y} stroke="var(--df-accent)" pointerEvents="none" />
          <circle data-transform-layer-id={layer.layerId} data-transform-handle="rotate"
            aria-label={`Rotate ${layer.name}`} cx={rotation.x} cy={rotation.y} r={9}
            fill="transparent" pointerEvents="all" style={{ cursor: rotateCursor }} />
          <circle cx={rotation.x} cy={rotation.y} r={4} fill="#fff" stroke="var(--df-accent)" strokeWidth={1.25} pointerEvents="none" />
        </g>}
        {handles.length === 0 || Math.min(bounds.width * scale, bounds.height * scale) >= 28 ? null : (() => {
          const center = screen(canvasTransformPoint(matrix, { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }));
          return <circle data-layer-id={layer.layerId} aria-label={`Move ${layer.name}`} cx={center.x} cy={center.y}
            r={3} fill="transparent" pointerEvents="all" style={{ cursor: "move" }} />;
        })()}
      </g>;
    })}
    {dimensions === undefined || dimensionBounds === undefined ? null : (() => {
      const label = feedback?.rotationDegrees === undefined
        ? `${Math.round((drawingSize?.width ?? dimensions.width) * 100) / 100} × ${Math.round((drawingSize?.height ?? dimensions.height) * 100) / 100}`
        : `${Math.round(feedback.rotationDegrees * 10) / 10}°`;
      const width = label.length * 7 + 16;
      const point = screen({ x: dimensionBounds.x + dimensionBounds.width / 2, y: dimensionBounds.y + dimensionBounds.height });
      const x = Math.max(4, Math.min(viewport.width - width - 4, point.x - width / 2));
      const y = Math.max(4, Math.min(viewport.height - 28, point.y + 12));
      return <g data-gesture-dimensions={dimensions.layerId} pointerEvents="none">
        <rect x={x} y={y} width={width} height={22} rx={3} fill={proposal?.valid === false ? "var(--df-danger)" : "var(--df-accent)"} />
        <text x={x + width / 2} y={y + 15} textAnchor="middle" fontSize={12} fill="#fff">{label}</text>
      </g>;
    })()}
  </g>;
}
