import { useMemo, type ReactElement } from "react";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { AuthoredDesignLayerIdentity, AuthoredDesignPageIdentity, DesignRect, DesignSize } from "../../models/design-primitives";
import type { BrowserEditorContinuityProjection } from "../../models/runtime-projections";
import { canvasWorldBounds } from "./canvas-transform-geometry";

const labelFont = "12px system-ui, sans-serif";
const labelHeight = 16;
const labelGap = 4;
const minimumFrameWidth = 44;
const maximumLabelWidth = 240;

function overlaps(left: DesignRect, right: DesignRect): boolean {
  return left.x < right.x + right.width + labelGap &&
    right.x < left.x + left.width + labelGap &&
    left.y < right.y + right.height + labelGap &&
    right.y < left.y + left.height + labelGap;
}

export function CanvasLayerLabels({ design, pageId, view, viewport, selectedIds, interactive, selectLayer }: {
  design: DesignCompositionSnapshot;
  pageId: AuthoredDesignPageIdentity;
  view: BrowserEditorContinuityProjection["view"];
  viewport: DesignSize;
  selectedIds: readonly AuthoredDesignLayerIdentity[];
  interactive: boolean;
  selectLayer: (layerId: AuthoredDesignLayerIdentity) => void;
}): ReactElement {
  const measure = useMemo(() => {
    const context = typeof document === "undefined"
      ? undefined
      : document.createElement("canvas").getContext?.("2d");
    if (context != null) context.font = labelFont;
    return (name: string) => context?.measureText(name).width ?? name.length * 8;
  }, []);
  const layers = useMemo(() => Object.values(design.layers)
    .filter((layer) => layer.pageId === pageId && (layer.parentLayerId === null || layer.kind === "frame" && layer.containerRole === "section") && layer.visible &&
      (layer.kind === "frame" || layer.kind === "component-definition"))
    .map((layer) => ({ layer, bounds: canvasWorldBounds(design, layer.layerId) })), [design, pageId]);

  const scale = view.zoomPercent / 100;
  const selected = new Set(selectedIds);
  const candidates = layers.flatMap(({ layer, bounds }) => {
    const isSelected = selected.has(layer.layerId);
    const projectedWidth = bounds.width * scale;
    if (!isSelected && (projectedWidth < minimumFrameWidth || bounds.height * scale < labelHeight)) return [];

    const x = viewport.width / 2 + (bounds.x - view.center.x) * scale;
    const y = viewport.height / 2 + (bounds.y - view.center.y) * scale - labelHeight - labelGap;
    const availableWidth = Math.min(maximumLabelWidth, viewport.width - x,
      isSelected ? Math.max(projectedWidth, minimumFrameWidth * 2) : projectedWidth);
    if (x < 0 || y < 0 || y + labelHeight > viewport.height || availableWidth < minimumFrameWidth) return [];

    return [{
      layer,
      isSelected,
      area: bounds.width * bounds.height,
      rect: { x, y, width: Math.min(availableWidth, Math.max(12, Math.ceil(measure(layer.name)) + 4)), height: labelHeight },
    }];
  });
  candidates.sort((a, b) => Number(b.isSelected) - Number(a.isSelected) || b.area - a.area ||
    a.layer.siblingOrder - b.layer.siblingOrder || a.layer.layerId.localeCompare(b.layer.layerId));

  const labels: typeof candidates = [];
  const rows = new Map<number, DesignRect[]>();
  for (const candidate of candidates) {
    // At a fixed screen height, a label can only overlap its row or an adjacent one.
    const row = Math.floor(candidate.rect.y / (labelHeight + labelGap));
    if ([row - 1, row, row + 1].some((index) => rows.get(index)?.some((rect) => overlaps(rect, candidate.rect)))) continue;
    const rowRects = rows.get(row) ?? [];
    rowRects.push(candidate.rect);
    rows.set(row, rowRects);
    labels.push(candidate);
  }

  return (
    <g data-canvas-layer-labels="true" pointerEvents={interactive ? undefined : "none"}>
      {labels.map(({ layer, rect, isSelected }) => (
        <foreignObject key={layer.layerId} data-layer-id={layer.layerId} data-frame-name={layer.layerId} {...rect}>
          <div
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? `Select ${layer.name}` : undefined}
            title={layer.name}
            onKeyDown={(event) => {
              if (!interactive || (event.key !== "Enter" && event.key !== " ")) return;
              event.preventDefault();
              event.stopPropagation();
              selectLayer(layer.layerId);
            }}
            style={{
              font: labelFont,
              lineHeight: `${labelHeight}px`,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              color: isSelected ? "var(--df-accent)" : "var(--df-muted)",
              cursor: interactive && !isSelected ? "pointer" : "inherit",
            }}
          >
            {layer.name}
          </div>
        </foreignObject>
      ))}
    </g>
  );
}
