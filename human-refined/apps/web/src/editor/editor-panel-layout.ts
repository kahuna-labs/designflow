import type { BrowserEditorContinuityProjection } from "../models/runtime-projections";

export type EditorPanelState = BrowserEditorContinuityProjection["panels"];
type EditorPanelViewContext = Pick<
  BrowserEditorContinuityProjection,
  "panels" | "view"
>;

export const EDITOR_PANEL_RESIZE_HANDLE_WIDTH = 5;
export const EDITOR_MIN_CANVAS_WIDTH = 700;
const CANVAS_WIDTH_GUARD = 1;

function panelContentWidth(containerWidth: number): number {
  return Math.max(
    1,
    containerWidth - 2 * EDITOR_PANEL_RESIZE_HANDLE_WIDTH,
  );
}

export function editorPanelLayoutPercentages(
  panels: EditorPanelState,
  containerWidth: number,
  includeCollapsedWidths = false,
): [number, number, number] {
  const availableWidth = panelContentWidth(containerWidth);
  const maxPanelWidth = Math.max(
    0,
    availableWidth - EDITOR_MIN_CANVAS_WIDTH - CANVAS_WIDTH_GUARD,
  );
  const requestedLeftWidth =
    panels.leftOpen || includeCollapsedWidths ? Math.max(0, panels.leftWidth) : 0;
  const requestedRightWidth =
    panels.rightOpen || includeCollapsedWidths ? Math.max(0, panels.rightWidth) : 0;
  const requestedPanelWidth = requestedLeftWidth + requestedRightWidth;
  const scale =
    requestedPanelWidth > maxPanelWidth && requestedPanelWidth > 0
      ? maxPanelWidth / requestedPanelWidth
      : 1;
  const leftWidth = requestedLeftWidth * scale;
  const rightWidth = requestedRightWidth * scale;
  const canvasWidth = Math.max(0, availableWidth - leftWidth - rightWidth);

  return [
    (leftWidth / availableWidth) * 100,
    (canvasWidth / availableWidth) * 100,
    (rightWidth / availableWidth) * 100,
  ];
}

export function editorPanelMinimumPercentages(
  containerWidth: number,
): { left: number; canvas: number; right: number } {
  const availableWidth = panelContentWidth(containerWidth);
  const canvas = Math.min(
    100,
    ((EDITOR_MIN_CANVAS_WIDTH + CANVAS_WIDTH_GUARD) / availableWidth) * 100,
  );
  const remaining = Math.max(0, 100 - canvas);

  return {
    left: Math.min((220 / availableWidth) * 100, remaining * 0.4),
    canvas,
    right: Math.min(18, remaining * 0.6),
  };
}

export function panelLayoutWithVisibleAnchor<T extends EditorPanelViewContext>(
  current: T,
  panels: EditorPanelState,
  viewAnchor: BrowserEditorContinuityProjection["view"]["center"],
): T {
  return {
    ...current,
    panels,
    view: {
      ...current.view,
      center: viewAnchor,
    },
  };
}

export function panelsWithLeftView(
  panels: EditorPanelState,
  leftView: EditorPanelState["leftView"],
): EditorPanelState {
  return { ...panels, leftView };
}
