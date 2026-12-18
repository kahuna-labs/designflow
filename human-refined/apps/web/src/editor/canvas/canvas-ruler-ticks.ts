import type { BrowserEditorContinuityProjection } from "../../models/runtime-projections";
import { editorDesignTokens } from "../../theme/editor-design-tokens";

export const canvasRulerSize = 22;
export const canvasRulerFontSize = editorDesignTokens.type.label;

export interface CanvasRulerTick {
  screenPosition: number;
  designCoordinate: number;
  major: boolean;
  label: string;
  labelWidth: number;
}

/** Conservative bounds for Inter's tabular digits, sign and decimal exponent. */
export function rulerLabelWidth(label: string): number {
  return label.length * canvasRulerFontSize * 0.75;
}

/** Integer steps only: 1, 2, 5, 10, 20, 50, ... */
export function rulerIntegerInterval(minimum: number): number {
  const target = Math.max(1, minimum);
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(target)));
  return [1, 2, 5, 10].map(multiplier => multiplier * magnitude).find(step => step >= target)!;
}

export function canvasRulerTicks(
  view: BrowserEditorContinuityProjection["view"] | undefined,
  length: number,
  axis: "horizontal" | "vertical" = "horizontal",
  start = canvasRulerSize,
): CanvasRulerTick[] {
  if (view === undefined || !Number.isFinite(length) || length <= start ||
      !Number.isFinite(view.zoomPercent) || view.zoomPercent <= 0) return [];
  const scale = view.zoomPercent / 100;
  const center = axis === "horizontal" ? view.center.x : view.center.y;
  if (!Number.isFinite(center)) return [];
  const firstVisible = center + (start - length / 2) / scale;
  const lastVisible = center + length / (2 * scale);
  const labelSpan = Math.max(
    rulerLabelWidth(Math.floor(firstVisible).toFixed(0)),
    rulerLabelWidth(Math.ceil(lastVisible).toFixed(0)),
  );
  const majorInterval = rulerIntegerInterval(Math.max(72, labelSpan + 16) / scale);
  // Rounding /5 upwards preserves the progression and gives 4 or 5 minor
  // divisions (e.g. 200/50). At maximum zoom, steps remain integer units.
  const minorInterval = rulerIntegerInterval(majorInterval / 5);
  const divisions = majorInterval / minorInterval;
  const firstIndex = Math.ceil(firstVisible / minorInterval);
  const lastIndex = Math.floor(lastVisible / minorInterval);
  const count = Math.min(Math.max(0, lastIndex - firstIndex + 1),
    Math.ceil((length - start) / (minorInterval * scale)) + 2);
  const ticks: CanvasRulerTick[] = [];
  for (let offset = 0; offset < count; offset++) {
    const index = firstIndex + offset;
    const designCoordinate = index * minorInterval;
    if (ticks.at(-1)?.designCoordinate === designCoordinate) continue;
    const screenPosition = length / 2 + (designCoordinate - center) * scale;
    if (screenPosition < start || screenPosition >= length) continue;
    const major = index % divisions === 0;
    const text = major ? designCoordinate.toFixed(0) : "";
    const labelWidth = rulerLabelWidth(text);
    // Keep whole labels visible at either edge; ticks still mark those values.
    const label = screenPosition - labelWidth / 2 >= start + 2 &&
      screenPosition + labelWidth / 2 <= length - 2 ? text : "";
    ticks.push({ screenPosition, designCoordinate, major, label, labelWidth });
  }
  return ticks;
}
