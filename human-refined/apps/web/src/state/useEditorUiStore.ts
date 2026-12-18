import { canvasZoomRangeMessage, isSupportedCanvasZoom } from "../editor/canvas/canvas-viewport-navigation";
import { create } from "zustand";
import type {
  CanvasGesturePreviewProposal,
  LayerClipboardSnapshot,
  ComponentPlacementIntent,
  PenPathProposal,
  PrototypeInteractionDraft,
  ResponsiveLayoutPreview,
  UseEditorUiStoreAccess,
  VectorSegmentHoverProposal,
} from "../contracts/editor-state";
import type { ImageAssetOperationState } from "../contracts/operation-state";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  CanvasDrawingTool,
  LogicalComponentDescendantIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
} from "../models/design-primitives";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type {
  BrowserEditorContinuityProjection,
  ComponentAssetPanelRuntimeProjection,
  EditorLayerSelectionReference,
} from "../models/runtime-projections";

type EditorContinuityState = Omit<
  Partial<BrowserEditorContinuityProjection>,
  "panels" | "grid"
> & {
  panels: BrowserEditorContinuityProjection["panels"];
  grid: Pick<BrowserEditorContinuityProjection["grid"], "spacing"> &
    Partial<Pick<BrowserEditorContinuityProjection["grid"], "visible">>;
};

type ReplacementTarget = {
  documentId: AuthoredDocumentIdentity;
  layerId: AuthoredDesignLayerIdentity;
};

type PageReorderProposal = {
  draggedPageId: AuthoredDesignPageIdentity;
  insertionPosition: number | null;
  active: boolean;
};

type TextEditDraft = {
  layerId: AuthoredDesignLayerIdentity;
  value: string;
};

export type SelectedVectorAnchor = {
  vectorId: AuthoredDesignLayerIdentity;
  subpathIndex: number;
  anchorIndex: number;
};

type PendingComponentVariant = {
  familyId: ComponentVariantFamilyIdentity;
  memberId: ComponentVariantMemberIdentity;
};

type InspectorPropertyPreview = {
  layerId: AuthoredDesignLayerIdentity;
  descendantId?: LogicalComponentDescendantIdentity;
  baseDesign: DesignCompositionSnapshot;
  design: DesignCompositionSnapshot;
};

interface EditorUiStoreState {
  exportPresetIntent: { layerId: AuthoredDesignLayerIdentity; preset: import("../../../../packages/design-core/types/layer-compatibility.js").LayerExportPreset } | null;
  layerClipboard: LayerClipboardSnapshot | null;
  continuity: EditorContinuityState;
  hover: EditorLayerSelectionReference | null;
  viewValidationFeedback: string | null;
  gridSpacingValidationFeedback: string | null;
  prototypeSourceLayerId: AuthoredDesignLayerIdentity | null;
  prototypeInteractionDraft: PrototypeInteractionDraft | null;
  prototypeConnectionProposal: Parameters<
    UseEditorUiStoreAccess["setPrototypeConnectionProposal"]
  >[0];
  responsiveLayoutPreview: ResponsiveLayoutPreview | null;
  gradientEditLayerId: AuthoredDesignLayerIdentity | null;
  inspectorPropertyPreview: InspectorPropertyPreview | null;
  gesturePreviewProposal: CanvasGesturePreviewProposal | null;
  penPathProposal: PenPathProposal | null;
  hoveredVectorSegment: VectorSegmentHoverProposal | null;
  pageReorderProposal: PageReorderProposal | null;
  pendingPageDeletionId: AuthoredDesignPageIdentity | null;
  maskChildEditContext: AuthoredDesignLayerIdentity | null;
  cropTargetLayerId: AuthoredDesignLayerIdentity | null;
  textEditDraft: TextEditDraft | null;
  vectorEditTarget: AuthoredDesignLayerIdentity | null;
  selectedVectorAnchor: SelectedVectorAnchor | null;
  selectedVectorAnchors: SelectedVectorAnchor[];
  selectedBooleanOperandId: AuthoredDesignLayerIdentity | null;
  pendingComponentVariant: PendingComponentVariant | null;
  componentPlacementIntent: ComponentPlacementIntent | null;
  imageAssetOperation: ImageAssetOperationState | null;
  replacementTarget: ReplacementTarget | null;
  replacementUploadsInFlight: ReplacementTarget[];
  previousToolForSpacePan: CanvasDrawingTool | null;
  contextualControlVisibility: Record<string, boolean>;
  setViewport(view: BrowserEditorContinuityProjection["view"]): void;
  setGridSpacing(spacing: number): void;
  setEditorContext(context: {
    activePageId: AuthoredDesignPageIdentity;
    selection: EditorLayerSelectionReference[];
    view: BrowserEditorContinuityProjection["view"];
  }, design: DesignCompositionSnapshot): boolean;
  setSelectedComponentAsset(
    assetId: NonNullable<
      BrowserEditorContinuityProjection["selectedComponentAssetId"]
    >,
    assets: ComponentAssetPanelRuntimeProjection[],
  ): boolean;
  setComponentPlacementIntent(intent: ComponentPlacementIntent | null): void;
  setImageAssetOperation(operation: ImageAssetOperationState | null): void;
  tryBeginReplacementUpload(target: ReplacementTarget): boolean;
  settleReplacementUpload(target: ReplacementTarget): void;
  setPrototypeInteractionDraft(draft: PrototypeInteractionDraft | null): void;
  setResponsiveLayoutPreview(preview: ResponsiveLayoutPreview | null): void;
  setInspectorPropertyPreview(preview: InspectorPropertyPreview | null): void;
  setGesturePreviewProposal(proposal: CanvasGesturePreviewProposal | null): void;
  setPenPathProposal(proposal: PenPathProposal | null): void;
  setHoveredVectorSegment(proposal: VectorSegmentHoverProposal | null): void;
  setPrototypeConnectionProposal(
    proposal: Parameters<
      UseEditorUiStoreAccess["setPrototypeConnectionProposal"]
    >[0],
  ): void;
}

function sameView(
  left: BrowserEditorContinuityProjection["view"] | undefined,
  right: BrowserEditorContinuityProjection["view"],
): boolean {
  return (
    left !== undefined &&
    left.center.x === right.center.x &&
    left.center.y === right.center.y &&
    left.zoomPercent === right.zoomPercent
  );
}

function sameSelection(
  left: EditorLayerSelectionReference[],
  right: EditorLayerSelectionReference[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    const leftReference = left[index];
    const rightReference = right[index];

    if (leftReference === undefined || rightReference === undefined) {
      return false;
    }

    if (leftReference.kind !== rightReference.kind) {
      return false;
    }

    if (
      leftReference.kind === "authored-layer" &&
      rightReference.kind === "authored-layer"
    ) {
      if (leftReference.layerId !== rightReference.layerId) {
        return false;
      }
    } else if (
      leftReference.kind === "component-descendant" &&
      rightReference.kind === "component-descendant"
    ) {
      if (
        leftReference.instanceId !== rightReference.instanceId ||
        leftReference.descendantId !== rightReference.descendantId
      ) {
        return false;
      }
    }
  }

  return true;
}

function samePrototypeConnectionProposal(
  left: EditorUiStoreState["prototypeConnectionProposal"],
  right: EditorUiStoreState["prototypeConnectionProposal"],
): boolean {
  if (left === null || right === null) {
    return left === right;
  }

  return (
    left.sourceLayerId === right.sourceLayerId &&
    left.targetFrameId === right.targetFrameId &&
    left.sourcePosition.x === right.sourcePosition.x &&
    left.sourcePosition.y === right.sourcePosition.y &&
    left.targetPosition.x === right.targetPosition.x &&
    left.targetPosition.y === right.targetPosition.y &&
    left.valid === right.valid &&
    left.reason === right.reason
  );
}

function isValidSelectionReference(
  design: DesignCompositionSnapshot,
  reference: EditorLayerSelectionReference,
): boolean {
  if (reference.kind === "authored-layer") {
    return Object.prototype.hasOwnProperty.call(
      design.layers,
      reference.layerId,
    );
  }

  const instance = design.layers[reference.instanceId];

  if (instance?.kind !== "component-instance") {
    return false;
  }

  const component = instance.component;
  const definitionId =
    component.kind === "definition"
      ? component.definitionId
      : Object.values(design.variantFamilies).find(
          (family) => family.familyId === component.familyId,
        )?.definitionIdsByMemberId[component.memberId];
  if (definitionId === undefined) {
    return false;
  }

  const definition = Object.values(design.componentDefinitions).find(
    (candidate) => candidate.definitionId === definitionId,
  );
  const root =
    definition === undefined ? undefined : design.layers[definition.rootLayerId];

  if (
    root === undefined ||
    root.kind !== "component-definition" ||
    root.definitionId !== definitionId
  ) {
    return false;
  }

  let matches = 0;

  for (const layer of Object.values(design.layers)) {
    if (
      layer.layerId === root.layerId ||
      layer.logicalDescendantId !== reference.descendantId
    ) {
      continue;
    }

    let parentId = layer.parentLayerId;
    const visited = new Set<AuthoredDesignLayerIdentity>();

    while (parentId !== null && !visited.has(parentId)) {
      if (parentId === root.layerId) {
        matches += 1;
        break;
      }

      visited.add(parentId);
      const parent = design.layers[parentId];
      if (parent === undefined) {
        break;
      }
      parentId = parent.parentLayerId;
    }
  }

  return matches === 1;
}

function samePrototypeInteractionDraft(
  left: PrototypeInteractionDraft | null,
  right: PrototypeInteractionDraft | null,
): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.sourceLayerId === right.sourceLayerId &&
      left.actionKind === right.actionKind &&
      left.destinationFrameId === right.destinationFrameId &&
      left.memberId === right.memberId &&
      left.trigger === right.trigger)
  );
}

export const useEditorUiStore = create<EditorUiStoreState>()((set) => ({
  exportPresetIntent: null,
  continuity: {
    selection: [],
    activeTool: "select",
    mode: "design",
    panels: {
      leftOpen: true,
      rightOpen: true,
      leftWidth: 240,
      rightWidth: 280,
      leftView: "layers",
    },
    grid: {
      spacing: 8,
    },
  },
  hover: null,
  layerClipboard: null,
  viewValidationFeedback: null,
  gridSpacingValidationFeedback: null,
  prototypeSourceLayerId: null,
  prototypeInteractionDraft: null,
  prototypeConnectionProposal: null,
  responsiveLayoutPreview: null,
  gradientEditLayerId: null,
  inspectorPropertyPreview: null,
  gesturePreviewProposal: null,
  penPathProposal: null,
  hoveredVectorSegment: null,
  pageReorderProposal: null,
  pendingPageDeletionId: null,
  maskChildEditContext: null,
  cropTargetLayerId: null,
  textEditDraft: null,
  vectorEditTarget: null,
  selectedVectorAnchor: null,
  selectedVectorAnchors: [],
  selectedBooleanOperandId: null,
  pendingComponentVariant: null,
  componentPlacementIntent: null,
  imageAssetOperation: null,
  replacementTarget: null,
  replacementUploadsInFlight: [],
  previousToolForSpacePan: null,
  contextualControlVisibility: {},

  setViewport: (view) => {
    if (!isSupportedCanvasZoom(view.zoomPercent)) {
      const message = canvasZoomRangeMessage;

      set((state) =>
        state.viewValidationFeedback === message
          ? state
          : { viewValidationFeedback: message },
      );
      return;
    }

    set((state) => {
      if (
        sameView(state.continuity.view, view) &&
        state.viewValidationFeedback === null
      ) {
        return state;
      }

      return {
        continuity: {
          ...state.continuity,
          view,
        },
        viewValidationFeedback: null,
      };
    });
  },

  setGridSpacing: (spacing) => {
    if (!Number.isFinite(spacing) || spacing < 1 || spacing > 100) {
      const message = "Grid spacing must be a finite value from 1 to 100.";

      set((state) =>
        state.gridSpacingValidationFeedback === message
          ? state
          : { gridSpacingValidationFeedback: message },
      );
      return;
    }

    set((state) => {
      if (
        state.continuity.grid.spacing === spacing &&
        state.gridSpacingValidationFeedback === null
      ) {
        return state;
      }

      return {
        continuity: {
          ...state.continuity,
          grid: {
            ...state.continuity.grid,
            spacing,
          },
        },
        gridSpacingValidationFeedback: null,
      };
    });
  },

  setEditorContext: (context, design) => {
    if (!isSupportedCanvasZoom(context.view.zoomPercent)) {
      const message = canvasZoomRangeMessage;

      set((state) =>
        state.viewValidationFeedback === message
          ? state
          : { viewValidationFeedback: message },
      );
      return false;
    }

    if (
      !design.pages.some((page) => page.pageId === context.activePageId) ||
      context.selection.some(
        (reference) => !isValidSelectionReference(design, reference),
      )
    ) {
      return false;
    }

    set((state) => {
      const unchanged =
        state.continuity.activePageId === context.activePageId &&
        sameSelection(state.continuity.selection ?? [], context.selection) &&
        sameView(state.continuity.view, context.view) &&
        state.viewValidationFeedback === null;

      if (unchanged) {
        return state;
      }

      return {
        continuity: {
          ...state.continuity,
          activePageId: context.activePageId,
          selection: context.selection,
          view: context.view,
        },
        viewValidationFeedback: null,
      };
    });
    return true;
  },

  setSelectedComponentAsset: (assetId, assets) => {
    if (!assets.some((asset) => asset.assetId === assetId)) {
      return false;
    }

    set((state) => {
      if (state.continuity.selectedComponentAssetId === assetId) {
        return state;
      }

      return {
        continuity: {
          ...state.continuity,
          selectedComponentAssetId: assetId,
        },
      };
    });
    return true;
  },

  setComponentPlacementIntent: (intent) => {
    set((state) => {
      const unchanged =
        state.componentPlacementIntent?.assetId === intent?.assetId &&
        state.componentPlacementIntent?.memberId === intent?.memberId;
      const stalePlacement =
        state.gesturePreviewProposal?.placement !== undefined &&
        (intent === null ||
          state.gesturePreviewProposal.placement.assetId !== intent.assetId ||
          state.gesturePreviewProposal.placement.memberId !== intent.memberId);

      if (unchanged && !stalePlacement) {
        return state;
      }

      return {
        componentPlacementIntent: intent,
        ...(stalePlacement ? { gesturePreviewProposal: null } : {}),
      };
    });
  },

  setImageAssetOperation: (operation) => {
    const intent =
      operation !== null && "intent" in operation ? operation.intent : null;
    const replacementTarget =
      intent?.kind === "replacement"
        ? { documentId: intent.documentId, layerId: intent.layerId }
        : null;

    set((state) => {
      if (
        state.imageAssetOperation === operation &&
        state.replacementTarget?.documentId === replacementTarget?.documentId &&
        state.replacementTarget?.layerId === replacementTarget?.layerId
      ) {
        return state;
      }

      return { imageAssetOperation: operation, replacementTarget };
    });
  },

  tryBeginReplacementUpload: (target) => {
    let acquired = false;

    set((state) => {
      const operation = state.imageAssetOperation;
      const capturedTarget =
        operation?.state === "uploading" &&
        operation.intent.kind === "replacement"
          ? operation.intent
          : null;
      const targetMatches =
        capturedTarget?.documentId === target.documentId &&
        capturedTarget.layerId === target.layerId &&
        state.replacementTarget?.documentId === target.documentId &&
        state.replacementTarget.layerId === target.layerId;
      const alreadyInFlight = state.replacementUploadsInFlight.some(
        (active) =>
          active.documentId === target.documentId &&
          active.layerId === target.layerId,
      );

      if (!targetMatches || alreadyInFlight) {
        return state;
      }

      acquired = true;
      return {
        replacementUploadsInFlight: [
          ...state.replacementUploadsInFlight,
          target,
        ],
      };
    });

    return acquired;
  },

  settleReplacementUpload: (target) => {
    set((state) => {
      const operation = state.imageAssetOperation;
      const matchingOperation =
        operation?.state === "uploading" &&
        operation.intent.kind === "replacement" &&
        operation.intent.documentId === target.documentId &&
        operation.intent.layerId === target.layerId;
      const matchingReplacementTarget =
        state.replacementTarget?.documentId === target.documentId &&
        state.replacementTarget.layerId === target.layerId;
      const replacementUploadsInFlight =
        state.replacementUploadsInFlight.filter(
          (active) =>
            active.documentId !== target.documentId ||
            active.layerId !== target.layerId,
        );

      if (
        !matchingOperation &&
        !matchingReplacementTarget &&
        replacementUploadsInFlight.length ===
          state.replacementUploadsInFlight.length
      ) {
        return state;
      }

      return {
        replacementUploadsInFlight,
        ...(matchingOperation ? { imageAssetOperation: null } : {}),
        ...(matchingReplacementTarget ? { replacementTarget: null } : {}),
      };
    });
  },

  setPrototypeInteractionDraft: (draft) => {
    set((state) =>
      samePrototypeInteractionDraft(state.prototypeInteractionDraft, draft)
        ? state
        : { prototypeInteractionDraft: draft },
    );
  },

  setInspectorPropertyPreview: (preview) => set({ inspectorPropertyPreview: preview }),
  setResponsiveLayoutPreview: (preview) => {
    set((state) =>
      state.responsiveLayoutPreview === preview
        ? state
        : { responsiveLayoutPreview: preview },
    );
  },

  setGesturePreviewProposal: (proposal) => {
    set((state) =>
      state.gesturePreviewProposal === proposal
        ? state
        : { gesturePreviewProposal: proposal },
    );
  },

  setPenPathProposal: (proposal) => {
    set((state) =>
      state.penPathProposal === proposal
        ? state
        : { penPathProposal: proposal },
    );
  },

  setHoveredVectorSegment: (proposal) => {
    set((state) =>
      JSON.stringify(state.hoveredVectorSegment) === JSON.stringify(proposal)
        ? state
        : { hoveredVectorSegment: proposal },
    );
  },

  setPrototypeConnectionProposal: (proposal) => {
    set((state) =>
      samePrototypeConnectionProposal(
        state.prototypeConnectionProposal,
        proposal,
      )
        ? state
        : { prototypeConnectionProposal: proposal },
    );
  },
}));

export const editorUiStoreAccess: UseEditorUiStoreAccess = {
  setImageAssetOperation: (operation) =>
    useEditorUiStore.getState().setImageAssetOperation(operation),
  tryBeginReplacementUpload: (target) =>
    useEditorUiStore.getState().tryBeginReplacementUpload(target),
  settleReplacementUpload: (target) =>
    useEditorUiStore.getState().settleReplacementUpload(target),
  setViewport: (view) => useEditorUiStore.getState().setViewport(view),
  setGridSpacing: (spacing) =>
    useEditorUiStore.getState().setGridSpacing(spacing),
  setEditorContext: (context, design) =>
    useEditorUiStore.getState().setEditorContext(context, design),
  setSelectedComponentAsset: (assetId, assets) =>
    useEditorUiStore.getState().setSelectedComponentAsset(assetId, assets),
  setComponentPlacementIntent: (intent) =>
    useEditorUiStore.getState().setComponentPlacementIntent(intent),
  setPrototypeInteractionDraft: (draft) =>
    useEditorUiStore.getState().setPrototypeInteractionDraft(draft),
  setResponsiveLayoutPreview: (preview) =>
    useEditorUiStore.getState().setResponsiveLayoutPreview(preview),
  setGesturePreviewProposal: (proposal) =>
    useEditorUiStore.getState().setGesturePreviewProposal(proposal),
  setPenPathProposal: (proposal) =>
    useEditorUiStore.getState().setPenPathProposal(proposal),
  setHoveredVectorSegment: (proposal) =>
    useEditorUiStore.getState().setHoveredVectorSegment(proposal),
  setPrototypeConnectionProposal: (proposal) =>
    useEditorUiStore.getState().setPrototypeConnectionProposal(proposal),
};

//  Transient UI projection values remain in this Zustand store, separate from authored document state and history.

//  Text-edit drafts are transient; committing authored text remains the DesignDocumentDraft owner's responsibility.
//  Crop target and captured replacement target are transient editor state; neither changes authored image data.

// 
