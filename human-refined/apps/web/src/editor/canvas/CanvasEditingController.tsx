import { isStraightOpenSubpath } from "../../../../../packages/design-core/geometry/line-stroke-geometry.js";
import { collectBooleanOperandIds } from "../../../../../packages/design-core/geometry/boolean-operands.js";
import { roundedRectanglePath } from "../../../../../packages/design-core/geometry/rounded-rectangle.js";
import { applyAlignedStroke } from "./AlignedStroke";
import { applyTextRangeStyle, rebaseTextRanges, type TextStyleRange } from "../../../../../packages/design-core/typography/text-runs";
import { fontLibraryVersion, subscribeFontLibrary } from "../../data/api/font-library-interface";
import { CanvasTextLines } from "./CanvasTextLines";
import { canvasViewportTile } from "./canvas-viewport-tile";
import { CanvasImageCache, type CanvasImageAsset, type CanvasImagePlacement } from "./canvas-image-cache";
import { componentRenderProjection } from "./component-render-projection";
import { freeze } from "immer";
import { VirtualRows } from "../../components/VirtualRows";
import { LayerSearchControls } from "../hierarchy/LayerSearchControls";
import { layerTreeProjection, emptyLayerFilter, type LayerTreeRow } from "../hierarchy/layer-tree-projection";
const layerRowKey = (row: LayerTreeRow): string => row.key;
import { resourceBudgets } from "../../../../../packages/design-core/resources/resource-budgets";
import { EditorObjectContextMenu, type EditorContextMenuItem } from "../components/EditorObjectContextMenu";
import { canEditLayerSubtree, hasLockedLayerPath, unlockedDeletionRoots } from "../hierarchy/layer-selection-locks";
import { resolveAddAutoLayout } from "../inspector/auto-layout-selection";
import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index";
import { recordSceneEdit, recordResolvedSceneEdit, sceneEditBase, recordedSceneEdit, recordedResolvedSceneEdit } from "../../../../../packages/design-core/scene/scene-edits";
import { produce } from "immer";
import { applyLayerAppearancePatch, orderedGradientStops, readLayerFill, withGradientAxis } from "../inspector/layer-appearance";
import { CanvasTextEditor } from "./CanvasTextEditor";
import { CanvasObjectFeedback, resolveCanvasFeedbackTarget } from "./CanvasObjectFeedback";
import {
  canvasNavigationShortcut, canvasZoomRangeMessage, clampCanvasZoom, fitCanvasBounds, isSupportedCanvasZoom,
  maxCanvasZoom, minCanvasZoom, zoomCanvasAt,
} from "./canvas-viewport-navigation";
import { CanvasLayerLabels } from "./CanvasLayerLabels";
import { resizeHandleCursor, rotateCursor, vectorAnchorCursor } from "./canvas-cursors";
import {
  canvasLocalBounds, canvasWorldBounds, canvasWorldMatrix, canvasTransformPoint, rectCorners,
  supportedResizeHandles, resizedBounds, resizeCanvasGeometry, rotateCanvasGeometry, canvasResizeMode, type ResizeHandle,
  canvasBoundsThroughMatrix, canvasLayerMatrix, composeCanvasMatrices, type CanvasMatrix,
} from "./canvas-transform-geometry";
import { useEditorWorkspaceTheme } from "../../theme/useEditorTheme";
import { editorChromeStyles } from "../../theme/editor-control-styles";
import { CanvasRuler } from "./CanvasRuler";
import { canvasRulerTicks, canvasRulerSize, type CanvasRulerTick } from "./canvas-ruler-ticks";
import { EditorUiIcon } from "../../components/EditorUiIcon";
import { CompactPropertyField as TextField } from "../components/CompactPropertyField";
import { EditorCommandIcon } from "../components/EditorCommandButton";
import { EditorCommandButton as Button } from "../components/EditorCommandButton";
import * as React from "react";
import {
  Box,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  GlobalStyles,
  IconButton,
  InputAdornment,
  Stack,
  Tab,
  Tabs,
  Tooltip,
  ThemeProvider,
  Typography,
} from "@mui/material";
import {
  Panel,
  PanelGroup,
  PanelResizeHandle,
  type ImperativePanelGroupHandle,
  type ImperativePanelHandle,
} from "react-resizable-panels";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  useBlocker,
} from "react-router-dom";

import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  BooleanGeometryOperation,
  CanvasDrawingTool,
  ComponentInstanceOverride,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  DesignPoint,
  TextLayerStyle,
  DesignRect,
  DesignSize,
  EditorDesignMode,
  ImageSourceIdentity,
  LayerFill,
  LayerDropShadow,
  LayerStroke,
  LogicalComponentDescendantIdentity,
  SrgbColor,
  VectorSubpath,
  VectorAnchor,
} from "../../models/design-primitives";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { ImageAssetOperationState } from "../../contracts/operation-state";
import type {
  BooleanPreviewProposal,
  CanvasGesturePreviewProposal,
  ComponentPlacementProposal,
  ComponentTreeOccurrenceReference,
  HierarchyPreviewProposal,
  MaskPreviewProposal,
  PenPathProposal,
  PrototypeConnectionProposal,
  ResponsiveLayoutGestureProposal,
  SnapPreviewCandidate,
  SnapPreviewProposal,
  VectorSegmentHoverProposal,
} from "../../contracts/editor-state";
import type {
  BrowserEditorContinuityProjection,
  EditorLayerSelectionReference,
} from "../../models/runtime-projections";
import type {
  AuthoredComponentDefinitionLayer,
  AuthoredBooleanLayer,
  AuthoredDesignLayerRecord,
  AuthoredPageGuideRecord,
  AuthoredFrameLayer,
  AuthoredImageLayer,
  AuthoredRectangleLayer,
  AuthoredEllipseLayer,
  AuthoredLineLayer,
  AuthoredTextLayer,
  AuthoredVectorPathLayer,
} from "../../models/authored-design";
import { DesignDocumentInterface } from "../../data/api/design-document-interface";
import { ImageAssetInterface } from "../../data/api/image-asset-interface";
import { DesignDocumentDraft } from "../design-document-draft";
import { DocumentPageManagementProcessor } from "../pages/document-page-management-processor";
import { EditorContinuity } from "../editor-continuity";
import {
  EDITOR_PANEL_RESIZE_HANDLE_WIDTH,
  editorPanelLayoutPercentages,
  editorPanelMinimumPercentages,
} from "../editor-panel-layout";
import { LayerHierarchyProcessor } from "../hierarchy/layer-hierarchy-processor";
import { getLayerHierarchyControlAvailability } from "../hierarchy/layer-hierarchy-control-availability";
import { PrototypeConfigurationProcessor } from "../prototype/prototype-configuration-processor";
import { ReusableComponentProcessor } from "../components/reusable-component-processor";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor";
import {
  SharedTextLayoutRules,
} from "../../../../../packages/design-core/text/shared-text-layout-rules";
import { PaperJsGeometryAdapter } from "../../../../../packages/renderer/geometry/paper-js-geometry-adapter";
import { CanvasGesturePreviewFrame } from "./CanvasGesturePreviewFrame";
import { EditorWorkspaceHeader, EditorToolDock } from "../EditorWorkspaceChrome";
import { DesignInspector } from "../inspector/DesignInspector";
import { ImageAssetsPanel } from "../images/ImageAssetsPanel";
import { InlinePageName } from "../pages/InlinePageName";
import { LayerTypeIcon } from "../hierarchy/LayerTypeIcon";
import {
  FeedbackToastStack,
  type FeedbackToastNotice,
} from "../../components/FeedbackToastStack";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore, type SelectedVectorAnchor } from "../../state/useEditorUiStore";

type ImageUploadIntent = Extract<
  ImageAssetOperationState,
  { state: "uploading" }
>["intent"];

const RULER_SIZE = canvasRulerSize;
const FRAME_PRESETS = [
  { name: "Desktop", width: 1440, height: 900 },
  { name: "Tablet", width: 768, height: 1024 },
  { name: "Phone", width: 390, height: 844 },
] as const;

function DrawingToolGlyph({ tool }: { tool: CanvasDrawingTool }): React.JSX.Element {
  let path: string;
  let filled = false;

  switch (tool) {
    case "select":
      path = "M5 3v17l4.1-4.1 3.1 6 2.1-1.1-3.1-6H18L5 3Z";
      filled = true;
      break;
    case "hand":
      path = "M9 11V6a1.5 1.5 0 0 1 3 0v5V5a1.5 1.5 0 0 1 3 0v6V7a1.5 1.5 0 0 1 3 0v5V9a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-2a6 6 0 0 1-4.2-1.8L4.7 16a1.8 1.8 0 0 1 2.5-2.6L9 15";
      break;
    case "section":
      path = "M4 8V4h7l2 3h7v13H4V8Z";
      break;
    case "frame":
      path = "M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M8 8h8v8H8z";
      break;
    case "rectangle":
      path = "M4.5 5.5h15v13h-15z";
      break;
    case "ellipse":
      path = "M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z";
      break;
    case "polygon":
      path = "m12 3.5 8 5v7l-8 5-8-5v-7l8-5Z";
      break;
    case "line":
      path = "m5 19 14-14M6 5v1m12 12h1";
      break;
    case "pen":
      path = "m14.5 5.5 4 4M5 19l1.2-4.8L16.8 3.6a1.8 1.8 0 0 1 2.6 2.6L8.8 16.8 5 19Zm1.2-4.8 4 4";
      break;
    case "text":
      path = "M5 5h14M12 5v14m-4 0h8";
      break;
    case "image":
      path = "M4.5 5.5h15v13h-15zM6.5 16l4-4 2.5 2.5 2-2 3.5 3.5M9 9h.01";
      break;
    default:
      path = "M5 5h14v14H5z";
      break;
  }

  return (
    <EditorUiIcon>
      <path
        d={path}
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </EditorUiIcon>
  );
}

type ComponentOccurrenceContext = {
  instanceId: AuthoredDesignLayerIdentity;
  overrides: ComponentInstanceOverride[];
};

type CanvasTransformGesture = {
  kind: "resize" | "rotate";
  pointerId: number;
  startPoint: DesignPoint;
  layerId: AuthoredDesignLayerIdentity;
  documentId: AuthoredDocumentIdentity;
  design: DesignCompositionSnapshot;
  bounds: DesignRect;
  handle?: ResizeHandle;
};

type Gesture =
  | {
      kind: "pan";
      pointerId: number;
      startClient: DesignPoint;
      startCenter: DesignPoint;
      zoomPercent: number;
    }
  | {
      kind: "gradient-endpoint";
      pointerId: number;
      documentId: AuthoredDocumentIdentity;
      design: DesignCompositionSnapshot;
      layerId: AuthoredDesignLayerIdentity;
      endpoint: "start" | "end";
      startPoint: DesignPoint;
    }
  | {
      kind: "move";
      pointerId: number;
      startClient: DesignPoint;
      startPoint: DesignPoint;
      layerId: AuthoredDesignLayerIdentity;
      layerIds: AuthoredDesignLayerIdentity[];
      documentId: AuthoredDocumentIdentity;
      design: DesignCompositionSnapshot;
    }
  | {
      kind: "marquee";
      pointerId: number;
      startPoint: DesignPoint;
      currentPoint: DesignPoint;
      pageId: AuthoredDesignPageIdentity;
      documentId: AuthoredDocumentIdentity;
      extendSelection: boolean;
      selectionAtStart: EditorLayerSelectionReference[];
      design: DesignCompositionSnapshot;
    }
  | {
      kind: "crop";
      pointerId: number;
      startPoint: DesignPoint;
      layerId: AuthoredDesignLayerIdentity;
    }
  | CanvasTransformGesture
  | {
      kind: "pen-anchor";
      pointerId: number;
      startPoint: DesignPoint;
      closing: boolean;
      previous: PenPathProposal | null;
    }
  | {
      kind: "vector-anchor";
      pointerId: number;
      documentId: AuthoredDocumentIdentity;
      vectorId: AuthoredDesignLayerIdentity;
      subpathIndex: number;
      anchorIndex: number;
      part: "point" | "incomingHandle" | "outgoingHandle";
      selectedAnchors: SelectedVectorAnchor[];
      startPoint: DesignPoint;
      design: DesignCompositionSnapshot;
    }
  | {
      kind: "draw";
      pointerId: number;
      startPoint: DesignPoint;
      currentPoint: DesignPoint;
      tool: Extract<
        CanvasDrawingTool,
        "frame" | "section" | "rectangle" | "ellipse" | "polygon" | "line" | "text"
      >;
      documentId: AuthoredDocumentIdentity;
      pageId: AuthoredDesignPageIdentity;
      layerId: AuthoredDesignLayerIdentity;
      parentLayerId: AuthoredDesignLayerIdentity | null;
      design: DesignCompositionSnapshot;
    }
  | {
      kind: "guide";
      pointerId: number;
      startPoint: DesignPoint;
      currentPoint: DesignPoint;
      guideId: string;
      pageId: AuthoredDesignPageIdentity;
      design: DesignCompositionSnapshot;
    }
  | {
      kind: "create-guide";
      pointerId: number;
      orientation: "vertical" | "horizontal";
      guideId: string;
      pageId: AuthoredDesignPageIdentity;
      documentId: AuthoredDocumentIdentity;
      design: DesignCompositionSnapshot;
    }
  | {
      kind: "prototype-connection";
      pointerId: number;
      sourceLayerId: AuthoredDesignLayerIdentity;
    }
  | {
      kind: "component-placement";
      pointerId: number;
      startClient: DesignPoint;
      documentId: AuthoredDocumentIdentity;
      assetId: ComponentDefinitionIdentity | ComponentVariantFamilyIdentity;
      memberId: ComponentVariantMemberIdentity | undefined;
    };

type InstanceTextTarget = Extract<EditorLayerSelectionReference, { kind: "component-descendant" }>;

type TextEditState = {
  instanceTarget?: InstanceTextTarget;
  documentId: AuthoredDocumentIdentity;
  layerId: AuthoredDesignLayerIdentity;
  originalText: string;
  draft: string;
  textRuns?: TextStyleRange[];
  range?: { start: number; end: number };
  caret: number;
};

type CropEditState = {
  documentId: AuthoredDocumentIdentity;
  layerId: AuthoredDesignLayerIdentity;
  sourceWidth: number;
  sourceHeight: number;
  initialOffset: DesignPoint;
};

type CanvasTransientState = {
  gesture: Gesture | null;
  selectedGuide: {
    documentId: AuthoredDocumentIdentity;
    pageId: AuthoredDesignPageIdentity;
    guideId: string;
  } | null;
  feedback: string | null;
  textEdit: TextEditState | null;
  cropEdit: CropEditState | null;
  cropProposal: DesignPoint | null;
  renameLayerId: AuthoredDesignLayerIdentity | null;
  renameDraft: string;
  pageNameDrafts: Record<string, string>;
  draggedPageId: AuthoredDesignPageIdentity | null;
  pageInsertionPosition: number | null;
  pendingPageDeletionId: AuthoredDesignPageIdentity | null;
  selectedBooleanOperandId: AuthoredDesignLayerIdentity | null;
  contextualControlVisibility: Record<string, boolean>;
  snapCandidate: SnapPreviewCandidate | null;
};

const initialTransientState: CanvasTransientState = {
  gesture: null,
  selectedGuide: null,
  feedback: null,
  textEdit: null,
  cropEdit: null,
  cropProposal: null,
  renameLayerId: null,
  renameDraft: "",
  pageNameDrafts: {},
  draggedPageId: null,
  pageInsertionPosition: null,
  pendingPageDeletionId: null,
  selectedBooleanOperandId: null,
  contextualControlVisibility: {},
  snapCandidate: null,
};

let transientState = initialTransientState;
const transientListeners = new Set<() => void>();

function subscribeTransient(listener: () => void): () => void {
  transientListeners.add(listener);
  return () => transientListeners.delete(listener);
}

function getTransientSnapshot(): CanvasTransientState {
  return transientState;
}

function updateTransient(
  update:
    | Partial<CanvasTransientState>
    | ((state: CanvasTransientState) => CanvasTransientState),
): void {
  if (typeof update !== "function" && Object.entries(update).every(([key, value]) =>
      Object.is(transientState[key as keyof CanvasTransientState], value))) return;
  const next =
    typeof update === "function"
      ? update(transientState)
      : { ...transientState, ...update };

  if (next === transientState) {
    return;
  }

  transientState = next;
  for (const listener of transientListeners) {
    listener();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCompositionSnapshot(
  value: unknown,
): value is DesignCompositionSnapshot {
  if (!isRecord(value) || !isRecord(value.prototype)) {
    return false;
  }

  return (
    Array.isArray(value.pages) &&
    isRecord(value.layers) &&
    Array.isArray(value.imageSourceIds) &&
    isRecord(value.componentDefinitions) &&
    isRecord(value.variantFamilies) &&
    isRecord(value.prototype.interactions)
  );
}

function proposalDesign(value: unknown): DesignCompositionSnapshot {
  if (isCompositionSnapshot(value)) {
    return value;
  }

  if (isRecord(value) && isCompositionSnapshot(value.design)) {
    return value.design;
  }

  throw new TypeError(
    "The processor did not return a complete authored design proposal.",
  );
}

function openDraft() {
  const projection = useDesignStore.getState().getOpenDesignDraftProjection();

  if (projection === null) {
    throw new Error("Canvas editing requires an open design.");
  }

  return projection;
}

function findLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord | undefined {
  const direct = design.layers[layerId]; return direct?.layerId === layerId ? direct : getDesignIndex(design).layers.get(layerId);
}

function findLayerEntry(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): [string, AuthoredDesignLayerRecord] | undefined {
  const direct = design.layers[layerId]; if (direct?.layerId === layerId) return [layerId, direct];
  const index = getDesignIndex(design); const layer = index.layers.get(layerId); const key = index.keys.get(layerId);
  return layer === undefined || key === undefined ? undefined : [key, layer];
}

function replaceLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
  replacement: AuthoredDesignLayerRecord,
): void {
  const entry = findLayerEntry(design, layerId);

  if (entry === undefined) {
    throw new Error(`Layer ${layerId} does not exist in the open design.`);
  }

  design.layers[entry[0]] = replacement;
}

function childrenOf(
  design: DesignCompositionSnapshot,
  parentId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord[] {
  return [...getDesignIndex(design).children.get(parentId) ?? []];
}

function rootsOfPage(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
): AuthoredDesignLayerRecord[] {
  return [...getDesignIndex(design).roots.get(pageId) ?? []];
}

function pageOf(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
) {
  const matches = design.pages.filter((page) => page.pageId === pageId);

  if (matches.length > 1) {
    throw new Error(`Page identity ${pageId} is duplicated.`);
  }

  return matches[0];
}

function identityTransform() {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

type Matrix = ReturnType<typeof identityTransform>;

function multiplyMatrix(left: Matrix, right: Matrix): Matrix {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function layerMatrix(layer: AuthoredDesignLayerRecord): Matrix {
  const radians = (layer.transform.rotationDegrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);

  return {
    a: cosine,
    b: sine,
    c: -sine,
    d: cosine,
    e: layer.transform.x,
    f: layer.transform.y,
  };
}

function transformPoint(matrix: Matrix, point: DesignPoint): DesignPoint {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  };
}

function transformVectorSubpaths(
  subpaths: VectorSubpath[],
  matrix: Matrix,
): VectorSubpath[] {
  const transformHandle = (handle: DesignPoint | null): DesignPoint | null =>
    handle === null
      ? null
      : {
          x: matrix.a * handle.x + matrix.c * handle.y,
          y: matrix.b * handle.x + matrix.d * handle.y,
        };

  return subpaths.map((subpath) => ({
    ...subpath,
    anchors: subpath.anchors.map((anchor) => ({
      ...anchor,
      point: transformPoint(matrix, anchor.point),
      incomingHandle: transformHandle(anchor.incomingHandle),
      outgoingHandle: transformHandle(anchor.outgoingHandle),
    })),
  }));
}

function worldMatrix(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
  active = new Set<AuthoredDesignLayerIdentity>(),
): Matrix {
  if (active.has(layerId)) {
    throw new Error("The authored layer hierarchy contains a cycle.");
  }

  active.add(layerId);
  const layer = findLayer(design, layerId);

  if (layer === undefined) {
    throw new Error(`Layer ${layerId} does not exist.`);
  }

  const parent =
    layer.parentLayerId === null
      ? identityTransform()
      : worldMatrix(design, layer.parentLayerId, active);

  active.delete(layerId);
  return multiplyMatrix(parent, layerMatrix(layer));
}

function inverseTransformPoint(matrix: Matrix, point: DesignPoint): DesignPoint {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  if (!Number.isFinite(determinant) || determinant === 0) {
    throw new Error("The indicated image placement parent has no inverse transform.");
  }

  const x = point.x - matrix.e;
  const y = point.y - matrix.f;
  return {
    x: (matrix.d * x - matrix.c * y) / determinant,
    y: (-matrix.b * x + matrix.a * y) / determinant,
  };
}

function resolveImageCanvasPlacementContext(
  target: EventTarget,
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
  point: DesignPoint,
): {
  parentLayerId: AuthoredDesignLayerIdentity | null;
  position: DesignPoint;
  insertionIndex: number;
} {
  const targetLayerId =
    target instanceof Element
      ? target.closest<SVGGElement>("[data-layer-id]")?.getAttribute("data-layer-id")
      : null;
  if (targetLayerId === null || targetLayerId === undefined) {
    return {
      parentLayerId: null,
      position: point,
      insertionIndex: rootsOfPage(design, pageId).length,
    };
  }

  const targetLayer = findLayer(
    design,
    targetLayerId as AuthoredDesignLayerIdentity,
  );
  if (targetLayer === undefined) {
    throw new Error("The indicated image placement target is unavailable.");
  }

  const parentLayerId =
    targetLayer.kind === "frame" ||
    targetLayer.kind === "component-definition" ||
    targetLayer.kind === "group"
      ? targetLayer.layerId
      : targetLayer.parentLayerId;
  const position =
    parentLayerId === null
      ? point
      : inverseTransformPoint(worldMatrix(design, parentLayerId), point);
  const insertionIndex =
    targetLayer.kind !== "frame" &&
    targetLayer.kind !== "component-definition" &&
    targetLayer.kind !== "group"
      ? targetLayer.siblingOrder
      : (() => {
          const result = new ResponsiveLayoutProcessor(undefined, design)
            .resolveImagePlacementInsertionIndex({
              pageId,
              parentLayerId: targetLayer.layerId,
              position,
            });
          if (!result.accepted) {
            throw new Error(result.reason);
          }
          return result.insertionIndex;
        })();
  return {
    parentLayerId,
    position,
    insertionIndex,
  };
}

function isAuthoredContainer(
  layer: AuthoredDesignLayerRecord,
): boolean {
  return (
    layer.kind === "frame" ||
    layer.kind === "component-definition" ||
    layer.kind === "group" ||
    layer.kind === "mask-group"
  );
}

function resolveDrawIntendedParent(
  target: EventTarget,
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
): AuthoredDesignLayerIdentity | null {
  const targetLayerId =
    target instanceof Element
      ? target.closest<SVGGElement>("[data-layer-id]")?.getAttribute("data-layer-id")
      : null;
  if (targetLayerId === null || targetLayerId === undefined) {
    return null;
  }

  const targetLayer = findLayer(
    design,
    targetLayerId as AuthoredDesignLayerIdentity,
  );
  if (targetLayer === undefined || targetLayer.pageId !== pageId) {
    return null;
  }

  return isAuthoredContainer(targetLayer)
    ? targetLayer.layerId
    : targetLayer.parentLayerId;
}

function componentDefinitionIdForInstance(
  design: DesignCompositionSnapshot,
  instance: Extract<AuthoredDesignLayerRecord, { kind: "component-instance" }>,
): ComponentDefinitionIdentity | undefined {
  const component = instance.component;
  if (component.kind === "definition") {
    return component.definitionId;
  }

  const family = Object.values(design.variantFamilies).find(
    (candidate) => candidate.familyId === component.familyId,
  );
  return family?.definitionIdsByMemberId[component.memberId];
}

function applyComponentInstanceOverrides(
  layer: AuthoredDesignLayerRecord,
  overrides: ComponentInstanceOverride[],
): AuthoredDesignLayerRecord {
  const logicalId = layer.logicalDescendantId;
  if (logicalId === undefined) {
    return layer;
  }

  return overrides.reduce<AuthoredDesignLayerRecord>((projected, override) => {
    if (override.descendantId !== logicalId) {
      return projected;
    }

    switch (override.property) {
      case "text":
        if (projected.kind !== "text") {
          throw new Error("A text override targets a non-text component descendant.");
        }
        return { ...projected, text: override.value };
      case "solid-fill": {
        const fill = {
          kind: "solid" as const,
          enabled: true,
          color: override.value,
        };
        if (
          projected.kind === "frame" ||
          projected.kind === "component-definition"
        ) {
          return { ...projected, background: fill };
        }
        if (
          projected.kind === "rectangle" ||
          projected.kind === "ellipse" ||
          projected.kind === "polygon" ||
          projected.kind === "vector-path" ||
          projected.kind === "boolean"
        ) {
          return {
            ...projected,
            appearance: { ...projected.appearance, fill },
          };
        }
        if (projected.kind === "text") return { ...projected, style: { ...projected.style, color: override.value } };
        throw new Error("A solid-fill override targets an unsupported component descendant.");
      }
      case "image-source":
        if (projected.kind !== "image") {
          throw new Error("An image-source override targets a non-image component descendant.");
        }
        return { ...projected, sourceId: override.value };
      case "visibility":
        return { ...projected, visible: override.value };
    }
  }, layer);
}

function layerSize(
  layer: AuthoredDesignLayerRecord,
  textRules: SharedTextLayoutRules,
  design: DesignCompositionSnapshot,
): DesignSize {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "image":
      return layer.size;
    case "line":
      return {
        width: Math.abs(layer.end.x - layer.start.x),
        height: Math.abs(layer.end.y - layer.start.y),
      };
    case "text":
      return textRules.measureTextDraft(layer, layer.text).size;
    case "component-instance": {
      const definition = componentOccurrenceRoot(design, layer);
      if (definition === undefined) {
        throw new Error("The component definition has no frame-sized root.");
      }
      const occurrence = componentRenderProjection(design, layer, definition.layerId);
      const root = occurrence.layers[definition.layerId];
      return root?.kind === "component-definition" ? root.size : definition.size;
    }
    case "group":
    case "mask-group":
    case "boolean":
    case "vector-path":
      return { width: 0, height: 0 };
  }
}

function localPoints(
  layer: AuthoredDesignLayerRecord,
  textRules: SharedTextLayoutRules,
  design: DesignCompositionSnapshot,
): DesignPoint[] {
  const size = layerSize(layer, textRules, design);

  switch (layer.kind) {
    case "line":
      return [layer.start, layer.end];
    case "vector-path":
      return layer.subpaths.flatMap((subpath) =>
        subpath.anchors.map((anchor) => anchor.point),
      );
    case "text":
    case "frame":
    case "component-definition":
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "image":
    case "component-instance":
      return [
        { x: 0, y: 0 },
        { x: size.width, y: 0 },
        { x: size.width, y: size.height },
        { x: 0, y: size.height },
      ];
    case "group":
    case "boolean":
    case "mask-group":
      return [];
  }
}

const authoredBoundsCache = new WeakMap<DesignCompositionSnapshot["layers"], Map<string, DesignRect>>();
function layerBounds(design: DesignCompositionSnapshot, id: AuthoredDesignLayerIdentity, text: SharedTextLayoutRules,
  active = new Set<AuthoredDesignLayerIdentity>()): DesignRect {
  if (!Object.isFrozen(design.layers)) return computeLayerBounds(design, id, text, active);
  let cache = authoredBoundsCache.get(design.layers); if (cache === undefined) { cache = new Map(); authoredBoundsCache.set(design.layers, cache); }
  const existing = cache.get(id); if (existing !== undefined) return existing;
  const bounds = computeLayerBounds(design, id, text, active); cache.set(id, bounds); return bounds;
}

function computeLayerBounds(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
  textRules: SharedTextLayoutRules,
  active = new Set<AuthoredDesignLayerIdentity>(),
): DesignRect {
  if (active.has(layerId)) {
    throw new Error("The authored layer hierarchy contains a cycle.");
  }

  active.add(layerId);
  const layer = findLayer(design, layerId);

  if (layer === undefined) {
    throw new Error(`Layer ${layerId} does not exist.`);
  }

  if (layer.kind === "vector-path" || layer.kind === "boolean") {
    active.delete(layerId);
    return new PaperJsGeometryAdapter().getAuthoredLayerBounds(design, layerId, null);
  }

  const descendants =
    layer.kind === "group" || layer.kind === "mask-group"
      ? childrenOf(design, layerId).map((child) =>
          layerBounds(design, child.layerId, textRules, active),
        )
      : [];

  active.delete(layerId);

  const points =
    descendants.length > 0
      ? descendants.flatMap((bounds) => [
          { x: bounds.x, y: bounds.y },
          { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
        ])
      : localPoints(layer, textRules, design).map((point) =>
          transformPoint(worldMatrix(design, layerId), point),
        );

  if (points.length === 0) {
    return {
      x: layer.transform.x,
      y: layer.transform.y,
      width: 0,
      height: 0,
    };
  }

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);

  return { x: left, y: top, width: right - left, height: bottom - top };
}

function normalizedBounds(
  start: DesignPoint,
  end: DesignPoint,
): DesignRect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

function isLayerAncestor(
  design: DesignCompositionSnapshot,
  ancestorId: AuthoredDesignLayerIdentity,
  layerId: AuthoredDesignLayerIdentity,
): boolean {
  let layer = findLayer(design, layerId);
  const visited = new Set<AuthoredDesignLayerIdentity>();
  while (layer?.parentLayerId !== null && layer?.parentLayerId !== undefined) {
    if (visited.has(layer.parentLayerId)) {
      return false;
    }
    if (layer.parentLayerId === ancestorId) {
      return true;
    }
    visited.add(layer.parentLayerId);
    layer = findLayer(design, layer.parentLayerId);
  }
  return false;
}

function isCanvasSelectionContainer(layer: AuthoredDesignLayerRecord): boolean {
  return layer.kind === "group" || layer.kind === "frame" || layer.kind === "component-definition";
}

/** A Layers-selected container owns hits through its descendants until entered. */
function resolveSelectedCanvasContainer(
  design: DesignCompositionSnapshot,
  hitId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerIdentity {
  const selection = useEditorUiStore.getState().continuity.selection ?? [];
  const selectedIds = new Set(selectedAuthoredLayerIds(selection));
  let layer = findLayer(design, hitId);
  const visited = new Set<AuthoredDesignLayerIdentity>();
  while (layer !== undefined && !visited.has(layer.layerId)) {
    if (selectedIds.has(layer.layerId) && (layer.layerId === hitId || isCanvasSelectionContainer(layer))) return layer.layerId;
    visited.add(layer.layerId);
    layer = layer.parentLayerId === null ? undefined : findLayer(design, layer.parentLayerId);
  }
  return hitId;
}

function resolveCanvasLayerHit(design: DesignCompositionSnapshot, target: EventTarget | null, tool: CanvasDrawingTool) {
  const element = target instanceof Element ? target.closest("[data-layer-id]") : null;
  const id = element?.getAttribute("data-layer-id") as AuthoredDesignLayerIdentity | null | undefined;
  if (id == null) return undefined;
  const occurrenceId = element?.getAttribute("data-component-instance-id") as AuthoredDesignLayerIdentity | null | undefined;
  let instanceId = occurrenceId;
  if (instanceId != null) {
    // A linked instance rendered inside another instance is part of the outer occurrence.
    for (let ancestor = element?.parentElement; ancestor != null; ancestor = ancestor.parentElement) {
      const owner = ancestor.getAttribute("data-component-instance-id") as AuthoredDesignLayerIdentity | null;
      if (owner !== null && owner === ancestor.getAttribute("data-layer-id")) instanceId = owner;
    }
  }
  const ownerId = instanceId ?? id;
  const owner = findLayer(design, ownerId);
  const parent = owner?.parentLayerId == null ? undefined : findLayer(design, owner.parentLayerId);
  const inUnenteredMask = parent?.kind === "mask-group" && parent.layerId !== useEditorUiStore.getState().maskChildEditContext;
  const hitId = inUnenteredMask ? parent.layerId : ownerId;
  const layerId = tool === "select" ? resolveSelectedCanvasContainer(design, hitId) : hitId;
  const descendantId = layerId !== instanceId || occurrenceId !== instanceId ? undefined
    : element?.getAttribute("data-logical-descendant-id") as LogicalComponentDescendantIdentity | null | undefined;
  return { layerId, layer: layerId === ownerId ? owner : findLayer(design, layerId), descendantId };
}

function updateCanvasHover(target: EventTarget | null): void {
  const state = useEditorUiStore.getState();
  const design = useDesignStore.getState().getOpenDesignDraftProjection()?.currentDesign;
  const hit = (state.continuity.activeTool ?? "select") === "select" && design !== undefined
    ? resolveCanvasLayerHit(design, target, "select")
    : undefined;
  const authoredHit = hit === undefined ? null : { kind: "authored-layer" as const, layerId: hit.layerId };
  const selected = hit !== undefined && selectedAuthoredLayerIds(state.continuity.selection ?? []).includes(hit.layerId);
  const hover = hit?.descendantId != null && !selected
    ? new ReusableComponentProcessor().resolveInstanceHit({ instanceId: hit.layerId, descendantId: hit.descendantId }) ?? authoredHit
    : authoredHit;
  if (JSON.stringify(state.hover) !== JSON.stringify(hover)) useEditorUiStore.setState({ hover });
}

function enterContainerContents(
  containerId: AuthoredDesignLayerIdentity,
  preferredDescendantId?: AuthoredDesignLayerIdentity,
): void {
  const design = openDraft().currentDesign;
  const container = findLayer(design, containerId);
  if (container === undefined || !isCanvasSelectionContainer(container) ||
      !isVisibleAndUnlockedThroughHierarchy(design, container, container.pageId)) return;
  let child = preferredDescendantId === undefined ? undefined : findLayer(design, preferredDescendantId);
  const visited = new Set<AuthoredDesignLayerIdentity>();
  while (child !== undefined && child.parentLayerId !== containerId && !visited.has(child.layerId)) {
    visited.add(child.layerId);
    child = child.parentLayerId === null ? undefined : findLayer(design, child.parentLayerId);
  }
  if (child === undefined || child.parentLayerId !== containerId ||
      !isVisibleAndUnlockedThroughHierarchy(design, child, container.pageId)) {
    child = childrenOf(design, containerId).find((candidate) =>
      isVisibleAndUnlockedThroughHierarchy(design, candidate, container.pageId));
  }
  if (child === undefined) return;
  setSelection([{ kind: "authored-layer", layerId: child.layerId }]);
  setFeedback(null);
}

function isVisibleAndUnlockedThroughHierarchy(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
  pageId: AuthoredDesignPageIdentity,
): boolean {
  let current: AuthoredDesignLayerRecord | undefined = layer;
  const visited = new Set<AuthoredDesignLayerIdentity>();
  while (current !== undefined) {
    if (
      visited.has(current.layerId) ||
      current.pageId !== pageId ||
      !current.visible ||
      current.locked
    ) {
      return false;
    }
    visited.add(current.layerId);
    current = current.parentLayerId === null
      ? undefined
      : findLayer(design, current.parentLayerId);
  }
  return true;
}

function canMoveCanvasSelection(
  design: DesignCompositionSnapshot,
  layerIds: readonly AuthoredDesignLayerIdentity[],
  hit: AuthoredDesignLayerRecord,
): boolean {
  return layerIds.includes(hit.layerId) && layerIds.every((id) => {
    const item = findLayer(design, id);
    return item !== undefined && isVisibleAndUnlockedThroughHierarchy(design, item, hit.pageId);
  });
}

function resolveMarqueeLayerIds(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
  bounds: DesignRect,
): AuthoredDesignLayerIdentity[] {
  const textRules = new SharedTextLayoutRules();
  const intersecting = Object.values(design.layers)
    .filter((layer) =>
      isVisibleAndUnlockedThroughHierarchy(design, layer, pageId),
    )
    .filter((layer) => {
      const candidate = layerBounds(design, layer.layerId, textRules);
      return (
        candidate.x <= bounds.x + bounds.width &&
        candidate.y <= bounds.y + bounds.height &&
        candidate.x + candidate.width >= bounds.x &&
        candidate.y + candidate.height >= bounds.y
      );
    })
    .sort((left, right) => {
      const depth = (layer: AuthoredDesignLayerRecord): number => {
        let count = 0;
        let parentId = layer.parentLayerId;
        while (parentId !== null) {
          const parent = findLayer(design, parentId);
          if (parent === undefined) {
            break;
          }
          count += 1;
          parentId = parent.parentLayerId;
        }
        return count;
      };
      return (
        depth(left) - depth(right) ||
        left.siblingOrder - right.siblingOrder ||
        left.layerId.localeCompare(right.layerId)
      );
    });

  const selected: AuthoredDesignLayerIdentity[] = [];
  for (const layer of intersecting) {
    if (
      !selected.some((ancestorId) =>
        isLayerAncestor(design, ancestorId, layer.layerId),
      )
    ) {
      selected.push(layer.layerId);
    }
  }
  return selected;
}

function normalizeMarqueeSelection(
  design: DesignCompositionSnapshot,
  selection: EditorLayerSelectionReference[],
): EditorLayerSelectionReference[] {
  const unique = new Map<string, EditorLayerSelectionReference>();
  for (const reference of selection) {
    unique.set(JSON.stringify(reference), reference);
  }
  const references = [...unique.values()];
  const referenceLayerId = (
    reference: EditorLayerSelectionReference,
  ): AuthoredDesignLayerIdentity =>
    reference.kind === "authored-layer"
      ? reference.layerId
      : reference.instanceId;

  return references.filter((reference) => {
    const layerId = referenceLayerId(reference);
    return !references.some((other) => {
      if (JSON.stringify(other) === JSON.stringify(reference)) {
        return false;
      }
      const otherLayerId = referenceLayerId(other);
      return (
        (layerId === otherLayerId &&
          reference.kind === "component-descendant" &&
          other.kind === "authored-layer") ||
        (layerId !== otherLayerId &&
          isLayerAncestor(design, otherLayerId, layerId))
      );
    });
  });
}

function resolveMarqueeSelection(
  gesture: Extract<Gesture, { kind: "marquee" }>,
  bounds: DesignRect,
): {
  selectedLayerIds: AuthoredDesignLayerIdentity[];
  selection: EditorLayerSelectionReference[];
} {
  const selectedLayerIds = resolveMarqueeLayerIds(
    gesture.design,
    gesture.pageId,
    bounds,
  );
  const baseSelection = gesture.extendSelection
    ? gesture.selectionAtStart
    : [];
  const selection = normalizeMarqueeSelection(gesture.design, [
    ...baseSelection,
    ...selectedLayerIds.map((layerId) => ({
      kind: "authored-layer" as const,
      layerId,
    })),
  ]);
  return { selectedLayerIds, selection };
}

function setFeedback(message: string | null): void {
  updateTransient({ feedback: message });
}

function writeContinuity(
  patch: Partial<BrowserEditorContinuityProjection>,
): void {
  useEditorUiStore.setState((state) => ({
    continuity: { ...state.continuity, ...patch },
  }));
}

function setView(view: BrowserEditorContinuityProjection["view"]): void {
  useEditorUiStore.getState().setViewport(view);
}

function setCanvasGesturePreview(
  geometry: Record<string, DesignRect>,
  valid = true,
  reason?: string,
  responsiveLayout?: ResponsiveLayoutGestureProposal,
  snap?: SnapPreviewProposal,
  boolean?: BooleanPreviewProposal,
  mask?: MaskPreviewProposal,
): void {
  if (valid && responsiveLayout !== undefined) {
    const resolved = new ResponsiveLayoutProcessor(undefined, responsiveLayout.baseDesign).resolveGestureCommand(responsiveLayout);
    if (!resolved.accepted) {
      valid = false;
      reason = resolved.reason ?? "The gesture cannot preserve this layout.";
    } else {
      const candidateDesign = resolved.command?.design ?? responsiveLayout.baseDesign;
      const unchangedLayout = candidateDesign === responsiveLayout.candidateDesign;
      const changed = recordedSceneEdit(candidateDesign, responsiveLayout.baseDesign);
      if (unchangedLayout && changed !== undefined) {
        recordResolvedSceneEdit(candidateDesign, responsiveLayout.baseDesign, changed);
      }
      responsiveLayout = { ...responsiveLayout, candidateDesign };
      if (!unchangedLayout) {
        const textRules = new SharedTextLayoutRules();
        geometry = Object.fromEntries(Object.entries(geometry).map(([id, bounds]) => [id,
          findLayer(candidateDesign, id as AuthoredDesignLayerIdentity) === undefined ? bounds : layerBounds(candidateDesign, id as AuthoredDesignLayerIdentity, textRules),
        ]));
      }
    }
  }

  useEditorUiStore.getState().setGesturePreviewProposal({
    geometry,
    valid,
    ...(reason === undefined ? {} : { reason }),
    ...(responsiveLayout === undefined ? {} : { responsiveLayout }),
    ...(snap === undefined ? {} : { snap }),
    ...(boolean === undefined ? {} : { boolean }),
    ...(mask === undefined ? {} : { mask }),
  });
}

function setSelection(selection: EditorLayerSelectionReference[]): void {
  const design = openDraft().currentDesign;
  const maskChildEditContext =
    useEditorUiStore.getState().maskChildEditContext;
  const normalizedSelection = selection.flatMap((reference) => {
    const memberLayerId =
      reference.kind === "authored-layer"
        ? reference.layerId
        : reference.instanceId;
    const containingMask = getDesignIndex(design).maskByMember.get(memberLayerId);
    return containingMask !== undefined &&
      containingMask.layerId !== maskChildEditContext
      ? [{ kind: "authored-layer" as const, layerId: containingMask.layerId }]
      : [reference];
  }).filter((reference, index, all) => {
    const identity =
      reference.kind === "authored-layer"
        ? `layer:${reference.layerId}`
        : `component:${reference.instanceId}:${reference.descendantId}`;
    return all.findIndex((candidate) =>
      candidate.kind === "authored-layer"
        ? `layer:${candidate.layerId}` === identity
        : `component:${candidate.instanceId}:${candidate.descendantId}` === identity,
    ) === index;
  });
  if (transientState.cropEdit !== null && !normalizedSelection.some((reference) =>
    reference.kind === "authored-layer" && reference.layerId === transientState.cropEdit?.layerId,
  )) {
    cancelGesture();
  }

  for (const reference of normalizedSelection) {
    if (reference.kind === "authored-layer") {
      if (findLayer(design, reference.layerId) === undefined) {
        throw new Error(`Layer ${reference.layerId} does not exist.`);
      }
      continue;
    }

    const instance = findLayer(design, reference.instanceId);

    if (instance === undefined || instance.kind !== "component-instance") {
      throw new Error(`Component instance ${reference.instanceId} does not exist.`);
    }

    new ReusableComponentProcessor().resolveTreeTarget({
      instanceId: reference.instanceId,
      descendantId: reference.descendantId,
    });
  }

  const patch: Partial<BrowserEditorContinuityProjection> = {
    selection: normalizedSelection,
  };
  const occurrenceIds = normalizedSelection.flatMap((reference) =>
    reference.kind === "component-descendant" ? [reference.instanceId] : [],
  );
  const ancestors = new Set(occurrenceIds);
  for (const reference of normalizedSelection) {
    let layer = findLayer(design, reference.kind === "authored-layer"
      ? reference.layerId : reference.instanceId);
    while (layer?.parentLayerId != null && !ancestors.has(layer.parentLayerId)) {
      ancestors.add(layer.parentLayerId);
      layer = findLayer(design, layer.parentLayerId);
    }
  }
  if (ancestors.size > 0) {
    patch.expandedLayerIds = Array.from(
      new Set([
        ...(useEditorUiStore.getState().continuity.expandedLayerIds ?? []),
      ...ancestors,
      ]),
    );
  }
  writeContinuity(patch);
  if (useEditorUiStore.getState().continuity.mode === "prototype") {
    const selected = normalizedSelection.length === 1 ? normalizedSelection[0] : undefined;
    const sourceId = selected?.kind === "authored-layer" ? selected.layerId : undefined;
    useEditorUiStore.setState((state) => {
      if (state.prototypeSourceLayerId === sourceId) {
        return state;
      }
      const continuity = { ...state.continuity };
      delete continuity.selectedPrototypeInteractionId;
      return {
        continuity,
        prototypeSourceLayerId: sourceId ?? null,
        prototypeInteractionDraft: null,
        prototypeConnectionProposal: null,
      };
    });
  }
  const activeVectorId = useEditorUiStore.getState().vectorEditTarget;
  if (
    activeVectorId !== null &&
    !normalizedSelection.some(
      (reference) =>
        reference.kind === "authored-layer" &&
        reference.layerId === activeVectorId,
    )
  ) {
    useEditorUiStore.setState({
      vectorEditTarget: null,
      selectedVectorAnchor: null,
      selectedVectorAnchors: [],
      hoveredVectorSegment: null,
    });
  }
}

function selectedAuthoredLayerIds(
  selection: EditorLayerSelectionReference[],
): AuthoredDesignLayerIdentity[] {
  return selection.flatMap((reference) =>
    reference.kind === "authored-layer" ? [reference.layerId] : [],
  );
}

function screenToDesign(
  client: DesignPoint,
  bounds: DOMRect,
  view: BrowserEditorContinuityProjection["view"],
): DesignPoint {
  const scale = view.zoomPercent / 100;

  return {
    x: view.center.x + (client.x - bounds.left - bounds.width / 2) / scale,
    y: view.center.y + (client.y - bounds.top - bounds.height / 2) / scale,
  };
}

function applyGestureEdgeAutoPan(
  event: React.PointerEvent<Element>,
  svg: SVGSVGElement,
): void {
  const view = useEditorUiStore.getState().continuity.view;
  if (view === undefined) {
    return;
  }

  const bounds = svg.getBoundingClientRect();
  const edgeSize = 36;
  const maximumStep = 12;
  const stepAt = (distance: number): number =>
    Math.min(maximumStep, Math.max(0, distance) * 0.35);
  let screenDeltaX = 0;
  let screenDeltaY = 0;
  if (event.clientX < bounds.left + edgeSize) {
    screenDeltaX = -stepAt(bounds.left + edgeSize - event.clientX);
  } else if (event.clientX > bounds.right - edgeSize) {
    screenDeltaX = stepAt(event.clientX - (bounds.right - edgeSize));
  }
  if (event.clientY < bounds.top + edgeSize) {
    screenDeltaY = -stepAt(bounds.top + edgeSize - event.clientY);
  } else if (event.clientY > bounds.bottom - edgeSize) {
    screenDeltaY = stepAt(event.clientY - (bounds.bottom - edgeSize));
  }
  if (screenDeltaX === 0 && screenDeltaY === 0) {
    return;
  }

  const scale = view.zoomPercent / 100;
  setView({
    ...view,
    center: {
      x: view.center.x + screenDeltaX / scale,
      y: view.center.y + screenDeltaY / scale,
    },
  });
}

function vectorSegmentHoverFromEvent(
  event: React.PointerEvent<Element>,
  svg: SVGSVGElement,
  design: DesignCompositionSnapshot,
  vectorId: AuthoredDesignLayerIdentity,
): VectorSegmentHoverProposal | null {
  const target = event.target instanceof Element
    ? event.target.closest<SVGPathElement>("[data-vector-edit-segment]")
    : null;
  if (
    target === null ||
    target.getAttribute("data-vector-edit-layer-id") !== vectorId
  ) {
    return null;
  }

  const segmentId = target.getAttribute("data-vector-edit-segment-index");
  const segmentIndex = segmentId === null ? Number.NaN : Number(segmentId);
  const vector = findLayer(design, vectorId);
  const view = useEditorUiStore.getState().continuity.view;
  if (
    vector === undefined ||
    vector.kind !== "vector-path" ||
    segmentId === null ||
    !Number.isSafeInteger(segmentIndex) ||
    segmentIndex < 0 ||
    view === undefined
  ) {
    return null;
  }

  const canvasPosition = screenToDesign(
    { x: event.clientX, y: event.clientY },
    svg.getBoundingClientRect(),
    view,
  );
  return {
    vectorId,
    segmentId,
    canvasPosition,
    pointerPosition:
      vector.parentLayerId === null
        ? canvasPosition
        : inverseTransformPoint(
            worldMatrix(design, vector.parentLayerId),
            canvasPosition,
          ),
  };
}

function pathSegmentData(
  start: VectorSubpath["anchors"][number],
  end: VectorSubpath["anchors"][number],
): string {
  const outgoing = start.outgoingHandle ?? { x: 0, y: 0 };
  const incoming = end.incomingHandle ?? { x: 0, y: 0 };
  return start.outgoingHandle !== null || end.incomingHandle !== null
    ? `M ${start.point.x} ${start.point.y} C ${start.point.x + outgoing.x} ${start.point.y + outgoing.y} ${end.point.x + incoming.x} ${end.point.y + incoming.y} ${end.point.x} ${end.point.y}`
    : `M ${start.point.x} ${start.point.y} L ${end.point.x} ${end.point.y}`;
}

function designToScreen(
  point: DesignPoint,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
  view: BrowserEditorContinuityProjection["view"],
): DesignPoint {
  const scale = view.zoomPercent / 100;

  return {
    x: bounds.left + bounds.width / 2 + (point.x - view.center.x) * scale,
    y: bounds.top + bounds.height / 2 + (point.y - view.center.y) * scale,
  };
}

function commitDesign(next: DesignCompositionSnapshot): void {
  if (!isCompositionSnapshot(next)) {
    throw new TypeError("A canvas edit must be a complete design composition.");
  }

  const current = openDraft();

  if (current.currentDesign === next) {
    return;
  }

  new DesignDocumentDraft().commitValidatedCommand(next);
}

function commitProcessorResult(
  result: unknown,
  operation: string,
  selectionAfter?: EditorLayerSelectionReference[],
): boolean {
  if (!isRecord(result) || typeof result.accepted !== "boolean") {
    throw new TypeError(`${operation} returned an invalid result.`);
  }

  if (!result.accepted) {
    if (typeof result.reason === "string") {
      setFeedback(result.reason);
    } else if (
      isRecord(result.issue) &&
      typeof result.issue.message === "string"
    ) {
      setFeedback(result.issue.message);
    } else {
      throw new Error(`${operation} was rejected without its required reason.`);
    }

    return false;
  }

  if (result.command === undefined) {
    setFeedback(null);
    return true;
  }

  const next = proposalDesign(result.command);
  commitDesign(next);

  if (selectionAfter !== undefined) {
    setSelection(selectionAfter);
  }

  setFeedback(null);
  return true;
}

function colorCss(color: SrgbColor): string {
  return `rgba(${Math.round(color.red * 255)},${Math.round(
    color.green * 255,
  )},${Math.round(color.blue * 255)},${color.alpha})`;
}

function fillValue(
  fill: LayerFill | null,
  gradientId: string,
): string {
  if (fill === null || !fill.enabled) {
    return "none";
  }

  return fill.kind === "solid" ? colorCss(fill.color) : `url(#${gradientId})`;
}

function polygonSvgPoints(size: DesignSize, sides: number): string {
  return Array.from({ length: sides }, (_, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / sides;
    return `${size.width * (1 + Math.cos(angle)) / 2},${size.height * (1 + Math.sin(angle)) / 2}`;
  }).join(" ");
}

function pathData(subpaths: VectorSubpath[]): string {
  return subpaths
    .map((subpath) => {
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
          const firstHandle = start.outgoingHandle ?? { x: 0, y: 0 };
          const secondHandle = end.incomingHandle ?? { x: 0, y: 0 };
          path += ` C ${
            start.point.x + firstHandle.x
          } ${start.point.y + firstHandle.y} ${
            end.point.x + secondHandle.x
          } ${end.point.y + secondHandle.y} ${end.point.x} ${end.point.y}`;
        } else {
          path += ` L ${end.point.x} ${end.point.y}`;
        }
      }

      return `${path}${subpath.closed ? " Z" : ""}`;
    })
    .join(" ");
}

function appearanceFill(
  layer: AuthoredDesignLayerRecord,
): LayerFill | null {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return layer.background;
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return layer.appearance.fill;
    default:
      return null;
  }
}

function layerStroke(layer: AuthoredDesignLayerRecord): LayerStroke | null {
  const stroke = "stroke" in layer ? layer.stroke : "appearance" in layer ? layer.appearance.stroke : null;
  return stroke?.enabled === false ? null : stroke;
}

function layerShadow(layer: AuthoredDesignLayerRecord): LayerDropShadow | null {
  const shadow = "shadow" in layer ? layer.shadow : "appearance" in layer ? layer.appearance.shadow : null;
  return shadow?.enabled === false ? null : shadow;
}

function strokeDashArray(stroke: LayerStroke | null): string | undefined {
  return stroke?.dash === null || stroke === null
    ? undefined
    : `${stroke.dash.dashLength} ${stroke.dash.gapLength}`;
}

function shadowFilterDefinition(
  shadow: LayerDropShadow,
  id: string,
): React.ReactElement {
  return (
    <filter id={id} x="-60%" y="-60%" width="220%" height="220%">
      <feDropShadow
        dx={shadow.offsetX}
        dy={shadow.offsetY}
        stdDeviation={shadow.blur / 2}
        floodColor={colorCss({ ...shadow.color, alpha: 1 })}
        floodOpacity={shadow.color.alpha}
      />
    </filter>
  );
}

function closedShapeElement(
  boundary: AuthoredDesignLayerRecord,
  textRules: SharedTextLayoutRules,
  design: DesignCompositionSnapshot,
): React.JSX.Element {
  const { x, y, rotationDegrees } = boundary.transform;
  const transform = `translate(${x} ${y}) rotate(${rotationDegrees})`;

  switch (boundary.kind) {
    case "ellipse": {
      const rx = boundary.size.width / 2;
      const ry = boundary.size.height / 2;
      return <ellipse cx={rx} cy={ry} rx={rx} ry={ry} transform={transform} />;
    }
    case "vector-path":
      return <path d={pathData(boundary.subpaths)} clipRule="evenodd" transform={transform} />;
    case "polygon":
      return <polygon points={polygonSvgPoints(boundary.size, boundary.sides)} transform={transform} />;
    default: {
      const { width, height } = layerSize(boundary, textRules, design);
      return (
        <path
          d={roundedRectanglePath({ width, height }, boundary.kind === "rectangle" ? boundary.appearance.cornerRadius ?? 0 : 0, boundary.kind === "rectangle" ? boundary.appearance.cornerRadii : undefined)}
          transform={transform}
        />
      );
    }
  }
}

function createSvgLayer(
  layer: AuthoredDesignLayerRecord,
  design: DesignCompositionSnapshot,
  images: ReadonlyMap<string, CanvasImageAsset>,
  textRules: SharedTextLayoutRules,
  geometry: PaperJsGeometryAdapter,
  instancePath: ReadonlySet<string>,
  occurrence: ComponentOccurrenceContext | undefined,
  booleanOperandIds: ReadonlySet<AuthoredDesignLayerIdentity>,
  visibleIds?: ReadonlySet<string>,
): React.ReactNode {
  if (occurrence === undefined && visibleIds !== undefined && !visibleIds.has(layer.layerId)) return null;
  if (occurrence !== undefined) {
    layer = applyComponentInstanceOverrides(layer, occurrence.overrides);
  }

  if (booleanOperandIds.has(layer.layerId)) {
    return null;
  }

  const cropPreview =
    layer.kind === "image" &&
    transientState.cropEdit?.layerId === layer.layerId &&
    transientState.cropProposal !== null;
  if (
    cropPreview &&
    layer.kind === "image" &&
    transientState.cropProposal !== null
  ) {
    layer = { ...layer, cropSourceOffset: transientState.cropProposal };
  }

  if (!layer.visible) {
    return null;
  }

  const occurrenceAttributes =
    occurrence === undefined
      ? {}
      : {
          "data-component-instance-id": occurrence.instanceId,
          ...(layer.logicalDescendantId === undefined
            ? {}
            : {
                "data-logical-descendant-id": layer.logicalDescendantId,
              }),
        };

  const gradientIdentity =
    occurrence === undefined
      ? layer.layerId
      : `${occurrence.instanceId}-${layer.layerId}`;
  const gradientId = `gradient-${String(gradientIdentity).replace(/[^a-zA-Z0-9_-]/gu, "")}`;
  const fill = appearanceFill(layer);
  const stroke = layerStroke(layer);
  const children = childrenOf(design, layer.layerId);
  const childNodes = (): React.ReactNode => {
    const contents = children.map((child) =>
      createSvgLayer(
        child,
        design,
        images,
        textRules,
        geometry,
        instancePath,
        occurrence,
        booleanOperandIds,
        visibleIds,
      ),
    );
    if ((layer.kind !== "frame" && layer.kind !== "component-definition") ||
        !layer.clipContent) {
      return contents;
    }

    const clipId = `${gradientId}-children`;
    return (
      <>
        <defs>
          <clipPath id={clipId}>
            <path d={roundedRectanglePath(layer.size, layer.cornerRadius, layer.cornerRadii)} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>{contents}</g>
      </>
    );
  };

  if (layer.kind === "boolean") {
    const operands = layer.operandLayerIds.map((operandId) => {
      const operand = findLayer(design, operandId);

      if (operand === undefined) {
        throw new Error(`Boolean operand ${operandId} does not exist.`);
      }

      return operand;
    });
    const result = geometry.recomputeBooleanPreview(layer.operation, operands, design.layers);

    if (result.status === "failure") {
      throw new Error(result.reason);
    }

    const shadow = layerShadow(layer);
    const shadowId = gradientId.replace(/^gradient-/u, "shadow-");

    return (
      <g
        key={layer.layerId}
        data-layer-id={layer.layerId}
        {...occurrenceAttributes}
        opacity={layer.opacityPercent / 100}
        pointerEvents="visiblePainted"
      >
        {fill?.kind === "linear-gradient" && fill.enabled ? (
          <defs>
            <linearGradient
              id={gradientId}
              gradientUnits="userSpaceOnUse"
              x1={fill.start.x}
              y1={fill.start.y}
              x2={fill.end.x}
              y2={fill.end.y}
            >
              {orderedGradientStops(fill.stops).map((stop, index) => (
                <stop
                  key={`${stop.positionPercent}-${index}`}
                  offset={`${stop.positionPercent}%`}
                  stopColor={colorCss(stop.color)}
                />
              ))}
            </linearGradient>
          </defs>
        ) : null}
        {shadow === null ? null : (
          <defs>{shadowFilterDefinition(shadow, shadowId)}</defs>
        )}
        {applyAlignedStroke(
        <path
          d={pathData(result.value.subpaths)}
          fill={fillValue(fill, gradientId)}
          fillRule="evenodd"
          stroke={stroke === null ? "none" : colorCss(stroke.color)}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
          filter={shadow === null ? undefined : `url(#${shadowId})`}
        />
        , stroke, gradientId)}
      </g>
    );
  }

  if (layer.kind === "mask-group") {
    const boundary = findLayer(design, layer.boundaryLayerId);

    if (boundary === undefined) {
      throw new Error(`Mask boundary ${layer.boundaryLayerId} does not exist.`);
    }

    const clipId = `clip-${gradientIdentity.replace(/[^a-zA-Z0-9_-]/gu, "")}`;
    const clipShape = closedShapeElement(boundary, textRules, design);

    return (
      <g
        key={layer.layerId}
        data-layer-id={layer.layerId}
        {...occurrenceAttributes}
        transform={`translate(${layer.transform.x} ${layer.transform.y}) rotate(${layer.transform.rotationDegrees})`}
        opacity={layer.opacityPercent / 100}
      >
        <defs>
          <clipPath id={clipId}>{clipShape}</clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          {layer.contentLayerIds.map((contentId) => {
            const content = findLayer(design, contentId);

            if (content === undefined) {
              throw new Error(`Mask content ${contentId} does not exist.`);
            }

            return createSvgLayer(
              content,
              design,
              images,
              textRules,
              geometry,
              instancePath,
              occurrence,
              booleanOperandIds,
              visibleIds,
            );
          })}
        </g>
      </g>
    );
  }

  if (layer.kind === "component-instance") {
    const definitionId = componentDefinitionIdForInstance(design, layer);
    const definition = Object.values(design.componentDefinitions).find(
      (candidate) => candidate.definitionId === definitionId,
    );

    if (definition === undefined) {
      throw new Error("A component instance references a missing definition.");
    }

    const rootLayer = findLayer(design, definition.rootLayerId);

    if (rootLayer === undefined || rootLayer.kind !== "component-definition") {
      throw new Error("A component definition has no authored root layer.");
    }

    if (instancePath.has(rootLayer.layerId)) {
      throw new Error("The component definition hierarchy contains a cycle.");
    }

    const occurrenceDesign = componentRenderProjection(design, layer, rootLayer.layerId);
    const root = findLayer(occurrenceDesign, rootLayer.layerId);
    if (root?.kind !== "component-definition") {
      throw new Error("The resolved component has no frame-sized root.");
    }

    const nextPath = new Set(instancePath);
    nextPath.add(root.layerId);
    const rootStroke = layerStroke(root);
    const rootShadow = layerShadow(root);
    const rootGradientId = `${gradientId}-root`;
    const rootShadowId = `${gradientId.replace(/^gradient-/u, "shadow-")}-root`;
    const rootClipId = `${gradientId}-root-clip`;
    const occurrenceChildren = childrenOf(occurrenceDesign, root.layerId).map((child) =>
      createSvgLayer(
        child,
        occurrenceDesign,
        images,
        textRules,
        geometry,
        nextPath,
        { instanceId: layer.layerId, overrides: layer.overrides },
        booleanOperandIds,
        visibleIds,
      ),
    );

    return (
      <g
        key={layer.layerId}
        data-layer-id={layer.layerId}
        data-component-instance-id={layer.layerId}
        transform={`translate(${layer.transform.x} ${layer.transform.y}) rotate(${layer.transform.rotationDegrees})`}
        opacity={layer.opacityPercent * root.opacityPercent / 10000}
      >
        {root.background?.kind === "linear-gradient" && root.background.enabled ? (
          <defs>
            <linearGradient
              id={rootGradientId}
              gradientUnits="userSpaceOnUse"
              x1={root.background.start.x}
              y1={root.background.start.y}
              x2={root.background.end.x}
              y2={root.background.end.y}
            >
              {orderedGradientStops(root.background.stops).map((stop, index) => (
                <stop
                  key={`${stop.positionPercent}-${index}`}
                  offset={`${stop.positionPercent}%`}
                  stopColor={colorCss(stop.color)}
                />
              ))}
            </linearGradient>
          </defs>
        ) : null}
        {rootShadow === null ? null : (
          <defs>{shadowFilterDefinition(rootShadow, rootShadowId)}</defs>
        )}
        {applyAlignedStroke(
        <path
          d={roundedRectanglePath(root.size, root.cornerRadius, root.cornerRadii)}
          fill={fillValue(root.background, rootGradientId)}
          stroke={rootStroke === null ? "none" : colorCss(rootStroke.color)}
          strokeWidth={rootStroke?.width}
          strokeDasharray={strokeDashArray(rootStroke)}
          filter={rootShadow === null ? undefined : `url(#${rootShadowId})`}
        />
        , rootStroke, rootGradientId)}
        {root.clipContent ? (
          <>
            <defs>
              <clipPath id={rootClipId}>
                <path d={roundedRectanglePath(root.size, root.cornerRadius, root.cornerRadii)} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${rootClipId})`}>{occurrenceChildren}</g>
          </>
        ) : occurrenceChildren}
      </g>
    );
  }

  const transform = `translate(${layer.transform.x} ${layer.transform.y}) rotate(${layer.transform.rotationDegrees})`;
  const common = {
    "data-layer-id": layer.layerId,
    ...occurrenceAttributes,
    transform,
    opacity: layer.opacityPercent / 100,
  };
  const shadow = layerShadow(layer);
  const shadowId = gradientId.replace(/^gradient-/u, "shadow-");
  const shadowDefinition =
    shadow === null ? null : (
      <defs>{shadowFilterDefinition(shadow, shadowId)}</defs>
    );
  const filteredContent = (content: React.ReactNode): React.ReactNode => (
    <g filter={shadow === null ? undefined : `url(#${shadowId})`}>
      {content}
    </g>
  );

  if (fill?.kind === "linear-gradient" && fill.enabled) {
    return (
      <g key={layer.layerId} {...common}>
        <defs>
          <linearGradient
            id={gradientId}
            gradientUnits="userSpaceOnUse"
            x1={fill.start.x}
            y1={fill.start.y}
            x2={fill.end.x}
            y2={fill.end.y}
          >
            {orderedGradientStops(fill.stops).map((stop, index) => (
              <stop
                key={`${stop.positionPercent}-${index}`}
                offset={`${stop.positionPercent}%`}
                stopColor={colorCss(stop.color)}
              />
            ))}
          </linearGradient>
        </defs>
        {shadowDefinition}
        {filteredContent(
          createSvgLayerContent(
            layer,
            images,
            textRules,
            gradientId,
            false,
          ),
        )}
        {childNodes()}
      </g>
    );
  }

  return (
    <g key={layer.layerId} {...common}>
      {shadowDefinition}
      {filteredContent(
        createSvgLayerContent(
          layer,
          images,
          textRules,
          gradientId,
          false,
          true,
          occurrence?.instanceId,
        ),
      )}
      {childNodes()}
    </g>
  );
}

function createSvgLayerContent(
  layer: AuthoredDesignLayerRecord, images: ReadonlyMap<string, CanvasImageAsset>, textRules: SharedTextLayoutRules,
  gradientId: string, cropPreview = false, allowTextEditor = false, occurrenceInstanceId?: AuthoredDesignLayerIdentity,
): React.ReactNode {
  return applyAlignedStroke(createSvgLayerContentRaw(layer, images, textRules, gradientId, cropPreview, allowTextEditor, occurrenceInstanceId), layerStroke(layer), gradientId);
}

function createSvgLayerContentRaw(
  layer: AuthoredDesignLayerRecord,
  images: ReadonlyMap<string, CanvasImageAsset>,
  textRules: SharedTextLayoutRules,
  gradientId: string,
  cropPreview = false,
  allowTextEditor = false,
  occurrenceInstanceId?: AuthoredDesignLayerIdentity,
): React.ReactNode {
  const fill = appearanceFill(layer);
  const stroke = layerStroke(layer);
  const fillPaint = fillValue(fill, gradientId);
  const strokePaint = stroke === null ? "none" : colorCss(stroke.color);

  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return (
        <path
          d={roundedRectanglePath(layer.size, layer.cornerRadius, layer.cornerRadii)}
          fill={fillPaint}
          pointerEvents="all"
          stroke={layer.kind === "frame" && layer.containerRole === "section" ? "#c4c8ce" : strokePaint}
          vectorEffect={layer.kind === "frame" && layer.containerRole === "section" ? "non-scaling-stroke" : undefined}
          strokeWidth={layer.kind === "frame" && layer.containerRole === "section" ? 1 : stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    case "rectangle":
      return (
        <path
          d={roundedRectanglePath(layer.size, layer.appearance.cornerRadius ?? 0, layer.appearance.cornerRadii)}
          fill={fillPaint}
          pointerEvents="all"
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    case "ellipse":
      return (
        <ellipse
          cx={layer.size.width / 2}
          cy={layer.size.height / 2}
          rx={layer.size.width / 2}
          ry={layer.size.height / 2}
          fill={fillPaint}
          pointerEvents="all"
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    case "polygon":
      return (
        <polygon
          points={polygonSvgPoints(layer.size, layer.sides)}
          fill={fillPaint}
          pointerEvents="all"
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    case "line":
      return (
        <line
          x1={layer.start.x}
          y1={layer.start.y}
          x2={layer.end.x}
          y2={layer.end.y}
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
          strokeLinecap={layer.stroke.cap ?? "butt"}
          pointerEvents="stroke"
        />
      );
    case "vector-path":
      return (
        <>
          <path
            d={pathData(layer.subpaths.filter((subpath) => subpath.closed))}
            fill={fillPaint}
            fillRule="evenodd"
          />
          <path
            d={pathData(layer.subpaths)}
            fill="none"
            stroke={strokePaint}
            strokeWidth={stroke?.width}
            strokeDasharray={strokeDashArray(stroke)}
            strokeLinecap={stroke?.cap ?? "butt"}
          />
        </>
      );
    case "text": {
      const currentEdit = transientState.textEdit;
      const edit = allowTextEditor && currentEdit?.layerId === layer.layerId &&
        currentEdit.instanceTarget?.instanceId === occurrenceInstanceId &&
        (currentEdit.instanceTarget === undefined || currentEdit.instanceTarget.descendantId === layer.logicalDescendantId)
        ? currentEdit : null;
      const editingLayer = edit?.instanceTarget === undefined && edit ? { ...layer, textRuns: edit.textRuns } : layer;
      const layout = textRules.measureTextDraft(editingLayer, edit?.draft ?? layer.text);
      if (edit !== null) {
        return (
          <CanvasTextEditor
            layer={editingLayer}
            value={edit.draft}
            initialCaret={edit.caret}
            layout={layout}
            onInput={(value) => CanvasEditingController.editTextContent(layer, value)}
            onCancel={cancelTextEdit}
            onSelect={(start, end) => {
              const current = transientState.textEdit;
              if (current?.layerId === layer.layerId && (current.range?.start !== start || current.range?.end !== end)) {
                updateTransient({ textEdit: { ...current, range: { start, end } } });
              }
            }}
          />
        );
      }

      return (
        <>
          <rect
            width={Math.max(8, layout.size.width)}
            height={layout.size.height}
            fill="transparent"
            pointerEvents="all"
          />
          <CanvasTextLines style={layer.style} layout={layout} />
        </>
      );
    }
    case "image": {
      const image = images.get(layer.sourceId);

      if (image === undefined) {
        return null;
      }

      const scale =
        layer.fitting === "contain"
          ? Math.min(
              layer.size.width / image.width,
              layer.size.height / image.height,
            )
          : Math.max(
              layer.size.width / image.width,
              layer.size.height / image.height,
            );
      const renderedWidth = image.width * scale;
      const renderedHeight = image.height * scale;
      const imageX =
        layer.fitting === "cover"
          ? (layer.size.width - renderedWidth) / 2 -
            layer.cropSourceOffset.x * scale
          : (layer.size.width - renderedWidth) / 2;
      const imageY =
        layer.fitting === "cover"
          ? (layer.size.height - renderedHeight) / 2 -
            layer.cropSourceOffset.y * scale
          : (layer.size.height - renderedHeight) / 2;
      const visibleSourceY = Math.max(0, imageY);
      const visibleSourceBottom = Math.min(
        layer.size.height,
        imageY + renderedHeight,
      );
      const visibleSourceHeight = Math.max(
        0,
        visibleSourceBottom - visibleSourceY,
      );
      const leftCropWidth = Math.max(0, Math.min(renderedWidth, -imageX));
      const rightCropWidth = Math.max(
        0,
        imageX + renderedWidth - layer.size.width,
      );
      const topCropHeight = Math.max(0, -imageY);
      const bottomCropHeight = Math.max(
        0,
        imageY + renderedHeight - layer.size.height,
      );

      return (
        <svg
          x={0}
          y={0}
          width={layer.size.width}
          height={layer.size.height}
          viewBox={`0 0 ${layer.size.width} ${layer.size.height}`}
          overflow="visible"
          data-crop-preview={cropPreview ? layer.layerId : undefined}
        >
          <defs><clipPath id={`${gradientId}-image`}><rect width={layer.size.width} height={layer.size.height} /></clipPath></defs>
          <image
            clipPath={cropPreview ? undefined : `url(#${gradientId}-image)`}
            href={image.href}
            x={imageX}
            y={imageY}
            width={renderedWidth}
            height={renderedHeight}
            preserveAspectRatio="none"
          />
          {stroke === null ? null : (
            <rect
              width={layer.size.width}
              height={layer.size.height}
              fill="none"
              stroke={strokePaint}
              strokeWidth={stroke.width}
              strokeDasharray={strokeDashArray(stroke)}
              pointerEvents="none"
            />
          )}
          {cropPreview && leftCropWidth > 0 && visibleSourceHeight > 0 ? (
            <rect
              x={imageX}
              y={visibleSourceY}
              width={leftCropWidth}
              height={visibleSourceHeight}
              fill="#111827"
              fillOpacity={0.38}
              pointerEvents="none"
              data-cropped-out="left"
            />
          ) : null}
          {cropPreview && rightCropWidth > 0 && visibleSourceHeight > 0 ? (
            <rect
              x={layer.size.width}
              y={visibleSourceY}
              width={rightCropWidth}
              height={visibleSourceHeight}
              fill="#111827"
              fillOpacity={0.38}
              pointerEvents="none"
              data-cropped-out="right"
            />
          ) : null}
          {cropPreview && topCropHeight > 0 ? (
            <rect
              x={imageX}
              y={imageY}
              width={renderedWidth}
              height={topCropHeight}
              fill="#111827"
              fillOpacity={0.38}
              pointerEvents="none"
              data-cropped-out="top"
            />
          ) : null}
          {cropPreview && bottomCropHeight > 0 ? (
            <rect
              x={imageX}
              y={layer.size.height}
              width={renderedWidth}
              height={bottomCropHeight}
              fill="#111827"
              fillOpacity={0.38}
              pointerEvents="none"
              data-cropped-out="bottom"
            />
          ) : null}
          {cropPreview ? (
            <rect
              width={layer.size.width}
              height={layer.size.height}
              fill="none"
              stroke="var(--df-accent, #4f46c4)"
              strokeDasharray="5 3"
              pointerEvents="none"
              data-retained-crop={layer.layerId}
            />
          ) : null}
        </svg>
      );
    }
    case "group":
    case "boolean":
    case "mask-group":
    case "component-instance":
      return null;
  }
}

function effectiveVisible(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
): boolean {
  let current: AuthoredDesignLayerRecord | undefined = layer;

  while (current !== undefined) {
    if (!current.visible) {
      return false;
    }

    current =
      current.parentLayerId === null
        ? undefined
        : findLayer(design, current.parentLayerId);
  }

  return true;
}

function createInitialLayer(
  layerId: AuthoredDesignLayerIdentity,
  tool: CanvasDrawingTool,
  documentId: AuthoredDocumentIdentity,
  pageId: AuthoredDesignPageIdentity,
  start: DesignPoint,
  end: DesignPoint,
): AuthoredDesignLayerRecord {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const width = Math.max(1, Math.abs(end.x - start.x));
  const height = Math.max(1, Math.abs(end.y - start.y));
  const common = {
    layerId,
    pageId,
    parentLayerId: null,
    siblingOrder: 0,
    name: "",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x, y, rotationDegrees: 0 },
  } satisfies Omit<AuthoredDesignLayerRecord, "kind"> & {
    kind?: AuthoredDesignLayerRecord["kind"];
  };

  const fill: LayerFill = {
    kind: "solid",
    enabled: true,
    color: { red: 0.32, green: 0.41, blue: 0.85, alpha: 1 },
  };

  switch (tool) {
    case "section":
      return { ...common, kind: "frame", containerRole: "section", name: "Section", size: { width, height },
        background: null, stroke: null, shadow: null, cornerRadius: 0, clipContent: false, layout: { kind: "free" } } satisfies AuthoredFrameLayer;
    case "frame":
      return {
        ...common,
        kind: "frame",
        name: "Frame",
        size: { width, height },
        background: { kind: "solid", enabled: true, color: { red: 1, green: 1, blue: 1, alpha: 1 } },
        stroke: null,
        shadow: null,
        cornerRadius: 0,
        clipContent: false,
        layout: { kind: "free" },
      } satisfies AuthoredFrameLayer;
    case "rectangle":
      return {
        ...common,
        kind: "rectangle",
        name: "Rectangle",
        size: { width, height },
        appearance: {
          fill,
          stroke: null,
          shadow: null,
          cornerRadius: 0,
        },
      } satisfies AuthoredRectangleLayer;
    case "ellipse":
      return {
        ...common,
        kind: "ellipse",
        name: "Ellipse",
        size: { width, height },
        appearance: { fill, stroke: null, shadow: null },
      } satisfies AuthoredEllipseLayer;
    case "line":
      return {
        ...common,
        kind: "line",
        name: "Line",
        transform: { x, y, rotationDegrees: 0 },
        start: { x: 0, y: 0 },
        end: {
          x: end.x - start.x,
          y: end.y - start.y,
        },
        stroke: {
          color: { red: 0.12, green: 0.14, blue: 0.17, alpha: 1 },
          width: 1,
          dash: null,
        },
      } satisfies AuthoredLineLayer;
    case "polygon":
      return {
        ...common,
        kind: "polygon",
        name: "Polygon",
        size: { width, height },
        sides: 6,
        appearance: { fill, stroke: null, shadow: null },
      };
    case "text":
      return {
        ...common,
        kind: "text",
        name: "Text",
        text: "",
        style: {
          family: "sans-serif",
          weight: "regular",
          italic: false,
          fontSize: 16,
          lineHeightPercent: 120,
          letterSpacing: 0,
          horizontalAlignment: "left",
          color: { red: 0.12, green: 0.14, blue: 0.17, alpha: 1 },
        },
        widthMode: "auto",
        fixedWidth: null,
      } satisfies AuthoredTextLayer;
    case "pen":
      throw new Error("Pen paths are completed through the Pen path workflow.");
    case "select":
    case "image":
    case "hand":
      throw new Error(`The ${tool} tool does not create a primitive layer.`);
  }
}

function insertFramePreset(
  preset: (typeof FRAME_PRESETS)[number],
  canvas: SVGSVGElement | null,
): void {
  const { activePageId, view } = useEditorUiStore.getState().continuity;
  if (activePageId === undefined || view === undefined || canvas === null) {
    return;
  }

  const design = openDraft().currentDesign;
  const canvasSize = canvas.getBoundingClientRect();
  const layerId = globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
  const start = {
    x: view.center.x - preset.width / 2,
    y: view.center.y - preset.height / 2,
  };
  const frame = createInitialLayer(layerId, "frame", openDraft().documentId, activePageId, start, {
    x: start.x + preset.width,
    y: start.y + preset.height,
  });
  const next = structuredClone(design);
  next.layers[layerId] = {
    ...frame,
    name: preset.name,
    siblingOrder: rootsOfPage(design, activePageId).length,
  };
  const result = new ResponsiveLayoutProcessor(undefined, design)
    .resolveComponentInstanceOverrideLayout(next);
  if (!result.accepted || result.design === undefined) {
    setFeedback(result.reason ?? "The preset frame could not be added.");
    return;
  }
  commitDesign(result.design);
  setActiveTool("select");
  setSelection([{ kind: "authored-layer", layerId }]);
  setView(fitCanvasBounds(
    { ...start, width: preset.width, height: preset.height },
    { width: canvasSize.width, height: canvasSize.height },
  ));
  setFeedback(null);
}

type SnapAxisEntry = { value: number; id: AuthoredDesignLayerIdentity };
const snapIndexes = new WeakMap<DesignCompositionSnapshot["layers"], Map<string, { x: SnapAxisEntry[]; y: SnapAxisEntry[] }>>();
function nearbySnapLayers(design: DesignCompositionSnapshot, pageId: string, features: { x: number[]; y: number[] }, tolerance: number): AuthoredDesignLayerRecord[] {
  let pages = snapIndexes.get(design.layers);
  if (pages === undefined) {
    pages = new Map(); const text = new SharedTextLayoutRules();
    for (const layer of getDesignIndex(design).layers.values()) {
      if (!effectiveVisible(design, layer)) continue;
      let page = pages.get(layer.pageId); if (page === undefined) { page = { x: [], y: [] }; pages.set(layer.pageId, page); }
      const bounds = layerBounds(design, layer.layerId, text);
      for (const axis of ["x", "y"] as const) { const length = axis === "x" ? bounds.width : bounds.height;
        for (const value of [bounds[axis], bounds[axis] + length / 2, bounds[axis] + length]) page[axis].push({ value, id: layer.layerId }); }
    }
    for (const page of pages.values()) { page.x.sort((a,b) => a.value - b.value); page.y.sort((a,b) => a.value - b.value); }
    if (Object.isFrozen(design.layers)) snapIndexes.set(design.layers, pages);
  }
  const page = pages.get(pageId); if (page === undefined) return [];
  const ids = new Set<AuthoredDesignLayerIdentity>();
  for (const axis of ["x", "y"] as const) for (const value of features[axis]) {
    const entries = page[axis]; let lo = 0, hi = entries.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (entries[mid].value < value - tolerance) lo = mid + 1; else hi = mid; }
    for (let i = lo; i < entries.length && entries[i].value <= value + tolerance; i++) ids.add(entries[i].id);
  }
  const index = getDesignIndex(design); return [...ids].map(id => index.layers.get(id)!);
}

function snapMovement(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
  delta: DesignPoint,
  view: BrowserEditorContinuityProjection["view"],
  altKey: boolean,
  draggedLayerIds: AuthoredDesignLayerIdentity[] = [layer.layerId],
): {
  delta: DesignPoint;
  candidate: SnapPreviewCandidate | null;
  candidates: SnapPreviewCandidate[];
  proposedGeometry: DesignRect;
} {
  const zoom = view.zoomPercent / 100;
  const bounds = layerBounds(design, layer.layerId, new SharedTextLayoutRules());
  const unsnappedGeometry = {
    ...bounds,
    x: bounds.x + delta.x,
    y: bounds.y + delta.y,
  };

  if (altKey) {
    return {
      delta,
      candidate: null,
      candidates: [],
      proposedGeometry: unsnappedGeometry,
    };
  }

  const rawCandidates: Array<{
    axis: "x" | "y";
    displacement: number;
    priority: number;
    identity: string;
    kind: SnapPreviewCandidate["kind"];
    guide: SnapPreviewCandidate["guide"];
  }> = [];
  const page = pageOf(design, layer.pageId);

  const addCandidate = (candidate: {
    axis: "x" | "y";
    displacement: number;
    priority: number;
    identity: string;
    kind: SnapPreviewCandidate["kind"];
    guide: SnapPreviewCandidate["guide"];
  }): void => {
    if (Math.abs(candidate.displacement * zoom) <= 5) {
      rawCandidates.push(candidate);
    }
  };

  for (const guide of page?.guides ?? []) {
    const horizontal = guide.orientation === "vertical";
    const current = horizontal ? bounds.x + delta.x : bounds.y + delta.y;
    const displacement = guide.coordinate - current;
    addCandidate({
      axis: horizontal ? "x" : "y",
      displacement,
      priority: 0,
      identity: guide.guideId,
      kind: "guide",
      guide: { orientation: guide.orientation, coordinate: guide.coordinate },
    });
  }

  for (const other of nearbySnapLayers(design, layer.pageId, {
    x: [unsnappedGeometry.x, unsnappedGeometry.x + bounds.width / 2, unsnappedGeometry.x + bounds.width],
    y: [unsnappedGeometry.y, unsnappedGeometry.y + bounds.height / 2, unsnappedGeometry.y + bounds.height],
  }, 5 / zoom)) {
    if (
      draggedLayerIds.some((id) => id === other.layerId || isLayerAncestor(design, id, other.layerId)) ||
      other.pageId !== layer.pageId ||
      !effectiveVisible(design, other)
    ) {
      continue;
    }

    const otherBounds = layerBounds(design, other.layerId, new SharedTextLayoutRules());
    const movingFeatures: Array<{
      axis: "x" | "y";
      value: number;
      label: "start" | "center" | "end";
    }> = [
      { axis: "x", value: bounds.x, label: "start" },
      { axis: "x", value: bounds.x + bounds.width / 2, label: "center" },
      { axis: "x", value: bounds.x + bounds.width, label: "end" },
      { axis: "y", value: bounds.y, label: "start" },
      { axis: "y", value: bounds.y + bounds.height / 2, label: "center" },
      { axis: "y", value: bounds.y + bounds.height, label: "end" },
    ];

    const targetFeatures: Array<{
      axis: "x" | "y";
      value: number;
      label: "start" | "center" | "end";
    }> = [
      { axis: "x", value: otherBounds.x, label: "start" },
      { axis: "x", value: otherBounds.x + otherBounds.width / 2, label: "center" },
      { axis: "x", value: otherBounds.x + otherBounds.width, label: "end" },
      { axis: "y", value: otherBounds.y, label: "start" },
      { axis: "y", value: otherBounds.y + otherBounds.height / 2, label: "center" },
      { axis: "y", value: otherBounds.y + otherBounds.height, label: "end" },
    ];

    for (const moving of movingFeatures) {
      const movement = moving.axis === "x" ? delta.x : delta.y;
      for (const target of targetFeatures) {
        if (target.axis !== moving.axis) {
          continue;
        }
        const displacement = target.value - (moving.value + movement);
        const featureKind =
          moving.label === "center" || target.label === "center"
            ? "authored-center"
            : "authored-edge";
        addCandidate({
          axis: moving.axis,
          displacement,
          priority: 1,
          identity: `${other.layerId}:${moving.label}-${target.label}`,
          kind: featureKind,
          guide: { orientation: target.axis === "x" ? "vertical" : "horizontal", coordinate: target.value },
        });
      }
    }
  }

  const gridSpacing = useEditorUiStore.getState().continuity.grid.spacing;
  const gridCandidates: Array<{
    axis: "x" | "y";
    value: number;
    current: number;
  }> = [
    { axis: "x", value: bounds.x + delta.x, current: bounds.x + delta.x },
    { axis: "y", value: bounds.y + delta.y, current: bounds.y + delta.y },
  ];

  for (const item of gridCandidates) {
    const snapped = Math.round(item.value / gridSpacing) * gridSpacing;
    const displacement = snapped - item.current;
    addCandidate({
      axis: item.axis,
      displacement,
      priority: 2,
      identity: `grid:${item.axis}:${snapped}`,
      kind: "grid",
      guide: { orientation: item.axis === "x" ? "vertical" : "horizontal", coordinate: snapped },
    });
  }

  rawCandidates.sort(
    (left, right) =>
      Math.abs(left.displacement * zoom) -
        Math.abs(right.displacement * zoom) ||
      left.priority - right.priority ||
      left.identity.localeCompare(right.identity),
  );

  const candidates = rawCandidates.map((raw): SnapPreviewCandidate => {
    const x =
      bounds.x + delta.x + (raw.axis === "x" ? raw.displacement : 0);
    const y =
      bounds.y + delta.y + (raw.axis === "y" ? raw.displacement : 0);
    return {
      kind: raw.kind,
      stableIdentity: raw.identity,
      screenSpaceDisplacement:
        raw.axis === "x"
          ? { x: raw.displacement * zoom, y: 0 }
          : { x: 0, y: raw.displacement * zoom },
      geometry: { ...bounds, x, y },
      guide: raw.guide,
    };
  });
  const winner = rawCandidates[0];
  const selected = candidates[0] ?? null;
  const nextDelta =
    winner === undefined
      ? delta
      : winner.axis === "x"
        ? { ...delta, x: delta.x + winner.displacement }
        : { ...delta, y: delta.y + winner.displacement };

  return {
    delta: nextDelta,
    candidate: selected,
    candidates,
    proposedGeometry: selected?.geometry ?? unsnappedGeometry,
  };
}

function pointerWorld(event: PointerEvent, svg: SVGSVGElement): DesignPoint {
  const bounds = svg.getBoundingClientRect();
  const view = useEditorUiStore.getState().continuity.view;

  if (view === undefined) {
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  return screenToDesign(
    { x: event.clientX, y: event.clientY },
    bounds,
    view,
  );
}

function beginTextEdit(layer: AuthoredTextLayer, caret = layer.text.length, instanceTarget?: InstanceTextTarget): void {
  const { documentId, currentDesign } = openDraft();
  const owner = instanceTarget === undefined ? layer : findLayer(currentDesign, instanceTarget.instanceId);
  if (owner === undefined || !isVisibleAndUnlockedThroughHierarchy(currentDesign, owner, owner.pageId)) {
    return;
  }

  updateTransient({
    textEdit: {
      documentId,
      layerId: layer.layerId,
      ...(instanceTarget === undefined ? {} : { instanceTarget }),
      originalText: layer.text,
      draft: layer.text,
      textRuns: layer.textRuns,
      caret,
    },
    feedback: null,
  });
  setActiveTool("select");
  setSelection([instanceTarget ?? { kind: "authored-layer", layerId: layer.layerId }]);
}

function readTextEditLayer(design: DesignCompositionSnapshot, edit: TextEditState): AuthoredTextLayer | undefined {
  const target = edit.instanceTarget;
  const layer = target === undefined ? findLayer(design, edit.layerId)
    : new ReusableComponentProcessor().readInstanceText(design, target.instanceId, target.descendantId);
  const owner = target === undefined ? layer : findLayer(design, target.instanceId);
  return layer?.kind === "text" && layer.layerId === edit.layerId && owner !== undefined &&
    isVisibleAndUnlockedThroughHierarchy(design, owner, owner.pageId) ? layer : undefined;
}

function cancelTextEdit(): void {
  const edit = transientState.textEdit;
  if (edit === null) {
    return;
  }
  updateTransient({ textEdit: null, feedback: null });
}

function resolveTextEditDesign(
  design: DesignCompositionSnapshot,
  layer: AuthoredTextLayer,
  draft: string,
  instanceTarget?: InstanceTextTarget,
  textRuns?: TextStyleRange[],
): { accepted: boolean; design?: DesignCompositionSnapshot; reason?: string } {
  if (instanceTarget !== undefined) {
    const { instanceId, descendantId } = instanceTarget;
    const result = new ReusableComponentProcessor().proposeInstanceTextOverride(design, instanceId, descendantId, draft);
    return result.accepted ? { accepted: true, design: result.command ?? design }
      : { accepted: false, reason: result.issue?.message ?? "The instance text override could not be applied." };
  }
  const candidate = structuredClone(design);
  replaceLayer(candidate, layer.layerId, { ...layer, text: draft, textRuns });
  return new ResponsiveLayoutProcessor(undefined, design).resolveComponentInstanceOverrideLayout(candidate, design);
}

function textCaretAtPointer(
  layer: AuthoredTextLayer,
  event: React.MouseEvent<Element>,
  target = event.target instanceof Element ? event.target.closest("[data-layer-id]") : null,
): number {
  const text = target?.querySelector<SVGTextElement>("[data-canvas-text]");
  const matrix = text?.getScreenCTM();
  if (text === undefined || text === null || matrix == null) {
    return layer.text.length;
  }

  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const layout = new SharedTextLayoutRules().measureTextDraft(layer, layer.text);
  const row = Math.max(0, Math.min(layout.lines.length - 1, Math.floor(point.y / layout.lineHeight)));
  let start = 0;
  for (const line of layout.lines.slice(0, row)) {
    start += line.text.length;
    const lineBreak = /^(?:\r\n|[\r\n\u2028\u2029])/u.exec(layer.text.slice(start));
    start += lineBreak?.[0].length ?? 0;
  }
  const span = text.querySelectorAll<SVGTSpanElement>("[data-text-row]")[row];
  const count = span?.getNumberOfChars() ?? 0;
  for (let index = 0; index < count; index += 1) {
    const bounds = span!.getExtentOfChar(index);
    if (point.x < bounds.x + bounds.width / 2) {
      return start + index;
    }
  }
  return start + (layout.lines[row]?.text.length ?? 0);
}

function validateTextDraft(
  _layer: AuthoredTextLayer,
  draft: string,
): { valid: boolean; reason?: string } {
  if (Array.from(draft).length > 2000) {
    return {
      valid: false,
      reason: "Text is limited to 2,000 Unicode code points.",
    };
  }

  return { valid: true };
}

function finishTextEdit(): boolean {
  const edit = transientState.textEdit;

  if (edit === null) {
    return true;
  }

  const current = openDraft();
  const layer = readTextEditLayer(current.currentDesign, edit);

  if (current.documentId !== edit.documentId || layer === undefined) {
    cancelTextEdit();
    return true;
  }

  if (layer.text !== edit.originalText) {
    cancelTextEdit();
    setFeedback("The text layer changed while you were editing it.");
    return true;
  }
  const validation = validateTextDraft(layer, edit.draft);
  if (!validation.valid) {
    setFeedback(validation.reason ?? "The text draft is invalid.");
    return false;
  }

  if (layer.text !== edit.draft || edit.textRuns !== layer.textRuns) {
    const resolved = resolveTextEditDesign(current.currentDesign, layer, edit.draft, edit.instanceTarget, edit.textRuns);
    if (!resolved.accepted || resolved.design === undefined) {
      setFeedback(resolved.reason ?? "The text change could not be applied to the layout.");
      return false;
    }
    commitDesign(resolved.design);
  }

  updateTransient({ textEdit: null, feedback: null });
  return true;
}

function removeCapture(event: React.PointerEvent<Element>): void {
  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId);
  }
}

function resolveDrawGestureProposal(
  gesture: Extract<Gesture, { kind: "draw" }>,
  currentPoint: DesignPoint,
):
  | {
      valid: true;
      candidateDesign: DesignCompositionSnapshot;
      resolvedGeometry: DesignRect;
    }
  | { valid: false; reason: string } {
  const current = openDraft();

  if (
    current.documentId !== gesture.documentId ||
    current.currentDesign !== gesture.design && JSON.stringify(current.currentDesign) !== JSON.stringify(gesture.design)
  ) {
    return {
      valid: false,
      reason: "The design changed before the drawing gesture completed.",
    };
  }

  const textDrag = gesture.tool === "text" &&
    Math.hypot(currentPoint.x - gesture.startPoint.x, currentPoint.y - gesture.startPoint.y) *
      (useEditorUiStore.getState().continuity.view?.zoomPercent ?? 100) / 100 >= 3;
  const layer = createInitialLayer(
    gesture.layerId,
    gesture.tool,
    current.documentId,
    gesture.pageId,
    gesture.startPoint,
    gesture.tool === "text" && !textDrag ? gesture.startPoint : currentPoint,
  );
  const provisional = structuredClone(gesture.design);
  const roots = rootsOfPage(provisional, gesture.pageId);
  const newLayer: AuthoredDesignLayerRecord = {
    ...layer,
    siblingOrder: roots.length,
    ...(layer.kind === "text" && textDrag ? {
      widthMode: "fixed" as const,
      fixedWidth: Math.max(1, Math.abs(currentPoint.x - gesture.startPoint.x)),
    } : {}),
  };
  provisional.layers[newLayer.layerId] = newLayer;

  const destinationSiblings =
    gesture.parentLayerId === null
      ? roots
      : Object.values(provisional.layers)
          .filter((candidate) => candidate.parentLayerId === gesture.parentLayerId)
          .sort(
            (left, right) =>
              left.siblingOrder - right.siblingOrder ||
              left.layerId.localeCompare(right.layerId),
          );
  let siblingOrder = destinationSiblings.length;
  const parent =
    gesture.parentLayerId === null
      ? undefined
      : findLayer(provisional, gesture.parentLayerId);
  if (
    parent !== undefined &&
    (parent.kind === "frame" ||
      parent.kind === "component-definition" ||
      parent.kind === "group")
  ) {
    const position = inverseTransformPoint(
      worldMatrix(provisional, parent.layerId),
      gesture.startPoint,
    );
    const placement = new ResponsiveLayoutProcessor(
      undefined,
      provisional,
    ).resolveImagePlacementInsertionIndex({
      pageId: gesture.pageId,
      parentLayerId: parent.layerId,
      position,
    });
    if (!placement.accepted) {
      return {
        valid: false,
        reason:
          placement.reason ?? "The new layer placement could not be resolved.",
      };
    }
    siblingOrder = placement.insertionIndex;
  }
  const proposal = new LayerHierarchyProcessor().resolveDropProposal({
    design: provisional,
    draggedLayerIds: [newLayer.layerId],
    ...(gesture.parentLayerId === null
      ? {}
      : { destinationParentLayerId: gesture.parentLayerId }),
    siblingOrder,
  });

  if (
    proposal.kind !== "hierarchy-drop" ||
    !proposal.valid ||
    proposal.candidateDesign === undefined
  ) {
    return {
      valid: false,
      reason:
        proposal.kind === "hierarchy-drop"
          ? proposal.reason ?? "The new layer cannot be placed in the intended parent."
          : "The new layer placement could not be validated.",
    };
  }

  if (newLayer.kind === "frame" && newLayer.containerRole === "section") {
    const section = findLayer(proposal.candidateDesign, newLayer.layerId)!;
    const sectionBounds = layerBounds(proposal.candidateDesign, section.layerId, new SharedTextLayoutRules());
    let order = 0;
    for (const sibling of destinationSiblings) {
      if (sibling.layerId === section.layerId || sibling.locked) continue;
      const bounds = layerBounds(gesture.design, sibling.layerId, new SharedTextLayoutRules());
      if (bounds.x < sectionBounds.x || bounds.y < sectionBounds.y || bounds.x + bounds.width > sectionBounds.x + sectionBounds.width || bounds.y + bounds.height > sectionBounds.y + sectionBounds.height) continue;
      const local = inverseTransformPoint(worldMatrix(proposal.candidateDesign, section.layerId), transformPoint(
        sibling.parentLayerId === null ? identityTransform() : worldMatrix(gesture.design, sibling.parentLayerId), sibling.transform));
      replaceLayer(proposal.candidateDesign, sibling.layerId, { ...sibling, parentLayerId: section.layerId, siblingOrder: order++,
        transform: { ...sibling.transform, x: local.x, y: local.y } });
    }
  }
  const resolvedGeometry =
    proposal.proposedGeometry[gesture.layerId] ??
    layerBounds(
      proposal.candidateDesign,
      gesture.layerId,
      new SharedTextLayoutRules(),
    );

  return {
    valid: true,
    candidateDesign: proposal.candidateDesign,
    resolvedGeometry,
  };
}

function publishDrawGestureProposal(
  gesture: Extract<Gesture, { kind: "draw" }>,
  currentPoint: DesignPoint,
): void {
  const resolution = resolveDrawGestureProposal(gesture, currentPoint);
  const drawing = {
    pageId: gesture.pageId,
    layerId: gesture.layerId,
    parentLayerId: gesture.parentLayerId,
    tool: gesture.tool,
    startPoint: gesture.startPoint,
    currentPoint,
    ...(resolution.valid
      ? {
          candidateDesign: resolution.candidateDesign,
          resolvedGeometry: resolution.resolvedGeometry,
        }
      : {}),
  };

  useEditorUiStore.getState().setGesturePreviewProposal({
    geometry: resolution.valid
      ? { [gesture.layerId]: resolution.resolvedGeometry }
      : {},
    valid: resolution.valid,
    ...(resolution.valid ? {} : { reason: resolution.reason }),
    drawing,
  });
  CanvasGesturePreviewFrame.requestAnimationFrame();
}

function publishMarqueeGestureProposal(
  gesture: Extract<Gesture, { kind: "marquee" }>,
  currentPoint: DesignPoint,
): void {
  const bounds = normalizedBounds(gesture.startPoint, currentPoint);
  const moved =
    currentPoint.x !== gesture.startPoint.x ||
    currentPoint.y !== gesture.startPoint.y;
  const resolved = moved
    ? resolveMarqueeSelection(gesture, bounds)
    : {
        selectedLayerIds: [],
        selection: gesture.selectionAtStart,
      };

  useEditorUiStore.getState().setGesturePreviewProposal({
    geometry: {},
    valid: true,
    marquee: {
      pageId: gesture.pageId,
      bounds,
      selectedLayerIds: resolved.selectedLayerIds,
      selection: resolved.selection,
    },
  });
  CanvasGesturePreviewFrame.requestAnimationFrame();
}

function finishMarqueePointerPosition(
  gesture: Extract<Gesture, { kind: "marquee" }>,
  event: React.PointerEvent<Element>,
  svg: SVGSVGElement,
): Extract<Gesture, { kind: "marquee" }> {
  const view = useEditorUiStore.getState().continuity.view;
  if (view === undefined || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return gesture;
  const point = screenToDesign({ x: event.clientX, y: event.clientY }, svg.getBoundingClientRect(), view);
  if (point.x === gesture.currentPoint.x && point.y === gesture.currentPoint.y) return gesture;
  const updated = { ...gesture, currentPoint: point };
  // Release can carry a final position that was not delivered in a move event.
  // Complete the transient preview first, then consume that same selection.
  updateTransient({ gesture: updated, snapCandidate: null });
  publishMarqueeGestureProposal(updated, point);
  return updated;
}

function commitDrawGesture(
  gesture: Extract<Gesture, { kind: "draw" }>,
  drawing: NonNullable<CanvasGesturePreviewProposal["drawing"]>,
): void {
  const current = openDraft();

  if (
    current.documentId !== gesture.documentId ||
    current.currentDesign !== gesture.design && JSON.stringify(current.currentDesign) !== JSON.stringify(gesture.design)
  ) {
    setFeedback("The design changed before the drawing gesture completed.");
    return;
  }
  if (
    drawing.candidateDesign === undefined ||
    drawing.layerId !== gesture.layerId ||
    drawing.parentLayerId !== gesture.parentLayerId
  ) {
    setFeedback("The displayed drawing proposal is incomplete.");
    return;
  }

  commitDesign(drawing.candidateDesign);
  setSelection([{ kind: "authored-layer", layerId: gesture.layerId }]);
  const created = findLayer(drawing.candidateDesign, gesture.layerId);
  if (created?.kind === "text") {
    beginTextEdit(created);
  }
}

function commitMoveGesture(
  gesture: Extract<Gesture, { kind: "move" }>,
  displayedProposal: CanvasGesturePreviewProposal | null,
): void {
  const current = openDraft();

  if (current.documentId !== gesture.documentId) {
    setFeedback("The document changed before the move completed.");
    return;
  }

  const layer = findLayer(current.currentDesign, gesture.layerId);

  if (layer === undefined) {
    setFeedback("The selected layer is no longer available.");
    return;
  }

  if (layer.locked) {
    setFeedback(`Layer ${layer.name} is locked.`);
    return;
  }

  const responsiveProposal = displayedProposal?.responsiveLayout;
  if (
    displayedProposal === null ||
    !displayedProposal.valid ||
    responsiveProposal === undefined
  ) {
    if (displayedProposal?.valid === false) {
      setFeedback(
        displayedProposal.reason ?? "The displayed move proposal is invalid.",
      );
    }
    return;
  }

  const result = new ResponsiveLayoutProcessor(
    undefined,
    current.currentDesign,
  ).resolveGestureCommand(responsiveProposal);
  if (!result.accepted) {
    setFeedback(
      result.reason ?? "The move could not be resolved against responsive layout.",
    );
    return;
  }
  if (result.command !== undefined) {
    commitDesign(result.command.design);
  }
  setFeedback(null);
}

function canvasMoveDestination(
  gesture: Extract<Gesture, { kind: "move" }>,
  source: AuthoredDesignLayerRecord,
  canvas: SVGSVGElement,
  clientX: number,
  clientY: number,
  delta: DesignPoint,
): AuthoredDesignLayerRecord | undefined {
  const { design, layerIds } = gesture;
  const parent = source.parentLayerId === null
    ? undefined
    : findLayer(design, source.parentLayerId);
  const flowParent = (parent?.kind === "frame" || parent?.kind === "component-definition") &&
    parent.layout.kind === "auto" ? parent : undefined;
  if (flowParent !== undefined) {
    if (source.kind !== "component-instance") return flowParent;
    const displayed = resolvedLayoutCache.get(design) ?? design;
    const frame = findLayer(displayed, flowParent.layerId);
    const view = useEditorUiStore.getState().continuity.view;
    if (view === undefined || (frame?.kind !== "frame" && frame?.kind !== "component-definition")) return flowParent;
    const point = screenToDesign({ x: clientX, y: clientY }, canvas.getBoundingClientRect(), view);
    const local = inverseTransformPoint(canvasWorldMatrix(displayed, frame.layerId), point);
    if (local.x >= 0 && local.y >= 0 && local.x <= frame.size.width && local.y <= frame.size.height) return flowParent;
  }
  if ((parent !== undefined && parent.kind !== "frame" && parent.kind !== "component-definition") ||
      layerIds.some((id) => {
        const layer = findLayer(design, id);
        return layer?.parentLayerId !== source.parentLayerId || layer.kind === "component-definition";
      })) {
    return parent;
  }

  const hits = canvas.ownerDocument.elementsFromPoint?.(clientX, clientY) ?? [];
  if (!hits.includes(canvas) && !hits.some((hit) => canvas.contains(hit))) {
    return parent;
  }
  for (const hit of hits) {
    if (!canvas.contains(hit)) {
      continue;
    }

    let node = hit.closest("[data-layer-id]");
    const hitLayerId = (node?.getAttribute("data-component-instance-id") ??
      node?.getAttribute("data-layer-id")) as AuthoredDesignLayerIdentity | null | undefined;
    if (hitLayerId != null && layerIds.some((id) =>
      id === hitLayerId || isLayerAncestor(design, id, hitLayerId)
    )) {
      continue;
    }
    while (node !== null && canvas.contains(node)) {
      const id = node.getAttribute("data-layer-id") as AuthoredDesignLayerIdentity;
      // The DOM includes frames from referenced definitions. Only authored frames can accept a drop.
      const layer = node.hasAttribute("data-component-instance-id") ? undefined : findLayer(design, id);
      if ((layer?.kind === "frame" || layer?.kind === "component-definition") &&
          !layerIds.some((dragged) => dragged === id || isLayerAncestor(design, dragged, id)) &&
          isVisibleAndUnlockedThroughHierarchy(design, layer, source.pageId) &&
          (id === source.parentLayerId || canvasDraggedFramesFitContainer(design, layerIds, layer, delta))) {
        return layer;
      }
      node = node.parentElement?.closest("[data-layer-id]") ?? null;
    }
  }
  return flowParent;
}

function canvasDraggedFramesFitContainer(
  design: DesignCompositionSnapshot,
  layerIds: readonly AuthoredDesignLayerIdentity[],
  container: Extract<AuthoredDesignLayerRecord, { kind: "frame" | "component-definition" }>,
  delta: DesignPoint,
): boolean {
  // A duplicate initially overlaps its source frame. Pointer overlap alone
  // must not turn a screen-sized frame into a child of that source or one of
  // its small nested frames. Require the moved frame to fit the new container.
  const displayed = resolvedLayoutCache.get(design) ?? design;
  const target = findLayer(displayed, container.layerId);
  const size = target?.kind === "frame" || target?.kind === "component-definition" ? target.size : container.size;
  const matrix = canvasWorldMatrix(displayed, container.layerId);
  return layerIds.every(id => {
    const layer = findLayer(displayed, id);
    if (layer?.kind !== "frame") return true;
    const sourceMatrix = canvasWorldMatrix(displayed, id);
    const corners = rectCorners({ x: 0, y: 0, ...layer.size }).map(corner => {
      const world = canvasTransformPoint(sourceMatrix, corner);
      return inverseTransformPoint(matrix, { x: world.x + delta.x, y: world.y + delta.y });
    });
    const width = Math.max(...corners.map(point => point.x)) - Math.min(...corners.map(point => point.x));
    const height = Math.max(...corners.map(point => point.y)) - Math.min(...corners.map(point => point.y));
    return (width < size.width - 1e-6 || height < size.height - 1e-6) && corners.every(local =>
      local.x >= -1e-6 && local.y >= -1e-6 && local.x <= size.width + 1e-6 && local.y <= size.height + 1e-6);
  });
}

function moveLayersInCanvas(
  design: DesignCompositionSnapshot,
  layerIds: AuthoredDesignLayerIdentity[],
  delta: DesignPoint,
): void {
  for (const id of layerIds) {
    const layer = findLayer(design, id);
    if (layer === undefined) {
      continue;
    }
    let offset = delta;
    if (layer.parentLayerId !== null) {
      const parentMatrix = worldMatrix(design, layer.parentLayerId);
      const start = inverseTransformPoint(parentMatrix, { x: 0, y: 0 });
      const end = inverseTransformPoint(parentMatrix, delta);
      offset = { x: end.x - start.x, y: end.y - start.y };
    }
    if (layer.kind === "boolean") {
      for (const operandId of collectBooleanOperandIds(design.layers, layer.operandLayerIds)) {
        if (layerIds.includes(operandId)) continue;
        const operand = findLayer(design, operandId);
        if (operand !== undefined) replaceLayer(design, operandId, { ...operand, transform: {
          ...operand.transform, x: operand.transform.x + offset.x, y: operand.transform.y + offset.y,
        } });
      }
    }
    replaceLayer(design, id, {
      ...layer,
      transform: {
        ...layer.transform,
        x: layer.transform.x + offset.x,
        y: layer.transform.y + offset.y,
      },
    });
  }
}

function previewCanvasHierarchyMove(
  gesture: Extract<Gesture, { kind: "move" }>,
  source: AuthoredDesignLayerRecord,
  parent: Extract<AuthoredDesignLayerRecord, { kind: "frame" | "component-definition" }> | undefined,
  point: DesignPoint,
  delta: DesignPoint,
): void {
  const { design, layerIds } = gesture;
  const parentId = parent?.layerId ?? null;
  const layout = parent?.layout.kind === "auto" ? parent.layout : undefined;
  const siblings = parentId === null
    ? rootsOfPage(design, source.pageId)
    : childrenOf(design, parentId);
  let insertionIndex = siblings.filter((sibling) => !layerIds.includes(sibling.layerId)).length;
  if (parent !== undefined && layout !== undefined) {
    const position = inverseTransformPoint(worldMatrix(design, parent.layerId), point);
    const insertion = new ResponsiveLayoutProcessor(undefined, design)
      .resolveImagePlacementInsertionIndex({ pageId: source.pageId, parentLayerId: parent.layerId, position });
    if (!insertion.accepted) {
      setCanvasGesturePreview({}, false, insertion.reason);
      return;
    }
    insertionIndex = siblings.slice(0, insertion.insertionIndex)
      .filter((sibling) => !layerIds.includes(sibling.layerId)).length;
  }

  const drop = new LayerHierarchyProcessor().resolveDropProposal({
    design,
    draggedLayerIds: layerIds,
    ...(parentId === null ? {} : { destinationParentLayerId: parentId }),
    siblingOrder: insertionIndex,
  });
  if (!drop.valid || drop.candidateDesign === undefined) {
    setCanvasGesturePreview({}, false, drop.reason);
    return;
  }

  const candidateDesign = drop.candidateDesign;
  if (layout === undefined) {
    moveLayersInCanvas(candidateDesign, layerIds, delta);
  } else if (parent !== undefined) {
    const frame = findLayer(candidateDesign, parent.layerId);
    const first = findLayer(candidateDesign, layerIds[0]!);
    if ((frame?.kind === "frame" || frame?.kind === "component-definition") && first !== undefined) {
      const matrix = worldMatrix(candidateDesign, frame.layerId);
      const vertical = layout.direction === "vertical";
      const start = vertical ? { x: 0, y: first.transform.y } : { x: first.transform.x, y: 0 };
      const end = vertical ? { ...start, x: frame.size.width } : { ...start, y: frame.size.height };
      drop.insertionLine = { start: transformPoint(matrix, start), end: transformPoint(matrix, end) };
    }
  }

  const textRules = new SharedTextLayoutRules();
  const geometry = Object.fromEntries([...new Set([...layerIds, ...Object.keys(drop.proposedGeometry)])]
    .map((id) => [id, layerBounds(candidateDesign, id as AuthoredDesignLayerIdentity, textRules)]));
  const result = new ResponsiveLayoutProcessor(undefined, design).resolveGestureCommand({
    kind: "responsive-layout-gesture", baseDesign: design, candidateDesign,
  });
  if (!result.accepted) { setCanvasGesturePreview(geometry, false, result.reason); return; }
  const resolvedDesign = result.command?.design ?? design;
  const resolvedGeometry = Object.fromEntries(Object.keys(geometry).map((id) => [id, layerBounds(resolvedDesign, id as AuthoredDesignLayerIdentity, textRules)]));
  useEditorUiStore.getState().setGesturePreviewProposal({
    geometry: resolvedGeometry,
    valid: true,
    hierarchy: { ...drop, candidateDesign: resolvedDesign, proposedGeometry: resolvedGeometry },
    responsiveLayout: { kind: "responsive-layout-gesture", baseDesign: design, candidateDesign: resolvedDesign },
  });
}

function commitGesture(
  event: React.PointerEvent<Element>,
  svg: SVGSVGElement,
): void {
  const activeGesture = transientState.gesture;

  if (activeGesture === null || activeGesture.pointerId !== event.pointerId) {
    return;
  }
  // A release can arrive before the next animation frame. Resolve its exact
  // position before committing, rather than committing the last painted preview.
  cancelPendingCanvasPointerMove();
  applyCanvasPointerMove(event, { current: svg });
  if (transientState.gesture === null) return;
  const latestGesture = transientState.gesture;
  const gesture = latestGesture.kind === "marquee"
    ? finishMarqueePointerPosition(latestGesture, event, svg)
    : latestGesture;

  const displayedProposal =
    useEditorUiStore.getState().gesturePreviewProposal;
  useEditorUiStore.getState().setGesturePreviewProposal(null);

  if (gesture.kind === "gradient-endpoint") {
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    const ui = useEditorUiStore.getState();
    const preview = ui.inspectorPropertyPreview;
    updateTransient({ gesture: null });
    ui.setInspectorPropertyPreview(null);
    removeCapture(event);
    if (current?.documentId === gesture.documentId &&
        current.currentDesign === gesture.design &&
        ui.gradientEditLayerId === gesture.layerId &&
        preview?.baseDesign === gesture.design &&
        preview.layerId === gesture.layerId) {
      commitDesign(preview.design);
    }
    return;
  }

  if (gesture.kind === "pen-anchor") {
    updateTransient({ gesture: null });
    removeCapture(event);
    if (gesture.closing) {
      const state = useEditorUiStore.getState();
      if (state.penPathProposal !== null) {
        state.setPenPathProposal({ ...state.penPathProposal, closed: true, pointerPosition: null });
        CanvasEditingController.finishPenPath();
      }
    }
    return;
  }

  if (gesture.kind === "pan") {
    updateTransient({ gesture: null });
    removeCapture(event);
    return;
  }

  if (gesture.kind === "create-guide") {
    const guideProposal = displayedProposal?.guide;
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    const bounds = svg.getBoundingClientRect();
    const releasedOnCanvas =
      event.clientX >= bounds.left + RULER_SIZE &&
      event.clientY >= bounds.top + RULER_SIZE &&
      event.clientX < bounds.right &&
      event.clientY < bounds.bottom;

    updateTransient({ gesture: null });
    removeCapture(event);

    if (
      current === null ||
      current.documentId !== gesture.documentId ||
      useEditorUiStore.getState().continuity.activePageId !== gesture.pageId ||
      !releasedOnCanvas ||
      displayedProposal === null ||
      !displayedProposal.valid ||
      guideProposal === undefined ||
      guideProposal.pageId !== gesture.pageId ||
      guideProposal.guideId !== gesture.guideId ||
      guideProposal.orientation !== gesture.orientation ||
      !Number.isFinite(guideProposal.coordinate)
    ) {
      setFeedback(null);
      return;
    }

    const next = structuredClone(current.currentDesign);
    const page = next.pages.find((candidate) => candidate.pageId === gesture.pageId);
    if (page === undefined) {
      setFeedback("The guide page no longer exists.");
      return;
    }

    const guide: AuthoredPageGuideRecord = {
      guideId: gesture.guideId,
      orientation: gesture.orientation,
      coordinate: guideProposal.coordinate,
    };
    page.guides.push(guide);
    commitDesign(next);
    updateTransient({
      selectedGuide: {
        documentId: current.documentId,
        pageId: gesture.pageId,
        guideId: guide.guideId,
      },
      feedback: null,
    });
    return;
  }

  if (gesture.kind === "marquee") {
    const marquee = displayedProposal?.marquee;
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    const bounds = normalizedBounds(gesture.startPoint, gesture.currentPoint);
    const moved =
      gesture.currentPoint.x !== gesture.startPoint.x ||
      gesture.currentPoint.y !== gesture.startPoint.y;
    const stale =
      current === null ||
      current.documentId !== gesture.documentId ||
      current.currentDesign !== gesture.design && JSON.stringify(current.currentDesign) !== JSON.stringify(gesture.design) ||
      useEditorUiStore.getState().continuity.activePageId !== gesture.pageId;

    updateTransient({ gesture: null });
    removeCapture(event);
    if (stale) {
      setFeedback("The marquee selection changed before it could be applied.");
      return;
    }
    if (
      displayedProposal === null ||
      marquee === undefined ||
      !displayedProposal.valid ||
      marquee.pageId !== gesture.pageId ||
      JSON.stringify(marquee.bounds) !== JSON.stringify(bounds)
    ) {
      setFeedback(
        displayedProposal?.reason ??
          "The displayed marquee selection is unavailable.",
      );
      return;
    }
    if (moved) {
      setSelection(marquee.selection);
    } else if (!gesture.extendSelection) {
      setSelection([]);
    }
    setFeedback(null);
    return;
  }

  if (gesture.kind === "draw") {
    const drawing = displayedProposal?.drawing;

    if (
      displayedProposal === null ||
      drawing === undefined ||
      !displayedProposal.valid ||
      drawing.pageId !== gesture.pageId ||
      drawing.tool !== gesture.tool ||
      drawing.layerId !== gesture.layerId ||
      drawing.parentLayerId !== gesture.parentLayerId ||
      drawing.startPoint.x !== gesture.startPoint.x ||
      drawing.startPoint.y !== gesture.startPoint.y ||
      drawing.currentPoint.x !== gesture.currentPoint.x ||
      drawing.currentPoint.y !== gesture.currentPoint.y
    ) {
      setFeedback(
        displayedProposal?.reason ?? "The current drawing preview is unavailable.",
      );
      updateTransient({ gesture: null });
      removeCapture(event);
      return;
    }

    updateTransient({ gesture: null });
    removeCapture(event);
    commitDrawGesture(gesture, drawing);
    return;
  }

  if (gesture.kind === "crop") {
    const cropProposal = displayedProposal?.crop;
    if (
      cropProposal === undefined ||
      !displayedProposal?.valid ||
      !cropProposal.valid ||
      cropProposal.layerId !== gesture.layerId
    ) {
      updateTransient({ gesture: null });
      removeCapture(event);
      setFeedback(
        cropProposal?.reason ?? "The displayed crop proposal is invalid.",
      );
      return;
    }

    updateTransient({
      gesture: null,
      cropProposal: cropProposal.sourceOffset,
    });
    removeCapture(event);
    return;
  }

  if (gesture.kind === "vector-anchor") {
    updateTransient({ gesture: null });
    removeCapture(event);
    const vectorProposal = displayedProposal?.vector;
    if (
      displayedProposal === null ||
      !displayedProposal.valid ||
      vectorProposal === undefined ||
      vectorProposal.layerId !== gesture.vectorId ||
      !vectorProposal.valid
    ) {
      setFeedback(
        vectorProposal?.reason ??
          displayedProposal?.reason ??
          "The vector edit preview is unavailable.",
      );
      return;
    }

    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    const baseVector = findLayer(gesture.design, gesture.vectorId);
    const currentVector =
      current === null ? undefined : findLayer(current.currentDesign, gesture.vectorId);
    if (
      current === null ||
      current.documentId !== gesture.documentId ||
      baseVector === undefined ||
      baseVector.kind !== "vector-path" ||
      currentVector === undefined ||
      currentVector.kind !== "vector-path" ||
      JSON.stringify(currentVector) !== JSON.stringify(baseVector)
    ) {
      setFeedback("The vector path changed before the edit completed.");
      return;
    }

    if (
      JSON.stringify(vectorProposal.subpaths) ===
      JSON.stringify(currentVector.subpaths)
    ) {
      setFeedback(null);
      return;
    }

    const resolved = new PaperJsGeometryAdapter().resolvePathProposal(
      currentVector,
      vectorProposal.subpaths,
    );
    if (resolved.status === "failure") {
      setFeedback(resolved.reason);
      return;
    }

    const next = structuredClone(current.currentDesign);
    replaceLayer(next, gesture.vectorId, resolved.value);
    commitDesign(next);
    setFeedback(null);
    return;
  }

  if (gesture.kind === "resize" || gesture.kind === "rotate") {
    const responsiveProposal = displayedProposal?.responsiveLayout;
    updateTransient({ gesture: null });
    removeCapture(event);

    if (displayedProposal?.valid === true && responsiveProposal === undefined) {
      setFeedback(null);
      return;
    }

    if (
      displayedProposal === null ||
      responsiveProposal === undefined ||
      !displayedProposal.valid
    ) {
      setFeedback(
        displayedProposal?.reason ?? "The current transform preview is unavailable.",
      );
      return;
    }

    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null || current.documentId !== gesture.documentId) {
      setFeedback("The transformed object's document is no longer open.");
      return;
    }

    const result = new ResponsiveLayoutProcessor(
      undefined,
      current.currentDesign,
    ).resolveGestureCommand(responsiveProposal);
    if (!result.accepted) {
      setFeedback(result.reason ?? "The object transform could not be committed.");
      return;
    }

    if (result.command !== undefined) {
      commitDesign(result.command.design);
    }
    setFeedback(null);
    return;
  }

  if (gesture.kind === "guide") {
    const guideProposal = displayedProposal?.guide;
    const current = openDraft();

    const next = structuredClone(current.currentDesign);
    const page = next.pages.find((candidate) => candidate.pageId === gesture.pageId);

    if (page === undefined) {
      setFeedback("The guide page no longer exists.");
      updateTransient({ gesture: null });
      removeCapture(event);
      return;
    }

    const index = page.guides.findIndex((guide) => guide.guideId === gesture.guideId);

    if (index < 0) {
      setFeedback("The guide no longer exists.");
      updateTransient({ gesture: null });
      removeCapture(event);
      return;
    }

    const oldGuide = page.guides[index];

    if (oldGuide === undefined) {
      throw new Error("The active guide is unavailable.");
    }

    if (
      displayedProposal === null ||
      guideProposal === undefined ||
      !displayedProposal.valid ||
      guideProposal.pageId !== gesture.pageId ||
      guideProposal.guideId !== gesture.guideId ||
      guideProposal.orientation !== oldGuide.orientation
    ) {
      setFeedback("The current guide preview is unavailable.");
      updateTransient({ gesture: null });
      removeCapture(event);
      return;
    }

    page.guides[index] = {
      ...oldGuide,
      coordinate: guideProposal.coordinate,
    };
    updateTransient({ gesture: null });
    removeCapture(event);
    commitDesign(next);
    return;
  }

  if (gesture.kind === "move") {
    updateTransient({ gesture: null });
    removeCapture(event);
    commitMoveGesture(gesture, displayedProposal);
    return;
  }

  if (gesture.kind === "prototype-connection") {
    const proposal = useEditorUiStore.getState().prototypeConnectionProposal;

    if (proposal === null) {
      setFeedback("The prototype connection proposal is unavailable.");
    } else {
      const result = new PrototypeConfigurationProcessor()
        .commitPrototypeConnection(proposal);

      if (!result.accepted) {
        setFeedback(result.issue.message);
      } else {
        setFeedback(null);
      }
    }

    useEditorUiStore.getState().setPrototypeConnectionProposal(null);
    updateTransient({ gesture: null });
    removeCapture(event);
    return;
  }

  if (gesture.kind === "component-placement") {
    const proposal = displayedProposal?.placement;
    const intent = useEditorUiStore.getState().componentPlacementIntent;
    const pageId = useEditorUiStore.getState().continuity.activePageId;
    const current = useDesignStore.getState().getOpenDesignDraftProjection();

    updateTransient({ gesture: null });
    removeCapture(event);
    if (
      current === null ||
      intent === null ||
      proposal === undefined ||
      displayedProposal?.valid !== true ||
      pageId !== proposal.pageId ||
      current.documentId !== gesture.documentId ||
      proposal.documentId !== gesture.documentId ||
      proposal.assetId !== gesture.assetId ||
      proposal.memberId !== (gesture.memberId ?? null) ||
      intent.documentId !== gesture.documentId
    ) {
      setFeedback(
        displayedProposal?.reason ??
          "The displayed component placement is no longer valid.",
      );
    } else {
      const issue = componentPlacementIssue(current.currentDesign, proposal);
      if (issue !== null) {
        setFeedback(issue);
      } else {
        placeComponent(proposal);
      }
    }
    if (intent === null) {
      setFeedback("The component placement intent is no longer available.");
    }
  }
}

function cancelGesture(event?: React.PointerEvent<Element>): void {
  const gesture = transientState.gesture;

  if (event !== undefined && gesture !== null && gesture.pointerId !== event.pointerId) {
    return;
  }
  cancelPendingCanvasPointerMove();

  if (event !== undefined && event.currentTarget.hasPointerCapture(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId);
  }

  if (gesture?.kind === "gradient-endpoint") {
    useEditorUiStore.getState().setInspectorPropertyPreview(null);
  }

  if (gesture?.kind === "prototype-connection") {
    useEditorUiStore.getState().setPrototypeConnectionProposal(null);
  }

  if (gesture?.kind === "component-placement") {
    useEditorUiStore.getState().setComponentPlacementIntent(null);
  }

  useEditorUiStore.getState().setGesturePreviewProposal(null);

  updateTransient({
    gesture: null,
    cropProposal: null,
    selectedBooleanOperandId: null,
    feedback: null,
  });

  if (transientState.cropEdit !== null) {
    updateTransient({ cropEdit: null });
    useEditorUiStore.setState({ cropTargetLayerId: null });
    setActiveTool("select");
  }

  CanvasGesturePreviewFrame.clearProposal();
  if (gesture?.kind === "pen-anchor") {
    useEditorUiStore.getState().setPenPathProposal(gesture.previous);
  }
}

function clearPageBoundCanvasContext(): void {
  cancelGesture();
  updateTransient({
    gesture: null,
    selectedGuide: null,
    feedback: null,
    textEdit: null,
    cropEdit: null,
    cropProposal: null,
    renameLayerId: null,
    renameDraft: "",
    pageNameDrafts: {},
    draggedPageId: null,
    pageInsertionPosition: null,
    pendingPageDeletionId: null,
    selectedBooleanOperandId: null,
    snapCandidate: null,
  });
  CanvasGesturePreviewFrame.clearProposal();
}

function setActiveTool(tool: CanvasDrawingTool): void {
  writeContinuity({ activeTool: tool });
}

function undo(): void {
  if (useDesignStore.getState().documentId === null) {
    return;
  }

  useDesignStore.temporal.getState().undo();
  pruneDeletedSelection();
}

function redo(): void {
  if (useDesignStore.getState().documentId === null) {
    return;
  }

  useDesignStore.temporal.getState().redo();
  pruneDeletedSelection();
}

function invokeHierarchyOperation(
  operation: (processor: LayerHierarchyProcessor) => unknown,
  name: string,
): void {
  commitProcessorResult(operation(new LayerHierarchyProcessor()), name);
}

function fieldOwnsKeyboard(event: { target: EventTarget | null }): boolean {
  return event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLSelectElement ||
    (event.target instanceof HTMLElement && event.target.isContentEditable) ||
    (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true'], [role='textbox'], [role='combobox']") !== null);
}

function pruneDeletedSelection(): void {
  const design = openDraft().currentDesign;
  const ui = useEditorUiStore.getState();
  const selection = (ui.continuity.selection ?? []).filter((reference) =>
    findLayer(design, reference.kind === "authored-layer" ? reference.layerId : reference.instanceId) !== undefined);
  if (selection.length !== ui.continuity.selection?.length) setSelection(selection);
  if (ui.hover !== null && findLayer(design, ui.hover.kind === "authored-layer" ? ui.hover.layerId : ui.hover.instanceId) === undefined) {
    useEditorUiStore.setState({ hover: null });
  }
}

function deleteUnlockedSelection(selectedIds: AuthoredDesignLayerIdentity[]): boolean {
  const ids = unlockedDeletionRoots(openDraft().currentDesign, selectedIds);
  if (ids.length === 0) return false;
  const result = new LayerHierarchyProcessor().deleteSelection(ids);
  if (!commitProcessorResult(result, "Layer deletion")) return false;
  pruneDeletedSelection();
  return true;
}

function handleDeleteSelection(
  event: Pick<KeyboardEvent, "key" | "target" | "preventDefault" | "defaultPrevented"> & { isComposing?: boolean },
  selectedIds: AuthoredDesignLayerIdentity[],
): void {
  if (event.defaultPrevented || event.isComposing || (event.key !== "Delete" && event.key !== "Backspace") ||
    transientState.textEdit !== null || fieldOwnsKeyboard(event) ||
    useEditorUiStore.getState().continuity.mode === "prototype" || transientState.gesture !== null ||
    useEditorUiStore.getState().inspectorPropertyPreview !== null) return;
  if (selectedIds.length === 0) return;
  event.preventDefault();
  deleteUnlockedSelection(selectedIds);
}

function beginLayerRename(layerId: AuthoredDesignLayerIdentity): void {
  const layer = findLayer(openDraft().currentDesign, layerId);

  if (layer === undefined) {
    setFeedback(`Layer ${layerId} no longer exists.`);
    return;
  }

  updateTransient({
    renameLayerId: layerId,
    renameDraft: layer.name,
    feedback: null,
  });
}

function commitLayerRename(
  layerId: AuthoredDesignLayerIdentity,
  name: string,
): void {
  const result = new LayerHierarchyProcessor().renameLayer(layerId, name);

  if (commitProcessorResult(result, "Layer rename")) {
    updateTransient({ renameLayerId: null, renameDraft: "" });
  }
}

function toggleLayerVisibility(
  event: React.MouseEvent<HTMLElement>,
  layerId: AuthoredDesignLayerIdentity,
): void {
  event.stopPropagation();
  invokeHierarchyOperation(
    (processor) => processor.toggleVisibility(layerId),
    "Layer visibility",
  );
}

function toggleLayerLock(
  event: React.MouseEvent<HTMLElement>,
  layerId: AuthoredDesignLayerIdentity,
): void {
  event.stopPropagation();
  invokeHierarchyOperation(
    (processor) => processor.toggleLock(layerId),
    "Layer lock",
  );
}

function selectLayerFromTree(
  event: LayerTreeInputEvent,
  target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
): void {
  const resolved = new ReusableComponentProcessor().resolveTreeTarget(target);
  const current = useEditorUiStore.getState().continuity.selection ?? [];
  const matchesTarget = (reference: EditorLayerSelectionReference): boolean =>
    typeof target === "string"
      ? reference.kind === "authored-layer" && reference.layerId === target
      : reference.kind === "component-descendant" &&
        reference.instanceId === target.instanceId &&
        reference.descendantId === target.descendantId;

  if (event.shiftKey) {
    const existingIndex = current.findIndex(matchesTarget);
    const next =
      existingIndex < 0
        ? [...current, resolved]
        : current.filter((_, index) => index !== existingIndex);
    setSelection(next);
  } else {
    setSelection([resolved]);
  }
}

function toggleLayerTreeExpansion(layerId: AuthoredDesignLayerIdentity): void {
  const expanded = useEditorUiStore.getState().continuity.expandedLayerIds ?? [];
  writeContinuity({
    expandedLayerIds: expanded.includes(layerId)
      ? expanded.filter((candidate) => candidate !== layerId)
      : [...expanded, layerId],
  });
}

function setHoveredLayer(layerId: AuthoredDesignLayerIdentity | null): void {
  if (layerId !== null) {
    const layer = findLayer(openDraft().currentDesign, layerId);

    if (layer === undefined || !effectiveVisible(openDraft().currentDesign, layer)) {
      useEditorUiStore.setState({ hover: null });
      return;
    }

    useEditorUiStore.setState({
      hover: { kind: "authored-layer", layerId },
    });
    return;
  }

  useEditorUiStore.setState({ hover: null });
}

function createBooleanObject(
  selectedLayerIds: AuthoredDesignLayerIdentity[],
  operation: BooleanGeometryOperation,
): void {
  const current = openDraft();
  const design = current.currentDesign;

  if (
    selectedLayerIds.length < 2 ||
    selectedLayerIds.length > resourceBudgets.maxDocumentLayers ||
    new Set(selectedLayerIds).size !== selectedLayerIds.length
  ) {
    setFeedback("Boolean creation requires at least two distinct layers within the installation layer budget.");
    return;
  }

  const operands = selectedLayerIds.map((layerId) => {
    const layer = findLayer(design, layerId);

    if (layer === undefined) {
      throw new Error(`Boolean operand ${layerId} does not exist.`);
    }

    return layer;
  });
  const first = operands[0];

  if (first === undefined) {
    throw new Error("Boolean operands are unavailable.");
  }

  if (
    operands.some(
      (layer) =>
        layer.parentLayerId !== first.parentLayerId ||
        layer.pageId !== first.pageId ||
        layer.locked ||
        !(
          layer.kind === "rectangle" ||
          layer.kind === "ellipse" ||
          layer.kind === "polygon" ||
          layer.kind === "line" ||
          layer.kind === "boolean" ||
          (layer.kind === "vector-path" &&
            layer.subpaths.length > 0 &&
            layer.subpaths.every((subpath) => subpath.closed || isStraightOpenSubpath(subpath)))
        ),
    )
  ) {
    setFeedback(
      "Boolean operands must be unlocked sibling closed shapes, paths, or stroked lines.",
    );
    return;
  }

  if (first.parentLayerId !== null) {
    const parent = findLayer(design, first.parentLayerId);

    if (
      parent?.kind === "frame" ||
      parent?.kind === "component-definition"
    ) {
      if (parent.layout.kind === "auto") {
        setFeedback("Move Boolean operands out of Auto layout first.");
        return;
      }
    }
  }

  const computed = new PaperJsGeometryAdapter().computeBoolean(
    operation,
    operands,
    design.layers,
  );

  if (computed.status === "failure") {
    setFeedback(computed.reason);
    return;
  }

  const ordered = [...operands].sort(
    (left, right) =>
      left.siblingOrder - right.siblingOrder ||
      left.layerId.localeCompare(right.layerId),
  );
  const frontmost = ordered[ordered.length - 1];

  if (frontmost === undefined) {
    throw new Error("Boolean stacking order is unavailable.");
  }

  const next = structuredClone(design);
  const id = globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
  const sourceFill = appearanceFill(ordered[0] as AuthoredDesignLayerRecord);
  const sourceStroke = layerStroke(ordered[0] as AuthoredDesignLayerRecord);
  const booleanLayer: AuthoredBooleanLayer = {
    ...frontmost,
    kind: "boolean",
    layerId: id,
    name: "Boolean",
    siblingOrder: frontmost.siblingOrder,
    operation,
    operandLayerIds: ordered.map((layer) => layer.layerId),
    appearance: {
      fill: sourceFill,
      stroke: sourceStroke,
      shadow: null,
    },
  };

  next.layers[id] = booleanLayer;
  const siblingList =
    first.parentLayerId === null
      ? rootsOfPage(next, first.pageId)
      : childrenOf(next, first.parentLayerId);
  const frontmostIndex = siblingList.findIndex(
    (layer) => layer.layerId === frontmost.layerId,
  );

  if (frontmostIndex < 0) {
    throw new Error("The Boolean operand is missing from its sibling order.");
  }

  const insertion = frontmostIndex + 1;
  const newOrder = [
    ...siblingList.slice(0, insertion),
    booleanLayer,
    ...siblingList.slice(insertion),
  ];

  newOrder.forEach((layer, siblingOrder) => {
    replaceLayer(next, layer.layerId, { ...layer, siblingOrder });
  });

  commitDesign(next);
  updateTransient({ selectedBooleanOperandId: null });
  setSelection([{ kind: "authored-layer", layerId: id }]);
  setFeedback(null);
}

function changeBooleanOperation(
  booleanId: AuthoredDesignLayerIdentity,
  operation: BooleanGeometryOperation,
): void {
  const current = openDraft();
  const booleanLayer = findLayer(current.currentDesign, booleanId);

  if (booleanLayer === undefined || booleanLayer.kind !== "boolean") {
    setFeedback("The selected Boolean object is unavailable.");
    return;
  }

  const operands = booleanLayer.operandLayerIds.map((operandId) => {
    const operand = findLayer(current.currentDesign, operandId);

    if (operand === undefined) {
      throw new Error(`Boolean operand ${operandId} does not exist.`);
    }

    return operand;
  });
  const result = new PaperJsGeometryAdapter().computeBoolean(operation, operands, current.currentDesign.layers);

  if (result.status === "failure") {
    setFeedback(result.reason);
    return;
  }

  const next = structuredClone(current.currentDesign);
  const updated = findLayer(next, booleanId);

  if (updated === undefined || updated.kind !== "boolean") {
    throw new Error("The Boolean layer changed during operation validation.");
  }

  replaceLayer(next, booleanId, { ...updated, operation });
  commitDesign(next);
  setFeedback(null);
}

function releaseBooleanObject(booleanId: AuthoredDesignLayerIdentity): void {
  const current = openDraft();
  const booleanLayer = findLayer(current.currentDesign, booleanId);

  if (booleanLayer === undefined || booleanLayer.kind !== "boolean") {
    setFeedback("The selected Boolean object is unavailable.");
    return;
  }

  if (booleanLayer.parentLayerId !== null) {
    const parent = findLayer(current.currentDesign, booleanLayer.parentLayerId);

    if (
      (parent?.kind === "frame" || parent?.kind === "component-definition") &&
      parent.layout.kind === "auto"
    ) {
      setFeedback("Move the Boolean object out of Auto layout before release.");
      return;
    }
  }

  const next = structuredClone(current.currentDesign);
  const entry = findLayerEntry(next, booleanId);

  if (entry === undefined) {
    throw new Error("The selected Boolean object disappeared.");
  }

  delete next.layers[entry[0]];
  const siblings =
    booleanLayer.parentLayerId === null
      ? rootsOfPage(next, booleanLayer.pageId)
      : childrenOf(next, booleanLayer.parentLayerId);

  siblings.forEach((layer, siblingOrder) => {
    replaceLayer(next, layer.layerId, { ...layer, siblingOrder });
  });

  commitDesign(next);
  setFeedback(null);
}

function flattenBoolean(booleanId: AuthoredDesignLayerIdentity): void {
  const current = openDraft();
  const booleanLayer = findLayer(current.currentDesign, booleanId);

  if (booleanLayer === undefined || booleanLayer.kind !== "boolean") {
    setFeedback("The selected Boolean object is unavailable.");
    return;
  }

  const operands = booleanLayer.operandLayerIds.map((operandId) => {
    const operand = findLayer(current.currentDesign, operandId);

    if (operand === undefined) {
      throw new Error(`Boolean operand ${operandId} does not exist.`);
    }

    return operand;
  });
  const adapter = new PaperJsGeometryAdapter();
  const computed = adapter.computeBoolean(booleanLayer.operation, operands, current.currentDesign.layers);

  if (computed.status === "failure") {
    setFeedback(computed.reason);
    return;
  }

  if (computed.value.empty) {
    setFeedback("An empty Boolean result cannot be flattened.");
    return;
  }

  const flattened = adapter.flattenBooleanResult(computed.value);

  if (flattened.status === "failure") {
    setFeedback(flattened.reason);
    return;
  }

  const next = structuredClone(current.currentDesign);
  const entry = findLayerEntry(next, booleanId);

  if (entry === undefined || entry[1].kind !== "boolean") {
    throw new Error("The Boolean object changed during flattening.");
  }

  const vector: AuthoredVectorPathLayer = {
    ...entry[1],
    kind: "vector-path",
    transform: { x: 0, y: 0, rotationDegrees: 0 },
    subpaths: flattened.value,
    appearance: entry[1].appearance,
  };

  for (const layerId of [booleanId, ...collectBooleanOperandIds(next.layers, booleanLayer.operandLayerIds)]) {
    const layerEntry = findLayerEntry(next, layerId);

    if (layerEntry !== undefined) {
      delete next.layers[layerEntry[0]];
    }
  }

  next.layers[entry[0]] = vector;

  const siblings =
    booleanLayer.parentLayerId === null
      ? rootsOfPage(next, booleanLayer.pageId)
      : childrenOf(next, booleanLayer.parentLayerId);

  siblings.forEach((layer, siblingOrder) => {
    replaceLayer(next, layer.layerId, { ...layer, siblingOrder });
  });

  commitDesign(next);
  setSelection([{ kind: "authored-layer", layerId: booleanId }]);
  setFeedback(null);
}

function createMask(selectedLayerIds: AuthoredDesignLayerIdentity[]): void {
  const result = new LayerHierarchyProcessor().validateMaskHierarchy(
    selectedLayerIds,
  );

  if (!isRecord(result) || typeof result.accepted !== "boolean") {
    throw new TypeError("Mask validation returned an invalid result.");
  }

  if (!result.accepted) {
    if (typeof result.reason !== "string") {
      throw new Error("Mask validation rejected without a reason.");
    }

    setFeedback(result.reason);
    return;
  }

  if (result.proposal === undefined) {
    throw new Error("Mask validation accepted without a complete proposal.");
  }

  const next = proposalDesign(result.proposal);
  const createdMask = Object.values(next.layers).find(
    (layer) =>
      layer.kind === "mask-group" &&
      !Object.values(openDraft().currentDesign.layers).some(
        (existing) => existing.layerId === layer.layerId,
      ),
  );

  commitDesign(next);

  if (createdMask !== undefined) {
    setSelection([{ kind: "authored-layer", layerId: createdMask.layerId }]);
  }

  setFeedback(null);
}

function releaseMask(maskGroupId: AuthoredDesignLayerIdentity): void {
  const result = new LayerHierarchyProcessor().validateMaskRelease(maskGroupId);

  if (!isRecord(result) || typeof result.accepted !== "boolean") {
    throw new TypeError("Mask release returned an invalid result.");
  }

  if (!result.accepted) {
    if (typeof result.reason !== "string") {
      throw new Error("Mask release rejected without a reason.");
    }

    setFeedback(result.reason);
    return;
  }

  if (result.proposal === undefined) {
    throw new Error("Mask release accepted without a complete proposal.");
  }

  commitDesign(proposalDesign(result.proposal));
  useEditorUiStore.setState({ maskChildEditContext: null });
  setSelection([]);
  setFeedback(null);
}

function deletePage(
  pageId: AuthoredDesignPageIdentity,
): { accepted: boolean; reason?: string } {
  const activePageId = useEditorUiStore.getState().continuity.activePageId;
  const before = openDraft().currentDesign;

  if (!before.pages.some((page) => page.pageId === pageId)) {
    return { accepted: false, reason: `Page ${pageId} does not exist.` };
  }

  if (before.pages.length <= 1) {
    return { accepted: false, reason: "The final page cannot be deleted." };
  }

  new DocumentPageManagementProcessor().deletePage(pageId);
  const after = useDesignStore.getState().getOpenDesignDraftProjection();

  if (after === null) {
    throw new Error("The open design disappeared during page deletion.");
  }

  const accepted = !after.currentDesign.pages.some(
    (page) => page.pageId === pageId,
  );

  if (accepted && activePageId === pageId) {
    clearPageBoundCanvasContext();
  }

  return accepted
    ? { accepted: true }
    : {
        accepted: false,
        reason:
          useEditorUiStore.getState().viewValidationFeedback ??
          "The page could not be deleted.",
      };
}

function enterCropMode(layerId: AuthoredDesignLayerIdentity): void {
  const current = openDraft();
  const selected = useEditorUiStore.getState().continuity.selection ?? [];

  if (
    selected.length !== 1 ||
    selected[0]?.kind !== "authored-layer" ||
    selected[0].layerId !== layerId
  ) {
    setFeedback("Select the image layer before entering crop mode.");
    return;
  }

  const layer = findLayer(current.currentDesign, layerId);

  if (layer === undefined || layer.kind !== "image" || layer.locked) {
    setFeedback("Crop mode requires a selected, editable image layer.");
    return;
  }

  if (layer.fitting === "contain") {
    setFeedback("Contain centers the complete image; crop editing is unavailable.");
    return;
  }

  const assets = new ImageAssetInterface();

  void assets.readSourceMetadata(layer.sourceId).then((metadata) => {
    const latest = openDraft();
    const target = findLayer(latest.currentDesign, layerId);

    if (
      latest.documentId !== current.documentId ||
      target === undefined ||
      target.kind !== "image" ||
      target.fitting !== "cover" ||
      target.sourceId !== layer.sourceId ||
      !useEditorUiStore.getState().continuity.selection?.some((reference) =>
        reference.kind === "authored-layer" && reference.layerId === layerId,
      )
    ) {
      setFeedback("The crop target changed before crop mode opened.");
      return;
    }

    updateTransient({
      cropEdit: {
        documentId: latest.documentId,
        layerId,
        sourceWidth: metadata.width,
        sourceHeight: metadata.height,
        initialOffset: target.cropSourceOffset,
      },
      cropProposal: target.cropSourceOffset,
      feedback: null,
    });
    useEditorUiStore.setState({ cropTargetLayerId: layerId });
    setActiveTool("select");
  }).catch((error: unknown) => {
    if (error instanceof Error) {
      setFeedback(error.message);
      return;
    }

    throw error;
  });
}

function cropOffsetForPointer(
  layer: AuthoredImageLayer,
  crop: CropEditState,
  delta: DesignPoint,
): DesignPoint {
  const sourceScale = Math.max(
    layer.size.width / crop.sourceWidth,
    layer.size.height / crop.sourceHeight,
  );
  const renderedWidth = crop.sourceWidth * sourceScale;
  const renderedHeight = crop.sourceHeight * sourceScale;
  const overflowX = Math.max(0, renderedWidth - layer.size.width);
  const overflowY = Math.max(0, renderedHeight - layer.size.height);
  const maxSourceOffsetX = overflowX / (sourceScale * 2);
  const maxSourceOffsetY = overflowY / (sourceScale * 2);

  return {
    x: Math.min(
      maxSourceOffsetX,
      Math.max(-maxSourceOffsetX, crop.initialOffset.x - delta.x / sourceScale),
    ),
    y: Math.min(
      maxSourceOffsetY,
      Math.max(-maxSourceOffsetY, crop.initialOffset.y - delta.y / sourceScale),
    ),
  };
}

function finishCropEdit(): void {
  const crop = transientState.cropEdit;
  const proposal = transientState.cropProposal;

  if (crop === null) {
    return;
  }

  const current = useDesignStore.getState().getOpenDesignDraftProjection();

  if (current === null || current.documentId !== crop.documentId) {
    updateTransient({ cropEdit: null, cropProposal: null });
    useEditorUiStore.setState({ cropTargetLayerId: null });
    setFeedback("The crop document is no longer open.");
    return;
  }

  const layer = findLayer(current.currentDesign, crop.layerId);

  if (layer === undefined || layer.kind !== "image") {
    updateTransient({ cropEdit: null, cropProposal: null });
    useEditorUiStore.setState({ cropTargetLayerId: null });
    setFeedback("The crop target is no longer available.");
    return;
  }

  if (
    proposal !== null &&
    (proposal.x !== layer.cropSourceOffset.x ||
      proposal.y !== layer.cropSourceOffset.y)
  ) {
    const next = structuredClone(current.currentDesign);
    const updated = findLayer(next, layer.layerId);

    if (updated === undefined || updated.kind !== "image") {
      throw new Error("The crop target changed during commit.");
    }

    replaceLayer(next, layer.layerId, {
      ...updated,
      cropSourceOffset: proposal,
    });
    commitDesign(next);
  }

  updateTransient({ cropEdit: null, cropProposal: null });
  useEditorUiStore.setState({ cropTargetLayerId: null });
  setActiveTool("select");
  setFeedback(null);
}

function componentPlacementIssue(
  design: DesignCompositionSnapshot,
  proposal: ComponentPlacementProposal,
): string | null {
  const resolution = new ReusableComponentProcessor().resolveInstancePlacementProposal(
    proposal,
    design,
  );
  return resolution.valid
    ? null
    : resolution.issue?.message ?? "The component placement is invalid.";
}

function publishComponentPlacementProposal(
  proposal: ComponentPlacementProposal,
  design: DesignCompositionSnapshot,
): void {
  const resolution = new ReusableComponentProcessor()
    .resolveInstancePlacementProposal(proposal, design);
  const issue = resolution.valid
    ? null
    : resolution.issue?.message ?? "The component placement is invalid.";
  const destination =
    proposal.destinationLayerId === null
      ? undefined
      : findLayer(design, proposal.destinationLayerId);
  const geometry: Record<
    string,
    { x: number; y: number; width: number; height: number }
  > = {};

  if (destination !== undefined) {
    geometry[destination.layerId] = layerBounds(
      design,
      destination.layerId,
      new SharedTextLayoutRules(),
    );
  }

  if (resolution.valid && resolution.preview !== undefined) {
    geometry[resolution.preview.instanceId] = layerBounds(
      resolution.preview.design,
      resolution.preview.instanceId,
      new SharedTextLayoutRules(),
    );
  }

  useEditorUiStore.getState().setGesturePreviewProposal({
    geometry,
    valid: issue === null,
    ...(issue === null ? {} : { reason: issue }),
    placement: proposal,
  });
}

function makeComponentPlacementProposal(
  intent: NonNullable<
    ReturnType<typeof useEditorUiStore.getState>["componentPlacementIntent"]
  >,
  pageId: AuthoredDesignPageIdentity,
  position: DesignPoint,
  destinationLayerId: AuthoredDesignLayerIdentity | null,
  design: DesignCompositionSnapshot,
): ComponentPlacementProposal {
  const destination =
    destinationLayerId === null
      ? undefined
      : findLayer(design, destinationLayerId);
  const insertsIntoDestination =
    destination !== undefined &&
    (destination.kind === "frame" ||
      destination.kind === "component-definition" ||
      destination.kind === "group");
  const parentLayerId =
    destination === undefined
      ? null
      : insertsIntoDestination
        ? destination.layerId
        : destination.parentLayerId;
  const localPosition =
    parentLayerId === null
      ? position
      : inverseTransformPoint(worldMatrix(design, parentLayerId), position);
  const siblings =
    parentLayerId === null
      ? rootsOfPage(design, pageId)
      : childrenOf(design, parentLayerId);

  return {
    assetId: intent.assetId,
    memberId: intent.memberId,
    documentId: intent.documentId,
    pageId,
    position: localPosition,
    canvasPosition: position,
    parentLayerId,
    insertionPosition:
      destination === undefined
        ? siblings.length
        : insertsIntoDestination
          ? siblings.length
          : destination.siblingOrder,
    destinationLayerId,
  };
}

function placeComponent(proposal: ComponentPlacementProposal): boolean {
  const current = useDesignStore.getState().getOpenDesignDraftProjection();

  if (current === null) {
    setFeedback("Open a design before placing a component.");
    return false;
  }

  if (current.documentId !== proposal.documentId) {
    setFeedback("The component placement belongs to a different document.");
    return false;
  }

  const result = new ReusableComponentProcessor().createLinkedInstance(
    proposal,
  );
  if (!result.accepted) {
    setFeedback(
      result.issue?.message ?? "The component placement could not be committed.",
    );
    return false;
  }

  if (result.command === undefined || result.instanceId === undefined) {
    throw new Error(
      "The accepted component placement omitted its instance command.",
    );
  }

  commitDesign(result.command);
  setSelection([{ kind: "authored-layer", layerId: result.instanceId }]);
  useEditorUiStore.getState().setComponentPlacementIntent(null);
  useEditorUiStore.getState().setGesturePreviewProposal(null);
  setFeedback(null);
  return true;
}

async function placeImage(
  sourceId: ImageSourceIdentity,
  placement: {
    documentId: AuthoredDocumentIdentity;
    pageId: AuthoredDesignPageIdentity;
    position: DesignPoint;
    parentLayerId?: AuthoredDesignLayerIdentity;
    insertionIndex?: number;
  },
): Promise<void> {
  const current = useDesignStore.getState().getOpenDesignDraftProjection();

  if (current === null || current.documentId !== placement.documentId) {
    throw new Error("The image placement targets a different open document.");
  }

  const parentLayerId = placement.parentLayerId ?? null;
  const assets = new ImageAssetInterface();
  const collection = await assets.listDocumentSources(placement.documentId);
  const metadata = collection.assets.find((asset) => asset.sourceId === sourceId);

  if (metadata === undefined) {
    throw new Error("The image source is not associated with this document.");
  }

  const latest = useDesignStore.getState().getOpenDesignDraftProjection();

  if (latest === null || latest.documentId !== placement.documentId) {
    throw new Error("The document changed before image placement completed.");
  }

  if (!latest.currentDesign.pages.some((page) => page.pageId === placement.pageId)) {
    throw new Error("The indicated image placement page no longer exists.");
  }

  const layerId =
    globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
  const validated = new LayerHierarchyProcessor().validateImagePlacement(
    sourceId,
    {
      documentId: placement.documentId,
      pageId: placement.pageId,
      ...(parentLayerId === null ? {} : { parentLayerId }),
      position: placement.position,
      ...(placement.insertionIndex === undefined
        ? {}
        : { insertionIndex: placement.insertionIndex }),
      layerId,
      name: metadata.filename,
      intrinsicSize: { width: metadata.width, height: metadata.height },
    },
    collection,
  );

  if (!validated.accepted) {
    throw new Error(validated.reason);
  }

  const candidateDesign = validated.placement.design;
  const resolvedImage = findLayer(candidateDesign, layerId);
  if (
    resolvedImage === undefined ||
    resolvedImage.kind !== "image" ||
    resolvedImage.sourceId !== sourceId
  ) {
    throw new TypeError(
      "The resolved image placement does not contain the proposed image.",
    );
  }

  commitDesign(candidateDesign);
  setSelection([{ kind: "authored-layer", layerId }]);
  setFeedback(null);
}

function handleCanvasDrop(
  event: React.DragEvent<HTMLElement>,
  queryClient: QueryClient,
  imageAssets: ImageAssetInterface,
): void {
  event.preventDefault();

  const files = Array.from(event.dataTransfer.files);

  if (files.length === 0) {
    handleReadyImageAssetDrop(event);
    return;
  }

  event.stopPropagation();

  const current = openDraft();
  const activePageId = useEditorUiStore.getState().continuity.activePageId;

  if (
    activePageId === undefined ||
    pageOf(current.currentDesign, activePageId) === undefined
  ) {
    setFeedback("Choose an existing page before placing an image.");
    return;
  }

  const targetSvg =
    event.target instanceof Element
      ? event.target.closest<SVGSVGElement>("[data-designflow-canvas]")
      : null;
  const svg =
    targetSvg ??
    (event.currentTarget instanceof SVGSVGElement
      ? event.currentTarget
      : event.currentTarget.querySelector<SVGSVGElement>(
          "[data-designflow-canvas]",
        ));

  if (svg === null) {
    setFeedback("The image drop did not identify a canvas position.");
    return;
  }

  const view = useEditorUiStore.getState().continuity.view;

  if (view === undefined) {
    setFeedback("The canvas view is unavailable for image placement.");
    return;
  }

  const pointerPosition = screenToDesign(
    { x: event.clientX, y: event.clientY },
    svg.getBoundingClientRect(),
    view,
  );
  let placementContext: ReturnType<typeof resolveImageCanvasPlacementContext>;
  try {
    placementContext = resolveImageCanvasPlacementContext(
      event.target,
      current.currentDesign,
      activePageId,
      pointerPosition,
    );
  } catch (error: unknown) {
    setFeedback(
      error instanceof Error
        ? error.message
        : "The indicated image placement is unavailable.",
    );
    return;
  }
  const intent: ImageUploadIntent = {
    kind: "canvas-placement",
    documentId: current.documentId,
    pageId: activePageId,
    position: placementContext.position,
    parentLayerId: placementContext.parentLayerId,
    insertionIndex: placementContext.insertionIndex,
  };

  try {
    ImageAssetsPanel.captureImageOperationIntent(intent);
  } catch (error: unknown) {
    setFeedback(
      error instanceof Error
        ? error.message
        : "The indicated image placement is unavailable.",
    );
    return;
  }

  setFeedback("Uploading image before placement…");

  void (async (): Promise<void> => {
    let sourceAccepted = false;

    try {
      for (const file of files) {
        const descriptor = await imageAssets.uploadSource(
          file,
          current.documentId,
          intent,
        );
        sourceAccepted = true;
        await imageAssets.reconcileAcceptedDescriptor(
          descriptor,
          intent,
          (sourceId, placement) =>
            CanvasEditingController.commitImageComposition(sourceId, placement),
        );
      }
      setFeedback(null);
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "The image upload or placement could not be completed.",
      );
    } finally {
      if (sourceAccepted) {
        try {
          await queryClient.invalidateQueries({
            queryKey: ["document_assets", current.documentId],
          });
        } catch (error: unknown) {
          setFeedback(
            error instanceof Error
              ? error.message
              : "The accepted image could not be refreshed in Assets.",
          );
        }
      }

      ImageAssetsPanel.clearImageOperationIntent(intent);
    }
  })();
}

function handleReadyImageAssetDrop(
  event: React.DragEvent<HTMLElement>,
): void {
  event.preventDefault();

  const sourceValue = event.dataTransfer.getData(
    "application/x-designflow-image-source",
  );

  if (sourceValue === "") {
    setFeedback("The dropped image source is unavailable.");
    return;
  }

  const current = openDraft();
  const activePageId = useEditorUiStore.getState().continuity.activePageId;

  if (activePageId === undefined || pageOf(current.currentDesign, activePageId) === undefined) {
    setFeedback("Choose an existing page before placing an image.");
    return;
  }

  const targetSvg =
    event.target instanceof Element
      ? event.target.closest<SVGSVGElement>("[data-designflow-canvas]")
      : null;
  const svg =
    targetSvg ??
    (event.currentTarget instanceof SVGSVGElement
      ? event.currentTarget
      : event.currentTarget.querySelector<SVGSVGElement>(
          "[data-designflow-canvas]",
        ));

  if (svg === null) {
    setFeedback("The image drop did not identify a canvas position.");
    return;
  }

  const view = useEditorUiStore.getState().continuity.view;
  if (view === undefined) {
    setFeedback("The canvas view is unavailable for image placement.");
    return;
  }

  const pointerPosition = screenToDesign(
    { x: event.clientX, y: event.clientY },
    svg.getBoundingClientRect(),
    view,
  );
  try {
    const placementContext = resolveImageCanvasPlacementContext(
      event.target,
      current.currentDesign,
      activePageId,
      pointerPosition,
    );
    void placeImage(sourceValue as ImageSourceIdentity, {
      documentId: current.documentId,
      pageId: activePageId,
      position: placementContext.position,
      insertionIndex: placementContext.insertionIndex,
      ...(placementContext.parentLayerId === null
        ? {}
        : { parentLayerId: placementContext.parentLayerId }),
    }).catch((error: unknown) => {
      setFeedback(
        error instanceof Error
          ? error.message
          : "The image could not be placed.",
      );
    });
  } catch (error: unknown) {
    setFeedback(
      error instanceof Error
        ? error.message
        : "The indicated image placement is unavailable.",
    );
  }
}

function beginGuideCreation(
  event: React.PointerEvent<HTMLElement>,
  orientation: "vertical" | "horizontal",
  design: DesignCompositionSnapshot,
  documentId: AuthoredDocumentIdentity,
  canvasRef: React.RefObject<SVGSVGElement | null>,
): void {
  if (event.button !== 0) {
    return;
  }

  const svg = canvasRef.current;
  const state = useEditorUiStore.getState();
  const activePageId = state.continuity.activePageId;
  const view = state.continuity.view;
  const current = useDesignStore.getState().getOpenDesignDraftProjection();

  if (
    svg === null ||
    activePageId === undefined ||
    view === undefined ||
    current === null ||
    current.documentId !== documentId ||
    pageOf(design, activePageId) === undefined
  ) {
    setFeedback("Choose an open page before creating a guide.");
    return;
  }

  let guideId: string;
  do {
    guideId = `guide-${globalThis.crypto.randomUUID()}`;
  } while (design.pages.some((page) => page.guides.some((guide) => guide.guideId === guideId)));

  updateTransient({
    gesture: {
      kind: "create-guide",
      pointerId: event.pointerId,
      orientation,
      guideId,
      pageId: activePageId,
      documentId,
      design,
    },
    selectedGuide: null,
    feedback: null,
  });
  const point = screenToDesign(
    { x: event.clientX, y: event.clientY },
    svg.getBoundingClientRect(),
    view,
  );
  useEditorUiStore.getState().setGesturePreviewProposal({
    geometry: {},
    valid: true,
    guide: {
      pageId: activePageId,
      guideId,
      orientation,
      coordinate: orientation === "vertical" ? point.x : point.y,
    },
  });
  svg.setPointerCapture(event.pointerId);
  event.preventDefault();
}

function snapCanvasPoint(
  design: DesignCompositionSnapshot, pageId: AuthoredDesignPageIdentity, point: DesignPoint,
  view: BrowserEditorContinuityProjection["view"], excluded: AuthoredDesignLayerIdentity[],
  axes: Array<"x" | "y"> = ["x", "y"],
): { point: DesignPoint; snap?: SnapPreviewProposal } {
  const scale = view.zoomPercent / 100;
  const candidates: Array<{ axis: "x" | "y"; coordinate: number; displacement: number; priority: number; kind: SnapPreviewCandidate["kind"]; identity: string }> = [];
  const add = (axis: "x" | "y", coordinate: number, priority: number, kind: SnapPreviewCandidate["kind"], identity: string): void => {
    const displacement = coordinate - point[axis];
    if (axes.includes(axis) && Math.abs(displacement * scale) <= 5) candidates.push({ axis, coordinate, displacement, priority, kind, identity });
  };
  for (const guide of pageOf(design, pageId)?.guides ?? []) add(guide.orientation === "vertical" ? "x" : "y", guide.coordinate, 0, "guide", guide.guideId);
  for (const layer of nearbySnapLayers(design, pageId, { x: axes.includes("x") ? [point.x] : [], y: axes.includes("y") ? [point.y] : [] }, 5 / scale)) {
    if (layer.pageId !== pageId || !effectiveVisible(design, layer) || excluded.some(id => id === layer.layerId || isLayerAncestor(design, id, layer.layerId))) continue;
    const bounds = layerBounds(design, layer.layerId, new SharedTextLayoutRules());
    for (const axis of ["x", "y"] as const) {
      const size = axis === "x" ? bounds.width : bounds.height;
      add(axis, bounds[axis], 1, "authored-edge", `${layer.layerId}:${axis}:start`);
      add(axis, bounds[axis] + size / 2, 1, "authored-center", `${layer.layerId}:${axis}:center`);
      add(axis, bounds[axis] + size, 1, "authored-edge", `${layer.layerId}:${axis}:end`);
    }
  }
  const spacing = useEditorUiStore.getState().continuity.grid.spacing;
  for (const axis of axes) add(axis, Math.round(point[axis] / spacing) * spacing, 2, "grid", `grid:${axis}:${Math.round(point[axis] / spacing) * spacing}`);
  candidates.sort((a, b) => Math.abs(a.displacement * scale) - Math.abs(b.displacement * scale) || a.priority - b.priority || a.identity.localeCompare(b.identity));
  const winner = candidates[0];
  if (winner === undefined) return { point };
  const snapped = { ...point, [winner.axis]: winner.coordinate };
  return { point: snapped, snap: { proposedGeometry: { ...snapped, width: 0, height: 0 }, candidates: candidates.map(candidate => ({
    kind: candidate.kind, stableIdentity: candidate.identity,
    screenSpaceDisplacement: { x: candidate.axis === "x" ? candidate.displacement * scale : 0, y: candidate.axis === "y" ? candidate.displacement * scale : 0 },
    geometry: { ...snapped, width: 0, height: 0 },
    guide: { orientation: candidate.axis === "x" ? "vertical" : "horizontal", coordinate: candidate.coordinate },
  })) } };
}

function publishTransformGestureProposal(gesture: CanvasTransformGesture, point: DesignPoint, altKey: boolean, shiftKey: boolean): void {
  const layer = findLayer(gesture.design, gesture.layerId);
  if (layer === undefined) return;
  const matrix = canvasWorldMatrix(gesture.design, layer.layerId);
  let dimensions = { layerId: layer.layerId, width: gesture.bounds.width, height: gesture.bounds.height };
  let rotationDegrees: number | undefined;
  let rawCandidate: DesignCompositionSnapshot | undefined;
  let snap: SnapPreviewProposal | undefined;
  let proposedBounds = gesture.bounds;
  try {
    if (gesture.kind === "resize") {
      const handle = gesture.handle ?? "se";
      const current = inverseTransformPoint(matrix, point);
      let delta = { x: current.x - gesture.startPoint.x, y: current.y - gesture.startPoint.y };
      const proportional = layer.kind !== "text" && (shiftKey || canvasResizeMode(gesture.design, layer) === "uniform");
      const movedAxes = [
        ...(/[ew]/.test(handle) && Math.abs(delta.x) > 1e-8 ? ["x" as const] : []),
        ...(/[ns]/.test(handle) && Math.abs(delta.y) > 1e-8 ? ["y" as const] : []),
      ];
      if (!altKey && !proportional && movedAxes.length > 0 && Math.abs(matrix.b) < 1e-8 && Math.abs(matrix.c) < 1e-8) {
        const anchor = {
          x: gesture.bounds.x + (handle.includes("w") ? 0 : handle.includes("e") ? gesture.bounds.width : gesture.bounds.width / 2),
          y: gesture.bounds.y + (handle.includes("n") ? 0 : handle.includes("s") ? gesture.bounds.height : gesture.bounds.height / 2),
        };
        const proposed = canvasTransformPoint(matrix, { x: anchor.x + (/[ew]/.test(handle) ? delta.x : 0), y: anchor.y + (/[ns]/.test(handle) ? delta.y : 0) });
        const snapped = snapCanvasPoint(gesture.design, layer.pageId, proposed, useEditorUiStore.getState().continuity.view!, [layer.layerId], movedAxes);
        const local = inverseTransformPoint(matrix, snapped.point);
        delta = {
          x: movedAxes.includes("x") ? local.x - anchor.x : delta.x,
          y: movedAxes.includes("y") ? local.y - anchor.y : delta.y,
        };
        snap = snapped.snap;
      }
      proposedBounds = resizedBounds(gesture.bounds, handle, delta, proportional);
      dimensions = { layerId: layer.layerId, width: proposedBounds.width, height: proposedBounds.height };
      rawCandidate = resizeCanvasGeometry(gesture.design, layer.layerId, gesture.bounds, proposedBounds);
      if ((layer.kind === "frame" && layer.containerRole !== "section") || layer.kind === "component-definition") {
        const result = new ResponsiveLayoutProcessor(undefined, gesture.design).resolvePlacementProposal({
          frameId: layer.layerId, size: { width: proposedBounds.width, height: proposedBounds.height },
          fixedAxes: (["width", "height"] as const).filter((axis) => Math.abs(proposedBounds[axis] - layer.size[axis]) > 1e-8),
        });
        if (!result.accepted) throw new Error(result.reason ?? "The responsive frame resize is invalid.");
        const transform = rawCandidate.layers[layer.layerId]!.transform;
        rawCandidate = result.resolvedProposal?.design ?? rawCandidate;
        rawCandidate.layers[layer.layerId] = { ...rawCandidate.layers[layer.layerId]!, transform };
      }
    } else {
      const parentMatrix = layer.parentLayerId === null ? identityTransform() : canvasWorldMatrix(gesture.design, layer.parentLayerId);
      const center = layer.kind === "boolean"
        ? { x: gesture.bounds.x + gesture.bounds.width / 2, y: gesture.bounds.y + gesture.bounds.height / 2 }
        : transformPoint(layerMatrix(layer), { x: gesture.bounds.x + gesture.bounds.width / 2, y: gesture.bounds.y + gesture.bounds.height / 2 });
      const start = inverseTransformPoint(parentMatrix, gesture.startPoint), current = inverseTransformPoint(parentMatrix, point);
      let delta = (Math.atan2(current.y - center.y, current.x - center.x) - Math.atan2(start.y - center.y, start.x - center.x)) * 180 / Math.PI;
      delta = ((delta + 180) % 360 + 360) % 360 - 180;
      if (shiftKey) delta = Math.round((layer.transform.rotationDegrees + delta) / 15) * 15 - layer.transform.rotationDegrees;
      rawCandidate = rotateCanvasGeometry(gesture.design, layer.layerId, gesture.bounds, delta);
      rotationDegrees = rawCandidate.layers[layer.layerId]!.transform.rotationDegrees;
    }
    const resolution = new ResponsiveLayoutProcessor(undefined, gesture.design).resolveGestureCommand({
      kind: "responsive-layout-gesture", baseDesign: gesture.design, candidateDesign: rawCandidate,
    });
    if (!resolution.accepted) throw new Error(resolution.reason ?? "The transform proposal is invalid.");
    const candidateDesign = resolution.command?.design ?? rawCandidate;
    const bounds = canvasWorldBounds(candidateDesign, layer.layerId);
    const currentBounds = canvasLocalBounds(candidateDesign, layer.layerId);
    dimensions = { layerId: layer.layerId, width: currentBounds.width, height: currentBounds.height };
    const maskId = useEditorUiStore.getState().maskChildEditContext;
    const mask = maskId === null ? undefined : candidateDesign.layers[maskId];
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry: { ...resolution.command?.resolvedGeometry, [layer.layerId]: bounds },
      valid: true,
      responsiveLayout: { kind: "responsive-layout-gesture", baseDesign: gesture.design, candidateDesign },
      transformFeedback: { ...dimensions, ...(rotationDegrees === undefined ? {} : { rotationDegrees }) },
      ...(snap === undefined ? {} : { snap: { proposedGeometry: bounds, candidates: snap.candidates.map(candidate => ({ ...candidate, geometry: bounds })) } }),
      ...(mask?.kind !== "mask-group" ? {} : { mask: { snapshot: candidateDesign, boundaryLayerId: mask.boundaryLayerId, contentLayerIds: [...mask.contentLayerIds] } }),
    });
  } catch (error) {
    const points = rectCorners(proposedBounds).map(value => canvasTransformPoint(matrix, value));
    const xs = points.map(value => value.x), ys = points.map(value => value.y);
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry: { [layer.layerId]: { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) } },
      valid: false, reason: error instanceof Error ? error.message : "The transform proposal is invalid.",
      transformFeedback: { ...dimensions, ...(rotationDegrees === undefined ? {} : { rotationDegrees }) },
    });
  }
  CanvasGesturePreviewFrame.requestAnimationFrame();
}

let lastCanvasPointerWasPan = false;

function onCanvasPointerDown(
  event: React.PointerEvent<Element>,
  design: DesignCompositionSnapshot,
  documentId: AuthoredDocumentIdentity,
  canvasRef: React.RefObject<SVGSVGElement | null>,
): void {
  if (event.button === 2 || transientState.gesture !== null) return;
  lastCanvasPointerWasPan = false;
  if (transientState.textEdit !== null) {
    if (event.target instanceof Element && event.target.closest("[data-text-edit-region]") !== null) {
      return;
    }
    if (!finishTextEdit()) {
      event.preventDefault();
      return;
    }
    design = openDraft().currentDesign;
  }

  const svg = canvasRef.current;

  if (svg === null) {
    throw new Error("The canvas SVG element is unavailable.");
  }

  const view = useEditorUiStore.getState().continuity.view;

  if (view === undefined) {
    throw new Error("Canvas gestures require an initialized view.");
  }

  const ui = useEditorUiStore.getState();
  const tool = ui.continuity.activeTool ?? "select";
  if (tool === "hand" || event.button === 1) {
    lastCanvasPointerWasPan = true;
    svg.focus({ preventScroll: true });
    updateTransient({
      gesture: {
        kind: "pan",
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        startCenter: view.center,
        zoomPercent: view.zoomPercent,
      },
      feedback: null,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }

  const activePageId = ui.continuity.activePageId;
  if (activePageId === undefined) {
    setFeedback("Choose a page before editing the canvas.");
    return;
  }
  const page = pageOf(design, activePageId);
  if (page === undefined) throw new Error("The active editor page does not exist.");
  if (ui.componentPlacementIntent !== null) return;
  const point = screenToDesign({ x: event.clientX, y: event.clientY }, svg.getBoundingClientRect(), view);

  const gradientHandle = event.target instanceof Element
    ? event.target.closest("[data-gradient-endpoint]")
    : null;
  if (gradientHandle !== null) {
    const state = useEditorUiStore.getState();
    const layerId = state.gradientEditLayerId;
    const endpoint = gradientHandle.getAttribute("data-gradient-endpoint");
    const layer = layerId === null ? undefined : findLayer(design, layerId);
    if (event.button !== 0 || layerId === null || layer === undefined ||
        gradientHandle.getAttribute("data-gradient-layer-id") !== layerId ||
        (endpoint !== "start" && endpoint !== "end") ||
        !isVisibleAndUnlockedThroughHierarchy(design, layer, activePageId)) {
      return;
    }
    state.setInspectorPropertyPreview(null);
    updateTransient({ gesture: {
      kind: "gradient-endpoint",
      pointerId: event.pointerId,
      documentId,
      design,
      layerId,
      endpoint,
      startPoint: inverseTransformPoint(canvasWorldMatrix(design, layerId), point),
    }, feedback: null });
    svg.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }

  const vectorEditTarget = useEditorUiStore.getState().vectorEditTarget;
  const vectorSegmentElement = event.target instanceof Element
    ? event.target.closest<SVGPathElement>("[data-vector-edit-segment]")
    : null;
  const vectorInsertElement = event.target instanceof Element
    ? event.target.closest<SVGGElement>("[data-vector-edit-insert-anchor]")
    : null;
  if (
    tool !== "pen" && vectorEditTarget !== null &&
    ((vectorSegmentElement !== null &&
      vectorSegmentElement.getAttribute("data-vector-edit-layer-id") === vectorEditTarget) ||
      (vectorInsertElement !== null &&
        vectorInsertElement.getAttribute("data-vector-edit-layer-id") === vectorEditTarget))
  ) {
    const hover = vectorSegmentHoverFromEvent(
      event,
      svg,
      design,
      vectorEditTarget,
    );
    if (hover !== null) {
      useEditorUiStore.getState().setHoveredVectorSegment(hover);
    }
    return;
  }

  const targetElement = event.target instanceof Element ? event.target : null;
  const transformHandle = targetElement?.closest<SVGElement>("[data-transform-handle]");
  const legacyHandle = targetElement?.closest<SVGElement>("[data-frame-resize-handle]");
  const transformLayerId = (transformHandle?.getAttribute("data-transform-layer-id") ??
    legacyHandle?.getAttribute("data-frame-resize-handle")) as AuthoredDesignLayerIdentity | null | undefined;
  if (transformLayerId != null) {
    const layer = findLayer(design, transformLayerId);
    if (layer === undefined || !isVisibleAndUnlockedThroughHierarchy(design, layer, activePageId)) {
      setFeedback("Unlock the object and its containers before transforming it.");
      return;
    }
    const handle = transformHandle?.getAttribute("data-transform-handle") ?? "se";
    const bounds = canvasLocalBounds(design, layer.layerId);
    if (handle !== "rotate" && !supportedResizeHandles(layer, bounds, design).includes(handle as ResizeHandle)) {
      setFeedback("This object does not support that resize handle.");
      return;
    }
    const rotating = handle === "rotate";
    setSelection([{ kind: "authored-layer", layerId: layer.layerId }]);
    updateTransient({ gesture: {
      kind: rotating ? "rotate" : "resize", pointerId: event.pointerId,
      startPoint: rotating ? point : inverseTransformPoint(canvasWorldMatrix(design, layer.layerId), point),
      layerId: layer.layerId, documentId, bounds,
      ...(rotating ? {} : { handle: handle as ResizeHandle }), design,
    }, feedback: null });
    setCanvasGesturePreview({ [layer.layerId]: canvasWorldBounds(design, layer.layerId) });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }

  const rulerGuide = page.guides
    .map((guide) => {
      const screen = designToScreen(
        guide.orientation === "vertical"
          ? { x: guide.coordinate, y: point.y }
          : { x: point.x, y: guide.coordinate },
        svg.getBoundingClientRect(),
        view,
      );
      const distance =
        guide.orientation === "vertical"
          ? Math.abs(screen.x - event.clientX)
          : Math.abs(screen.y - event.clientY);
      return { guide, distance };
    })
    .filter((candidate) => candidate.distance <= 5)
    .sort(
      (left, right) =>
        left.distance - right.distance ||
        left.guide.guideId.localeCompare(right.guide.guideId),
    )[0];

  if (rulerGuide !== undefined) {
    updateTransient({
      gesture: {
        kind: "guide",
        pointerId: event.pointerId,
        startPoint: point,
        currentPoint: point,
        guideId: rulerGuide.guide.guideId,
        pageId: activePageId,
        design,
      },
      selectedGuide: {
        documentId,
        pageId: activePageId,
        guideId: rulerGuide.guide.guideId,
      },
      feedback: null,
    });
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry: {},
      valid: true,
      guide: {
        pageId: activePageId,
        guideId: rulerGuide.guide.guideId,
        orientation: rulerGuide.guide.orientation,
        coordinate: rulerGuide.guide.coordinate,
      },
    });
    setActiveTool("select");
    event.currentTarget.setPointerCapture(event.pointerId);
    return;
  }

  if (tool === "pen") {
    const state = useEditorUiStore.getState();
    const previous = state.penPathProposal;
    if (previous !== null && previous.pageId !== activePageId) {
      setFeedback("Finish or cancel the current Pen path before drawing on another page.");
      return;
    }
    const first = previous?.anchors[0];
    const closing = first !== undefined && previous!.anchors.length >= 3 &&
      Math.hypot(point.x - first.point.x, point.y - first.point.y) * view.zoomPercent / 100 <= 5;
    if (!closing) {
      const parentLayerId = previous === null
        ? resolveDrawIntendedParent(event.target, design, activePageId)
        : previous.parentLayerId;
      state.setPenPathProposal({
        ...previous,
        pageId: activePageId,
        ...(parentLayerId == null ? {} : { parentLayerId }),
        anchors: [...(previous?.anchors ?? []), {
          point, incomingHandle: null, outgoingHandle: null, type: "corner",
        }],
        pointerPosition: null,
        closed: false,
      });
    }
    updateTransient({
      gesture: { kind: "pen-anchor", pointerId: event.pointerId, startPoint: point, closing, previous },
      feedback: null,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }

  const hitLayer = resolveCanvasLayerHit(design, event.target, tool);
  const layer = hitLayer?.layer;

  const vectorHandle = (event.target as Element).closest<SVGCircleElement>(
    "[data-vector-edit-anchor]",
  );
  if (vectorHandle !== null) {
    const vectorId = vectorHandle.getAttribute("data-vector-edit-layer-id") as
      | AuthoredDesignLayerIdentity
      | null;
    const activeVectorId = useEditorUiStore.getState().vectorEditTarget;
    const vector =
      vectorId === null ? undefined : findLayer(design, vectorId);
    const subpathIndex = Number(
      vectorHandle.getAttribute("data-vector-edit-subpath-index"),
    );
    const anchorIndex = Number(
      vectorHandle.getAttribute("data-vector-edit-anchor-index"),
    );
    const part = vectorHandle.getAttribute("data-vector-edit-part");
    if (
      vectorId === null ||
      vector === undefined ||
      vector.kind !== "vector-path" ||
      vectorId !== activeVectorId ||
      !Number.isSafeInteger(subpathIndex) ||
      !Number.isSafeInteger(anchorIndex) ||
      (part !== "point" &&
        part !== "incomingHandle" &&
        part !== "outgoingHandle")
    ) {
      return;
    }

    const anchor = vector.subpaths[subpathIndex]?.anchors[anchorIndex];
    if (anchor === undefined) {
      return;
    }
    const handle =
      part === "incomingHandle"
        ? anchor.incomingHandle
        : part === "outgoingHandle"
          ? anchor.outgoingHandle
          : null;
    if (part !== "point" && handle === null) {
      return;
    }
    const selectedAnchors = selectVectorAnchorInEditContext(
      vectorId,
      subpathIndex,
      anchorIndex,
      part === "point" && event.shiftKey,
      part === "point",
    );
    if (!selectedAnchors.some((selection) =>
      selection.subpathIndex === subpathIndex && selection.anchorIndex === anchorIndex,
    )) {
      event.preventDefault();
      return;
    }
    const startPoint =
      part === "point"
        ? anchor.point
        : {
            x: anchor.point.x + handle!.x,
            y: anchor.point.y + handle!.y,
          };
    const bounds = layerBounds(design, vector.layerId, new SharedTextLayoutRules());
    const matrix = worldMatrix(design, vector.layerId);
    updateTransient({
      gesture: {
        kind: "vector-anchor",
        pointerId: event.pointerId,
        documentId,
        vectorId,
        subpathIndex,
        anchorIndex,
        part,
        selectedAnchors,
        startPoint,
        design,
      },
      feedback: null,
    });
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry: { [vector.layerId]: bounds },
      valid: true,
      vector: {
        layerId: vector.layerId,
        subpaths: vector.subpaths,
        renderSubpaths: transformVectorSubpaths(vector.subpaths, matrix),
        proposedGeometry: bounds,
        valid: true,
      },
    });
    CanvasGesturePreviewFrame.requestAnimationFrame();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }

  if (transientState.cropEdit !== null) {
    const crop = transientState.cropEdit;
    if (layer?.layerId === crop.layerId && layer.kind === "image") {
      const geometry = layerBounds(
        design,
        layer.layerId,
        new SharedTextLayoutRules(),
      );
      const sourceOffset =
        transientState.cropProposal ?? crop.initialOffset;
      const activeCrop = { ...crop, initialOffset: sourceOffset };
      updateTransient({
        cropEdit: activeCrop,
        gesture: {
          kind: "crop",
          pointerId: event.pointerId,
          startPoint: inverseTransformPoint(
            worldMatrix(design, layer.layerId),
            point,
          ),
          layerId: crop.layerId,
        },
        feedback: null,
      });
      useEditorUiStore.getState().setGesturePreviewProposal({
        geometry: { [layer.layerId]: geometry },
        valid: true,
        crop: {
          layerId: layer.layerId,
          sourceOffset,
          proposedGeometry: geometry,
          valid: true,
        },
      });
      event.currentTarget.setPointerCapture(event.pointerId);
    } else {
      setFeedback("Move the active image to adjust its crop.");
    }
    return;
  }

  if (tool === "select" && layer !== undefined) {
    const selection = useEditorUiStore.getState().continuity.selection ?? [];
    const includesHit = (reference: EditorLayerSelectionReference): boolean =>
      reference.kind === "authored-layer" && reference.layerId === layer.layerId;
    const alreadySelected = selection.some(includesHit);
    const hit = { kind: "authored-layer" as const, layerId: layer.layerId };

    if (event.shiftKey) {
      setSelection(alreadySelected ? selection.filter((item) => !includesHit(item)) : [...selection, hit]);
      return;
    }
    const movingSelection = alreadySelected ? normalizeMarqueeSelection(design, selection) : [hit];
    setSelection(movingSelection);
    const layerIds = selectedAuthoredLayerIds(movingSelection).sort((left, right) =>
      (findLayer(design, left)?.siblingOrder ?? 0) - (findLayer(design, right)?.siblingOrder ?? 0),
    );

    if (!canMoveCanvasSelection(design, layerIds, layer)) {
      setFeedback("Unlock the selected layers and their containers before moving them.");
      return;
    }

    useEditorUiStore.getState().setGesturePreviewProposal(null);
    updateTransient({
      gesture: {
        kind: "move",
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        startPoint: point,
        layerId: layer.layerId,
        layerIds,
        documentId,
        design,
      },
      feedback: null,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    return;
  }

  if (tool === "select" && layer === undefined) {
    const selectionAtStart = structuredClone(
      useEditorUiStore.getState().continuity.selection ?? [],
    );
    const marqueeGesture: Extract<Gesture, { kind: "marquee" }> = {
      kind: "marquee",
      pointerId: event.pointerId,
      startPoint: point,
      currentPoint: point,
      pageId: activePageId,
      documentId,
      extendSelection: event.shiftKey,
      selectionAtStart,
      design,
    };
    updateTransient({ gesture: marqueeGesture, feedback: null });
    publishMarqueeGestureProposal(marqueeGesture, point);
    event.currentTarget.setPointerCapture(event.pointerId);
    return;
  }

  if (
    tool === "frame" || tool === "section" ||
    tool === "rectangle" ||
    tool === "ellipse" ||
    tool === "polygon" ||
    tool === "line" ||
    tool === "text"
  ) {
    const drawingGesture: Extract<Gesture, { kind: "draw" }> = {
      kind: "draw",
      pointerId: event.pointerId,
      startPoint: point,
      currentPoint: point,
      tool,
      documentId,
      pageId: activePageId,
      layerId: globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity,
      parentLayerId: resolveDrawIntendedParent(
        event.target,
        design,
        activePageId,
      ),
      design,
    };
    updateTransient({
      gesture: drawingGesture,
      feedback: null,
    });
    publishDrawGestureProposal(drawingGesture, point);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
}

let canvasPointerMoveFrame: number | undefined;
let pendingCanvasPointerMove: {
  event: React.PointerEvent<Element>;
  canvasRef: React.RefObject<SVGSVGElement | null>;
  gesture: NonNullable<CanvasTransientState["gesture"]>;
} | undefined;

function cancelPendingCanvasPointerMove(): void {
  if (canvasPointerMoveFrame !== undefined) globalThis.cancelAnimationFrame(canvasPointerMoveFrame);
  canvasPointerMoveFrame = undefined;
  pendingCanvasPointerMove = undefined;
}

function onCanvasPointerMove(
  event: React.PointerEvent<Element>,
  canvasRef: React.RefObject<SVGSVGElement | null>,
): void {
  const gesture = transientState.gesture;
  if (gesture === null) {
    applyCanvasPointerMove(event, canvasRef);
    return;
  }
  if (gesture.pointerId !== event.pointerId) return;
  // React clears currentTarget after dispatch; keep the captured SVG/handle
  // target and the latest coordinates until the animation frame runs.
  const pointer = { ...event, currentTarget: event.currentTarget };
  pendingCanvasPointerMove = { event: pointer, canvasRef, gesture };
  if (canvasPointerMoveFrame !== undefined) return;
  canvasPointerMoveFrame = globalThis.requestAnimationFrame(() => {
    canvasPointerMoveFrame = undefined;
    const pending = pendingCanvasPointerMove;
    pendingCanvasPointerMove = undefined;
    if (pending !== undefined && transientState.gesture === pending.gesture && pending.canvasRef.current !== null) {
      applyCanvasPointerMove(pending.event, pending.canvasRef);
    }
  });
}

function applyCanvasPointerMove(
  event: React.PointerEvent<Element>,
  canvasRef: React.RefObject<SVGSVGElement | null>,
): void {
  const gesture = transientState.gesture;

  if (gesture === null) {
    const state = useEditorUiStore.getState();
    updateCanvasHover(event.target);

    const placementIntent = state.componentPlacementIntent;

    if (placementIntent !== null) {
      const svg = canvasRef.current;
      const pageId = state.continuity.activePageId;
      const view = state.continuity.view;
      const current = useDesignStore.getState().getOpenDesignDraftProjection();

      if (svg === null || pageId === undefined || view === undefined || current === null) {
        state.setGesturePreviewProposal(null);
        return;
      }

      applyGestureEdgeAutoPan(event, svg);
      const placementView = useEditorUiStore.getState().continuity.view ?? view;
      const targetId = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<SVGGElement>("[data-layer-id]")
        ?.getAttribute("data-layer-id") as AuthoredDesignLayerIdentity | null | undefined;
      const proposal = makeComponentPlacementProposal(
        placementIntent,
        pageId,
        screenToDesign(
          { x: event.clientX, y: event.clientY },
          svg.getBoundingClientRect(),
          placementView,
        ),
        targetId ?? null,
        current.currentDesign,
      );
      publishComponentPlacementProposal(proposal, current.currentDesign);
      return;
    }

    const vectorEditTarget = state.vectorEditTarget;
    if (vectorEditTarget !== null && state.continuity.activeTool !== "pen") {
      const insertElement = event.target instanceof Element
        ? event.target.closest<SVGGElement>("[data-vector-edit-insert-anchor]")
        : null;
      if (
        insertElement === null ||
        insertElement.getAttribute("data-vector-edit-layer-id") !== vectorEditTarget
      ) {
        const svg = canvasRef.current;
        const current = useDesignStore.getState().getOpenDesignDraftProjection();
        const hover =
          svg === null || current === null
            ? null
            : vectorSegmentHoverFromEvent(
                event,
                svg,
                current.currentDesign,
                vectorEditTarget,
              );
        state.setHoveredVectorSegment(hover);
      }
      return;
    }
    if (state.hoveredVectorSegment !== null) {
      state.setHoveredVectorSegment(null);
    }

    const penPath = state.penPathProposal;

    if (state.continuity.activeTool !== "pen" || penPath === null) {
      return;
    }

    const svg = canvasRef.current;

    if (svg === null) {
      throw new Error("The canvas SVG element is unavailable.");
    }

    const view = state.continuity.view;

    if (view === undefined) {
      throw new Error("Pen-path preview requires an initialized editor view.");
    }

    applyGestureEdgeAutoPan(event, svg);
    const activeView = useEditorUiStore.getState().continuity.view ?? view;
    const pointerPosition = screenToDesign(
      { x: event.clientX, y: event.clientY },
      svg.getBoundingClientRect(),
      activeView,
    );
    state.setPenPathProposal({ ...penPath, pointerPosition });
    return;
  }

  if (gesture.pointerId !== event.pointerId) {
    return;
  }

  if (gesture.kind === "pan") {
    const scale = gesture.zoomPercent / 100;
    setView({
      center: {
        x: gesture.startCenter.x -
          (event.clientX - gesture.startClient.x) / scale,
        y: gesture.startCenter.y -
          (event.clientY - gesture.startClient.y) / scale,
      },
      zoomPercent: gesture.zoomPercent,
    });
    return;
  }

  const svg = canvasRef.current;

  if (svg === null) {
    throw new Error("The canvas SVG element is unavailable.");
  }

  if (event.type !== "pointerup") {
    applyGestureEdgeAutoPan(event, svg);
  }
  const point = screenToDesign(
    { x: event.clientX, y: event.clientY },
    svg.getBoundingClientRect(),
    useEditorUiStore.getState().continuity.view!,
  );
  if (gesture.kind === "gradient-endpoint") {
    const { design, layerId, endpoint, startPoint } = gesture;
    const ui = useEditorUiStore.getState();
    const layer = findLayer(design, layerId);
    if (ui.gradientEditLayerId !== layerId || layer === undefined) {
      cancelGesture(event);
      return;
    }
    const fill = readLayerFill(layer);
    if (fill?.kind !== "linear-gradient") {
      return;
    }
    const local = inverseTransformPoint(canvasWorldMatrix(design, layerId), point);
    const position = {
      x: fill[endpoint].x + local.x - startPoint.x,
      y: fill[endpoint].y + local.y - startPoint.y,
    };
    if (Math.hypot(position.x - fill[endpoint].x, position.y - fill[endpoint].y) < 1e-8) {
      ui.setInspectorPropertyPreview(null);
      return;
    }
    const start = endpoint === "start" ? position : fill.start;
    const end = endpoint === "end" ? position : fill.end;
    if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-8) {
      return;
    }
    const next = structuredClone(design);
    replaceLayer(next, layerId, applyLayerAppearancePatch(layer, { fill: withGradientAxis(fill, start, end) }));
    ui.setInspectorPropertyPreview({ layerId, baseDesign: design, design: next });
    return;
  }

  if (gesture.kind === "pen-anchor") {
    const state = useEditorUiStore.getState();
    const draft = state.penPathProposal;
    const anchor = draft?.anchors.at(-1);
    if (gesture.closing || draft === null || anchor === undefined) {
      return;
    }
    const dx = point.x - gesture.startPoint.x;
    const dy = point.y - gesture.startPoint.y;
    const scale = (state.continuity.view?.zoomPercent ?? 100) / 100;
    const curved = Math.hypot(dx, dy) * scale >= 3;
    state.setPenPathProposal({
      ...draft,
      anchors: [...draft.anchors.slice(0, -1), {
        ...anchor,
        type: curved ? "smooth" : "corner",
        incomingHandle: curved ? { x: -dx, y: -dy } : null,
        outgoingHandle: curved ? { x: dx, y: dy } : null,
      }],
    });
    return;
  }
  if (gesture.kind === "crop") {
    const crop = transientState.cropEdit;
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    const layer =
      current === null ? undefined : findLayer(current.currentDesign, gesture.layerId);
    const view = useEditorUiStore.getState().continuity.view;

    if (
      crop === null ||
      current === null ||
      current.documentId !== crop.documentId ||
      layer === undefined ||
      layer.kind !== "image" ||
      view === undefined
    ) {
      setFeedback("The active crop target is no longer available.");
      return;
    }

    const localPoint = inverseTransformPoint(
      worldMatrix(current.currentDesign, layer.layerId),
      point,
    );
    const offset = cropOffsetForPointer(layer, crop, {
      x: localPoint.x - gesture.startPoint.x,
      y: localPoint.y - gesture.startPoint.y,
    });
    const geometry = layerBounds(
      current.currentDesign,
      layer.layerId,
      new SharedTextLayoutRules(),
    );
    updateTransient({ cropProposal: offset, snapCandidate: null });
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry: { [layer.layerId]: geometry },
      valid: true,
      crop: {
        layerId: layer.layerId,
        sourceOffset: offset,
        proposedGeometry: geometry,
        valid: true,
      },
    });
    CanvasGesturePreviewFrame.requestAnimationFrame();
    return;
  }

  if (gesture.kind === "marquee") {
    const updated = { ...gesture, currentPoint: point };
    updateTransient({ gesture: updated, snapCandidate: null });
    publishMarqueeGestureProposal(updated, point);
    return;
  }

  if (gesture.kind === "draw") {
    let currentPoint = point;
    const parent = gesture.parentLayerId === null ? undefined : gesture.design.layers[gesture.parentLayerId];
    const flowParent = (parent?.kind === "frame" || parent?.kind === "component-definition") && parent.layout.kind === "auto";
    const snapped = event.altKey || event.shiftKey || flowParent ? undefined : snapCanvasPoint(
      gesture.design, gesture.pageId, point, useEditorUiStore.getState().continuity.view!, [],
    );
    if (snapped !== undefined) currentPoint = snapped.point;
    if (event.shiftKey && (gesture.tool === "rectangle" || gesture.tool === "ellipse")) {
      const dx = point.x - gesture.startPoint.x;
      const dy = point.y - gesture.startPoint.y;
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      currentPoint = {
        x: gesture.startPoint.x + (dx < 0 ? -side : side),
        y: gesture.startPoint.y + (dy < 0 ? -side : side),
      };
    } else if (event.shiftKey && gesture.tool === "line") {
      const dx = point.x - gesture.startPoint.x;
      const dy = point.y - gesture.startPoint.y;
      const increment = Math.PI / 4;
      const angle = Math.round(Math.atan2(dy, dx) / increment) * increment;
      const length = Math.hypot(dx, dy);
      currentPoint = {
        x: gesture.startPoint.x + Math.cos(angle) * length,
        y: gesture.startPoint.y + Math.sin(angle) * length,
      };
    }
    updateTransient({
      gesture: { ...gesture, currentPoint },
      snapCandidate: null,
    });
    publishDrawGestureProposal(gesture, currentPoint);
    const proposal = useEditorUiStore.getState().gesturePreviewProposal;
    if (proposal !== null && proposal.valid && snapped?.snap !== undefined) {
      const bounds = proposal.geometry[gesture.layerId];
      useEditorUiStore.getState().setGesturePreviewProposal({ ...proposal, snap: {
        proposedGeometry: bounds ?? snapped.snap.proposedGeometry,
        candidates: snapped.snap.candidates.map(candidate => ({ ...candidate, geometry: bounds ?? candidate.geometry })),
      } });
    }
    return;
  }

  if (gesture.kind === "vector-anchor") {
    const vector = findLayer(gesture.design, gesture.vectorId);
    if (vector === undefined || vector.kind !== "vector-path") {
      setFeedback("The edited vector path is no longer available.");
      return;
    }

    const localPoint = inverseTransformPoint(
      worldMatrix(gesture.design, gesture.vectorId),
      point,
    );
    const subpaths = structuredClone(vector.subpaths);
    const anchor =
      subpaths[gesture.subpathIndex]?.anchors[gesture.anchorIndex];
    if (anchor === undefined) {
      setFeedback("The edited vector anchor is no longer available.");
      return;
    }

    if (gesture.part === "point") {
      const dx = localPoint.x - gesture.startPoint.x;
      const dy = localPoint.y - gesture.startPoint.y;
      for (const selection of gesture.selectedAnchors) {
        const selected = subpaths[selection.subpathIndex]?.anchors[selection.anchorIndex];
        if (selected !== undefined) {
          selected.point = { x: selected.point.x + dx, y: selected.point.y + dy };
        }
      }
    } else {
      const offset = {
        x: localPoint.x - anchor.point.x,
        y: localPoint.y - anchor.point.y,
      };
      const opposite = gesture.part === "incomingHandle" ? "outgoingHandle" : "incomingHandle";
      const oppositeHandle = anchor[opposite];
      const length = Math.hypot(offset.x, offset.y);
      anchor[gesture.part] = offset;
      if (anchor.type === "smooth" && oppositeHandle !== null && length > 0) {
        const ratio = Math.hypot(oppositeHandle.x, oppositeHandle.y) / length;
        anchor[opposite] = { x: -offset.x * ratio, y: -offset.y * ratio };
      }
    }

    const resolved = new PaperJsGeometryAdapter().resolvePathProposal(
      vector,
      subpaths,
    );
    if (resolved.status === "failure") {
      const bounds = layerBounds(
        gesture.design,
        vector.layerId,
        new SharedTextLayoutRules(),
      );
      useEditorUiStore.getState().setGesturePreviewProposal({
        geometry: { [vector.layerId]: bounds },
        valid: false,
        reason: resolved.reason,
        vector: {
          layerId: vector.layerId,
          subpaths,
          renderSubpaths: transformVectorSubpaths(
            subpaths,
            worldMatrix(gesture.design, vector.layerId),
          ),
          proposedGeometry: bounds,
          valid: false,
          reason: resolved.reason,
        },
      });
      CanvasGesturePreviewFrame.requestAnimationFrame();
      return;
    }

    const candidateDesign = structuredClone(gesture.design);
    replaceLayer(candidateDesign, vector.layerId, resolved.value);
    const bounds = layerBounds(
      candidateDesign,
      vector.layerId,
      new SharedTextLayoutRules(),
    );
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry: { [vector.layerId]: bounds },
      valid: true,
      vector: {
        layerId: vector.layerId,
        subpaths: resolved.value.subpaths,
        renderSubpaths: transformVectorSubpaths(
          resolved.value.subpaths,
          worldMatrix(gesture.design, vector.layerId),
        ),
        proposedGeometry: bounds,
        valid: true,
      },
    });
    CanvasGesturePreviewFrame.requestAnimationFrame();
    return;
  }

  if (gesture.kind === "resize" || gesture.kind === "rotate") {
    publishTransformGestureProposal(gesture, point, event.altKey, event.shiftKey);
    return;
  }

  if (gesture.kind === "create-guide") {
    const coordinate =
      gesture.orientation === "vertical" ? point.x : point.y;
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry: {},
      valid: Number.isFinite(coordinate),
      ...(Number.isFinite(coordinate)
        ? {}
        : { reason: "The guide position is invalid." }),
      guide: {
        pageId: gesture.pageId,
        guideId: gesture.guideId,
        orientation: gesture.orientation,
        coordinate,
      },
    });
    CanvasGesturePreviewFrame.requestAnimationFrame();
    return;
  }

  if (gesture.kind === "guide") {
    updateTransient({ gesture: { ...gesture, currentPoint: point } });
    const guide = gesture.design.pages
      .find((page) => page.pageId === gesture.pageId)
      ?.guides.find((candidate) => candidate.guideId === gesture.guideId);

    if (guide !== undefined) {
      useEditorUiStore.getState().setGesturePreviewProposal({
        geometry: {},
        valid: true,
        guide: {
          pageId: gesture.pageId,
          guideId: guide.guideId,
          orientation: guide.orientation,
          coordinate: guide.orientation === "vertical" ? point.x : point.y,
        },
      });
    }
    CanvasGesturePreviewFrame.requestAnimationFrame();
    return;
  }

  if (gesture.kind === "move") {
    const view = useEditorUiStore.getState().continuity.view!;

    if (Math.hypot(event.clientX - gesture.startClient.x, event.clientY - gesture.startClient.y) < 2) {
      useEditorUiStore.getState().setGesturePreviewProposal(null);
      return;
    }
    const delta = {
      x: point.x - gesture.startPoint.x,
      y: point.y - gesture.startPoint.y,
    };
    const layer = findLayer(gesture.design, gesture.layerId);

    if (layer === undefined) {
      throw new Error("The moved layer disappeared from its captured design.");
    }

    const snapped = snapMovement(
      gesture.design,
      layer,
      delta,
      view,
      event.altKey,
      gesture.layerIds,
    );

    const destination = canvasMoveDestination(gesture, layer, svg, event.clientX, event.clientY, snapped.delta);
    const frameDestination = destination?.kind === "frame" || destination?.kind === "component-definition";
    if ((destination?.layerId ?? null) !== layer.parentLayerId ||
        (frameDestination && destination.layout.kind === "auto")) {
      previewCanvasHierarchyMove(gesture, layer, frameDestination ? destination : undefined, point, snapped.delta);
      return;
    }

    CanvasEditingController.selected_snap_candidate = snapped.candidate;
    const bounds = layerBounds(
      gesture.design,
      gesture.layerId,
      new SharedTextLayoutRules(),
    );
    updateTransient({
      snapCandidate: snapped.candidate,
      gesture,
    });
    const candidateDesign = produce(gesture.design, (draft) => moveLayersInCanvas(draft, gesture.layerIds, snapped.delta));
    recordSceneEdit(candidateDesign, gesture.design, gesture.layerIds.flatMap((id) => {
      const selected = findLayer(gesture.design, id); return selected?.kind === "boolean" ? [id, ...collectBooleanOperandIds(gesture.design.layers, selected.operandLayerIds)] : [id];
    }));
    const textRules = new SharedTextLayoutRules();
    const proposedGeometry = Object.fromEntries(
      gesture.layerIds.map((id) => {
        const original = layerBounds(gesture.design, id, textRules);
        return [id, { ...original, x: original.x + snapped.delta.x, y: original.y + snapped.delta.y }];
      }),
    );
    let booleanProposal: BooleanPreviewProposal | undefined;
    let maskProposal: MaskPreviewProposal | undefined;
    let proposalValid = true;
    let proposalReason: string | undefined;
    const selectedOperandId = transientState.selectedBooleanOperandId;
    const selectedBoolean =
      selectedOperandId === gesture.layerId
        ? Object.values(gesture.design.layers).find(
            (candidate): candidate is AuthoredBooleanLayer =>
              candidate.kind === "boolean" &&
              candidate.operandLayerIds.includes(gesture.layerId),
          )
        : undefined;
    if (selectedBoolean !== undefined) {
      const operands = selectedBoolean.operandLayerIds.flatMap((operandId) => {
        const operand = findLayer(candidateDesign, operandId);
        return operand === undefined ? [] : [operand];
      });
      const result = new PaperJsGeometryAdapter().recomputeBooleanPreview(
        selectedBoolean.operation,
        operands,
        candidateDesign.layers,
      );
      let booleanBounds: DesignRect;
      try {
        booleanBounds = new PaperJsGeometryAdapter().getEditableLayerBounds(
          candidateDesign,
          selectedBoolean.layerId,
        );
      } catch (error: unknown) {
        booleanBounds = bounds;
        proposalValid = false;
        proposalReason =
          error instanceof Error
            ? error.message
            : "Boolean geometry bounds could not be calculated.";
      }

      if (result.status === "failure") {
        proposalValid = false;
        proposalReason = result.reason;
      }
      if (result.status === "success") {
        proposedGeometry[selectedBoolean.layerId] = booleanBounds;
        booleanProposal = {
          operation: selectedBoolean.operation,
          operands,
          resultSubpaths: result.value.subpaths,
          proposedGeometry: booleanBounds,
          valid: proposalValid,
          ...(proposalReason === undefined ? {} : { reason: proposalReason }),
        };
      } else {
        booleanProposal = {
          operation: selectedBoolean.operation,
          operands,
          resultSubpaths: [],
          proposedGeometry: booleanBounds,
          valid: false,
          reason: proposalReason ?? result.reason,
        };
      }
    }
    const maskContextId = useEditorUiStore.getState().maskChildEditContext;
    const maskContext =
      maskContextId === null
        ? undefined
        : findLayer(candidateDesign, maskContextId);
    if (
      maskContext !== undefined &&
      maskContext.kind === "mask-group" &&
      (maskContext.boundaryLayerId === gesture.layerId ||
        maskContext.contentLayerIds.includes(gesture.layerId))
    ) {
      maskProposal = {
        snapshot: candidateDesign,
        boundaryLayerId: maskContext.boundaryLayerId,
        contentLayerIds: [...maskContext.contentLayerIds],
      };
    }
    setCanvasGesturePreview(
      proposedGeometry,
      proposalValid,
      proposalReason,
      {
        kind: "responsive-layout-gesture",
        baseDesign: gesture.design,
        candidateDesign,
      },
      {
        proposedGeometry: snapped.proposedGeometry,
        candidates: snapped.candidates,
      },
      booleanProposal,
      maskProposal,
    );

    return;
  }

  if (gesture.kind === "prototype-connection") {
    const targetId = prototypeTargetAtPoint(
      event.clientX,
      event.clientY,
      canvasRef.current,
    );
    const proposal = prototypeConnectionPreview(
      gesture.sourceLayerId,
      targetId,
      point,
    );
    useEditorUiStore.getState().setPrototypeConnectionProposal(proposal);
    CanvasGesturePreviewFrame.renderLatestProposal();
  }

  if (gesture.kind === "component-placement") {
    updateTransient({ snapCandidate: null });
  }
}

type LayerTreeInputEvent = React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>;

function renderTree(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
  parentId: AuthoredDesignLayerIdentity | null,
  expanded: ReadonlySet<string>,
  selection: EditorLayerSelectionReference[],
  hierarchyProposal: HierarchyPreviewProposal | undefined,
  onSelect: (
    event: LayerTreeInputEvent,
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ) => void,
  onVisibility: (event: React.MouseEvent<HTMLElement>, id: AuthoredDesignLayerIdentity) => void,
  onLock: (event: React.MouseEvent<HTMLElement>, id: AuthoredDesignLayerIdentity) => void,
  onRename: (id: AuthoredDesignLayerIdentity) => void,
  renameId: AuthoredDesignLayerIdentity | null,
  renameDraft: string,
  setRenameDraft: (value: string) => void,
  commitRename: (id: AuthoredDesignLayerIdentity, name: string) => void,
  onContextMenu: (event: LayerTreeInputEvent, target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference) => void,
  depth = 0,
  onlyLayer?: AuthoredDesignLayerRecord,
): React.ReactNode {
  const siblings = onlyLayer === undefined ?
    parentId === null
      ? rootsOfPage(design, pageId)
      : childrenOf(design, parentId) : [onlyLayer];

  const rows = siblings.map((layer) => {
    const selected = selection.some(
      (reference) =>
        (reference.kind === "authored-layer" &&
          reference.layerId === layer.layerId) ||
        (reference.kind === "component-descendant" &&
          reference.instanceId === layer.layerId),
    );
    const authoredChildren = childrenOf(design, layer.layerId);
    const occurrenceRoot = componentOccurrenceRoot(design, layer);
    const hasChildren =
      authoredChildren.length > 0 ||
      (occurrenceRoot !== undefined &&
        childrenOf(design, occurrenceRoot.layerId).length > 0);
    const isRenaming = renameId === layer.layerId;
    const isDropContainer =
      hierarchyProposal?.valid === true &&
      hierarchyProposal.destinationParentLayerId === layer.layerId;
    const siblingsBefore = hierarchyProposal?.valid !== true ? 0 : (parentId === null ? rootsOfPage(design, pageId) : childrenOf(design, parentId))
      .filter(
        (candidate) =>
          candidate.siblingOrder < layer.siblingOrder &&
          !hierarchyProposal?.draggedLayerIds.includes(candidate.layerId),
      )
      .length;
    const destinationSiblings = hierarchyProposal?.valid !== true ? [] : (parentId === null ? rootsOfPage(design, pageId) : childrenOf(design, parentId))
      .filter(candidate => !hierarchyProposal.draggedLayerIds.includes(candidate.layerId));
    const isEndInsertion = onlyLayer !== undefined && hierarchyProposal?.valid === true &&
      hierarchyProposal.destinationParentLayerId === parentId && hierarchyProposal.siblingOrder === destinationSiblings.length &&
      destinationSiblings.at(-1)?.layerId === layer.layerId;
    const isInsertionBefore =
      hierarchyProposal?.valid === true &&
      hierarchyProposal.destinationParentLayerId === layer.parentLayerId &&
      hierarchyProposal.siblingOrder === siblingsBefore &&
      !hierarchyProposal.draggedLayerIds.includes(layer.layerId);

    return (
      <React.Fragment key={layer.layerId}>
        <Box
          role="treeitem"
          tabIndex={0}
          aria-label={`${layer.name}, ${layer.kind.replaceAll("-", " ")}`}
          aria-level={depth + 1}
          aria-selected={selected}
          aria-expanded={hasChildren ? expanded.has(layer.layerId) : undefined}
          data-layer-row={layer.layerId}
          onClick={(event) => onSelect(event, layer.layerId)}
          onContextMenu={(event) => onContextMenu(event, layer.layerId)}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              onContextMenu(event, layer.layerId);
            } else if (event.key === "Enter" && selected && layer.kind === "text") {
              event.preventDefault();
              beginTextEdit(layer);
            } else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault(); onSelect(event, layer.layerId);
            } else if (event.key === "F2") {
              event.preventDefault(); onRename(layer.layerId);
            }
          }}
          draggable={!layer.locked && !isRenaming}
          onDragStart={(event) => beginLayerTreeDrag(event, layer.layerId)}
          onDragOver={(event) => publishLayerTreeDropProposal(event, layer)}
          onDrop={(event) => {
            event.stopPropagation();
            commitLayerTreeDrop(event);
          }}
          onDragEnd={cancelLayerTreeDrop}
          onDoubleClick={(event) => {
            event.stopPropagation();
            onRename(layer.layerId);
          }}
          onPointerEnter={() => setHoveredLayer(layer.layerId)}
          onPointerLeave={() => setHoveredLayer(null)}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.5,
            minHeight: 28,
            minWidth: 140 + depth * 12,
            pl: `${4 + depth * 12}px`,
            pr: 0.5,
            bgcolor:
              isDropContainer || selected ? "action.selected" : "transparent",
            borderTop: isInsertionBefore ? "2px solid" : undefined,
            borderBottom: isDropContainer || isEndInsertion ? "2px solid" : undefined,
            borderColor: "primary.main",
            outline: isDropContainer ? "1px solid" : undefined,
            "&:hover": { bgcolor: "action.hover" },
            "&:focus-visible": { outline: "1px solid var(--df-focus)", outlineOffset: -1 },
          }}
        >
          {hasChildren ? (
            <IconButton
              size="small"
              aria-label={`${expanded.has(layer.layerId) ? "Collapse" : "Expand"} ${layer.name}`}
              aria-expanded={expanded.has(layer.layerId)}
              onClick={(event) => {
                event.stopPropagation();
                toggleLayerTreeExpansion(layer.layerId);
              }}
              sx={{ width: 20, height: 20, flex: "0 0 20px" }}
            >
              <span aria-hidden="true">
                {expanded.has(layer.layerId) ? "▾" : "▸"}
              </span>
            </IconButton>
          ) : (
            <Box sx={{ width: 20, flex: "0 0 20px" }} />
          )}
          <LayerTypeIcon kind={layer.kind} section={layer.kind === "frame" && layer.containerRole === "section"} />
          {isRenaming ? (
            <TextField
              autoFocus
              size="small"
              value={renameDraft}
              onChange={(event) => setRenameDraft(event.currentTarget.value)}
              onBlur={() => commitRename(layer.layerId, renameDraft)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitRename(layer.layerId, renameDraft);
                } else if (event.key === "Escape") {
                  event.stopPropagation();
                  updateTransient({ renameLayerId: null, renameDraft: "" });
                }
              }}
              inputProps={{ "aria-label": "Layer name" }}
              sx={{ minWidth: 0, flex: 1 }}
            />
          ) : (
            <Typography
              variant="body2"
              noWrap
              title={layer.name}
              sx={{ minWidth: 0, flex: 1 }}
            >
              {layer.name}
            </Typography>
          )}
          <Tooltip title={layer.visible ? "Hide layer" : "Show layer"}>
            <IconButton
              size="small"
              aria-label={layer.visible ? "Hide layer" : "Show layer"}
              onClick={(event) => onVisibility(event, layer.layerId)}
              sx={{ width: 24, height: 24, p: 0.25 }}
            >
              <EditorCommandIcon name={layer.visible ? "eye" : "eyeOff"} />
            </IconButton>
          </Tooltip>
          <Tooltip title={layer.locked ? "Unlock layer" : "Lock layer"}>
            <IconButton
              size="small"
              aria-label={layer.locked ? "Unlock layer" : "Lock layer"}
              onClick={(event) => onLock(event, layer.layerId)}
              sx={{ width: 24, height: 24, p: 0.25 }}
            >
              <EditorCommandIcon name={layer.locked ? "lock" : "unlock"} />
            </IconButton>
          </Tooltip>
        </Box>
        {onlyLayer === undefined && hasChildren && expanded.has(layer.layerId) ? (
          <>
            {authoredChildren.length > 0
              ? renderTree(
                  design,
                  pageId,
                  layer.layerId,
                  expanded,
                  selection,
                  hierarchyProposal,
                  onSelect,
                  onVisibility,
                  onLock,
                  onRename,
                  renameId,
                  renameDraft,
                  setRenameDraft,
                  commitRename,
                  onContextMenu,
                  depth + 1,
                )
              : null}
            {layer.kind !== "component-instance" || occurrenceRoot === undefined
              ? null
              : renderComponentOccurrenceTree(
                  design,
                  layer,
                  occurrenceRoot.layerId,
                  expanded,
                  selection,
                  onSelect,
                  onContextMenu,
                  depth + 1,
                )}
          </>
        ) : null}
      </React.Fragment>
    );
  });
  const nonDraggedSiblings = siblings.filter(
    (layer) => !hierarchyProposal?.draggedLayerIds.includes(layer.layerId),
  );
  const showEndInsertion =
    hierarchyProposal?.valid === true &&
    hierarchyProposal.destinationParentLayerId === parentId &&
    hierarchyProposal.siblingOrder === nonDraggedSiblings.length;
  if (onlyLayer === undefined && showEndInsertion) {
    rows.push(
      <Box
        key={`hierarchy-insertion:${parentId ?? pageId}:end`}
        role="status"
        data-hierarchy-insertion-position={hierarchyProposal.siblingOrder}
        sx={{ minHeight: 4, ml: 2, borderTop: "2px solid", borderColor: "primary.main" }}
      />,
    );
  }
  return rows;
}

function componentOccurrenceRoot(
  design: DesignCompositionSnapshot,
  candidate: AuthoredDesignLayerRecord,
): AuthoredComponentDefinitionLayer | undefined {
  if (candidate.kind !== "component-instance") {
    return undefined;
  }
  const instance = candidate;
  const definitionId = componentDefinitionIdForInstance(design, instance);
  const definition = definitionId === undefined ? undefined : design.componentDefinitions[definitionId];
  const root =
    definition === undefined ? undefined : findLayer(design, definition.rootLayerId);
  return root?.kind === "component-definition" ? root : undefined;
}

function renderComponentOccurrenceTree(
  design: DesignCompositionSnapshot,
  instance: Extract<AuthoredDesignLayerRecord, { kind: "component-instance" }>,
  parentId: AuthoredDesignLayerIdentity,
  expanded: ReadonlySet<string>,
  selection: EditorLayerSelectionReference[],
  onSelect: (
    event: LayerTreeInputEvent,
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ) => void,
  onContextMenu: (event: LayerTreeInputEvent, target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference) => void,
  depth = 0,
  onlyLayer?: AuthoredDesignLayerRecord,
): React.ReactNode[] {
  return (onlyLayer === undefined ? childrenOf(design, parentId) : [onlyLayer]).flatMap((layer) => {
    const descendants = childrenOf(design, layer.layerId);
    const target =
      layer.logicalDescendantId === undefined
        ? undefined
        : {
            instanceId: instance.layerId,
            descendantId: layer.logicalDescendantId,
          } satisfies ComponentTreeOccurrenceReference;
    const selected =
      target !== undefined &&
      selection.some(
        (reference) =>
          reference.kind === "component-descendant" &&
          reference.instanceId === target.instanceId &&
          reference.descendantId === target.descendantId,
      );
    const row = target === undefined ? null : (
      <Box
        key={`occurrence-row:${instance.layerId}:${layer.layerId}`}
        role="treeitem"
        tabIndex={0}
        aria-label={`${layer.name}, component ${layer.kind.replaceAll("-", " ")}`}
        aria-level={depth + 1}
        aria-selected={selected}
        aria-expanded={descendants.length > 0 ? expanded.has(layer.layerId) : undefined}
        data-layer-row={`${instance.layerId}:${target.descendantId}`}
        data-component-instance-id={instance.layerId}
        data-logical-descendant-id={target.descendantId}
        onClick={(event) => onSelect(event, target)}
        onContextMenu={(event) => onContextMenu(event, target)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) onContextMenu(event, target);
          else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(event, target); }
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          minHeight: 28,
          minWidth: 140 + depth * 12,
          pl: `${4 + depth * 12}px`,
          pr: 0.5,
          bgcolor: selected ? "action.selected" : "transparent",
          "&:hover": { bgcolor: "action.hover" },
        }}
      >
        {descendants.length > 0 ? (
          <IconButton
            size="small"
            aria-label={`${expanded.has(layer.layerId) ? "Collapse" : "Expand"} ${layer.name}`}
            aria-expanded={expanded.has(layer.layerId)}
            onClick={(event) => {
              event.stopPropagation();
              toggleLayerTreeExpansion(layer.layerId);
            }}
            sx={{ width: 20, height: 20, flex: "0 0 20px" }}
          >
            <span aria-hidden="true">
              {expanded.has(layer.layerId) ? "▾" : "▸"}
            </span>
          </IconButton>
        ) : (
          <Box sx={{ width: 20, flex: "0 0 20px" }} />
        )}
        <LayerTypeIcon kind={layer.kind} />
        <Typography variant="body2" noWrap title={layer.name} sx={{ minWidth: 0, flex: 1 }}>
          {layer.name}
        </Typography>
      </Box>
    );

    const nested =
      onlyLayer === undefined && descendants.length > 0 && expanded.has(layer.layerId)
        ? renderComponentOccurrenceTree(
            design,
            instance,
            layer.layerId,
            expanded,
            selection,
            onSelect,
            onContextMenu,
            depth + (row === null ? 0 : 1),
          )
        : [];

    return [
      <React.Fragment key={`occurrence:${instance.layerId}:${layer.layerId}`}>
        {row}
        {nested}
      </React.Fragment>,
    ];
  });
}

function unionCanvasBounds(first: DesignRect | undefined, second: DesignRect): DesignRect {
  if (first === undefined) return second;
  const x = Math.min(first.x, second.x);
  const y = Math.min(first.y, second.y);
  return { x, y, width: Math.max(first.x + first.width, second.x + second.width) - x,
    height: Math.max(first.y + first.height, second.y + second.height) - y };
}

function activePageBounds(design: DesignCompositionSnapshot, pageId: AuthoredDesignPageIdentity): DesignRect | undefined {
  const textRules = new SharedTextLayoutRules();
  let bounds: DesignRect | undefined;
  const visit = (scope: DesignCompositionSnapshot, authored: AuthoredDesignLayerRecord,
    parent: CanvasMatrix, overrides?: ComponentInstanceOverride[]): void => {
    const layer = overrides === undefined ? authored : applyComponentInstanceOverrides(authored, overrides);
    const index = getDesignIndex(scope);
    if (!layer.visible || layer.opacityPercent === 0 || index.booleanByOperand.has(layer.layerId)) return;
    const matrix = layer.kind === "boolean" ? parent : composeCanvasMatrices(parent, canvasLayerMatrix(layer));

    if (layer.kind === "component-instance") {
      const definitionId = componentDefinitionIdForInstance(scope, layer);
      const definition = definitionId === undefined ? undefined : scope.componentDefinitions[definitionId];
      if (definition === undefined) return;
      const occurrence = componentRenderProjection(scope, layer, definition.rootLayerId);
      const root = occurrence.layers[definition.rootLayerId];
      if (root?.kind !== "component-definition" || root.opacityPercent === 0) return;
      bounds = unionCanvasBounds(bounds, canvasBoundsThroughMatrix({ x: 0, y: 0, ...root.size }, matrix));
      if (!root.clipContent) {
        for (const child of getDesignIndex(occurrence).children.get(root.layerId) ?? []) {
          visit(occurrence, child, matrix, layer.overrides);
        }
      }
      return;
    }

    if (layer.kind !== "group") {
      bounds = unionCanvasBounds(bounds, canvasBoundsThroughMatrix(canvasLocalBounds(scope, layer.layerId, textRules), matrix));
    }
    if (layer.kind === "boolean" || layer.kind === "mask-group" ||
      ((layer.kind === "frame" || layer.kind === "component-definition") && layer.clipContent)) return;
    for (const child of index.children.get(layer.layerId) ?? []) visit(scope, child, matrix, overrides);
  };

  const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  for (const layer of rootsOfPage(design, pageId)) visit(design, layer, identity);
  return bounds;
}

function handleFitPageContent(svg: SVGSVGElement | null): void {
  const rect = svg?.getBoundingClientRect();
  const current = useDesignStore.getState().getOpenDesignDraftProjection();
  const pageId = useEditorUiStore.getState().continuity.activePageId;
  if (rect === undefined || current === null || pageId === undefined) return;

  const design = resolvedLayoutCache.get(current.currentDesign) ?? current.currentDesign;
  const bounds = activePageBounds(design, pageId);
  setView(bounds === undefined ? { center: { x: 0, y: 0 }, zoomPercent: 100 } : fitCanvasBounds(bounds, rect));
  setFeedback(null);
}

function handleFitSelection(svg: SVGSVGElement | null): void {
  const rect = svg?.getBoundingClientRect();
  const current = useDesignStore.getState().getOpenDesignDraftProjection();
  if (rect === undefined || current === null) return;
  const design = resolvedLayoutCache.get(current.currentDesign) ?? current.currentDesign;

  let bounds: DesignRect | undefined;
  for (const reference of useEditorUiStore.getState().continuity.selection ?? []) {
    const target = resolveCanvasFeedbackTarget(design, reference);
    if (target !== null) bounds = unionCanvasBounds(bounds, canvasBoundsThroughMatrix(target.bounds, target.matrix));
  }
  if (bounds !== undefined) {
    setView(fitCanvasBounds(bounds, rect));
    setFeedback(null);
  }
}

function handleZoomAt(svg: SVGSVGElement | null, nextZoom: number): void {
  const view = useEditorUiStore.getState().continuity.view;
  if (svg === null || view === undefined) return;
  if (!isSupportedCanvasZoom(nextZoom)) {
    setFeedback(canvasZoomRangeMessage);
    return;
  }
  setView(zoomCanvasAt(view, nextZoom));
  setFeedback(null);
}

function stepCanvasZoom(svg: SVGSVGElement | null, step: number): void {
  const zoom = useEditorUiStore.getState().continuity.view?.zoomPercent ?? 100;
  handleZoomAt(svg, clampCanvasZoom(zoom * step));
}

type CanvasView = BrowserEditorContinuityProjection["view"];

function handleWheel(event: WheelEvent | React.WheelEvent<Element>, svg: SVGSVGElement,
  update: (change: (view: CanvasView) => CanvasView) => void = (change) => {
    const view = useEditorUiStore.getState().continuity.view;
    if (view !== undefined) setView(change(view));
  }): void {
  const zoom = event.ctrlKey || event.metaKey;
  const editingField = fieldOwnsKeyboard(event);
  if (editingField && !zoom) return;
  event.preventDefault();
  if (editingField || transientState.gesture !== null) return;

  const rect = svg.getBoundingClientRect();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
  const deltaX = event.deltaX * unit;
  const deltaY = event.deltaY * unit;
  if (zoom) {
    const offset = { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
    update((view) => zoomCanvasAt(view, clampCanvasZoom(view.zoomPercent * Math.exp(-deltaY * 0.002)), offset));
  } else {
    update((view) => ({
      ...view,
      center: { x: view.center.x + deltaX * 100 / view.zoomPercent, y: view.center.y + deltaY * 100 / view.zoomPercent },
    }));
  }
}

function bindCanvasWheel(svg: SVGSVGElement): () => void {
  let frame: number | undefined;
  let baseView: CanvasView | undefined;
  let pendingView: CanvasView | undefined;
  const onWheel = (event: WheelEvent) => handleWheel(event, svg, (change) => {
    const current = useEditorUiStore.getState().continuity.view;
    if (current === undefined) return;
    pendingView = change(current === baseView ? pendingView ?? current : current);
    baseView = current;
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (useEditorUiStore.getState().continuity.view === baseView && pendingView !== undefined &&
        transientState.gesture === null) setView(pendingView);
      baseView = pendingView = undefined;
    });
  });
  svg.addEventListener("wheel", onWheel, { passive: false });
  return () => {
    svg.removeEventListener("wheel", onWheel);
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}

function handleEscape(event: KeyboardEvent): void {
  if (event.key !== "Escape") {
    return;
  }

  if (transientState.gesture !== null) {
    event.preventDefault();
    const drawingPenAnchor = transientState.gesture.kind === "pen-anchor";
    cancelGesture();
    if (drawingPenAnchor) {
      useEditorUiStore.getState().setPenPathProposal(null);
      setActiveTool("select");
    }
    return;
  }

  if (transientState.textEdit !== null) {
    event.preventDefault();
    cancelTextEdit();
    return;
  }

  if (transientState.cropEdit !== null) {
    event.preventDefault();
    updateTransient({ cropEdit: null, cropProposal: null, feedback: null });
    useEditorUiStore.setState({ cropTargetLayerId: null });
    setActiveTool("select");
    return;
  }

  if (transientState.draggedPageId !== null) {
    event.preventDefault();
    updateTransient({
      draggedPageId: null,
      pageInsertionPosition: null,
    });
    new DocumentPageManagementProcessor().cancelPageReorder();
    return;
  }

  if (useEditorUiStore.getState().penPathProposal !== null) {
    event.preventDefault();
    useEditorUiStore.getState().setPenPathProposal(null);
    setActiveTool("select");
    setFeedback(null);
    return;
  }

  if (useEditorUiStore.getState().componentPlacementIntent !== null) {
    event.preventDefault();
    useEditorUiStore.getState().setComponentPlacementIntent(null);
    useEditorUiStore.getState().setGesturePreviewProposal(null);
    setActiveTool("select");
    setFeedback(null);
    return;
  }

  if (useEditorUiStore.getState().vectorEditTarget !== null) {
    event.preventDefault();
    leaveVectorEditMode();
    return;
  }

  if ((useEditorUiStore.getState().continuity.activeTool ?? "select") !== "select") {
    setActiveTool("select");
  }
}

function leaveVectorEditMode(): void {
  useEditorUiStore.setState({
    vectorEditTarget: null,
    selectedVectorAnchor: null,
    selectedVectorAnchors: [],
    hoveredVectorSegment: null,
  });
  setFeedback(null);
}

function handleUndoRedoShortcut(event: KeyboardEvent): void {
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    (event.target instanceof HTMLElement && event.target.isContentEditable) ||
    transientState.textEdit !== null
  ) {
    return;
  }

  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") {
    return;
  }

  event.preventDefault();

  if (event.shiftKey) {
    redo();
  } else {
    undo();
  }
}

function releaseSpacePan(): void {
  const state = useEditorUiStore.getState();
  const previous = state.previousToolForSpacePan;
  if (previous === null) return;
  useEditorUiStore.setState({
    previousToolForSpacePan: null,
    ...(state.continuity.activeTool === "hand" ? { continuity: { ...state.continuity, activeTool: previous } } : {}),
  });
}

export function handleCanvasNavigationShortcut(event: KeyboardEvent, svg: SVGSVGElement | null): void {
  if (svg === null || event.defaultPrevented || event.isComposing || transientState.textEdit !== null ||
    fieldOwnsKeyboard(event) ||
    (event.target instanceof Element && event.target.closest("[role='dialog'], [role='menu'], [role='listbox']") !== null)) return;

  const action = canvasNavigationShortcut(event);
  if (action === undefined || (transientState.gesture !== null &&
    (action !== "pan" || useEditorUiStore.getState().previousToolForSpacePan === null))) return;
  if (action === "pan") {
    if (event.target instanceof Element && event.target.closest("button, a[href], [role='button'], [role='checkbox']") !== null) return;
    event.preventDefault();
    const ui = useEditorUiStore.getState();
    if (event.repeat || ui.previousToolForSpacePan !== null) return;
    useEditorUiStore.setState({
      previousToolForSpacePan: ui.continuity.activeTool ?? "select",
      continuity: { ...ui.continuity, activeTool: "hand" },
    });
    return;
  }
  event.preventDefault();
  switch (action) {
    case "zoom-in": stepCanvasZoom(svg, 1.2); break;
    case "zoom-out": stepCanvasZoom(svg, 1 / 1.2); break;
    case "zoom-100": handleZoomAt(svg, 100); break;
    case "fit-page": handleFitPageContent(svg); break;
    case "fit-selection": handleFitSelection(svg); break;
  }
}

function onDeletePageConfirmed(pageId: AuthoredDesignPageIdentity): void {
  const result = deletePage(pageId);

  if (!result.accepted) {
    setFeedback(result.reason ?? "The page could not be deleted.");
    return;
  }

  updateTransient({ pendingPageDeletionId: null, feedback: null });
}

function createPage(): void {
  const current = openDraft();
  const activePageId = useEditorUiStore.getState().continuity.activePageId;

  if (current.currentDesign.pages.length >= resourceBudgets.maxDocumentPages) {
    setFeedback(`A document cannot contain more than ${resourceBudgets.maxDocumentPages} pages.`);
    return;
  }

  new DocumentPageManagementProcessor().createPage();
  if (useEditorUiStore.getState().continuity.activePageId !== activePageId) {
    clearPageBoundCanvasContext();
  }
  setFeedback(useEditorUiStore.getState().viewValidationFeedback);
}

function switchPage(pageId: AuthoredDesignPageIdentity): void {
  const current = openDraft();

  if (pageOf(current.currentDesign, pageId) === undefined) {
    setFeedback(`Page ${pageId} does not exist.`);
    return;
  }

  new DocumentPageManagementProcessor().switchPage(pageId);
  clearPageBoundCanvasContext();
}

function renamePage(pageId: AuthoredDesignPageIdentity, name: string): void {
  new DocumentPageManagementProcessor().renamePage(pageId, name);
  setFeedback(useEditorUiStore.getState().viewValidationFeedback);
}

function duplicatePage(pageId: AuthoredDesignPageIdentity): void {
  const activePageId = useEditorUiStore.getState().continuity.activePageId;
  new DocumentPageManagementProcessor().duplicatePage(pageId);
  if (useEditorUiStore.getState().continuity.activePageId !== activePageId) {
    clearPageBoundCanvasContext();
  }
  setFeedback(useEditorUiStore.getState().viewValidationFeedback);
}

function requestPageDeletion(pageId: AuthoredDesignPageIdentity): void {
  const design = openDraft().currentDesign;
  const page = pageOf(design, pageId);

  if (page === undefined) {
    setFeedback(`Page ${pageId} does not exist.`);
    return;
  }

  if (design.pages.length <= 1) {
    setFeedback("The final page cannot be deleted.");
    return;
  }

  const containsLayers = Object.values(design.layers).some(
    (layer) => layer.pageId === pageId,
  );

  if (!containsLayers && page.guides.length === 0) {
    onDeletePageConfirmed(pageId);
    return;
  }

  updateTransient({ pendingPageDeletionId: pageId, feedback: null });
}

function cancelPageDeletion(): void {
  updateTransient({ pendingPageDeletionId: null });
}

function reorderPage(
  pageId: AuthoredDesignPageIdentity,
  insertionPosition: number,
): void {
  new DocumentPageManagementProcessor().reorderPage(pageId, insertionPosition);
  updateTransient({ draggedPageId: null, pageInsertionPosition: null });
  setFeedback(useEditorUiStore.getState().viewValidationFeedback);
}

function beginPageReorder(
  pageId: AuthoredDesignPageIdentity,
  event: React.DragEvent<HTMLElement>,
): void {
  new DocumentPageManagementProcessor().beginPageReorder(pageId, event);
  updateTransient({
    draggedPageId: pageId,
    pageInsertionPosition: null,
    feedback: null,
  });
}

function previewPageReorder(
  pageId: AuthoredDesignPageIdentity,
  event: React.DragEvent<HTMLElement>,
): void {
  new DocumentPageManagementProcessor().previewPageReorder(pageId, event);
  const state = useEditorUiStore.getState().pageReorderProposal;
  updateTransient({
    draggedPageId: state?.draggedPageId ?? null,
    pageInsertionPosition: state?.insertionPosition ?? null,
  });
}

function cancelPageReorder(): void {
  new DocumentPageManagementProcessor().cancelPageReorder();
  updateTransient({ draggedPageId: null, pageInsertionPosition: null });
}

function toggleGridVisibility(): void {
  const state = useEditorUiStore.getState();
  const grid = state.continuity.grid;

  writeContinuity({
    grid: { ...grid, visible: !(grid.visible ?? false) },
  });
}

function toggleRulerVisibility(): void {
  const state = useEditorUiStore.getState();
  writeContinuity({ rulersVisible: !(state.continuity.rulersVisible ?? false) });
}

function handleGridIntervalChange(
  event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
): void {
  const value = Number(event.currentTarget.value);

  if (
    event.currentTarget.value.trim() === "" ||
    !Number.isFinite(value) ||
    value < 1 ||
    value > 100
  ) {
    setFeedback("Grid spacing must be a finite value from 1 to 100.");
    return;
  }

  useEditorUiStore.getState().setGridSpacing(value);
  setFeedback(
    useEditorUiStore.getState().gridSpacingValidationFeedback,
  );
}

function deleteGuide(guideId: string): void {
  const current = openDraft();
  const pageId = useEditorUiStore.getState().continuity.activePageId;

  if (pageId === undefined) {
    setFeedback("Choose a page before deleting a guide.");
    return;
  }

  const page = pageOf(current.currentDesign, pageId);

  if (page === undefined) {
    throw new Error("The active page does not exist.");
  }

  if (!page.guides.some((guide) => guide.guideId === guideId)) {
    setFeedback(`Guide ${guideId} does not exist on the active page.`);
    return;
  }

  useDesignStore.getState().applyGuideDeletion(pageId, guideId);
  updateTransient({ selectedGuide: null });
  setFeedback(null);
}

function locatePrototypeDestination(
  destinationFrameId: AuthoredDesignLayerIdentity,
): void {
  const design = openDraft().currentDesign;
  const frame = findLayer(design, destinationFrameId);

  if (
    frame === undefined ||
    frame.kind !== "frame" ||
    frame.parentLayerId !== null
  ) {
    setFeedback("The prototype destination is no longer an eligible frame.");
    return;
  }

  const view = useEditorUiStore.getState().continuity.view;

  if (view === undefined) {
    throw new Error("Destination navigation requires an initialized view.");
  }

  const bounds = layerBounds(design, frame.layerId, new SharedTextLayoutRules());
  const contextAccepted = useEditorUiStore.getState().setEditorContext(
    {
      activePageId: frame.pageId,
      selection: [{ kind: "authored-layer", layerId: frame.layerId }],
      view: {
        center: {
          x: bounds.x + bounds.width / 2,
          y: bounds.y + bounds.height / 2,
        },
        zoomPercent: view.zoomPercent,
      },
    },
    design,
  );

  if (!contextAccepted) {
    setFeedback("The prototype destination is no longer available.");
    return;
  }

  setFeedback(null);
}

function navigateToMainComponent(instanceId: AuthoredDesignLayerIdentity, svg: SVGSVGElement | null): void {
  const { currentDesign } = openDraft();
  const result = new ReusableComponentProcessor().resolveMainDefinition(instanceId);
  const definition = result.found ? currentDesign.componentDefinitions[result.definitionId] : undefined;
  const rect = svg?.getBoundingClientRect();
  if (!result.found || definition === undefined || rect === undefined) {
    setFeedback("The main component definition or canvas viewport is unavailable.");
    return;
  }
  const design = resolvedLayoutCache.get(currentDesign) ?? currentDesign;
  const bounds = canvasWorldBounds(design, definition.rootLayerId);
  const ui = useEditorUiStore.getState();
  if (ui.continuity.activePageId !== result.pageId) clearPageBoundCanvasContext();
  if (!ui.setEditorContext({
    activePageId: result.pageId,
    selection: [{ kind: "authored-layer", layerId: definition.rootLayerId }],
    view: fitCanvasBounds(bounds, rect),
  }, currentDesign)) {
    setFeedback("The main component definition is unavailable.");
    return;
  }
  revealHierarchyLocation([definition.rootLayerId]);
  setFeedback(null);
}

function handlePanelResize(
  sizes: number[],
  totalWidth: number,
): void {
  const leftPercent = sizes[0];
  const rightPercent = sizes[2];

  if (leftPercent === undefined || rightPercent === undefined) {
    throw new Error("Panel layout did not provide both side-panel sizes.");
  }

  const current = useEditorUiStore.getState().continuity;
  const availableWidth = Math.max(
    1,
    totalWidth - EDITOR_PANEL_RESIZE_HANDLE_WIDTH * 2,
  );
  const panels: BrowserEditorContinuityProjection["panels"] = {
    ...current.panels,
    leftWidth:
      leftPercent > 0
        ? (leftPercent / 100) * availableWidth
        : current.panels.leftWidth,
    rightWidth:
      rightPercent > 0
        ? (rightPercent / 100) * availableWidth
        : current.panels.rightWidth,
  };

  if (current.view === undefined) {
    writeContinuity({ panels });
    return;
  }

  new EditorContinuity().setPanelLayout(panels, current.view.center);
}

function setPanelCollapsed(
  panelId: "left" | "right",
  collapsed: boolean,
): void {
  new EditorContinuity().setPanelCollapsed(panelId, collapsed);
}

function reopenPanel(panelId: "left" | "right"): void {
  setPanelCollapsed(panelId, false);
}

function setLeftPanelView(
  view: BrowserEditorContinuityProjection["panels"]["leftView"],
): void {
  new EditorContinuity().setLeftPanelView(view);
}

function toggleContextualControl(controlId: string): void {
  const current =
    useEditorUiStore.getState().contextualControlVisibility[controlId] ??
    transientState.contextualControlVisibility[controlId] ??
    false;

  const next = {
    ...transientState.contextualControlVisibility,
    [controlId]: !current,
  };

  updateTransient({ contextualControlVisibility: next });
  useEditorUiStore.setState({ contextualControlVisibility: next });
}

function enterChildEditContext(maskGroupId: AuthoredDesignLayerIdentity): void {
  const mask = findLayer(openDraft().currentDesign, maskGroupId);

  if (mask === undefined || mask.kind !== "mask-group") {
    setFeedback("The selected layer is not a mask group.");
    return;
  }

  useEditorUiStore.setState({ maskChildEditContext: maskGroupId });
  setSelection([
    { kind: "authored-layer", layerId: mask.boundaryLayerId },
  ]);
  setFeedback(null);
}

function leaveChildEditContext(): void {
  const maskGroupId = useEditorUiStore.getState().maskChildEditContext;
  if (maskGroupId === null) {
    return;
  }

  const mask = findLayer(openDraft().currentDesign, maskGroupId);
  useEditorUiStore.setState({ maskChildEditContext: null });
  if (mask !== undefined && mask.kind === "mask-group") {
    setSelection([{ kind: "authored-layer", layerId: mask.layerId }]);
  }
  setFeedback(null);
}

function renderToolState(): { activeTool: CanvasDrawingTool; cursor: string } {
  const activeTool = useEditorUiStore.getState().continuity.activeTool ?? "select";
  const cursorByTool: Record<CanvasDrawingTool, string> = {
    select: "default",
    frame: "crosshair",
    section: "crosshair",
    rectangle: "crosshair",
    ellipse: "crosshair",
    polygon: "crosshair",
    line: "crosshair",
    pen: "crosshair",
    text: "text",
    image: "copy",
    hand: "grab",
  };

  return { activeTool, cursor: cursorByTool[activeTool] };
}

function cursorForGesture(gesture: Gesture | null): string | undefined {
  switch (gesture?.kind) {
    case "pan": return "grabbing";
    case "move":
    case "crop":
    case "gradient-endpoint": return "move";
    case "rotate": return rotateCursor;
    case "resize": {
      const matrix = canvasWorldMatrix(gesture.design, gesture.layerId);
      return resizeHandleCursor(gesture.handle ?? "se", Math.atan2(matrix.b, matrix.a) * 180 / Math.PI);
    }
    case "draw": return gesture.tool === "text" ? "text" : "crosshair";
    case "vector-anchor": return vectorAnchorCursor;
    case "guide":
    case "create-guide": {
      const orientation = gesture.kind === "create-guide" ? gesture.orientation
        : pageOf(gesture.design, gesture.pageId)?.guides.find((guide) => guide.guideId === gesture.guideId)?.orientation;
      return orientation === "vertical" ? "ew-resize" : "ns-resize";
    }
    case "component-placement": return "copy";
    case "marquee":
    case "pen-anchor":
    case "prototype-connection": return "crosshair";
    case undefined: return undefined;
  }
}

function setPendingComponentVariant(
  familyId: string,
  memberId: string,
): void {
  const design = openDraft().currentDesign;
  const family = Object.values(design.variantFamilies).find(
    (candidate) => candidate.familyId === familyId,
  );

  if (
    family === undefined ||
    !Object.prototype.hasOwnProperty.call(family.memberValues, memberId)
  ) {
    throw new Error("The selected component member does not belong to its family.");
  }

  useEditorUiStore.setState({
    pendingComponentVariant: {
      familyId: familyId as ComponentVariantFamilyIdentity,
      memberId: memberId as ComponentVariantMemberIdentity,
    },
  });
  setFeedback(null);
}

function submitCreateComponentForm(
  event: React.FormEvent<HTMLFormElement>,
  targetFrameId: AuthoredDesignLayerIdentity,
  componentName: string,
): void {
  event.preventDefault();
  const result = new ReusableComponentProcessor().createDefinitionFromFrame(
    targetFrameId,
    componentName,
  );

  if (!result.accepted) {
    setFeedback(result.issue?.message ?? "The component could not be created.");
    return;
  }

  if (result.command === undefined) {
    setFeedback(null);
    return;
  }

  useDesignStore.getState().applyComponentDefinitionConversion(result.command);
  setFeedback(null);
}

function startPrototypeConnectionGesture(
  event: React.PointerEvent<SVGElement>,
  sourceId: AuthoredDesignLayerIdentity,
): void {
  const design = openDraft().currentDesign;
  const source = findLayer(design, sourceId);

  if (source === undefined) {
    setFeedback(`Prototype source ${sourceId} does not exist.`);
    return;
  }

  if (!new PrototypeConfigurationProcessor().canStartConnection(sourceId)) {
    setFeedback("This source cannot start another prototype connection.");
    return;
  }

  updateTransient({
    gesture: {
      kind: "prototype-connection",
      pointerId: event.pointerId,
      sourceLayerId: sourceId,
    },
    feedback: null,
  });
  const sourceBounds = layerBounds(
    design,
    source.layerId,
    new SharedTextLayoutRules(),
  );
  const sourcePosition = {
    x: sourceBounds.x + sourceBounds.width / 2,
    y: sourceBounds.y + sourceBounds.height / 2,
  };
  useEditorUiStore.getState().setPrototypeConnectionProposal({
    sourceLayerId: sourceId,
    sourcePosition,
    targetPosition: sourcePosition,
    valid: false,
    reason: "Drop the connector onto an eligible destination frame.",
  });
  event.currentTarget.setPointerCapture(event.pointerId);
}

function prototypeConnectionPreview(
  sourceId: AuthoredDesignLayerIdentity,
  targetId: AuthoredDesignLayerIdentity | undefined,
  pointerPosition: DesignPoint,
): PrototypeConnectionProposal {
  const design = openDraft().currentDesign;
  const sourceBounds = layerBounds(
    design,
    sourceId,
    new SharedTextLayoutRules(),
  );
  const sourcePosition = {
    x: sourceBounds.x + sourceBounds.width / 2,
    y: sourceBounds.y + sourceBounds.height / 2,
  };
  const target = targetId === undefined ? undefined : findLayer(design, targetId);
  const source = findLayer(design, sourceId);
  const targetPosition =
    target === undefined ||
    (source !== undefined && target.pageId !== source.pageId)
      ? pointerPosition
      : (() => {
          const bounds = layerBounds(
            design,
            target.layerId,
            new SharedTextLayoutRules(),
          );
          return {
            x: bounds.x + bounds.width / 2,
            y: bounds.y + bounds.height / 2,
          };
        })();

  return {
    ...new PrototypeConfigurationProcessor().validateConnectionTarget(
      sourceId,
      targetId,
    ),
    sourcePosition,
    targetPosition,
  };
}

function prototypeTargetAtPoint(
  clientX: number,
  clientY: number,
  canvas: SVGSVGElement | null,
): AuthoredDesignLayerIdentity | undefined {
  const hit = document.elementFromPoint(clientX, clientY);
  const destination = hit?.closest<HTMLElement>(
    "[data-prototype-target-frame-id]",
  );
  const destinationId = destination?.getAttribute(
    "data-prototype-target-frame-id",
  );

  if (destinationId !== null && destinationId !== undefined) {
    return destinationId as AuthoredDesignLayerIdentity;
  }

  if (hit === null || canvas === null || !canvas.contains(hit)) {
    return undefined;
  }

  const layerId = hit
    .closest<SVGGElement>("[data-layer-id]")
    ?.getAttribute("data-layer-id");
  return layerId === null || layerId === undefined
    ? undefined
    : (layerId as AuthoredDesignLayerIdentity);
}

function selectLayer(
  layerId: AuthoredDesignLayerIdentity,
  event: React.MouseEvent<HTMLElement>,
): void {
  selectLayerFromTree(event, layerId);
}

function handleCanvasDoubleClick(event: React.MouseEvent<SVGSVGElement>): void {
  if (lastCanvasPointerWasPan || useEditorUiStore.getState().continuity.activeTool === "hand") return;
  const state = useEditorUiStore.getState();
  const selecting = (state.continuity.activeTool ?? "select") === "select";
  const design = openDraft().currentDesign;
  const hitLayer = (hit: Element): SVGGElement | null => {
    if (!event.currentTarget.contains(hit)) return null;
    return hit.closest<SVGGElement>("[data-layer-id]");
  };
  const directHit = event.target instanceof Element ? hitLayer(event.target) : null;
  const target = directHit ?? event.currentTarget.ownerDocument.elementsFromPoint?.(event.clientX, event.clientY)
    .map(hitLayer).find((element) => element !== null);
  const layerId = target?.getAttribute("data-layer-id") as AuthoredDesignLayerIdentity | null | undefined;
  if (layerId == null) return;
  const instanceId = target?.getAttribute("data-component-instance-id") as AuthoredDesignLayerIdentity | null;
  const ownId = instanceId ?? layerId;
  const selectedId = resolveSelectedCanvasContainer(design, ownId);
  const selected = findLayer(design, selectedId);
  if (selected !== undefined && isCanvasSelectionContainer(selected) && selecting && state.continuity.mode !== "prototype") {
    event.preventDefault();
    enterContainerContents(selected.layerId, ownId === selected.layerId ? undefined : ownId);
    return;
  }
  const layer = findLayer(design, layerId);
  const mask = Object.values(design.layers).find((candidate) => candidate.kind === "mask-group" &&
    (candidate.boundaryLayerId === layerId || candidate.contentLayerIds.includes(layerId)));
  if (mask !== undefined && mask.layerId !== state.maskChildEditContext) {
    enterChildEditContext(mask.layerId);
  } else if (instanceId != null && target?.hasAttribute("data-logical-descendant-id") && state.continuity.mode !== "prototype") {
    const descendantId = target.getAttribute("data-logical-descendant-id") as LogicalComponentDescendantIdentity;
    const processor = new ReusableComponentProcessor();
    const occurrence = processor.resolveInstanceHit({ instanceId, descendantId });
    if (occurrence?.kind === "component-descendant") {
      const text = selecting && target.querySelector("[data-canvas-text]") !== null
        ? processor.readInstanceText(design, instanceId, descendantId, true) : undefined;
      if (text !== undefined) beginTextEdit(text, textCaretAtPointer(text, event, target), occurrence);
      else setSelection([occurrence]);
    }
  } else if (layer?.kind === "text" && selecting) {
    beginTextEdit(layer, textCaretAtPointer(layer, event, target));
  } else if (layer?.kind === "mask-group") {
    enterChildEditContext(layer.layerId);
  } else if (layer?.kind === "vector-path") {
    handleSelectedVectorDoubleClick(layer.layerId);
  }
}

function handleCanvasClick(event: React.MouseEvent<SVGSVGElement>): void {
  if (lastCanvasPointerWasPan || useEditorUiStore.getState().continuity.activeTool === "hand") return;
  const eventTarget = event.target instanceof Element ? event.target : null;
  const insertAnchorTarget = eventTarget?.closest<SVGGElement>(
    "[data-vector-edit-insert-anchor]",
  );
  const segmentTarget = eventTarget?.closest<SVGPathElement>(
    "[data-vector-edit-segment]",
  );
  const hoveredSegment = useEditorUiStore.getState().hoveredVectorSegment;
  const vectorId =
    insertAnchorTarget?.getAttribute("data-vector-edit-layer-id") ??
    segmentTarget?.getAttribute("data-vector-edit-layer-id");
  if (
    vectorId !== null &&
    vectorId !== undefined &&
    hoveredSegment !== null &&
    hoveredSegment.vectorId === vectorId &&
    hoveredSegment.segmentId ===
      (segmentTarget?.getAttribute("data-vector-edit-segment-index") ??
        hoveredSegment.segmentId)
  ) {
    event.preventDefault();
    event.stopPropagation();
    insertAnchorOnHoveredSegment(
      vectorId as AuthoredDesignLayerIdentity,
      hoveredSegment.segmentId,
    );
    useEditorUiStore.getState().setHoveredVectorSegment(null);
    return;
  }

  const intent = useEditorUiStore.getState().componentPlacementIntent;

  if (intent !== null) {
    const rect = event.currentTarget.getBoundingClientRect();
    const uiState = useEditorUiStore.getState();
    const view = uiState.continuity.view;
    const pageId = uiState.continuity.activePageId;

    if (view === undefined || pageId === undefined) {
      setFeedback("Component placement requires an initialized page and view.");
      return;
    }

    const current = useDesignStore.getState().getOpenDesignDraftProjection();

    if (current === null) {
      setFeedback("Open a design before placing a component.");
      return;
    }

    const targetId = (event.target as Element)
      .closest<SVGGElement>("[data-layer-id]")
      ?.getAttribute("data-layer-id") as AuthoredDesignLayerIdentity | null | undefined;
    const proposal = makeComponentPlacementProposal(
      intent,
      pageId,
      screenToDesign(
        { x: event.clientX, y: event.clientY },
        rect,
        view,
      ),
      targetId ?? null,
      current.currentDesign,
    );
    publishComponentPlacementProposal(proposal, current.currentDesign);
    placeComponent(proposal);
  }
}

function handleSelectedVectorDoubleClick(
  vectorId: AuthoredDesignLayerIdentity,
): void {
  const layer = findLayer(openDraft().currentDesign, vectorId);

  if (layer === undefined || layer.kind !== "vector-path") {
    setFeedback("Select an editable vector path.");
    return;
  }

  const selection = useEditorUiStore.getState().continuity.selection ?? [];

  if (
    selection.length !== 1 ||
    selection[0]?.kind !== "authored-layer" ||
    selection[0].layerId !== vectorId
  ) {
    setFeedback("The selected vector changed before edit mode opened.");
    return;
  }

  useEditorUiStore.setState({
    vectorEditTarget: vectorId,
    selectedVectorAnchor: null,
    selectedVectorAnchors: [],
  });
  useEditorUiStore.getState().setHoveredVectorSegment(null);
  setFeedback(null);
}

function selectVectorAnchorInEditContext(
  vectorId: AuthoredDesignLayerIdentity,
  subpathIndex: number,
  anchorIndex: number,
  toggle = false,
  retainSelected = false,
): SelectedVectorAnchor[] {
  const layer = findLayer(openDraft().currentDesign, vectorId);
  if (
    useEditorUiStore.getState().vectorEditTarget !== vectorId ||
    layer === undefined ||
    layer.kind !== "vector-path" ||
    !Number.isSafeInteger(subpathIndex) ||
    !Number.isSafeInteger(anchorIndex) ||
    layer.subpaths[subpathIndex]?.anchors[anchorIndex] === undefined
  ) {
    setFeedback("The vector anchor is unavailable in the active edit context.");
    return [];
  }

  const target = { vectorId, subpathIndex, anchorIndex };
  const current = useEditorUiStore.getState().selectedVectorAnchors
    .filter((selection) => selection.vectorId === vectorId);
  const matches = (selection: SelectedVectorAnchor): boolean =>
    selection.subpathIndex === subpathIndex && selection.anchorIndex === anchorIndex;
  const alreadySelected = current.some(matches);
  const next = toggle
    ? alreadySelected ? current.filter((selection) => !matches(selection)) : [...current, target]
    : retainSelected && alreadySelected ? current : [target];
  useEditorUiStore.setState({
    selectedVectorAnchor: toggle && alreadySelected ? next.at(-1) ?? null : target,
    selectedVectorAnchors: next,
  });
  setFeedback(null);
  return next;
}

function parseIndex(value: string, count: number): number | undefined {
  if (!/^\d+$/u.test(value)) {
    return undefined;
  }

  const index = Number(value);

  return Number.isSafeInteger(index) && index >= 0 && index < count
    ? index
    : undefined;
}

function validateSubpaths(subpaths: VectorSubpath[]): string | null {
  for (const subpath of subpaths) {
    const minimum = subpath.closed ? 3 : 2;

    if (subpath.anchors.length < minimum) {
      return subpath.closed
        ? "A closed path requires at least three anchors."
        : "An open path requires at least two anchors.";
    }

    if (
      subpath.anchors.some(
        (anchor) =>
          !Number.isFinite(anchor.point.x) ||
          !Number.isFinite(anchor.point.y),
      )
    ) {
      return "Path anchors must have finite coordinates.";
    }

    if (subpath.closed) {
      const unique = new Set(
        subpath.anchors.map(
          (anchor) => `${anchor.point.x},${anchor.point.y}`,
        ),
      );

      if (unique.size < 3) {
        return "A closed path requires three distinct anchors.";
      }
    }
  }

  return null;
}

function commitVectorSubpaths(
  vectorId: AuthoredDesignLayerIdentity,
  subpaths: VectorSubpath[],
): boolean {
  const validation = validateSubpaths(subpaths);

  if (validation !== null) {
    setFeedback(validation);
    return false;
  }

  const current = openDraft();
  const vector = findLayer(current.currentDesign, vectorId);

  if (vector === undefined || vector.kind !== "vector-path") {
    setFeedback("The edited vector path is no longer available.");
    return false;
  }

  const next = structuredClone(current.currentDesign);
  const updated = findLayer(next, vectorId);

  if (updated === undefined || updated.kind !== "vector-path") {
    throw new Error("The vector path changed during validation.");
  }

  replaceLayer(next, vectorId, { ...updated, subpaths });
  const resolved = new ResponsiveLayoutProcessor(undefined, current.currentDesign)
    .resolveComponentInstanceOverrideLayout(next);
  if (!resolved.accepted || resolved.design === undefined) {
    setFeedback(resolved.reason ?? "The path change could not be applied to the layout.");
    return false;
  }
  commitDesign(resolved.design);
  useEditorUiStore.setState({ selectedVectorAnchor: null, selectedVectorAnchors: [] });
  useEditorUiStore.getState().setHoveredVectorSegment(null);
  setFeedback(null);
  return true;
}

function insertAnchorOnHoveredSegment(
  vectorId: AuthoredDesignLayerIdentity,
  segmentId: string,
): void {
  const hover = useEditorUiStore.getState().hoveredVectorSegment;
  if (
    hover === null ||
    hover.vectorId !== vectorId ||
    hover.segmentId !== segmentId ||
    useEditorUiStore.getState().vectorEditTarget !== vectorId
  ) {
    setFeedback("Hover a segment in the active vector edit context first.");
    return;
  }

  const layer = findLayer(openDraft().currentDesign, vectorId);

  if (layer === undefined || layer.kind !== "vector-path") {
    setFeedback("The selected layer is not a vector path.");
    return;
  }

  const segmentIndex = Number(segmentId);

  if (!Number.isSafeInteger(segmentIndex) || segmentIndex < 0) {
    setFeedback("The hovered path segment is unavailable.");
    return;
  }

  const result = new PaperJsGeometryAdapter().insertAnchorOnCurve(
    layer,
    segmentIndex,
    hover.pointerPosition,
  );

  if (result.status === "failure") {
    setFeedback(result.reason);
    return;
  }

  commitVectorSubpaths(vectorId, result.value.subpaths);
}

function deleteSelectedAnchor(
  vectorId: AuthoredDesignLayerIdentity,
  anchorId: string,
): void {
  const layer = findLayer(openDraft().currentDesign, vectorId);

  if (layer === undefined || layer.kind !== "vector-path") {
    setFeedback("The selected layer is not a vector path.");
    return;
  }

  const [subpathValue, anchorValue] = anchorId.split(":");
  const subpathIndex = Number(subpathValue);
  const anchorIndex = Number(anchorValue);
  const subpath = layer.subpaths[subpathIndex];

  if (
    subpath === undefined ||
    !Number.isSafeInteger(anchorIndex) ||
    anchorIndex < 0 ||
    anchorIndex >= subpath.anchors.length
  ) {
    setFeedback("The selected vector anchor is unavailable.");
    return;
  }

  const subpaths = structuredClone(layer.subpaths);
  const updatedSubpath = subpaths[subpathIndex];

  if (updatedSubpath === undefined) {
    throw new Error("The selected subpath disappeared.");
  }

  updatedSubpath.anchors.splice(anchorIndex, 1);
  commitVectorSubpaths(vectorId, subpaths);
}

function setSelectedAnchorType(
  vectorId: AuthoredDesignLayerIdentity,
  anchorId: string,
  pointType: VectorAnchor["type"],
): void {
  const layer = findLayer(openDraft().currentDesign, vectorId);

  if (layer === undefined || layer.kind !== "vector-path") {
    setFeedback("The selected layer is not a vector path.");
    return;
  }

  const [subpathValue, anchorValue] = anchorId.split(":");
  const subpathIndex = Number(subpathValue);
  const anchorIndex = Number(anchorValue);
  const selectedSubpath = layer.subpaths[subpathIndex];
  const selectedAnchor = selectedSubpath?.anchors[anchorIndex];

  if (selectedSubpath === undefined || selectedAnchor === undefined) {
    setFeedback("The selected vector anchor is unavailable.");
    return;
  }

  const subpaths = structuredClone(layer.subpaths);
  const subpath = subpaths[subpathIndex];

  if (subpath === undefined) {
    throw new Error("The selected subpath disappeared.");
  }

  const anchor = subpath.anchors[anchorIndex];

  if (anchor === undefined) {
    throw new Error("The selected anchor disappeared.");
  }

  subpath.anchors[anchorIndex] = { ...anchor, type: pointType };

  if (
    pointType === "smooth" &&
    anchor.incomingHandle !== null &&
    anchor.outgoingHandle !== null
  ) {
    const incomingLength = Math.hypot(
      anchor.incomingHandle.x,
      anchor.incomingHandle.y,
    );
    const outgoingLength = Math.hypot(
      anchor.outgoingHandle.x,
      anchor.outgoingHandle.y,
    );
    const direction = Math.atan2(
      anchor.outgoingHandle.y,
      anchor.outgoingHandle.x,
    );

    subpath.anchors[anchorIndex] = {
      ...anchor,
      type: "smooth",
      incomingHandle: {
        x: -Math.cos(direction) * incomingLength,
        y: -Math.sin(direction) * incomingLength,
      },
      outgoingHandle: {
        x: Math.cos(direction) * outgoingLength,
        y: Math.sin(direction) * outgoingLength,
      },
    };
  }

  commitVectorSubpaths(vectorId, subpaths);
}

function editSelectedSubpath(
  vectorId: AuthoredDesignLayerIdentity,
  subpathId: string,
  closed: boolean,
  anchorId?: string,
): void {
  const layer = findLayer(openDraft().currentDesign, vectorId);

  if (layer === undefined || layer.kind !== "vector-path") {
    setFeedback("The selected layer is not a vector path.");
    return;
  }

  const subpathIndex = Number(subpathId);
  const source = layer.subpaths[subpathIndex];

  if (source === undefined) {
    setFeedback("The selected path is unavailable.");
    return;
  }

  if (source.closed === closed) {
    setFeedback(null);
    return;
  }

  const subpaths = structuredClone(layer.subpaths);
  const updated = subpaths[subpathIndex];

  if (updated === undefined) {
    throw new Error("The selected path disappeared.");
  }

  if (!closed && anchorId !== undefined) {
    const anchorIndex = parseIndex(anchorId, updated.anchors.length);

    if (anchorIndex === undefined) {
      setFeedback("The selected path anchor is unavailable.");
      return;
    }

    updated.anchors = [
      ...updated.anchors.slice(anchorIndex),
      ...updated.anchors.slice(0, anchorIndex),
    ];
  }

  updated.closed = closed;
  commitVectorSubpaths(vectorId, subpaths);
}

function convertSelectionToVector(
  selectedLayerIds: AuthoredDesignLayerIdentity[],
): void {
  const current = openDraft();
  const selected = selectedLayerIds.map((id) => {
    const layer = findLayer(current.currentDesign, id);

    if (layer === undefined) {
      throw new Error(`Layer ${id} does not exist.`);
    }

    return layer;
  });
  const converted = new PaperJsGeometryAdapter().convertPrimitivesToPaths(selected);

  if (converted.status === "failure") {
    setFeedback(converted.reason);
    return;
  }

  const next = structuredClone(current.currentDesign);

  for (const path of converted.value) {
    replaceLayer(next, path.layerId, path);
  }

  commitDesign(next);
  setFeedback(null);
}

function distributeOrAlign(
  kind: "align" | "distribute",
  direction: string,
): void {
  const ids = selectedAuthoredLayerIds(
    useEditorUiStore.getState().continuity.selection ?? [],
  );
  if (kind === "align") {
    invokeHierarchyOperation(
      (instance) =>
        instance.alignSelectedLayers(
          ids,
          direction,
        ),
      `Align ${direction}`,
    );
    return;
  }

  invokeHierarchyOperation(
    (instance) =>
      instance.distributeSelectedLayers(
        ids,
        direction as "horizontal" | "vertical",
      ),
    `Distribute ${direction}`,
  );
}

function groupSelectedSiblings(
  selectedIds: AuthoredDesignLayerIdentity[],
): void {
  const result = new LayerHierarchyProcessor().groupSelectedSiblings(selectedIds);
  if (
    commitProcessorResult(result, "Group layers") &&
    result.command !== undefined
  ) {
    const groupId = findLayer(result.command, selectedIds[0]!)?.parentLayerId;
    if (groupId != null) setSelection([{ kind: "authored-layer", layerId: groupId }]);
    revealHierarchyLocation(groupId == null ? selectedIds : [groupId]);
  }
}

function ungroupSelectedGroup(groupId: AuthoredDesignLayerIdentity): void {
  const design = openDraft().currentDesign;
  const restoredSelection = Object.values(design.layers)
    .filter((layer) => layer.parentLayerId === groupId)
    .sort((left, right) => left.siblingOrder - right.siblingOrder)
    .map((layer) => ({
      kind: "authored-layer" as const,
      layerId: layer.layerId,
    }));
  const result = new LayerHierarchyProcessor().ungroupSelectedGroup(groupId);
  const committed = commitProcessorResult(
    result,
    "Ungroup layers",
    result.accepted ? restoredSelection : undefined,
  );
  if (committed && result.command !== undefined) {
    revealHierarchyLocation(
      restoredSelection.map((reference) => reference.layerId),
    );
  }
}

function createFrameAroundSelection(): void {
  const ids = selectedAuthoredLayerIds(
    useEditorUiStore.getState().continuity.selection ?? [],
  );
  const result = new LayerHierarchyProcessor().createFrameAroundSelection(ids);

  if (!isRecord(result) || typeof result.accepted !== "boolean") {
    throw new TypeError("Frame creation returned an invalid result.");
  }

  if (!result.accepted) {
    setFeedback(
      typeof result.reason === "string"
        ? result.reason
        : "The selection cannot be framed.",
    );
    return;
  }

  if (result.command === undefined || typeof result.frameId !== "string") {
    throw new Error("Frame creation accepted without a complete result.");
  }

  commitDesign(proposalDesign(result.command));
  setSelection([
    {
      kind: "authored-layer",
      layerId: result.frameId as AuthoredDesignLayerIdentity,
    },
  ]);
  revealHierarchyLocation(ids);
  setFeedback(null);
}

function onLayerDrop(
  event: React.DragEvent<HTMLElement>,
  draggedIds: AuthoredDesignLayerIdentity[],
  destinationParentLayerId: AuthoredDesignLayerIdentity | null,
  siblingOrder: number,
): void {
  event.preventDefault();
  const result = new LayerHierarchyProcessor().applyDrop(
    {
      ...(destinationParentLayerId === null
        ? {}
        : { parentLayerId: destinationParentLayerId }),
      insertionIndex: siblingOrder,
    },
    draggedIds,
  );
  commitProcessorResult(result, "Layer hierarchy change");
}

const layerTreeDragType = "application/x-designflow-layer-identities";
let activeLayerTreeDragIds: AuthoredDesignLayerIdentity[] | null = null;

function beginLayerTreeDrag(
  event: React.DragEvent<HTMLElement>,
  layerId: AuthoredDesignLayerIdentity,
): void {
  const selection = useEditorUiStore.getState().continuity.selection ?? [];
  const selectedIds = selectedAuthoredLayerIds(selection);
  const draggedIds = selectedIds.includes(layerId) ? selectedIds : [layerId];
  activeLayerTreeDragIds = draggedIds;
  event.dataTransfer.setData(layerTreeDragType, JSON.stringify(draggedIds));
  event.dataTransfer.effectAllowed = "move";
}

function readLayerTreeDragIds(
  event: React.DragEvent<HTMLElement>,
  design: DesignCompositionSnapshot,
): AuthoredDesignLayerIdentity[] | null {
  if (
    !event.dataTransfer.types.includes(layerTreeDragType) ||
    activeLayerTreeDragIds === null
  ) {
    return null;
  }
  if (
    activeLayerTreeDragIds.length === 0 ||
    activeLayerTreeDragIds.some((layerId) => findLayer(design, layerId) === undefined)
  ) {
    return null;
  }

  return [...activeLayerTreeDragIds];
}

function publishLayerTreeDropProposal(
  event: React.DragEvent<HTMLElement>,
  targetLayer: AuthoredDesignLayerRecord,
): void {
  const design = openDraft().currentDesign;
  const draggedLayerIds = readLayerTreeDragIds(event, design);
  if (draggedLayerIds === null) {
    return;
  }
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";

  const rowBounds = event.currentTarget.getBoundingClientRect();
  const relativeY = rowBounds.height === 0
    ? 0.5
    : (event.clientY - rowBounds.top) / rowBounds.height;
  const isContainer =
    targetLayer.kind === "frame" ||
    targetLayer.kind === "component-definition" ||
    targetLayer.kind === "group" ||
    targetLayer.kind === "mask-group";
  const insertIntoTarget = isContainer && relativeY >= 0.25 && relativeY <= 0.75;
  const siblings =
    targetLayer.parentLayerId === null
      ? rootsOfPage(design, targetLayer.pageId)
      : childrenOf(design, targetLayer.parentLayerId);
  const targetIndex = siblings.findIndex(
    (layer) => layer.layerId === targetLayer.layerId,
  );
  const destinationParentLayerId = insertIntoTarget
    ? targetLayer.layerId
    : targetLayer.parentLayerId;
  const destinationSiblings =
    destinationParentLayerId === null
      ? rootsOfPage(design, targetLayer.pageId)
      : childrenOf(design, destinationParentLayerId);
  const destinationIndex = insertIntoTarget
    ? destinationSiblings.filter(
        (layer) => !draggedLayerIds.includes(layer.layerId),
      ).length
    : destinationSiblings
        .slice(0, Math.max(0, targetIndex + (relativeY > 0.5 ? 1 : 0)))
        .filter((layer) => !draggedLayerIds.includes(layer.layerId)).length;
  const resolution = new LayerHierarchyProcessor().resolveDropProposal({
    design,
    draggedLayerIds,
    ...(destinationParentLayerId === null
      ? {}
      : { destinationParentLayerId }),
    siblingOrder: destinationIndex,
  });

  if (
    !isRecord(resolution) ||
    resolution.kind !== "hierarchy-drop" ||
    typeof resolution.valid !== "boolean" ||
    !Array.isArray(resolution.draggedLayerIds) ||
    !Number.isSafeInteger(resolution.siblingOrder)
  ) {
    throw new TypeError("Layer hierarchy validation returned an invalid proposal.");
  }
  if (
    resolution.valid &&
    (!isRecord(resolution.candidateDesign) ||
      !Array.isArray(resolution.candidateDesign.pages) ||
      !isRecord(resolution.candidateDesign.layers))
  ) {
    throw new TypeError("The hierarchy drop omitted its validated design.");
  }

  const proposedGeometry = Object.fromEntries(
    draggedLayerIds.flatMap((layerId) => {
      const layer = findLayer(design, layerId);
      return layer === undefined
        ? []
        : [[
            layerId,
            layerBounds(design, layerId, new SharedTextLayoutRules()),
          ]];
    }),
  );
  if (resolution.valid) {
    if (!isRecord(resolution.proposedGeometry)) {
      throw new TypeError("The hierarchy drop omitted responsive preview geometry.");
    }
    for (const [layerId, value] of Object.entries(resolution.proposedGeometry)) {
      if (
        !isRecord(value) ||
        !["x", "y", "width", "height"].every((key) =>
          typeof value[key] === "number" && Number.isFinite(value[key]),
        )
      ) {
        throw new TypeError("The hierarchy drop preview geometry is invalid.");
      }
      proposedGeometry[layerId] = {
        x: value["x"] as number,
        y: value["y"] as number,
        width: value["width"] as number,
        height: value["height"] as number,
      };
    }
  }
  const hierarchy: HierarchyPreviewProposal = {
    kind: "hierarchy-drop",
    baseDesign: design,
    ...(resolution.valid
      ? {
          candidateDesign:
            resolution.candidateDesign as unknown as DesignCompositionSnapshot,
        }
      : {}),
    draggedLayerIds: resolution.draggedLayerIds as AuthoredDesignLayerIdentity[],
    destinationParentLayerId:
      resolution.destinationParentLayerId as AuthoredDesignLayerIdentity | null,
    siblingOrder: resolution.siblingOrder as number,
    proposedGeometry,
    valid: resolution.valid,
    ...(typeof resolution.reason === "string"
      ? { reason: resolution.reason }
      : {}),
  };

  useEditorUiStore.getState().setGesturePreviewProposal({
    geometry: proposedGeometry,
    valid: hierarchy.valid,
    ...(hierarchy.reason === undefined ? {} : { reason: hierarchy.reason }),
    hierarchy,
  });
  CanvasGesturePreviewFrame.requestAnimationFrame();
}

function commitLayerTreeDrop(event: React.DragEvent<HTMLElement>): void {
  event.preventDefault();
  const proposal = useEditorUiStore.getState().gesturePreviewProposal?.hierarchy;
  if (proposal === undefined) {
    return;
  }

  const selection = useEditorUiStore.getState().continuity.selection ?? [];
  const result = new LayerHierarchyProcessor().applyGestureDrop(proposal);
  const committed = commitProcessorResult(
    result,
    "Layer hierarchy change",
    selection,
  );
  if (
    committed &&
    isRecord(result) &&
    result.command !== undefined
  ) {
    revealHierarchyLocation(proposal.draggedLayerIds);
  }
  useEditorUiStore.getState().setGesturePreviewProposal(null);
  CanvasGesturePreviewFrame.requestAnimationFrame();
}

function revealHierarchyLocation(
  layerIds: AuthoredDesignLayerIdentity[],
): void {
  const design = openDraft().currentDesign;
  const expandedLayerIds = new Set(
    useEditorUiStore.getState().continuity.expandedLayerIds ?? [],
  );

  for (const layerId of layerIds) {
    let layer = findLayer(design, layerId);
    const visited = new Set<AuthoredDesignLayerIdentity>();

    while (
      layer !== undefined &&
      layer.parentLayerId !== null &&
      !visited.has(layer.parentLayerId)
    ) {
      const parentId = layer.parentLayerId;
      visited.add(parentId);
      expandedLayerIds.add(parentId);
      layer = findLayer(design, parentId);
    }
  }

  writeContinuity({ expandedLayerIds: [...expandedLayerIds] });
  const focusLayerId = layerIds[0];
  if (focusLayerId === undefined) {
    return;
  }

  globalThis.requestAnimationFrame(() => {
    const rows = document.querySelectorAll<HTMLElement>("[data-layer-row]");
    const row = Array.from(rows).find(
      (candidate) => candidate.dataset.layerRow === focusLayerId,
    );
    row?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}

function cancelLayerTreeDrop(): void {
  activeLayerTreeDragIds = null;
  if (useEditorUiStore.getState().gesturePreviewProposal?.hierarchy !== undefined) {
    useEditorUiStore.getState().setGesturePreviewProposal(null);
    CanvasGesturePreviewFrame.requestAnimationFrame();
  }
}

function cancelPlacementGesture(
  event:
    | React.PointerEvent<Element>
    | React.KeyboardEvent<Element>,
): void {
  const isEscape = "key" in event && event.key === "Escape";
  const isPointerCancellation =
    "pointerId" in event &&
    (event.type === "pointercancel" || event.type === "lostpointercapture");

  if (!isEscape && !isPointerCancellation) {
    return;
  }

  if (transientState.gesture?.kind === "component-placement") {
    cancelGesture("pointerId" in event ? event : undefined);
    useEditorUiStore.getState().setComponentPlacementIntent(null);
    setActiveTool("select");
  }
}

function renderRulerTicks(
  view: BrowserEditorContinuityProjection["view"] | undefined,
  length: number,
  axis: "horizontal" | "vertical" = "horizontal",
): CanvasRulerTick[] {
  return canvasRulerTicks(view, length, axis);
}

function currentGridPresentation(
  view: BrowserEditorContinuityProjection["view"] | undefined,
): {
  visible: boolean;
  spacing: number;
  origin: DesignPoint;
  zoomPercent: number;
} {
  const state = useEditorUiStore.getState();
  const spacing = state.continuity.grid.spacing;

  if (view === undefined) {
    return {
      visible: state.continuity.grid.visible ?? false,
      spacing,
      origin: { x: 0, y: 0 },
      zoomPercent: 100,
    };
  }

  const scale = view.zoomPercent / 100;
  const originX =
    ((-(view.center.x * scale) % (spacing * scale)) + spacing * scale) %
    (spacing * scale);
  const originY =
    ((-(view.center.y * scale) % (spacing * scale)) + spacing * scale) %
    (spacing * scale);

  return {
    visible: state.continuity.grid.visible ?? false,
    spacing,
    origin: { x: originX, y: originY },
    zoomPercent: view.zoomPercent,
  };
}

let resolvedLayoutCache = new WeakMap<DesignCompositionSnapshot, DesignCompositionSnapshot>();
let resolvedLayoutFontVersion = 0;
const canvasSceneBounds = new WeakMap<DesignCompositionSnapshot["layers"], ReadonlyMap<string, DesignRect>>();

function onlyLayerTranslationChanged(before: AuthoredDesignLayerRecord | undefined, after: AuthoredDesignLayerRecord | undefined): boolean {
  if (before === undefined || after === undefined || before.kind === "boolean" ||
      before.transform.rotationDegrees !== after.transform.rotationDegrees) return false;
  const original = before as unknown as Record<string, unknown>;
  const next = after as unknown as Record<string, unknown>;
  return Object.keys(original).length === Object.keys(next).length &&
    Object.keys(next).every(key => key === "transform" || original[key] === next[key]);
}

function sceneBounds(design: DesignCompositionSnapshot, text: SharedTextLayoutRules): ReadonlyMap<string, DesignRect> {
  const cached = canvasSceneBounds.get(design.layers); if (cached !== undefined) return cached;
  const index = getDesignIndex(design); const base = sceneEditBase(design);
  const previous = base === undefined ? undefined : canvasSceneBounds.get(base.layers);
  const changed = base === undefined ? undefined : recordedSceneEdit(design, base);
  const bounds = new Map<string, DesignRect>(previous); const affected = new Set<string>();
  const translated = new Set<string>();
  if (previous !== undefined && changed !== undefined) {
    const descendants = (id: string): void => { if (affected.has(id)) return; affected.add(id); for (const child of index.children.get(id) ?? []) descendants(child.layerId); };
    for (const id of changed) {
      const before = base!.layers[id], after = design.layers[id];
      const subtreeChanged = changed.some(other => {
        if (other === id) return false;
        let parent = index.layers.get(other)?.parentLayerId;
        while (parent != null) { if (parent === id) return true; parent = index.layers.get(parent)?.parentLayerId; }
        return false;
      });
      if (!subtreeChanged && onlyLayerTranslationChanged(before, after) && previous.has(id)) {
        const from = canvasWorldMatrix(base!, id), to = canvasWorldMatrix(design, id);
        const translate = (layerId: string): void => {
          const original = previous.get(layerId);
          if (original !== undefined) {
            bounds.set(layerId, { ...original, x: original.x + to.e - from.e, y: original.y + to.f - from.f });
            translated.add(layerId);
          } else affected.add(layerId);
          for (const child of index.children.get(layerId) ?? []) translate(child.layerId);
        };
        translate(id);
      } else if (before?.transform !== after?.transform) descendants(id); else affected.add(id);
      let parent: string | null | undefined = after?.parentLayerId;
      while (parent != null && !affected.has(parent)) { affected.add(parent); parent = index.layers.get(parent)?.parentLayerId; }
    }
  }
  const visit = (layer: AuthoredDesignLayerRecord): DesignRect => {
    const existing = bounds.get(layer.layerId); if (existing !== undefined && (translated.has(layer.layerId) || (previous !== undefined && !affected.has(layer.layerId)))) return existing;
    let own = canvasWorldBounds(design, layer.layerId, text);
    for (const child of index.children.get(layer.layerId) ?? []) {
      const nested = visit(child);
      if ((layer.kind !== "frame" && layer.kind !== "component-definition") || !layer.clipContent) {
        const x = Math.min(own.x, nested.x), y = Math.min(own.y, nested.y);
        own = { x, y, width: Math.max(own.x + own.width, nested.x + nested.width) - x,
          height: Math.max(own.y + own.height, nested.y + nested.height) - y };
      }
    }
    // Conservative paint margin includes strokes, shadows and image pixels at the boundary.
    const shadow = layerShadow(layer); const stroke = layerStroke(layer);
    const margin = 4 + (stroke?.width ?? 0) + (shadow === null ? 0 : shadow.blur * 3 + Math.abs(shadow.offsetX) + Math.abs(shadow.offsetY));
    own = { x: own.x - margin, y: own.y - margin, width: own.width + margin * 2, height: own.height + margin * 2 };
    bounds.set(layer.layerId, own); return own;
  };
  if (previous === undefined) { for (const roots of index.roots.values()) for (const root of roots) visit(root); }
  else for (const id of affected) { const layer = index.layers.get(id); if (layer !== undefined && (layer.parentLayerId === null || !affected.has(layer.parentLayerId))) visit(layer); }
  if (Object.isFrozen(design.layers)) canvasSceneBounds.set(design.layers, bounds);
  return bounds;
}
function intersectCanvasRects(first: DesignRect, second: DesignRect): DesignRect | undefined {
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  const width = Math.min(first.x + first.width, second.x + second.width) - x;
  const height = Math.min(first.y + first.height, second.y + second.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

export function visibleCanvasImages(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
  viewport: DesignRect,
  textRules: SharedTextLayoutRules,
): ReadonlyMap<ImageSourceIdentity, readonly CanvasImagePlacement[]> {
  const images = new Map<ImageSourceIdentity, CanvasImagePlacement[]>();
  if (design.imageSourceIds.length === 0) return images;
  const scene = sceneBounds(design, textRules);

  const visit = (
    scope: DesignCompositionSnapshot,
    authored: AuthoredDesignLayerRecord,
    parent: CanvasMatrix,
    clip: DesignRect,
    overrides?: ComponentInstanceOverride[],
  ): void => {
    const layer = overrides === undefined ? authored : applyComponentInstanceOverrides(authored, overrides);
    if (!layer.visible || layer.opacityPercent === 0 || layer.kind === "boolean") return;
    const index = getDesignIndex(scope);
    if (index.booleanByOperand.has(layer.layerId)) return;
    const cachedBounds = scope === design ? scene.get(layer.layerId) : undefined;
    if (cachedBounds !== undefined && !intersectCanvasRects(cachedBounds, clip)) return;

    const matrix = composeCanvasMatrices(parent, canvasLayerMatrix(layer));
    const sizedBounds = (size: DesignSize) => canvasBoundsThroughMatrix({ x: 0, y: 0, ...size }, matrix);
    if (layer.kind === "image") {
      const shadow = layerShadow(layer);
      const margin = shadow === null ? 0 : shadow.blur * 3 + Math.abs(shadow.offsetX) + Math.abs(shadow.offsetY);
      const bounds = canvasBoundsThroughMatrix({
        x: -margin, y: -margin, width: layer.size.width + margin * 2, height: layer.size.height + margin * 2,
      }, matrix);
      if (layer.size.width > 0 && layer.size.height > 0 && intersectCanvasRects(bounds, clip)) {
        const placements = images.get(layer.sourceId) ?? [];
        placements.push({ ...layer.size, fitting: layer.fitting });
        images.set(layer.sourceId, placements);
      }
      return;
    }

    if (layer.kind === "component-instance") {
      const definitionId = componentDefinitionIdForInstance(scope, layer);
      const definition = definitionId === undefined ? undefined : scope.componentDefinitions[definitionId];
      if (!definition) return;
      const occurrence = componentRenderProjection(scope, layer, definition.rootLayerId);
      const root = occurrence.layers[definition.rootLayerId];
      if (root?.kind !== "component-definition" || root.opacityPercent === 0) return;
      const visible = root.clipContent ? intersectCanvasRects(clip, sizedBounds(root.size)) : clip;
      if (visible !== undefined) {
        for (const child of getDesignIndex(occurrence).children.get(root.layerId) ?? []) {
          visit(occurrence, child, matrix, visible, layer.overrides);
        }
      }
      return;
    }

    if (layer.kind === "mask-group") {
      const boundary = scope.layers[layer.boundaryLayerId];
      if (boundary === undefined) return;
      const bounds = canvasBoundsThroughMatrix(canvasLocalBounds(scope, boundary.layerId, textRules),
        composeCanvasMatrices(matrix, canvasLayerMatrix(boundary)));
      const visible = intersectCanvasRects(clip, bounds);
      if (visible !== undefined) {
        for (const id of layer.contentLayerIds) {
          const child = scope.layers[id];
          if (child !== undefined) visit(scope, child, matrix, visible, overrides);
        }
      }
      return;
    }

    const visible = (layer.kind === "frame" || layer.kind === "component-definition") && layer.clipContent
      ? intersectCanvasRects(clip, sizedBounds(layer.size)) : clip;
    if (visible !== undefined) {
      for (const child of index.children.get(layer.layerId) ?? []) visit(scope, child, matrix, visible, overrides);
    }
  };

  const identity = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  for (const root of rootsOfPage(design, pageId)) visit(design, root, identity, viewport);
  return images;
}

function subscribeToCanvasPixelRatio(onChange: () => void): () => void {
  let media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  const update = () => {
    media.removeEventListener("change", update);
    media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    media.addEventListener("change", update);
    onChange();
  };
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

type AuthoredCanvasSceneProps = {
  design: DesignCompositionSnapshot; pageId: AuthoredDesignPageIdentity; images: ReadonlyMap<string, CanvasImageAsset>;
  textRules: SharedTextLayoutRules; geometry: PaperJsGeometryAdapter; view: NonNullable<BrowserEditorContinuityProjection["view"]>;
  viewport: DesignSize; crop: unknown; textEdit: unknown;
};

function sameCanvasScenePresentation(previous: AuthoredCanvasSceneProps, next: AuthoredCanvasSceneProps): boolean {
  return previous.design === next.design && previous.pageId === next.pageId &&
    previous.images === next.images && previous.textRules === next.textRules && previous.geometry === next.geometry &&
    previous.viewport.width === next.viewport.width && previous.viewport.height === next.viewport.height &&
    previous.crop === next.crop && previous.textEdit === next.textEdit &&
    canvasViewportTile(previous.view).key === canvasViewportTile(next.view).key;
}

const AuthoredCanvasRootContent = React.memo(function AuthoredCanvasRootContent({ layer, design, images, textRules, geometry, view, viewport }: AuthoredCanvasSceneProps & {
  layer: AuthoredDesignLayerRecord;
}): React.ReactNode {
  const tile = canvasViewportTile(view);
  const width = (viewport.width + 400) / tile.scale, height = (viewport.height + 400) / tile.scale;
  const left = tile.center.x - width / 2, top = tile.center.y - height / 2;
  const bounds = sceneBounds(design, textRules), index = getDesignIndex(design);
  const visibleIds = new Set<string>();
  const visit = (id: string): void => {
    const rectangle = bounds.get(id);
    if (rectangle !== undefined && (rectangle.x > left + width || rectangle.x + rectangle.width < left ||
        rectangle.y > top + height || rectangle.y + rectangle.height < top)) return;
    visibleIds.add(id);
    for (const child of index.children.get(id) ?? []) visit(child.layerId);
  };
  visit(layer.layerId);
  const operands = new Set(index.booleanByOperand.keys() as Iterable<AuthoredDesignLayerIdentity>);
  return createSvgLayer(layer, design, images, textRules, geometry, new Set(), undefined, operands, visibleIds);
}, (previous, next) => previous.layer === next.layer && sameCanvasScenePresentation(previous, next));

export const AuthoredCanvasScene = React.memo(function AuthoredCanvasScene(props: AuthoredCanvasSceneProps): React.ReactElement {
  const { design, pageId, images, textRules, geometry, view, viewport } = props;
  const base = sceneEditBase(design);
  const changed = base === undefined ? undefined : recordedSceneEdit(design, base);
  if (base !== undefined && changed !== undefined && changed.length > 0 && changed.every(id =>
      design.layers[id]?.parentLayerId === null && onlyLayerTranslationChanged(base.layers[id], design.layers[id]))) {
    // Move complete root subtrees with one SVG transform. Their immutable
    // contents and component projections are reused between pointer frames.
    return <>{rootsOfPage(base, pageId).map(layer => {
      const current = design.layers[layer.layerId];
      const dx = current.transform.x - layer.transform.x, dy = current.transform.y - layer.transform.y;
      return <g key={layer.layerId} transform={`translate(${dx} ${dy})`}>
        <AuthoredCanvasRootContent {...props} design={base} layer={layer}
          view={{ ...view, center: { x: view.center.x - dx, y: view.center.y - dy } }} />
      </g>;
    })}</>;
  }
  const tile = canvasViewportTile(view);
  const width = (viewport.width + 400) / tile.scale, height = (viewport.height + 400) / tile.scale;
  const visible = { x: tile.center.x - width / 2, y: tile.center.y - height / 2, width, height };
  const visibleIds = new Set<string>();
  for (const [id, bounds] of sceneBounds(design, textRules)) {
    if (bounds.x <= visible.x + width && bounds.x + bounds.width >= visible.x && bounds.y <= visible.y + height && bounds.y + bounds.height >= visible.y) visibleIds.add(id);
  }
  const operands = new Set(getDesignIndex(design).booleanByOperand.keys() as Iterable<AuthoredDesignLayerIdentity>);
  return <>{rootsOfPage(design, pageId).map(layer => createSvgLayer(layer, design, images, textRules, geometry, new Set(), undefined, operands, visibleIds))}</>;
}, sameCanvasScenePresentation);

export function CanvasEditingController({
  onPresent,
  headerActions,
  onExportPage,
}: {
  onPresent(fromStart?: boolean): void;
  headerActions?: React.ReactNode;
  onExportPage?(): void;
}): React.ReactElement {
  const editorWorkspaceTheme = useEditorWorkspaceTheme();
  const queryClient = useQueryClient();
  const transient = React.useSyncExternalStore(
    subscribeTransient,
    getTransientSnapshot,
    getTransientSnapshot,
  );
  React.useEffect(() => () => cancelPendingCanvasPointerMove(), []);
  const projection = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );
  const continuity = useEditorUiStore((state) => state.continuity);
  const prototypeSourceLayerId = useEditorUiStore(
    (state) => state.prototypeSourceLayerId,
  );
  const gesturePreviewProposal = useEditorUiStore(
    (state) => state.gesturePreviewProposal,
  );
  const inspectorPreview = useEditorUiStore((state) => state.inspectorPropertyPreview);
  const gradientEditLayerId = useEditorUiStore((state) => state.gradientEditLayerId);
  const penPathProposal = useEditorUiStore((state) => state.penPathProposal);
  const vectorEditTarget = useEditorUiStore((state) => state.vectorEditTarget);
  const selectedVectorAnchor = useEditorUiStore(
    (state) => state.selectedVectorAnchor,
  );
  const selectedVectorAnchors = useEditorUiStore((state) => state.selectedVectorAnchors);
  const hover = useEditorUiStore((state) => state.hover);
  const hoveredVectorSegment = useEditorUiStore(
    (state) => state.hoveredVectorSegment,
  );
  const maskChildEditContext = useEditorUiStore(
    (state) => state.maskChildEditContext,
  );
  const canvasRef = React.useRef<SVGSVGElement | null>(null);
  const [viewportSize, setViewportSize] = React.useState<DesignSize>({ width: 1000, height: 700 });
  React.useLayoutEffect(() => {
    const svg = canvasRef.current;
    if (svg === null) return;
    const measure = (): void => {
      const bounds = svg.getBoundingClientRect();
      setViewportSize(current => current.width === bounds.width && current.height === bounds.height
        ? current : { width: bounds.width, height: bounds.height });
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [projection?.documentId]);
  React.useEffect(() => {
    const svg = canvasRef.current;
    return svg === null ? undefined : bindCanvasWheel(svg);
  }, [projection?.documentId]);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const panelGroupRef = React.useRef<ImperativePanelGroupHandle | null>(null);
  const leftPanelRef = React.useRef<ImperativePanelHandle | null>(null);
  const rightPanelRef = React.useRef<ImperativePanelHandle | null>(null);
  const leftPanelContentsRef = React.useRef<HTMLDivElement | null>(null);
  const layerTreeScrollTopRef = React.useRef(0);
  const [layerFilter, setLayerFilter] = React.useState(emptyLayerFilter);
  const [panelGroupWidth, setPanelGroupWidth] = React.useState(1440);
  const [navigationChoiceOpen, setNavigationChoiceOpen] = React.useState(false);
  const [backNavigationOpen, setBackNavigationOpen] = React.useState(false);
  const [componentCreationTargetId, setComponentCreationTargetId] =
    React.useState<AuthoredDesignLayerIdentity | null>(null);
  const [componentNameDraft, setComponentNameDraft] = React.useState("");
  const designDocument = React.useMemo(
    () => new DesignDocumentInterface(),
    [],
  );
  const designDocumentSnapshot = React.useSyncExternalStore(
    designDocument.subscribe,
    designDocument.getSnapshot,
    designDocument.getSnapshot,
  );
  const editorContinuity = React.useMemo(() => new EditorContinuity(), []);
  const pageProcessor = React.useMemo(
    () => new DocumentPageManagementProcessor(),
    [],
  );
  const imageAssets = React.useMemo(() => new ImageAssetInterface(), []);
  const fontVersion = React.useSyncExternalStore(subscribeFontLibrary, fontLibraryVersion, fontLibraryVersion);
  const textRules = React.useMemo(() => new SharedTextLayoutRules(), [fontVersion]);
  const geometryAdapter = React.useMemo(
    () => new PaperJsGeometryAdapter(),
    [],
  );
  const expandedLayerIds = React.useMemo(
    () => new Set(continuity.expandedLayerIds ?? []),
    [continuity.expandedLayerIds],
  );
  const [gridDraft, setGridDraft] = React.useState(
    String(continuity.grid.spacing),
  );
  const [lastAssetView, setLastAssetView] = React.useState<"assets" | "components">(
    continuity.panels.leftView === "components" ? "components" : "assets",
  );
  const [inspectorNotice, setInspectorNotice] = React.useState<FeedbackToastNotice | null>(null);
  const [gestureNotice, setGestureNotice] = React.useState<FeedbackToastNotice | null>(null);
  const [layerContextMenu, setLayerContextMenu] = React.useState<{
    left: number; top: number; selection: EditorLayerSelectionReference[]; canvasPosition?: DesignPoint;
  } | null>(null);
  React.useEffect(() => {
    if (continuity.panels.leftView !== "layers") setLastAssetView(continuity.panels.leftView);
  }, [continuity.panels.leftView]);
  React.useEffect(() => setLayerContextMenu(null), [continuity.activePageId, projection?.documentId]);
  const blocker = useBlocker((args) =>
    designDocument.guardDocumentSwitch(args),
  );

  React.useLayoutEffect(() => {
    const root = rootRef.current;
    const readWidth = (): number => {
      const width = root?.getBoundingClientRect().width ?? 1440;
      return width > 0 ? width : 1440;
    };
    const initialWidth = readWidth();

    setPanelGroupWidth(initialWidth);
    panelGroupRef.current?.setLayout(
      editorPanelLayoutPercentages(
        useEditorUiStore.getState().continuity.panels,
        initialWidth,
      ),
    );

    if (root === null) {
      return;
    }

    const updateWidth = (): void => {
      const width = readWidth();
      setPanelGroupWidth((current) => (current === width ? current : width));
    };

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);
      return () => window.removeEventListener("resize", updateWidth);
    }

    const observer = new ResizeObserver(updateWidth);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  React.useLayoutEffect(() => {
    const panels = useEditorUiStore.getState().continuity.panels;
    const expandedLayout = editorPanelLayoutPercentages(
      panels,
      panelGroupWidth,
      true,
    );

    if (panels.leftOpen) {
      leftPanelRef.current?.expand(expandedLayout[0]);
    } else {
      leftPanelRef.current?.collapse();
    }

    if (panels.rightOpen) {
      rightPanelRef.current?.expand(expandedLayout[2]);
    } else {
      rightPanelRef.current?.collapse();
    }
  }, [continuity.panels.leftOpen, continuity.panels.rightOpen, panelGroupWidth]);

  React.useLayoutEffect(() => {
    if (continuity.panels.leftView === "layers") {
      const contents = leftPanelContentsRef.current;
      if (contents !== null) {
        contents.scrollTop = layerTreeScrollTopRef.current;
      }
    }
  }, [continuity.panels.leftView]);

  React.useEffect(() => {
    if (projection === null || continuity.activePageId !== undefined) {
      return;
    }

    editorContinuity.initializeOpenedDocument(projection.currentDesign);
  }, [continuity.activePageId, editorContinuity, projection]);

  React.useEffect(() => {
  if (projection === null) {
      return;
    }

    const activePageId = continuity.activePageId;

    if (
      activePageId !== undefined &&
      !projection.currentDesign.pages.some((page) => page.pageId === activePageId)
    ) {
      const firstPage = projection.currentDesign.pages[0];

      if (firstPage !== undefined) {
        pageProcessor.switchPage(firstPage.pageId);
      }
    }

    const selection = continuity.selection ?? [];
    const validSelection = selection.filter((reference) => {
      if (reference.kind === "authored-layer") {
        return findLayer(projection.currentDesign, reference.layerId) !== undefined;
      }

      const instance = findLayer(projection.currentDesign, reference.instanceId);
      return instance !== undefined && instance.kind === "component-instance";
    });

    if (validSelection.length !== selection.length) {
      writeContinuity({ selection: validSelection });
    }
  }, [
    continuity.activePageId,
    continuity.selection,
    pageProcessor,
    projection,
  ]);

  React.useEffect(() => {
    if (blocker.state === "blocked") {
      designDocument.setNavigationBlockerActions({
        proceed: () => blocker.proceed(),
        reset: () => blocker.reset(),
      });
      setNavigationChoiceOpen(true);
    } else {
      designDocument.setNavigationBlockerActions(null);
      setNavigationChoiceOpen(false);
    }
    return () => designDocument.setNavigationBlockerActions(null);
  }, [blocker, designDocument]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      if (
        event.key === "Enter" &&
        useEditorUiStore.getState().penPathProposal !== null &&
        useEditorUiStore.getState().continuity.activeTool === "pen" &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLElement && event.target.isContentEditable)
      ) {
        event.preventDefault();
        CanvasEditingController.finishPenPath();
      }

      handleCanvasNavigationShortcut(event, canvasRef.current);
      CanvasEditingController.handleAutoLayoutShortcut(event);
      if (!(event.target instanceof Element && event.target.closest("[role='menu'], [role='dialog'], [role='listbox']") !== null)) {
        CanvasEditingController.handleEditorShortcut(event);
      }
      handleEscape(event);
      handleUndoRedoShortcut(event);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === " ") releaseSpacePan();
    };
    const onBlur = () => {
      if (transientState.gesture?.kind === "pan") cancelGesture();
      releaseSpacePan();
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState !== "hidden") return;
      if (transientState.gesture !== null) cancelGesture();
      releaseSpacePan();
    };

    const onOutsideTextPointer = (event: PointerEvent): void => {
      if (transientState.textEdit === null || !(event.target instanceof Element)) {
        return;
      }
      if (event.target.closest("[data-designflow-canvas], [data-canvas-text-inspector], .canvas-text-inspector-menu") !== null) {
        return;
      }
      if (!finishTextEdit()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("pointerdown", onOutsideTextPointer, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      releaseSpacePan();
      document.removeEventListener("pointerdown", onOutsideTextPointer, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const selectedInspectorPreview =
    inspectorPreview !== null &&
    inspectorPreview.baseDesign === projection?.currentDesign &&
    continuity.selection?.length === 1 &&
    continuity.selection.some((reference) => reference.kind === "authored-layer"
      ? reference.layerId === inspectorPreview.layerId && inspectorPreview.descendantId === undefined
      : reference.instanceId === inspectorPreview.layerId && reference.descendantId === inspectorPreview.descendantId)
      ? inspectorPreview.design
      : undefined;
  const authoredCanvasDesign = selectedInspectorPreview ?? projection?.currentDesign;
  const textPreview = React.useMemo(() => {
    const edit = transient.textEdit;
    if (edit === null || edit.documentId !== projection?.documentId || authoredCanvasDesign === undefined) {
      return undefined;
    }
    const layer = readTextEditLayer(authoredCanvasDesign, edit);
    if (layer?.kind !== "text" || edit.originalText !== layer.text || (edit.draft === layer.text && edit.textRuns === layer.textRuns)) {
      return undefined;
    }
    const preview = resolveTextEditDesign(authoredCanvasDesign, layer, edit.draft, edit.instanceTarget, edit.textRuns);
    return preview.accepted ? preview.design : undefined;
  }, [authoredCanvasDesign, projection?.documentId, transient.textEdit]);

  React.useEffect(() => {
    const edit = transient.textEdit;
    if (edit === null) {
      return;
    }
    const selection = continuity.selection;
    const design = projection?.currentDesign;
    const target = edit.instanceTarget;
    if (edit.documentId !== projection?.documentId || design === undefined || readTextEditLayer(design, edit) === undefined ||
        !selection?.some((item) => item.kind === "authored-layer"
          ? target === undefined && item.layerId === edit.layerId
          : item.instanceId === target?.instanceId && item.descendantId === target.descendantId)) {
      cancelTextEdit();
    }
  }, [continuity.selection, projection?.currentDesign, projection?.documentId, transient.textEdit]);

  const canvasLayoutSource =
    (transient.gesture?.kind === "move" || transient.gesture?.kind === "resize" || transient.gesture?.kind === "rotate") &&
    transient.gesture.documentId === projection?.documentId && gesturePreviewProposal?.valid === true &&
    gesturePreviewProposal.responsiveLayout !== undefined
      ? gesturePreviewProposal.responsiveLayout.candidateDesign
      : textPreview ?? selectedInspectorPreview ?? projection?.currentDesign;
  const resolvedCanvasLayout = React.useMemo(() => {
    if (resolvedLayoutFontVersion !== fontVersion) {
      resolvedLayoutFontVersion = fontVersion;
      resolvedLayoutCache = new WeakMap();
    }
    if (canvasLayoutSource === undefined) return undefined;
    const cached = resolvedLayoutCache.get(canvasLayoutSource); if (cached !== undefined && Object.isFrozen(cached.layers)) return cached;
    const base = sceneEditBase(canvasLayoutSource);
    const inserted = base === undefined ? undefined : recordedResolvedSceneEdit(canvasLayoutSource, base);
    if (base !== undefined && inserted !== undefined) {
      let previous = resolvedLayoutCache.get(base);
      if (previous === undefined) { const resolved = new ResponsiveLayoutProcessor().resolveComponentInstanceOverrideLayout(base); previous = freeze(resolved.design ?? base, true); resolvedLayoutCache.set(base, previous); }
      const layers = { ...previous.layers };
      for (const id of inserted) { const layer = canvasLayoutSource.layers[id];
        const original = base.layers[id], displayed = previous.layers[id];
        if (original === undefined || displayed === undefined || original.kind !== layer.kind) {
          layers[id] = layer;
          continue;
        }
        // Apply the authored delta to the previous resolved record. A position
        // edit must retain already-resolved Hug dimensions and child geometry.
        const before = original as unknown as Record<string, unknown>;
        const next = layer as unknown as Record<string, unknown>;
        const merged = { ...displayed } as unknown as Record<string, unknown>;
        for (const key of Object.keys(before)) if (!Object.hasOwn(next, key)) delete merged[key];
        for (const key of Object.keys(next)) if (next[key] !== before[key]) merged[key] = next[key];
        layers[id] = merged as unknown as AuthoredDesignLayerRecord;
      }
      const resolved = freeze({ ...canvasLayoutSource, layers }, true);
      recordSceneEdit(resolved, previous, inserted); resolvedLayoutCache.set(canvasLayoutSource, resolved); return resolved;
    }
    const layout = new ResponsiveLayoutProcessor().resolveComponentInstanceOverrideLayout(canvasLayoutSource, sceneEditBase(canvasLayoutSource));
    const displayed = layout.accepted ? layout.design ?? canvasLayoutSource : canvasLayoutSource;
    const resolved = freeze(displayed === canvasLayoutSource && !Object.isFrozen(canvasLayoutSource) ? structuredClone(displayed) : displayed, true);
    if (Object.isFrozen(canvasLayoutSource.layers)) resolvedLayoutCache.set(canvasLayoutSource, resolved);
    return resolved;
  }, [canvasLayoutSource, fontVersion]);

  const layerProjection = React.useMemo(() => projection === null || continuity.activePageId === undefined
    ? { rows: [], matches: 0 }
    : layerTreeProjection(projection.currentDesign, continuity.activePageId,
        new Set(continuity.expandedLayerIds ?? []), layerFilter),
    [projection?.currentDesign, continuity.activePageId, continuity.expandedLayerIds, layerFilter]);
  const layerTreeHierarchyProposal = transient.gesture?.kind === "move"
    ? undefined : gesturePreviewProposal?.hierarchy;
  const searchedExpandedIds = React.useMemo(() => {
    if (!layerFilter.query.trim() && layerFilter.type === "all" && layerFilter.visibility === "all" && layerFilter.locking === "all") return expandedLayerIds;
    const expanded = new Set(expandedLayerIds); const byKey = new Map(layerProjection.rows.map(row => [row.key, row]));
    for (const row of layerProjection.rows) { const parent = row.parent === null ? undefined : byKey.get(row.parent); if (parent !== undefined) expanded.add(parent.layer.layerId); }
    return expanded;
  }, [layerFilter, layerProjection, expandedLayerIds]);
  const imageDesign = resolvedCanvasLayout ?? projection?.currentDesign;
  const activePageId = continuity.activePageId;
  const currentView = continuity.view;
  const zoom = (currentView?.zoomPercent ?? 100) / 100;
  const imageTile = currentView === undefined ? undefined : canvasViewportTile(currentView);
  const imageCenterX = imageTile?.center.x;
  const imageCenterY = imageTile?.center.y;
  const imageCullScale = imageTile?.scale;
  const imageDemand = React.useMemo(() => {
    if (imageDesign === undefined || activePageId === undefined || imageCenterX === undefined || imageCenterY === undefined || imageCullScale === undefined ||
      viewportSize.width <= 0 || viewportSize.height <= 0) return new Map();
    // Cover the culling tile's maximum displacement plus a small pan margin.
    const width = (viewportSize.width + 160) / imageCullScale;
    const height = (viewportSize.height + 160) / imageCullScale;
    return visibleCanvasImages(imageDesign, activePageId, {
      x: imageCenterX - width / 2, y: imageCenterY - height / 2, width, height,
    }, textRules);
  }, [imageDesign, activePageId, imageCenterX, imageCenterY, imageCullScale, viewportSize.width, viewportSize.height, textRules]);
  const pixelRatio = React.useSyncExternalStore(subscribeToCanvasPixelRatio, () => window.devicePixelRatio || 1, () => 1);
  const imageCache = React.useMemo(() => new CanvasImageCache(imageAssets, setFeedback), [imageAssets, projection?.documentId]);
  const imageUrls = React.useSyncExternalStore(imageCache.subscribe, imageCache.getSnapshot, imageCache.getSnapshot);
  React.useEffect(() => () => imageCache.clear(), [imageCache]);
  React.useEffect(() => {
    imageCache.update(imageDemand, zoom * pixelRatio, resourceBudgets.maxDecodedImageBytes);
  }, [imageCache, imageDemand, zoom, pixelRatio]);

  if (projection === null) {
    return (
      <Box
        sx={{
          display: "grid",
          width: "100%",
          height: "100%",
          placeItems: "center",
          bgcolor: "background.default",
        }}
      >
        <Typography color="text.secondary">
          Open a design document to use the canvas.
        </Typography>
      </Box>
    );
  }

  const design = projection.currentDesign;
  const canvasDesign = resolvedCanvasLayout ?? design;
  const rootInstancePath: ReadonlySet<string> = new Set();
  const booleanOperandIds = new Set(
    Object.values(canvasDesign.layers).flatMap((layer) =>
      layer.kind === "boolean" ? layer.operandLayerIds : [],
    ),
  );
  const activePage =
    activePageId === undefined ? undefined : pageOf(design, activePageId);
  const toolState = renderToolState();
  const feedbackSelection = CanvasEditingController.getSelectionFeedback();
  const selectedIds = selectedAuthoredLayerIds(continuity.selection ?? []);
  const hoveredLayer = hover?.kind === "authored-layer" && toolState.activeTool === "select" &&
    transient.textEdit === null && selectedIds.includes(hover.layerId)
    ? findLayer(design, hover.layerId)
    : undefined;
  const movableHover = hoveredLayer !== undefined && canMoveCanvasSelection(
    design,
    selectedAuthoredLayerIds(normalizeMarqueeSelection(design, continuity.selection ?? [])),
    hoveredLayer,
  );
  const gestureCursor = cursorForGesture(transient.gesture);
  const canvasCursor = gestureCursor ?? (
    toolState.activeTool !== "select" ? toolState.cursor
      : transient.cropEdit !== null ? "move"
      : movableHover ? "move"
      : vectorEditTarget !== null ? vectorAnchorCursor
      : toolState.cursor
  );
  const pageDeletionId = transient.pendingPageDeletionId;
  const pageToDelete =
    pageDeletionId === null ? undefined : pageOf(design, pageDeletionId);
  const selectedGuide = transient.selectedGuide;
  const selectedGuideId =
    selectedGuide?.documentId === projection.documentId &&
    selectedGuide.pageId === activePageId &&
    activePage?.guides.some((guide) => guide.guideId === selectedGuide.guideId)
      ? selectedGuide.guideId
      : null;
  const grid = currentGridPresentation(currentView);
  const rulerTicks = continuity.rulersVisible ? renderRulerTicks(currentView, viewportSize.width) : [];
  const verticalRulerTicks = continuity.rulersVisible ? renderRulerTicks(currentView, viewportSize.height, "vertical") : [];
  const componentPlacementProposal = gesturePreviewProposal?.placement;
  const componentPlacementResolution =
    componentPlacementProposal === undefined ||
    gesturePreviewProposal?.valid !== true
      ? undefined
      : new ReusableComponentProcessor().resolveInstancePlacementProposal(
          componentPlacementProposal,
          design,
        );
  const selectedLayer =
    selectedIds.length === 1
      ? findLayer(design, selectedIds[0]!)
      : undefined;
  const vectorLayerInEdit =
    vectorEditTarget === null ? undefined : findLayer(design, vectorEditTarget);
  const selectedAnchorInEdit =
    vectorLayerInEdit?.kind === "vector-path" &&
    selectedVectorAnchor?.vectorId === vectorLayerInEdit.layerId &&
    vectorLayerInEdit.subpaths[selectedVectorAnchor.subpathIndex]?.anchors[
      selectedVectorAnchor.anchorIndex
    ] !== undefined
      ? selectedVectorAnchor
      : null;
  const hierarchyControlAvailability =
    getLayerHierarchyControlAvailability(design, selectedIds);
  const selectedPrototypeSourceId =
    prototypeSourceLayerId ??
    (selectedIds.length === 1 ? selectedIds[0] : undefined);
  const prototypeConnectorSource =
    continuity.mode === "prototype" &&
    selectedPrototypeSourceId !== undefined &&
    new PrototypeConfigurationProcessor().canStartConnection(
      selectedPrototypeSourceId,
    )
      ? findLayer(design, selectedPrototypeSourceId)
      : undefined;
  const prototypeConnectorPoint =
    prototypeConnectorSource === undefined ||
    !prototypeConnectorSource.visible ||
    prototypeConnectorSource.pageId !== activePageId ||
    currentView === undefined
      ? undefined
      : (() => {
          const bounds = layerBounds(
            design,
            prototypeConnectorSource.layerId,
            textRules,
          );
          const scale = currentView.zoomPercent / 100;
          return {
            x:
              viewportSize.width / 2 +
              (bounds.x + bounds.width - currentView.center.x) * scale,
            y:
              viewportSize.height / 2 +
              (bounds.y + bounds.height / 2 - currentView.center.y) * scale,
          };
        })();
  const prototypeStartFrame =
    design.prototype.startFrameId === null
      ? undefined
      : findLayer(design, design.prototype.startFrameId);
  const prototypeStartFrameMarker =
    prototypeStartFrame?.kind === "frame" &&
    prototypeStartFrame.parentLayerId === null &&
    prototypeStartFrame.pageId === activePageId &&
    currentView !== undefined
      ? (() => {
          const bounds = layerBounds(
            design,
            prototypeStartFrame.layerId,
            textRules,
          );
          const scale = currentView.zoomPercent / 100;
          return {
            x:
              viewportSize.width / 2 +
              (bounds.x - currentView.center.x) * scale,
            y:
              viewportSize.height / 2 +
              (bounds.y - currentView.center.y) * scale,
          };
        })()
      : undefined;

  const updateViewZoom = (nextZoom: number): void => {
    handleZoomAt(canvasRef.current, nextZoom);
  };

  const changeLeftPanelView = (
    view: BrowserEditorContinuityProjection["panels"]["leftView"],
  ): void => {
    if (
      continuity.panels.leftView === "layers" &&
      leftPanelContentsRef.current !== null
    ) {
      layerTreeScrollTopRef.current = leftPanelContentsRef.current.scrollTop;
    }

    setLeftPanelView(view);
  };

  const chooseNavigation = async (
    choice: "save" | "discard" | "cancel",
  ): Promise<void> => {
    try {
      await designDocument.handleUnsavedChoice(choice);
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "The requested navigation choice could not be completed.",
      );
    }

    const navigationSnapshot = designDocument.getSnapshot();
    if (navigationSnapshot.feedback !== null) {
      setFeedback(navigationSnapshot.feedback);
    }
    if (!navigationSnapshot.navigationConfirmationOpen) {
      setNavigationChoiceOpen(false);
    }
  };

  const confirmBackToDocuments = (): void => {
    const latest = useDesignStore.getState().getOpenDesignDraftProjection();

    if (latest !== null && latest.isDirty) {
      designDocument.handleBackToDocuments();
      setBackNavigationOpen(true);
      return;
    }

    designDocument.handleBackToDocuments();
  };

  const chooseBackNavigation = async (
    choice: "save" | "discard" | "cancel",
  ): Promise<void> => {
    try {
      if (choice === "save") {
        await designDocument.handleUnsavedChoice("save");
      } else if (choice === "discard") {
        await designDocument.handleUnsavedChoice("discard");
      } else {
        await designDocument.handleUnsavedChoice("cancel");
      }
      const navigationSnapshot = designDocument.getSnapshot();
      if (!navigationSnapshot.navigationConfirmationOpen) {
        setBackNavigationOpen(false);
      } else if (navigationSnapshot.feedback !== null) {
        setFeedback(navigationSnapshot.feedback);
      }
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "The Documents workspace could not be opened.",
      );
    }
  };

  const handleSaveAsNew = async (): Promise<void> => {
    const current = useDesignStore.getState().getOpenDesignDraftProjection();

    if (current === null) {
      setFeedback("Open a design before saving a new copy.");
      return;
    }

    const capturedDesign = structuredClone(current.currentDesign);
    const capturedDesignJson = JSON.stringify(capturedDesign);

    try {
      const created = await designDocument.createDocument({
        kind: "save-as-new",
        name: current.documentName,
        design: capturedDesign,
      });

      const latest = useDesignStore.getState().getOpenDesignDraftProjection();

      if (latest?.documentId !== current.documentId) {
        setFeedback("A new document was created from the captured design.");
        return;
      }

      if (JSON.stringify(latest.currentDesign) !== capturedDesignJson) {
        setFeedback(
          "A new document was created. Later edits remain in the open design.",
        );
        return;
      }

      designDocument.installCreatedDocument(created);
      setFeedback(null);
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "The new document could not be created.",
      );
    }
  };

  const createFrame = (): void => createFrameAroundSelection();

  const openLayerContextMenu = (
    event: React.MouseEvent<Element> | React.KeyboardEvent<Element>,
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ): void => {
    if (fieldOwnsKeyboard(event)) return;
    if (transientState.textEdit !== null && !finishTextEdit()) return;
    event.preventDefault();
    event.stopPropagation();
    const resolved = new ReusableComponentProcessor().resolveTreeTarget(target);
    CanvasEditingController.selectContextTarget(resolved);
    const bounds = event.currentTarget.getBoundingClientRect();
    setLayerContextMenu({
      left: "clientX" in event ? event.clientX : bounds.left + bounds.width / 2,
      top: "clientY" in event ? event.clientY : bounds.top + bounds.height / 2,
      selection: [...(useEditorUiStore.getState().continuity.selection ?? [])],
    });
  };
  const openCanvasContextMenu = (event: React.MouseEvent<SVGSVGElement> | React.KeyboardEvent<SVGSVGElement>): void => {
    if (fieldOwnsKeyboard(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const hit = event.target instanceof Element ? event.target.closest("[data-layer-id]") : null;
    const instanceId = hit?.getAttribute("data-component-instance-id");
    const descendantId = hit?.getAttribute("data-logical-descendant-id");
    const layerId = hit?.getAttribute("data-layer-id");
    const ownId = (instanceId ?? layerId) as AuthoredDesignLayerIdentity | null | undefined;
    const selectedId = ownId == null ? ownId : resolveSelectedCanvasContainer(design, ownId);
    if (selectedId != null && selectedId !== ownId) {
      openLayerContextMenu(event, selectedId);
    } else if (instanceId != null && descendantId != null) {
      openLayerContextMenu(event, {
        instanceId: instanceId as AuthoredDesignLayerIdentity, descendantId: descendantId as LogicalComponentDescendantIdentity,
      });
    } else if (layerId != null) {
      openLayerContextMenu(event, (instanceId ?? layerId) as AuthoredDesignLayerIdentity);
    } else {
      setLayerContextMenu({
        left: "clientX" in event ? event.clientX : event.currentTarget.getBoundingClientRect().left + 40,
        top: "clientY" in event ? event.clientY : event.currentTarget.getBoundingClientRect().top + 40,
        selection: [...(useEditorUiStore.getState().continuity.selection ?? [])],
      });
    }
    if ("clientX" in event && continuity.view !== undefined) {
      const canvasPosition = screenToDesign({ x: event.clientX, y: event.clientY }, event.currentTarget.getBoundingClientRect(), continuity.view);
      setLayerContextMenu((menu) => menu === null ? null : { ...menu, canvasPosition });
    }
  };
  const contextSelection = layerContextMenu?.selection ?? [];
  const contextIds = selectedAuthoredLayerIds(contextSelection);
  const contextLayer = contextIds.length === 1 ? findLayer(design, contextIds[0]!) : undefined;
  const contextEditable = contextIds.length > 0 && contextIds.length === contextSelection.length &&
    contextIds.every((id) => canEditLayerSubtree(design, id)) && continuity.mode !== "prototype";
  const contextAvailability = getLayerHierarchyControlAvailability(design, contextIds);
  const firstContextLayer = contextIds.length === 0 ? undefined : findLayer(design, contextIds[0]!);
  const contextSiblings = contextIds.length === 0 || contextIds.every((id) => {
    const layer = findLayer(design, id);
    return layer !== undefined && layer.pageId === firstContextLayer?.pageId && layer.parentLayerId === firstContextLayer?.parentLayerId;
  });
  const contextRun = (operation: () => void): (() => void) => () => {
    // Recheck immediately before executing, rather than trusting menu-open state.
    if (contextIds.every((id) => canEditLayerSubtree(openDraft().currentDesign, id)) &&
      useEditorUiStore.getState().continuity.mode !== "prototype") operation();
  };
  const clipboard = useEditorUiStore.getState().layerClipboard;
  const contextItems: EditorContextMenuItem[] = [
    { label: "Cut", icon: "cut", shortcut: "Ctrl/⌘ X", disabled: !contextEditable, run: () => CanvasEditingController.cutSelection(contextIds) },
    { label: "Copy", icon: "copy", shortcut: "Ctrl/⌘ C", disabled: contextIds.length === 0 || contextIds.length !== contextSelection.length,
      run: () => CanvasEditingController.copySelection(contextIds) },
    { label: "Paste", icon: "paste", shortcut: "Ctrl/⌘ V", disabled: clipboard === null || continuity.mode === "prototype" || !contextSiblings || contextIds.length !== contextSelection.length ||
      contextIds.some((id) => hasLockedLayerPath(design, id)),
      run: () => CanvasEditingController.pasteSelection(layerContextMenu?.canvasPosition) },
    { label: "Duplicate", icon: "copy", shortcut: "Ctrl/⌘ D", disabled: !contextEditable || !contextSiblings,
      run: contextRun(() => CanvasEditingController.duplicateSelection(contextIds)) },
    { label: "Delete", icon: "trash", shortcut: "⌫ / Delete", disabled: continuity.mode === "prototype" || unlockedDeletionRoots(design, contextIds).length === 0,
      run: () => deleteUnlockedSelection(contextIds) },
    ...(contextIds.length >= 2 ? [{ label: "Group", icon: "group" as const, shortcut: "Ctrl/⌘ G", separator: true,
      disabled: !contextEditable || !contextAvailability.group, run: contextRun(() => groupSelectedSiblings(contextIds)) }] : []),
    ...(contextLayer?.kind === "group" ? [{ label: "Ungroup", icon: "ungroup" as const, shortcut: "Ctrl/⌘ ⇧ G", separator: true,
      disabled: !contextEditable || !contextAvailability.ungroup, run: contextRun(() => ungroupSelectedGroup(contextLayer.layerId)) }] : []),
    ...([
      ["Bring to front", "front", CanvasEditingController.handleBringToFrontClick, "Ctrl/⌘ ⇧ ]"],
      ["Send to back", "behind", CanvasEditingController.handleSendToBackClick, "Ctrl/⌘ ⇧ ["],
      ["Move forward", "front", CanvasEditingController.handleMoveForwardClick, "Ctrl/⌘ ]"],
      ["Move backward", "behind", CanvasEditingController.handleMoveBackwardClick, "Ctrl/⌘ ["],
    ] as const).map(([label, icon, command, shortcut], index) => ({ label, icon, shortcut, separator: index === 0,
      disabled: !contextEditable || !contextAvailability.stack, run: contextRun(() => command(contextIds)) })),
  ];
  if (contextLayer !== undefined && continuity.mode !== "prototype") {
    const parentLocked = contextLayer.parentLayerId !== null && hasLockedLayerPath(design, contextLayer.parentLayerId);
    contextItems.push({ label: contextLayer.locked ? "Unlock" : "Lock", icon: contextLayer.locked ? "unlock" : "lock", separator: true,
      disabled: parentLocked, run: () => {
        const current = findLayer(openDraft().currentDesign, contextLayer.layerId);
        if (current !== undefined && (current.parentLayerId === null || !hasLockedLayerPath(openDraft().currentDesign, current.parentLayerId))) {
          invokeHierarchyOperation((processor) => processor.toggleLock(current.layerId), "Layer lock");
        }
      } });
    contextItems.push({ label: contextLayer.visible ? "Hide" : "Show", icon: contextLayer.visible ? "eyeOff" : "eye",
      disabled: !contextEditable, run: contextRun(() =>
        invokeHierarchyOperation((processor) => processor.toggleVisibility(contextLayer.layerId), "Layer visibility")) });
  }
  if (contextEditable) {
    const addItem = (label: string, icon: EditorContextMenuItem["icon"], run: () => void, disabled = false): void => {
      contextItems.push({ label, icon, run: contextRun(run), disabled, separator: contextItems.length === 9 });
    };
    addItem("Rename", "page", () => beginLayerRename(contextIds[0]!), contextIds.length !== 1);
    if (contextLayer !== undefined && isCanvasSelectionContainer(contextLayer)) {
      addItem(contextLayer.kind === "group" ? "Enter group" : "Enter frame", contextLayer.kind === "group" ? "group" : "frame",
        () => enterContainerContents(contextLayer.layerId), childrenOf(design, contextLayer.layerId).every((child) =>
          !isVisibleAndUnlockedThroughHierarchy(design, child, contextLayer.pageId)));
    }
    if (contextIds.length >= 2 && contextAvailability.group) addItem("Frame selection", "frame", createFrameAroundSelection);
    if (contextLayer?.kind === "frame") {
      addItem(contextLayer.layout.kind === "auto" ? "Remove auto layout" : "Add auto layout", "frame", () => {
        const result = new ResponsiveLayoutProcessor(undefined, openDraft().currentDesign)
          .setAutoLayoutEnabled(contextLayer.layerId, contextLayer.layout.kind !== "auto");
        commitProcessorResult(result, "Auto layout");
      });
      if (contextLayer.parentLayerId === null) addItem("Create component", "add", () => submitCreateComponentForm({ preventDefault() {} } as React.FormEvent<HTMLFormElement>, contextLayer.layerId, contextLayer.name));
    }
    if (contextLayer?.kind === "text") addItem("Edit text", "page", () => beginTextEdit(contextLayer));
    if (contextLayer?.kind === "image") addItem("Crop image", "crop", () => enterCropMode(contextLayer.layerId));
    if (contextLayer?.kind === "vector-path") addItem("Edit vector", "vector", () => CanvasEditingController.enterVectorEditMode(contextLayer.layerId));
    if (contextLayer?.kind === "boolean") {
      addItem("Release Boolean", "unlink", () => releaseBooleanObject(contextLayer.layerId));
      addItem("Flatten to vector", "vector", () => flattenBoolean(contextLayer.layerId));
    }
    if (contextLayer?.kind === "mask-group") {
      addItem("Edit mask", "crop", () => enterChildEditContext(contextLayer.layerId));
      addItem("Release mask", "unlink", () => releaseMask(contextLayer.layerId));
    }
    if (contextIds.every((id) => ["rectangle", "ellipse", "polygon", "line"].includes(findLayer(design, id)?.kind ?? ""))) {
      addItem("Convert to vector", "vector", () => convertSelectionToVector(contextIds));
    }
    if (contextIds.length >= 2 && contextAvailability.group) {
      addItem("Use as mask", "mask", () => createMask(contextIds));
      for (const operation of ["union", "subtract", "intersect", "exclude"] as const) {
        addItem(operation[0]!.toUpperCase() + operation.slice(1), operation, () => createBooleanObject(contextIds, operation));
      }
    }
    if (contextLayer?.kind === "component-instance") addItem("Detach instance", "unlink", () => {
      const result = new ReusableComponentProcessor().detachInstance(contextLayer.layerId);
      commitProcessorResult(result, "Detach instance");
    });
  }
  const instanceReference = contextSelection.length === 1 ? contextSelection[0] : undefined;
  const instanceId = contextLayer?.kind === "component-instance" ? contextLayer.layerId
    : instanceReference?.kind === "component-descendant" ? instanceReference.instanceId : undefined;
  if (instanceId !== undefined) contextItems.push({ label: "Go to main component", icon: "locate", separator: true, run: () => navigateToMainComponent(instanceId, canvasRef.current) });
  const expandedPanelSizes = editorPanelLayoutPercentages(
    continuity.panels,
    panelGroupWidth,
    true,
  );
  const panelMinimumSizes = editorPanelMinimumPercentages(panelGroupWidth);
  const editorNotices: FeedbackToastNotice[] = [];
  if (inspectorNotice !== null) editorNotices.push(inspectorNotice);
  if (gestureNotice !== null) editorNotices.push(gestureNotice);
  const editorFeedback =
    designDocumentSnapshot.feedback ?? transient.feedback;
  if (editorFeedback !== null) {
    editorNotices.push({
      id: "editor-feedback",
      severity: "error",
      message: editorFeedback,
      onClose: () => setFeedback(null),
    });
  }

  return (
    <ThemeProvider theme={editorWorkspaceTheme}>
    {gestureCursor === undefined ? null : <GlobalStyles styles={{ "body, body *": { cursor: `${gestureCursor} !important` } }} />}
    <Box
      ref={rootRef}
      data-canvas-controller-root="true"
      sx={editorChromeStyles.workspace}
    >
      <EditorWorkspaceHeader
        documentName={projection.documentName}
        backControl={<Button size="small" onClick={confirmBackToDocuments}>Back to documents</Button>}
        saveStatus={
          <Stack role="status"
            direction="row"
            alignItems="center"
            spacing={0.75}
            sx={{ flexShrink: 0, px: 1, color: projection.isDirty ? "warning.dark" : "success.dark" }}
          >
            <Box
              aria-hidden="true"
              sx={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                bgcolor: projection.isDirty ? "warning.main" : "success.main",
              }}
            />
            <Typography variant="caption" sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>
              {projection.isDirty ? "Unsaved changes" : "All changes saved"}
            </Typography>
          </Stack>
        }
        saveControls={<>
          <Button
            size="small"
            onClick={() => void designDocument.saveDocument()}
          >
            Save
          </Button>
          {designDocumentSnapshot.saveOperation.state === "conflicted" &&
          designDocumentSnapshot.saveOperation.documentId === projection.documentId ? (
            <>
              <Button
                size="small"
                onClick={() => void designDocument.prepareConflictReload()}
              >
                Reload newer version
              </Button>
              <Button
                size="small"
                variant="outlined"
                disabled={designDocumentSnapshot.isCreating}
                onClick={() => void handleSaveAsNew()}
              >
                {designDocumentSnapshot.isCreating ? "Creating copy…" : "Save as new"}
              </Button>
            </>
          ) : null}
          <Button size="small" onClick={undo}>Undo</Button>
          <Button size="small" onClick={redo}>Redo</Button>
        </>}
        zoomControls={<>
          <Tooltip title="Zoom in">
          <IconButton aria-label="Zoom in" size="small" onClick={() => stepCanvasZoom(canvasRef.current, 1.2)}>
            <EditorCommandIcon name="add" />
          </IconButton>
          </Tooltip>
          <Tooltip title="Zoom out">
          <IconButton aria-label="Zoom out" size="small" onClick={() => stepCanvasZoom(canvasRef.current, 1 / 1.2)}>
            <EditorCommandIcon name="minus" />
          </IconButton>
          </Tooltip>
          <TextField
            size="small"
            type="number"
            value={currentView?.zoomPercent ?? 100}
            displayPrecision={(currentView?.zoomPercent ?? 100) < 10 ? 2 : 0}
            InputProps={{ endAdornment: <InputAdornment position="end" aria-hidden="true">%</InputAdornment> }}
            onChange={(event) => {
              const value = Number(event.currentTarget.value);
              if (
                event.currentTarget.value.trim() === "" ||
                !isSupportedCanvasZoom(value)
              ) {
                setFeedback(canvasZoomRangeMessage);
                return;
              }
              updateViewZoom(value);
            }}
            inputProps={{
              min: minCanvasZoom,
              max: maxCanvasZoom,
              step: "any",
              "aria-label": "Zoom percentage",
            }}
            sx={{ width: 88 }}
          />
        </>}
        presentControls={<>
          <Button
            size="small"
            onClick={() => onPresent()}
          >
            Present
          </Button>
          {selectedLayer?.kind === "frame" && selectedLayer.parentLayerId === null &&
          design.prototype.startFrameId !== null &&
          selectedLayer.layerId !== design.prototype.startFrameId ? (
            <Button size="small" onClick={() => onPresent(true)}>Present from start</Button>
          ) : null}
        </>}
        headerActions={headerActions}
        viewControls={<>
          <Button
            size="small"
            onClick={() =>
              handleZoomAt(canvasRef.current, 100)
            }
          >
            100%
          </Button>
          <Button
            size="small"
            onClick={() => handleFitPageContent(canvasRef.current)}
          >
            Fit page
          </Button>
          <Button
            size="small"
            disabled={(continuity.selection ?? []).length === 0}
            onClick={() => handleFitSelection(canvasRef.current)}
          >
            Fit selection
          </Button>
          <Button
            size="small"
            aria-pressed={continuity.rulersVisible ?? false}
            onClick={toggleRulerVisibility}
          >
            Rulers
          </Button>
          <Button
            size="small"
            aria-pressed={continuity.grid.visible ?? false}
            onClick={toggleGridVisibility}
          >
            Grid
          </Button>
          <TextField
            size="small"
            type="number"
            label="Grid spacing"
            value={gridDraft}
            onChange={(event) => setGridDraft(event.currentTarget.value)}
            onBlur={(event) => handleGridIntervalChange(event)}
            inputProps={{
              min: 1,
              max: 100,
              "aria-label": "Grid spacing",
            }}
            sx={{ width: 88 }}
          />
          {selectedGuideId === null ? null : (
            <Button size="small" color="error" onClick={() => deleteGuide(selectedGuideId)}>
              Delete guide
            </Button>
          )}
        </>}
        editingActions={vectorLayerInEdit?.kind === "vector-path" ? (
            <>
              <Button
                size="small"
                disabled={selectedAnchorInEdit === null}
                onClick={() => {
                  if (selectedAnchorInEdit !== null) {
                    CanvasEditingController.handleDeleteAnchorClick(
                      vectorLayerInEdit.layerId,
                      selectedAnchorInEdit.subpathIndex +
                        ":" +
                        selectedAnchorInEdit.anchorIndex,
                    );
                  }
                }}
              >
                Delete anchor
              </Button>
              {vectorLayerInEdit.subpaths.map((subpath, subpathIndex) =>
                subpath.closed ? (
                  <Button
                    key={"open-subpath-" + subpathIndex}
                    size="small"
                    disabled={
                      selectedAnchorInEdit === null ||
                      selectedAnchorInEdit.subpathIndex !== subpathIndex
                    }
                    onClick={() => {
                      if (
                        selectedAnchorInEdit !== null &&
                        selectedAnchorInEdit.subpathIndex === subpathIndex
                      ) {
                        CanvasEditingController.handleOpenSubpathClick(
                          vectorLayerInEdit.layerId,
                          String(subpathIndex),
                          String(selectedAnchorInEdit.anchorIndex),
                        );
                      }
                    }}
                  >
                    Open subpath {subpathIndex + 1}
                  </Button>
                ) : (
                  <Button
                    key={"close-subpath-" + subpathIndex}
                    size="small"
                    onClick={() =>
                      CanvasEditingController.handleCloseSubpathClick(
                        vectorLayerInEdit.layerId,
                        String(subpathIndex),
                      )
                    }
                  >
                    Close subpath {subpathIndex + 1}
                  </Button>
                ),
              )}
            </>
        ) : null}
      />

      <EditorObjectContextMenu anchor={layerContextMenu} items={contextItems}
        onClose={() => setLayerContextMenu(null)} onShortcut={CanvasEditingController.handleEditorShortcut} />
      <FeedbackToastStack notices={editorNotices} />
      <Box sx={{ minHeight: 0, flex: 1, position: "relative" }}>
        <PanelGroup
          ref={panelGroupRef}
          direction="horizontal"
          onLayout={(sizes) =>
            handlePanelResize(
              sizes,
              rootRef.current?.getBoundingClientRect().width ?? 1440,
            )
          }
        >
          <Panel
            ref={leftPanelRef}
            defaultSize={expandedPanelSizes[0]}
            minSize={panelMinimumSizes.left}
            collapsible
            collapsedSize={0}
            onCollapse={() => setPanelCollapsed("left", true)}
            onExpand={() => setPanelCollapsed("left", false)}
          >
            <Box
              sx={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
                minHeight: 0,
                overflow: "hidden",
                bgcolor: "background.paper",
                borderRight: "1px solid",
                borderColor: "divider",
              }}
            >
              <Stack direction="row" alignItems="center" spacing={0.5} sx={{ p: 0.75, flexShrink: 0 }}>
                <Typography variant="subtitle2" sx={{ flex: 1 }}>Pages</Typography>
                <Tooltip title="Add page">
                  <Button aria-label="Add page" size="small" onClick={createPage}>
                    +
                  </Button>
                </Tooltip>
              </Stack>
              <Box sx={{ overflow: "auto", maxHeight: "35%", flexShrink: 0, px: 0.5 }}>
                {design.pages.map((page, index) => (
                  <Box
                    key={page.pageId}
                    data-page-row={page.pageId}
                    onDragOver={(event) => {
                      if (transientState.draggedPageId !== null) {
                        event.preventDefault();
                        previewPageReorder(page.pageId, event);
                      }
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const position =
                        transientState.pageInsertionPosition ?? index;
                      reorderPage(page.pageId, position);
                    }}
                    onDragEnd={() => cancelPageReorder()}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                      minHeight: 30,
                      pl: 0.5,
                      bgcolor:
                        activePageId === page.pageId
                          ? "action.selected"
                          : transient.pageInsertionPosition === index
                            ? "rgba(87,84,214,0.08)"
                            : "transparent",
                    }}
                  >
                    <InlinePageName
                      name={page.name} active={activePageId === page.pageId}
                      onActivate={() => switchPage(page.pageId)}
                      onCommit={(name) => renamePage(page.pageId, name)}
                      onDragStart={(event) => beginPageReorder(page.pageId, event)}
                      onCancelDrag={cancelPageReorder}
                    />
                    <IconButton
                      size="small"
                      aria-label={`Duplicate ${page.name}`}
                      onClick={() => duplicatePage(page.pageId)}
                    >
                      <EditorCommandIcon name="copy" />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={`Delete ${page.name}`}
                      onClick={() => requestPageDeletion(page.pageId)}
                    >
                      <EditorCommandIcon name="trash" />
                    </IconButton>
                  </Box>
                ))}
              </Box>
              <Divider />
              <Stack direction="row" alignItems="center" sx={{ px: 0.5, flexShrink: 0, borderBottom: "1px solid", borderColor: "divider" }}>
                <Tabs value={continuity.panels.leftView === "layers" ? "layers" : "assets"}
                  aria-label="Left panel" sx={{ flex: 1, minWidth: 0 }}
                  onChange={(_event, view: "layers" | "assets") =>
                    changeLeftPanelView(view === "layers" ? "layers" : lastAssetView)}>
                  <Tab value="layers" label="Layers" sx={{ minWidth: 72 }} />
                  <Tab value="assets" label="Assets" sx={{ minWidth: 72 }} />
                </Tabs>
                <Tooltip title="Hide layers panel">
                  <IconButton size="small" aria-label="Hide layers panel" onClick={() => setPanelCollapsed("left", true)}>
                    <EditorCommandIcon name="close" />
                  </IconButton>
                </Tooltip>
              </Stack>
              <Box
                ref={leftPanelContentsRef}
                sx={{ minHeight: 0, flex: 1, overflow: "auto" }}
                onScroll={() => {
                  if (
                    continuity.panels.leftView === "layers" &&
                    leftPanelContentsRef.current !== null
                  ) {
                    layerTreeScrollTopRef.current =
                      leftPanelContentsRef.current.scrollTop;
                  }
                }}
              >
                {continuity.panels.leftView !== "layers" ? (
                  <ImageAssetsPanel category={continuity.panels.leftView === "components" ? "components" : "images"}
                    onCategoryChange={(category) => changeLeftPanelView(category === "components" ? "components" : "assets")} />
                ) : activePageId === undefined ? null : (
                  <>
                  <LayerSearchControls value={layerFilter} onChange={setLayerFilter} matches={layerProjection.matches} />
                  <Box role="tree" aria-label="Layer hierarchy">
                    <VirtualRows items={layerProjection.rows} scrollRef={leftPanelContentsRef} getKey={layerRowKey}
                      activeKey={feedbackSelection[0]?.kind === "authored-layer" ? feedbackSelection[0].layerId
                        : feedbackSelection[0]?.kind === "component-descendant" ? `${feedbackSelection[0].instanceId}:${feedbackSelection[0].descendantId}` : undefined}
                      pinnedKeys={layerTreeHierarchyProposal?.draggedLayerIds.slice(0, 1)}
                      renderRow={(row) => row.instance === undefined ? renderTree(
                        design, activePageId, row.layer.parentLayerId, searchedExpandedIds, feedbackSelection,
                        layerTreeHierarchyProposal, selectLayerFromTree, toggleLayerVisibility, toggleLayerLock,
                        beginLayerRename, transient.renameLayerId, transient.renameDraft,
                        (value) => updateTransient({ renameDraft: value }), commitLayerRename, openLayerContextMenu,
                        row.depth, row.layer,
                      ) : renderComponentOccurrenceTree(design, row.instance, row.layer.parentLayerId!,
                        searchedExpandedIds, feedbackSelection, selectLayerFromTree, openLayerContextMenu, row.depth, row.layer)} />
                  </Box>
                  </>
                )}
              </Box>
              {selectedIds.length > 0 ? (
                <Stack
                  direction="row"
                  spacing={0.75}
                  sx={{ p: 0.75, flexWrap: "wrap", rowGap: 0.75 }}
                >
                  <Button size="small" onClick={createFrame}>
                    Frame
                  </Button>
                  {selectedLayer?.kind === "frame" && selectedLayer.containerRole !== "section" &&
                  selectedLayer.parentLayerId === null &&
                  !selectedLayer.locked ? (
                    <Button
                      size="small"
                      onClick={() => {
                        setComponentCreationTargetId(selectedLayer.layerId);
                        setComponentNameDraft(selectedLayer.name);
                        setFeedback(null);
                      }}
                    >
                      Create component
                    </Button>
                  ) : null}
                  {hierarchyControlAvailability.group ? (
                    <Button
                      size="small"
                      onClick={() => groupSelectedSiblings(selectedIds)}
                    >
                      Group
                    </Button>
                  ) : null}
                  {hierarchyControlAvailability.ungroup && selectedLayer !== undefined ? (
                    <Button
                      size="small"
                      onClick={() => ungroupSelectedGroup(selectedLayer.layerId)}
                    >
                      Ungroup
                    </Button>
                  ) : null}
                  {selectedIds.length >= 2 ? (
                    <Button size="small" onClick={() => createMask(selectedIds)}>
                      Mask
                    </Button>
                  ) : null}
                  {continuity.mode !== "prototype" ? (
                    <Button
                      size="small"
                      onClick={() => CanvasEditingController.wrapSelectedSiblings(continuity.selection ?? [])}
                    >
                      Wrap in auto layout
                    </Button>
                  ) : null}
                  {selectedLayer?.kind === "mask-group" ? (
                    <>
                      <Button size="small" onClick={() => enterChildEditContext(selectedLayer.layerId)}>
                        Edit mask
                      </Button>
                      <Button size="small" onClick={() => releaseMask(selectedLayer.layerId)}>
                        Release mask
                      </Button>
                    </>
                  ) : null}
                  {selectedLayer !== undefined ? (
                      <Button
                        size="small"
                        onClick={() => convertSelectionToVector(selectedIds)}
                      >
                        Vectorize
                      </Button>
                  ) : null}
                </Stack>
              ) : null}
              <Dialog
                open={componentCreationTargetId !== null}
                onClose={() => setComponentCreationTargetId(null)}
                fullWidth
                maxWidth="xs"
              >
                <Box
                  component="form"
                  onSubmit={(event) => {
                    if (componentCreationTargetId === null) {
                      event.preventDefault();
                      return;
                    }

                    CanvasEditingController.submitCreateComponentForm(
                      event,
                      componentCreationTargetId,
                      componentNameDraft,
                    );
                    const latest =
                      useDesignStore.getState().getOpenDesignDraftProjection();
                    if (
                      latest?.documentId === projection.documentId &&
                      findLayer(
                        latest.currentDesign,
                        componentCreationTargetId,
                      )?.kind === "component-definition"
                    ) {
                      setComponentCreationTargetId(null);
                      setComponentNameDraft("");
                    }
                  }}
                >
                  <DialogTitle>Create component definition</DialogTitle>
                  <DialogContent>
                    <TextField
                      autoFocus
                      required
                      fullWidth
                      margin="dense"
                      label="Component name"
                      value={componentNameDraft}
                      onChange={(event) =>
                        setComponentNameDraft(event.currentTarget.value)
                      }
                    />
                  </DialogContent>
                  <DialogActions>
                    <Button
                      onClick={() => setComponentCreationTargetId(null)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit">Create</Button>
                  </DialogActions>
                </Box>
              </Dialog>
            </Box>
          </Panel>

          <PanelResizeHandle
            style={{
              width: 5,
              cursor: "col-resize",
              background: "var(--df-border)",
            }}
          />

          <Panel minSize={panelMinimumSizes.canvas}>
            <Box
              sx={{
                position: "relative",
                width: "100%",
                height: "100%",
                minWidth: 0,
                minHeight: 0,
                overflow: "hidden",
                bgcolor: "var(--df-canvas-bg)",
              }}
              onDragOver={(event) => {
                if (
                  event.dataTransfer.types.includes("Files") ||
                  event.dataTransfer.types.includes(
                    "application/x-designflow-image-source",
                  )
                ) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                }
              }}
              onDrop={(event) =>
                handleCanvasDrop(event, queryClient, imageAssets)
              }
            >
              {continuity.rulersVisible ? (
                <>
                  <CanvasRuler axis="horizontal" ticks={rulerTicks}
                    onPointerDown={(event) => beginGuideCreation(event, "vertical", design, projection.documentId, canvasRef)} />
                  <CanvasRuler axis="vertical" ticks={verticalRulerTicks}
                    onPointerDown={(event) => beginGuideCreation(event, "horizontal", design, projection.documentId, canvasRef)} />
                  <Box
                    aria-hidden="true"
                    sx={{
                      position: "absolute",
                      zIndex: 3,
                      top: 0,
                      left: 0,
                      width: RULER_SIZE,
                      height: RULER_SIZE,
                      bgcolor: "background.paper",
                      borderRight: "1px solid",
                      borderBottom: "1px solid",
                      borderColor: "divider",
                      pointerEvents: "none",
                    }}
                  />
                </>
              ) : null}
              <svg
                ref={canvasRef}
                data-designflow-canvas="true"
                data-canvas-gesture={transient.gesture?.kind}
                role="application"
                tabIndex={0}
                aria-label={`Design canvas${activePage === undefined ? "" : ` — ${activePage.name}`}`}
                width="100%"
                height="100%"
                style={{
                  display: "block",
                  cursor: canvasCursor,
                  touchAction: "none",
                  userSelect: "none",
                }}
                onContextMenu={openCanvasContextMenu}
                onKeyDown={(event) => {
                  if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                    openCanvasContextMenu(event);
                    return;
                  }
                  if (event.target === event.currentTarget && !event.metaKey && !event.ctrlKey && !event.altKey) {
                    if (event.key.toLowerCase() === "t") {
                      event.preventDefault();
                      setActiveTool("text");
                    } else if (event.key.toLowerCase() === "s" && event.shiftKey) {
                      event.preventDefault(); setActiveTool("section");
                    } else if (event.key === "Enter" && toolState.activeTool === "select" && selectedLayer?.kind === "text") {
                      event.preventDefault();
                      beginTextEdit(selectedLayer);
                    }
                  }
                  if ((event.key === "Delete" || event.key === "Backspace") && selectedGuideId !== null && !fieldOwnsKeyboard(event)) {
                    event.preventDefault();
                    event.stopPropagation();
                    deleteGuide(selectedGuideId);
                  }
                }}
                onPointerDownCapture={(event) => {
                  if (!fieldOwnsKeyboard(event) && (event.button === 1 ||
                    (event.button === 0 && useEditorUiStore.getState().continuity.activeTool === "hand"))) {
                    event.stopPropagation();
                    onCanvasPointerDown(event, design, projection.documentId, canvasRef);
                  }
                }}
                onPointerDown={(event) =>
                  onCanvasPointerDown(
                    event,
                    design,
                    projection.documentId,
                    canvasRef,
                  )
                }
                onPointerMove={(event) => onCanvasPointerMove(event, canvasRef)}
                onPointerLeave={() => { if (transientState.gesture === null) useEditorUiStore.setState({ hover: null }); }}
                onPointerUp={(event) => {
                  const canvas = event.currentTarget;
                  commitGesture(event, canvas);
                  if (transientState.gesture === null) {
                    const target = canvas.ownerDocument.elementFromPoint(event.clientX, event.clientY);
                    updateCanvasHover(canvas.contains(target) ? target : null);
                  }
                }}
                onPointerCancel={(event) => cancelGesture(event)}
                onLostPointerCapture={(event) => {
                  if (transientState.gesture?.pointerId === event.pointerId) {
                    cancelGesture(event);
                  }
                }}
                onClick={handleCanvasClick}
                onDoubleClick={handleCanvasDoubleClick}
              >
                <defs>
                  {grid.visible ? (
                    <pattern
                      id="designflow-grid"
                      width={grid.spacing}
                      height={grid.spacing}
                      patternUnits="userSpaceOnUse"
                      patternTransform={`scale(${grid.zoomPercent / 100})`}
                    >
                      <path
                        d={`M ${grid.spacing} 0 L 0 0 0 ${grid.spacing}`}
                        fill="none"
                        stroke="#cbd0d8"
                        strokeWidth={0.6}
                      />
                    </pattern>
                  ) : null}
                </defs>
                {grid.visible ? (
                  <rect
                    width="100%"
                    height="100%"
                    fill="url(#designflow-grid)"
                    pointerEvents="none"
                  />
                ) : null}
                {currentView === undefined ? null : (
                  <g
                    transform={`translate(${viewportSize.width / 2} ${viewportSize.height / 2}) scale(${currentView.zoomPercent / 100}) translate(${-currentView.center.x} ${-currentView.center.y})`}
                  >
                    {activePageId === undefined ? null : <AuthoredCanvasScene design={canvasDesign} pageId={activePageId}
                      images={imageUrls} textRules={textRules} geometry={geometryAdapter} view={currentView} viewport={viewportSize}
                      crop={transient.cropProposal} textEdit={transient.textEdit} />}
                    {selectedLayer === undefined ? null : (() => {
                      const parent = selectedLayer.parentLayerId === null
                        ? undefined
                        : findLayer(design, selectedLayer.parentLayerId);
                      const isMaskBoundary = parent?.kind === "mask-group" &&
                        parent.layerId === maskChildEditContext &&
                        parent.boundaryLayerId === selectedLayer.layerId;
                      const isBooleanOperand = parent?.kind === "boolean" &&
                        transient.selectedBooleanOperandId === selectedLayer.layerId;
                      if (!isMaskBoundary && !isBooleanOperand) {
                        return null;
                      }
                      const matrix = worldMatrix(design, parent.layerId);
                      const pixel = 100 / currentView.zoomPercent;
                      return (
                        <g
                          data-layer-id={selectedLayer.layerId}
                          data-boolean-operand-id={isBooleanOperand ? selectedLayer.layerId : undefined}
                          aria-label={isMaskBoundary ? "Mask boundary" : `Move Boolean operand ${selectedLayer.name}`}
                          fill="none"
                          stroke={isMaskBoundary ? "var(--df-accent, #4f46c4)" : "#8b5cf6"}
                          strokeWidth={2 * pixel}
                          strokeDasharray={`${4 * pixel} ${3 * pixel}`}
                          pointerEvents="stroke"
                          transform={`matrix(${matrix.a} ${matrix.b} ${matrix.c} ${matrix.d} ${matrix.e} ${matrix.f})`}
                        >
                          {closedShapeElement(selectedLayer, textRules, design)}
                        </g>
                      );
                    })()}
                    {transient.cropEdit === null || transient.cropProposal === null ? null : (() => {
                      const layer = findLayer(design, transient.cropEdit.layerId);
                      if (layer?.kind !== "image" || layer.pageId !== activePageId) {
                        return null;
                      }
                      const matrix = worldMatrix(design, layer.layerId);
                      return (
                        <g
                          transform={`matrix(${matrix.a} ${matrix.b} ${matrix.c} ${matrix.d} ${matrix.e} ${matrix.f})`}
                          pointerEvents="none"
                        >
                          {createSvgLayerContent(
                            { ...layer, cropSourceOffset: transient.cropProposal },
                            imageUrls, textRules, "", true,
                          )}
                        </g>
                      );
                    })()}
                    {componentPlacementProposal === undefined ||
                    componentPlacementProposal.pageId !== activePageId ||
                    componentPlacementResolution?.valid !== true ||
                    componentPlacementResolution.preview === undefined
                      ? null
                      : (() => {
                          const preview = componentPlacementResolution.preview;
                          const instance = findLayer(
                            preview.design,
                            preview.instanceId,
                          );
                          if (instance === undefined) {
                            return null;
                          }
                          const parentTransform =
                            componentPlacementProposal.parentLayerId === null
                              ? identityTransform()
                              : worldMatrix(
                                  preview.design,
                                  componentPlacementProposal.parentLayerId,
                                );
                          return (
                            <g
                              key={`component-placement:${preview.instanceId}`}
                              data-component-placement-instance={preview.instanceId}
                              transform={`matrix(${parentTransform.a} ${parentTransform.b} ${parentTransform.c} ${parentTransform.d} ${parentTransform.e} ${parentTransform.f})`}
                              pointerEvents="none"
                              opacity={0.65}
                            >
                              {createSvgLayer(
                                instance,
                                preview.design,
                                imageUrls,
                                textRules,
                                geometryAdapter,
                                rootInstancePath,
                                undefined,
                                booleanOperandIds,
                              )}
                            </g>
                          );
                        })()}
                  </g>
                )}
                {toolState.activeTool === "select" && prototypeConnectorSource !== undefined &&
                prototypeConnectorPoint !== undefined ? (
                  <g
                    data-prototype-connector={prototypeConnectorSource.layerId}
                  >
                    <line
                      x1={prototypeConnectorPoint.x - 8}
                      y1={prototypeConnectorPoint.y}
                      x2={prototypeConnectorPoint.x}
                      y2={prototypeConnectorPoint.y}
                      stroke="var(--df-accent, #4f46c4)"
                      strokeWidth={2}
                      pointerEvents="none"
                    />
                    <circle
                      data-prototype-connector-handle={
                        prototypeConnectorSource.layerId
                      }
                      role="button"
                      tabIndex={0}
                      aria-label={`Create a prototype connection from ${prototypeConnectorSource.name}`}
                      cx={prototypeConnectorPoint.x}
                      cy={prototypeConnectorPoint.y}
                      r={9}
                      fill="#fff"
                      stroke="var(--df-accent, #4f46c4)"
                      strokeWidth={2}
                      style={{ cursor: "crosshair" }}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.stopPropagation();
                        event.preventDefault();
                        CanvasEditingController.startPrototypeConnectionGesture(
                          event,
                          prototypeConnectorSource.layerId,
                        );
                      }}
                    />
                    <text
                      x={prototypeConnectorPoint.x}
                      y={prototypeConnectorPoint.y + 4}
                      textAnchor="middle"
                      fill="var(--df-accent, #4f46c4)"
                      fontSize={12}
                      fontWeight={700}
                      pointerEvents="none"
                    >
                      +
                    </text>
                  </g>
                ) : null}
                {currentView === undefined || activePageId === undefined ? null : (
                  <CanvasLayerLabels design={canvasDesign} pageId={activePageId} view={currentView} viewport={viewportSize}
                    selectedIds={selectedIds} interactive={toolState.activeTool === "select"}
                    selectLayer={(layerId) => {
                      if (finishTextEdit()) setSelection([{ kind: "authored-layer", layerId }]);
                    }} />
                )}
                {currentView === undefined ? null : (
                  <CanvasObjectFeedback design={canvasDesign} selection={feedbackSelection}
                    hover={toolState.activeTool === "select" ? hover : null} view={currentView} viewport={viewportSize} proposal={gesturePreviewProposal}
                    gradientEditLayerId={gradientEditLayerId}
                    transformEnabled={toolState.activeTool === "select" && continuity.mode !== "prototype" &&
                      vectorEditTarget === null && transient.cropEdit === null && transient.textEdit === null && transient.gesture?.kind !== "marquee"} />
                )}
                {prototypeStartFrame !== undefined &&
                prototypeStartFrameMarker !== undefined ? (
                  <g
                    data-prototype-start-frame-marker={
                      prototypeStartFrame.layerId
                    }
                    pointerEvents="none"
                  >
                    <title>Prototype start frame</title>
                    <rect
                      x={prototypeStartFrameMarker.x + 6}
                      y={prototypeStartFrameMarker.y + 6}
                      width={42}
                      height={18}
                      rx={3}
                      fill="#d89b00"
                    />
                    <text
                      x={prototypeStartFrameMarker.x + 27}
                      y={prototypeStartFrameMarker.y + 19}
                      textAnchor="middle"
                      fill="#fff"
                      fontSize={10}
                      fontWeight={700}
                    >
                      Start
                    </text>
                  </g>
                ) : null}
                {vectorEditTarget === null || toolState.activeTool !== "select"
                  ? null
                  : (() => {
                      const vector = findLayer(design, vectorEditTarget);
                      if (vector === undefined || vector.kind !== "vector-path") {
                        return null;
                      }
                      const matrix = worldMatrix(design, vector.layerId);
                      const screenWorld = (world: DesignPoint): DesignPoint => {
                        const scale = (currentView?.zoomPercent ?? 100) / 100;
                        return {
                          x:
                            viewportSize.width / 2 +
                            (world.x - (currentView?.center.x ?? 0)) * scale,
                          y:
                            viewportSize.height / 2 +
                            (world.y - (currentView?.center.y ?? 0)) * scale,
                        };
                      };
                      const screen = (local: DesignPoint): DesignPoint =>
                        screenWorld(transformPoint(matrix, local));
                      const scale = (currentView?.zoomPercent ?? 100) / 100;
                      const screenSubpaths = transformVectorSubpaths(
                        vector.subpaths,
                        matrix,
                      ).map((subpath) => ({
                        ...subpath,
                        anchors: subpath.anchors.map((anchor) => ({
                          ...anchor,
                          point: screenWorld(anchor.point),
                          incomingHandle:
                            anchor.incomingHandle === null
                              ? null
                              : {
                                  x: anchor.incomingHandle.x * scale,
                                  y: anchor.incomingHandle.y * scale,
                                },
                          outgoingHandle:
                            anchor.outgoingHandle === null
                              ? null
                              : {
                                  x: anchor.outgoingHandle.x * scale,
                                  y: anchor.outgoingHandle.y * scale,
                                },
                        })),
                      }));
                      let globalSegmentIndex = 0;
                      const activeSegmentHover =
                        hoveredVectorSegment?.vectorId === vector.layerId
                          ? hoveredVectorSegment
                          : null;
                      const insertPosition =
                        activeSegmentHover === null
                          ? undefined
                          : screenWorld(activeSegmentHover.canvasPosition);

                      return (
                        <g data-vector-edit-handles={vector.layerId}>
                          {screenSubpaths.flatMap((subpath, subpathIndex) => {
                            const segmentCount = subpath.closed
                              ? subpath.anchors.length
                              : Math.max(0, subpath.anchors.length - 1);
                            return Array.from(
                              { length: segmentCount },
                              (_, localSegmentIndex) => {
                                const segmentIndex = globalSegmentIndex++;
                                const start = subpath.anchors[localSegmentIndex];
                                const end = subpath.anchors[
                                  (localSegmentIndex + 1) % subpath.anchors.length
                                ];
                                if (start === undefined || end === undefined) {
                                  return null;
                                }
                                const d = pathSegmentData(start, end);
                                const isHovered =
                                  activeSegmentHover?.segmentId ===
                                  String(segmentIndex);
                                return (
                                  <React.Fragment
                                    key={`segment:${subpathIndex}:${localSegmentIndex}`}
                                  >
                                    {isHovered ? (
                                      <path
                                        d={d}
                                        fill="none"
                                        stroke="var(--df-accent, #4f46c4)"
                                        strokeWidth={2}
                                        pointerEvents="none"
                                      />
                                    ) : null}
                                    <path
                                      d={d}
                                      data-vector-edit-segment="true"
                                      data-vector-edit-layer-id={vector.layerId}
                                      data-vector-edit-segment-index={segmentIndex}
                                      data-layer-id={vector.layerId}
                                      fill="none"
                                      stroke="transparent"
                                      strokeWidth={12}
                                      pointerEvents="stroke"
                                      style={{ cursor: "copy" }}
                                    />
                                  </React.Fragment>
                                );
                              },
                            );
                          })}
                          {vector.subpaths.flatMap((subpath, subpathIndex) =>
                            subpath.anchors.flatMap((anchor, anchorIndex) => {
                              const point = screen(anchor.point);
                              const isSelectedAnchor = selectedVectorAnchors.some((selection) =>
                                selection.vectorId === vector.layerId &&
                                selection.subpathIndex === subpathIndex &&
                                selection.anchorIndex === anchorIndex,
                              );
                              const handleTargets = [
                                ["incomingHandle", anchor.incomingHandle],
                                ["outgoingHandle", anchor.outgoingHandle],
                              ] as const;
                              const handles = handleTargets.flatMap(
                                ([part, handle]) => {
                                  if (handle === null) {
                                    return [];
                                  }
                                  const handlePoint = screen({
                                    x: anchor.point.x + handle.x,
                                    y: anchor.point.y + handle.y,
                                  });
                                  return [
                                    <g
                                      key={`${subpathIndex}:${anchorIndex}:${part}`}
                                    >
                                      <line
                                        x1={point.x}
                                        y1={point.y}
                                        x2={handlePoint.x}
                                        y2={handlePoint.y}
                                        stroke="var(--df-accent, #4f46c4)"
                                        pointerEvents="none"
                                      />
                                      <circle
                                        data-vector-edit-anchor="true"
                                        data-vector-edit-layer-id={vector.layerId}
                                        data-vector-edit-subpath-index={subpathIndex}
                                        data-vector-edit-anchor-index={anchorIndex}
                                        data-vector-edit-part={part}
                                        data-layer-id={vector.layerId}
                                        aria-label={`${part === "incomingHandle" ? "Incoming" : "Outgoing"} curve handle`}
                                        cx={handlePoint.x}
                                        cy={handlePoint.y}
                                        r={3.5}
                                        fill="#fff"
                                        stroke="var(--df-accent, #4f46c4)"
                                        strokeWidth={1.25}
                                        style={{ cursor: vectorAnchorCursor }}
                                        pointerEvents="all"
                                      />
                                    </g>,
                                  ];
                                },
                              );
                              return [
                                ...handles,
                                <circle
                                  key={`${subpathIndex}:${anchorIndex}:point`}
                                  data-vector-edit-anchor="true"
                                  data-vector-edit-layer-id={vector.layerId}
                                  data-vector-edit-subpath-index={subpathIndex}
                                  data-vector-edit-anchor-index={anchorIndex}
                                  data-vector-edit-part="point"
                                  data-layer-id={vector.layerId}
                                  role="button"
                                  tabIndex={0}
                                  aria-pressed={isSelectedAnchor}
                                  aria-label={"Anchor " + (anchorIndex + 1) + " on subpath " + (subpathIndex + 1)}
                                  cx={point.x}
                                  cy={point.y}
                                  r={4.5}
                                  fill={isSelectedAnchor ? "var(--df-accent, #4f46c4)" : "#fff"}
                                  stroke="var(--df-accent, #4f46c4)"
                                  strokeWidth={1.5}
                                  style={{ cursor: vectorAnchorCursor }}
                                  pointerEvents="all"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      selectVectorAnchorInEditContext(
                                        vector.layerId,
                                        subpathIndex,
                                        anchorIndex,
                                        event.shiftKey,
                                      );
                                    }
                                  }}
                                />,
                              ];
                            }),
                          )}
                          {activeSegmentHover === null || insertPosition === undefined ? null : (
                            <g
                              data-vector-edit-insert-anchor="true"
                              data-vector-edit-layer-id={vector.layerId}
                              data-layer-id={vector.layerId}
                              style={{ cursor: "copy" }}
                              role="button"
                              aria-label="Insert anchor on hovered segment"
                              tabIndex={0}
                              onKeyDown={(event) => {
                                if (
                                  event.key === "Enter" ||
                                  event.key === " "
                                ) {
                                  event.preventDefault();
                                  insertAnchorOnHoveredSegment(
                                    vector.layerId,
                                    activeSegmentHover.segmentId,
                                  );
                                  useEditorUiStore
                                    .getState()
                                    .setHoveredVectorSegment(null);
                                }
                              }}
                            >
                              <circle
                                cx={insertPosition.x}
                                cy={insertPosition.y}
                                r={8}
                                fill="var(--df-accent, #4f46c4)"
                                stroke="#fff"
                                strokeWidth={1.5}
                                pointerEvents="all"
                              />
                              <text
                                x={insertPosition.x}
                                y={insertPosition.y + 4}
                                textAnchor="middle"
                                fill="#fff"
                                fontSize={11}
                                fontWeight={700}
                                pointerEvents="none"
                              >
                                +
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })()}
                {activePage?.guides.map((guide) => {
                  const viewScale = (currentView?.zoomPercent ?? 100) / 100;
                  const halfWidth = viewportSize.width / (2 * viewScale) + 1;
                  const halfHeight = viewportSize.height / (2 * viewScale) + 1;
                  const guideGesture = transient.gesture;
                  const previewGuide =
                    guideGesture?.kind === "guide" &&
                    guideGesture.pageId === activePage.pageId &&
                    guideGesture.guideId === guide.guideId
                      ? gesturePreviewProposal?.guide
                      : undefined;
                  const coordinate = previewGuide?.coordinate ?? guide.coordinate;
                  const isSelected =
                    transient.selectedGuide?.documentId === projection.documentId &&
                    transient.selectedGuide.pageId === activePage.pageId &&
                    transient.selectedGuide.guideId === guide.guideId;

                  return (
                    <line
                      key={guide.guideId}
                      data-page-guide-id={guide.guideId}
                      aria-label={`${guide.orientation} guide at ${coordinate}`}
                      x1={
                        guide.orientation === "vertical"
                          ? coordinate
                          : (currentView?.center.x ?? 0) - halfWidth
                      }
                      x2={
                        guide.orientation === "vertical"
                          ? coordinate
                          : (currentView?.center.x ?? 0) + halfWidth
                      }
                      y1={
                        guide.orientation === "horizontal"
                          ? coordinate
                          : (currentView?.center.y ?? 0) - halfHeight
                      }
                      y2={
                        guide.orientation === "horizontal"
                          ? coordinate
                          : (currentView?.center.y ?? 0) + halfHeight
                      }
                      stroke={isSelected ? "#dd4c4c" : "var(--df-accent, #4f46c4)"}
                      strokeWidth={isSelected ? 1.5 : 1}
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                  );
                })}
              </svg>
              <CanvasGesturePreviewFrame onFeedbackChange={setGestureNotice} />
              <EditorToolDock
                activeTool={toolState.activeTool}
                onActivateTool={setActiveTool}
                renderToolIcon={(tool) => <DrawingToolGlyph tool={tool} />}
                framePresets={
                  toolState.activeTool === "frame" ? (
                    <Stack direction="row" spacing={0.25} role="group" aria-label="Frame presets">
                      {FRAME_PRESETS.map((preset) => (
                        <Tooltip key={preset.name} title={`${preset.width} × ${preset.height}`}>
                          <Button
                            size="small"
                            aria-label={`Create ${preset.name} frame`}
                            onClick={() => insertFramePreset(preset, canvasRef.current)}
                          >
                            {preset.name}
                          </Button>
                        </Tooltip>
                      ))}
                    </Stack>
                  ) : null
                }
                contextualControls={
                  ((selectedLayer?.kind === "vector-path" && vectorLayerInEdit === undefined && toolState.activeTool === "select") ||
                    (vectorLayerInEdit?.kind === "vector-path" && toolState.activeTool !== "pen") ||
                    (toolState.activeTool === "pen" && penPathProposal !== null) || maskChildEditContext !== null)
                    ? <>
                        {selectedLayer?.kind === "vector-path" && vectorLayerInEdit === undefined &&
                        toolState.activeTool === "select" ? (
                          <Button
                            size="small"
                            disabled={selectedLayer.locked}
                            onClick={() => handleSelectedVectorDoubleClick(selectedLayer.layerId)}
                          >
                            Edit vector
                          </Button>
                        ) : null}
                        {vectorLayerInEdit?.kind === "vector-path" && toolState.activeTool !== "pen" ? (
                          <Button
                            size="small"
                            onClick={() => {
                              useEditorUiStore.getState().setPenPathProposal({
                                pageId: vectorLayerInEdit.pageId,
                                targetVectorId: vectorLayerInEdit.layerId,
                                anchors: [],
                                pointerPosition: null,
                                closed: false,
                              });
                              setActiveTool("pen");
                            }}
                          >
                            Add subpath
                          </Button>
                        ) : null}
                        {vectorLayerInEdit?.kind === "vector-path" && toolState.activeTool !== "pen" ? (
                          <Button size="small" onClick={leaveVectorEditMode}>Finish editing vector</Button>
                        ) : null}
                        {toolState.activeTool === "pen" && penPathProposal !== null ? (
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => CanvasEditingController.finishPenPath()}
                          >
                            Finish path
                          </Button>
                        ) : null}
                        {maskChildEditContext !== null ? (
                          <Button size="small" onClick={leaveChildEditContext}>
                            Back to mask
                          </Button>
                        ) : null}
                      </> : null
                }
              />
            </Box>
          </Panel>

          <PanelResizeHandle
            style={{
              width: 5,
              cursor: "col-resize",
              background: "var(--df-border)",
            }}
          />

          <Panel
            ref={rightPanelRef}
            defaultSize={expandedPanelSizes[2]}
            minSize={panelMinimumSizes.right}
            collapsible
            collapsedSize={0}
            onCollapse={() => setPanelCollapsed("right", true)}
            onExpand={() => setPanelCollapsed("right", false)}
          >
            <Box
              sx={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
                minHeight: 0,
                overflow: "hidden",
                bgcolor: "background.paper",
                borderLeft: "1px solid",
                borderColor: "divider",
              }}
            >
              <Stack direction="row" alignItems="center" sx={{ px: 0.75, borderBottom: "1px solid", borderColor: "divider" }}>
                <Tabs value={continuity.mode === "prototype" ? "prototype" : "design"}
                  aria-label="Inspector mode" sx={{ flex: 1, minHeight: 32 }}
                  onChange={(_event, mode: "design" | "prototype") => {
                    if (mode === "prototype") {
                      new PrototypeConfigurationProcessor().enterPrototypeMode();
                    } else {
                      writeContinuity({ mode: "design" });
                      useEditorUiStore.getState().setPrototypeConnectionProposal(null);
                    }
                  }}>
                  <Tab label="Design" value="design" sx={{ minWidth: 80, minHeight: 32, px: 1 }} />
                  <Tab label="Prototype" value="prototype" sx={{ minWidth: 90, minHeight: 32, px: 1 }} />
                </Tabs>
                <Button size="small" onClick={() => setPanelCollapsed("right", true)}>Hide</Button>
              </Stack>
              <Box sx={{ minHeight: 0, flex: 1, overflow: "auto" }}>
                <DesignInspector
                  onFeedbackChange={setInspectorNotice}
                  textRangeStyle={transientState.textEdit?.textRuns?.find((run) => {
                    const start = transientState.textEdit?.range?.start;
                    return start !== undefined && start >= run.start && start < run.end;
                  })?.style}
                  onFormatSelectedText={(layerId, style: Partial<TextLayerStyle>) => {
                    const edit = transientState.textEdit;
                    if (edit?.layerId !== layerId || edit.instanceTarget !== undefined || !edit.range || edit.range.start === edit.range.end) return false;
                    const { start, end } = edit.range;
                    updateTransient({ textEdit: { ...edit, textRuns: applyTextRangeStyle(edit.textRuns ?? [], start, end, style) } });
                    return true;
                  }}
                  onExportPage={onExportPage}
                  onAddAutoLayout={() => CanvasEditingController.addAutoLayout(continuity.selection ?? [])}
                  booleanControls={selectedIds.length >= 2 || selectedLayer?.kind === "boolean" ? <>
          {selectedIds.length < 2 ? null : (["union", "subtract", "intersect", "exclude"] as const).map(
            (operation) => (
              <Button
                key={operation}
                size="small"
                onClick={() => createBooleanObject(selectedIds, operation)}
                disabled={selectedIds.length < 2}
              >
                {operation[0]!.toUpperCase() + operation.slice(1)}
              </Button>
            ),
          )}
          {selectedLayer?.kind === "boolean" ? (
            <>
              <Button
                size="small"
                onClick={() => releaseBooleanObject(selectedLayer.layerId)}
              >
                Release
              </Button>
              <Button
                size="small"
                onClick={() => flattenBoolean(selectedLayer.layerId)}
              >
                Flatten
              </Button>
            </>
          ) : null}
                  </> : null}
                  alignmentControls={selectedIds.length > 0 ? (
                    <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap" }}
                      role="group" aria-label="Alignment and distribution">
                      {([
                        ["Align left", "align", "left", "left"],
                        ["Align horizontal centers", "align", "center", "horizontal"],
                        ["Align right", "align", "right", "right"],
                        ["Align top", "align", "top", "top"],
                        ["Align vertical centers", "align", "middle", "vertical"],
                        ["Align bottom", "align", "bottom", "bottom"],
                        ["Distribute horizontally", "distribute", "horizontal", "distribute"],
                        ["Distribute vertically", "distribute", "vertical", "distributeVertical"],
                      ] as const).map(([label, kind, direction, icon]) => {
                        const disabled = !hierarchyControlAvailability[kind];
                        const reason = kind === "align"
                          ? "Select at least two unlocked, freely positioned siblings."
                          : "Select at least three unlocked, freely positioned siblings.";
                        return (
                          <Tooltip key={label} title={disabled ? `${label}. ${reason}` : label}>
                            <span>
                              <IconButton
                                size="small"
                                aria-label={label}
                                disabled={disabled}
                                onClick={() => distributeOrAlign(kind, direction)}
                                sx={{ width: 26, height: 26, borderRadius: 1 }}
                              >
                                <EditorCommandIcon name={icon} />
                              </IconButton>
                            </span>
                          </Tooltip>
                        );
                      })}
                    </Stack>
                  ) : null}
                  imagePreviews={imageUrls}
                  onLocatePrototypeDestination={
                    CanvasEditingController.locatePrototypeDestination
                  }
                  onEnterCropMode={CanvasEditingController.enterCropMode}
                  onFinishCropEdit={CanvasEditingController.finishCropEdit}
                  onNavigateToMainComponent={(instanceId) => navigateToMainComponent(instanceId, canvasRef.current)}
                />
              </Box>
            </Box>
          </Panel>
        </PanelGroup>
        {([
          ["left", continuity.panels.leftOpen, "Layers"],
          ["right", continuity.panels.rightOpen, "Properties"],
        ] as const).map(([side, open, label]) => open ? null : (
          <Button key={side} size="small" variant="contained"
            aria-label={`Reopen ${label.toLowerCase()} panel`} onClick={() => reopenPanel(side)}
            sx={{ position: "absolute", zIndex: 3, top: 8, [side]: 8, width: 88, height: 28 }}>
            {label}
          </Button>
        ))}
      </Box>

      {activePage !== undefined ? (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{
            position: "absolute",
            left: "50%",
            bottom: 4,
            transform: "translateX(-50%)",
            pointerEvents: "none",
          }}
        >
          {activePage.name}
        </Typography>
      ) : null}

      <Dialog
        open={pageDeletionId !== null}
        onClose={cancelPageDeletion}
      >
        <DialogTitle>Delete page?</DialogTitle>
        <DialogContent>
          <Typography>
            {pageToDelete === undefined
              ? "The selected page is unavailable."
              : `Delete “${pageToDelete.name}” and its contents?`}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={cancelPageDeletion}>Cancel</Button>
          <Button
            color="error"
            disabled={pageToDelete === undefined}
            onClick={() => {
              if (pageDeletionId !== null) {
                onDeletePageConfirmed(pageDeletionId);
              }
            }}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={
          navigationChoiceOpen &&
          designDocumentSnapshot.navigationConfirmationOpen &&
          blocker.state === "blocked"
        }
        onClose={() => void chooseNavigation("cancel")}
      >
        <DialogTitle>Unsaved changes</DialogTitle>
        <DialogContent>
          <Typography>
            Save your committed design edits before leaving, discard them, or stay in the editor.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => void chooseNavigation("cancel")}>Cancel</Button>
          <Button onClick={() => void chooseNavigation("discard")}>Discard</Button>
          <Button
            variant="contained"
            onClick={() => void chooseNavigation("save")}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={
          backNavigationOpen &&
          designDocumentSnapshot.navigationConfirmationOpen
        }
        onClose={() => void chooseBackNavigation("cancel")}
      >
        <DialogTitle>Unsaved changes</DialogTitle>
        <DialogContent>
          <Typography>
            The current design has unsaved edits. Choose Save, Discard, or Cancel before returning to Documents.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => void chooseBackNavigation("cancel")}>
            Cancel
          </Button>
          <Button
            onClick={() => void chooseBackNavigation("discard")}
          >
            Discard
          </Button>
          <Button
            onClick={() => void chooseBackNavigation("save")}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={
          designDocumentSnapshot.reloadConfirmationOpen &&
          designDocumentSnapshot.saveOperation.state === "conflicted" &&
          designDocumentSnapshot.saveOperation.documentId === projection.documentId
        }
        onClose={() => designDocument.cancelReloadIntent()}
      >
        <DialogTitle>Reload newer saved version?</DialogTitle>
        <DialogContent>
          <Typography>
            Reloading replaces the unsaved edits in this document with the newer saved revision. Your edits remain open if you cancel or the revision cannot be loaded.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => designDocument.cancelReloadIntent()}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void designDocument.confirmConflictReload()}
          >
            Reload newer version
          </Button>
        </DialogActions>
      </Dialog>

      {/*: Pointer proposals are transient; terminal pointer-up is the only authored gesture commit.*/}
      {/*: zundo actions restore authored snapshots; editor continuity remains in useEditorUiStore.*/}
      {/*: Canvas and tree selection share EditorLayerSelectionReference values.*/}
      {/*: Hierarchy and geometry proposals are applied only after validation.*/}
      {/*: Tool and view changes are editor UI state, not authored history.*/}
      {/*: Non-responsive nudges are proposed from the selected layer and committed as one local draft edit.*/}
      {/*: Text drafts use SharedTextLayoutRules and remain outside authored state until commit.*/}
      {/*: Image composition is added only after source association and placement validation.*/}
      {/*: Crop preview is transient and changes only cropSourceOffset on explicit completion.*/}
      {/*: Save remains owned by DesignDocumentInterface.*/}
      {/*: Present captures the current committed draft and editor launch context without saving.*/}
      {/*: Prototype source, mode, connector, and destination navigation use PrototypeConfigurationProcessor.*/}
      {/*: Component asset choices use stable identities and remain provisional until placement.*/}
      {/*: Panel and local-control changes preserve editor UI state.*/}
      {/*: Page operations delegate to DocumentPageManagementProcessor.*/}
      {/*: Wrapping delegates complete sibling resolution to ResponsiveLayoutProcessor.*/}
      {/*: Router navigation and placement cancellation do not commit transient gestures.*/}
      {/*: This workspace reads the shared design draft and transient continuity projections.*/}
    </Box>
    </ThemeProvider>
  );
}

const canvasControllerActions = {
  beginLayerRename,
  beginPageReorder,
  cancelPageDeletion,
  cancelPageReorder,
  changeBooleanOperation,
  commitLayerRename,
  createBooleanObject,
  createMask,
  createPage,
  deleteGuide,
  deletePage,
  deleteSelectedAnchor,
  duplicatePage,
  enterChildEditContext,
  enterContainerContents,
  enterCropMode,
  finishCropEdit,
  flattenBoolean,
  handleEscape,
  handleCanvasDoubleClick,
  handleFitPageContent,
  handleFitSelection,
  handleGridIntervalChange,
  handleReadyImageAssetDrop,
  handleSelectedVectorDoubleClick,
  handlePanelResize,
  insertAnchorOnHoveredSegment,
  locatePrototypeDestination,
  navigateToMainComponent,
  onLayerDrop,
  previewPageReorder,
  redo,
  releaseBooleanObject,
  releaseMask,
  renamePage,
  renderToolState,
  reopenPanel,
  reorderPage,
  requestPageDeletion,
  selectLayer,
  setHoveredLayer,
  setLeftPanelView,
  setPanelCollapsed,
  setSelectedAnchorType,
  startPrototypeConnectionGesture,
  submitCreateComponentForm,
  switchPage,
  toggleContextualControl,
  toggleGridVisibility,
  toggleRulerVisibility,
  undo,
  ungroupSelectedGroup,
  validateTextDraft,
  convertSelectionToVector,
  commitMoveGesture,
  cancelPlacementGesture,
};

// Preserve the typed static facade consumed by the shell and editor integrations.
// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace CanvasEditingController {
  // eslint-disable-next-line prefer-const
  export let selected_snap_candidate: SnapPreviewCandidate | null = null;

  export function set_pending_component_variant(
    family_id: string,
    member_id: string,
  ): void {
    setPendingComponentVariant(family_id, member_id);
  }

  export function initialize_editor_context(context: unknown): void {
    if (!isRecord(context)) {
      throw new TypeError("Editor context must be an object.");
    }

    const activePageId = context.activePageId;
    const selection = context.selection;
    const view = context.view;

    if (
      typeof activePageId !== "string" ||
      !Array.isArray(selection) ||
      !isRecord(view) ||
      typeof view.zoomPercent !== "number" ||
      !isRecord(view.center) ||
      typeof view.center.x !== "number" ||
      typeof view.center.y !== "number"
    ) {
      throw new TypeError("Editor context does not match the declared projection.");
    }

    writeContinuity({
      activePageId: activePageId as AuthoredDesignPageIdentity,
      selection: selection as EditorLayerSelectionReference[],
      activeTool: "select",
      mode: "design" as EditorDesignMode,
      view: {
        center: { x: view.center.x, y: view.center.y },
        zoomPercent: view.zoomPercent,
      },
    });
  }

  export function activateTool(tool: CanvasDrawingTool): void {
    setActiveTool(tool);
  }

  export function undo(): void {
    canvasControllerActions.undo();
  }

  export function redo(): void {
    canvasControllerActions.redo();
  }

  export function handleBackToDocumentsClick(): void {
    new DesignDocumentInterface().handleBackToDocuments();
  }

  export function handleReadyImageAssetDrop(
    event: React.DragEvent<HTMLElement>,
  ): void {
    canvasControllerActions.handleReadyImageAssetDrop(event);
  }

  export function commitImageComposition(
    sourceId: ImageSourceIdentity,
    placement: {
      documentId: AuthoredDocumentIdentity;
      pageId: AuthoredDesignPageIdentity;
      position: DesignPoint;
      parentLayerId?: AuthoredDesignLayerIdentity;
      insertionIndex?: number;
    },
  ): Promise<void> {
    return placeImage(sourceId, placement);
  }

  export function enterCropMode(layerId: AuthoredDesignLayerIdentity): void {
    canvasControllerActions.enterCropMode(layerId);
  }

  export function finishCropEdit(): void {
    canvasControllerActions.finishCropEdit();
  }

  export function handleEscape(event: KeyboardEvent): void {
    canvasControllerActions.handleEscape(event);
  }

  export function setSelectionReferences(
    selection: EditorLayerSelectionReference[],
  ): void {
    setSelection(selection);
  }

  export function selectLayer(
    layerId: AuthoredDesignLayerIdentity,
    event: React.MouseEvent<HTMLElement>,
  ): void {
    canvasControllerActions.selectLayer(layerId, event);
  }

  export function deletePage(
    pageId: AuthoredDesignPageIdentity,
  ): { accepted: boolean; reason?: string } {
    return canvasControllerActions.deletePage(pageId);
  }

  export function createPage(): void {
    canvasControllerActions.createPage();
  }

  export function switchPage(pageId: AuthoredDesignPageIdentity): void {
    canvasControllerActions.switchPage(pageId);
  }

  export function renamePage(
    pageId: AuthoredDesignPageIdentity,
    name: string,
  ): void {
    canvasControllerActions.renamePage(pageId, name);
  }

  export function duplicatePage(pageId: AuthoredDesignPageIdentity): void {
    canvasControllerActions.duplicatePage(pageId);
  }

  export function createBooleanObject(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
    operation: BooleanGeometryOperation,
  ): void {
    canvasControllerActions.createBooleanObject(selectedLayerIds, operation);
  }

  export function changeBooleanOperation(
    booleanId: AuthoredDesignLayerIdentity,
    operation: BooleanGeometryOperation,
  ): void {
    canvasControllerActions.changeBooleanOperation(booleanId, operation);
  }

  export function releaseBooleanObject(
    booleanId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.releaseBooleanObject(booleanId);
  }

  export function flattenBoolean(
    booleanId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.flattenBoolean(booleanId);
  }

  export function createMask(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    canvasControllerActions.createMask(selectedLayerIds);
  }

  export function releaseMask(
    maskGroupId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.releaseMask(maskGroupId);
  }

  export function navigateToMainComponent(
    instanceId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.navigateToMainComponent(instanceId, document.querySelector<SVGSVGElement>("[data-designflow-canvas]"));
  }

  export function locatePrototypeDestination(
    destinationFrameId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.locatePrototypeDestination(destinationFrameId);
  }

  export function beginComponentPlacement(
    assetId: NonNullable<
      BrowserEditorContinuityProjection["selectedComponentAssetId"]
    >,
    memberId?: ComponentVariantMemberIdentity,
  ): void {
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null) {
      setFeedback("Open a design before placing a component.");
      return;
    }
    useEditorUiStore.getState().setComponentPlacementIntent({
      assetId,
      memberId: memberId ?? null,
      documentId: current.documentId,
    });
    useEditorUiStore.getState().setGesturePreviewProposal(null);
    setFeedback(null);
    setActiveTool("select");
  }

  export function validateAndCommitComponentPlacement(
    proposal: ComponentPlacementProposal,
  ): void {
    const activePage = useEditorUiStore.getState().continuity.activePageId;

    if (activePage !== proposal.pageId) {
      setFeedback("Component placement targets a different active page.");
      return;
    }

    placeComponent(proposal);
  }

  export function beginComponentAssetDrag(
    assetId: NonNullable<
      BrowserEditorContinuityProjection["selectedComponentAssetId"]
    >,
    memberId: ComponentVariantMemberIdentity | undefined,
    event: React.PointerEvent<HTMLElement>,
  ): void {
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null) {
      setFeedback("Open a design before dragging a component onto the canvas.");
      return;
    }
    useEditorUiStore.getState().setComponentPlacementIntent({
      assetId,
      memberId: memberId ?? null,
      documentId: current.documentId,
    });
    useEditorUiStore.getState().setGesturePreviewProposal(null);
    updateTransient({
      gesture: {
        kind: "component-placement",
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        documentId: current.documentId,
        assetId,
        memberId,
      },
      feedback: null,
    });
    setActiveTool("select");
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  export function updateComponentAssetDrag(
    pointerState: { pointerId: number; clientX: number; clientY: number },
  ): void {
    const gesture = transientState.gesture;

    if (
      gesture === null ||
      gesture.kind !== "component-placement" ||
      gesture.pointerId !== pointerState.pointerId
    ) {
      return;
    }

    if (
      Math.hypot(
        pointerState.clientX - gesture.startClient.x,
        pointerState.clientY - gesture.startClient.y,
      ) < 3
    ) {
      useEditorUiStore.getState().setGesturePreviewProposal(null);
      return;
    }

    const underPointer = document.elementFromPoint(
      pointerState.clientX,
      pointerState.clientY,
    );

    if (underPointer === null) {
      useEditorUiStore.getState().setGesturePreviewProposal(null);
      return;
    }

    const svg = underPointer.closest<SVGSVGElement>("[data-designflow-canvas]");

    if (svg === null) {
      useEditorUiStore.getState().setGesturePreviewProposal(null);
      return;
    }

    const uiState = useEditorUiStore.getState();
    const intent = uiState.componentPlacementIntent;
    const pageId = uiState.continuity.activePageId;
    const view = uiState.continuity.view;
    const current = useDesignStore.getState().getOpenDesignDraftProjection();

    if (intent === null || pageId === undefined || view === undefined || current === null) {
      useEditorUiStore.getState().setGesturePreviewProposal(null);
      return;
    }

    const targetId = underPointer
      .closest<SVGGElement>("[data-layer-id]")
      ?.getAttribute("data-layer-id") as AuthoredDesignLayerIdentity | null | undefined;
    const proposal = makeComponentPlacementProposal(
      intent,
      pageId,
      screenToDesign(
        { x: pointerState.clientX, y: pointerState.clientY },
        svg.getBoundingClientRect(),
        view,
      ),
      targetId ?? null,
      current.currentDesign,
    );
    publishComponentPlacementProposal(proposal, current.currentDesign);
  }

  export function finishComponentAssetDrag(
    event: React.PointerEvent<HTMLElement>,
  ): void {
    const gesture = transientState.gesture;

    if (
      gesture === null ||
      gesture.kind !== "component-placement" ||
      gesture.pointerId !== event.pointerId
    ) {
      return;
    }

    updateComponentAssetDrag({
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
    });
    const proposal =
      useEditorUiStore.getState().gesturePreviewProposal?.placement;

    if (proposal === undefined) {
      if (
        Math.hypot(
          event.clientX - gesture.startClient.x,
          event.clientY - gesture.startClient.y,
        ) >= 3
      ) {
        setFeedback("Drop the component on the canvas to place it.");
      }
    } else {
      const current = useDesignStore.getState().getOpenDesignDraftProjection();
      const issue =
        current === null
          ? "Open a design before placing a component."
          : componentPlacementIssue(current.currentDesign, proposal);

      if (issue !== null) {
        setFeedback(issue);
      } else {
        placeComponent(proposal);
      }
    }

    useEditorUiStore.getState().setComponentPlacementIntent(null);
    useEditorUiStore.getState().setGesturePreviewProposal(null);
    updateTransient({ gesture: null });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setActiveTool("select");
  }

  export function onPointerDown(
    event: React.PointerEvent<HTMLElement>,
  ): void {
    const svg = event.currentTarget.closest<SVGSVGElement>(
      "[data-designflow-canvas]",
    );

    if (svg === null) {
      return;
    }

    const current = openDraft();
    onCanvasPointerDown(
      event,
      current.currentDesign,
      current.documentId,
      { current: svg },
    );
  }

  export function onPointerMove(
    event: React.PointerEvent<HTMLElement>,
  ): void {
    const svg = event.currentTarget.closest<SVGSVGElement>(
      "[data-designflow-canvas]",
    );

    if (svg !== null) {
      onCanvasPointerMove(
        event,
        { current: svg },
      );
    }
  }

  export function commitValidatedGesture(
    event: React.PointerEvent<HTMLElement>,
  ): void {
    const svg = event.currentTarget.closest<SVGSVGElement>(
      "[data-designflow-canvas]",
    );

    if (svg !== null) {
      commitGesture(event, svg);
    }
  }

  export function cancelActiveGesture(): void {
    cancelGesture();
  }

  export function handleCanvasDoubleClick(event: React.MouseEvent<SVGSVGElement>): void {
    canvasControllerActions.handleCanvasDoubleClick(event);
  }

  export function enterContainerContents(containerId: AuthoredDesignLayerIdentity): void {
    canvasControllerActions.enterContainerContents(containerId);
  }

  export function cancelPlacementGesture(
    event:
      | React.PointerEvent<Element>
      | React.KeyboardEvent<Element>,
  ): void {
    canvasControllerActions.cancelPlacementGesture(event);
  }

  export function editTextContent(
    layer: AuthoredTextLayer,
    valueOrEvent:
      | string
      | React.MouseEvent<SVGTextElement>
      | React.KeyboardEvent<HTMLElement>,
  ): void {
    if (typeof valueOrEvent === "string") {
      const validation = validateTextDraft(layer, valueOrEvent);

      if (!validation.valid) {
        setFeedback(validation.reason ?? "The text draft is invalid.");
        return;
      }

      const edit = transientState.textEdit;
      const { documentId } = openDraft();
      updateTransient({
        textEdit: edit?.layerId === layer.layerId && edit.documentId === documentId
          ? { ...edit, draft: valueOrEvent, textRuns: edit.textRuns?.length ? rebaseTextRanges(edit.textRuns, edit.draft, valueOrEvent) : edit.textRuns }
          : { documentId, layerId: layer.layerId, originalText: layer.text, draft: valueOrEvent, caret: valueOrEvent.length },
        feedback: null,
      });
      return;
    }

    if (valueOrEvent.type === "dblclick" && "clientX" in valueOrEvent) {
      beginTextEdit(layer, textCaretAtPointer(layer, valueOrEvent));
      return;
    }

    if (!("key" in valueOrEvent)) {
      return;
    }

    if (valueOrEvent.key === "Enter") {
      if (transientState.textEdit?.layerId === layer.layerId) {
        const edit = transientState.textEdit;
        const draft =
          edit.draft.slice(0, edit.caret) +
          "\n" +
          edit.draft.slice(edit.caret);
        const validation = validateTextDraft(layer, draft);

        if (!validation.valid) {
          setFeedback(validation.reason ?? "The text draft is invalid.");
          return;
        }

        updateTransient({
          textEdit: { ...edit, draft, caret: edit.caret + 1 },
          feedback: null,
        });
      } else {
        beginTextEdit(layer);
      }
    }
  }

  export function commitTextAndContinuePointer(
    event: React.PointerEvent<HTMLElement>,
  ): void {
    if (!finishTextEdit()) {
      return;
    }

    const target = event.currentTarget.closest<SVGSVGElement>(
      "[data-designflow-canvas]",
    );

    if (target !== null) {
      const projection = openDraft();
      onCanvasPointerDown(
        event,
        projection.currentDesign,
        projection.documentId,
        { current: target },
      );
    }
  }

  export function handlePresent(): void {
    setFeedback("Activate Present from the mounted editor presentation control.");
  }

  export function onDeleteKeyDown(
    event: React.KeyboardEvent<HTMLElement> | KeyboardEvent,
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    handleDeleteSelection(event, selectedLayerIds);
  }

  export function handleLayerVisibilityClick(
    layerId: AuthoredDesignLayerIdentity,
    event: React.MouseEvent<HTMLElement>,
  ): void {
    toggleLayerVisibility(event, layerId);
  }

  export function handleLayerLockClick(
    layerId: AuthoredDesignLayerIdentity,
    event: React.MouseEvent<HTMLElement>,
  ): void {
    toggleLayerLock(event, layerId);
  }

  export function handleBringToFrontClick(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    invokeHierarchyOperation(
      (processor) => processor.bringSelectedSiblingsToFront(selectedLayerIds),
      "Bring to front",
    );
  }

  export function handleSendToBackClick(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    invokeHierarchyOperation(
      (processor) => processor.sendSelectedSiblingsToBack(selectedLayerIds),
      "Send to back",
    );
  }

  export function handleMoveForwardClick(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    invokeHierarchyOperation(
      (processor) => processor.moveSelectedSiblingsForward(selectedLayerIds),
      "Move forward",
    );
  }

  export function handleMoveBackwardClick(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    invokeHierarchyOperation(
      (processor) => processor.moveSelectedSiblingsBackward(selectedLayerIds),
      "Move backward",
    );
  }

  export function onLayerDrop(
    event: React.DragEvent<HTMLElement>,
    draggedIds: AuthoredDesignLayerIdentity[],
    destinationParentLayerId: AuthoredDesignLayerIdentity | null,
    siblingOrder: number,
  ): void {
    canvasControllerActions.onLayerDrop(
      event,
      draggedIds,
      destinationParentLayerId,
      siblingOrder,
    );
  }

  export function deleteGuide(guideId: string): void {
    canvasControllerActions.deleteGuide(guideId);
  }

  export function toggleGridVisibility(): void {
    canvasControllerActions.toggleGridVisibility();
  }

  export function toggleRulerVisibility(): void {
    canvasControllerActions.toggleRulerVisibility();
  }

  export function handleGridIntervalChange(
    event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): void {
    canvasControllerActions.handleGridIntervalChange(event);
  }

  export function renderToolState(): {
    activeTool: CanvasDrawingTool;
    cursor: string;
  } {
    return canvasControllerActions.renderToolState();
  }

  export function getRulerTicks(): Array<{
    screenPosition: number;
    designCoordinate: number;
    label: string;
  }> {
    const svg = document.querySelector<SVGSVGElement>(
      "[data-designflow-canvas]",
    );
    return renderRulerTicks(
      useEditorUiStore.getState().continuity.view,
      svg?.getBoundingClientRect().width ?? 0,
    );
  }

  export function getGridPresentation(): {
    visible: boolean;
    spacing: number;
    origin: DesignPoint;
    zoomPercent: number;
  } {
    return currentGridPresentation(
      useEditorUiStore.getState().continuity.view,
    );
  }

  export function setPanelCollapsed(
    panelId: "left",
    collapsed: boolean,
  ): void;
  export function setPanelCollapsed(
    panelId: "right",
    collapsed: boolean,
  ): void;
  export function setPanelCollapsed(
    panelId: "left" | "right",
    collapsed: boolean,
  ): void;
  export function setPanelCollapsed(
    panelId: "left" | "right",
    collapsed: boolean,
  ): void {
    canvasControllerActions.setPanelCollapsed(panelId, collapsed);
  }

  export function reopenPanel(panelId: "left"): void;
  export function reopenPanel(panelId: "right"): void;
  export function reopenPanel(panelId: "left" | "right"): void;
  export function reopenPanel(panelId: "left" | "right"): void {
    canvasControllerActions.reopenPanel(panelId);
  }

  export function setLeftPanelView(
    view: BrowserEditorContinuityProjection["panels"]["leftView"],
  ): void {
    canvasControllerActions.setLeftPanelView(view);
  }

  export function enterVectorEditMode(
    vectorId: AuthoredDesignLayerIdentity,
  ): void {
    handleSelectedVectorDoubleClick(vectorId);
  }

  export function convertSelectionToVector(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    canvasControllerActions.convertSelectionToVector(selectedLayerIds);
  }

  export function selectBooleanOperand(
    operandId: AuthoredDesignLayerIdentity,
  ): void {
    const selectedBoolean = selectedAuthoredLayerIds(
      useEditorUiStore.getState().continuity.selection ?? [],
    )
      .map((id) => findLayer(openDraft().currentDesign, id))
      .find(
        (layer): layer is AuthoredBooleanLayer =>
          layer !== undefined && layer.kind === "boolean",
      );

    if (
      selectedBoolean === undefined ||
      !selectedBoolean.operandLayerIds.includes(operandId)
    ) {
      setFeedback("The selected layer is not an operand of the active Boolean.");
      return;
    }

    updateTransient({ selectedBooleanOperandId: operandId });
    setSelection([{ kind: "authored-layer", layerId: operandId }]);
    setFeedback(null);
  }

  export function beginPageReorder(
    pageId: AuthoredDesignPageIdentity,
    event: React.DragEvent<HTMLElement>,
  ): void {
    canvasControllerActions.beginPageReorder(pageId, event);
  }

  export function previewPageReorder(
    pageId: AuthoredDesignPageIdentity,
    event: React.DragEvent<HTMLElement>,
  ): void {
    canvasControllerActions.previewPageReorder(pageId, event);
  }

  export function reorderPage(
    pageId: AuthoredDesignPageIdentity,
    insertionPosition: number,
  ): void {
    canvasControllerActions.reorderPage(pageId, insertionPosition);
  }

  export function clearUncommittedPageReorder(): void {
    cancelPageReorder();
  }

  export function cancelPageReorder(): void {
    canvasControllerActions.cancelPageReorder();
  }

  export function cancelPageReorderIfUncommitted(): void {
    cancelPageReorder();
  }

  export function requestPageDeletion(
    pageId: AuthoredDesignPageIdentity,
  ): void {
    canvasControllerActions.requestPageDeletion(pageId);
  }

  export function cancelPageDeletion(): void {
    canvasControllerActions.cancelPageDeletion();
  }

  export function handlePanelResize(sizes: number[]): void {
    const root = document.querySelector<HTMLElement>(
      "[data-canvas-controller-root]",
    );
    canvasControllerActions.handlePanelResize(
      sizes,
      root?.getBoundingClientRect().width ?? 1440,
    );
  }

  export function handlePanelCollapse(panelId: "left"): void;
  export function handlePanelCollapse(panelId: "right"): void;
  export function handlePanelCollapse(panelId: "left" | "right"): void;
  export function handlePanelCollapse(panelId: "left" | "right"): void {
    setPanelCollapsed(panelId, true);
  }

  export function handlePanelReopen(panelId: "left"): void;
  export function handlePanelReopen(panelId: "right"): void;
  export function handlePanelReopen(panelId: "left" | "right"): void;
  export function handlePanelReopen(panelId: "left" | "right"): void {
    reopenPanel(panelId);
  }

  export function handleAssetsPanelSelect(): void {
    setLeftPanelView("assets");
  }

  export function handleLayersPanelSelect(): void {
    setLeftPanelView("layers");
  }

  export function toggleContextualControl(controlId: string): void {
    canvasControllerActions.toggleContextualControl(controlId);
  }

  export function handleLayerRowPointerEnter(
    layerId: AuthoredDesignLayerIdentity,
  ): void {
    setHoveredLayer(layerId);
  }

  export function setHoveredLayer(
    layerId: AuthoredDesignLayerIdentity,
  ): void;
  export function setHoveredLayer(layerId: null): void;
  export function setHoveredLayer(
    layerId: AuthoredDesignLayerIdentity | null,
  ): void;
  export function setHoveredLayer(
    layerId: AuthoredDesignLayerIdentity | null,
  ): void {
    canvasControllerActions.setHoveredLayer(layerId);
  }

  export function handleGroupClick(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    groupSelectedSiblings(selectedLayerIds);
  }

  export function handleUngroupClick(
    groupId: AuthoredDesignLayerIdentity,
  ): void {
    ungroupSelectedGroup(groupId);
  }

  export function handleFrameSelectionClick(): void {
    createFrameAroundSelection();
  }

  export function handleAlignLeftClick(): void {
    distributeOrAlign("align", "left");
  }

  export function handleAlignCenterClick(): void {
    distributeOrAlign("align", "center");
  }

  export function handleAlignRightClick(): void {
    distributeOrAlign("align", "right");
  }

  export function handleAlignTopClick(): void {
    distributeOrAlign("align", "top");
  }

  export function handleAlignMiddleClick(): void {
    distributeOrAlign("align", "middle");
  }

  export function handleAlignBottomClick(): void {
    distributeOrAlign("align", "bottom");
  }

  export function handleDistributeHorizontalClick(): void {
    distributeOrAlign("distribute", "horizontal");
  }

  export function handleDistributeVerticalClick(): void {
    distributeOrAlign("distribute", "vertical");
  }

  export function handlePresentControlClick(): void {
    setFeedback(
      "Presentation is available from the Present control in the mounted editor.",
    );
  }

  export function handlePrototypeModeControl(): void {
    new PrototypeConfigurationProcessor().enterPrototypeMode();
  }

  export function handlePrototypeConnectionClick(
    connectionId: import("../../models/design-primitives").PrototypeInteractionIdentity,
  ): void {
    new PrototypeConfigurationProcessor().selectConnection(connectionId);
  }

  export function startPrototypeConnectionGesture(
    event: React.PointerEvent<SVGElement>,
    sourceId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.startPrototypeConnectionGesture(event, sourceId);
  }

  export function updatePrototypeConnectionProposal(
    event: React.PointerEvent<SVGElement>,
  ): void {
    const gesture = transientState.gesture;

    if (
      gesture === null ||
      gesture.kind !== "prototype-connection" ||
      gesture.pointerId !== event.pointerId
    ) {
      return;
    }

    const svg = event.currentTarget.closest<SVGSVGElement>(
      "[data-designflow-canvas]",
    );
    const targetId = prototypeTargetAtPoint(
      event.clientX,
      event.clientY,
      svg,
    );
    const pointerPosition =
      svg === null
        ? { x: event.clientX, y: event.clientY }
        : pointerWorld(event.nativeEvent, svg);
    const proposal = prototypeConnectionPreview(
      gesture.sourceLayerId,
      targetId,
      pointerPosition,
    );

    useEditorUiStore.getState().setPrototypeConnectionProposal(proposal);
    CanvasGesturePreviewFrame.renderLatestProposal();
  }

  export function finishPrototypeConnectionGesture(
    event: React.PointerEvent<SVGElement>,
  ): void {
    if (
      transientState.gesture?.kind !== "prototype-connection" ||
      transientState.gesture.pointerId !== event.pointerId
    ) {
      return;
    }

    const proposal = useEditorUiStore.getState().prototypeConnectionProposal;

    if (proposal === null) {
      throw new Error("The prototype connector has no active proposal.");
    }

    const result = new PrototypeConfigurationProcessor()
      .commitPrototypeConnection(proposal);

    if (!result.accepted) {
      setFeedback(result.issue.message);
    } else {
      setFeedback(null);
    }

    useEditorUiStore.getState().setPrototypeConnectionProposal(null);
    updateTransient({ gesture: null });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  export function clearPrototypeConnectionGesture(): void {
    useEditorUiStore.getState().setPrototypeConnectionProposal(null);
    updateTransient({ gesture: null });
    CanvasGesturePreviewFrame.clearProposal();
  }

  export function submitCreateComponentForm(
    event: React.FormEvent<HTMLFormElement>,
    targetFrameId: AuthoredDesignLayerIdentity,
    componentName: string,
  ): void {
    canvasControllerActions.submitCreateComponentForm(
      event,
      targetFrameId,
      componentName,
    );
  }

  export function handleMaskGroupDoubleClick(
    maskGroupId: AuthoredDesignLayerIdentity,
  ): void {
    enterChildEditContext(maskGroupId);
  }

  export function enterChildEditContext(
    maskGroupId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.enterChildEditContext(maskGroupId);
  }

  export function renderWorkspace(): React.ReactNode {
    return React.createElement(CanvasEditingController);
  }

  export function handleCanvasWheel(
    event: React.WheelEvent<SVGSVGElement>,
  ): void {
    handleWheel(event, event.currentTarget);
  }

  export function handleZoomIn(): void {
    stepCanvasZoom(document.querySelector<SVGSVGElement>("[data-designflow-canvas]"), 1.2);
  }

  export function handleZoomOut(): void {
    stepCanvasZoom(document.querySelector<SVGSVGElement>("[data-designflow-canvas]"), 1 / 1.2);
  }

  export function handleZoom100Percent(): void {
    handleZoomAt(
      document.querySelector<SVGSVGElement>("[data-designflow-canvas]"),
      100,
    );
  }

  export function handleFitPageContent(): void {
    canvasControllerActions.handleFitPageContent(
      document.querySelector<SVGSVGElement>("[data-designflow-canvas]"),
    );
  }

  export function handleFitSelection(): void {
    canvasControllerActions.handleFitSelection(
      document.querySelector<SVGSVGElement>("[data-designflow-canvas]"),
    );
  }

  export function handleZoomPercentageChange(
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const value = Number(event.currentTarget.value);

    if (
      event.currentTarget.value.trim() === "" ||
      !isSupportedCanvasZoom(value)
    ) {
      setFeedback(canvasZoomRangeMessage);
      return;
    }

    handleZoomAt(
      document.querySelector<SVGSVGElement>("[data-designflow-canvas]"),
      value,
    );
  }

  export function snapAndNudgeSelection(
    selection: AuthoredDesignLayerIdentity[],
    input: React.KeyboardEvent<HTMLElement>,
  ): void {
    if (
      input.target instanceof HTMLInputElement ||
      input.target instanceof HTMLTextAreaElement ||
      (input.target instanceof HTMLElement && input.target.isContentEditable) ||
      transientState.textEdit !== null
    ) {
      return;
    }

    const delta = {
      x:
        input.key === "ArrowLeft"
          ? -1
          : input.key === "ArrowRight"
            ? 1
            : 0,
      y:
        input.key === "ArrowUp"
          ? -1
          : input.key === "ArrowDown"
            ? 1
            : 0,
    };

    if (delta.x === 0 && delta.y === 0) {
      return;
    }

    input.preventDefault();
    const distance = input.shiftKey ? 10 : 1;
    const current = openDraft();
    const next = structuredClone(current.currentDesign);

    for (const layerId of selection) {
      const layer = findLayer(current.currentDesign, layerId);

      if (layer === undefined || layer.locked) {
        setFeedback(
          layer === undefined
            ? `Layer ${layerId} no longer exists.`
            : `Layer ${layer.name} is locked.`,
        );
        return;
      }

      const movement = {
        x: delta.x * distance,
        y: delta.y * distance,
      };
      const view = useEditorUiStore.getState().continuity.view;

      if (view === undefined) {
        throw new Error("Nudging requires an initialized editor view.");
      }

      const snapped = snapMovement(
        current.currentDesign,
        layer,
        movement,
        view,
        input.altKey,
      );
      CanvasEditingController.selected_snap_candidate = snapped.candidate;
      replaceLayer(next, layerId, {
        ...layer,
        transform: {
          ...layer.transform,
          x: layer.transform.x + snapped.delta.x,
          y: layer.transform.y + snapped.delta.y,
        },
      });
    }

    const layout = new ResponsiveLayoutProcessor(
      undefined,
      current.currentDesign,
    ).resolveNudge(selection, {
      baseDesign: current.currentDesign,
      candidateDesign: next,
    });
    if (!layout.accepted) {
      setFeedback(
        layout.reason ?? "The nudge could not be resolved against responsive layout.",
      );
      return;
    }

    if (layout.command !== undefined) {
      commitDesign(layout.command.design);
    }
    setFeedback(null);
  }

  export function handleSelectedVectorDoubleClick(
    vectorId: AuthoredDesignLayerIdentity,
  ): void {
    canvasControllerActions.handleSelectedVectorDoubleClick(vectorId);
  }

  export function selectVectorAnchor(
    vectorId: AuthoredDesignLayerIdentity,
    subpathIndex: number,
    anchorIndex: number,
  ): void {
    selectVectorAnchorInEditContext(vectorId, subpathIndex, anchorIndex);
  }

  export function handleDeleteAnchorClick(
    vectorId: AuthoredDesignLayerIdentity,
    anchorId: string,
  ): void {
    canvasControllerActions.deleteSelectedAnchor(vectorId, anchorId);
  }

  export function handleCloseSubpathClick(
    vectorId: AuthoredDesignLayerIdentity,
    subpathId: string,
  ): void {
    CanvasEditingController.closeSelectedSubpath(vectorId, subpathId);
  }

  export function handleOpenSubpathClick(
    vectorId: AuthoredDesignLayerIdentity,
    subpathId: string,
    anchorId: string,
  ): void {
    CanvasEditingController.openSelectedSubpath(vectorId, subpathId, anchorId);
  }

  export function finishPenPath(): void {
    const uiState = useEditorUiStore.getState();
    const proposal = uiState.penPathProposal;

    if (proposal === null) {
      setFeedback("Add anchors to the Pen path before finishing it.");
      return;
    }

    const current = useDesignStore.getState().getOpenDesignDraftProjection();

    if (current === null) {
      setFeedback("Open a design before finishing the Pen path.");
      return;
    }

    if (uiState.continuity.activePageId !== proposal.pageId) {
      setFeedback("Return to the Pen path page before finishing the path.");
      return;
    }

    if (
      current.currentDesign.pages.every(
        (page) => page.pageId !== proposal.pageId,
      )
    ) {
      setFeedback("The Pen path page is no longer available.");
      return;
    }

    const validation = validateSubpaths([
      { anchors: proposal.anchors, closed: proposal.closed },
    ]);

    if (validation !== null) {
      setFeedback(validation);
      return;
    }

    if (proposal.targetVectorId !== undefined) {
      const vector = findLayer(current.currentDesign, proposal.targetVectorId);
      if (vector?.kind !== "vector-path" || vector.locked) {
        setFeedback("The selected vector is unavailable for editing.");
        return;
      }
      const matrix = worldMatrix(current.currentDesign, vector.layerId);
      const anchors = proposal.anchors.map((anchor) => {
        const point = inverseTransformPoint(matrix, anchor.point);
        const relativeHandle = (handle: DesignPoint | null): DesignPoint | null => {
          if (handle === null) {
            return null;
          }
          const end = inverseTransformPoint(matrix, {
            x: anchor.point.x + handle.x,
            y: anchor.point.y + handle.y,
          });
          return { x: end.x - point.x, y: end.y - point.y };
        };
        return {
          ...anchor,
          point,
          incomingHandle: relativeHandle(anchor.incomingHandle),
          outgoingHandle: relativeHandle(anchor.outgoingHandle),
        };
      });
      if (commitVectorSubpaths(vector.layerId, [...vector.subpaths, { anchors, closed: proposal.closed }])) {
        uiState.setPenPathProposal(null);
        setActiveTool("select");
      }
      return;
    }

    const layerId = globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
    const next = structuredClone(current.currentDesign);
    const path: AuthoredVectorPathLayer = {
      kind: "vector-path",
      layerId,
      pageId: proposal.pageId,
      parentLayerId: null,
      siblingOrder: rootsOfPage(next, proposal.pageId).length,
      name: "Vector path",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 0, y: 0, rotationDegrees: 0 },
      subpaths: [{ anchors: proposal.anchors, closed: proposal.closed }],
      appearance: {
        fill: null,
        stroke: {
          color: { red: 0.12, green: 0.14, blue: 0.17, alpha: 1 },
          width: 1,
          dash: null,
        },
        shadow: null,
      },
    };

    next.layers[layerId] = path;
    if (proposal.parentLayerId === undefined) {
      commitDesign(next);
    } else {
      const destination = findLayer(next, proposal.parentLayerId);
      if (destination === undefined) {
        setFeedback("The selected container is no longer available.");
        return;
      }
      const drop = new LayerHierarchyProcessor().resolveDropProposal({
        design: next,
        draggedLayerIds: [layerId],
        destinationParentLayerId: destination.layerId,
        siblingOrder: childrenOf(next, destination.layerId).length,
      });
      if (drop.kind !== "hierarchy-drop" || !drop.valid || drop.candidateDesign === undefined) {
        setFeedback(drop.kind === "hierarchy-drop" ? drop.reason ?? "The path could not be placed." : "The path could not be placed.");
        return;
      }
      commitDesign(drop.candidateDesign);
    }
    setSelection([{ kind: "authored-layer", layerId }]);
    uiState.setPenPathProposal(null);
    setActiveTool("select");
    setFeedback(null);
  }

  export function insertAnchorOnHoveredSegment(
    vectorId: AuthoredDesignLayerIdentity,
    segmentId: string,
  ): void {
    canvasControllerActions.insertAnchorOnHoveredSegment(
      vectorId,
      segmentId,
    );
  }

  export function deleteSelectedAnchor(
    vectorId: AuthoredDesignLayerIdentity,
    anchorId: string,
  ): void {
    canvasControllerActions.deleteSelectedAnchor(vectorId, anchorId);
  }

  export function setSelectedAnchorType(
    vectorId: AuthoredDesignLayerIdentity,
    anchorId: string,
    pointType: VectorAnchor["type"],
  ): void {
    canvasControllerActions.setSelectedAnchorType(
      vectorId,
      anchorId,
      pointType,
    );
  }

  export function openSelectedSubpath(
    vectorId: AuthoredDesignLayerIdentity,
    subpathId: string,
    anchorId: string,
  ): void {
    editSelectedSubpath(vectorId, subpathId, false, anchorId);
  }

  export function closeSelectedSubpath(
    vectorId: AuthoredDesignLayerIdentity,
    subpathId: string,
  ): void {
    editSelectedSubpath(vectorId, subpathId, true);
  }

  export function beginLayerRename(layerId: AuthoredDesignLayerIdentity): void {
    canvasControllerActions.beginLayerRename(layerId);
  }

  export function commitLayerRename(
    layerId: AuthoredDesignLayerIdentity,
    name: string,
  ): void {
    canvasControllerActions.commitLayerRename(layerId, name);
  }

  export function handleNudgeKeyDown(
    event: React.KeyboardEvent<HTMLElement>,
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    CanvasEditingController.snapAndNudgeSelection(selectedLayerIds, event);
  }

  export function onOutsidePointerDown(
    event: React.PointerEvent<HTMLElement>,
  ): void {
    if (transientState.textEdit !== null) {
      const target = event.target as Element;
      if (!target.closest("[data-text-edit-region]")) {
        if (finishTextEdit()) {
          CanvasEditingController.onPointerDown(event);
        }
      }
    }
  }

  export function validateTextDraft(
    textLayer: AuthoredTextLayer,
    draft: string,
  ): { valid: boolean; reason?: string } {
    return canvasControllerActions.validateTextDraft(textLayer, draft);
  }

  export function commitDocumentCommand(
    command: DesignCompositionSnapshot,
  ): void {
    commitDesign(command);
  }

  export function handleSaveControlClick(): void {
    void new DesignDocumentInterface().saveDocument();
  }

  export function handlePenToolClick(): void {
    setActiveTool("pen");
  }

  export function handleBooleanOperationClick(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
    operation: BooleanGeometryOperation,
  ): void {
    createBooleanObject(selectedLayerIds, operation);
  }

  export function handleReleaseMaskClick(
    maskGroupId: AuthoredDesignLayerIdentity,
  ): void {
    releaseMask(maskGroupId);
  }

  export function deleteSelection(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): void {
    deleteUnlockedSelection(selectedLayerIds);
  }

  export function getSelectionFeedback(): EditorLayerSelectionReference[] {
    const ui = useEditorUiStore.getState();
    const gesture = transientState.gesture;
    const proposal = ui.gesturePreviewProposal;
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    return gesture?.kind === "marquee" && gesture.documentId === current?.documentId &&
      proposal?.valid === true && proposal.marquee !== undefined && proposal.marquee.pageId === ui.continuity.activePageId
      ? proposal.marquee.selection : ui.continuity.selection ?? [];
  }

  export function selectContextTarget(target: EditorLayerSelectionReference): void {
    const selection = useEditorUiStore.getState().continuity.selection ?? [];
    const design = openDraft().currentDesign;
    const targetId = target.kind === "authored-layer" ? target.layerId : target.instanceId;
    const mask = Object.values(design.layers).find((layer) => layer.kind === "mask-group" &&
      (layer.boundaryLayerId === targetId || layer.contentLayerIds.includes(targetId)));
    if (mask !== undefined && mask.layerId !== useEditorUiStore.getState().maskChildEditContext) {
      target = { kind: "authored-layer", layerId: mask.layerId };
    }
    const selected = selection.some((reference) => target.kind === "authored-layer"
      ? reference.kind === "authored-layer" && (reference.layerId === target.layerId ||
        (selection.length > 1 && isLayerAncestor(design, reference.layerId, target.layerId)))
      : reference.kind === "authored-layer" ? reference.layerId === target.instanceId
        : reference.instanceId === target.instanceId && reference.descendantId === target.descendantId);
    if (!selected) setSelection([target]);
  }

  export function copySelection(selectedIds = selectedAuthoredLayerIds(useEditorUiStore.getState().continuity.selection ?? [])): void {
    const result = new LayerHierarchyProcessor().copySelection(selectedIds);
    if (!result.accepted || result.clipboard === undefined) {
      setFeedback(result.reason ?? "Select objects to copy.");
      return;
    }
    useEditorUiStore.setState({ layerClipboard: result.clipboard });
    setFeedback(null);
  }

  export function cutSelection(selectedIds = selectedAuthoredLayerIds(useEditorUiStore.getState().continuity.selection ?? [])): void {
    if (useEditorUiStore.getState().continuity.mode === "prototype") return;
    const ids = unlockedDeletionRoots(openDraft().currentDesign, selectedIds);
    if (ids.length === 0) return;
    const processor = new LayerHierarchyProcessor();
    const copied = processor.copySelection(ids);
    if (!copied.accepted || copied.clipboard === undefined) { setFeedback(copied.reason ?? "The objects cannot be cut."); return; }
    const deleted = processor.deleteSelection(ids);
    if (!commitProcessorResult(deleted, "Cut objects")) return;
    useEditorUiStore.setState({ layerClipboard: copied.clipboard });
    pruneDeletedSelection();
  }

  export function duplicateSelection(selectedIds = selectedAuthoredLayerIds(useEditorUiStore.getState().continuity.selection ?? [])): void {
    if (useEditorUiStore.getState().continuity.mode === "prototype") return;
    const result = new LayerHierarchyProcessor().duplicateSelection(selectedIds);
    commitProcessorResult(result, "Duplicate objects", result.selectedLayerIds?.map((layerId) => ({ kind: "authored-layer", layerId })));
  }

  export function pasteSelection(position?: DesignPoint): void {
    const ui = useEditorUiStore.getState();
    const clipboard = ui.layerClipboard;
    const pageId = ui.continuity.activePageId;
    if (clipboard === null || pageId === undefined || ui.continuity.mode === "prototype") return;
    const design = openDraft().currentDesign;
    const selection = ui.continuity.selection ?? [];
    if (selection.some((reference) => reference.kind === "component-descendant")) { setFeedback("Paste into an authored container rather than a linked descendant."); return; }
    const selected = selectedAuthoredLayerIds(selection).flatMap((id) => {
      const layer = findLayer(design, id); return layer === undefined ? [] : [layer];
    });
    if (selected.some((layer) => hasLockedLayerPath(design, layer.layerId))) { setFeedback("Unlock the paste destination first."); return; }
    const first = selected[0];
    const container = selected.length === 1 && (first?.kind === "frame" || first?.kind === "group" || first?.kind === "component-definition") ? first : undefined;
    if (selected.some((layer) => layer.parentLayerId !== first?.parentLayerId)) { setFeedback("Select sibling objects or a container for pasting."); return; }
    const parentLayerId = container?.layerId ?? first?.parentLayerId ?? null;
    const insertionIndex = container !== undefined || first === undefined ? undefined : Math.max(...selected.map((layer) => layer.siblingOrder)) + 1;
    const result = new LayerHierarchyProcessor().pasteSelection(clipboard, { pageId, parentLayerId, insertionIndex, position });
    commitProcessorResult(result, "Paste objects", result.selectedLayerIds?.map((layerId) => ({ kind: "authored-layer", layerId })));
  }

  export function handleEditorShortcut(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || fieldOwnsKeyboard(event) || transientState.textEdit !== null ||
      transientState.gesture !== null || useEditorUiStore.getState().inspectorPropertyPreview !== null) return;
    const selection = useEditorUiStore.getState().continuity.selection ?? [];
    const ids = selectedAuthoredLayerIds(selection);
    if (event.key === "Delete" || event.key === "Backspace") {
      const ui = useEditorUiStore.getState();
      if (ui.vectorEditTarget !== null && ui.selectedVectorAnchors.length > 0) {
        event.preventDefault();
        if (ui.continuity.mode === "prototype" || hasLockedLayerPath(openDraft().currentDesign, ui.vectorEditTarget)) return;
        const vector = findLayer(openDraft().currentDesign, ui.vectorEditTarget);
        if (vector?.kind !== "vector-path") return;
        const subpaths = structuredClone(vector.subpaths);
        for (let index = 0; index < subpaths.length; index += 1) {
          const removed = new Set(ui.selectedVectorAnchors.filter((anchor) => anchor.vectorId === vector.layerId && anchor.subpathIndex === index).map((anchor) => anchor.anchorIndex));
          subpaths[index]!.anchors = subpaths[index]!.anchors.filter((_anchor, anchorIndex) => !removed.has(anchorIndex));
        }
        commitVectorSubpaths(vector.layerId, subpaths);
        return;
      }
      handleDeleteSelection(event, ids);
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.repeat) return;
    const key = event.key.toLowerCase();
    if (!["x", "c", "v", "d", "g", "[", "]"].includes(key)) return;
    if (ids.length !== selection.length || (ids.length === 0 && key !== "v")) return;
    event.preventDefault();
    if (key === "c") { copySelection(ids); return; }
    if (useEditorUiStore.getState().continuity.mode === "prototype") return;
    if (key === "x") { cutSelection(ids); return; }
    if (key === "v") { pasteSelection(); return; }
    if (key === "d") { duplicateSelection(ids); return; }
    const design = openDraft().currentDesign;
    if (!ids.every((id) => canEditLayerSubtree(design, id))) return;
    if (key === "g") {
      if (event.shiftKey && ids.length === 1) ungroupSelectedGroup(ids[0]!);
      else if (!event.shiftKey) groupSelectedSiblings(ids);
    } else if (key === "]") {
      if (event.shiftKey) handleBringToFrontClick(ids); else handleMoveForwardClick(ids);
    } else if (key === "[") {
      if (event.shiftKey) handleSendToBackClick(ids); else handleMoveBackwardClick(ids);
    }
  }

  export function handleAutoLayoutShortcut(event: KeyboardEvent): void {
    if (!event.defaultPrevented && !event.isComposing && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat &&
        event.key.toLowerCase() === "a" &&
        !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLElement && event.target.isContentEditable) &&
        useEditorUiStore.getState().continuity.mode !== "prototype" &&
        transientState.gesture === null && transientState.textEdit === null &&
        useEditorUiStore.getState().penPathProposal === null &&
        useEditorUiStore.getState().inspectorPropertyPreview === null &&
        !(event.target instanceof Element && event.target.closest("[role='dialog'], [role='menu'], [role='listbox']") !== null)) {
        event.preventDefault();
        addAutoLayout(useEditorUiStore.getState().continuity.selection ?? []);
      }
  }

  export function addAutoLayout(selection: EditorLayerSelectionReference[]): void {
    const result = resolveAddAutoLayout(openDraft().currentDesign, selection);
    if (!result.accepted) {
      setFeedback(result.reason);
      return;
    }
    if (result.command !== undefined) commitDesign(result.command.design);
    setSelection([{ kind: "authored-layer", layerId: result.frameId }]);
    setFeedback(null);
  }

  export function wrapSelectedSiblings(
    selection: EditorLayerSelectionReference[],
  ): void {
    const ids = selection.flatMap((reference) =>
      reference.kind === "authored-layer" ? [reference.layerId] : [],
    );

    if (ids.length !== selection.length) {
      setFeedback("Resolve linked component descendants before wrapping.");
      return;
    }

    const current = openDraft();
    const result = new ResponsiveLayoutProcessor(
      new SharedTextLayoutRules(),
      current.currentDesign,
    ).wrapSelectedSiblings(ids);

    if (!result.accepted) {
      setFeedback(result.issue?.message ?? "The selection cannot be wrapped.");
      return;
    }

    if (result.command !== undefined) {
      commitDesign(proposalDesign(result.command));
      setSelection([{ kind: "authored-layer", layerId: result.frame.layerId }]);
    }

    setFeedback(null);
  }
}

//
//: ImageAssetsPanel owns file-drop import and drag-preview initiation; CanvasEditingController handles only accepted-source canvas placement.
//: These flows own server persistence, response reconciliation, or protected image transport rather than canvas editing.
//: PrototypePresentationController and its authored-screen component own playback and transition behavior.
//: Document creation, saved-revision retrieval, and package import belong to their named operation interfaces.
//: These flows are owned by inspector, component, export, package, document, or server-side processors and do not describe behavior implemented by this canvas controller.
