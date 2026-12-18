import { canvasWorldMatrix } from "./canvas-transform-geometry";
import { FeedbackToastStack, type FeedbackToastNotice } from "../../components/FeedbackToastStack";
import { useEffect, useRef, useState } from "react";
import type { JSX } from "react";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import { useDesignStore } from "../../state/useDesignStore";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor";
import type {
  ResponsiveLayoutPreview,
  SnapPreviewCandidate,
} from "../../contracts/editor-state";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { VectorSubpath } from "../../models/design-primitives";

type PreviewSnapshot = Pick<
  ReturnType<typeof useEditorUiStore.getState>,
  | "prototypeConnectionProposal"
  | "gesturePreviewProposal"
  | "responsiveLayoutPreview"
  | "penPathProposal"
  | "continuity"
>;

type ProposalRenderer = (snapshot: PreviewSnapshot) => void;

function snapKindPriority(candidate: SnapPreviewCandidate): number {
  switch (candidate.kind) {
    case "guide":
      return 0;
    case "authored-edge":
    case "authored-center":
      return 1;
    case "grid":
      return 2;
  }
}

function selectedSnapCandidate(
  candidates: SnapPreviewCandidate[],
): SnapPreviewCandidate | undefined {
  return [...candidates].sort(
    (left, right) =>
      Math.hypot(
        left.screenSpaceDisplacement.x,
        left.screenSpaceDisplacement.y,
      ) -
        Math.hypot(
          right.screenSpaceDisplacement.x,
          right.screenSpaceDisplacement.y,
        ) ||
      snapKindPriority(left) - snapKindPriority(right) ||
      left.stableIdentity.localeCompare(right.stableIdentity),
  )[0];
}

function pathData(subpaths: VectorSubpath[]): string {
  return subpaths.map((subpath) => {
    const first = subpath.anchors[0];
    if (first === undefined) {
      return "";
    }

    let path = `M ${first.point.x} ${first.point.y}`;
    const segmentCount = subpath.anchors.length - (subpath.closed ? 0 : 1);
    for (let index = 0; index < segmentCount; index += 1) {
      const start = subpath.anchors[index];
      const end = subpath.anchors[(index + 1) % subpath.anchors.length];
      if (start === undefined || end === undefined) {
        continue;
      }
      const hasCurve =
        start.outgoingHandle !== null || end.incomingHandle !== null;
      if (hasCurve) {
        const outgoing = start.outgoingHandle ?? { x: 0, y: 0 };
        const incoming = end.incomingHandle ?? { x: 0, y: 0 };
        path += ` C ${start.point.x + outgoing.x} ${start.point.y + outgoing.y} ${end.point.x + incoming.x} ${end.point.y + incoming.y} ${end.point.x} ${end.point.y}`;
      } else {
        path += ` L ${end.point.x} ${end.point.y}`;
      }
    }
    return `${path}${subpath.closed ? " Z" : ""}`;
  }).join(" ");
}

type SpacingHighlightBounds = {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export function responsiveSpacingHighlights(
  preview: ResponsiveLayoutPreview,
  design: DesignCompositionSnapshot,
): SpacingHighlightBounds[] {
  const frame = Object.values(design.layers).find(
    (layer) => layer.layerId === preview.frameId,
  );
  const resolvedFrame = preview.geometry[preview.frameId];
  // Child geometry is frame-local; place highlights in that same coordinate space.
  const frameBounds = resolvedFrame === undefined ? undefined : { ...resolvedFrame, x: 0, y: 0 };

  if (
    (frame?.kind !== "frame" && frame?.kind !== "component-definition") ||
    frame.layout.kind !== "auto" ||
    frameBounds === undefined
  ) {
    return [];
  }

  const visibleChildren = Object.values(design.layers)
    .filter(
      (layer) =>
        layer.parentLayerId === frame.layerId &&
        layer.visible &&
        preview.geometry[layer.layerId] !== undefined,
    )
    .sort(
      (left, right) =>
        left.siblingOrder - right.siblingOrder ||
        left.layerId.localeCompare(right.layerId),
    );
  const bounds: SpacingHighlightBounds[] = [];
  const highlightRect = (
    key: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void => {
    const visibleWidth = width === 0 ? 1 : width;
    const visibleHeight = height === 0 ? 1 : height;
    bounds.push({
      key,
      x: width === 0 ? x - 0.5 : x,
      y: height === 0 ? y - 0.5 : y,
      width: visibleWidth,
      height: visibleHeight,
    });
  };

  if (preview.setting === "gap") {
    const horizontal = frame.layout.direction === "horizontal";
    const contentTop = frameBounds.y + frame.layout.padding.top;
    const contentLeft = frameBounds.x + frame.layout.padding.left;
    const contentHeight = Math.max(
      0,
      frameBounds.height -
        frame.layout.padding.top -
        frame.layout.padding.bottom,
    );
    const contentWidth = Math.max(
      0,
      frameBounds.width -
        frame.layout.padding.left -
        frame.layout.padding.right,
    );

    for (let index = 0; index + 1 < visibleChildren.length; index += 1) {
      const current = visibleChildren[index];
      const next = visibleChildren[index + 1];
      if (current === undefined || next === undefined) {
        continue;
      }
      const currentBounds = preview.geometry[current.layerId];
      const nextBounds = preview.geometry[next.layerId];
      if (currentBounds === undefined || nextBounds === undefined) {
        continue;
      }

      if (horizontal) {
        const start = currentBounds.x + currentBounds.width;
        const width = Math.max(0, nextBounds.x - start);
        highlightRect(
          `${current.layerId}:${next.layerId}`,
          start,
          contentTop,
          width,
          contentHeight,
        );
      } else {
        const start = currentBounds.y + currentBounds.height;
        const height = Math.max(0, nextBounds.y - start);
        highlightRect(
          `${current.layerId}:${next.layerId}`,
          contentLeft,
          start,
          contentWidth,
          height,
        );
      }
    }

    return bounds;
  }

  const value = Math.min(
    preview.value,
    preview.setting === "padding.top" || preview.setting === "padding.bottom"
      ? frameBounds.height
      : frameBounds.width,
  );
  switch (preview.setting) {
    case "padding.top":
      highlightRect(
        preview.setting,
        frameBounds.x,
        frameBounds.y,
        frameBounds.width,
        value,
      );
      break;
    case "padding.right":
      highlightRect(
        preview.setting,
        frameBounds.x + frameBounds.width - value,
        frameBounds.y,
        value,
        frameBounds.height,
      );
      break;
    case "padding.bottom":
      highlightRect(
        preview.setting,
        frameBounds.x,
        frameBounds.y + frameBounds.height - value,
        frameBounds.width,
        value,
      );
      break;
    case "padding.left":
      highlightRect(
        preview.setting,
        frameBounds.x,
        frameBounds.y,
        value,
        frameBounds.height,
      );
      break;
  }

  return bounds;
}

const proposalRenderers = new Set<ProposalRenderer>();
let scheduledFrame: number | null = null;

function readPreviewSnapshot(): PreviewSnapshot {
  const state = useEditorUiStore.getState();
  return {
    prototypeConnectionProposal: state.prototypeConnectionProposal,
    gesturePreviewProposal: state.gesturePreviewProposal,
    responsiveLayoutPreview: state.responsiveLayoutPreview,
    penPathProposal: state.penPathProposal,
    continuity: state.continuity,
  };
}

function publishLatestProposal(): void {
  const snapshot = readPreviewSnapshot();

  for (const render of proposalRenderers) {
    render(snapshot);
  }
}

export function CanvasGesturePreviewFrame({ onFeedbackChange }: {
  onFeedbackChange?: (notice: FeedbackToastNotice | null) => void;
} = {}): JSX.Element {
  const [preview, setPreview] = useState(readPreviewSnapshot);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const {
    prototypeConnectionProposal: proposal,
    gesturePreviewProposal: gestureProposal,
    responsiveLayoutPreview: responsivePreview,
    penPathProposal,
  } = preview;
  const view = preview.continuity.view;
  const designProjection = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );
  const responsiveGesture = gestureProposal?.responsiveLayout;
  const snapPreview = gestureProposal?.snap;
  const vectorPreview = gestureProposal?.vector;
  const booleanPreview = gestureProposal?.boolean;
  const maskPreview = gestureProposal?.mask;
  const activeSnapCandidate =
    snapPreview === undefined
      ? undefined
      : selectedSnapCandidate(snapPreview.candidates);
  const inspectorPropertyPreview = useEditorUiStore((state) => state.inspectorPropertyPreview);
  const spacingDesign = inspectorPropertyPreview !== null && inspectorPropertyPreview.baseDesign === designProjection?.currentDesign
    ? inspectorPropertyPreview.design : designProjection?.currentDesign;
  const responsiveSpacingHighlight = responsivePreview === null || spacingDesign === undefined
    ? [] : responsiveSpacingHighlights(responsivePreview, spacingDesign);
  const spacingMatrix = responsivePreview === null || spacingDesign === undefined || spacingDesign.layers[responsivePreview.frameId] === undefined
    ? undefined : canvasWorldMatrix(spacingDesign, responsivePreview.frameId);
  const spacingTransform = spacingMatrix === undefined ? undefined
    : `matrix(${spacingMatrix.a} ${spacingMatrix.b} ${spacingMatrix.c} ${spacingMatrix.d} ${spacingMatrix.e} ${spacingMatrix.f})`;
  let responsiveGestureGeometry:
    | Record<string, { x: number; y: number; width: number; height: number }>
    | null = null;
  let responsiveGestureError: string | undefined;
  if (responsiveGesture !== undefined && designProjection !== null) {
    try {
      responsiveGestureGeometry = new ResponsiveLayoutProcessor(
        undefined,
        designProjection.currentDesign,
      ).resolvePreview({
        snapshot: designProjection.currentDesign,
        transientConfiguration: {
          kind: "candidate-design",
          baseDesign: responsiveGesture.baseDesign,
          design: responsiveGesture.candidateDesign,
        },
      }).geometry;
    } catch (error: unknown) {
      responsiveGestureError =
        error instanceof Error
          ? error.message
          : "The responsive preview could not be resolved.";
    }
  }
  let maskPreviewGeometry:
    | Record<string, { x: number; y: number; width: number; height: number }>
    | undefined;
  let maskPreviewError: string | undefined;
  const maskPreviewClipId =
    maskPreview === undefined
      ? undefined
      : `mask-proposal-${String(maskPreview.boundaryLayerId).replace(/[^a-zA-Z0-9_-]/gu, "")}`;
  const maskBoundary =
    maskPreview === undefined
      ? undefined
      : maskPreview.snapshot.layers[maskPreview.boundaryLayerId];
  const maskBoundaryBounds =
    maskPreviewGeometry === undefined || maskPreview === undefined
      ? undefined
      : maskPreviewGeometry[maskPreview.boundaryLayerId];
  if (maskPreview !== undefined) {
    try {
      maskPreviewGeometry = new ResponsiveLayoutProcessor(
        undefined,
        maskPreview.snapshot,
      ).resolvePreview({
        snapshot: maskPreview.snapshot,
        transientConfiguration: {
          kind: "candidate-design",
          design: maskPreview.snapshot,
        },
      }).geometry;
    } catch (error: unknown) {
      maskPreviewError =
        error instanceof Error
          ? error.message
          : "The mask preview could not be resolved.";
    }
  }
  const previewError = responsiveGestureError ?? maskPreviewError ??
    (gestureProposal?.valid === false ? gestureProposal.reason : undefined) ??
    (proposal?.valid === false ? proposal.reason : undefined);
  const feedbackMessage = previewError !== undefined && previewError !== dismissedError ? previewError : undefined;
  useEffect(() => {
    if (previewError === undefined) setDismissedError(null);
  }, [previewError]);
  useEffect(() => {
    if (onFeedbackChange === undefined) return;
    onFeedbackChange(feedbackMessage === undefined ? null : {
      id: "canvas-preview-feedback", severity: "error", message: feedbackMessage,
      onClose: () => setDismissedError(feedbackMessage),
    });
    return () => onFeedbackChange(null);
  }, [feedbackMessage, onFeedbackChange]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const svg = svgRef.current;

    if (svg === null) {
      return;
    }

    const measure = (): void => {
      const bounds = svg.getBoundingClientRect();
      setViewport({ width: bounds.width, height: bounds.height });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let previous = readPreviewSnapshot();
    const unsubscribe = useEditorUiStore.subscribe(() => {
      const next = readPreviewSnapshot();
      if (
        previous.prototypeConnectionProposal === next.prototypeConnectionProposal &&
        previous.gesturePreviewProposal === next.gesturePreviewProposal &&
        previous.responsiveLayoutPreview === next.responsiveLayoutPreview &&
        previous.penPathProposal === next.penPathProposal &&
        previous.continuity.view === next.continuity.view
      ) {
        return;
      }

      previous = next;
      CanvasGesturePreviewFrame.requestAnimationFrame();
    });

    proposalRenderers.add(setPreview);
    setPreview(readPreviewSnapshot());
    CanvasGesturePreviewFrame.requestAnimationFrame();

    return () => {
      unsubscribe();
      proposalRenderers.delete(setPreview);
    };
  }, []);

  const connectionLabel =
    proposal === null
      ? null
      : proposal.valid
        ? `Valid prototype connection from ${proposal.sourceLayerId}${
            proposal.targetFrameId === undefined
              ? ""
              : ` to ${proposal.targetFrameId}`
          }`
        : `Invalid prototype connection from ${proposal.sourceLayerId}${
            proposal.targetFrameId === undefined
              ? ""
              : ` to ${proposal.targetFrameId}`
          }`;

  const scale = view === undefined ? 1 : view.zoomPercent / 100;
  const viewBox =
    view === undefined || viewport.width === 0 || viewport.height === 0
      ? undefined
      : `${view.center.x - viewport.width / (2 * scale)} ${view.center.y - viewport.height / (2 * scale)} ${viewport.width / scale} ${viewport.height / scale}`;
  const penAnchors = penPathProposal?.anchors ?? [];
  const firstPenAnchor = penAnchors[0]?.point;
  const penPointer = penPathProposal?.pointerPosition ?? null;
  const canClosePen = firstPenAnchor !== undefined && penPointer !== null &&
    penAnchors.length >= 3 &&
    Math.hypot(penPointer.x - firstPenAnchor.x, penPointer.y - firstPenAnchor.y) * scale <= 5;
  const penPathData = pathData([{
    anchors: penPointer === null || penAnchors.length === 0 || canClosePen
      ? penAnchors
      : [...penAnchors, {
        point: penPointer, incomingHandle: null, outgoingHandle: null, type: "corner",
      }],
    closed: canClosePen || penPathProposal?.closed === true,
  }]);
  const drawingPreview = gestureProposal?.drawing;
  const drawingBounds =
    drawingPreview === undefined
      ? null
      : drawingPreview.resolvedGeometry ?? {
          x: Math.min(
            drawingPreview.startPoint.x,
            drawingPreview.currentPoint.x,
          ),
          y: Math.min(
            drawingPreview.startPoint.y,
            drawingPreview.currentPoint.y,
          ),
          width: Math.abs(
            drawingPreview.startPoint.x - drawingPreview.currentPoint.x,
          ),
          height: Math.abs(
            drawingPreview.startPoint.y - drawingPreview.currentPoint.y,
          ),
        };
  const guidePreview = gestureProposal?.guide;
  const guideHalfWidth =
    view === undefined || viewport.width === 0
      ? 100000
      : viewport.width / (2 * scale);
  const guideHalfHeight =
    view === undefined || viewport.height === 0
      ? 100000
      : viewport.height / (2 * scale);

  return (
    <>
    <svg
      ref={svgRef}
      aria-hidden={
        proposal === null &&
        gestureProposal === null &&
        responsivePreview === null &&
        penPathProposal === null
      }
      data-canvas-gesture-preview="true"
      viewBox={viewBox}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: "100%",
        height: "100%",
        overflow: "visible",
        pointerEvents: "none",
      }}
    >
      {proposal !== null && connectionLabel !== null && (
        <g role="img" aria-label={connectionLabel}>
          <title>{connectionLabel}</title>
          <line
            x1={proposal.sourcePosition.x}
            y1={proposal.sourcePosition.y}
            x2={proposal.targetPosition.x}
            y2={proposal.targetPosition.y}
            stroke={
              proposal.valid
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
            strokeWidth={1.5 / scale}
            strokeDasharray={proposal.valid ? undefined : "4 3"}
            data-prototype-connection-preview="true"
          />
          <circle
            cx={proposal.sourcePosition.x}
            cy={proposal.sourcePosition.y}
            r={4 / scale}
            fill="var(--df-accent, #4f46c4)"
          />
          <circle
            cx={proposal.targetPosition.x}
            cy={proposal.targetPosition.y}
            r={4 / scale}
            fill={
              proposal.valid
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
          />
        </g>
      )}
      {responsivePreview?.showGeometry === true &&
        Object.entries(responsivePreview.geometry).map(([layerId, bounds]) => (
          <rect
            key={`responsive:${layerId}`}
            x={bounds.x}
            y={bounds.y}
            width={bounds.width}
            height={bounds.height}
            fill="none"
            stroke="var(--df-accent, #4f46c4)"
            strokeDasharray="5 3"
            strokeWidth={1 / scale}
            data-responsive-preview-layer={layerId}
          />
        ))}
      {responsivePreview !== null &&
        responsiveSpacingHighlight.map((bounds) => (
          <rect
            key={`responsive-spacing:${responsivePreview.frameId}:${responsivePreview.setting}:${bounds.key}`}
            x={bounds.x}
            y={bounds.y}
            width={bounds.width}
            height={bounds.height}
            fill="var(--df-accent, #4f46c4)"
            fillOpacity={0.18}
            stroke="var(--df-accent, #4f46c4)"
            strokeWidth={1 / scale}
            transform={spacingTransform}
            data-responsive-spacing-highlight={responsivePreview.setting}
          />
        ))}
      {gestureProposal !== null && gestureProposal.drawing === undefined &&
        (!gestureProposal.valid || gestureProposal.responsiveLayout === undefined) &&
        Object.keys(gestureProposal.geometry).map((key) => {
          const bounds = responsiveGestureGeometry?.[key] ?? gestureProposal.geometry[key]!;
          return (
          <rect
            key={`gesture:${key}`}
            x={bounds.x}
            y={bounds.y}
            width={bounds.width}
            height={bounds.height}
            fill="none"
            stroke={
              gestureProposal.valid && responsiveGestureError === undefined
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
            strokeDasharray="5 3"
            strokeWidth={1 / scale}
            data-gesture-preview-item={key}
          />
          );
        })}
      {gestureProposal?.marquee === undefined ? null : (
        <rect
          x={gestureProposal.marquee.bounds.x}
          y={gestureProposal.marquee.bounds.y}
          width={gestureProposal.marquee.bounds.width}
          height={gestureProposal.marquee.bounds.height}
          fill="rgba(87,84,214,0.08)"
          stroke="var(--df-accent, #4f46c4)"
          strokeDasharray="4 3"
          pointerEvents="none"
          data-marquee-selection="true"
        />
      )}
      {vectorPreview !== undefined && (
        <g data-vector-preview-layer={vectorPreview.layerId}>
          <path
            d={pathData(vectorPreview.renderSubpaths)}
            fill="none"
            stroke={
              vectorPreview.valid
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
            strokeWidth={1.5 / scale}
          />
          {vectorPreview.renderSubpaths.flatMap((subpath, subpathIndex) =>
            subpath.anchors.flatMap((anchor, anchorIndex) => {
              const handleNodes = [
                ["incoming", anchor.incomingHandle],
                ["outgoing", anchor.outgoingHandle],
              ] as const;
              return [
                ...handleNodes.flatMap(([name, handle]) => {
                  if (handle === null) {
                    return [];
                  }
                  const handlePoint = {
                    x: anchor.point.x + handle.x,
                    y: anchor.point.y + handle.y,
                  };
                  return [
                    <line
                      key={`${subpathIndex}:${anchorIndex}:${name}:line`}
                      x1={anchor.point.x}
                      y1={anchor.point.y}
                      x2={handlePoint.x}
                      y2={handlePoint.y}
                      stroke="var(--df-accent, #4f46c4)"
                      pointerEvents="none"
                    />,
                    <circle
                      key={`${subpathIndex}:${anchorIndex}:${name}:point`}
                      cx={handlePoint.x}
                      cy={handlePoint.y}
                      r={3 / scale}
                      fill="#fff"
                      stroke="var(--df-accent, #4f46c4)"
                      pointerEvents="none"
                    />,
                  ];
                }),
                <circle
                  key={`${subpathIndex}:${anchorIndex}:anchor`}
                  cx={anchor.point.x}
                  cy={anchor.point.y}
                  r={3.5 / scale}
                  fill="#fff"
                  stroke="var(--df-accent, #4f46c4)"
                  pointerEvents="none"
                />,
              ];
            }),
          )}
        </g>
      )}
      {booleanPreview !== undefined && (
        <g data-boolean-preview-operation={booleanPreview.operation}>
          <path
            d={pathData(booleanPreview.resultSubpaths)}
            fill="rgba(87,84,214,0.12)"
            fillRule="evenodd"
            stroke={
              booleanPreview.valid
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
            strokeWidth={1.5 / scale}
          />
          <title>
            {booleanPreview.valid
              ? `Boolean ${booleanPreview.operation} preview`
              : booleanPreview.reason ?? "Invalid Boolean preview"}
          </title>
        </g>
      )}
      {maskPreview !== undefined &&
        maskPreviewGeometry !== undefined &&
        maskPreviewClipId !== undefined &&
        maskBoundary !== undefined &&
        maskBoundaryBounds !== undefined && (
        <g data-mask-preview-boundary={maskPreview.boundaryLayerId}>
          <defs>
            <clipPath id={maskPreviewClipId}>
              {maskBoundary.kind === "ellipse" ? (
                <ellipse
                  cx={maskBoundaryBounds.x + maskBoundaryBounds.width / 2}
                  cy={maskBoundaryBounds.y + maskBoundaryBounds.height / 2}
                  rx={maskBoundaryBounds.width / 2}
                  ry={maskBoundaryBounds.height / 2}
                />
              ) : maskBoundary.kind === "vector-path" ? (
                <path
                  d={pathData(maskBoundary.subpaths)}
                  transform={`translate(${maskBoundaryBounds.x} ${maskBoundaryBounds.y}) rotate(${maskBoundary.transform.rotationDegrees})`}
                />
              ) : (
                <rect
                  x={maskBoundaryBounds.x}
                  y={maskBoundaryBounds.y}
                  width={maskBoundaryBounds.width}
                  height={maskBoundaryBounds.height}
                  rx={maskBoundary.kind === "rectangle" ? maskBoundary.appearance.cornerRadius : undefined}
                />
              )}
            </clipPath>
          </defs>
          <g clipPath={`url(#${maskPreviewClipId})`}>
            {maskPreview.contentLayerIds.map((layerId) => {
              const bounds = maskPreviewGeometry?.[layerId];
              return bounds === undefined ? null : (
                <rect
                  key={`mask-preview-content:${layerId}`}
                  x={bounds.x}
                  y={bounds.y}
                  width={bounds.width}
                  height={bounds.height}
                  fill="rgba(139,92,246,0.12)"
                  stroke="var(--df-secondary, #8b5cf6)"
                  strokeDasharray="2 2"
                  data-mask-preview-layer={layerId}
                />
              );
            })}
          </g>
          {maskBoundary.kind === "ellipse" ? (
            <ellipse
              cx={maskBoundaryBounds.x + maskBoundaryBounds.width / 2}
              cy={maskBoundaryBounds.y + maskBoundaryBounds.height / 2}
              rx={maskBoundaryBounds.width / 2}
              ry={maskBoundaryBounds.height / 2}
              fill="none"
              stroke="var(--df-accent, #4f46c4)"
              strokeDasharray="5 3"
              data-mask-preview-layer={maskPreview.boundaryLayerId}
            />
          ) : maskBoundary.kind === "vector-path" ? (
            <path
              d={pathData(maskBoundary.subpaths)}
              transform={`translate(${maskBoundaryBounds.x} ${maskBoundaryBounds.y}) rotate(${maskBoundary.transform.rotationDegrees})`}
              fill="none"
              stroke="var(--df-accent, #4f46c4)"
              strokeDasharray="5 3"
              data-mask-preview-layer={maskPreview.boundaryLayerId}
            />
          ) : (
            <rect
              x={maskBoundaryBounds.x}
              y={maskBoundaryBounds.y}
              width={maskBoundaryBounds.width}
              height={maskBoundaryBounds.height}
              rx={maskBoundary.kind === "rectangle" ? maskBoundary.appearance.cornerRadius : undefined}
              fill="none"
              stroke="var(--df-accent, #4f46c4)"
              strokeDasharray="5 3"
              data-mask-preview-layer={maskPreview.boundaryLayerId}
            />
          )}
        </g>
      )}
      {gestureProposal?.hierarchy !== undefined && (
        <g
          data-hierarchy-drop-parent={
            gestureProposal.hierarchy.destinationParentLayerId ?? "page-root"
          }
          data-hierarchy-drop-order={gestureProposal.hierarchy.siblingOrder}
        >
          {gestureProposal.hierarchy.insertionLine === undefined ? null : (
            <line
              x1={gestureProposal.hierarchy.insertionLine.start.x}
              y1={gestureProposal.hierarchy.insertionLine.start.y}
              x2={gestureProposal.hierarchy.insertionLine.end.x}
              y2={gestureProposal.hierarchy.insertionLine.end.y}
              stroke="var(--df-accent, #4f46c4)"
              strokeWidth={2 / scale}
            />
          )}
          <title>
            {gestureProposal.hierarchy.valid
              ? `Insert ${gestureProposal.hierarchy.draggedLayerIds.join(", ")} at position ${gestureProposal.hierarchy.siblingOrder}`
              : gestureProposal.hierarchy.reason ?? "Invalid layer destination"}
          </title>
        </g>
      )}
      {snapPreview !== undefined && activeSnapCandidate !== undefined ? (
        <g data-snap-preview-candidate={activeSnapCandidate.stableIdentity}>
          {activeSnapCandidate.guide === null ? null : (
            <line
              x1={
                activeSnapCandidate.guide.orientation === "vertical"
                  ? activeSnapCandidate.guide.coordinate
                  : (view?.center.x ?? 0) - viewport.width / (2 * scale)
              }
              x2={
                activeSnapCandidate.guide.orientation === "vertical"
                  ? activeSnapCandidate.guide.coordinate
                  : (view?.center.x ?? 0) + viewport.width / (2 * scale)
              }
              y1={
                activeSnapCandidate.guide.orientation === "horizontal"
                  ? activeSnapCandidate.guide.coordinate
                  : (view?.center.y ?? 0) - viewport.height / (2 * scale)
              }
              y2={
                activeSnapCandidate.guide.orientation === "horizontal"
                  ? activeSnapCandidate.guide.coordinate
                  : (view?.center.y ?? 0) + viewport.height / (2 * scale)
              }
              stroke="var(--df-accent, #4f46c4)"
              strokeWidth={1 / scale}
              data-snap-guide={activeSnapCandidate.stableIdentity}
            />
          )}
        </g>
      ) : null}
      {gestureProposal?.crop !== undefined ? (
        <g data-crop-preview-layer={gestureProposal.crop.layerId}>
          <rect
            x={gestureProposal.crop.proposedGeometry.x}
            y={gestureProposal.crop.proposedGeometry.y}
            width={gestureProposal.crop.proposedGeometry.width}
            height={gestureProposal.crop.proposedGeometry.height}
            fill="none"
            stroke={
              gestureProposal.crop.valid
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
            strokeDasharray="5 3"
          />
          <text
            x={gestureProposal.crop.proposedGeometry.x}
            y={gestureProposal.crop.proposedGeometry.y - 6}
            fill="var(--df-accent, #4f46c4)"
            fontSize={11 / scale}
          >
            Crop {gestureProposal.crop.sourceOffset.x.toFixed(1)}, {gestureProposal.crop.sourceOffset.y.toFixed(1)}
          </text>
        </g>
      ) : null}
      {drawingPreview !== undefined && drawingBounds !== null && (
        <rect
          x={drawingBounds.x}
          y={drawingBounds.y}
          width={drawingBounds.width}
          height={drawingBounds.height}
          fill={gestureProposal?.valid === false ? "rgba(180,35,24,0.12)" : "rgba(87,84,214,0.12)"}
          stroke={gestureProposal?.valid === false ? "var(--df-danger, #ad342a)" : "var(--df-accent, #4f46c4)"}
          strokeDasharray="4 3"
          pointerEvents="none"
          data-drawing-preview-tool={drawingPreview.tool}
          data-drawing-preview-valid={gestureProposal?.valid === true}
        />
      )}
      {guidePreview !== undefined && (
        <line
          x1={
            guidePreview.orientation === "vertical"
              ? guidePreview.coordinate
              : (view?.center.x ?? 0) - guideHalfWidth
          }
          x2={
            guidePreview.orientation === "vertical"
              ? guidePreview.coordinate
              : (view?.center.x ?? 0) + guideHalfWidth
          }
          y1={
            guidePreview.orientation === "horizontal"
              ? guidePreview.coordinate
              : (view?.center.y ?? 0) - guideHalfHeight
          }
          y2={
            guidePreview.orientation === "horizontal"
              ? guidePreview.coordinate
              : (view?.center.y ?? 0) + guideHalfHeight
          }
          stroke="var(--df-accent, #4f46c4)"
          strokeWidth={1 / scale}
          pointerEvents="none"
          data-guide-preview-id={guidePreview.guideId}
        />
      )}
      {gestureProposal?.placement !== undefined && (
        <g data-component-placement-preview="true">
          <circle
            cx={gestureProposal.placement.canvasPosition.x}
            cy={gestureProposal.placement.canvasPosition.y}
            r={5 / scale}
            fill={
              gestureProposal.valid
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
          />
          <text
            x={gestureProposal.placement.canvasPosition.x + 8}
            y={gestureProposal.placement.canvasPosition.y - 8}
            fill={
              gestureProposal.valid
                ? "var(--df-accent, #4f46c4)"
                : "var(--df-danger, #ad342a)"
            }
            fontSize={12 / scale}
          >
            {gestureProposal.valid
              ? gestureProposal.placement.parentLayerId === null
                ? "Insert at page root"
                : `Insert into ${gestureProposal.placement.parentLayerId}`
              : gestureProposal.reason ?? "Invalid component destination"}
          </text>
        </g>
      )}
      {penPathProposal !== null && penPathData !== "" && (
        <g data-pen-path-preview="true">
          <path
            d={penPathData}
            fill="none"
            stroke="var(--df-accent, #4f46c4)"
            strokeWidth={1.5 / scale}
          />
          {penAnchors.map(({ point }, index) => (
            <circle
              key={`pen-anchor:${index}`}
              cx={point.x}
              cy={point.y}
              r={(index === 0 && canClosePen ? 5 : 3) / scale}
              fill={index === 0 && canClosePen ? "#fff" : "var(--df-accent, #4f46c4)"}
              stroke="var(--df-accent, #4f46c4)"
              strokeWidth={1 / scale}
            />
          ))}
        </g>
      )}
    </svg>
    {onFeedbackChange === undefined && <FeedbackToastStack notices={feedbackMessage === undefined ? [] : [{
      id: "canvas-preview-feedback", severity: "error", message: feedbackMessage,
      onClose: () => setDismissedError(feedbackMessage),
    }]} />}
    </>
  );
}

// Keep the public preview-frame hooks grouped under their owning component.
// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace CanvasGesturePreviewFrame {
  export function renderLatestProposal(): void {
    publishLatestProposal();
  }

  export function requestAnimationFrame(): void {
    if (scheduledFrame !== null) {
      return;
    }

    scheduledFrame = globalThis.requestAnimationFrame(() => {
      scheduledFrame = null;
      renderLatestProposal();
    });
  }

  export function clearProposal(): void {
    if (scheduledFrame !== null) {
      globalThis.cancelAnimationFrame(scheduledFrame);
      scheduledFrame = null;
    }

    const state = useEditorUiStore.getState();

    if (state.prototypeConnectionProposal !== null) {
      state.setPrototypeConnectionProposal(null);
    }
    if (state.gesturePreviewProposal !== null) {
      state.setGesturePreviewProposal(null);
    }
    if (state.penPathProposal !== null) {
      state.setPenPathProposal(null);
    }

    if (scheduledFrame !== null) {
      globalThis.cancelAnimationFrame(scheduledFrame);
      scheduledFrame = null;
    }

    renderLatestProposal();
  }
}

//
