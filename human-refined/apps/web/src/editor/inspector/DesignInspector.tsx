import { FeedbackAlert as Alert } from "../../components/FeedbackAlert";
import { collectBooleanOperandIds } from "../../../../../packages/design-core/geometry/boolean-operands.js";
import { CornerRadiusControls } from "./CornerRadiusControls";
import { LayerExportPresets } from "./LayerExportPresets";
import { fontLibraryVersion, subscribeFontLibrary } from "../../data/api/font-library-interface";
import { autoLayoutChildSizing as flowSizingModeForLayer } from "../../../../../packages/design-core/layout/auto-layout-sizing.js";
import { rebaseTextRanges } from "../../../../../packages/design-core/typography/text-runs.js";
import type { TextLayerStyle } from "../../models/design-primitives";
import { FontFamilyControl } from "./FontFamilyControl";
import { sceneEditBase, recordedResolvedSceneEdit, onlySiblingOrderChanged } from "../../../../../packages/design-core/scene/scene-edits.js";
import { validLogicalDimensions } from "../../../../../packages/design-core/geometry/logical-dimensions.js";
import { AutoLayoutAlignmentControls, AutoLayoutIcon } from "./AutoLayoutAlignmentControls";
import { autoLayoutSelectionAction, resolveAddAutoLayout } from "./auto-layout-selection";
import { getDesignIndex, replaceDesignLayer } from "../../../../../packages/design-core/scene/design-index";
import { AppearanceInspector } from "./AppearanceInspector";
import { canvasLocalBounds } from "../canvas/canvas-transform-geometry";
import { CompactPropertyField as TextField } from "../components/CompactPropertyField";
import { FeedbackToastStack, type FeedbackToastNotice } from "../../components/FeedbackToastStack";
import { EditorCommandButton as Button, EditorCommandIcon } from "../components/EditorCommandButton";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button as MuiButton,
  Checkbox,
  Divider,
  FormControlLabel,
  IconButton,
  Tooltip,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  ChangeEvent,
  KeyboardEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
} from "react";

import type { RuntimeIssue } from "../../contracts/http";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  BooleanGeometryOperation,
  ChildSizingMode,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentOverrideProperty,
  ComponentVariantMemberIdentity,
  ImageFittingMode,
  ImageSourceIdentity,
  MainAxisAlignment,
  CrossAxisAlignment,
  PrototypeAction,
  PrototypeActionKind,
  PrototypeAnimation,
  PrototypeAnimationKind,
  PrototypeEasing,
  PrototypeInteractionIdentity,
  SrgbColor,
} from "../../models/design-primitives";
import type { ResponsiveLayoutFieldIdentity } from "../../contracts/editor-state";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { EditorLayerSelectionReference } from "../../models/runtime-projections";
import type {
  AuthoredComponentDefinitionLayer,
  AuthoredComponentInstanceLayer,
  AuthoredDesignLayerRecord,
  AuthoredDesignPageRecord,
  AuthoredFrameLayer,
  AuthoredTextLayer,
} from "../../models/authored-design";
import { DesignDocumentDraft } from "../design-document-draft";
import { ImageAssetInterface } from "../../data/api/image-asset-interface";
import { ImageAssetsPanel } from "../images/ImageAssetsPanel";
import { PrototypeConfigurationProcessor } from "../prototype/prototype-configuration-processor";
import type {
  PrototypeInteractionSetting,
  PrototypeNumericInteractionField,
} from "../prototype/prototype-configuration-processor";
import { ReusableComponentProcessor } from "../components/reusable-component-processor";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor";
import type {
  AutoLayoutSettingsProposal,
  ResponsiveLayoutPropertyCommand,
} from "../../../../../packages/design-core/layout/responsive-layout-processor";
import { SharedTextLayoutRules } from "../../../../../packages/design-core/text/shared-text-layout-rules";
import { PaperJsGeometryAdapter } from "../../../../../packages/renderer/geometry/paper-js-geometry-adapter";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import {
  leftPanelAndInspectorStyles,
} from "../../theme/editor-ui";
import { useEditorWorkspaceTheme } from "../../theme/useEditorTheme";

import {
  applyAppearanceColorEdit,
  applyAppearanceNumericEdit,
  applyLayerAppearancePatch,
  colorFromHex,
  colorToHex,
  readLayerFill,
  readLayerShadow,
  readLayerStroke,
  supportsCornerRadius,
  type AppearanceColorTarget,
  type LayerAppearancePatch,
} from "./layer-appearance";
export { applyAppearanceColorEdit, applyAppearanceNumericEdit, applyAuthoredTextStyleEdit, applyLayerAppearancePatch } from "./layer-appearance";

type InspectorFeedback = {
  severity: "error" | "info" | "success";
  message: string;
};

type ComponentDescendantContext = {
  instance: AuthoredComponentInstanceLayer;
  descendant: AuthoredDesignLayerRecord;
};

type NumericScrub = {
  kind: "property";
  fieldId: string;
  pointerId: number;
  startX: number;
  startValue: number;
  baseDesign: DesignCompositionSnapshot;
  layerId: AuthoredDesignLayerIdentity;
};

type LayoutScrubField = ResponsiveLayoutFieldIdentity["setting"];

type GapPaddingScrub = {
  kind: "layout";
  identity: ResponsiveLayoutFieldIdentity;
  pointerId: number;
  startX: number;
  startValue: number;
  lastResolvedValue: number;
  baseDesign: DesignCompositionSnapshot;
  lastResolvedGeometry: Record<
    string,
    { x: number; y: number; width: number; height: number }
  >;
  showGeometry: boolean;
};

type ActiveScrub = NumericScrub | GapPaddingScrub;

type ProcessorOperationResult = {
  accepted: boolean;
  command?: unknown;
  issue?: RuntimeIssue;
};

const documentAssetsQueryKey = (
  documentId: string | null,
) => ["document_assets", documentId] as const;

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

function readResponsiveCommandDesign(
  command: unknown,
): DesignCompositionSnapshot {
  if (isCompositionSnapshot(command)) {
    return command;
  }

  if (
    isRecord(command) &&
    command.kind === "responsive-layout" &&
    isCompositionSnapshot(command.design)
  ) {
    return command.design;
  }

  throw new TypeError(
    "The processor did not return a complete authored design proposal.",
  );
}

function readResponsiveGeometry(
  design: DesignCompositionSnapshot,
  resolvedGeometry: unknown,
  frameId: AuthoredDesignLayerIdentity,
): Record<string, { x: number; y: number; width: number; height: number }> {
  if (!isRecord(resolvedGeometry)) {
    throw new TypeError("The responsive preview geometry is invalid.");
  }

  const geometry: Record<
    string,
    { x: number; y: number; width: number; height: number }
  > = {};
  const frame = findLayer(design, frameId);

  if (frame === undefined || !isFrameLayer(frame)) {
    throw new TypeError("The responsive preview frame is no longer available.");
  }

  const belongsToFrame = (layerId: string): boolean => {
    let layer = findLayer(design, layerId as AuthoredDesignLayerIdentity);

    while (layer !== undefined) {
      if (layer.layerId === frameId) {
        return true;
      }

      layer =
        layer.parentLayerId === null
          ? undefined
          : findLayer(design, layer.parentLayerId);
    }

    return false;
  };

  for (const [layerId, value] of Object.entries(resolvedGeometry)) {
    if (!belongsToFrame(layerId)) {
      continue;
    }

    if (
      !isRecord(value) ||
      typeof value.x !== "number" ||
      !Number.isFinite(value.x) ||
      typeof value.y !== "number" ||
      !Number.isFinite(value.y) ||
      typeof value.width !== "number" ||
      !Number.isFinite(value.width) ||
      typeof value.height !== "number" ||
      !Number.isFinite(value.height)
    ) {
      throw new TypeError(
        `The responsive preview geometry for ${layerId} is invalid.`,
      );
    }

    geometry[layerId] = {
      x: value.x,
      y: value.y,
      width: value.width,
      height: value.height,
    };
  }

  return geometry;
}

function isLayoutScrubField(value: string): value is LayoutScrubField {
  return (
    value === "gap" ||
    value === "padding.top" ||
    value === "padding.right" ||
    value === "padding.bottom" ||
    value === "padding.left"
  );
}

function findLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord | undefined {
  return getDesignIndex(design).layers.get(layerId);
}

function findLayerEntry(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): [string, AuthoredDesignLayerRecord] | undefined {
  const index = getDesignIndex(design); const layer = index.layers.get(layerId); const key = index.keys.get(layerId);
  return layer === undefined || key === undefined ? undefined : [key, layer];
}

function replaceLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
  layer: AuthoredDesignLayerRecord,
): void {
  const entry = findLayerEntry(design, layerId);

  if (entry === undefined) {
    throw new Error(`Layer ${layerId} does not exist in the open design.`);
  }

  design.layers[entry[0]] = layer;
}

function findPage(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
): AuthoredDesignPageRecord | undefined {
  return design.pages.find((page) => page.pageId === pageId);
}

function isFrameLayer(
  layer: AuthoredDesignLayerRecord,
): layer is AuthoredFrameLayer | AuthoredComponentDefinitionLayer {
  return layer.kind === "frame" || layer.kind === "component-definition";
}

const textStyleFields = new Set(["text.fontSize", "text.letterSpacing", "text.lineHeightPercent"]);
const textStyleLimits = {
  fontSize: { minimum: 0.01, maximum: Infinity, message: "Font size must be positive." },
  letterSpacing: { minimum: -Infinity, maximum: Infinity, message: "Letter spacing must be finite." },
  lineHeightPercent: { minimum: 0.01, maximum: Infinity, message: "Line height must be positive." },
};
const textStyleMenu = { MenuListProps: { className: "canvas-text-inspector-menu" } };

const numericLayerFields = new Set([
  "layer.x", "layer.y", "layer.rotationDegrees", "appearance.cornerRadius",
  "layer.opacityPercent", "layer.width", "layer.height", "text.fontSize",
  "text.letterSpacing", "text.lineHeightPercent",
]);

function autoLayoutParent(design: DesignCompositionSnapshot, layer: AuthoredDesignLayerRecord) {
  const parent = layer.parentLayerId === null ? undefined : findLayer(design, layer.parentLayerId);
  return parent !== undefined && isFrameLayer(parent) && parent.layout.kind === "auto"
    ? parent
    : undefined;
}

function layerLockReason(design: DesignCompositionSnapshot, layer: AuthoredDesignLayerRecord): string | undefined {
  if (layer.locked) {
    return "Unlock the layer to edit this property.";
  }
  let parentId = layer.parentLayerId;
  while (parentId !== null) {
    const parent = findLayer(design, parentId);
    if (parent === undefined) {
      break;
    }
    if (parent.locked) {
      return `Unlock ${parent.name} to edit this property.`;
    }
    parentId = parent.parentLayerId;
  }
  return undefined;
}

function hasEditableSize(layer: AuthoredDesignLayerRecord): layer is Extract<AuthoredDesignLayerRecord, { size: { width: number; height: number } }> {
  return isFrameLayer(layer) || layer.kind === "rectangle" ||
    layer.kind === "ellipse" || layer.kind === "polygon" || layer.kind === "image";
}

function dimensionMode(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
  axis: "width" | "height",
): ChildSizingMode | undefined {
  if (autoLayoutParent(design, layer) !== undefined) {
    return flowSizingModeForLayer(layer, axis);
  }
  if (isFrameLayer(layer) && layer.layout.kind === "auto") {
    return axis === "width" ? layer.layout.widthSizing : layer.layout.heightSizing;
  }
  if (layer.kind === "text" && axis === "width") {
    return layer.widthMode === "fixed" ? "fixed" : "hug";
  }
  return hasEditableSize(layer) ? "fixed" : undefined;
}

function dimensionEditReason(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
  axis: "width" | "height",
): string | undefined {
  const mode = dimensionMode(design, layer, axis);
  if (mode === "fill") {
    return "Fill uses the space available in the parent Auto layout. Choose Fixed to enter a size.";
  }
  if (mode === "hug" && (layer.kind !== "text" || axis === "height" || autoLayoutParent(design, layer) !== undefined)) {
    return "Hug sizes this layer to its content. Choose Fixed to enter a size.";
  }
  if (layer.kind === "text") {
    return axis === "height" ? "Text height follows the content and wrapping width." : undefined;
  }
  if (layer.kind === "component-instance") {
    return "The instance uses the size of its main component or active variant.";
  }
  if (!hasEditableSize(layer)) {
    return "This dimension is derived from the layer’s geometry.";
  }
  return undefined;
}

function resolveNumericLayerEdit(
  baseDesign: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
  fieldId: string,
  value: string,
  textLayoutRules: SharedTextLayoutRules,
): DesignCompositionSnapshot {
  const parsed = Number(value);
  if (value.trim() === "" || !Number.isFinite(parsed)) {
    throw new Error("Enter a finite numeric value.");
  }

  const processor = new ResponsiveLayoutProcessor(textLayoutRules, baseDesign);
  let updated: AuthoredDesignLayerRecord;
  switch (fieldId) {
    case "layer.x":
    case "layer.y":
    case "layer.rotationDegrees": {
      if (fieldId !== "layer.rotationDegrees" && autoLayoutParent(baseDesign, layer) !== undefined) {
        throw new Error("The parent Auto layout positions this layer.");
      }
      const key = fieldId === "layer.x" ? "x" : fieldId === "layer.y" ? "y" : "rotationDegrees";
      updated = { ...layer, transform: { ...layer.transform, [key]: parsed } };
      break;
    }
    case "layer.opacityPercent":
      if (parsed < 0 || parsed > 100) {
        throw new Error("Opacity must be between 0 and 100 percent.");
      }
      updated = { ...layer, opacityPercent: parsed };
      break;
    case "appearance.cornerRadius":
      updated = applyAppearanceNumericEdit(layer, fieldId, parsed);
      break;
    case "layer.width":
    case "layer.height": {
      const axis = fieldId === "layer.width" ? "width" : "height";
      const reason = dimensionEditReason(baseDesign, layer, axis);
      if (reason !== undefined) {
        throw new Error(reason);
      }
      if (parsed <= 0) {
        throw new Error("Layer dimensions must be greater than zero.");
      }
      if (layer.kind === "text" && axis === "width") {
        updated = { ...layer, widthMode: "fixed", fixedWidth: parsed };
        break;
      }
      if (!hasEditableSize(layer)) {
        throw new Error("The selected layer has no editable dimensions.");
      }
      const size = { ...layer.size, [axis]: parsed };
      if (!validLogicalDimensions(size)) throw new Error("Layer dimensions must be finite and nonnegative.");
      if (isFrameLayer(layer) && !(layer.kind === "frame" && layer.containerRole === "section")) {
        const result = processor.resolvePlacementProposal({
          frameId: layer.layerId,
          size,
          fixedAxes: [axis],
        });
        if (!result.accepted) {
          throw new Error(requireReason(result.reason, "Frame resize"));
        }
        return result.resolvedProposal?.design ?? baseDesign;
      }
      updated = { ...layer, size };
      break;
    }
    default: {
      if (layer.kind !== "text") {
        throw new Error("The selected layer is not a text layer.");
      }
      const key = fieldId === "text.fontSize"
        ? "fontSize"
        : fieldId === "text.letterSpacing" ? "letterSpacing" : "lineHeightPercent";
      const { minimum, maximum, message } = textStyleLimits[key];
      if (parsed < minimum || parsed > maximum) {
        throw new Error(message);
      }
      updated = { ...layer, style: { ...layer.style, [key]: parsed } };
      textLayoutRules.measureTextDraft(updated, updated.text);
      break;
    }
  }

  const design = replaceDesignLayer(baseDesign, updated);
  const result = processor.resolvePropertyCommand({ baseDesign, design });
  if (!result.accepted) {
    throw new Error(requireReason(result.reason, "Property edit layout resolution"));
  }
  return result.command?.design ?? baseDesign;
}

const pairedFields = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 0.75,
};

const sizingAxes = ["width", "height"] as const;
const sizingLabels = { fixed: "Fixed", hug: "Hug", fill: "Fill" };

function isOrdinaryTopLevelFrame(
  layer: AuthoredDesignLayerRecord | undefined,
): layer is AuthoredFrameLayer {
  return (
    layer !== undefined &&
    layer.kind === "frame" &&
    layer.parentLayerId === null
  );
}

function componentDescendantFor(
  design: DesignCompositionSnapshot,
  instance: AuthoredComponentInstanceLayer,
  descendantId: ComponentDescendantContext["descendant"]["logicalDescendantId"] & string,
): AuthoredDesignLayerRecord | undefined {
  const component = instance.component;
  const definitionId =
    component.kind === "definition"
      ? component.definitionId
      : Object.values(design.variantFamilies).find(
          (family) => family.familyId === component.familyId,
        )?.definitionIdsByMemberId[component.memberId];
  if (definitionId === undefined) {
    return undefined;
  }

  const definition = Object.values(design.componentDefinitions).find(
    (candidate) => candidate.definitionId === definitionId,
  );

  if (definition === undefined) {
    throw new Error(
      `Component definition ${definitionId} does not exist.`,
    );
  }

  const root = findLayer(design, definition.rootLayerId);

  if (
    root === undefined ||
    root.kind !== "component-definition" ||
      root.definitionId !== definitionId
  ) {
    throw new Error(
      `Component definition ${definition.definitionId} has no matching root layer.`,
    );
  }

  const descendants = Object.values(design.layers).filter((layer) => {
    if (layer.layerId === root.layerId) {
      return false;
    }

    let parentId = layer.parentLayerId;

    while (parentId !== null) {
      if (parentId === root.layerId) {
        return layer.logicalDescendantId === descendantId;
      }

      const parent = findLayer(design, parentId);

      if (parent === undefined) {
        throw new Error(`Parent layer ${parentId} does not exist.`);
      }

      parentId = parent.parentLayerId;
    }

    return false;
  });

  if (descendants.length > 1) {
    throw new Error(
      `Logical component descendant ${descendantId} is duplicated.`,
    );
  }

  return descendants[0];
}

function componentDescendantContext(
  design: DesignCompositionSnapshot,
  selection: EditorLayerSelectionReference | undefined,
): ComponentDescendantContext | undefined {
  if (selection?.kind !== "component-descendant") {
    return undefined;
  }

  const instanceLayer = findLayer(design, selection.instanceId);

  if (instanceLayer === undefined || instanceLayer.kind !== "component-instance") {
    throw new Error(
      `Component instance ${selection.instanceId} does not exist.`,
    );
  }

  const descendant = componentDescendantFor(
    design,
    instanceLayer,
    selection.descendantId,
  );

  if (descendant === undefined) {
    return undefined;
  }

  return { instance: instanceLayer, descendant };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  throw error;
}

function isPrototypeActionKind(
  value: string,
): value is PrototypeActionKind {
  return (
    value === "navigate-to" ||
    value === "back" ||
    value === "open-overlay" ||
    value === "close-overlay" ||
    value === "change-variant"
  );
}

function isPrototypeAnimationKind(
  value: string,
): value is PrototypeAnimationKind {
  return (
    value === "instant" ||
    value === "dissolve" ||
    value === "slide-left" ||
    value === "slide-right" ||
    value === "smart-animate"
  );
}

function isBooleanGeometryOperation(
  value: string,
): value is BooleanGeometryOperation {
  return (
    value === "union" ||
    value === "subtract" ||
    value === "intersect" ||
    value === "exclude"
  );
}

function requireIssue(
  issue: RuntimeIssue | undefined,
  operation: string,
): RuntimeIssue {
  if (issue === undefined) {
    throw new Error(`${operation} was rejected without its required issue.`);
  }

  return issue;
}

function requireReason(
  reason: string | undefined,
  operation: string,
): string {
  if (reason === undefined) {
    throw new Error(`${operation} was rejected without its required reason.`);
  }

  return reason;
}

function interactionAnimation(
  action: PrototypeAction,
): PrototypeAnimation | undefined {
  switch (action.kind) {
    case "navigate-to":
    case "back":
      return action.animation;
    case "open-overlay":
    case "close-overlay":
      if (action.animation.kind === "instant") {
        return { kind: "instant" };
      }

      if (
        action.animation.durationMs !== undefined &&
        action.animation.easing !== undefined
      ) {
        return {
          kind: "dissolve",
          durationMs: action.animation.durationMs,
          easing: action.animation.easing,
        };
      }

      return { kind: "instant" };
    case "change-variant":
      return undefined;
  }
}

function displayLayerName(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): string {
  const layer = findLayer(design, layerId);

  if (layer === undefined) {
    throw new Error(`Layer ${layerId} does not exist.`);
  }

  return layer.name;
}

export interface DesignInspectorProps {
  onFeedbackChange?(notice: FeedbackToastNotice | null): void;
  alignmentControls?: ReactNode;
  booleanControls?: ReactNode;
  onAddAutoLayout?(): void;
  onExportPage?(): void;
  textRangeStyle?: Partial<TextLayerStyle>;
  onFormatSelectedText?(layerId: AuthoredDesignLayerIdentity, patch: Partial<TextLayerStyle>): boolean;
  imagePreviews?: ReadonlyMap<string, { href: string }>;
  onLocatePrototypeDestination(
    destinationFrameId: AuthoredDesignLayerIdentity,
  ): void;
  onEnterCropMode(layerId: AuthoredDesignLayerIdentity): void;
  onFinishCropEdit(): void;
  onNavigateToMainComponent(instanceId: AuthoredDesignLayerIdentity): void;
}

export function DesignInspector({
  onFeedbackChange,
  alignmentControls,
  booleanControls,
  onAddAutoLayout,
  onExportPage,
  onFormatSelectedText,
  textRangeStyle,
  imagePreviews,
  onLocatePrototypeDestination,
  onEnterCropMode,
  onFinishCropEdit,
  onNavigateToMainComponent,
}: DesignInspectorProps): ReactElement {
  const editorUiTheme = useEditorWorkspaceTheme();
  const queryClient = useQueryClient();
  const draftOwner = useMemo(() => new DesignDocumentDraft(), []);
  const fontVersion = useSyncExternalStore(subscribeFontLibrary, fontLibraryVersion, fontLibraryVersion);
  const textLayoutRules = useMemo(() => new SharedTextLayoutRules(), [fontVersion]);
  const imageAssetInterface = useMemo(
    () => new ImageAssetInterface(),
    [],
  );
  const componentProcessor = useMemo(
    () => new ReusableComponentProcessor(imageAssetInterface),
    [imageAssetInterface],
  );
  const prototypeProcessor = useMemo(
    () => new PrototypeConfigurationProcessor(),
    [],
  );
  const geometryAdapter = useMemo(
    () => new PaperJsGeometryAdapter(),
    [],
  );
  const projection = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );
  const continuity = useEditorUiStore((state) => state.continuity);
  const canvasGesture = useEditorUiStore((state) => state.gesturePreviewProposal);
  const responsiveGesturePreview = canvasGesture?.valid
    ? canvasGesture.responsiveLayout ?? null
    : null;
  const inspectorPreview = useEditorUiStore((state) => state.inspectorPropertyPreview);
  const prototypeSourceLayerId = useEditorUiStore(
    (state) => state.prototypeSourceLayerId,
  );
  const prototypeConnectionProposal = useEditorUiStore(
    (state) => state.prototypeConnectionProposal,
  );
  const interactionDraft = useEditorUiStore(
    (state) => state.prototypeInteractionDraft,
  );
  const selectedReference =
    continuity.selection?.length === 1
      ? continuity.selection[0]
      : undefined;

  const design = projection?.currentDesign ?? null;
  const selectedLayerId =
    selectedReference?.kind === "authored-layer"
      ? selectedReference.layerId
      : null;
  const selectedLayer =
    design === null || selectedLayerId === null
      ? undefined
      : findLayer(design, selectedLayerId);
  const selectedDescendant =
    design === null
      ? undefined
      : componentDescendantContext(design, selectedReference);
  function updateTypography(patch: Partial<TextLayerStyle>, selection = true): void {
    if (selectedLayer?.kind !== "text" || design === null || layerLockReason(design, selectedLayer) !== undefined) return;
    if ("fontFamily" in patch || "fontWeight" in patch || "italic" in patch) {
      patch = { ...patch, fontStyleName: undefined, fontPostScriptName: undefined };
    }
    if (selection && onFormatSelectedText?.(selectedLayer.layerId, patch)) return;
    updateLayerRecord(selectedLayer.layerId, (layer) => {
      if (layer.kind !== "text") return layer;
      const textRuns = layer.textRuns?.flatMap((run) => {
        const style = { ...run.style };
        for (const key of Object.keys(patch) as (keyof TextLayerStyle)[]) delete style[key];
        return Object.keys(style).length ? [{ ...run, style }] : [];
      });
      return { ...layer, style: { ...layer.style, ...patch }, ...(textRuns ? { textRuns } : {}) };
    });
  }

  const selectedPageId = continuity.activePageId;
  const selectedPage =
    design === null || selectedPageId === undefined
      ? undefined
      : findPage(design, selectedPageId);
  const geometryDesign =
    inspectorPreview !== null &&
    inspectorPreview.baseDesign === design &&
    inspectorPreview.layerId === selectedLayerId
      ? inspectorPreview.design
      : responsiveGesturePreview?.candidateDesign ?? design;
  const resolvedGeometry = useMemo(() => {
    if (geometryDesign === null || selectedLayerId === null) {
      return undefined;
    }
    try {
      const selected = findLayer(geometryDesign, selectedLayerId);
      if (selected === undefined) return undefined;
      const base = sceneEditBase(geometryDesign);
      if (base !== undefined && recordedResolvedSceneEdit(geometryDesign, base)?.includes(selectedLayerId) && !onlySiblingOrderChanged(base.layers[selectedLayerId], selected) && "size" in selected) {
        return { x: selected.transform.x, y: selected.transform.y, ...selected.size };
      }
      let root = selected;
      while (root.parentLayerId !== null) { const parent = findLayer(geometryDesign, root.parentLayerId); if (parent === undefined) throw new Error("The selected layer's parent is unavailable."); root = parent; }
      return new ResponsiveLayoutProcessor(textLayoutRules, geometryDesign)
        .resolveNodesPreview(geometryDesign, [root.layerId]).geometry[selectedLayerId];
    } catch (error: unknown) {
      return {
        error: error instanceof Error ? error.message : "The geometry could not be calculated.",
      };
    }
  }, [geometryDesign, selectedLayerId, textLayoutRules]);

  const imageAssetsQuery = useQuery({
    queryKey: documentAssetsQueryKey(projection?.documentId ?? null),
    enabled: projection !== null,
    queryFn: async () => {
      const current = draftOwner.getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Image assets require an open design document.");
      }

      return imageAssetInterface.listDocumentSources(current.documentId);
    },
  });

  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string>>({});
  const fieldDraftsRef = useRef<Record<string, string>>({});
  const [interactionNumericDrafts, setInteractionNumericDrafts] = useState<
    Record<string, string>
  >({});
  const [interactionNumericIssues, setInteractionNumericIssues] = useState<
    Record<string, string>
  >({});
  const [feedback, setFeedback] = useState<InspectorFeedback | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    appearance: true,
    position: true,
    text: true,
    layout: true,
    autoLayout: true,
    prototype: true,
    component: true,
    image: true,
  });
  const [replacementPending, setReplacementPending] = useState(false);
  const [pendingTargetAction, setPendingTargetAction] = useState<{
    interactionId: PrototypeInteractionIdentity;
    kind: "navigate-to" | "open-overlay";
  } | null>(null);
  const replacementPendingRef = useRef(false);
  const replacementInputRef = useRef<HTMLInputElement | null>(null);
  const scrubRef = useRef<ActiveScrub | null>(null);

  const setFeedbackMessage = useCallback(
    (message: string, severity: InspectorFeedback["severity"] = "error") => {
      setFeedback({ message, severity });
    },
    [],
  );

  useEffect(() => {
    if (onFeedbackChange === undefined) return;
    onFeedbackChange(feedback === null ? null : {
      id: "inspector-feedback",
      message: feedback.message,
      severity: feedback.severity,
      onClose: () => setFeedback(null),
    });
    return () => onFeedbackChange(null);
  }, [feedback, onFeedbackChange]);

  const geometryIssue = resolvedGeometry !== undefined && "error" in resolvedGeometry
    ? resolvedGeometry.error : undefined;
  useEffect(() => {
    if (geometryIssue !== undefined) setFeedbackMessage(geometryIssue);
  }, [geometryIssue, setFeedbackMessage]);

  const commitSnapshot = useCallback(
    (
      nextDesign: DesignCompositionSnapshot,
      expectedDocumentId?: NonNullable<typeof projection>["documentId"],
    ): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("An inspector edit requires an open design.");
      }

      if (
        expectedDocumentId !== undefined &&
        current.documentId !== expectedDocumentId
      ) {
        throw new Error(
          "The open document changed before the inspector edit could be committed.",
        );
      }

      if (
        current.currentDesign === nextDesign
      ) {
        return;
      }

      draftOwner.applyValidatedCommand(nextDesign);
      setFeedback(null);
    },
    [draftOwner],
  );

  const commitDocumentCommand = useCallback(
    (command: unknown): void => {
      const nextDesign = readResponsiveCommandDesign(command);
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("A document command requires an open design.");
      }

      commitSnapshot(nextDesign, current.documentId);
    },
    [commitSnapshot],
  );

  const setDraftValue = useCallback((fieldId: string, value: string): void => {
    const next = { ...fieldDraftsRef.current, [fieldId]: value };
    fieldDraftsRef.current = next;
    setFieldDrafts(next);
  }, []);

  const clearDraftValue = useCallback((fieldId: string): void => {
    const next = { ...fieldDraftsRef.current };
    delete next[fieldId];
    if (textStyleFields.has(fieldId) || fieldId.startsWith("appearance.")) {
      useEditorUiStore.getState().setInspectorPropertyPreview(null);
    }
    if (fieldId === "text.content" && useEditorUiStore.getState().inspectorPropertyPreview?.descendantId !== undefined) {
      useEditorUiStore.getState().setInspectorPropertyPreview(null);
    }
    fieldDraftsRef.current = next;
    setFieldDrafts(next);
  }, []);

  const updateFieldDraft = useCallback(
    (fieldId: string, candidateValue: unknown): void => {
      if (typeof candidateValue !== "string") {
        throw new TypeError("Inspector field input must be text.");
      }

      setDraftValue(fieldId, candidateValue);

      if (fieldId === "text.content" && selectedReference?.kind === "component-descendant" && design !== null) {
        const { instanceId, descendantId } = selectedReference;
        const result = componentProcessor.proposeInstanceTextOverride(design, instanceId, descendantId, candidateValue);
        useEditorUiStore.getState().setInspectorPropertyPreview(result.accepted && result.command !== undefined
          ? { layerId: instanceId, descendantId, baseDesign: design, design: result.command } : null);
        if (!result.accepted) {
          setFeedbackMessage(result.issue?.message ?? "The instance text override could not be applied.");
          return;
        }
      }

      if (textStyleFields.has(fieldId) && selectedLayer?.kind === "text" && design !== null) {
        const ui = useEditorUiStore.getState();
        try {
          const preview = resolveNumericLayerEdit(design, selectedLayer, fieldId, candidateValue, textLayoutRules);
          ui.setInspectorPropertyPreview({
            layerId: selectedLayer.layerId,
            baseDesign: design,
            design: preview,
          });
        } catch (error: unknown) {
          ui.setInspectorPropertyPreview(null);
          setFeedbackMessage(error instanceof Error ? error.message : "The text style is invalid.");
          return;
        }
      }

      if (fieldId.startsWith("appearance.") && selectedLayer !== undefined && design !== null) {
        const ui = useEditorUiStore.getState();
        try {
          if (candidateValue.trim() === "") {
            throw new Error("Enter a finite appearance value.");
          }
          const next = fieldId === "appearance.cornerRadius"
            ? resolveNumericLayerEdit(design, selectedLayer, fieldId, candidateValue, textLayoutRules)
            : replaceDesignLayer(design, applyAppearanceNumericEdit(selectedLayer, fieldId, Number(candidateValue)));
          ui.setInspectorPropertyPreview({ layerId: selectedLayer.layerId, baseDesign: design, design: next });
        } catch (error: unknown) {
          ui.setInspectorPropertyPreview(null);
          setFeedbackMessage(errorMessage(error));
          return;
        }
      }

      if (
        fieldId === "text.content" &&
        Array.from(candidateValue).length > 2000
      ) {
        setFeedbackMessage(
          "Text is limited to 2,000 Unicode code points.",
        );
        return;
      }

      if (
        fieldId.startsWith("layer.") &&
        fieldId !== "layer.name" &&
        fieldId !== "layer.visible" &&
        fieldId !== "layer.locked" &&
        candidateValue.trim() !== "" &&
        !Number.isFinite(Number(candidateValue))
      ) {
        setFeedbackMessage("Enter a finite numeric value.");
        return;
      }

      setFeedback(null);
    },
    [componentProcessor, design, selectedLayer, selectedReference, setDraftValue, setFeedbackMessage, textLayoutRules],
  );

  const readAuthoredFieldValue = useCallback(
    (fieldId: string): string => {
      if (design === null) {
        return "";
      }

      if (fieldId === "page.name") {
        return selectedPage?.name ?? "";
      }

      if (fieldId === "text.content" && selectedReference?.kind === "component-descendant") {
        return componentProcessor.readInstanceText(design, selectedReference.instanceId, selectedReference.descendantId)?.text ?? "";
      }

      if (selectedLayer === undefined) {
        return "";
      }

      const appearanceLayer = geometryDesign === null ? selectedLayer
        : findLayer(geometryDesign, selectedLayer.layerId) ?? selectedLayer;

      if (fieldId === "appearance.cornerRadius") {
        return supportsCornerRadius(appearanceLayer)
          ? String(
              appearanceLayer.kind === "rectangle"
                ? appearanceLayer.appearance.cornerRadius ?? 0
                : appearanceLayer.cornerRadius,
            )
          : "";
      }

      if (fieldId.startsWith("appearance.fill.")) {
        const fill = readLayerFill(appearanceLayer);
        const endpoint = /^appearance\.fill\.(start|end)\.(x|y)$/u.exec(fieldId);
        if (fill?.kind === "linear-gradient" && fieldId === "appearance.fill.angle") {
          return String(Number(fill.angleDegrees.toFixed(2)));
        }
        if (fill?.kind === "linear-gradient" && endpoint !== null) {
          const point = endpoint[1] === "start" ? fill.start : fill.end;
          return String(point[endpoint[2] as "x" | "y"]);
        }
        const stopPosition = /^appearance\.fill\.stop\.(\d+)\.position$/u.exec(fieldId);
        if (fill?.kind === "linear-gradient" && stopPosition !== null) {
          const stop = fill.stops[Number(stopPosition[1])];
          return stop === undefined ? "" : String(stop.positionPercent);
        }
      }

      if (fieldId.startsWith("appearance.stroke.")) {
        const stroke = readLayerStroke(appearanceLayer);
        if (stroke === undefined || stroke === null) {
          return "";
        }
        if (fieldId === "appearance.stroke.width") {
          return String(stroke.width);
        }
        if (fieldId === "appearance.stroke.dashLength") {
          return stroke.dash === null ? "" : String(stroke.dash.dashLength);
        }
        if (fieldId === "appearance.stroke.gapLength") {
          return stroke.dash === null ? "" : String(stroke.dash.gapLength);
        }
      }

      if (fieldId.startsWith("appearance.shadow.")) {
        const shadow = readLayerShadow(appearanceLayer);
        if (shadow === undefined || shadow === null) {
          return "";
        }
        const property = fieldId.slice("appearance.shadow.".length);
        if (property === "offsetX" || property === "offsetY" || property === "blur") {
          return String(shadow[property]);
        }
      }

      switch (fieldId) {
        case "layer.name":
          return selectedLayer.name;
        case "layer.x":
          return String(selectedLayer.transform.x);
        case "layer.y":
          return String(selectedLayer.transform.y);
        case "layer.rotationDegrees":
          return String(selectedLayer.transform.rotationDegrees);
        case "layer.opacityPercent":
          return String(selectedLayer.opacityPercent);
        case "layer.width":
        case "layer.height":
          if (
            selectedLayer.kind === "frame" ||
            selectedLayer.kind === "component-definition" ||
            selectedLayer.kind === "rectangle" ||
            selectedLayer.kind === "ellipse" ||
            selectedLayer.kind === "polygon" ||
            selectedLayer.kind === "image"
          ) {
            return String(
              fieldId === "layer.width"
                ? selectedLayer.size.width
                : selectedLayer.size.height,
            );
          }
          return "";
        case "text.content":
          return selectedLayer.kind === "text" ? selectedLayer.text : "";
        case "text.fontSize":
          return selectedLayer.kind === "text"
            ? String(textRangeStyle?.fontSize ?? selectedLayer.style.fontSize)
            : "";
        case "text.letterSpacing":
          return selectedLayer.kind === "text"
            ? String(textRangeStyle?.letterSpacing ?? selectedLayer.style.letterSpacing)
            : "";
        case "text.lineHeightPercent":
          return selectedLayer.kind === "text"
            ? String(selectedLayer.style.lineHeightPercent)
            : "";
        default:
          return "";
      }
    },
    [componentProcessor, design, geometryDesign, selectedLayer, selectedPage, selectedReference, textRangeStyle],
  );

  const updateLayerRecord = useCallback(
    (
      layerId: AuthoredDesignLayerIdentity,
      update: (layer: AuthoredDesignLayerRecord) => AuthoredDesignLayerRecord,
    ): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Layer editing requires an open design.");
      }

      const layer = findLayer(current.currentDesign, layerId);

      if (layer === undefined) {
        throw new Error(`Layer ${layerId} does not exist.`);
      }

      const next = replaceDesignLayer(current.currentDesign, update(layer));
      const result = new ResponsiveLayoutProcessor(
        textLayoutRules,
        current.currentDesign,
      ).resolvePropertyCommand({
        baseDesign: current.currentDesign,
        design: next,
      });

      if (!result.accepted) {
        setFeedbackMessage(
          requireReason(result.reason, "Property edit layout resolution"),
        );
        return;
      }

      if (result.command !== undefined) {
        commitSnapshot(
          readResponsiveCommandDesign(result.command),
          current.documentId,
        );
      }
    },
    [commitSnapshot, setFeedbackMessage, textLayoutRules],
  );

  const updatePageRecord = useCallback(
    (
      pageId: AuthoredDesignPageIdentity,
      update: (page: AuthoredDesignPageRecord) => AuthoredDesignPageRecord,
    ): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Page editing requires an open design.");
      }

      const next = structuredClone(current.currentDesign);
      const pageIndex = next.pages.findIndex(
        (page) => page.pageId === pageId,
      );

      if (pageIndex < 0) {
        throw new Error(`Page ${pageId} does not exist.`);
      }

      const page = next.pages[pageIndex];

      if (page === undefined) {
        throw new Error(`Page ${pageId} is unavailable.`);
      }

      next.pages[pageIndex] = update(page);
      commitSnapshot(next, current.documentId);
    },
    [commitSnapshot],
  );

  const isSelectedLayerInComponentDefinition = useCallback(
    (
      currentDesign: DesignCompositionSnapshot,
      layer: AuthoredDesignLayerRecord,
    ): boolean => {
      let current: AuthoredDesignLayerRecord | undefined = layer;

      while (current !== undefined) {
        if (current.kind === "component-definition") {
          return true;
        }

        if (current.parentLayerId === null) {
          return false;
        }

        current = findLayer(currentDesign, current.parentLayerId);

        if (current === undefined) {
          throw new Error("The authored hierarchy has a missing parent.");
        }
      }

      return false;
    },
    [],
  );

  const commitFieldValue = useCallback(
    (fieldId: string, value: string): boolean => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Inspector fields require an open design.");
      }

      if (fieldId === "page.name") {
        const pageId = selectedPage?.pageId;

        if (pageId === undefined) {
          setFeedbackMessage("Select an available page before renaming it.");
          return false;
        }

        if (value.trim() === "") {
          setFeedbackMessage("A page name cannot be empty.");
          return false;
        }

        updatePageRecord(pageId, (page) => ({ ...page, name: value }));
        return true;
      }

      if (fieldId.startsWith("variant.value.")) {
        const memberId = fieldId.slice("variant.value.".length) as ComponentVariantMemberIdentity;
        const result = componentProcessor.setVariantValueFromDraft(
          memberId,
          value,
        );
        if (!result.accepted) {
          setFeedbackMessage(
            requireIssue(result.issue, "Changing a variant value").message,
          );
          return false;
        }
        setFeedback(null);
        return true;
      }

      const selectedComponent = componentDescendantContext(
        current.currentDesign,
        selectedReference,
      );
      const layer = selectedLayerId === null
        ? undefined
        : findLayer(current.currentDesign, selectedLayerId);

      if (
        selectedComponent === undefined &&
        (layer === undefined || selectedLayerId === null)
      ) {
        setFeedbackMessage("Select a layer before editing its properties.");
        return false;
      }

      if (layer !== undefined && fieldId !== "layer.name") {
        const reason = layerLockReason(current.currentDesign, layer);
        if (reason !== undefined) {
          setFeedbackMessage(reason);
          return false;
        }
      }

      if (selectedComponent !== undefined) {
        const { instance, descendant } = selectedComponent;
        const logicalDescendantId = descendant.logicalDescendantId;

        if (logicalDescendantId === undefined) {
          throw new Error(
            "The selected component descendant has no stable logical identity.",
          );
        }

        if (layerLockReason(current.currentDesign, instance) !== undefined) {
          setFeedbackMessage("Unlock the component instance before editing it.");
          return false;
        }

        if (fieldId === "text.content") {
          const result = componentProcessor.proposeInstanceTextOverride(
            current.currentDesign, instance.layerId, logicalDescendantId, value,
          );
          if (!result.accepted) {
            setFeedbackMessage(result.issue?.message ?? "The instance text override could not be applied.");
            return false;
          }
          if (result.command !== undefined) {
            commitSnapshot(result.command, current.documentId);
          }
          return true;
        }

        if (fieldId === "component.imageSource") {
          if (descendant.kind !== "image") {
            setFeedbackMessage(
              "The selected component descendant is not an image.",
            );
            return false;
          }

          const collection = imageAssetsQuery.data;

          if (collection === undefined) {
            setFeedbackMessage(
              "Load this document’s authorized image assets before choosing a source.",
              "info",
            );
            return false;
          }

          if (collection.documentId !== current.documentId) {
            throw new Error(
              "The image asset collection belongs to a different document.",
            );
          }

          const descriptor = collection.assets.find(
            (asset) => asset.sourceId === value,
          );

          if (
            descriptor === undefined ||
            !current.currentDesign.imageSourceIds.includes(
              descriptor.sourceId,
            )
          ) {
            setFeedbackMessage(
              "Choose an image source available to this document.",
            );
            return false;
          }

          const result = componentProcessor.setImageSourceOverride(
            instance.layerId,
            logicalDescendantId,
            descriptor.sourceId,
          );
          if (!result.accepted) {
            setFeedbackMessage(
              requireIssue(result.issue, "Component image source edit").message,
            );
            return false;
          }
          if (result.command !== undefined) {
            useDesignStore
              .getState()
              .applyComponentImageSourceOverride(result.command);
          }
          return true;
        }
      }

      if (layer === undefined || selectedLayerId === null) {
        setFeedbackMessage("Select a layer before editing its properties.");
        return false;
      }

      if (
        fieldId === "layer.name" &&
        value.trim() !== ""
      ) {
        updateLayerRecord(layer.layerId, (currentLayer) => ({
          ...currentLayer,
          name: value,
        }));
        return true;
      }

      if (fieldId === "text.content") {
        if (
          layer.kind !== "text" ||
          Array.from(value).length > 2000
        ) {
          setFeedbackMessage(
            layer.kind === "text"
              ? "Text is limited to 2,000 Unicode code points."
              : "The selected layer is not a text layer.",
          );
          return false;
        }

        const updated: AuthoredTextLayer = {
          ...layer, text: value,
          ...(layer.textRuns ? { textRuns: rebaseTextRanges(layer.textRuns, layer.text, value) } : {}),
        };
        textLayoutRules.measureTextDraft(updated, value);

        if (
          isSelectedLayerInComponentDefinition(current.currentDesign, layer)
        ) {
          const proposedDesign = structuredClone(current.currentDesign);
          replaceLayer(proposedDesign, layer.layerId, updated);
          const result = componentProcessor.commitPropertyEdit({
            baseDesign: current.currentDesign,
            design: proposedDesign,
            target: { kind: "definition-layer", layerId: layer.layerId },
            property: "text",
          });
          if (!result.accepted) {
            setFeedbackMessage(requireIssue(result.issue, "Component master text edit").message);
            return false;
          }
          if (result.command !== undefined) {
            commitDocumentCommand(result.command);
          }
          return true;
        }

        updateLayerRecord(layer.layerId, () => updated);
        return true;
      }

      if (fieldId.startsWith("appearance.") && !numericLayerFields.has(fieldId)) {
        if (value.trim() === "" || !Number.isFinite(Number(value))) {
          setFeedbackMessage("Enter a finite appearance value.");
          return false;
        }
        const parsed = Number(value);
        if (
          (fieldId === "appearance.stroke.width" ||
            fieldId === "appearance.stroke.dashLength" ||
            fieldId === "appearance.stroke.gapLength" ||
            fieldId === "appearance.shadow.blur") &&
          parsed < 0
        ) {
          setFeedbackMessage("This appearance value cannot be negative.");
          return false;
        }

        try {
          updateLayerRecord(layer.layerId, (currentLayer) =>
            applyAppearanceNumericEdit(currentLayer, fieldId, parsed),
          );
        } catch (error: unknown) {
          setFeedbackMessage(
            error instanceof Error
              ? error.message
              : "The appearance value could not be applied.",
          );
          return false;
        }
        return true;
      }

      if (
        (fieldId === "layer.x" || fieldId === "layer.y" || fieldId === "layer.rotationDegrees") &&
        isSelectedLayerInComponentDefinition(current.currentDesign, layer)
      ) {
        setFeedbackMessage("Use the canvas handles to change the component’s position or rotation.");
        return false;
      }

      if (fieldId.startsWith("layout.")) {
        const setting = fieldId.slice("layout.".length);
        if (!isLayoutScrubField(setting) || value.trim() === "") {
          setFeedbackMessage("Enter a finite, nonnegative spacing value.");
          return false;
        }
        const result = new ResponsiveLayoutProcessor(textLayoutRules, current.currentDesign)
          .resolveScrubValue({ frameId: layer.layerId, setting }, Number(value));
        if (!result.accepted) {
          setFeedbackMessage(requireReason(result.reason, "Auto layout spacing"));
          return false;
        }
        if (result.command !== undefined) {
          commitDocumentCommand(result.command);
        }
        return true;
      }

      if (numericLayerFields.has(fieldId)) {
        try {
          const candidate = resolveNumericLayerEdit(
            current.currentDesign,
            layer,
            fieldId,
            value,
            textLayoutRules,
          );
          if (layer.kind === "text" && (fieldId === "text.fontSize" || fieldId === "text.letterSpacing")) {
            const property = fieldId === "text.fontSize" ? "fontSize" : "letterSpacing";
            if (onFormatSelectedText?.(layer.layerId, { [property]: Number(value) })) return true;
          }
          commitSnapshot(candidate, current.documentId);
          return true;
        } catch (error: unknown) {
          setFeedbackMessage(error instanceof Error ? error.message : "The numeric edit could not be applied.");
          return false;
        }
      }

      if (fieldId === "mask.boundary" || fieldId === "mask.contents") {
        if (layer.kind !== "mask-group") {
          setFeedbackMessage("The selected layer is not a mask group.");
          return false;
        }

        const requestedIds =
          fieldId === "mask.boundary"
            ? [value as AuthoredDesignLayerIdentity]
            : value
                .split(",")
                .map((candidate) => candidate.trim())
                .filter((candidate) => candidate.length > 0) as AuthoredDesignLayerIdentity[];

        const referencedLayers = requestedIds.map((id) => {
          const referenced = findLayer(current.currentDesign, id);

          if (referenced === undefined) {
            throw new Error(`Mask layer ${id} does not exist.`);
          }

          if (referenced.pageId !== layer.pageId) {
            throw new Error("Mask members must belong to the mask page.");
          }

          return referenced;
        });

        if (new Set(requestedIds).size !== requestedIds.length) {
          setFeedbackMessage("Mask members must have distinct identities.");
          return false;
        }

        if (fieldId === "mask.boundary") {
          const boundary = referencedLayers[0];

          if (
            boundary === undefined ||
            (boundary.kind !== "rectangle" &&
              boundary.kind !== "ellipse" &&
              boundary.kind !== "polygon" &&
              (boundary.kind !== "vector-path" ||
                boundary.subpaths.some((subpath) => !subpath.closed)))
          ) {
            setFeedbackMessage(
              "A mask boundary must be a closed authored shape or path.",
            );
            return false;
          }

          updateLayerRecord(layer.layerId, (currentLayer) => {
            if (currentLayer.kind !== "mask-group") {
              throw new Error("The mask group changed during editing.");
            }

            return {
              ...currentLayer,
              boundaryLayerId: boundary.layerId,
            };
          });
          return true;
        }

        if (requestedIds.includes(layer.boundaryLayerId)) {
          setFeedbackMessage(
            "A mask boundary cannot also be listed as mask content.",
          );
          return false;
        }

        updateLayerRecord(layer.layerId, (currentLayer) => {
          if (currentLayer.kind !== "mask-group") {
            throw new Error("The mask group changed during editing.");
          }

          return {
            ...currentLayer,
            contentLayerIds: requestedIds,
          };
        });
        return true;
      }

      setFeedbackMessage(`Property ${fieldId} is not editable here.`);
      return false;
    },
    [
      commitDocumentCommand,
      commitSnapshot,
      onFormatSelectedText,
      componentProcessor,
      imageAssetsQuery.data,
      isSelectedLayerInComponentDefinition,
      selectedLayerId,
      selectedPage,
      selectedReference,
      setFeedbackMessage,
      textLayoutRules,
      updateLayerRecord,
      updatePageRecord,
    ],
  );

  const commitComponentImageSource = useCallback(
    async (
      instanceId: AuthoredDesignLayerIdentity,
      descendantId: NonNullable<AuthoredDesignLayerRecord["logicalDescendantId"]>,
      sourceId: ImageSourceIdentity,
    ): Promise<void> => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();
      const collection = imageAssetsQuery.data;

      if (current === null || collection === undefined) {
        setFeedbackMessage(
          "Load this document’s authorized image assets before choosing a source.",
          "info",
        );
        return;
      }

      if (collection.documentId !== current.documentId) {
        setFeedbackMessage(
          "The image asset collection belongs to a different document.",
        );
        return;
      }

      const descriptor = collection.assets.find(
        (asset) => asset.sourceId === sourceId,
      );

      if (
        descriptor === undefined ||
        !current.currentDesign.imageSourceIds.includes(sourceId)
      ) {
        setFeedbackMessage(
          "Choose an image source available to this document.",
        );
        return;
      }

      try {
        const content = await imageAssetInterface.readSourceBytes(sourceId);

        if (
          content.sourceId !== sourceId ||
          content.mediaType !== descriptor.mediaType
        ) {
          throw new Error(
            "The authorized image content does not match its document asset descriptor.",
          );
        }

        const bytes = new Uint8Array(content.bytes.byteLength);
        bytes.set(content.bytes);
        const bitmap = await createImageBitmap(
          new Blob([bytes], { type: content.mediaType }),
        );
        bitmap.close();

        const latest = useDesignStore
          .getState()
          .getOpenDesignDraftProjection();
        const selection = useEditorUiStore.getState().continuity.selection;
        const selectedReferenceNow =
          selection?.length === 1 ? selection[0] : undefined;
        const targetStillSelected =
          latest !== null &&
          latest.documentId === current.documentId &&
          selectedReferenceNow?.kind === "component-descendant" &&
          selectedReferenceNow.instanceId === instanceId &&
          selectedReferenceNow.descendantId === descendantId;

        if (!targetStillSelected) {
          setFeedbackMessage(
            "The selected component descendant changed while the image source was loading.",
          );
          return;
        }

        imageAssetInterface.projectSourcePreviewState(
          current.documentId,
          sourceId,
          "ready",
        );
        setDraftValue("component.imageSource", sourceId);
        commitFieldValue("component.imageSource", sourceId);
      } catch (error: unknown) {
        imageAssetInterface.projectSourcePreviewState(
          current.documentId,
          sourceId,
          "failed",
        );
        setFeedbackMessage(
          error instanceof Error
            ? error.message
            : "The authorized image source could not be loaded.",
        );
      }
    },
    [
      commitFieldValue,
      imageAssetInterface,
      imageAssetsQuery.data,
      setDraftValue,
      setFeedbackMessage,
    ],
  );

  const commitField = useCallback(
    (fieldOrCommand: unknown): void => {
      if (typeof fieldOrCommand !== "string") {
        commitDocumentCommand(fieldOrCommand);
        return;
      }

      const value = fieldDraftsRef.current[fieldOrCommand];

      if (value === undefined) {
        return;
      }

      const committed = commitFieldValue(fieldOrCommand, value);

      if (committed) {
        clearDraftValue(fieldOrCommand);
      }
    },
    [clearDraftValue, commitDocumentCommand, commitFieldValue],
  );

  const onPropertyFieldBlur = useCallback(
    (fieldId: string): void => {
      commitField(fieldId);
    },
    [commitField],
  );

  const cancelFieldDraft = useCallback(
    (fieldId: string): void => {
      clearDraftValue(fieldId);

      if (fieldId.startsWith("layout.")) {
        const current = draftOwner.getOpenDesignDraftProjection();
        const setting = fieldId.slice("layout.".length);
        if (
          current !== null &&
          selectedLayer !== undefined &&
          isLayoutScrubField(setting)
        ) {
          new ResponsiveLayoutProcessor(
            textLayoutRules,
            current.currentDesign,
          ).restoreAuthoredLayoutProjection(
            { frameId: selectedLayer.layerId, setting },
          );
        }
        useEditorUiStore.getState().setResponsiveLayoutPreview(null);
      }

      setFeedback(null);
    },
    [
      clearDraftValue,
      draftOwner,
      selectedLayer,
      textLayoutRules,
    ],
  );

  const onPropertyFieldKeyDown = useCallback(
    (
      fieldId: string,
      event: KeyboardEvent<HTMLElement>,
      singleLine = true,
    ): void => {
      if (event.key === "Enter" && singleLine) {
        event.preventDefault();
        commitField(fieldId);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancelFieldDraft(fieldId);
      }
    },
    [cancelFieldDraft, commitField],
  );

  const beginNumericScrub = useCallback(
    (event: PointerEvent<HTMLElement>, fieldId: string, startValue: number): void => {
      if (
        event.button !== 0 ||
        !(event.target instanceof Element) ||
        event.target.closest("[data-value-scrub-handle]") === null ||
        scrubRef.current !== null ||
        selectedLayerId === null ||
        !Number.isFinite(startValue)
      ) {
        return;
      }

      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      const baseDesign = useDesignStore.getState().currentDesign;
      if (baseDesign === null) {
        return;
      }

      event.currentTarget.setPointerCapture(event.pointerId);
      scrubRef.current = {
        kind: "property",
        fieldId,
        pointerId: event.pointerId,
        startX: event.clientX,
        startValue,
        baseDesign,
        layerId: selectedLayerId,
      };
    },
    [selectedLayerId],
  );

  const resolveNumericScrub = useCallback(
    (event: PointerEvent<HTMLElement>, commit: boolean): void => {
      const scrub = scrubRef.current;
      if (scrub?.kind !== "property" || scrub.pointerId !== event.pointerId) {
        return;
      }
      const current = useDesignStore.getState().getOpenDesignDraftProjection();
      const ui = useEditorUiStore.getState();
      const selection = ui.continuity.selection;
      const layer = findLayer(scrub.baseDesign, scrub.layerId);
      const delta = event.clientX - scrub.startX;
      if (
        current?.currentDesign === scrub.baseDesign &&
        selection?.length === 1 &&
        selection[0]?.kind === "authored-layer" &&
        selection[0].layerId === scrub.layerId &&
        layer !== undefined &&
        (delta !== 0 || !commit)
      ) {
        const value = String(scrub.startValue + delta);
        try {
          const candidate = delta === 0
            ? scrub.baseDesign
            : resolveNumericLayerEdit(scrub.baseDesign, layer, scrub.fieldId, value, textLayoutRules);
          if (commit) {
            commitSnapshot(candidate, current.documentId);
          } else {
            setDraftValue(scrub.fieldId, value);
            ui.setInspectorPropertyPreview({ layerId: scrub.layerId, baseDesign: scrub.baseDesign, design: candidate });
          }
          setFeedback(null);
        } catch (error: unknown) {
          setFeedbackMessage(error instanceof Error ? error.message : "The numeric edit could not be applied.");
        }
      }
      if (commit) {
        scrubRef.current = null;
        clearDraftValue(scrub.fieldId);
        ui.setInspectorPropertyPreview(null);
      }
    },
    [clearDraftValue, commitSnapshot, setDraftValue, setFeedbackMessage, textLayoutRules],
  );

  const focusedSpacingRef = useRef<LayoutScrubField | null>(null);
  const spacingInputPreviewRef = useRef<ReturnType<typeof useEditorUiStore.getState>["inspectorPropertyPreview"]>(null);
  const showSpacingHighlight = useCallback((
    frameId: AuthoredDesignLayerIdentity, setting: LayoutScrubField, value: number,
    editing = false,
  ): void => {
    if (scrubRef.current !== null || !Number.isFinite(value) || value < 0) return;
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null) return;
    const ui = useEditorUiStore.getState();
    if (ui.inspectorPropertyPreview !== null && ui.inspectorPropertyPreview !== spacingInputPreviewRef.current) return;
    const processor = new ResponsiveLayoutProcessor(textLayoutRules, current.currentDesign);
    try {
      const result = editing ? processor.resolveScrubValue({ frameId, setting }, value) : undefined;
      if (result !== undefined && !result.accepted) return;
      const candidate = result?.command?.design ?? current.currentDesign;
      const geometry = result?.command?.resolvedGeometry ?? processor.resolvePreview({ snapshot: candidate }).geometry;
      ui.setResponsiveLayoutPreview({
        frameId, setting, value,
        geometry: readResponsiveGeometry(candidate, geometry, frameId), showGeometry: false,
      });
      if (editing) {
        const preview = { layerId: frameId, baseDesign: current.currentDesign, design: candidate };
        spacingInputPreviewRef.current = preview;
        ui.setInspectorPropertyPreview(preview);
      }
    } catch {
      // Incomplete drafts retain the last valid preview until validation on commit.
    }
  }, [textLayoutRules]);
  const clearSpacingHighlight = useCallback((): void => {
    if (scrubRef.current !== null) return;
    const ui = useEditorUiStore.getState();
    ui.setResponsiveLayoutPreview(null);
    if (ui.inspectorPropertyPreview === spacingInputPreviewRef.current) ui.setInspectorPropertyPreview(null);
    spacingInputPreviewRef.current = null;
  }, []);
  useEffect(() => {
    focusedSpacingRef.current = null;
    return clearSpacingHighlight;
  }, [clearSpacingHighlight, selectedLayerId, projection?.documentId]);

  const beginGapPaddingScrub = useCallback(
    (
      event: PointerEvent<HTMLElement>,
      frameId: AuthoredDesignLayerIdentity,
      field: LayoutScrubField,
      currentValue: number,
    ): void => {
      if (
        event.button !== 0 ||
        !(event.target instanceof Element) ||
        event.target.closest("[data-value-scrub-handle]") === null ||
        scrubRef.current !== null
      ) {
        return;
      }

      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Layout scrubbing requires an open design.");
      }

      const frame = findLayer(current.currentDesign, frameId);

      if (
        frame === undefined ||
        !isFrameLayer(frame) ||
        frame.layout.kind !== "auto"
      ) {
        throw new Error("Gap and padding scrubbing requires an Auto layout frame.");
      }

      if (!Number.isFinite(currentValue)) {
        throw new TypeError("A spacing scrub requires a finite initial value.");
      }

      const identity: ResponsiveLayoutFieldIdentity = {
        frameId,
        setting: field,
      };
      let initialGeometry: Record<
        string,
        { x: number; y: number; width: number; height: number }
      >;
      try {
        const geometry = new ResponsiveLayoutProcessor(
          textLayoutRules,
          current.currentDesign,
        ).resolvePreview({ snapshot: current.currentDesign }).geometry;
        initialGeometry = readResponsiveGeometry(
          current.currentDesign,
          geometry,
          frameId,
        );
      } catch (error: unknown) {
        setFeedbackMessage(errorMessage(error));
        return;
      }

      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      scrubRef.current = {
        kind: "layout",
        identity,
        pointerId: event.pointerId,
        startX: event.clientX,
        startValue: currentValue,
        lastResolvedValue: currentValue,
        baseDesign: current.currentDesign,
        lastResolvedGeometry: initialGeometry,
        showGeometry: false,
      };
      event.currentTarget.focus({ preventScroll: true });
      useEditorUiStore.getState().setResponsiveLayoutPreview({
        ...identity,
        value: currentValue,
        geometry: initialGeometry,
        showGeometry: false,
      });
    },
    [setFeedbackMessage, textLayoutRules],
  );

  const resolveGapPaddingScrub = useCallback(
    (event: PointerEvent<HTMLElement>, commit: boolean): boolean => {
      const scrub = scrubRef.current;

      if (
        scrub === null ||
        scrub.kind !== "layout" ||
        scrub.pointerId !== event.pointerId
      ) {
        return false;
      }

      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current?.currentDesign !== scrub.baseDesign) {
        return false;
      }

      const value = scrub.startValue + event.clientX - scrub.startX;
      const processor = new ResponsiveLayoutProcessor(
        textLayoutRules,
        current.currentDesign,
      );
      const result = processor.resolveScrubValue(
        scrub.identity,
        value,
      );

      if (!result.accepted) {
        setFeedbackMessage(
          requireReason(result.reason, "Auto layout spacing"),
        );
        useEditorUiStore.getState().setResponsiveLayoutPreview({
          ...scrub.identity,
          value: scrub.lastResolvedValue,
          geometry: scrub.lastResolvedGeometry,
          showGeometry: scrub.showGeometry,
        });
        return false;
      }

      const resolvedDesign =
        result.command === undefined
          ? current.currentDesign
          : readResponsiveCommandDesign(result.command);

      useEditorUiStore.getState().setInspectorPropertyPreview({
        layerId: scrub.identity.frameId,
        baseDesign: current.currentDesign,
        design: resolvedDesign,
      });
      const resolvedGeometry = readResponsiveGeometry(
        resolvedDesign,
        result.resolvedGeometry ??
          processor.resolvePreview({ snapshot: resolvedDesign }).geometry,
        scrub.identity.frameId,
      );
      scrub.lastResolvedValue = value;
      scrub.lastResolvedGeometry = resolvedGeometry;
      scrub.showGeometry = true;
      useEditorUiStore.getState().setResponsiveLayoutPreview({
        ...scrub.identity,
        value,
        geometry: resolvedGeometry,
        showGeometry: true,
      });
      setDraftValue(`layout.${scrub.identity.setting}`, String(value));
      setFeedback(null);

      if (commit) {
        commitSnapshot(resolvedDesign, current.documentId);
      }

      return true;
    },
    [
      commitSnapshot,
      setDraftValue,
      setFeedbackMessage,
      textLayoutRules,
    ],
  );

  const previewGapPaddingScrub = useCallback(
    (event: PointerEvent<HTMLElement>): void => {
      resolveGapPaddingScrub(event, false);
    },
    [resolveGapPaddingScrub],
  );

  const commitGapPaddingScrub = useCallback(
    (event: PointerEvent<HTMLElement>): void => {
      const scrub = scrubRef.current;

      if (
        scrub === null ||
        scrub.kind !== "layout" ||
        scrub.pointerId !== event.pointerId
      ) {
        return;
      }

      resolveGapPaddingScrub(event, true);
      clearDraftValue(`layout.${scrub.identity.setting}`);
      useEditorUiStore.getState().setResponsiveLayoutPreview(null);
      useEditorUiStore.getState().setInspectorPropertyPreview(null);
      scrubRef.current = null;
      event.currentTarget.releasePointerCapture(event.pointerId);
    },
    [clearDraftValue, resolveGapPaddingScrub],
  );

  const cancelScrub = useCallback((): void => {
    const scrub = scrubRef.current;
    if (scrub === null) {
      return;
    }
    scrubRef.current = null;
    clearDraftValue(scrub.kind === "layout" ? `layout.${scrub.identity.setting}` : scrub.fieldId);
    setFeedback(null);
    const ui = useEditorUiStore.getState();
    ui.setInspectorPropertyPreview(null);
    ui.setResponsiveLayoutPreview(null);
  }, [clearDraftValue]);

  const onScrubPointerCancel = useCallback((event: PointerEvent<HTMLElement>): void => {
    if (scrubRef.current?.pointerId === event.pointerId) {
      cancelScrub();
    }
  }, [cancelScrub]);

  const onScrubKeyDown = useCallback((event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === "Escape" && scrubRef.current !== null) {
      const { pointerId } = scrubRef.current;
      event.stopPropagation();
      event.preventDefault();
      cancelScrub();
      if (event.currentTarget.hasPointerCapture(pointerId)) {
        event.currentTarget.releasePointerCapture(pointerId);
      }
    }
  }, [cancelScrub]);

  useEffect(() => {
    cancelScrub();
    return cancelScrub;
  }, [cancelScrub, selectedLayerId]);

  const applyProcessorResult = useCallback(
    (result: ProcessorOperationResult, operation: string): void => {
      if (!result.accepted) {
        setFeedbackMessage(requireIssue(result.issue, operation).message);
        return;
      }

      if (result.command !== undefined) {
        commitDocumentCommand(result.command);
      } else {
        setFeedback(null);
      }
    },
    [commitDocumentCommand, setFeedbackMessage],
  );

  const handleImageFitChange = useCallback(
    (value: string): void => {
      if (value !== "contain" && value !== "cover") {
        throw new TypeError("Image fitting must be contain or cover.");
      }

      if (selectedLayer?.kind !== "image") {
        setFeedbackMessage("Select an image layer before changing its fitting.");
        return;
      }

      const fitting: ImageFittingMode = value;
      updateLayerRecord(selectedLayer.layerId, (layer) => {
        if (layer.kind !== "image") {
          throw new Error("The selected image layer changed during editing.");
        }

        return { ...layer, fitting };
      });

      if (fitting === "contain") {
        setFeedbackMessage(
          "Contain centers the complete image; crop editing is unavailable.",
          "info",
        );
      }
    },
    [selectedLayer, setFeedbackMessage, updateLayerRecord],
  );

  const handleCropControlClick = useCallback(
    (selectedId: AuthoredDesignLayerIdentity): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Crop editing requires an open design.");
      }

      const image = findLayer(current.currentDesign, selectedId);

      if (image === undefined || image.kind !== "image") {
        setFeedbackMessage("Select an image layer before entering crop mode.");
        return;
      }

      if (image.fitting === "contain") {
        setFeedbackMessage(
          "Contain centers the complete image; crop editing is unavailable.",
          "info",
        );
        return;
      }

      onEnterCropMode(selectedId);
    },
    [onEnterCropMode, setFeedbackMessage],
  );

  const onReplaceImageControlClick = useCallback(
    (
      documentId: NonNullable<typeof projection>["documentId"],
      layerId: AuthoredDesignLayerIdentity,
    ): void => {
      if (replacementPendingRef.current) {
        setFeedbackMessage(
          "An image replacement is already in progress.",
          "info",
        );
        return;
      }

      try {
        ImageAssetsPanel.captureImageOperationIntent({
          kind: "replacement",
          documentId,
          layerId,
        });
      } catch (error: unknown) {
        setFeedbackMessage(errorMessage(error));
        return;
      }

      replacementInputRef.current?.click();
    },
    [setFeedbackMessage],
  );

  const onReplacementFileSelection = useCallback(
    async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
      const file = event.currentTarget.files?.item(0) ?? undefined;
      event.currentTarget.value = "";

      if (file === undefined) {
        ImageAssetsPanel.beginReplacementUpload(undefined);
        return;
      }

      if (replacementPendingRef.current) {
        setFeedbackMessage(
          "An image replacement is already in progress.",
          "info",
        );
        return;
      }

      const target = ImageAssetsPanel.beginReplacementUpload(file);

      if (target === null) {
        setFeedbackMessage(
          "Replacement selection requires its captured document and image-layer target.",
        );
        return;
      }

      replacementPendingRef.current = true;
      setReplacementPending(true);
      setFeedback(null);

      try {
        const intent = {
          kind: "replacement" as const,
          documentId: target.documentId,
          layerId: target.layerId,
        };
        const descriptor = await imageAssetInterface.uploadSource(
          target.file,
          target.documentId,
          intent,
        );
        try {
          await imageAssetInterface.reconcileAcceptedDescriptor(
            descriptor,
            intent,
          );
        } finally {
          await queryClient.invalidateQueries({
            queryKey: documentAssetsQueryKey(target.documentId),
          });
        }
        setFeedback({
          severity: "success",
          message: "The image source was replaced.",
        });
      } catch (error) {
        setFeedback({
          severity: "error",
          message: errorMessage(error),
        });
      } finally {
        ImageAssetsPanel.settleReplacementUpload(target);
        replacementPendingRef.current = false;
        setReplacementPending(false);
      }
    },
    [imageAssetInterface, queryClient],
  );

  useEffect(() => {
    const input = replacementInputRef.current;

    if (input === null) {
      return;
    }

    const cancelReplacement = (): void => {
      ImageAssetsPanel.cancelReplacementIntent();
    };

    input.addEventListener("cancel", cancelReplacement);
    return () => input.removeEventListener("cancel", cancelReplacement);
  });

  const handleFillColorChange = useCallback(
    (hex: string, alphaText: string): void => {
      const alpha = Number(alphaText);

      if (
        alphaText.trim() === "" ||
        !Number.isFinite(alpha) ||
        alpha < 0 ||
        alpha > 1
      ) {
        setFeedbackMessage("Fill alpha must be between 0 and 1.");
        return;
      }

      const color = colorFromHex(hex, alpha);

      if (color === undefined) {
        setFeedbackMessage("Choose a valid solid fill color.");
        return;
      }

      if (selectedReference?.kind === "component-descendant") {
        const selectedComponent = selectedDescendant;

        if (
          selectedComponent === undefined ||
          selectedComponent.descendant.kind === "component-instance"
        ) {
          setFeedbackMessage("The selected component descendant is unavailable.");
          return;
        }

        const result = componentProcessor.applySolidFillChange(
          [selectedReference],
          color,
        );
        applyProcessorResult(result, "Component fill edit");
        return;
      }

      if (selectedLayer === undefined) {
        setFeedbackMessage("Select a fill-capable layer.");
        return;
      }

      const existingFill = readLayerFill(selectedLayer);

      if (existingFill === undefined) {
        setFeedbackMessage("The selected layer does not support a fill.");
        return;
      }

      if (
        design !== null &&
        isSelectedLayerInComponentDefinition(design, selectedLayer)
      ) {
        const result = componentProcessor.applySolidFillChange(
          [{ kind: "authored-layer", layerId: selectedLayer.layerId }],
          color,
        );
        applyProcessorResult(result, "Component master fill edit");
        return;
      }

      updateLayerRecord(selectedLayer.layerId, (layer) =>
        applyAppearanceColorEdit(layer, { kind: "solid-fill" }, color),
      );
    },
    [
      applyProcessorResult,
      componentProcessor,
      design,
      isSelectedLayerInComponentDefinition,
      selectedDescendant,
      selectedLayer,
      selectedReference,
      setFeedbackMessage,
      updateLayerRecord,
    ],
  );

  const previewAppearanceChange = useCallback((
    update: ((layer: AuthoredDesignLayerRecord) => AuthoredDesignLayerRecord) | null,
  ): void => {
    const ui = useEditorUiStore.getState();
    if (update === null) {
      ui.setInspectorPropertyPreview(null);
      return;
    }
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null || selectedLayerId === null) {
      return;
    }
    const layer = findLayer(current.currentDesign, selectedLayerId);
    if (layer === undefined || layerLockReason(current.currentDesign, layer) !== undefined) {
      return;
    }
    const next = replaceDesignLayer(current.currentDesign, update(layer));
    ui.setInspectorPropertyPreview({ layerId: layer.layerId, baseDesign: current.currentDesign, design: next });
  }, [selectedLayerId]);

  const previewAppearancePatch = useCallback((patch: LayerAppearancePatch | null): void => {
    previewAppearanceChange(patch === null ? null : (layer) => applyLayerAppearancePatch(layer, patch));
  }, [previewAppearanceChange]);

  const commitAppearancePatch = useCallback((patch: LayerAppearancePatch): void => {
    previewAppearanceChange(null);
    if (design !== null && selectedLayer !== undefined && layerLockReason(design, selectedLayer) === undefined) {
      updateLayerRecord(selectedLayer.layerId, (layer) => applyLayerAppearancePatch(layer, patch));
    }
  }, [design, previewAppearanceChange, selectedLayer, updateLayerRecord]);

  const changeAppearanceColor = useCallback((target: AppearanceColorTarget, color: SrgbColor, commit: boolean): void => {
    const update = (layer: AuthoredDesignLayerRecord) => applyAppearanceColorEdit(layer, target, color);
    if (!commit) {
      previewAppearanceChange(update);
      return;
    }
    previewAppearanceChange(null);
    if (design === null || selectedLayer === undefined || layerLockReason(design, selectedLayer) !== undefined) {
      return;
    }
    if (target.kind === "text" && selectedLayer.kind === "text" && onFormatSelectedText?.(selectedLayer.layerId, { color })) return;
    if (target.kind === "solid-fill" && isSelectedLayerInComponentDefinition(design, selectedLayer)) {
      handleFillColorChange(colorToHex(color), String(color.alpha));
    } else {
      updateLayerRecord(selectedLayer.layerId, update);
    }
  }, [design, handleFillColorChange, isSelectedLayerInComponentDefinition, onFormatSelectedText, previewAppearanceChange, selectedLayer, updateLayerRecord]);

  const handleVisibilityOverride = useCallback(
    (
      instanceId: AuthoredDesignLayerIdentity,
      descendantId: NonNullable<AuthoredDesignLayerRecord["logicalDescendantId"]>,
      visible: boolean,
    ): void => {
      const result = componentProcessor.setDescendantVisibilityOverride(
        instanceId,
        descendantId,
        visible,
      );
      applyProcessorResult(result, "Component visibility override");
    },
    [applyProcessorResult, componentProcessor],
  );

  const handleResetOverrideClick = useCallback(
    (
      instanceId: AuthoredDesignLayerIdentity,
      descendantId: NonNullable<AuthoredDesignLayerRecord["logicalDescendantId"]>,
      property: ComponentOverrideProperty,
    ): void => {
      const result = componentProcessor.resetPropertyOverride(
        instanceId,
        descendantId,
        property,
      );
      applyProcessorResult(result, "Resetting a component override");
    },
    [applyProcessorResult, componentProcessor],
  );

  const handleResetAllOverridesClick = useCallback(
    (instanceId: AuthoredDesignLayerIdentity): void => {
      const result = componentProcessor.resetAllInstanceOverrides(instanceId);
      applyProcessorResult(result, "Resetting component overrides");
    },
    [applyProcessorResult, componentProcessor],
  );

  const submitCreateVariantFamilyForm = useCallback(
    (
      event: React.FormEvent<HTMLFormElement>,
      selectedDefinitionId: ComponentDefinitionIdentity,
      familyName: string,
    ): void => {
      event.preventDefault();
      const result = componentProcessor.createVariantFamily(
        selectedDefinitionId,
        familyName,
      );

      if (!result.accepted) {
        setFeedbackMessage(
          requireIssue(result.issue, "Creating a variant family").message,
        );
        return;
      }

      if (result.command === undefined) {
        setFeedbackMessage("Creating a variant family produced no family record.");
        return;
      }
      useDesignStore.getState().applyVariantFamilyCreation(result.command);
      setFeedback(null);
    },
    [componentProcessor, setFeedbackMessage],
  );

  const duplicateFamilyMember = useCallback(
    (selectedDefinitionId: ComponentDefinitionIdentity): void => {
      const result = componentProcessor.duplicateFamilyMember(
        selectedDefinitionId,
      );

      if (!result.accepted) {
        setFeedbackMessage(
          requireIssue(result.issue, "Duplicating a variant member").message,
        );
        return;
      }

      if (result.command === undefined) {
        setFeedbackMessage("Duplicating a variant member produced no copy.");
        return;
      }
      useDesignStore.getState().applyVariantMemberDuplication(result.command);
      setFeedback(null);
    },
    [componentProcessor, setFeedbackMessage],
  );

  const handleDefaultVariantMemberChange = useCallback(
    (
      familyId: ComponentVariantFamilyIdentity,
      memberId: ComponentVariantMemberIdentity,
    ): void => {
      const result = componentProcessor.setDefaultMember(familyId, memberId);
      applyProcessorResult(result, "Changing the default variant");
    },
    [applyProcessorResult, componentProcessor],
  );

  const handleRemoveVariantMember = useCallback(
    (
      familyId: ComponentVariantFamilyIdentity,
      memberId: ComponentVariantMemberIdentity,
    ): void => {
      const result = componentProcessor.removeVariantMember(familyId, memberId);
      if (!result.accepted) {
        setFeedbackMessage(
          requireIssue(result.issue, "Removing a variant member").message,
        );
        return;
      }
      if (result.command === undefined) {
        setFeedbackMessage("Removing a variant member produced no design update.");
        return;
      }

      commitDocumentCommand(result.command);
      if (
        selectedReference?.kind === "authored-layer" &&
        findLayer(result.command, selectedReference.layerId) === undefined
      ) {
        const family = result.command.variantFamilies[familyId];
        const definitionId =
          family?.definitionIdsByMemberId[family.defaultMemberId];
        const definition = Object.values(
          result.command.componentDefinitions,
        ).find((candidate) => candidate.definitionId === definitionId);
        const root =
          definition === undefined
            ? undefined
            : findLayer(result.command, definition.rootLayerId);
        const continuity = useEditorUiStore.getState().continuity;
        if (root?.kind === "component-definition") {
          const contextAccepted = useEditorUiStore
            .getState()
            .setEditorContext(
              {
                activePageId: root.pageId,
                selection: [{ kind: "authored-layer", layerId: root.layerId }],
                view: continuity.view ?? {
                  center: {
                    x: root.transform.x + root.size.width / 2,
                    y: root.transform.y + root.size.height / 2,
                  },
                  zoomPercent: 100,
                },
              },
              result.command,
            );
          if (!contextAccepted) {
            setFeedbackMessage(
              "The member was removed, but its default definition could not be selected.",
            );
            return;
          }
        }
      }
      setFeedback(null);
    },
    [
      commitDocumentCommand,
      componentProcessor,
      selectedReference,
      setFeedbackMessage,
    ],
  );

  const handleInstanceVariantChange = useCallback(
    (
      instanceId: AuthoredDesignLayerIdentity,
      memberId: ComponentVariantMemberIdentity,
    ): void => {
      const result = componentProcessor.switchInstanceVariant(
        instanceId,
        memberId,
      );
      applyProcessorResult(result, "Changing the component variant");
    },
    [applyProcessorResult, componentProcessor],
  );

  const handleDetachInstanceClick = useCallback(
    (instanceId: AuthoredDesignLayerIdentity): void => {
      const result = componentProcessor.detachInstance(instanceId);
      applyProcessorResult(result, "Detaching a component instance");
    },
    [applyProcessorResult, componentProcessor],
  );

  const handleBooleanOperationChange = useCallback(
    (
      booleanId: AuthoredDesignLayerIdentity,
      operationText: string,
    ): void => {
      if (!isBooleanGeometryOperation(operationText)) {
        throw new TypeError("Choose a supported Boolean operation.");
      }

      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Boolean editing requires an open design.");
      }

      const booleanLayer = findLayer(current.currentDesign, booleanId);

      if (booleanLayer === undefined || booleanLayer.kind !== "boolean") {
        setFeedbackMessage("The selected Boolean object is unavailable.");
        return;
      }

      const operands = booleanLayer.operandLayerIds.map((operandId) => {
        const operand = findLayer(current.currentDesign, operandId);

        if (operand === undefined) {
          throw new Error(`Boolean operand ${operandId} does not exist.`);
        }

        return operand;
      });
      const computed = geometryAdapter.computeBoolean(operationText, operands, current.currentDesign.layers);

      if (computed.status === "failure") {
        setFeedbackMessage(computed.reason);
        return;
      }

      const next = structuredClone(current.currentDesign);
      const entry = findLayerEntry(next, booleanId);

      if (entry === undefined || entry[1].kind !== "boolean") {
        throw new Error("The Boolean object changed during validation.");
      }

      next.layers[entry[0]] = { ...entry[1], operation: operationText };
      commitSnapshot(next, current.documentId);
    },
    [commitSnapshot, geometryAdapter, setFeedbackMessage],
  );

  const handleReleaseBooleanClick = useCallback(
    (booleanId: AuthoredDesignLayerIdentity): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Boolean editing requires an open design.");
      }

      const booleanLayer = findLayer(current.currentDesign, booleanId);

      if (booleanLayer === undefined || booleanLayer.kind !== "boolean") {
        setFeedbackMessage("The selected Boolean object is unavailable.");
        return;
      }

      if (booleanLayer.parentLayerId !== null) {
        const parent = findLayer(
          current.currentDesign,
          booleanLayer.parentLayerId,
        );

        if (parent !== undefined && isFrameLayer(parent) && parent.layout.kind === "auto") {
          setFeedbackMessage(
            "Move the Boolean object out of Auto layout before releasing it.",
          );
          return;
        }
      }

      const operands = booleanLayer.operandLayerIds.map((operandId) => {
        const operand = findLayer(current.currentDesign, operandId);

        if (
          operand === undefined ||
          operand.pageId !== booleanLayer.pageId ||
          operand.parentLayerId !== booleanLayer.parentLayerId
        ) {
          throw new Error(
            "Boolean operands must remain available as siblings to release.",
          );
        }

        return operand;
      });

      const next = structuredClone(current.currentDesign);
      const booleanEntry = findLayerEntry(next, booleanId);

      if (booleanEntry === undefined) {
        throw new Error(`Boolean layer ${booleanId} does not exist.`);
      }

      delete next.layers[booleanEntry[0]];
      const operandIds = new Set(
        collectBooleanOperandIds(current.currentDesign.layers, booleanLayer.operandLayerIds),
      );
      const siblingEntries = Object.entries(next.layers)
        .filter(
          ([, layer]) =>
            layer.pageId === booleanLayer.pageId &&
            layer.parentLayerId === booleanLayer.parentLayerId,
        )
        .sort(
          ([, left], [, right]) =>
            left.siblingOrder - right.siblingOrder ||
            left.layerId.localeCompare(right.layerId),
        );
      const restored = operands.map((operand) => ({
        ...operand,
        parentLayerId: booleanLayer.parentLayerId,
      }));
      const before = siblingEntries.filter(
        ([, layer]) =>
          !operandIds.has(layer.layerId) &&
          layer.siblingOrder < booleanLayer.siblingOrder,
      );
      const after = siblingEntries.filter(
        ([, layer]) =>
          !operandIds.has(layer.layerId) &&
          layer.siblingOrder >= booleanLayer.siblingOrder,
      );
      const ordered = [
        ...before.map(([, layer]) => layer),
        ...restored,
        ...after.map(([, layer]) => layer),
      ];

      ordered.forEach((layer, siblingOrder) => {
        replaceLayer(next, layer.layerId, { ...layer, siblingOrder });
      });

      commitSnapshot(next, current.documentId);
    },
    [commitSnapshot, setFeedbackMessage],
  );

  const handleFlattenBooleanClick = useCallback(
    (booleanId: AuthoredDesignLayerIdentity): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Boolean editing requires an open design.");
      }

      const booleanLayer = findLayer(current.currentDesign, booleanId);

      if (booleanLayer === undefined || booleanLayer.kind !== "boolean") {
        setFeedbackMessage("The selected Boolean object is unavailable.");
        return;
      }

      if (booleanLayer.parentLayerId !== null) {
        const parent = findLayer(
          current.currentDesign,
          booleanLayer.parentLayerId,
        );

        if (parent !== undefined && isFrameLayer(parent) && parent.layout.kind === "auto") {
          setFeedbackMessage(
            "Move the Boolean object out of Auto layout before flattening it.",
          );
          return;
        }
      }

      const operands = booleanLayer.operandLayerIds.map((operandId) => {
        const operand = findLayer(current.currentDesign, operandId);

        if (operand === undefined) {
          throw new Error(`Boolean operand ${operandId} does not exist.`);
        }

        if (
          operand.kind !== "rectangle" &&
          operand.kind !== "ellipse" &&
          operand.kind !== "polygon" &&
          operand.kind !== "line" &&
          operand.kind !== "boolean" &&
          operand.kind !== "vector-path"
        ) {
          throw new Error("Boolean operands must be editable closed geometry or stroked lines.");
        }

        return operand;
      });
      const geometry = geometryAdapter.computeBoolean(
        booleanLayer.operation,
        operands,
        current.currentDesign.layers,
      );

      if (geometry.status === "failure") {
        setFeedbackMessage(geometry.reason);
        return;
      }

      if (geometry.value.empty) {
        setFeedbackMessage(
          "An empty Boolean result cannot be flattened.",
          "info",
        );
        return;
      }

      const flattened = geometryAdapter.flattenBooleanResult(geometry.value);

      if (flattened.status === "failure") {
        setFeedbackMessage(flattened.reason);
        return;
      }

      const operandIds = new Set(
        collectBooleanOperandIds(current.currentDesign.layers, booleanLayer.operandLayerIds),
      );

      for (const layer of Object.values(current.currentDesign.layers)) {
        if (layer.layerId === booleanId || operandIds.has(layer.layerId)) {
          continue;
        }

        if (
          layer.kind === "boolean" &&
          layer.operandLayerIds.some((id) => operandIds.has(id))
        ) {
          setFeedbackMessage(
            "The Boolean operands are referenced by another Boolean object.",
          );
          return;
        }

        if (
          layer.kind === "mask-group" &&
          (operandIds.has(layer.boundaryLayerId) ||
            layer.contentLayerIds.some((id) => operandIds.has(id)))
        ) {
          setFeedbackMessage(
            "The Boolean operands are referenced by a mask group.",
          );
          return;
        }
      }

      if (
        Object.values(current.currentDesign.prototype.interactions).some(
          (interaction) => operandIds.has(interaction.sourceLayerId),
        )
      ) {
        setFeedbackMessage(
          "The Boolean operands own prototype interactions and cannot be removed by flattening.",
        );
        return;
      }

      const next = structuredClone(current.currentDesign);
      const booleanEntry = findLayerEntry(next, booleanId);

      if (booleanEntry === undefined || booleanEntry[1].kind !== "boolean") {
        throw new Error("The Boolean object changed during flattening.");
      }

      const {
        operation: _operation,
        operandLayerIds: _operandLayerIds,
        ...booleanBase
      } = booleanEntry[1];

      if (_operandLayerIds.length < 1) {
        throw new Error(
          `Cannot flatten ${_operation} without operands.`,
        );
      }

      const vector: AuthoredDesignLayerRecord = {
        ...booleanBase,
        kind: "vector-path",
        transform: { x: 0, y: 0, rotationDegrees: 0 },
        subpaths: flattened.value,
        appearance: booleanEntry[1].appearance,
      };

      for (const [key, layer] of Object.entries(next.layers)) {
        if (
          layer.layerId === booleanId ||
          operandIds.has(layer.layerId)
        ) {
          delete next.layers[key];
        }
      }

      next.layers[booleanEntry[0]] = vector;

      const siblings = Object.entries(next.layers)
        .filter(
          ([, layer]) =>
            layer.pageId === booleanLayer.pageId &&
            layer.parentLayerId === booleanLayer.parentLayerId,
        )
        .sort(
          ([, left], [, right]) =>
            left.siblingOrder - right.siblingOrder ||
            left.layerId.localeCompare(right.layerId),
        );

      siblings.forEach(([, layer], siblingOrder) => {
        replaceLayer(next, layer.layerId, { ...layer, siblingOrder });
      });

      commitSnapshot(next, current.documentId);
    },
    [commitSnapshot, geometryAdapter, setFeedbackMessage],
  );

  const setResponsiveConstraint = useCallback(
    (
      layerId: AuthoredDesignLayerIdentity,
      axis: "horizontal" | "vertical",
      value: string,
    ): void => {
      const allowed =
        axis === "horizontal"
          ? ["left", "right", "center", "stretch", "scale"]
          : ["top", "bottom", "center", "stretch", "scale"];

      if (!allowed.includes(value)) {
        throw new TypeError(`Unsupported ${axis} frame constraint.`);
      }

      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Responsive constraints require an open design.");
      }

      const processor = new ResponsiveLayoutProcessor(
        textLayoutRules,
        current.currentDesign,
      );
      const result = processor.resolvePropertyCommand({
        kind: "constraint",
        layerId,
        axis,
        constraint: value as Parameters<
          ResponsiveLayoutProcessor["resolveConstraintChange"]
        >[2],
      });

      if (!result.accepted) {
        setFeedbackMessage(
          requireReason(result.reason, "Responsive constraint"),
        );
        return;
      }

      if (result.command !== undefined) {
        commitDocumentCommand(result.command);
      }
    },
    [
      commitDocumentCommand,
      setFeedbackMessage,
      textLayoutRules,
    ],
  );

  const setFlowSizing = useCallback(
    (
      layerId: AuthoredDesignLayerIdentity,
      axis: "width" | "height",
      value: string,
    ): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Auto layout sizing requires an open design.");
      }

      const result = new ResponsiveLayoutProcessor(
        textLayoutRules,
        current.currentDesign,
      ).resolvePropertyCommand({
        kind: "flow-sizing",
        layerId,
        axis,
        sizing: value as ChildSizingMode,
      } satisfies ResponsiveLayoutPropertyCommand);

      if (!result.accepted) {
        setFeedbackMessage(
          requireReason(result.reason, "Auto layout child sizing"),
        );
        return;
      }

      if (result.command !== undefined) {
        commitDocumentCommand(result.command);
      }
    },
    [commitDocumentCommand, setFeedbackMessage, textLayoutRules],
  );

  const setAutoLayoutEnabled = useCallback(
    (
      frameId: AuthoredDesignLayerIdentity,
      enabled: boolean,
    ): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Auto layout requires an open design.");
      }

      const result = new ResponsiveLayoutProcessor(
        textLayoutRules,
        current.currentDesign,
      ).setAutoLayoutEnabled(frameId, enabled);

      if (!result.accepted) {
        setFeedbackMessage(
          requireReason(result.reason, "Auto layout change"),
        );
        return;
      }

      if (result.command !== undefined) {
        commitDocumentCommand(result.command);
      }
    },
    [commitDocumentCommand, setFeedbackMessage, textLayoutRules],
  );

  const updateAutoLayoutSetting = useCallback(
    (
      frameId: AuthoredDesignLayerIdentity,
      setting:
        | "direction"
        | "mainAxisAlignment"
        | "crossAxisAlignment"
        | "widthSizing"
        | "heightSizing",
      value: string,
    ): void => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("Auto layout requires an open design.");
      }

      const proposedSettings = {
        [setting]: value,
      } as AutoLayoutSettingsProposal;
      const result = new ResponsiveLayoutProcessor(
        textLayoutRules,
        current.currentDesign,
      ).resolvePropertyCommand({
        kind: "layout-settings",
        frameId,
        proposedSettings,
      } satisfies ResponsiveLayoutPropertyCommand);

      if (!result.accepted) {
        setFeedbackMessage(
          requireReason(result.reason, "Auto layout setting"),
        );
        return;
      }

      if (result.command !== undefined) {
        commitDocumentCommand(result.command);
      }
    },
    [commitDocumentCommand, setFeedbackMessage, textLayoutRules],
  );

  const updateAutoLayoutAlignment = useCallback((
    frameId: AuthoredDesignLayerIdentity,
    mainAxisAlignment: MainAxisAlignment,
    crossAxisAlignment: CrossAxisAlignment,
  ): void => {
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null) return;
    const result = new ResponsiveLayoutProcessor(textLayoutRules, current.currentDesign)
      .resolveLayoutSettings(frameId, { mainAxisAlignment, crossAxisAlignment });
    if (!result.accepted) {
      setFeedbackMessage(requireReason(result.reason, "Auto layout alignment"));
    } else if (result.command !== undefined) {
      commitDocumentCommand(result.command);
    }
  }, [commitDocumentCommand, setFeedbackMessage, textLayoutRules]);

  const addAutoLayout = useCallback((): void => {
    setOpenSections((sections) => ({ ...sections, autoLayout: true }));
    if (onAddAutoLayout !== undefined) {
      onAddAutoLayout();
      return;
    }
    const current = useDesignStore.getState().getOpenDesignDraftProjection();
    if (current === null) return;
    const ui = useEditorUiStore.getState();
    const result = resolveAddAutoLayout(current.currentDesign, ui.continuity.selection ?? []);
    if (!result.accepted) {
      setFeedbackMessage(result.reason);
      return;
    }
    if (result.command !== undefined) commitDocumentCommand(result.command);
    if (ui.continuity.activePageId !== undefined && ui.continuity.view !== undefined) ui.setEditorContext({
      activePageId: ui.continuity.activePageId,
      view: ui.continuity.view,
      selection: [{ kind: "authored-layer", layerId: result.frameId }],
    }, useDesignStore.getState().getOpenDesignDraftProjection()!.currentDesign);
  }, [commitDocumentCommand, onAddAutoLayout, setFeedbackMessage]);

  const readSelectedProperties = useCallback((): {
    design: DesignCompositionSnapshot | null;
    layer: AuthoredDesignLayerRecord | undefined;
    page: AuthoredDesignPageRecord | undefined;
    selection: EditorLayerSelectionReference | undefined;
    mode: string;
  } => ({
    design,
    layer: selectedLayer,
    page: selectedPage,
    selection: selectedReference,
    mode: continuity.mode ?? "design",
  }), [
    continuity.mode,
    design,
    selectedLayer,
    selectedPage,
    selectedReference,
  ]);

  const projectedProperties = readSelectedProperties();

  const beginInteractionDraft = useCallback(
    (sourceLayerId: AuthoredDesignLayerIdentity): void => {
      const result = prototypeProcessor.beginInteractionDraft(sourceLayerId);

      if (!result.started) {
        setFeedbackMessage(
          requireIssue(result.issue, "Starting an interaction draft").message,
        );
        return;
      }

      setFeedback(null);
    },
    [prototypeProcessor, setFeedbackMessage],
  );

  const updateInteractionDraftSetting = useCallback(
    (
      sourceLayerId: AuthoredDesignLayerIdentity,
      setting: "action" | "destinationFrameId" | "memberId",
      value: unknown,
    ): void => {
      const result = prototypeProcessor.updateInteractionDraftSetting(
        sourceLayerId,
        setting,
        value,
      );

      if (!result.accepted) {
        setFeedbackMessage(
          requireIssue(result.issue, "Updating the interaction draft").message,
        );
        return;
      }

      setFeedback(null);
    },
    [prototypeProcessor, setFeedbackMessage],
  );

  const createInteractionFromDraft = useCallback((): void => {
    const result = prototypeProcessor.commitInteractionDraft();

    if (!result.accepted) {
      setFeedbackMessage(
        requireIssue(result.issue, "Creating the prototype interaction").message,
      );
      return;
    }

    setFeedback(null);
  }, [prototypeProcessor, setFeedbackMessage]);

  const updateInteractionSetting = useCallback(
    (
      sourceId: AuthoredDesignLayerIdentity,
      setting: PrototypeInteractionSetting,
      value: unknown,
    ): void => {
      const result = prototypeProcessor.updateInteractionSetting(
        sourceId,
        setting,
        value,
      );

      if (!result.accepted) {
        setFeedbackMessage(
          requireIssue(result.issue, "Updating the prototype interaction").message,
        );
        return;
      }

      if (result.feedback !== undefined) {
        setFeedbackMessage(result.feedback.message, "info");
      } else {
        setFeedback(null);
      }
    },
    [prototypeProcessor, setFeedbackMessage],
  );

  const updateInteractionNumericDraft = useCallback(
    (
      sourceId: AuthoredDesignLayerIdentity,
      field: PrototypeNumericInteractionField,
      value: string,
    ): void => {
      const key = `${sourceId}:${field}`;
      setInteractionNumericDrafts((current) => ({
        ...current,
        [key]: value,
      }));

      const parsed = value.trim() === "" ? undefined : Number(value);
      let reason: string | undefined;

      if (parsed === undefined || !Number.isFinite(parsed)) {
        reason = "Enter a finite numeric value.";
      } else if (
        field === "dimmingPercent" &&
        (parsed < 0 || parsed > 75)
      ) {
        reason = "Overlay dimming must be between 0 and 75 percent.";
      } else if (
        field === "durationMs" &&
        (parsed < 100 || parsed > 1000)
      ) {
        reason = "Animation duration must be between 100 and 1000 ms.";
      }

      setInteractionNumericIssues((current) => {
        const next = { ...current };

        if (reason === undefined) {
          delete next[key];
        } else {
          next[key] = reason;
        }

        return next;
      });
      if (reason !== undefined) setFeedbackMessage(reason);
      else setFeedback(null);
    },
    [setFeedbackMessage],
  );

  const commitInteractionNumericDraft = useCallback(
    (
      sourceId: AuthoredDesignLayerIdentity,
      field: PrototypeNumericInteractionField,
    ): void => {
      const key = `${sourceId}:${field}`;
      const draft = interactionNumericDrafts[key];

      if (draft === undefined) {
        return;
      }

      const issue = interactionNumericIssues[key];

      if (issue !== undefined) {
        setFeedbackMessage(issue);
        return;
      }

      const result = prototypeProcessor.commitInteractionNumericDraft(
        sourceId,
        field,
        draft,
      );

      if (!result.accepted) {
        setFeedbackMessage(
          requireIssue(result.issue, "Committing prototype numeric setting").message,
        );
        return;
      }

      setInteractionNumericDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setInteractionNumericIssues((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setFeedback(null);
    },
    [
      interactionNumericDrafts,
      interactionNumericIssues,
      prototypeProcessor,
      setFeedbackMessage,
    ],
  );

  const handleInteractionNumericEnter = useCallback(
    (
      event: KeyboardEvent<HTMLElement>,
      sourceId: AuthoredDesignLayerIdentity,
      field: PrototypeNumericInteractionField,
    ): void => {
      if (event.key === "Enter") {
        event.preventDefault();
        commitInteractionNumericDraft(sourceId, field);
      }
    },
    [commitInteractionNumericDraft],
  );

  const setStartFrame = useCallback(
    (frameId: AuthoredDesignLayerIdentity): void => {
      const result = prototypeProcessor.setStartFrame(frameId);

      if (!result.accepted) {
        setFeedbackMessage(
          requireIssue(result.issue, "Setting the prototype start frame").message,
        );
        return;
      }

      setFeedback(null);
    },
    [prototypeProcessor, setFeedbackMessage],
  );

  const locatePrototypeDestination = useCallback(
    (destinationFrameId: AuthoredDesignLayerIdentity): void => {
      onLocatePrototypeDestination(destinationFrameId);
    },
    [onLocatePrototypeDestination],
  );

  const onInteractionActionChange = useCallback(
    (sourceId: AuthoredDesignLayerIdentity, value: string): void => {
      if (!isPrototypeActionKind(value)) {
        throw new TypeError("Choose a supported prototype action.");
      }

      if (value === "change-variant") {
        const source = design === null ? undefined : findLayer(design, sourceId);
        const family =
          source?.kind === "component-instance" &&
          source.component.kind === "variant-member"
            ? design?.variantFamilies[source.component.familyId]
            : undefined;

        if (family === undefined) {
          setFeedbackMessage(
            "Change variant requires an instance linked to a variant family.",
          );
          return;
        }

        updateInteractionSetting(sourceId, "action", {
          kind: "change-variant",
          memberId: family.defaultMemberId,
        });
        return;
      }

      updateInteractionSetting(sourceId, "action", value);
    },
    [design, setFeedbackMessage, updateInteractionSetting],
  );

  const onInteractionAnimationChange = useCallback(
    (
      sourceId: AuthoredDesignLayerIdentity,
      action: PrototypeAction,
      value: string,
    ): void => {
      if (!isPrototypeAnimationKind(value)) {
        throw new TypeError("Choose a supported prototype animation.");
      }

      const animation: PrototypeAnimation =
        value === "instant"
          ? { kind: "instant" }
          : {
              kind: value,
              durationMs: 300,
              easing: "ease-in-out" as PrototypeEasing,
            };

      if (
        (action.kind === "open-overlay" ||
          action.kind === "close-overlay") &&
        animation.kind !== "instant" &&
        animation.kind !== "dissolve"
      ) {
        setFeedbackMessage(
          "Overlay actions support Instant and Dissolve animations.",
        );
        return;
      }

      updateInteractionSetting(sourceId, "animation", animation);
    },
    [setFeedbackMessage, updateInteractionSetting],
  );

  const renderPropertyField = useCallback(
    (
      fieldId: string,
      label: string,
      options: {
        type?: "text" | "number";
        multiline?: boolean;
        numericScrub?: boolean;
        disabled?: boolean;
        helperText?: ReactNode;
        shortLabel?: string;
        displayedValue?: string;
        disabledReason?: string;
      } = {},
    ): ReactElement => {
      const authoredValue = options.displayedValue ?? readAuthoredFieldValue(fieldId);
      const disabled = (options.disabled ?? false) || options.disabledReason !== undefined;
      const canScrub = options.numericScrub === true && !disabled && authoredValue !== "";
      const value = disabled ? authoredValue : fieldDrafts[fieldId] ?? authoredValue;

      return (
        <Box
          tabIndex={canScrub ? -1 : undefined}
          onPointerDown={canScrub ? (event) => {
            beginNumericScrub(event, fieldId, Number(authoredValue));
          } : undefined}
          onPointerMove={canScrub ? (event) => resolveNumericScrub(event, false) : undefined}
          onPointerUp={canScrub ? (event) => resolveNumericScrub(event, true) : undefined}
          onPointerCancel={onScrubPointerCancel}
          onLostPointerCapture={onScrubPointerCancel}
          onKeyDown={onScrubKeyDown}
        >
          <TextField
            fullWidth
            size="small"
            label={options.shortLabel ?? label}
            labelTitle={options.disabledReason ?? (canScrub ? `Drag to adjust ${label}` : label)}
            scrubLabel={canScrub}
            type={options.type ?? "text"}
            displayPrecision={
              (fieldId.startsWith("appearance.") ||
                ["layer.x", "layer.y", "layer.width", "layer.height", "layer.rotationDegrees"].includes(fieldId))
                ? 2 : undefined
            }
            displayRounding={fieldId === "layer.width" || fieldId === "layer.height" ? "up" : "nearest"}
            multiline={options.multiline ?? false}
            minRows={options.multiline ? 2 : undefined}
            value={value}
            disabled={disabled}
            helperText={options.helperText}
            error={fieldDrafts[fieldId] !== undefined && feedback?.severity === "error"}
            onChange={(event) => updateFieldDraft(fieldId, event.currentTarget.value)}
            onBlur={() => {
              if (scrubRef.current === null) {
                onPropertyFieldBlur(fieldId);
              }
            }}
            onKeyDown={(event) => onPropertyFieldKeyDown(fieldId, event, !options.multiline)}
            inputProps={{
              "aria-label": label,
              "aria-errormessage": fieldDrafts[fieldId] !== undefined && feedback?.severity === "error" ? "inspector-feedback" : undefined,
              title: options.disabledReason,
              inputMode: options.type === "number" ? "decimal" : undefined,
              ...(options.type === "number" ? { step: "any" } : {}),
            }}
          />
        </Box>
      );
    },
    [
      beginNumericScrub,
      fieldDrafts,
      feedback?.severity,
      onScrubPointerCancel,
      onScrubKeyDown,
      onPropertyFieldBlur,
      onPropertyFieldKeyDown,
      readAuthoredFieldValue,
      resolveNumericScrub,
      updateFieldDraft,
    ],
  );

  const renderNumericInteractionField = useCallback(
    (
      sourceId: AuthoredDesignLayerIdentity,
      field: PrototypeNumericInteractionField,
      label: string,
      authoredValue: number,
    ): ReactElement => {
      const key = `${sourceId}:${field}`;
      const value =
        interactionNumericDrafts[key] ?? String(authoredValue);
      const reason = interactionNumericIssues[key];

      return (
        <TextField
          fullWidth
          size="small"
          type="number"
          label={label}
          value={value}
          error={reason !== undefined}
          inputProps={{ "aria-label": label, "aria-errormessage": reason !== undefined ? "inspector-feedback" : undefined }}
          onChange={(event) =>
            updateInteractionNumericDraft(
              sourceId,
              field,
              event.currentTarget.value,
            )
          }
          onBlur={() =>
            commitInteractionNumericDraft(sourceId, field)
          }
          onKeyDown={(event) =>
            handleInteractionNumericEnter(event, sourceId, field)
          }
        />
      );
    },
    [
      commitInteractionNumericDraft,
      handleInteractionNumericEnter,
      interactionNumericDrafts,
      interactionNumericIssues,
      updateInteractionNumericDraft,
    ],
  );

  const toggleSection = useCallback((section: string): void => {
    setOpenSections((current) => ({
      ...current,
      [section]: !(current[section] ?? true),
    }));
  }, []);

  const renderAccordion = useCallback(
    (
      section: string,
      title: string,
      content: ReactNode,
    ): ReactElement => (
      <Accordion
        disableGutters
        elevation={0}
        expanded={openSections[section] ?? true}
        onChange={() => toggleSection(section)}
        sx={{ borderBottom: "1px solid", borderColor: "divider" }}
      >
        <AccordionSummary>
          <Typography variant="subtitle2">{title}</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={0.75}>{content}</Stack>
        </AccordionDetails>
      </Accordion>
    ),
    [openSections, toggleSection],
  );

  const selectedOccurrenceKey = selectedReference?.kind === "component-descendant"
    ? `${selectedReference.instanceId}:${selectedReference.descendantId}`
    : undefined;
  const previousOccurrence = useRef(selectedOccurrenceKey);
  useEffect(() => {
    if (previousOccurrence.current !== selectedOccurrenceKey) {
      previousOccurrence.current = selectedOccurrenceKey;
      clearDraftValue("text.content");
    }
  }, [clearDraftValue, selectedOccurrenceKey]);

  const renderComponentDescendantProperties = (): ReactNode => {
    if (selectedDescendant === undefined || design === null) {
      return null;
    }
    const { instance, descendant } = selectedDescendant;
    const identity = descendant.logicalDescendantId;
    if (identity === undefined) {
      return null;
    }
    const lockReason = layerLockReason(design, instance);
    const overrides = instance.overrides.filter((override) => override.descendantId === identity);

    const propertyRow = (property: ComponentOverrideProperty, label: string, controls: ReactNode): ReactNode => {
      const overridden = overrides.some((override) => override.property === property);
      return (
        <Stack direction="row" spacing={0.75} alignItems="center">
          <Box sx={{ flex: 1, minWidth: 0 }}>
            {controls}
            <Typography variant="caption" color="text.secondary">
              {overridden ? "Overridden" : "Inherited"}
            </Typography>
          </Box>
          {overridden ? (
            <Tooltip title={lockReason ?? `Restore inherited ${label}`}>
              <span>
                <MuiButton
                  size="small"
                  aria-label={`Reset ${label}`}
                  disabled={lockReason !== undefined}
                  startIcon={<EditorCommandIcon name="reset" />}
                  sx={{ minWidth: 0, px: 0.5, "& .MuiButton-startIcon": { mx: 0, mr: 0.25 } }}
                  onClick={() => {
                    if (property === "text") clearDraftValue("text.content");
                    handleResetOverrideClick(instance.layerId, identity, property);
                  }}
                >
                  Reset
                </MuiButton>
              </span>
            </Tooltip>
          ) : null}
        </Stack>
      );
    };

    const fill = readLayerFill(descendant);
    const fillOverride = overrides.find((override) => override.property === "solid-fill");
    const color = fillOverride?.property === "solid-fill"
      ? fillOverride.value
      : fill?.kind === "solid" ? fill.color : { red: 0, green: 0, blue: 0, alpha: 1 };
    const imageOverride = overrides.find((override) => override.property === "image-source");
    const visibilityOverride = overrides.find((override) => override.property === "visibility");

    return (
      <Stack spacing={0.75}>
        <Typography variant="caption" color="text.secondary">{descendant.name} · linked instance</Typography>
        {descendant.kind === "text"
          ? propertyRow("text", "text", renderPropertyField("text.content", "Text", { multiline: true, disabledReason: lockReason }))
          : null}
        {descendant.kind === "image" ? propertyRow("image-source", "image source", (
          <Select
            fullWidth
            size="small"
            disabled={lockReason !== undefined}
            value={imageOverride?.property === "image-source" ? imageOverride.value : descendant.sourceId}
            onChange={(event) => void commitComponentImageSource(instance.layerId, identity, event.target.value as ImageSourceIdentity)}
            SelectDisplayProps={{ "aria-label": "Component image source" }}
          >
            <MenuItem value={descendant.sourceId}>Inherited image</MenuItem>
            {(imageAssetsQuery.data?.assets ?? []).filter((asset) => asset.sourceId !== descendant.sourceId).map((asset) => (
              <MenuItem key={asset.sourceId} value={asset.sourceId}>{asset.filename}</MenuItem>
            ))}
          </Select>
        )) : null}
        {fill !== undefined || fillOverride !== undefined ? propertyRow("solid-fill", "fill", (
          <Stack direction="row" spacing={0.75} alignItems="center">
            <TextField size="small" type="color" label="Solid fill" disabled={lockReason !== undefined}
              value={colorToHex(color)} onChange={(event) => handleFillColorChange(event.currentTarget.value, String(color.alpha))} />
            <TextField size="small" type="number" label="Fill alpha" disabled={lockReason !== undefined}
              value={color.alpha} inputProps={{ min: 0, max: 1, step: 0.01 }}
              onChange={(event) => handleFillColorChange(colorToHex(color), event.currentTarget.value)} />
          </Stack>
        )) : null}
        {propertyRow("visibility", "visibility", (
          <FormControlLabel
            label="Visible"
            control={<Checkbox
              checked={visibilityOverride?.property === "visibility" ? visibilityOverride.value : descendant.visible}
              disabled={lockReason !== undefined}
              onChange={(event) => handleVisibilityOverride(instance.layerId, identity, event.target.checked)}
            />}
          />
        ))}
      </Stack>
    );
  };

  const cropTargetLayerId = useEditorUiStore((state) => state.cropTargetLayerId);
  const renderImageProperties = useCallback((): ReactNode => {
    if (selectedLayer?.kind !== "image") {
      return null;
    }

    const asset = imageAssetsQuery.data?.assets.find(
      (candidate) => candidate.sourceId === selectedLayer.sourceId,
    );
    const preview = imagePreviews?.get(selectedLayer.sourceId);
    return (
      <Stack spacing={0.75}>
        {asset === undefined ? null : (
          <Stack direction="row" spacing={0.75} alignItems="center">
            {preview === undefined ? null : (
              <Box
                component="img"
                src={preview.href}
                alt=""
                sx={{ width: 48, height: 40, objectFit: "contain", bgcolor: "background.default" }}
              />
            )}
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" noWrap>{asset.filename}</Typography>
              <Typography variant="caption" color="text.secondary">
                {asset.width} × {asset.height}
              </Typography>
            </Box>
          </Stack>
        )}
        <Select
          size="small"
          value={selectedLayer.fitting}
          onChange={(event) =>
            handleImageFitChange(String(event.target.value))
          }
          aria-label="Image fitting"
        >
          <MenuItem value="contain">Contain</MenuItem>
          <MenuItem value="cover">Cover</MenuItem>
        </Select>
        <Stack direction="row" spacing={0.75}>
          <Button
            size="small"
            disabled={selectedLayer.fitting !== "cover" || cropTargetLayerId === selectedLayer.layerId}
            onClick={() => handleCropControlClick(selectedLayer.layerId)}
          >
            Crop
          </Button>
          <Button
            size="small"
            disabled={cropTargetLayerId !== selectedLayer.layerId}
            onClick={onFinishCropEdit}
          >
            Finish crop
          </Button>
          <Button
            size="small"
            disabled={replacementPending}
            onClick={() =>
              projection !== null &&
              onReplaceImageControlClick(
                projection.documentId,
                selectedLayer.layerId,
              )
            }
          >
            {replacementPending ? "Replacing…" : "Replace image"}
          </Button>
        </Stack>
        <input
          ref={replacementInputRef}
          hidden
          type="file"
          accept="image/png,image/jpeg"
          onChange={(event) => void onReplacementFileSelection(event)}
        />
      </Stack>
    );
  }, [
    cropTargetLayerId,
    handleCropControlClick,
    handleImageFitChange,
    imageAssetsQuery.data,
    imagePreviews,
    onReplaceImageControlClick,
    onReplacementFileSelection,
    projection,
    replacementPending,
    selectedLayer,
    setFeedbackMessage,
  ]);

  const renderLayoutProperties = useCallback((): ReactNode => {
    if (design === null || selectedLayer === undefined) {
      return null;
    }

    const previewLayer =
      responsiveGesturePreview === null
        ? undefined
        : findLayer(
            responsiveGesturePreview.candidateDesign,
            selectedLayer.layerId,
          );
    const displayedLayer = previewLayer ?? selectedLayer;
    const parent =
      selectedLayer.parentLayerId === null
        ? undefined
        : findLayer(design, selectedLayer.parentLayerId);
    const hasAutoLayoutParent =
      parent !== undefined &&
      isFrameLayer(parent) &&
      parent.layout.kind === "auto";
    const lockReason = layerLockReason(design, selectedLayer);
    const autoFrame = isFrameLayer(displayedLayer) && displayedLayer.layout.kind === "auto"
      ? displayedLayer.layout
      : null;
    const renderSizingControl = (axis: "width" | "height", content = false): ReactNode => {
      const flow = hasAutoLayoutParent && !content;
      if (!flow && autoFrame === null) return null;
      return <Select fullWidth size="small"
        value={flow ? flowSizingModeForLayer(displayedLayer, axis) : axis === "width" ? autoFrame!.widthSizing : autoFrame!.heightSizing}
        onChange={(event) => flow
          ? setFlowSizing(selectedLayer.layerId, axis, String(event.target.value))
          : updateAutoLayoutSetting(selectedLayer.layerId, `${axis}Sizing`, String(event.target.value))}
        inputProps={{ "aria-label": `${flow ? "Child" : "Frame"} ${axis} sizing` }}
        disabled={lockReason !== undefined} title={lockReason} sx={{ mt: 0.5 }}>
        {(["fixed", "hug", "fill"] as const).map((value) => <MenuItem key={value} value={value}
          disabled={!flow && value === "fill" && !hasAutoLayoutParent}
          title={!flow && value === "fill" && !hasAutoLayoutParent ? "Fill requires a parent Auto layout." : undefined}>
          {sizingLabels[value]}
        </MenuItem>)}
      </Select>;
    };
    const geometry = resolvedGeometry !== undefined && !("error" in resolvedGeometry)
      ? resolvedGeometry
      : undefined;
    const dimensionReasons = sizingAxes.map((axis) =>
      lockReason ?? dimensionEditReason(design, selectedLayer, axis)
    );
    const dimensions = (
      <>
        <Box sx={pairedFields}>
          {sizingAxes.map((axis, index) => {
            const mode = dimensionMode(design, selectedLayer, axis);
            const label = axis === "width" ? "Width" : "Height";
            return (
              <Box key={axis}>
                {renderPropertyField(`layer.${axis}`, label, {
                  type: "number",
                  shortLabel: axis === "width" ? "W" : "H",
                  displayedValue: geometry === undefined ? undefined : String(geometry[axis]),
                  disabledReason: dimensionReasons[index],
                  numericScrub: true,
                })}
                {renderSizingControl(axis)}
                {mode !== undefined && !hasAutoLayoutParent && autoFrame === null ? (
                  <Typography variant="caption" color="text.secondary">
                    {sizingLabels[mode]}
                  </Typography>
                ) : null}
              </Box>
            );
          })}
        </Box>
        {Array.from(new Set(dimensionReasons.filter((reason) => reason !== undefined))).map((reason) => (
          <Typography key={reason} variant="caption" color="text.secondary">{reason}</Typography>
        ))}
      </>
    );
    const pendingFixedSizing: string[] = [];

    if (
      isFrameLayer(selectedLayer) &&
      isFrameLayer(displayedLayer) &&
      selectedLayer.layout.kind === "auto" &&
      displayedLayer.layout.kind === "auto"
    ) {
      if (
        selectedLayer.layout.widthSizing !== displayedLayer.layout.widthSizing &&
        displayedLayer.layout.widthSizing === "fixed"
      ) {
        pendingFixedSizing.push("frame width");
      }
      if (
        selectedLayer.layout.heightSizing !== displayedLayer.layout.heightSizing &&
        displayedLayer.layout.heightSizing === "fixed"
      ) {
        pendingFixedSizing.push("frame height");
      }
    }

    if (hasAutoLayoutParent && previewLayer !== undefined) {
      for (const axis of ["width", "height"] as const) {
        if (
          flowSizingModeForLayer(selectedLayer, axis) !==
            flowSizingModeForLayer(previewLayer, axis) &&
          flowSizingModeForLayer(previewLayer, axis) === "fixed"
        ) {
          pendingFixedSizing.push(`child ${axis}`);
        }
      }
    }

    const pendingFixedSizingMessage =
      pendingFixedSizing.length === 0
        ? null
        : `Pending resize: ${pendingFixedSizing.join(" and ")} sizing will become Fixed.`;
    const responsiveConstraintControls =
      parent !== undefined &&
      isFrameLayer(parent) &&
      parent.layout.kind === "free" ? (
        <>
          <Select
            size="small"
            value={selectedLayer.responsiveRules?.constraints?.horizontal ?? "left"}
            onChange={(event) =>
              setResponsiveConstraint(
                selectedLayer.layerId,
                "horizontal",
                String(event.target.value),
              )
            }
            disabled={lockReason !== undefined}
            title={lockReason}
            aria-label="Horizontal constraint"
          >
            {(["left", "right", "center", "stretch", "scale"] as const).map((value) => (
              <MenuItem key={value} value={value}>
                Horizontal {value}
              </MenuItem>
            ))}
          </Select>
          <Select
            size="small"
            value={selectedLayer.responsiveRules?.constraints?.vertical ?? "top"}
            onChange={(event) =>
              setResponsiveConstraint(
                selectedLayer.layerId,
                "vertical",
                String(event.target.value),
              )
            }
            disabled={lockReason !== undefined}
            title={lockReason}
            aria-label="Vertical constraint"
          >
            {(["top", "bottom", "center", "stretch", "scale"] as const).map((value) => (
              <MenuItem key={value} value={value}>
                Vertical {value}
              </MenuItem>
            ))}
          </Select>
        </>
      ) : null;

    if (isFrameLayer(selectedLayer)) {

      return (
        <Stack spacing={0.75}>
          {dimensions}
          {<CornerRadiusControls layer={selectedLayer} disabledReason={lockReason} preview={previewAppearancePatch} commit={commitAppearancePatch} uniformControl={renderPropertyField("appearance.cornerRadius", "Corner radius", { type: "number", numericScrub: true, disabledReason: lockReason })} />}
          {responsiveConstraintControls}
          {pendingFixedSizingMessage === null ? null : (
            <Typography role="status" variant="caption" color="warning.main">
              {pendingFixedSizingMessage}
            </Typography>
          )}

        </Stack>
      );
    }

    return (
      <Stack spacing={0.75}>
        {dimensions}
        {supportsCornerRadius(selectedLayer) ? <CornerRadiusControls layer={selectedLayer} disabledReason={lockReason} preview={previewAppearancePatch} commit={commitAppearancePatch} uniformControl={renderPropertyField("appearance.cornerRadius", "Corner radius", { type: "number", numericScrub: true, disabledReason: lockReason })} /> : null}
        {responsiveConstraintControls}
        {pendingFixedSizingMessage === null ? null : (
          <Typography role="status" variant="caption" color="warning.main">
            {pendingFixedSizingMessage}
          </Typography>
        )}
      </Stack>
    );
  }, [design, renderPropertyField, resolvedGeometry, selectedLayer, setFlowSizing,
    responsiveGesturePreview, setResponsiveConstraint, updateAutoLayoutSetting, previewAppearancePatch, commitAppearancePatch]);

  const renderAutoLayoutProperties = (): ReactNode => {
    if (design === null || continuity.mode === "prototype") return null;
    const selection = continuity.selection ?? [];
    if (selection.length === 0) return null;
    const action = autoLayoutSelectionAction(design, selection);
    if (action.reason !== undefined && selectedLayer === undefined) return null;
    const displayedLayer = geometryDesign === null || selectedLayerId === null ? selectedLayer : findLayer(geometryDesign, selectedLayerId) ?? selectedLayer;
    const lockReason = selectedLayer === undefined ? action.reason : layerLockReason(design, selectedLayer);
    const layout = displayedLayer !== undefined && isFrameLayer(displayedLayer) ? displayedLayer.layout : undefined;
    if (layout?.kind !== "auto" || selectedLayer === undefined) {
      return <Tooltip title={action.reason ?? "Add auto layout (Shift+A)"}><span style={{ display: "block" }}>
        <Button fullWidth size="small" variant="outlined" startIcon={<AutoLayoutIcon add />}
          disabled={action.reason !== undefined} onClick={addAutoLayout} aria-keyshortcuts="Shift+A">
          Add auto layout
        </Button>
      </span></Tooltip>;
    }
    const hasAutoLayoutParent = autoLayoutParent(design, selectedLayer) !== undefined;
    return <Stack spacing={1}>
      <Stack direction="row" alignItems="center" spacing={1}>
        <Box sx={{ flex: 1 }}><AutoLayoutAlignmentControls key={selectedLayer.layerId} layout={layout} disabledReason={lockReason}
          onDirection={(direction) => updateAutoLayoutSetting(selectedLayer.layerId, "direction", direction)}
          onAlignment={(main, cross) => updateAutoLayoutAlignment(selectedLayer.layerId, main, cross)} /></Box>
        <Tooltip title={lockReason ?? "Remove auto layout"}><span><IconButton size="small" disabled={lockReason !== undefined}
          aria-label="Remove auto layout" onClick={() => setAutoLayoutEnabled(selectedLayer.layerId, false)}>
          <svg data-editor-icon="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M5 12h14" /></svg>
        </IconButton></span></Tooltip>
      </Stack>
      {hasAutoLayoutParent ? <>
        <Typography variant="caption" color="text.secondary">Frame content sizing</Typography>
        <Box sx={pairedFields}>{sizingAxes.map((axis) => <Box key={axis}>
          <Typography variant="caption" color="text.secondary">{axis === "width" ? "Width" : "Height"}</Typography>
          <Select fullWidth size="small" value={axis === "width" ? layout.widthSizing : layout.heightSizing}
            inputProps={{ "aria-label": `Frame ${axis} sizing` }} disabled={lockReason !== undefined} title={lockReason}
            onChange={(event) => updateAutoLayoutSetting(selectedLayer.layerId, `${axis}Sizing`, String(event.target.value))}>
            {(["fixed", "hug", "fill"] as const).map((value) => <MenuItem key={value} value={value}>{sizingLabels[value]}</MenuItem>)}
          </Select>
        </Box>)}</Box>
      </> : null}
      <Box role="group" aria-label="Gap and padding" sx={{ ...pairedFields, rowGap: 0.75 }}>
              {([
                ["gap", "Gap", layout.gap],
                ["padding.top", "Padding top", layout.padding.top],
                ["padding.right", "Padding right", layout.padding.right],
                ["padding.bottom", "Padding bottom", layout.padding.bottom],
                ["padding.left", "Padding left", layout.padding.left],
              ] as const).map(([field, label, value]) => {
                const fieldId = `layout.${field}`;
                return (
                  <Box
                    key={field}
                    sx={field === "gap" ? { gridColumn: "1 / -1" } : undefined}
                    onPointerEnter={() => {
                      if (focusedSpacingRef.current === null) showSpacingHighlight(selectedLayer.layerId, field, value);
                    }}
                    onPointerLeave={() => {
                      if (focusedSpacingRef.current === null) clearSpacingHighlight();
                    }}
                    onPointerDown={(event) => beginGapPaddingScrub(event, selectedLayer.layerId, field, value)}
                    onPointerMove={previewGapPaddingScrub}
                    onPointerUp={commitGapPaddingScrub}
                    onPointerCancel={onScrubPointerCancel}
                    onLostPointerCapture={onScrubPointerCancel}
                    onKeyDown={onScrubKeyDown}
                    tabIndex={lockReason === undefined ? -1 : undefined}
                  >
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label={field === "gap" ? "Gap" : field.split(".")[1]!.replace(/^./, (character) => character.toUpperCase())}
                      inputProps={{ step: "any", min: 0, "aria-label": label }}
                      displayPrecision={2}
                      scrubLabel={lockReason === undefined}
                      labelTitle={lockReason ?? `Drag to adjust ${label.toLowerCase()}`}
                      disabled={lockReason !== undefined}
                      value={fieldDrafts[fieldId] ?? String(value)}
                      onFocus={() => {
                        focusedSpacingRef.current = field;
                        const draft = fieldDraftsRef.current[fieldId];
                        showSpacingHighlight(selectedLayer.layerId, field, draft === undefined || draft.trim() === "" ? value : Number(draft), true);
                      }}
                      onChange={(event) => {
                        updateFieldDraft(fieldId, event.currentTarget.value);
                        if (event.currentTarget.value.trim() !== "") showSpacingHighlight(selectedLayer.layerId, field, Number(event.currentTarget.value), true);
                      }}
                      onBlur={() => {
                        focusedSpacingRef.current = null;
                        if (scrubRef.current === null) {
                          onPropertyFieldBlur(fieldId);
                          clearSpacingHighlight();
                        }
                      }}
                      onKeyDown={(event) => {
                        onPropertyFieldKeyDown(fieldId, event);
                        if (event.key === "Escape" || event.key === "Enter") clearSpacingHighlight();
                      }}
                    />
                  </Box>
                );
              })}
      </Box>
    </Stack>;
  };

  const renderPrototypeInspector = useCallback((): ReactNode => {
    if (design === null) {
      return null;
    }

    const selectedInteractionId =
      continuity.selectedPrototypeInteractionId;
    const explicitInteraction =
      selectedInteractionId === undefined
        ? undefined
        : Object.values(design.prototype.interactions).find(
            (interaction) =>
              interaction.interactionId === selectedInteractionId,
          );

    const sourceId =
      explicitInteraction?.sourceLayerId ??
      interactionDraft?.sourceLayerId ??
      selectedLayer?.layerId ??
      prototypeSourceLayerId ??
      undefined;
    const selectedInteraction = explicitInteraction ?? Object.values(design.prototype.interactions)
      .find((interaction) => interaction.sourceLayerId === sourceId);
    const destinations = prototypeProcessor.getEligibleDestinations();
    const destinationOptions = destinations.flatMap((group) => [
      <MenuItem key={`page:${group.pageId}`} disabled value={`page:${group.pageId}`}>
        {group.pageName}
      </MenuItem>,
      ...group.destinations.map((destination) => (
        <MenuItem key={destination.frameId} value={destination.frameId}>
          {destination.name}
        </MenuItem>
      )),
    ]);
    const source = sourceId === undefined ? undefined : findLayer(design, sourceId);
    const action = selectedInteraction?.action;
    const currentAnimation =
      action === undefined ? undefined : interactionAnimation(action);
    const smartAnimateLimitation = selectedInteraction !== undefined &&
      currentAnimation?.kind === "smart-animate"
      ? prototypeProcessor.validateSmartAnimate(selectedInteraction).limitation
      : null;
    const targetAction = pendingTargetAction !== null &&
      pendingTargetAction.interactionId === selectedInteraction?.interactionId
      ? pendingTargetAction.kind
      : undefined;
    const sourceComponent =
      source?.kind === "component-instance" ? source.component : undefined;
    const variantFamily =
      sourceComponent?.kind === "variant-member"
        ? Object.values(design.variantFamilies).find(
            (family) =>
              family.familyId === sourceComponent.familyId,
          )
        : undefined;

    return (
      <Stack spacing={0.75}>
        {sourceId === undefined ? (
          <Typography variant="body2" color="text.secondary">
            Select an eligible authored source in Prototype mode.
          </Typography>
        ) : (
          <>
            <Typography variant="caption" color="text.secondary">
              Source: {displayLayerName(design, sourceId)}
            </Typography>
            {selectedInteraction === undefined &&
            interactionDraft === null &&
            prototypeConnectionProposal?.sourceLayerId === sourceId ? (
              <Stack
                spacing={0.5}
                role="listbox"
                aria-label="Prototype connection destination frames"
              >
                <Typography variant="caption" color="text.secondary">
                  Drop on a destination frame, including one on another page.
                </Typography>
                {destinations.flatMap((group) =>
                  group.destinations.map((destination) => {
                    const activeTarget =
                      prototypeConnectionProposal.targetFrameId ===
                        destination.frameId &&
                      prototypeConnectionProposal.valid;

                    return (
                      <Box
                        key={`${group.pageId}:${destination.frameId}`}
                        data-prototype-target-frame-id={destination.frameId}
                        role="option"
                        aria-selected={activeTarget}
                        sx={{
                          px: 1,
                          py: 0.5,
                          border: "1px solid",
                          borderColor: activeTarget ? "primary.main" : "divider",
                          borderRadius: 0.5,
                          bgcolor: activeTarget ? "action.selected" : "transparent",
                        }}
                      >
                        <Typography variant="body2">
                          {destination.name} · {group.pageName}
                        </Typography>
                      </Box>
                    );
                  }),
                )}
              </Stack>
            ) : null}
            {selectedInteraction === undefined ? (
              interactionDraft === null && prototypeProcessor.canStartConnection(sourceId) ? (
                <Button
                  size="small"
                  onClick={() => beginInteractionDraft(sourceId)}
                >
                  Add interaction
                </Button>
              ) : null
            ) : (
              <>
                {selectedInteraction !== undefined ? (
                  <Select
                    size="small"
                    value={selectedInteraction.trigger ?? "click"}
                    onChange={(event) =>
                      updateInteractionSetting(
                        sourceId,
                        "trigger",
                        event.target.value,
                      )
                    }
                    aria-label="Prototype trigger"
                  >
                    <MenuItem value="click">Click</MenuItem>
                  </Select>
                ) : null}
                <Select
                  size="small"
                  value={targetAction ?? action?.kind ?? ""}
                  onChange={(event) => {
                    const kind = String(event.target.value);
                    if ((kind === "navigate-to" || kind === "open-overlay") &&
                        action?.kind !== "navigate-to" && action?.kind !== "open-overlay") {
                      setPendingTargetAction({ interactionId: selectedInteraction.interactionId, kind });
                      return;
                    }
                    setPendingTargetAction(null);
                    onInteractionActionChange(sourceId, kind);
                  }}
                  aria-label="Prototype action"
                >
                  {(
                    [
                      "navigate-to",
                      "back",
                      "open-overlay",
                      "close-overlay",
                      "change-variant",
                    ] as const
                  )
                    .filter(
                      (kind) =>
                        kind !== "change-variant" ||
                        variantFamily !== undefined ||
                        action?.kind === "change-variant",
                    )
                    .map((kind) => (
                      <MenuItem key={kind} value={kind}>
                        {kind}
                      </MenuItem>
                    ))}
                </Select>
                {targetAction !== undefined ? (
                  <Select
                    size="small"
                    displayEmpty
                    value=""
                    inputProps={{ "aria-label": "New destination" }}
                    onChange={(event) => {
                      updateInteractionSetting(sourceId, "action", {
                        kind: targetAction,
                        destinationFrameId: event.target.value,
                      });
                      setPendingTargetAction(null);
                    }}
                  >
                    <MenuItem value="" disabled>Choose destination</MenuItem>
                    {destinationOptions}
                  </Select>
                ) : null}
                {action?.kind === "navigate-to" ||
                action?.kind === "open-overlay" ? (
                  <Select
                    size="small"
                    value={action.destinationFrameId}
                    onChange={(event) =>
                      updateInteractionSetting(
                        sourceId,
                        "destinationFrameId",
                        String(event.target.value),
                      )
                    }
                    aria-label="Prototype destination"
                  >
                    {destinationOptions}
                  </Select>
                ) : null}
                {action?.kind === "open-overlay" ? (
                  <>
                    <Select
                      size="small"
                      value={action.position.kind}
                      onChange={(event) => {
                        const positionKind = String(event.target.value);

                        if (positionKind === "centered") {
                          updateInteractionSetting(sourceId, "position", {
                            kind: "centered",
                          });
                        } else if (positionKind === "explicit") {
                          updateInteractionSetting(sourceId, "position", {
                            kind: "explicit",
                            x: 0,
                            y: 0,
                          });
                        } else {
                          throw new TypeError(
                            "Choose a supported overlay position.",
                          );
                        }
                      }}
                      aria-label="Overlay position"
                    >
                      <MenuItem value="centered">Centered</MenuItem>
                      <MenuItem value="explicit">Explicit</MenuItem>
                    </Select>
                    {action.position.kind === "explicit" ? (
                      <>
                        {renderNumericInteractionField(
                          sourceId,
                          "x",
                          "Overlay X",
                          action.position.x,
                        )}
                        {renderNumericInteractionField(
                          sourceId,
                          "y",
                          "Overlay Y",
                          action.position.y,
                        )}
                      </>
                    ) : null}
                    {renderNumericInteractionField(
                      sourceId,
                      "dimmingPercent",
                      "Dimming",
                      action.dimmingPercent,
                    )}
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={action.closeOnOutsideClick}
                          onChange={(event) =>
                            updateInteractionSetting(
                              sourceId,
                              "closeOnOutsideClick",
                              event.target.checked,
                            )
                          }
                        />
                      }
                      label="Close on outside click"
                    />
                  </>
                ) : null}
                {action?.kind === "change-variant" &&
                source?.kind === "component-instance" &&
                source.component.kind === "variant-member" &&
                variantFamily !== undefined ? (
                  <Select
                    size="small"
                    value={action.memberId}
                    onChange={(event) =>
                      updateInteractionSetting(
                        sourceId,
                        "memberId",
                        String(event.target.value),
                      )
                    }
                    aria-label="Prototype variant member"
                  >
                    {Object.entries(variantFamily.memberValues).map(
                      ([memberId, memberValue]) => (
                        <MenuItem key={memberId} value={memberId}>
                          {memberValue}
                        </MenuItem>
                      ),
                    )}
                  </Select>
                ) : null}
                {action !== undefined &&
                currentAnimation !== undefined ? (
                  <>
                    <Select
                      size="small"
                      value={currentAnimation.kind}
                      onChange={(event) =>
                        onInteractionAnimationChange(
                          sourceId,
                          action,
                          String(event.target.value),
                        )
                      }
                      aria-label="Prototype animation"
                    >
                      {(
                        action.kind === "open-overlay" ||
                        action.kind === "close-overlay"
                          ? (["instant", "dissolve"] as const)
                          : ([
                              "instant",
                              "dissolve",
                              "slide-left",
                              "slide-right",
                              "smart-animate",
                            ] as const)
                      ).map((kind) => (
                        <MenuItem key={kind} value={kind}>
                          {kind}
                        </MenuItem>
                      ))}
                    </Select>
                    {currentAnimation.kind !== "instant" ? (
                      <>
                        {renderNumericInteractionField(
                          sourceId,
                          "durationMs",
                          "Duration (ms)",
                          currentAnimation.durationMs,
                        )}
                        <Select
                          size="small"
                          value={currentAnimation.easing}
                          onChange={(event) =>
                            updateInteractionSetting(
                              sourceId,
                              "animation",
                              {
                                ...currentAnimation,
                                easing: String(
                                  event.target.value,
                                ) as PrototypeEasing,
                              },
                            )
                          }
                          aria-label="Prototype easing"
                        >
                          <MenuItem value="linear">Linear</MenuItem>
                          <MenuItem value="ease-in-out">Ease in-out</MenuItem>
                        </Select>
                      </>
                    ) : null}
                  </>
                ) : null}
                {smartAnimateLimitation === null ? null : (
                  <Alert severity="info">{smartAnimateLimitation}</Alert>
                )}
                <Button
                  size="small"
                  onClick={() =>
                    action !== undefined &&
                    (action.kind === "navigate-to" ||
                      action.kind === "open-overlay") &&
                    locatePrototypeDestination(
                      action.destinationFrameId,
                    )
                  }
                  disabled={
                    action?.kind !== "navigate-to" &&
                    action?.kind !== "open-overlay"
                  }
                >
                  Locate destination
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    prototypeProcessor.removeInteraction(selectedInteraction.interactionId);
                    setPendingTargetAction(null);
                    setFeedback(null);
                  }}
                >
                  Remove interaction
                </Button>
              </>
            )}
            <Button
              size="small"
              disabled={!isOrdinaryTopLevelFrame(source)}
              onClick={() => setStartFrame(sourceId)}
            >
              Set start frame
            </Button>
          </>
        )}

        {interactionDraft !== null ? (
          <Stack spacing={0.75}>
            <Divider />
            <Typography variant="subtitle2">New interaction</Typography>
            <Select
              size="small"
              displayEmpty
              value={interactionDraft.actionKind ?? ""}
              onChange={(event) => {
                const value = String(event.target.value);

                if (value === "") {
                  return;
                }

                if (!isPrototypeActionKind(value)) {
                  throw new TypeError("Choose a supported prototype action.");
                }

                updateInteractionDraftSetting(
                  interactionDraft.sourceLayerId,
                  "action",
                  value,
                );
              }}
              aria-label="New prototype action"
            >
              <MenuItem value="">Choose action</MenuItem>
              {(
                [
                  "navigate-to",
                  "back",
                  "open-overlay",
                  "close-overlay",
                  "change-variant",
                ] as const
              )
                .filter(
                  (kind) =>
                    kind !== "change-variant" || variantFamily !== undefined,
                )
                .map((kind) => (
                  <MenuItem key={kind} value={kind}>
                    {kind}
                  </MenuItem>
                ))}
            </Select>
            {interactionDraft.actionKind === "navigate-to" ||
            interactionDraft.actionKind === "open-overlay" ? (
              <Select
                size="small"
                displayEmpty
                value={interactionDraft.destinationFrameId ?? ""}
                onChange={(event) => {
                  const value = String(event.target.value);
                  if (value !== "") {
                    updateInteractionDraftSetting(
                      interactionDraft.sourceLayerId,
                      "destinationFrameId",
                      value,
                    );
                  }
                }}
                aria-label="New interaction destination"
              >
                <MenuItem value="">Choose destination</MenuItem>
                {destinationOptions}
              </Select>
            ) : null}
            {interactionDraft.actionKind === "change-variant" &&
            source?.kind === "component-instance" &&
            source.component.kind === "variant-member" ? (
              <Select
                size="small"
                displayEmpty
                value={interactionDraft.memberId ?? ""}
                onChange={(event) => {
                  const memberId = String(event.target.value);
                  if (memberId !== "") {
                    updateInteractionDraftSetting(
                      interactionDraft.sourceLayerId,
                      "memberId",
                      memberId,
                    );
                  }
                }}
                aria-label="New interaction variant member"
              >
                <MenuItem value="">Choose member</MenuItem>
                {Object.entries(
                  design.variantFamilies[
                    source.component.familyId
                  ]?.memberValues ?? {},
                ).map(([memberId, value]) => (
                  <MenuItem key={memberId} value={memberId}>
                    {value}
                  </MenuItem>
                ))}
              </Select>
            ) : null}
            <Button
              size="small"
              variant="contained"
              onClick={createInteractionFromDraft}
              disabled={
                interactionDraft.actionKind === null ||
                ((interactionDraft.actionKind === "navigate-to" ||
                  interactionDraft.actionKind === "open-overlay") &&
                  interactionDraft.destinationFrameId === null) ||
                (interactionDraft.actionKind === "change-variant" &&
                  interactionDraft.memberId === null)
              }
            >
              Create interaction
            </Button>
            <Button
              size="small"
              onClick={() =>
                useEditorUiStore
                  .getState()
                  .setPrototypeInteractionDraft(null)
              }
            >
              Cancel
            </Button>
          </Stack>
        ) : null}
      </Stack>
    );
  }, [
    beginInteractionDraft,
    continuity.selectedPrototypeInteractionId,
    createInteractionFromDraft,
    design,
    interactionDraft,
    locatePrototypeDestination,
    onInteractionActionChange,
    onInteractionAnimationChange,
    pendingTargetAction,
    prototypeConnectionProposal,
    prototypeProcessor,
    prototypeSourceLayerId,
    renderNumericInteractionField,
    selectedLayer,
    setFeedbackMessage,
    setStartFrame,
    updateInteractionSetting,
    updateInteractionDraftSetting,
  ]);

  if (projection === null || design === null) {
    return (
      <Box
        sx={{
          ...leftPanelAndInspectorStyles.panel,
          height: "100%",
          p: 2,
        }}
      >
        <Typography variant="body2" color="text.secondary">
          Open a design document to inspect its properties.
        </Typography>
      </Box>
    );
  }

  const imageCollection = imageAssetsQuery.data;

  if (
    imageCollection !== undefined &&
    imageCollection.documentId !== projection.documentId
  ) {
    throw new Error(
      "The authorized image asset collection belongs to another document.",
    );
  }

  return (
    <Box
      sx={{
        ...leftPanelAndInspectorStyles.panel,
        height: "100%",
        overflowY: "auto",
      }}
      data-theme-mode={editorUiTheme.palette.mode}
    >
      <Box sx={leftPanelAndInspectorStyles.panelHeader}>
        <Typography variant="subtitle2">
          {continuity.mode === "prototype" ? "Prototype" : "Design"}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {selectedLayer?.name ?? selectedPage?.name ?? "No selection"}
        </Typography>
      </Box>

      {onFeedbackChange === undefined && <FeedbackToastStack notices={feedback === null ? [] : [{
        id: "inspector-feedback", message: feedback.message, severity: feedback.severity,
        onClose: () => setFeedback(null),
      }]} />}

      {continuity.mode === "prototype"
        ? renderAccordion(
            "prototype",
            "Prototype configuration",
            renderPrototypeInspector(),
          )
        : null}

      {selectedDescendant !== undefined ? (
        renderAccordion(
          "component",
          "Component instance",
          renderComponentDescendantProperties(),
        )
      ) : null}

      {booleanControls != null && selectedLayer?.kind !== "boolean" ? (
        <Box component="section" aria-label="Boolean operations" sx={{ px: 1, py: 0.75, borderBottom: "1px solid", borderColor: "divider" }}>
          <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Boolean operations</Typography>
          <Stack direction="row" spacing={0.5}>{booleanControls}</Stack>
        </Box>
      ) : null}

      {selectedLayer === undefined && alignmentControls != null
        ? renderAccordion("position", "Position", alignmentControls)
        : null}

      {selectedLayer !== undefined && continuity.mode !== "prototype" ? renderAccordion("export", "Export",
        <LayerExportPresets presets={selectedLayer.exportPresets ?? []} disabledReason={layerLockReason(design, selectedLayer)}
          onChange={exportPresets => updateLayerRecord(selectedLayer.layerId, layer => ({ ...layer, exportPresets }))}
          onExport={preset => { useEditorUiStore.setState({ exportPresetIntent: { layerId: selectedLayer.layerId, preset } }); onExportPage?.(); }} />
      ) : null}

      {selectedLayer === undefined && (continuity.selection?.length ?? 0) > 0 && continuity.mode !== "prototype" && autoLayoutSelectionAction(design, continuity.selection ?? []).reason === undefined
        ? renderAccordion("autoLayout", "Auto layout", renderAutoLayoutProperties()) : null}

      {selectedLayer !== undefined ? (
        <>
          {renderAccordion(
            "position",
            "Position",
            (() => {
              const lockReason = layerLockReason(design, selectedLayer);
              const masterReason = isSelectedLayerInComponentDefinition(design, selectedLayer)
                ? "Use the canvas handles to change the component’s position or rotation."
                : undefined;
              const flowReason = autoLayoutParent(design, selectedLayer) !== undefined
                ? "The parent Auto layout positions this layer."
                : undefined;
              const positionReason = lockReason ?? flowReason ?? masterReason;
              const rotationReason = lockReason ?? masterReason;
              const geometry = resolvedGeometry !== undefined && !("error" in resolvedGeometry)
                ? resolvedGeometry
                : undefined;
              const displayedLayer = geometryDesign === null
                ? undefined
                : findLayer(geometryDesign, selectedLayer.layerId);
              return (
                <>
                  {alignmentControls}
                  {renderPropertyField("layer.name", "Name")}
                  <Box sx={pairedFields}>
                    {(["x", "y"] as const).map((axis) => (
                      <Box key={axis}>
                        {renderPropertyField(`layer.${axis}`, axis.toUpperCase(), {
                          type: "number",
                          numericScrub: true,
                          displayedValue: geometry === undefined ? undefined : String(geometry[axis]),
                          disabledReason: positionReason,
                        })}
                      </Box>
                    ))}
                  </Box>
                  <Box sx={pairedFields}>
                    {renderPropertyField("layer.rotationDegrees", "Rotation", {
                      type: "number", shortLabel: "°", numericScrub: true,
                      displayedValue: displayedLayer === undefined ? undefined : String(displayedLayer.transform.rotationDegrees),
                      disabledReason: rotationReason,
                    })}
                  </Box>
                  {[...new Set([positionReason, rotationReason].filter((reason) => reason !== undefined))].map((reason) => (
                    <Typography key={reason} variant="caption" color="text.secondary">{reason}</Typography>
                  ))}
                </>
              );
            })(),
          )}
          {renderAccordion("layout", "Layout", renderLayoutProperties())}
          {continuity.mode !== "prototype" && !(selectedLayer.kind === "frame" && selectedLayer.containerRole === "section") ? renderAccordion("autoLayout", "Auto layout", renderAutoLayoutProperties()) : null}

          {selectedLayer.kind === "text"
            ? renderAccordion(
                "text",
                "Text",
                <>
                  {renderPropertyField("text.content", "Text", {
                    multiline: true,
                  })}
                  <Stack spacing={0.75} data-canvas-text-inspector="true">
                    {renderPropertyField("text.fontSize", "Font size", {
                      type: "number",
                      numericScrub: true,
                      disabledReason: layerLockReason(design, selectedLayer),
                    })}
                    {renderPropertyField(
                      "text.letterSpacing",
                      "Letter spacing",
                      { type: "number", numericScrub: true, disabledReason: layerLockReason(design, selectedLayer) },
                    )}
                    <Stack direction="row" spacing={0.75}>
                      <Select size="small" aria-label="Line height mode" value={selectedLayer.style.lineHeight?.unit ?? "percent"}
                        onChange={(event) => {
                          const unit = event.target.value as "auto" | "px" | "percent";
                          updateTypography({ lineHeight: unit === "auto" ? { unit } : { unit, value: unit === "px" ? selectedLayer.style.fontSize * 1.2 : selectedLayer.style.lineHeightPercent } }, false);
                        }}>
                        <MenuItem value="auto">Auto</MenuItem><MenuItem value="percent">Percent</MenuItem><MenuItem value="px">Pixels</MenuItem>
                      </Select>
                      {selectedLayer.style.lineHeight?.unit !== "auto" && <TextField key={`${selectedLayer.layerId}:${JSON.stringify(selectedLayer.style.lineHeight)}`}
                        label="Line height" type="number" size="small" defaultValue={selectedLayer.style.lineHeight?.value ?? selectedLayer.style.lineHeightPercent}
                        onBlur={(event) => {
                          const value = Number(event.currentTarget.value);
                          if (Number.isFinite(value) && value > 0) updateTypography({ lineHeight: { unit: selectedLayer.style.lineHeight?.unit === "px" ? "px" : "percent", value } }, false);
                        }} />}
                    </Stack>
                    <TextField key={`${selectedLayer.layerId}:${selectedLayer.style.paragraphSpacing}`} label="Paragraph spacing" type="number" size="small"
                      defaultValue={selectedLayer.style.paragraphSpacing ?? 0} onBlur={(event) => {
                        const value = Number(event.currentTarget.value);
                        if (Number.isFinite(value) && value >= 0) updateTypography({ paragraphSpacing: value }, false);
                      }} />
                    <Select size="small" aria-label="Text decoration" value={textRangeStyle?.decoration ?? selectedLayer.style.decoration ?? "none"}
                      onChange={(event) => updateTypography({ decoration: event.target.value as TextLayerStyle["decoration"] })}>
                      <MenuItem value="none">No decoration</MenuItem><MenuItem value="underline">Underline</MenuItem><MenuItem value="line-through">Strikethrough</MenuItem>
                    </Select>
                    <Select size="small" aria-label="Text box sizing" value={selectedLayer.widthMode === "auto" ? "auto-width" : selectedLayer.fixedHeight === undefined ? "auto-height" : "fixed"}
                      onChange={(event) => {
                        const mode = event.target.value;
                        updateLayerRecord(selectedLayer.layerId, (layer) => {
                          if (layer.kind !== "text") return layer;
                          const size = textLayoutRules.measureTextDraft(layer, layer.text).size;
                          const widthMode = mode === "auto-width" ? "auto" : "fixed";
                          const rules = autoLayoutParent(design, layer) === undefined ? layer.responsiveRules : {
                            ...layer.responsiveRules,
                            flowSizing: { width: widthMode === "auto" ? "hug" as const : "fixed" as const,
                              height: mode === "fixed" ? "fixed" as const : "hug" as const },
                          };
                          return { ...layer, widthMode, fixedWidth: widthMode === "auto" ? null : size.width,
                            fixedHeight: mode === "fixed" ? size.height : undefined, responsiveRules: rules };
                        });
                      }}>
                      <MenuItem value="auto-width">Auto width</MenuItem><MenuItem value="auto-height">Auto height</MenuItem><MenuItem value="fixed">Fixed size</MenuItem>
                    </Select>
                    {selectedLayer.fixedHeight !== undefined && <Stack direction="row" spacing={0.75}>
                      <TextField key={`${selectedLayer.layerId}:${selectedLayer.fixedHeight}`} size="small" type="number" label="Text box height" defaultValue={selectedLayer.fixedHeight}
                        onBlur={(event) => {
                          const height = Number(event.currentTarget.value);
                          if (Number.isFinite(height) && height > 0) updateLayerRecord(selectedLayer.layerId, (layer) => layer.kind === "text" ? { ...layer, fixedHeight: height } : layer);
                        }} />
                      <Select size="small" aria-label="Vertical alignment" value={selectedLayer.style.verticalAlignment ?? "top"}
                        onChange={(event) => updateTypography({ verticalAlignment: event.target.value as TextLayerStyle["verticalAlignment"] }, false)}>
                        <MenuItem value="top">Top</MenuItem><MenuItem value="center">Middle</MenuItem><MenuItem value="bottom">Bottom</MenuItem>
                      </Select>
                    </Stack>}
                    <FontFamilyControl style={{ ...selectedLayer.style, ...textRangeStyle }} disabled={layerLockReason(design, selectedLayer) !== undefined}
                      onChange={updateTypography} />
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={textRangeStyle?.italic ?? selectedLayer.style.italic}
                          onChange={(event) => updateTypography({ italic: event.target.checked })}
                        />
                      }
                      label="Italic"
                    />
                    <Select
                      size="small"
                      value={selectedLayer.style.horizontalAlignment}
                      onChange={(event) => {
                        const horizontalAlignment = String(event.target.value);
                        if (
                          horizontalAlignment !== "left" &&
                          horizontalAlignment !== "center" &&
                          horizontalAlignment !== "right" && horizontalAlignment !== "justify"
                        ) {
                          setFeedbackMessage("Choose a supported text alignment.");
                          return;
                        }
                        updateTypography({ horizontalAlignment }, false);
                      }}
                      MenuProps={textStyleMenu}
                      aria-label="Text alignment"
                    >
                      <MenuItem value="left">Left</MenuItem>
                      <MenuItem value="center">Center</MenuItem>
                      <MenuItem value="right">Right</MenuItem>
                      <MenuItem value="justify">Justify</MenuItem>
                    </Select>
                  </Stack>
                </>,
              )
            : null}

          {renderAccordion("appearance", "Appearance",
            renderPropertyField("layer.opacityPercent", "Opacity (%)", {
              type: "number", shortLabel: "Opacity", numericScrub: true,
              disabledReason: layerLockReason(design, selectedLayer),
            }),
          )}
          <AppearanceInspector
            key={selectedLayer.layerId}
            layer={selectedLayer}
            displayedLayer={geometryDesign === null ? selectedLayer : findLayer(geometryDesign, selectedLayer.layerId) ?? selectedLayer}
            bounds={readLayerFill(selectedLayer) === undefined
              ? { x: 0, y: 0, width: 1, height: 1 }
              : canvasLocalBounds(design, selectedLayer.layerId, textLayoutRules)}
            disabledReason={layerLockReason(design, selectedLayer)}
            section={renderAccordion}
            numberField={(field, label) => renderPropertyField(field, label, { type: "number" })}
            preview={previewAppearancePatch}
            commit={commitAppearancePatch}
            changeColor={changeAppearanceColor}
          />

          {selectedLayer.kind === "image"
            ? renderAccordion(
                "image",
                "Image",
                renderImageProperties(),
              )
            : null}

          {selectedLayer.kind === "mask-group"
            ? renderAccordion(
                "component",
                "Mask",
                <>
                  {renderPropertyField("mask.boundary", "Boundary layer")}
                  {renderPropertyField(
                    "mask.contents",
                    "Content layer IDs",
                  )}
                </>,
              )
            : null}

          {selectedLayer.kind === "component-definition" ? (
            <Stack spacing={0.75} sx={{ p: 1 }}>
              <Typography variant="subtitle2">
                Component definition
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {selectedLayer.definitionId}
              </Typography>
              {(() => {
                const family = design === null
                  ? undefined
                  : Object.values(design.variantFamilies).find((candidate) =>
                      Object.values(candidate.definitionIdsByMemberId).includes(
                        selectedLayer.definitionId,
                      ),
                    );

                if (family === undefined) {
                  return (
                    <Box
                      component="form"
                      onSubmit={(event) =>
                        submitCreateVariantFamilyForm(
                          event,
                          selectedLayer.definitionId,
                          fieldDrafts["variant.familyName"] ?? "",
                        )
                      }
                    >
                      <TextField
                        fullWidth
                        size="small"
                        label="Variant family name"
                        value={fieldDrafts["variant.familyName"] ?? ""}
                        onChange={(event) =>
                          updateFieldDraft(
                            "variant.familyName",
                            event.currentTarget.value,
                          )
                        }
                      />
                      <Button type="submit" size="small">
                        Create variant family
                      </Button>
                    </Box>
                  );
                }

                return (
                  <Stack spacing={0.75}>
                    <Typography variant="body2">{family.name}</Typography>
                    {Object.entries(family.memberValues).map(
                      ([memberIdText, memberValue]) => {
                        const memberId = memberIdText as ComponentVariantMemberIdentity;
                        return (
                          <Stack
                            key={memberId}
                            direction="row"
                            spacing={0.75}
                            alignItems="center"
                          >
                            <TextField
                              size="small"
                              label={
                                family.defaultMemberId === memberId
                                  ? "Default variant value"
                                  : "Variant value"
                              }
                              value={
                                fieldDrafts[`variant.value.${memberId}`] ??
                                memberValue
                              }
                              onChange={(event) =>
                                updateFieldDraft(
                                  `variant.value.${memberId}`,
                                  event.currentTarget.value,
                                )
                              }
                              onBlur={() =>
                                onPropertyFieldBlur(
                                  `variant.value.${memberId}`,
                                )
                              }
                              onKeyDown={(event) =>
                                onPropertyFieldKeyDown(
                                  `variant.value.${memberId}`,
                                  event,
                                )
                              }
                            />
                            {family.defaultMemberId !== memberId ? (
                              <>
                                <Button
                                  size="small"
                                  onClick={() =>
                                    handleDefaultVariantMemberChange(
                                      family.familyId,
                                      memberId,
                                    )
                                  }
                                >
                                  Set default
                                </Button>
                                <Button
                                  size="small"
                                  color="error"
                                  onClick={() =>
                                    handleRemoveVariantMember(
                                      family.familyId,
                                      memberId,
                                    )
                                  }
                                >
                                  Remove
                                </Button>
                              </>
                            ) : null}
                          </Stack>
                        );
                      },
                    )}
                    <Button
                      size="small"
                      onClick={() =>
                        duplicateFamilyMember(selectedLayer.definitionId)
                      }
                    >
                      Duplicate variant member
                    </Button>
                  </Stack>
                );
              })()}
            </Stack>
          ) : null}

          {selectedLayer.kind === "component-instance" ? (
            <Stack spacing={0.75} sx={{ p: 1 }}>
              <Typography variant="subtitle2">Component instance</Typography>
              {selectedLayer.component.kind === "variant-member" ? (
                (() => {
                    const component = selectedLayer.component;
                    if (component.kind !== "variant-member") {
                      return null;
                    }
                    const family = design?.variantFamilies[component.familyId];
                    return family === undefined ? (
                      <Typography variant="caption" color="error">
                        The component variant family is unavailable.
                      </Typography>
                    ) : (
                      <>
                        <Typography variant="caption" color="text.secondary">
                          {family.name} · {family.propertyName}
                        </Typography>
                        <Select
                          size="small"
                          value={component.memberId}
                          onChange={(event) =>
                            handleInstanceVariantChange(
                              selectedLayer.layerId,
                              event.target.value as ComponentVariantMemberIdentity,
                            )
                          }
                          SelectDisplayProps={{
                            "aria-label": "Change component variant",
                          }}
                        >
                          {Object.entries(family.memberValues).map(([memberId, memberValue]) => (
                            <MenuItem key={memberId} value={memberId}>
                              {memberValue}
                            </MenuItem>
                          ))}
                        </Select>
                      </>
                    );
                })()
              ) : (
                <Typography variant="caption" color="text.secondary">
                  {(() => {
                    const definition = design.componentDefinitions[selectedLayer.component.definitionId];
                    return definition === undefined
                      ? "Main component unavailable"
                      : displayLayerName(design, definition.rootLayerId);
                  })()}
                </Typography>
              )}
              <Button
                size="small"
                disabled={selectedLayer.locked || selectedLayer.overrides.length === 0}
                onClick={() => handleResetAllOverridesClick(selectedLayer.layerId)}
              >
                Reset all overrides
              </Button>
              <Button
                size="small"
                disabled={selectedLayer.locked}
                onClick={() =>
                  handleDetachInstanceClick(selectedLayer.layerId)
                }
              >
                Detach instance
              </Button>
              <Button
                size="small"
                onClick={() =>
                  onNavigateToMainComponent(selectedLayer.layerId)
                }
              >
                Go to main component
              </Button>
            </Stack>
          ) : null}

          {selectedLayer.kind === "boolean" ? (
            <Stack spacing={0.75} sx={{ p: 1 }}>
              <Typography variant="subtitle2">Boolean geometry</Typography>
              <Select
                size="small"
                value={selectedLayer.operation}
                onChange={(event) =>
                  handleBooleanOperationChange(
                    selectedLayer.layerId,
                    String(event.target.value),
                  )
                }
                aria-label="Boolean operation"
              >
                {(["union", "subtract", "intersect", "exclude"] as const).map(
                  (operation) => (
                    <MenuItem key={operation} value={operation}>
                      {operation}
                    </MenuItem>
                  ),
                )}
              </Select>
              <Typography variant="caption" color="text.secondary">
                {selectedLayer.operandLayerIds.length} retained operands
              </Typography>
              {booleanControls ?? <>
              <Button
                size="small"
                onClick={() =>
                  handleReleaseBooleanClick(selectedLayer.layerId)
                }
              >
                Release Boolean
              </Button>
              <Button
                size="small"
                onClick={() =>
                  handleFlattenBooleanClick(selectedLayer.layerId)
                }
              >
                Flatten to vector
              </Button>
              </>}
            </Stack>
          ) : null}
        </>
      ) : selectedPage !== undefined ? (
        <Stack spacing={0.75} sx={{ p: 1 }}>
          {renderPropertyField("page.name", "Page name")}
          <Typography variant="caption" color="text.secondary">
            {selectedPage.guides.length} guides
          </Typography>
          {onExportPage !== undefined && (continuity.selection?.length ?? 0) === 0 && (
            <Button size="small" onClick={onExportPage} sx={{ alignSelf: "flex-start" }}>
              Export page
            </Button>
          )}
        </Stack>
      ) : (
        <Typography sx={{ p: 2 }} variant="body2" color="text.secondary">
          Select a layer or page to inspect its properties.
        </Typography>
      )}

      {projectedProperties.selection?.kind === "component-descendant" ? null : null}

      {/*: Incomplete field input remains in React-local draft state and never enters authored history.*/}
      {/*: Blur, Enter, and Escape share field-scoped commit and cancellation handling.*/}
      {/*: Numeric scrubbing derives from the captured CSS-pixel start and commits once on pointer-up.*/}
      {/*: Image fitting changes the authored mode without changing source bytes or the layer rectangle.*/}
      {/*: Replacement retains the captured document/layer target through upload, authorization, and reconciliation.*/}
      {/*: Prototype source, mode, and connection selection are projected from the shared editor and design stores.*/}
      {/*: Interaction creation uses a transient local draft and applies a complete authored interaction only after the user configures it.*/}
      {/*: Prototype controls delegate supported settings and numeric commits to PrototypeConfigurationProcessor.*/}
      {/*: Start-frame eligibility and authored mutation are delegated to PrototypeConfigurationProcessor.*/}
      {/*: Variant creation and duplication are routed through ReusableComponentProcessor; see the unresolved family mapping contract.*/}
      {/*: Variant names and defaults use the existing processor and authored store paths.*/}
      {/*: Component appearance/source/visibility and reset controls preserve stable descendant identities; layout-dependent cases are isolated.*/}
      {/*: Boolean results are computed from retained operands; release and flatten preserve editable geometry.*/}
      {/*: Constraint, Auto layout, and settings changes commit complete processor proposals only.*/}
      {/*: Gap and padding scrubs keep their previews transient and resolve the complete layout before commit.*/}

    </Box>
  );
}

//
