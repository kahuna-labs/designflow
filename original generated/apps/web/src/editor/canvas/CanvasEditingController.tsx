import * as React from "react";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  TextField,
  Tooltip,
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
  bundledTextFontFamilyByStyle,
  SharedTextLayoutRules,
} from "../../../../../packages/design-core/text/shared-text-layout-rules";
import { PaperJsGeometryAdapter } from "../../../../../packages/renderer/geometry/paper-js-geometry-adapter";
import { CanvasGesturePreviewFrame } from "./CanvasGesturePreviewFrame";
import { DesignInspector } from "../inspector/DesignInspector";
import { ImageAssetsPanel } from "../images/ImageAssetsPanel";
import { ComponentAssetsPanel } from "../components/ComponentAssetsPanel";
import {
  FeedbackToastStack,
  type FeedbackToastNotice,
} from "../../components/FeedbackToastStack";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";

type ImageUploadIntent = Extract<
  ImageAssetOperationState,
  { state: "uploading" }
>["intent"];

const RULER_SIZE = 22;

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
    <svg
      aria-hidden="true"
      focusable="false"
      fill="none"
      height="20"
      viewBox="0 0 24 24"
      width="20"
    >
      <path
        d={path}
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={filled ? "1" : "1.7"}
      />
    </svg>
  );
}

type ComponentOccurrenceContext = {
  instanceId: AuthoredDesignLayerIdentity;
  overrides: ComponentInstanceOverride[];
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
      kind: "move";
      pointerId: number;
      startClient: DesignPoint;
      startPoint: DesignPoint;
      layerId: AuthoredDesignLayerIdentity;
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
  | {
      kind: "resize";
      pointerId: number;
      startPoint: DesignPoint;
      layerId: AuthoredDesignLayerIdentity;
      documentId: AuthoredDocumentIdentity;
      design: DesignCompositionSnapshot;
    }
  | {
      kind: "vector-anchor";
      pointerId: number;
      documentId: AuthoredDocumentIdentity;
      vectorId: AuthoredDesignLayerIdentity;
      subpathIndex: number;
      anchorIndex: number;
      part: "point" | "incomingHandle" | "outgoingHandle";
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
        "frame" | "rectangle" | "ellipse" | "polygon" | "line" | "text"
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

type TextEditState = {
  layerId: AuthoredDesignLayerIdentity;
  draft: string;
  caret: number;
};

type CropEditState = {
  documentId: AuthoredDocumentIdentity;
  layerId: AuthoredDesignLayerIdentity;
  sourceWidth: number;
  sourceHeight: number;
  initialOffset: DesignPoint;
};

type CanvasImageAsset = {
  href: string;
  width: number;
  height: number;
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
  const matches = Object.values(design.layers).filter(
    (layer) => layer.layerId === layerId,
  );

  if (matches.length > 1) {
    throw new Error(`Layer identity ${layerId} is duplicated.`);
  }

  return matches[0];
}

function findLayerEntry(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): [string, AuthoredDesignLayerRecord] | undefined {
  const matches = Object.entries(design.layers).filter(
    ([, layer]) => layer.layerId === layerId,
  );

  if (matches.length > 1) {
    throw new Error(`Layer identity ${layerId} is duplicated.`);
  }

  return matches[0];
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
  return Object.values(design.layers)
    .filter((layer) => layer.parentLayerId === parentId)
    .sort(
      (left, right) =>
        left.siblingOrder - right.siblingOrder ||
        left.layerId.localeCompare(right.layerId),
    );
}

function rootsOfPage(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
): AuthoredDesignLayerRecord[] {
  return Object.values(design.layers)
    .filter(
      (layer) => layer.pageId === pageId && layer.parentLayerId === null,
    )
    .sort(
      (left, right) =>
        left.siblingOrder - right.siblingOrder ||
        left.layerId.localeCompare(right.layerId),
    );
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
  const selection = useEditorUiStore.getState().continuity.selection ?? [];
  if (selection.length === 1 && selection[0]?.kind === "authored-layer") {
    const selected = findLayer(design, selection[0].layerId);
    if (
      selected !== undefined &&
      selected.pageId === pageId &&
      isAuthoredContainer(selected)
    ) {
      return selected.layerId;
    }
  }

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
      const design = openDraft().currentDesign;
      const definitionId = componentDefinitionIdForInstance(design, layer);
      const definition = Object.values(design.componentDefinitions).find(
        (record) => record.definitionId === definitionId,
      );

      if (definition === undefined) {
        throw new Error("The component instance references a missing definition.");
      }

      const root = findLayer(design, definition.rootLayerId);

      if (
        root === undefined ||
        (root.kind !== "frame" && root.kind !== "component-definition")
      ) {
        throw new Error("The component definition has no frame-sized root.");
      }

      return root.size;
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
): DesignPoint[] {
  const size = layerSize(layer, textRules);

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

function layerBounds(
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
      : localPoints(layer, textRules).map((point) =>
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

function resolveMarqueeLayerIds(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
  bounds: DesignRect,
): AuthoredDesignLayerIdentity[] {
  const textRules = new SharedTextLayoutRules();
  const enclosed = Object.values(design.layers)
    .filter((layer) =>
      isVisibleAndUnlockedThroughHierarchy(design, layer, pageId),
    )
    .filter((layer) => {
      const candidate = layerBounds(design, layer.layerId, textRules);
      return (
        candidate.x >= bounds.x &&
        candidate.y >= bounds.y &&
        candidate.x + candidate.width <= bounds.x + bounds.width &&
        candidate.y + candidate.height <= bounds.y + bounds.height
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
  for (const layer of enclosed) {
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
    const containingMask = Object.values(design.layers).find(
      (candidate): candidate is Extract<
        AuthoredDesignLayerRecord,
        { kind: "mask-group" }
      > =>
        candidate.kind === "mask-group" &&
        (candidate.boundaryLayerId === memberLayerId ||
          candidate.contentLayerIds.includes(memberLayerId)),
    );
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
  if (occurrenceIds.length > 0) {
    patch.expandedLayerIds = Array.from(
      new Set([
        ...(useEditorUiStore.getState().continuity.expandedLayerIds ?? []),
        ...occurrenceIds,
      ]),
    );
  }
  writeContinuity(patch);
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
  bounds: DOMRect,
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

function pathData(subpaths: VectorSubpath[]): string {
  return subpaths
    .map((subpath) => {
      const first = subpath.anchors[0];

      if (first === undefined) {
        return "";
      }

      let path = `M ${first.point.x} ${first.point.y}`;

      for (let index = 0; index < subpath.anchors.length; index += 1) {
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
        } else if (index + 1 < subpath.anchors.length || subpath.closed) {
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

function layerStroke(
  layer: AuthoredDesignLayerRecord,
): LayerStroke | null {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "image":
      return layer.stroke;
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return layer.appearance.stroke;
    case "line":
      return layer.stroke;
    default:
      return null;
  }
}

function layerShadow(
  layer: AuthoredDesignLayerRecord,
): LayerDropShadow | null {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "image":
      return layer.shadow;
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return layer.appearance.shadow;
    default:
      return null;
  }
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

function makeTextLayer(
  base: AuthoredTextLayer,
  text: string,
): AuthoredTextLayer {
  return { ...base, text };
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
): React.ReactNode {
  if (occurrence !== undefined) {
    layer = applyComponentInstanceOverrides(layer, occurrence.overrides);
  }

  const selectedLayerIds = selectedAuthoredLayerIds(
    useEditorUiStore.getState().continuity.selection ?? [],
  );
  const isSelectedBooleanOperand =
    transientState.selectedBooleanOperandId === layer.layerId &&
    selectedLayerIds.includes(layer.layerId);

  if (booleanOperandIds.has(layer.layerId) && !isSelectedBooleanOperand) {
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
  const childNodes = (): React.ReactNode =>
    children.map((child) =>
      createSvgLayer(
        child,
        design,
        images,
        textRules,
        geometry,
        instancePath,
        occurrence,
        booleanOperandIds,
      ),
    );

  if (layer.kind === "boolean") {
    const operands = layer.operandLayerIds.map((operandId) => {
      const operand = findLayer(design, operandId);

      if (operand === undefined) {
        throw new Error(`Boolean operand ${operandId} does not exist.`);
      }

      return operand;
    });
    const result = geometry.recomputeBooleanPreview(layer.operation, operands);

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
              {fill.stops.map((stop, index) => (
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
        <path
          d={pathData(result.value.subpaths)}
          fill={fillValue(fill, gradientId)}
          fillRule="evenodd"
          stroke={stroke === null ? "none" : colorCss(stroke.color)}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
          filter={shadow === null ? undefined : `url(#${shadowId})`}
        />
      </g>
    );
  }

  if (layer.kind === "mask-group") {
    const boundary = findLayer(design, layer.boundaryLayerId);

    if (boundary === undefined) {
      throw new Error(`Mask boundary ${layer.boundaryLayerId} does not exist.`);
    }

    const clipId = `clip-${String(layer.layerId).replace(/[^a-zA-Z0-9_-]/gu, "")}`;
    const boundarySize = layerSize(boundary, textRules);
    const clipShape =
      boundary.kind === "ellipse" ? (
        <ellipse
          cx={boundarySize.width / 2}
          cy={boundarySize.height / 2}
          rx={boundarySize.width / 2}
          ry={boundarySize.height / 2}
          transform={`translate(${boundary.transform.x} ${boundary.transform.y}) rotate(${boundary.transform.rotationDegrees})`}
        />
      ) : boundary.kind === "vector-path" ? (
        <path
          d={pathData(boundary.subpaths)}
          transform={`translate(${boundary.transform.x} ${boundary.transform.y}) rotate(${boundary.transform.rotationDegrees})`}
        />
      ) : (
        <rect
          x={boundary.transform.x}
          y={boundary.transform.y}
          width={boundarySize.width}
          height={boundarySize.height}
          rx={boundary.kind === "rectangle" ? boundary.appearance.cornerRadius : undefined}
          transform={`rotate(${boundary.transform.rotationDegrees} ${boundary.transform.x} ${boundary.transform.y})`}
        />
      );

    return (
      <g
        key={layer.layerId}
        data-layer-id={layer.layerId}
        {...occurrenceAttributes}
        transform={`translate(${layer.transform.x} ${layer.transform.y}) rotate(${layer.transform.rotationDegrees})`}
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

    const root = applyComponentInstanceOverrides(rootLayer, layer.overrides);
    if (root.kind !== "component-definition" || !root.visible) {
      return null;
    }

    const nextPath = new Set(instancePath);
    nextPath.add(root.layerId);
    const rootGradientId = `${gradientId}-root`;
    const rootShadowId = `${gradientId.replace(/^gradient-/u, "shadow-")}-root`;

    return (
      <g
        key={layer.layerId}
        data-layer-id={layer.layerId}
        data-component-instance-id={layer.layerId}
        transform={`translate(${layer.transform.x} ${layer.transform.y}) rotate(${layer.transform.rotationDegrees})`}
        opacity={layer.opacityPercent / 100}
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
              {root.background.stops.map((stop, index) => (
                <stop
                  key={`${stop.positionPercent}-${index}`}
                  offset={`${stop.positionPercent}%`}
                  stopColor={colorCss(stop.color)}
                />
              ))}
            </linearGradient>
          </defs>
        ) : null}
        {root.shadow === null ? null : (
          <defs>{shadowFilterDefinition(root.shadow, rootShadowId)}</defs>
        )}
        <rect
          width={root.size.width}
          height={root.size.height}
          fill={fillValue(root.background, rootGradientId)}
          stroke={root.stroke === null ? "none" : colorCss(root.stroke.color)}
          strokeWidth={root.stroke?.width}
          strokeDasharray={strokeDashArray(root.stroke)}
          rx={root.cornerRadius}
          filter={root.shadow === null ? undefined : `url(#${rootShadowId})`}
        />
        {childrenOf(design, root.layerId).map((child) =>
          createSvgLayer(
            child,
            design,
            images,
            textRules,
            geometry,
            nextPath,
            { instanceId: layer.layerId, overrides: layer.overrides },
            booleanOperandIds,
          ),
        )}
      </g>
    );
  }

  const transform = `translate(${layer.transform.x} ${layer.transform.y}) rotate(${layer.transform.rotationDegrees})`;
  const common = {
    key: layer.layerId,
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
      <g {...common}>
        <defs>
          <linearGradient
            id={gradientId}
            gradientUnits="userSpaceOnUse"
            x1={fill.start.x}
            y1={fill.start.y}
            x2={fill.end.x}
            y2={fill.end.y}
          >
            {fill.stops.map((stop, index) => (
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
            cropPreview,
          ),
        )}
        {childNodes()}
      </g>
    );
  }

  return (
    <g {...common}>
      {shadowDefinition}
      {filteredContent(
        createSvgLayerContent(
          layer,
          images,
          textRules,
          gradientId,
          cropPreview,
        ),
      )}
      {childNodes()}
    </g>
  );
}

function createSvgLayerContent(
  layer: AuthoredDesignLayerRecord,
  images: ReadonlyMap<string, CanvasImageAsset>,
  textRules: SharedTextLayoutRules,
  gradientId: string,
  cropPreview = false,
): React.ReactNode {
  const fill = appearanceFill(layer);
  const stroke = layerStroke(layer);
  const fillPaint = fillValue(fill, gradientId);
  const strokePaint = stroke === null ? "none" : colorCss(stroke.color);

  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return (
        <rect
          width={layer.size.width}
          height={layer.size.height}
          rx={layer.cornerRadius}
          fill={fillPaint}
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    case "rectangle":
      return (
        <rect
          width={layer.size.width}
          height={layer.size.height}
          rx={layer.appearance.cornerRadius}
          fill={fillPaint}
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
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    case "polygon": {
      const points = Array.from({ length: layer.sides }, (_, index) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * index) / layer.sides;

        return `${layer.size.width / 2 + (layer.size.width / 2) * Math.cos(angle)},${
          layer.size.height / 2 + (layer.size.height / 2) * Math.sin(angle)
        }`;
      }).join(" ");

      return (
        <polygon
          points={points}
          fill={fillPaint}
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    }
    case "line":
      return (
        <line
          x1={layer.start.x}
          y1={layer.start.y}
          x2={layer.end.x}
          y2={layer.end.y}
          stroke={colorCss(layer.stroke.color)}
          strokeWidth={layer.stroke.width}
          strokeDasharray={strokeDashArray(layer.stroke)}
        />
      );
    case "vector-path":
      return (
        <path
          d={pathData(layer.subpaths)}
          fill={fillPaint}
          fillRule="evenodd"
          stroke={strokePaint}
          strokeWidth={stroke?.width}
          strokeDasharray={strokeDashArray(stroke)}
        />
      );
    case "text": {
      const draft =
        transientState.textEdit?.layerId === layer.layerId
          ? transientState.textEdit.draft
          : layer.text;
      const layout = textRules.measureTextDraft(layer, draft);

      return (
        <text
          fill={colorCss(layer.style.color)}
          fontFamily={bundledTextFontFamilyByStyle[layer.style.family]}
          fontSize={layer.style.fontSize}
          fontWeight={layer.style.weight === "bold" ? 700 : 400}
          fontStyle={layer.style.italic ? "italic" : "normal"}
          letterSpacing={layer.style.letterSpacing}
          textAnchor={
            layer.style.horizontalAlignment === "center"
              ? "middle"
              : layer.style.horizontalAlignment === "right"
                ? "end"
                : "start"
          }
        >
          {layout.lines.map((line, index) => (
            <tspan
              key={index}
              x={
                layer.style.horizontalAlignment === "left"
                  ? line.x
                  : layer.style.horizontalAlignment === "center"
                    ? line.x + line.width / 2
                    : line.x + line.width
              }
              y={line.baseline}
            >
              {line.text}
            </tspan>
          ))}
        </text>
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
          overflow={cropPreview ? "visible" : "hidden"}
          data-crop-preview={cropPreview ? layer.layerId : undefined}
        >
          <image
            href={image.href}
            x={imageX}
            y={imageY}
            width={renderedWidth}
            height={renderedHeight}
            preserveAspectRatio="none"
          />
          {layer.stroke === null ? null : (
            <rect
              width={layer.size.width}
              height={layer.size.height}
              fill="none"
              stroke={colorCss(layer.stroke.color)}
              strokeWidth={layer.stroke.width}
              strokeDasharray={strokeDashArray(layer.stroke)}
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

function snapMovement(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
  delta: DesignPoint,
  view: BrowserEditorContinuityProjection["view"],
  altKey: boolean,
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

  for (const other of Object.values(design.layers)) {
    if (
      other.layerId === layer.layerId ||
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
          guide: null,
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
      guide: null,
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

function beginTextEdit(layer: AuthoredTextLayer, caret = layer.text.length): void {
  updateTransient({
    textEdit: {
      layerId: layer.layerId,
      draft: layer.text,
      caret,
    },
    feedback: null,
  });
  setSelection([{ kind: "authored-layer", layerId: layer.layerId }]);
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
  const layer = findLayer(current.currentDesign, edit.layerId);

  if (layer === undefined || layer.kind !== "text") {
    updateTransient({ textEdit: null });
    return true;
  }

  const validation = validateTextDraft(layer, edit.draft);

  if (!validation.valid) {
    setFeedback(validation.reason ?? "The text draft is invalid.");
    return false;
  }

  if (layer.text !== edit.draft) {
    const next = structuredClone(current.currentDesign);
    const updatedLayer = findLayer(next, layer.layerId);

    if (updatedLayer === undefined || updatedLayer.kind !== "text") {
      throw new Error("The text layer changed before its draft could be committed.");
    }

    replaceLayer(next, layer.layerId, makeTextLayer(updatedLayer, edit.draft));
    commitDesign(next);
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
    JSON.stringify(current.currentDesign) !== JSON.stringify(gesture.design)
  ) {
    return {
      valid: false,
      reason: "The design changed before the drawing gesture completed.",
    };
  }

  const layer = createInitialLayer(
    gesture.layerId,
    gesture.tool,
    current.documentId,
    gesture.pageId,
    gesture.startPoint,
    currentPoint,
  );
  const provisional = structuredClone(gesture.design);
  const roots = rootsOfPage(provisional, gesture.pageId);
  const newLayer: AuthoredDesignLayerRecord = {
    ...layer,
    siblingOrder: roots.length,
  } as AuthoredDesignLayerRecord;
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

function commitDrawGesture(
  gesture: Extract<Gesture, { kind: "draw" }>,
  drawing: NonNullable<CanvasGesturePreviewProposal["drawing"]>,
): void {
  const current = openDraft();

  if (
    current.documentId !== gesture.documentId ||
    JSON.stringify(current.currentDesign) !== JSON.stringify(gesture.design)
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

function commitGesture(
  event: React.PointerEvent<Element>,
  svg: SVGSVGElement,
): void {
  const gesture = transientState.gesture;

  if (gesture === null || gesture.pointerId !== event.pointerId) {
    return;
  }

  const displayedProposal =
    useEditorUiStore.getState().gesturePreviewProposal;
  useEditorUiStore.getState().setGesturePreviewProposal(null);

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
      JSON.stringify(current.currentDesign) !== JSON.stringify(gesture.design) ||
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
    finishCropEdit();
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

  if (gesture.kind === "resize") {
    const responsiveProposal = displayedProposal?.responsiveLayout;
    updateTransient({ gesture: null });
    removeCapture(event);

    if (
      displayedProposal === null ||
      responsiveProposal === undefined ||
      !displayedProposal.valid
    ) {
      setFeedback(
        displayedProposal?.reason ?? "The current frame resize preview is unavailable.",
      );
      return;
    }

    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null || current.documentId !== gesture.documentId) {
      setFeedback("The resized frame's document is no longer open.");
      return;
    }

    const result = new ResponsiveLayoutProcessor(
      undefined,
      current.currentDesign,
    ).resolveGestureCommand(responsiveProposal);
    if (!result.accepted) {
      setFeedback(result.reason ?? "The frame resize could not be committed.");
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

  if (event !== undefined && event.currentTarget.hasPointerCapture(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId);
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
    setActiveTool("select");
  }

  CanvasGesturePreviewFrame.clearProposal();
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
}

function redo(): void {
  if (useDesignStore.getState().documentId === null) {
    return;
  }

  useDesignStore.temporal.getState().redo();
}

function invokeHierarchyOperation(
  operation: (processor: LayerHierarchyProcessor) => unknown,
  name: string,
): void {
  commitProcessorResult(operation(new LayerHierarchyProcessor()), name);
}

function handleDeleteSelection(
  event: React.KeyboardEvent<HTMLElement>,
  selectedIds: AuthoredDesignLayerIdentity[],
): void {
  if (
    event.key !== "Delete" ||
    transientState.textEdit !== null ||
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    (event.target instanceof HTMLElement && event.target.isContentEditable)
  ) {
    return;
  }

  const result = new LayerHierarchyProcessor().deleteSelection(selectedIds);
  commitProcessorResult(result, "Layer deletion");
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
  event: React.MouseEvent<HTMLElement>,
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
    selectedLayerIds.length > 8 ||
    new Set(selectedLayerIds).size !== selectedLayerIds.length
  ) {
    setFeedback("Boolean operations require 2–8 distinct layers.");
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
          (layer.kind === "vector-path" &&
            layer.subpaths.length > 0 &&
            layer.subpaths.every((subpath) => subpath.closed))
        ),
    )
  ) {
    setFeedback(
      "Boolean operands must be unlocked closed sibling shapes or paths.",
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
  const result = new PaperJsGeometryAdapter().computeBoolean(operation, operands);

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
  const computed = adapter.computeBoolean(booleanLayer.operation, operands);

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

  for (const layerId of [booleanId, ...booleanLayer.operandLayerIds]) {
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
      target.fitting !== "cover"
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
    setFeedback("The crop document is no longer open.");
    return;
  }

  const layer = findLayer(current.currentDesign, crop.layerId);

  if (layer === undefined || layer.kind !== "image") {
    updateTransient({ cropEdit: null, cropProposal: null });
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
      design: structuredClone(design),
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

function onCanvasPointerDown(
  event: React.PointerEvent<Element>,
  design: DesignCompositionSnapshot,
  documentId: AuthoredDocumentIdentity,
  canvasRef: React.RefObject<SVGSVGElement | null>,
): void {
  if (transientState.textEdit !== null) {
    const edit = transientState.textEdit;
    const activeText = findLayer(design, edit.layerId);

    if (activeText !== undefined && activeText.kind === "text" && !finishTextEdit()) {
      return;
    }
  }

  const svg = canvasRef.current;

  if (svg === null) {
    throw new Error("The canvas SVG element is unavailable.");
  }

  const view = useEditorUiStore.getState().continuity.view;

  if (view === undefined) {
    throw new Error("Canvas gestures require an initialized view.");
  }

  const point = screenToDesign(
    { x: event.clientX, y: event.clientY },
    svg.getBoundingClientRect(),
    view,
  );
  const tool = useEditorUiStore.getState().continuity.activeTool ?? "select";
  const activePageId = useEditorUiStore.getState().continuity.activePageId;

  if (activePageId === undefined) {
    setFeedback("Choose a page before editing the canvas.");
    return;
  }

  const page = pageOf(design, activePageId);

  if (page === undefined) {
    throw new Error("The active editor page does not exist.");
  }

  if (useEditorUiStore.getState().componentPlacementIntent !== null) {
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
    vectorEditTarget !== null &&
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

  const resizeHandle = (event.target as Element).closest<SVGElement>(
    "[data-frame-resize-handle]",
  );
  const resizeLayerId = resizeHandle?.getAttribute(
    "data-frame-resize-handle",
  ) as AuthoredDesignLayerIdentity | null | undefined;
  const resizeLayer =
    resizeLayerId === null || resizeLayerId === undefined
      ? undefined
      : findLayer(design, resizeLayerId);
  if (resizeLayerId !== null && resizeLayerId !== undefined) {
    if (resizeLayer === undefined || resizeLayer.kind !== "frame") {
      setFeedback("The selected frame cannot be resized.");
      return;
    }
    if (resizeLayer.locked) {
      setFeedback(`Layer ${resizeLayer.name} is locked.`);
      return;
    }

    const geometry = layerBounds(
      design,
      resizeLayer.layerId,
      new SharedTextLayoutRules(),
    );
    updateTransient({
      gesture: {
        kind: "resize",
        pointerId: event.pointerId,
        startPoint: inverseTransformPoint(
          worldMatrix(design, resizeLayer.layerId),
          point,
        ),
        layerId: resizeLayer.layerId,
        documentId,
        design: structuredClone(design),
      },
      feedback: null,
    });
    setCanvasGesturePreview({ [resizeLayer.layerId]: geometry });
    event.currentTarget.setPointerCapture(event.pointerId);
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
        design: structuredClone(design),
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

  if (tool === "hand" || event.button === 1) {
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

  if (
    tool === "select" &&
    useEditorUiStore.getState().continuity.mode === "prototype"
  ) {
    const sourceElement = (event.target as Element).closest<SVGGElement>(
      "[data-layer-id]",
    );
    const sourceLayerId = sourceElement?.getAttribute("data-layer-id") as
      | AuthoredDesignLayerIdentity
      | undefined;

    if (sourceLayerId === undefined) {
      setFeedback("Select an eligible screen or hotspot to configure its interaction.");
      return;
    }

    const result = new PrototypeConfigurationProcessor().selectEligibleSource(
      sourceLayerId,
    );
    setFeedback(
      result.accepted
        ? null
        : result.issue?.message ?? "The selected layer cannot own an interaction.",
    );
    return;
  }

  if (tool === "pen") {
    return;
  }

  const target = (event.target as Element).closest<SVGGElement>(
    "[data-layer-id]",
  );
  const rawLayerId = target?.getAttribute("data-layer-id") as
    | AuthoredDesignLayerIdentity
    | null;
  const rawLayer =
    rawLayerId === null ? undefined : findLayer(design, rawLayerId);
  const containingMask =
    rawLayerId === null
      ? undefined
      : Object.values(design.layers).find(
          (candidate): candidate is Extract<
            AuthoredDesignLayerRecord,
            { kind: "mask-group" }
          > =>
            candidate.kind === "mask-group" &&
            (candidate.boundaryLayerId === rawLayerId ||
              candidate.contentLayerIds.includes(rawLayerId)),
        );
  const maskContextId = useEditorUiStore.getState().maskChildEditContext;
  const outsideMaskChildContext =
    containingMask !== undefined && containingMask.layerId !== maskContextId;
  const occurrenceInstanceId = outsideMaskChildContext
    ? null
    : target?.getAttribute("data-component-instance-id");
  const occurrenceDescendantId =
    outsideMaskChildContext
      ? null
      : target?.getAttribute("data-logical-descendant-id");
  const layerId = outsideMaskChildContext
    ? containingMask.layerId
    : rawLayerId;
  const layer = outsideMaskChildContext
    ? containingMask
    : rawLayer;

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
    selectVectorAnchorInEditContext(vectorId, subpathIndex, anchorIndex);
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
        startPoint,
        design: structuredClone(design),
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
    if (layerId === crop.layerId && layer?.kind === "image") {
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

  if (
    occurrenceInstanceId !== null &&
    occurrenceInstanceId !== undefined &&
    occurrenceDescendantId !== null &&
    occurrenceDescendantId !== undefined &&
    layer !== undefined
  ) {
    const resolved = new ReusableComponentProcessor().resolveInstanceHit({
      instanceId: occurrenceInstanceId as AuthoredDesignLayerIdentity,
      descendantId:
        occurrenceDescendantId as LogicalComponentDescendantIdentity,
    });
    if (resolved !== undefined) {
      setSelection([resolved]);
    }
    return;
  }

  if (tool === "select" && layer !== undefined) {
    const selection = useEditorUiStore.getState().continuity.selection ?? [];
    if (event.shiftKey) {
      const alreadySelected = selection.some(
        (reference) =>
          reference.kind === "authored-layer" &&
          reference.layerId === layer.layerId,
      );
      setSelection(
        alreadySelected
          ? selection.filter(
              (reference) =>
                reference.kind !== "authored-layer" ||
                reference.layerId !== layer.layerId,
            )
          : [...selection, { kind: "authored-layer", layerId: layer.layerId }],
      );
    } else {
      setSelection([{ kind: "authored-layer", layerId: layer.layerId }]);
    }

    if (!layer.locked) {
      const initialBounds = layerBounds(
        design,
        layer.layerId,
        new SharedTextLayoutRules(),
      );
      setCanvasGesturePreview({ [layer.layerId]: initialBounds });
      updateTransient({
        gesture: {
          kind: "move",
          pointerId: event.pointerId,
          startClient: { x: event.clientX, y: event.clientY },
          startPoint: point,
          layerId: layer.layerId,
          documentId,
          design: structuredClone(design),
        },
        feedback: null,
      });
      event.currentTarget.setPointerCapture(event.pointerId);
    }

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
      design: structuredClone(design),
    };
    updateTransient({ gesture: marqueeGesture, feedback: null });
    publishMarqueeGestureProposal(marqueeGesture, point);
    event.currentTarget.setPointerCapture(event.pointerId);
    return;
  }

  if (
    tool === "frame" ||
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
      design: structuredClone(design),
    };
    updateTransient({
      gesture: drawingGesture,
      feedback: null,
    });
    publishDrawGestureProposal(drawingGesture, point);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
}

function onCanvasPointerMove(
  event: React.PointerEvent<Element>,
  canvasRef: React.RefObject<SVGSVGElement | null>,
): void {
  const gesture = transientState.gesture;

  if (gesture === null) {
    const state = useEditorUiStore.getState();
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
    if (vectorEditTarget !== null) {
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
    const activeView = state.continuity.view ?? view;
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

  const svg = canvasRef.current;

  if (svg === null) {
    throw new Error("The canvas SVG element is unavailable.");
  }

  if (gesture.kind !== "pan") {
    applyGestureEdgeAutoPan(event, svg);
  }
  const point = screenToDesign(
    { x: event.clientX, y: event.clientY },
    svg.getBoundingClientRect(),
    useEditorUiStore.getState().continuity.view!,
  );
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

  if (gesture.kind === "marquee") {
    const updated = { ...gesture, currentPoint: point };
    updateTransient({ gesture: updated, snapCandidate: null });
    publishMarqueeGestureProposal(updated, point);
    return;
  }

  if (gesture.kind === "draw") {
    updateTransient({
      gesture: { ...gesture, currentPoint: point },
      snapCandidate: null,
    });
    publishDrawGestureProposal(gesture, point);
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
      subpaths[gesture.subpathIndex]!.anchors[gesture.anchorIndex] = {
        ...anchor,
        point: localPoint,
      };
    } else {
      const offset = {
        x: localPoint.x - anchor.point.x,
        y: localPoint.y - anchor.point.y,
      };
      subpaths[gesture.subpathIndex]!.anchors[gesture.anchorIndex] = {
        ...anchor,
        [gesture.part]: offset,
      };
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

  if (gesture.kind === "resize") {
    const frame = findLayer(gesture.design, gesture.layerId);
    if (frame === undefined || frame.kind !== "frame") {
      setFeedback("The frame changed before resizing completed.");
      return;
    }

    const localPoint = inverseTransformPoint(
      worldMatrix(gesture.design, frame.layerId),
      point,
    );
    const delta = {
      x: localPoint.x - gesture.startPoint.x,
      y: localPoint.y - gesture.startPoint.y,
    };
    const size = {
      width: Math.max(1, frame.size.width + delta.x),
      height: Math.max(1, frame.size.height + delta.y),
    };
    const rawCandidate = structuredClone(gesture.design);
    replaceLayer(rawCandidate, frame.layerId, { ...frame, size });
    const bounds = {
      x: frame.transform.x,
      y: frame.transform.y,
      width: size.width,
      height: size.height,
    };
    const result = new ResponsiveLayoutProcessor(
      undefined,
      gesture.design,
    ).resolvePlacementProposal({
      frameId: frame.layerId,
      size,
      fixedAxes: ["width", "height"],
    });
    const maskContextId = useEditorUiStore.getState().maskChildEditContext;
    const maskForResize =
      maskContextId === null
        ? undefined
        : findLayer(gesture.design, maskContextId);
    const activeResizeMask =
      maskForResize !== undefined &&
      maskForResize.kind === "mask-group" &&
      (maskForResize.boundaryLayerId === frame.layerId ||
        maskForResize.contentLayerIds.includes(frame.layerId))
        ? maskForResize
        : undefined;
    const maskProposalFor = (
      candidate: DesignCompositionSnapshot,
    ): MaskPreviewProposal | undefined => {
      const mask =
        maskContextId === null
          ? undefined
          : findLayer(candidate, maskContextId);
      return mask !== undefined &&
        mask.kind === "mask-group" &&
        (mask.boundaryLayerId === frame.layerId ||
          mask.contentLayerIds.includes(frame.layerId))
        ? {
            snapshot: candidate,
            boundaryLayerId: mask.boundaryLayerId,
            contentLayerIds: [...mask.contentLayerIds],
          }
        : undefined;
    };

    if (!result.accepted) {
      useEditorUiStore.getState().setGesturePreviewProposal({
        geometry: { [frame.layerId]: bounds },
        valid: false,
        reason: result.reason ?? "The frame resize is invalid.",
        ...(activeResizeMask !== undefined
          ? {
              mask: {
                snapshot: rawCandidate,
                boundaryLayerId: activeResizeMask.boundaryLayerId,
                contentLayerIds: [...activeResizeMask.contentLayerIds],
              },
            }
          : {}),
      });
      CanvasGesturePreviewFrame.requestAnimationFrame();
      return;
    }

    const candidateDesign = result.resolvedProposal?.design ?? rawCandidate;
    const geometry = result.resolvedProposal?.resolvedGeometry ?? {
      [frame.layerId]: bounds,
    };
    const maskProposal = maskProposalFor(candidateDesign);
    useEditorUiStore.getState().setGesturePreviewProposal({
      geometry,
      valid: true,
      responsiveLayout: {
        kind: "responsive-layout-gesture",
        baseDesign: gesture.design,
        candidateDesign,
      },
      ...(maskProposal === undefined ? {} : { mask: maskProposal }),
    });
    CanvasGesturePreviewFrame.requestAnimationFrame();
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
    );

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
    const candidateDesign = structuredClone(gesture.design);
    replaceLayer(candidateDesign, layer.layerId, {
      ...layer,
      transform: {
        ...layer.transform,
        x: layer.transform.x + snapped.delta.x,
        y: layer.transform.y + snapped.delta.y,
      },
    });
    const proposedGeometry = {
      [gesture.layerId]: {
        ...bounds,
        x: bounds.x + snapped.delta.x,
        y: bounds.y + snapped.delta.y,
      },
    };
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

function renderTree(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
  parentId: AuthoredDesignLayerIdentity | null,
  expanded: ReadonlySet<string>,
  selection: EditorLayerSelectionReference[],
  hierarchyProposal: HierarchyPreviewProposal | undefined,
  onSelect: (
    event: React.MouseEvent<HTMLElement>,
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ) => void,
  onVisibility: (event: React.MouseEvent<HTMLElement>, id: AuthoredDesignLayerIdentity) => void,
  onLock: (event: React.MouseEvent<HTMLElement>, id: AuthoredDesignLayerIdentity) => void,
  onRename: (id: AuthoredDesignLayerIdentity) => void,
  renameId: AuthoredDesignLayerIdentity | null,
  renameDraft: string,
  setRenameDraft: (value: string) => void,
  commitRename: (id: AuthoredDesignLayerIdentity, name: string) => void,
): React.ReactNode {
  const siblings =
    parentId === null
      ? rootsOfPage(design, pageId)
      : childrenOf(design, parentId);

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
    const siblingsBefore = siblings
      .filter(
        (candidate) =>
          candidate.siblingOrder < layer.siblingOrder &&
          !hierarchyProposal?.draggedLayerIds.includes(candidate.layerId),
      )
      .length;
    const isInsertionBefore =
      hierarchyProposal?.valid === true &&
      hierarchyProposal.destinationParentLayerId === layer.parentLayerId &&
      hierarchyProposal.siblingOrder === siblingsBefore &&
      !hierarchyProposal.draggedLayerIds.includes(layer.layerId);

    return (
      <React.Fragment key={layer.layerId}>
        <Box
          role="treeitem"
          aria-selected={selected}
          aria-expanded={hasChildren ? expanded.has(layer.layerId) : undefined}
          data-layer-row={layer.layerId}
          onClick={(event) => onSelect(event, layer.layerId)}
          draggable={!layer.locked}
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
            minHeight: 30,
            pl: parentId === null ? 1 : 2,
            pr: 0.5,
            bgcolor:
              isDropContainer || selected ? "action.selected" : "transparent",
            borderTop: isInsertionBefore ? "2px solid" : undefined,
            borderBottom: isDropContainer ? "2px solid" : undefined,
            borderColor: "primary.main",
            outline: isDropContainer ? "1px solid" : undefined,
            "&:hover": { bgcolor: "action.hover" },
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
            >
              <span aria-hidden="true">{layer.visible ? "◉" : "○"}</span>
            </IconButton>
          </Tooltip>
          <Tooltip title={layer.locked ? "Unlock layer" : "Lock layer"}>
            <IconButton
              size="small"
              aria-label={layer.locked ? "Unlock layer" : "Lock layer"}
              onClick={(event) => onLock(event, layer.layerId)}
            >
              <span aria-hidden="true">{layer.locked ? "▣" : "□"}</span>
            </IconButton>
          </Tooltip>
        </Box>
        {hasChildren && expanded.has(layer.layerId) ? (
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
  if (showEndInsertion) {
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
  const definition = Object.values(design.componentDefinitions).find(
    (candidate) => candidate.definitionId === definitionId,
  );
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
    event: React.MouseEvent<HTMLElement>,
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ) => void,
  depth = 0,
): React.ReactNode[] {
  return childrenOf(design, parentId).flatMap((layer) => {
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
        aria-selected={selected}
        aria-expanded={descendants.length > 0 ? expanded.has(layer.layerId) : undefined}
        data-layer-row={`${instance.layerId}:${target.descendantId}`}
        data-component-instance-id={instance.layerId}
        data-logical-descendant-id={target.descendantId}
        onClick={(event) => onSelect(event, target)}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          minHeight: 30,
          pl: 2 + depth,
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
        <Typography variant="body2" noWrap title={layer.name} sx={{ minWidth: 0, flex: 1 }}>
          {layer.name}
        </Typography>
      </Box>
    );

    const nested =
      descendants.length > 0 && expanded.has(layer.layerId)
        ? renderComponentOccurrenceTree(
            design,
            instance,
            layer.layerId,
            expanded,
            selection,
            onSelect,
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

function fitBounds(
  bounds: DesignRect,
  viewport: DesignSize,
  padding = 32,
): BrowserEditorContinuityProjection["view"] {
  if (bounds.width === 0 && bounds.height === 0) {
    return { center: { x: 0, y: 0 }, zoomPercent: 100 };
  }

  const usableWidth = Math.max(1, viewport.width - padding * 2);
  const usableHeight = Math.max(1, viewport.height - padding * 2);
  const scale = Math.min(
    usableWidth / Math.max(bounds.width, 1),
    usableHeight / Math.max(bounds.height, 1),
  );

  return {
    center: {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    },
    zoomPercent: Math.max(10, Math.min(800, scale * 100)),
  };
}

function activePageBounds(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
): DesignRect | null {
  const textRules = new SharedTextLayoutRules();
  const layers = Object.values(design.layers).filter(
    (layer) => layer.pageId === pageId && layer.parentLayerId === null,
  );
  const visible = layers.filter((layer) => effectiveVisible(design, layer));

  if (visible.length === 0) {
    return null;
  }

  const bounds = visible.map((layer) =>
    layerBounds(design, layer.layerId, textRules),
  );
  const left = Math.min(...bounds.map((bound) => bound.x));
  const top = Math.min(...bounds.map((bound) => bound.y));
  const right = Math.max(...bounds.map((bound) => bound.x + bound.width));
  const bottom = Math.max(...bounds.map((bound) => bound.y + bound.height));

  return { x: left, y: top, width: right - left, height: bottom - top };
}

function handleFitPageContent(svg: SVGSVGElement | null): void {
  const current = openDraft();
  const pageId = useEditorUiStore.getState().continuity.activePageId;

  if (pageId === undefined) {
    setFeedback("Choose a page before fitting its content.");
    return;
  }

  const pageBounds = activePageBounds(current.currentDesign, pageId);
  const rect = svg?.getBoundingClientRect();

  if (rect === undefined) {
    throw new Error("The canvas viewport is unavailable.");
  }

  if (pageBounds === null) {
    setView({ center: { x: 0, y: 0 }, zoomPercent: 100 });
    setFeedback(null);
    return;
  }

  setView(
    fitBounds(
      pageBounds,
      { width: rect.width, height: rect.height },
    ),
  );
  setFeedback(null);
}

function handleFitSelection(svg: SVGSVGElement | null): void {
  const current = openDraft();
  const selection = useEditorUiStore.getState().continuity.selection ?? [];

  if (selection.length === 0) {
    return;
  }

  const ids = selectedAuthoredLayerIds(selection);
  if (ids.length === 0) {
    setFeedback("The selected component descendant has no independent fit bounds.");
    return;
  }

  const bounds = ids.map((id) =>
    layerBounds(current.currentDesign, id, new SharedTextLayoutRules()),
  );
  const left = Math.min(...bounds.map((bound) => bound.x));
  const top = Math.min(...bounds.map((bound) => bound.y));
  const right = Math.max(...bounds.map((bound) => bound.x + bound.width));
  const bottom = Math.max(...bounds.map((bound) => bound.y + bound.height));
  const rect = svg?.getBoundingClientRect();

  if (rect === undefined) {
    throw new Error("The canvas viewport is unavailable.");
  }

  setView(
    fitBounds(
      { x: left, y: top, width: right - left, height: bottom - top },
      { width: rect.width, height: rect.height },
    ),
  );
}

function handleZoomAt(
  svg: SVGSVGElement | null,
  nextZoom: number,
  anchor?: DesignPoint,
): void {
  const view = useEditorUiStore.getState().continuity.view;
  const rect = svg?.getBoundingClientRect();

  if (view === undefined || rect === undefined) {
    setFeedback("The canvas view is not initialized.");
    return;
  }

  if (!Number.isFinite(nextZoom) || nextZoom < 10 || nextZoom > 800) {
    setFeedback("Zoom must be between 10% and 800%.");
    return;
  }

  const focus = anchor ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  const designPoint = screenToDesign(focus, rect, view);
  const scale = nextZoom / 100;

  setView({
    zoomPercent: nextZoom,
    center: {
      x: designPoint.x - (focus.x - rect.left - rect.width / 2) / scale,
      y: designPoint.y - (focus.y - rect.top - rect.height / 2) / scale,
    },
  });
  setFeedback(null);
}

function handleWheel(
  event: React.WheelEvent<Element>,
  svg: SVGSVGElement | null,
): void {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    const current = useEditorUiStore.getState().continuity.view;

    if (current === undefined) {
      return;
    }

    const nextZoom = Math.max(
      10,
      Math.min(800, current.zoomPercent * Math.exp(-event.deltaY * 0.002)),
    );
    handleZoomAt(svg, nextZoom, { x: event.clientX, y: event.clientY });
    return;
  }

  event.preventDefault();

  const view = useEditorUiStore.getState().continuity.view;

  if (view === undefined) {
    return;
  }

  const scale = view.zoomPercent / 100;
  setView({
    ...view,
    center: {
      x: view.center.x + event.deltaX / scale,
      y: view.center.y + event.deltaY / scale,
    },
  });
}

function handleEscape(event: KeyboardEvent): void {
  if (event.key !== "Escape") {
    return;
  }

  if (transientState.gesture !== null) {
    event.preventDefault();
    cancelGesture();
    return;
  }

  if (transientState.textEdit !== null) {
    event.preventDefault();
    updateTransient({ textEdit: null, feedback: null });
    return;
  }

  if (transientState.cropEdit !== null) {
    event.preventDefault();
    updateTransient({ cropEdit: null, cropProposal: null, feedback: null });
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
    useEditorUiStore.setState({
      vectorEditTarget: null,
      selectedVectorAnchor: null,
      hoveredVectorSegment: null,
    });
    setFeedback(null);
    return;
  }

  if ((useEditorUiStore.getState().continuity.activeTool ?? "select") !== "select") {
    setActiveTool("select");
  }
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

function handleSpaceKeyDown(event: React.KeyboardEvent<Element>): void {
  if (
    event.code !== "Space" ||
    event.repeat ||
    transientState.textEdit !== null ||
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    (event.target instanceof HTMLElement && event.target.isContentEditable)
  ) {
    return;
  }

  const state = useEditorUiStore.getState();
  const previous = state.continuity.activeTool ?? "select";

  useEditorUiStore.setState((current) => ({
    previousToolForSpacePan: previous,
    continuity: { ...current.continuity, activeTool: "hand" },
  }));
  event.preventDefault();
}

function handleSpaceKeyUp(event: React.KeyboardEvent<Element>): void {
  if (event.code !== "Space") {
    return;
  }

  const state = useEditorUiStore.getState();
  const previous = state.previousToolForSpacePan;

  if (previous === null) {
    return;
  }

  useEditorUiStore.setState((current) => ({
    previousToolForSpacePan: null,
    continuity: { ...current.continuity, activeTool: previous },
  }));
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

  if (current.currentDesign.pages.length >= 5) {
    setFeedback("A document cannot contain more than five pages.");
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

function navigateToMainComponent(instanceId: AuthoredDesignLayerIdentity): void {
  const result = new ReusableComponentProcessor().resolveMainDefinition(instanceId);

  if (!result.found) {
    setFeedback("The main component definition is unavailable.");
    return;
  }

  const definition = Object.values(openDraft().currentDesign.componentDefinitions)
    .find((candidate) => candidate.definitionId === result.definitionId);

  if (definition === undefined) {
    setFeedback("The main component definition is unavailable.");
    return;
  }

  const root = findLayer(openDraft().currentDesign, definition.rootLayerId);

  if (root === undefined) {
    setFeedback("The main component root is unavailable.");
    return;
  }

  const view = useEditorUiStore.getState().continuity.view;

  if (view === undefined) {
    throw new Error("Component navigation requires an initialized view.");
  }

  const bounds = layerBounds(
    openDraft().currentDesign,
    root.layerId,
    new SharedTextLayoutRules(),
  );

  writeContinuity({
    activePageId: result.pageId,
    selection: [{ kind: "authored-layer", layerId: root.layerId }],
    view: {
      center: {
        x: bounds.x + bounds.width / 2,
        y: bounds.y + bounds.height / 2,
      },
      zoomPercent: view.zoomPercent,
    },
  });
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

function handleCanvasClick(event: React.MouseEvent<SVGSVGElement>): void {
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
    return;
  }

  if (useEditorUiStore.getState().continuity.activeTool === "pen") {
    const state = useEditorUiStore.getState();
    const pageId = state.continuity.activePageId;
    const view = state.continuity.view;

    if (pageId === undefined || view === undefined) {
      setFeedback("Choose an initialized page and viewport before drawing a path.");
      return;
    }

    const point = screenToDesign(
      { x: event.clientX, y: event.clientY },
      event.currentTarget.getBoundingClientRect(),
      view,
    );
    const current = state.penPathProposal;

    if (current !== null && current.pageId !== pageId) {
      setFeedback("Finish or cancel the current Pen path before drawing on another page.");
      return;
    }

    const activeDraft =
      current !== null && current.pageId === pageId ? current : null;
    const firstAnchor = activeDraft?.anchors[0];
    const scale = view.zoomPercent / 100;

    if (
      activeDraft !== null &&
      activeDraft.anchors.length >= 3 &&
      firstAnchor !== undefined &&
      Math.hypot(
        (point.x - firstAnchor.point.x) * scale,
        (point.y - firstAnchor.point.y) * scale,
      ) <= 5
    ) {
      useEditorUiStore.getState().setPenPathProposal({
        ...activeDraft,
        pointerPosition: null,
        closed: true,
      });
      CanvasEditingController.finishPenPath();
      return;
    }

    const anchor: VectorAnchor = {
      point,
      incomingHandle: null,
      outgoingHandle: null,
      type: "corner",
    };
    useEditorUiStore.getState().setPenPathProposal({
      pageId,
      anchors: [...(activeDraft?.anchors ?? []), anchor],
      pointerPosition: null,
      closed: false,
    });
    setFeedback(null);
    return;
  }

  const target = (event.target as Element).closest<SVGGElement>(
    "[data-layer-id]",
  );
  const layerId = target?.getAttribute("data-layer-id");

  if (layerId === undefined || layerId === null) {
    return;
  }

  const layer = findLayer(
    openDraft().currentDesign,
    layerId as AuthoredDesignLayerIdentity,
  );

  if (layer === undefined || !effectiveVisible(openDraft().currentDesign, layer)) {
    return;
  }

  const instanceId = target?.getAttribute("data-component-instance-id");
  const descendantId = target?.getAttribute("data-logical-descendant-id");
  const componentHit =
    instanceId === null || instanceId === undefined
      ? undefined
      : new ReusableComponentProcessor().resolveInstanceHit({
          instanceId: instanceId as AuthoredDesignLayerIdentity,
          ...(descendantId === null || descendantId === undefined
            ? {}
            : {
                descendantId:
                  descendantId as LogicalComponentDescendantIdentity,
              }),
        });

  if (
    componentHit !== undefined
  ) {
    setSelection([componentHit]);
  } else {
    setSelection([{ kind: "authored-layer", layerId: layer.layerId }]);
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
  });
  useEditorUiStore.getState().setHoveredVectorSegment(null);
  setFeedback(null);
}

function selectVectorAnchorInEditContext(
  vectorId: AuthoredDesignLayerIdentity,
  subpathIndex: number,
  anchorIndex: number,
): void {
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
    return;
  }

  useEditorUiStore.setState({
    selectedVectorAnchor: { vectorId, subpathIndex, anchorIndex },
  });
  setFeedback(null);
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
): void {
  const validation = validateSubpaths(subpaths);

  if (validation !== null) {
    setFeedback(validation);
    return;
  }

  const current = openDraft();
  const vector = findLayer(current.currentDesign, vectorId);

  if (vector === undefined || vector.kind !== "vector-path") {
    setFeedback("The edited vector path is no longer available.");
    return;
  }

  const next = structuredClone(current.currentDesign);
  const updated = findLayer(next, vectorId);

  if (updated === undefined || updated.kind !== "vector-path") {
    throw new Error("The vector path changed during validation.");
  }

  replaceLayer(next, vectorId, { ...updated, subpaths });
  commitDesign(next);
  useEditorUiStore.setState({ selectedVectorAnchor: null });
  useEditorUiStore.getState().setHoveredVectorSegment(null);
  setFeedback(null);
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
    revealHierarchyLocation(selectedIds);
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
    baseDesign: structuredClone(design),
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
): Array<{ screenPosition: number; designCoordinate: number; label: string }> {
  if (view === undefined || length <= 0) {
    return [];
  }

  const scale = view.zoomPercent / 100;
  const interval = Math.max(1, useEditorUiStore.getState().continuity.grid.spacing);
  const center = axis === "horizontal" ? view.center.x : view.center.y;
  const firstVisible = center - length / (2 * scale);
  const first = Math.ceil(firstVisible / interval) * interval;
  const count = Math.ceil(length / (interval * scale)) + 1;

  return Array.from({ length: count }, (_, index) => {
    const designCoordinate = first + index * interval;
    return {
      screenPosition: length / 2 + (designCoordinate - center) * scale,
      designCoordinate,
      label: String(Number(designCoordinate.toFixed(2))),
    };
  });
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

export function CanvasEditingController({
  onPresent,
}: {
  onPresent(): void;
}): React.ReactElement {
  const queryClient = useQueryClient();
  const transient = React.useSyncExternalStore(
    subscribeTransient,
    getTransientSnapshot,
    getTransientSnapshot,
  );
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
  const penPathProposal = useEditorUiStore((state) => state.penPathProposal);
  const vectorEditTarget = useEditorUiStore((state) => state.vectorEditTarget);
  const selectedVectorAnchor = useEditorUiStore(
    (state) => state.selectedVectorAnchor,
  );
  const hoveredVectorSegment = useEditorUiStore(
    (state) => state.hoveredVectorSegment,
  );
  const maskChildEditContext = useEditorUiStore(
    (state) => state.maskChildEditContext,
  );
  const canvasRef = React.useRef<SVGSVGElement | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const panelGroupRef = React.useRef<ImperativePanelGroupHandle | null>(null);
  const leftPanelRef = React.useRef<ImperativePanelHandle | null>(null);
  const rightPanelRef = React.useRef<ImperativePanelHandle | null>(null);
  const leftPanelContentsRef = React.useRef<HTMLDivElement | null>(null);
  const layerTreeScrollTopRef = React.useRef(0);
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
  const textRules = React.useMemo(() => new SharedTextLayoutRules(), []);
  const geometryAdapter = React.useMemo(
    () => new PaperJsGeometryAdapter(),
    [],
  );
  const expandedLayerIds = React.useMemo(
    () => new Set(continuity.expandedLayerIds ?? []),
    [continuity.expandedLayerIds],
  );
  const [imageUrls, setImageUrls] = React.useState<
    Map<string, CanvasImageAsset>
  >(() => new Map());
  const [gridDraft, setGridDraft] = React.useState(
    String(continuity.grid.spacing),
  );
  const [pageNameDraft, setPageNameDraft] = React.useState("");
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
    if (projection === null) {
      setImageUrls((current) => {
        for (const image of current.values()) {
          URL.revokeObjectURL(image.href);
        }
        return new Map();
      });
      return;
    }

    let active = true;
    const created = new Map<string, CanvasImageAsset>();

    const loadImages = async (): Promise<void> => {
      for (const sourceId of projection.currentDesign.imageSourceIds) {
        const content = await imageAssets.readSourceBytes(sourceId);
        if (content.sourceId !== sourceId) {
          throw new Error("The authorized image content belongs to a different source.");
        }

        if (!active) {
          return;
        }

        const bytes = new Uint8Array(content.bytes.byteLength);
        bytes.set(content.bytes);
        const blob = new Blob([bytes], { type: content.mediaType });
        const bitmap = await createImageBitmap(blob);
        const dimensions = { width: bitmap.width, height: bitmap.height };
        bitmap.close();

        if (!active) {
          return;
        }

        created.set(sourceId, {
          href: URL.createObjectURL(blob),
          ...dimensions,
        });
      }

      if (active) {
        setImageUrls((previous) => {
          for (const image of previous.values()) {
            URL.revokeObjectURL(image.href);
          }
          return created;
        });
      }
    };

    void loadImages().catch((error: unknown) => {
      if (active && error instanceof Error) {
        setFeedback(error.message);
      } else if (!(error instanceof Error)) {
        throw error;
      }
    });

    return () => {
      active = false;
      for (const image of created.values()) {
        URL.revokeObjectURL(image.href);
      }
    };
  }, [imageAssets, projection]);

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

      handleEscape(event);
      handleUndoRedoShortcut(event);
    };
    const onVisibilityChange = (): void => {
      if (document.visibilityState === "hidden" && transientState.gesture !== null) {
        cancelGesture();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      for (const image of imageUrls.values()) {
        URL.revokeObjectURL(image.href);
      }
    };
  }, [imageUrls]);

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
  const rootInstancePath: ReadonlySet<string> = new Set();
  const booleanOperandIds = new Set(
    Object.values(design.layers).flatMap((layer) =>
      layer.kind === "boolean" ? layer.operandLayerIds : [],
    ),
  );
  const activePageId = continuity.activePageId;
  const activePage =
    activePageId === undefined ? undefined : pageOf(design, activePageId);
  const currentView = continuity.view;
  const toolState = renderToolState();
  const selectedIds = selectedAuthoredLayerIds(continuity.selection ?? []);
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
  const viewportRect = canvasRef.current?.getBoundingClientRect();
  const viewportSize: DesignSize = {
    width: viewportRect?.width ?? 1000,
    height: viewportRect?.height ?? 700,
  };
  const grid = currentGridPresentation(currentView);
  const rulerTicks = renderRulerTicks(currentView, viewportSize.width);
  const verticalRulerTicks = renderRulerTicks(
    currentView,
    viewportSize.height,
    "vertical",
  );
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

  const selectedPageName =
    activePage === undefined ? "" : activePage.name;
  const expandedPanelSizes = editorPanelLayoutPercentages(
    continuity.panels,
    panelGroupWidth,
    true,
  );
  const panelMinimumSizes = editorPanelMinimumPercentages(panelGroupWidth);
  const editorNotices: FeedbackToastNotice[] = [];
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
    <Box
      ref={rootRef}
      data-canvas-controller-root="true"
      sx={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        bgcolor: "background.default",
      }}
    >
      <Box
        sx={{
          flexShrink: 0,
          borderBottom: "1px solid",
          borderColor: "divider",
          bgcolor: "background.paper",
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          spacing={0.5}
          role="group"
          aria-label="Design tools and actions"
          sx={{
            minHeight: 46,
            px: { xs: 1, md: 1.5 },
            py: 0.5,
            flexWrap: "nowrap",
            overflowX: "auto",
            overscrollBehaviorX: "contain",
            scrollbarWidth: "thin",
            "& > .MuiButton-root": { flexShrink: 0, whiteSpace: "nowrap" },
          }}
        >
        <Button size="small" onClick={confirmBackToDocuments}>
          Documents
        </Button>
        <Divider orientation="vertical" flexItem />
        {(
          ["select", "hand", "frame", "rectangle", "ellipse", "polygon", "line", "pen", "text", "image"] as const
        ).map((tool) => (
          <Tooltip key={tool} title={tool[0]?.toUpperCase() + tool.slice(1)}>
            <IconButton
              aria-label={tool}
              aria-pressed={toolState.activeTool === tool}
              onClick={() => setActiveTool(tool)}
              size="small"
              sx={{
                position: "relative",
                width: 36,
                height: 36,
                flexShrink: 0,
                color:
                  toolState.activeTool === tool ? "primary.dark" : "text.secondary",
                border: "1px solid",
                borderColor:
                  toolState.activeTool === tool
                    ? "var(--df-accent-border)"
                    : "transparent",
                bgcolor:
                  toolState.activeTool === tool
                    ? "var(--df-accent-soft)"
                    : "transparent",
                "&:hover": {
                  borderColor: "var(--df-accent-border)",
                  bgcolor: "var(--df-accent-hover)",
                },
              }}
            >
              <DrawingToolGlyph tool={tool} />
              <Box
                component="span"
                sx={{
                  position: "absolute",
                  width: 1,
                  height: 1,
                  p: 0,
                  m: -1,
                  overflow: "hidden",
                  clip: "rect(0, 0, 0, 0)",
                  whiteSpace: "nowrap",
                  border: 0,
                }}
              >
                {tool}
              </Box>
            </IconButton>
          </Tooltip>
        ))}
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
        <Divider orientation="vertical" flexItem />
        <Button size="small" onClick={undo}>Undo</Button>
        <Button size="small" onClick={redo}>Redo</Button>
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
        <Button
          size="small"
          onClick={onPresent}
        >
          Present
        </Button>
        <Button
          size="small"
          onClick={() => new PrototypeConfigurationProcessor().enterPrototypeMode()}
        >
          Prototype
        </Button>
        <Box sx={{ flex: 1, minWidth: 12 }} />
        <Stack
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
        </Stack>
        <Divider />
        <Stack
          direction="row"
          alignItems="center"
          spacing={0.5}
          sx={{
            minHeight: 42,
            px: { xs: 1, md: 1.5 },
            py: 0.5,
            flexWrap: "nowrap",
            overflowX: "auto",
            overscrollBehaviorX: "contain",
            scrollbarWidth: "thin",
            "& > .MuiButton-root": { flexShrink: 0, whiteSpace: "nowrap" },
          }}
          role="group"
          aria-label="Canvas view controls"
        >
        <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, flexShrink: 0 }}>
          View
        </Typography>
        <Divider orientation="vertical" flexItem />
        <Tooltip title="Zoom in">
        <IconButton aria-label="Zoom in" size="small" onClick={() => handleZoomAt(canvasRef.current, (currentView?.zoomPercent ?? 100) * 1.2)}>
          +
        </IconButton>
        </Tooltip>
        <Tooltip title="Zoom out">
        <IconButton aria-label="Zoom out" size="small" onClick={() => handleZoomAt(canvasRef.current, (currentView?.zoomPercent ?? 100) / 1.2)}>
          −
        </IconButton>
        </Tooltip>
        <TextField
          size="small"
          type="number"
          value={currentView?.zoomPercent ?? 100}
          onChange={(event) => {
            const value = Number(event.currentTarget.value);
            if (
              event.currentTarget.value.trim() === "" ||
              !Number.isFinite(value) ||
              value < 10 ||
              value > 800
            ) {
              setFeedback("Zoom must be between 10% and 800%.");
              return;
            }
            updateViewZoom(value);
          }}
          inputProps={{
            min: 10,
            max: 800,
            "aria-label": "Zoom percentage",
          }}
          sx={{ width: 88 }}
        />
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
        </Stack>
      </Box>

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
              <Stack direction="row" alignItems="center" spacing={0.5} sx={{ p: 0.75 }}>
                <Typography variant="subtitle2" sx={{ flex: 1 }}>Pages</Typography>
                <Tooltip title="Add page">
                  <Button aria-label="Add page" size="small" onClick={createPage}>
                    +
                  </Button>
                </Tooltip>
              </Stack>
              <Box sx={{ overflow: "auto", maxHeight: "35%", px: 0.5 }}>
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
                    <Box
                      draggable
                      onDragStart={(event) => beginPageReorder(page.pageId, event)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          cancelPageReorder();
                        }
                      }}
                      onClick={() => switchPage(page.pageId)}
                      sx={{ minWidth: 0, flex: 1, cursor: "pointer" }}
                    >
                      <Typography variant="body2" noWrap>
                        {page.name}
                      </Typography>
                    </Box>
                    <IconButton
                      size="small"
                      aria-label={`Duplicate ${page.name}`}
                      onClick={() => duplicatePage(page.pageId)}
                    >
                      <span aria-hidden="true">⧉</span>
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={`Delete ${page.name}`}
                      onClick={() => requestPageDeletion(page.pageId)}
                    >
                      <span aria-hidden="true">×</span>
                    </IconButton>
                  </Box>
                ))}
                {activePage !== undefined ? (
                  <Stack direction="row" spacing={0.5} sx={{ p: 0.5 }}>
                    <TextField
                      size="small"
                      fullWidth
                      label="Page name"
                      value={pageNameDraft || selectedPageName}
                      onChange={(event) => setPageNameDraft(event.currentTarget.value)}
                      onFocus={() => setPageNameDraft(selectedPageName)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          renamePage(activePage.pageId, pageNameDraft);
                          setPageNameDraft("");
                        }
                      }}
                      onBlur={() => {
                        if (pageNameDraft !== "" && pageNameDraft !== selectedPageName) {
                          renamePage(activePage.pageId, pageNameDraft);
                        }
                        setPageNameDraft("");
                      }}
                    />
                  </Stack>
                ) : null}
              </Box>
              <Divider />
              <Stack direction="row" alignItems="center" spacing={0.5} sx={{ p: 0.75 }}>
                <Button
                  size="small"
                  aria-pressed={continuity.panels.leftView === "layers"}
                  variant={continuity.panels.leftView === "layers" ? "contained" : "text"}
                  onClick={() => changeLeftPanelView("layers")}
                  sx={{ minWidth: 0, px: 0.5, fontSize: "0.68rem", whiteSpace: "nowrap" }}
                >
                  Layers
                </Button>
                <Button
                  size="small"
                  aria-pressed={continuity.panels.leftView === "assets"}
                  variant={continuity.panels.leftView === "assets" ? "contained" : "text"}
                  onClick={() => changeLeftPanelView("assets")}
                  sx={{ minWidth: 0, px: 0.5, fontSize: "0.68rem", whiteSpace: "nowrap" }}
                >
                  Images
                </Button>
                <Button
                  size="small"
                  aria-pressed={continuity.panels.leftView === "components"}
                  variant={continuity.panels.leftView === "components" ? "contained" : "text"}
                  onClick={() => changeLeftPanelView("components")}
                  sx={{ minWidth: 0, px: 0.5, fontSize: "0.68rem", whiteSpace: "nowrap" }}
                >
                  Components
                </Button>
                <Box sx={{ flex: 1 }} />
                <IconButton
                  size="small"
                  aria-label="Hide layers panel"
                  onClick={() => setPanelCollapsed("left", true)}
                >
                  <span aria-hidden="true">×</span>
                </IconButton>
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
                {continuity.panels.leftView === "assets" ? (
                  <ImageAssetsPanel />
                ) : continuity.panels.leftView === "components" ? (
                  <ComponentAssetsPanel />
                ) : activePageId === undefined ? null : (
                  <Box role="tree" aria-label="Layer hierarchy">
                    {renderTree(
                      design,
                      activePageId,
                      null,
                      expandedLayerIds,
                      continuity.selection ?? [],
                      gesturePreviewProposal?.hierarchy,
                      (event, target) => selectLayerFromTree(event, target),
                      toggleLayerVisibility,
                      toggleLayerLock,
                      beginLayerRename,
                      transient.renameLayerId,
                      transient.renameDraft,
                      (value) => updateTransient({ renameDraft: value }),
                      commitLayerRename,
                    )}
                  </Box>
                )}
              </Box>
              {selectedIds.length > 0 ? (
                <Stack
                  direction="row"
                  spacing={0.25}
                  sx={{ p: 0.5, flexWrap: "wrap" }}
                >
                  <Button size="small" onClick={createFrame}>
                    Frame
                  </Button>
                  {selectedLayer?.kind === "frame" &&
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
                  {selectedLayer !== undefined ? (
                    <>
                      <Button size="small" onClick={() => createMask(selectedIds)}>
                        Mask
                      </Button>
                      <Button
                        size="small"
                        onClick={() => convertSelectionToVector(selectedIds)}
                      >
                        Vectorize
                      </Button>
                    </>
                  ) : null}
                  <Tooltip title="Align left">
                    <span>
                      <Button
                        size="small"
                        aria-label="Align left"
                        disabled={!hierarchyControlAvailability.align}
                        onClick={() => distributeOrAlign("align", "left")}
                      >
                        Left
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Align horizontal centers">
                    <span>
                      <Button
                        size="small"
                        aria-label="Align horizontal centers"
                        disabled={!hierarchyControlAvailability.align}
                        onClick={() => distributeOrAlign("align", "center")}
                      >
                        H center
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Align right">
                    <span>
                      <Button
                        size="small"
                        aria-label="Align right"
                        disabled={!hierarchyControlAvailability.align}
                        onClick={() => distributeOrAlign("align", "right")}
                      >
                        Right
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Align top">
                    <span>
                      <Button
                        size="small"
                        aria-label="Align top"
                        disabled={!hierarchyControlAvailability.align}
                        onClick={() => distributeOrAlign("align", "top")}
                      >
                        Top
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Align vertical centers">
                    <span>
                      <Button
                        size="small"
                        aria-label="Align vertical centers"
                        disabled={!hierarchyControlAvailability.align}
                        onClick={() => distributeOrAlign("align", "middle")}
                      >
                        V center
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Align bottom">
                    <span>
                      <Button
                        size="small"
                        aria-label="Align bottom"
                        disabled={!hierarchyControlAvailability.align}
                        onClick={() => distributeOrAlign("align", "bottom")}
                      >
                        Bottom
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Distribute horizontally">
                    <span>
                      <Button
                        size="small"
                        aria-label="Distribute horizontally"
                        disabled={!hierarchyControlAvailability.distribute}
                        onClick={() => distributeOrAlign("distribute", "horizontal")}
                      >
                        Distribute H
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Distribute vertically">
                    <span>
                      <Button
                        size="small"
                        aria-label="Distribute vertically"
                        disabled={!hierarchyControlAvailability.distribute}
                        onClick={() => distributeOrAlign("distribute", "vertical")}
                      >
                        Distribute V
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Bring to front">
                    <span>
                      <Button
                        size="small"
                        aria-label="Bring to front"
                        disabled={!hierarchyControlAvailability.stack}
                        onClick={() =>
                          invokeHierarchyOperation(
                            (processor) =>
                              processor.bringSelectedSiblingsToFront(selectedIds),
                            "Bring to front",
                          )
                        }
                      >
                        Front
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Send to back">
                    <span>
                      <Button
                        size="small"
                        aria-label="Send to back"
                        disabled={!hierarchyControlAvailability.stack}
                        onClick={() =>
                          invokeHierarchyOperation(
                            (processor) =>
                              processor.sendSelectedSiblingsToBack(selectedIds),
                            "Send to back",
                          )
                        }
                      >
                        Back
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Move forward">
                    <span>
                      <Button
                        size="small"
                        aria-label="Move forward"
                        disabled={!hierarchyControlAvailability.stack}
                        onClick={() =>
                          invokeHierarchyOperation(
                            (processor) =>
                              processor.moveSelectedSiblingsForward(selectedIds),
                            "Move forward",
                          )
                        }
                      >
                        Forward
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title="Move backward">
                    <span>
                      <Button
                        size="small"
                        aria-label="Move backward"
                        disabled={!hierarchyControlAvailability.stack}
                        onClick={() =>
                          invokeHierarchyOperation(
                            (processor) =>
                              processor.moveSelectedSiblingsBackward(selectedIds),
                            "Move backward",
                          )
                        }
                      >
                        Backward
                      </Button>
                    </span>
                  </Tooltip>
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
                  <Box
                    data-ruler-axis="horizontal"
                    aria-label="Horizontal ruler"
                    onPointerDown={(event) =>
                      beginGuideCreation(
                        event,
                        "vertical",
                        design,
                        projection.documentId,
                        canvasRef,
                      )
                    }
                    sx={{
                      position: "absolute",
                      zIndex: 2,
                      top: 0,
                      left: RULER_SIZE,
                      right: 0,
                      height: RULER_SIZE,
                      bgcolor: "background.paper",
                      borderBottom: "1px solid",
                      borderColor: "divider",
                      cursor: "crosshair",
                      userSelect: "none",
                      overflow: "hidden",
                    }}
                  >
                    {rulerTicks
                      .filter((tick) => tick.screenPosition >= RULER_SIZE)
                      .map((tick) => (
                        <React.Fragment key={tick.designCoordinate}>
                          <Box
                            sx={{
                              position: "absolute",
                              left: tick.screenPosition - RULER_SIZE,
                              bottom: 0,
                              height: 7,
                              borderLeft: "1px solid",
                              borderColor: "text.secondary",
                            }}
                          />
                          <Typography
                            variant="caption"
                            sx={{
                              position: "absolute",
                              left: tick.screenPosition - RULER_SIZE + 3,
                              top: 0,
                              fontSize: 10,
                              pointerEvents: "none",
                            }}
                          >
                            {tick.label}
                          </Typography>
                        </React.Fragment>
                      ))}
                  </Box>
                  <Box
                    data-ruler-axis="vertical"
                    aria-label="Vertical ruler"
                    onPointerDown={(event) =>
                      beginGuideCreation(
                        event,
                        "horizontal",
                        design,
                        projection.documentId,
                        canvasRef,
                      )
                    }
                    sx={{
                      position: "absolute",
                      zIndex: 2,
                      top: RULER_SIZE,
                      bottom: 0,
                      left: 0,
                      width: RULER_SIZE,
                      bgcolor: "background.paper",
                      borderRight: "1px solid",
                      borderColor: "divider",
                      cursor: "crosshair",
                      userSelect: "none",
                      overflow: "hidden",
                    }}
                  >
                    {verticalRulerTicks
                      .filter((tick) => tick.screenPosition >= RULER_SIZE)
                      .map((tick) => (
                        <React.Fragment key={tick.designCoordinate}>
                          <Box
                            sx={{
                              position: "absolute",
                              top: tick.screenPosition - RULER_SIZE,
                              right: 0,
                              width: 7,
                              borderTop: "1px solid",
                              borderColor: "text.secondary",
                            }}
                          />
                          <Typography
                            variant="caption"
                            sx={{
                              position: "absolute",
                              top: tick.screenPosition - RULER_SIZE + 2,
                              left: 1,
                              fontSize: 9,
                              lineHeight: 1,
                              writingMode: "vertical-rl",
                              pointerEvents: "none",
                            }}
                          >
                            {tick.label}
                          </Typography>
                        </React.Fragment>
                      ))}
                  </Box>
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
                role="application"
                tabIndex={0}
                aria-label={`Design canvas${activePage === undefined ? "" : ` — ${activePage.name}`}`}
                width="100%"
                height="100%"
                style={{
                  display: "block",
                  cursor:
                    transient.cropEdit !== null
                      ? "move"
                      : toolState.cursor,
                  touchAction: "none",
                  userSelect: "none",
                }}
                onKeyDown={(event) => {
                  handleSpaceKeyDown(event);
                  if (event.key === "Delete" && selectedGuideId !== null) {
                    event.preventDefault();
                    event.stopPropagation();
                    deleteGuide(selectedGuideId);
                  }
                }}
                onKeyUp={handleSpaceKeyUp}
                onPointerDown={(event) =>
                  onCanvasPointerDown(
                    event,
                    design,
                    projection.documentId,
                    canvasRef,
                  )
                }
                onPointerMove={(event) => onCanvasPointerMove(event, canvasRef)}
                onPointerUp={(event) => commitGesture(event, event.currentTarget)}
                onPointerCancel={(event) => cancelGesture(event)}
                onLostPointerCapture={(event) => {
                  if (transientState.gesture?.pointerId === event.pointerId) {
                    cancelGesture(event);
                  }
                }}
                onClick={handleCanvasClick}
                onWheel={(event) => handleWheel(event, canvasRef.current)}
                onDoubleClick={(event) => {
                  const target = (event.target as Element).closest<SVGGElement>(
                    "[data-layer-id]",
                  );
                  const layerId = target?.getAttribute("data-layer-id");

                  if (layerId === null || layerId === undefined) {
                    return;
                  }

                  const clickedLayerId = layerId as AuthoredDesignLayerIdentity;
                  const layer = findLayer(design, clickedLayerId);
                  const mask = Object.values(design.layers).find(
                    (candidate): candidate is Extract<
                      AuthoredDesignLayerRecord,
                      { kind: "mask-group" }
                    > =>
                      candidate.kind === "mask-group" &&
                      (candidate.boundaryLayerId === clickedLayerId ||
                        candidate.contentLayerIds.includes(clickedLayerId)),
                  );

                  if (
                    mask !== undefined &&
                    mask.layerId !== maskChildEditContext
                  ) {
                    enterChildEditContext(mask.layerId);
                  } else if (layer?.kind === "text") {
                    beginTextEdit(layer);
                  } else if (layer?.kind === "mask-group") {
                    enterChildEditContext(layer.layerId);
                  } else if (layer?.kind === "vector-path") {
                    handleSelectedVectorDoubleClick(layer.layerId);
                  }
                }}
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
                    {activePageId === undefined
                      ? null
                      : rootsOfPage(design, activePageId).map((layer) =>
                          createSvgLayer(
                            layer,
                            design,
                            imageUrls,
                            textRules,
                            geometryAdapter,
                            rootInstancePath,
                            undefined,
                            booleanOperandIds,
                          ),
                        )}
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
                {prototypeConnectorSource !== undefined &&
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
                {continuity.selection?.map((reference) => {
                  if (reference.kind !== "authored-layer") {
                    return null;
                  }

                  const layer = findLayer(design, reference.layerId);

                  if (layer === undefined) {
                    return null;
                  }

                  const bounds = layerBounds(
                    design,
                    layer.layerId,
                    textRules,
                  );
                  const resizeHandlePoint =
                    layer.kind === "frame"
                      ? transformPoint(
                          worldMatrix(design, layer.layerId),
                          { x: layer.size.width, y: layer.size.height },
                        )
                      : undefined;

                  return (
                    <g key={`selection-${layer.layerId}`}>
                      <rect
                        x={
                          viewportSize.width / 2 +
                          (bounds.x - (currentView?.center.x ?? 0)) *
                            ((currentView?.zoomPercent ?? 100) / 100)
                        }
                        y={
                          viewportSize.height / 2 +
                          (bounds.y - (currentView?.center.y ?? 0)) *
                            ((currentView?.zoomPercent ?? 100) / 100)
                        }
                        width={bounds.width * ((currentView?.zoomPercent ?? 100) / 100)}
                        height={bounds.height * ((currentView?.zoomPercent ?? 100) / 100)}
                        fill="none"
                        stroke="var(--df-accent, #4f46c4)"
                        strokeWidth={1}
                        strokeDasharray="4 3"
                        pointerEvents="none"
                      />
                      {resizeHandlePoint !== undefined &&
                      !layer.locked &&
                      continuity.mode !== "prototype" ? (
                        <circle
                          data-frame-resize-handle={layer.layerId}
                          data-layer-id={layer.layerId}
                          aria-label={`Resize ${layer.name}`}
                          cx={
                            viewportSize.width / 2 +
                            (resizeHandlePoint.x - (currentView?.center.x ?? 0)) *
                              ((currentView?.zoomPercent ?? 100) / 100)
                          }
                          cy={
                            viewportSize.height / 2 +
                            (resizeHandlePoint.y - (currentView?.center.y ?? 0)) *
                              ((currentView?.zoomPercent ?? 100) / 100)
                          }
                          r={5}
                          fill="#fff"
                          stroke="var(--df-accent, #4f46c4)"
                          strokeWidth={1.5}
                          style={{ cursor: "nwse-resize" }}
                          pointerEvents="all"
                        />
                      ) : null}
                    </g>
                  );
                })}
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
                {transient.selectedBooleanOperandId === null
                  ? null
                  : (() => {
                      const operand = findLayer(
                        design,
                        transient.selectedBooleanOperandId,
                      );
                      if (operand === undefined) {
                        return null;
                      }
                      const bounds = layerBounds(
                        design,
                        operand.layerId,
                        textRules,
                      );
                      const scale = (currentView?.zoomPercent ?? 100) / 100;
                      return (
                        <rect
                          data-layer-id={operand.layerId}
                          data-boolean-operand-id={operand.layerId}
                          aria-label={`Move Boolean operand ${operand.name}`}
                          x={
                            viewportSize.width / 2 +
                            (bounds.x - (currentView?.center.x ?? 0)) * scale
                          }
                          y={
                            viewportSize.height / 2 +
                            (bounds.y - (currentView?.center.y ?? 0)) * scale
                          }
                          width={bounds.width * scale}
                          height={bounds.height * scale}
                          fill="var(--df-accent-grid)"
                          stroke="#8b5cf6"
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                          style={{ cursor: "move" }}
                          pointerEvents="all"
                        />
                      );
                    })()}
                {vectorEditTarget === null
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
                              const isSelectedAnchor =
                                selectedAnchorInEdit?.vectorId === vector.layerId &&
                                selectedAnchorInEdit.subpathIndex === subpathIndex &&
                                selectedAnchorInEdit.anchorIndex === anchorIndex;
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
                                        style={{ cursor: "move" }}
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
                                  style={{ cursor: "move" }}
                                  pointerEvents="all"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    CanvasEditingController.selectVectorAnchor(
                                      vector.layerId,
                                      subpathIndex,
                                      anchorIndex,
                                    );
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      CanvasEditingController.selectVectorAnchor(
                                        vector.layerId,
                                        subpathIndex,
                                        anchorIndex,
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
              <CanvasGesturePreviewFrame />
              <Stack
                direction="row"
                spacing={0.5}
                sx={{
                  position: "absolute",
                  top: 8,
                  right: 8,
                  zIndex: 3,
                  flexWrap: "wrap",
                  maxWidth: "calc(100% - 16px)",
                  bgcolor: "background.paper",
                  border: "1px solid",
                  borderColor: "divider",
                  borderRadius: 1,
                  p: 0.5,
                }}
              >
                {vectorLayerInEdit?.kind === "vector-path" ? (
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
                <Button
                  size="small"
                  onClick={() => {
                    const result = new LayerHierarchyProcessor()
                      .validatePageDuplication(activePageId!);
                    if (!result.accepted) {
                      setFeedback(result.reason ?? "Page duplication is unavailable.");
                    } else {
                      setFeedback("Use the page list to duplicate the active page.");
                    }
                  }}
                >
                  Page
                </Button>
                {(["union", "subtract", "intersect", "exclude"] as const).map(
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
              </Stack>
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
              <Stack direction="row" alignItems="center" sx={{ px: 1, py: 0.75 }}>
                <Typography variant="subtitle2" sx={{ flex: 1 }}>
                  {continuity.mode === "prototype" ? "Prototype" : "Design"}
                </Typography>
                <Button size="small" onClick={() => setPanelCollapsed("right", true)}>
                  Hide
                </Button>
              </Stack>
              <Box sx={{ minHeight: 0, flex: 1, overflow: "auto" }}>
                <DesignInspector
                  onLocatePrototypeDestination={
                    CanvasEditingController.locatePrototypeDestination
                  }
                  onEnterCropMode={CanvasEditingController.enterCropMode}
                  onFinishCropEdit={CanvasEditingController.finishCropEdit}
                  onNavigateToMainComponent={
                    CanvasEditingController.navigateToMainComponent
                  }
                />
              </Box>
            </Box>
          </Panel>
        </PanelGroup>
        {!continuity.panels.leftOpen ? (
          <Button
            size="small"
            variant="contained"
            aria-label="Reopen layers panel"
            onClick={() => reopenPanel("left")}
            sx={{ position: "absolute", zIndex: 3, top: 8, left: 8 }}
          >
            Layers
          </Button>
        ) : null}
        {!continuity.panels.rightOpen ? (
          <Button
            size="small"
            variant="contained"
            aria-label="Reopen inspector panel"
            onClick={() => reopenPanel("right")}
            sx={{ position: "absolute", zIndex: 3, top: 8, right: 8 }}
          >
            Inspector
          </Button>
        ) : null}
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
  enterCropMode,
  finishCropEdit,
  flattenBoolean,
  handleEscape,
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
    canvasControllerActions.navigateToMainComponent(instanceId);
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

      updateTransient({
        textEdit: {
          layerId: layer.layerId,
          draft: valueOrEvent,
          caret: valueOrEvent.length,
        },
        feedback: null,
      });
      return;
    }

    if (valueOrEvent.type === "dblclick") {
      beginTextEdit(layer);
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
          textEdit: {
            layerId: layer.layerId,
            draft,
            caret: edit.caret + 1,
          },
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
    event: React.KeyboardEvent<HTMLElement>,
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
    const zoom = useEditorUiStore.getState().continuity.view?.zoomPercent ?? 100;
    handleZoomAt(
      document.querySelector<SVGSVGElement>("[data-designflow-canvas]"),
      Math.min(800, zoom * 1.2),
    );
  }

  export function handleZoomOut(): void {
    const zoom = useEditorUiStore.getState().continuity.view?.zoomPercent ?? 100;
    handleZoomAt(
      document.querySelector<SVGSVGElement>("[data-designflow-canvas]"),
      Math.max(10, zoom / 1.2),
    );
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
      !Number.isFinite(value) ||
      value < 10 ||
      value > 800
    ) {
      setFeedback("Zoom must be between 10% and 800%.");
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
    commitDesign(next);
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
    const result = new LayerHierarchyProcessor().deleteSelection(selectedLayerIds);
    commitProcessorResult(result, "Layer deletion");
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
