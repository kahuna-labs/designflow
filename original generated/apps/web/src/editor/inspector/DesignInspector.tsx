import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Checkbox,
  Divider,
  FormControlLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ChangeEvent,
  KeyboardEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
} from "react";

import type { RuntimeIssue } from "../../contracts/http";
import type { ComponentPropertyEditCommand } from "../../contracts/editor-state";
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
  GradientStop,
  LayerDropShadow,
  LayerFill,
  LayerStroke,
  MainAxisAlignment,
  CrossAxisAlignment,
  LayoutDirection,
  PrototypeAction,
  PrototypeActionKind,
  PrototypeAnimation,
  PrototypeAnimationKind,
  PrototypeEasing,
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
  AuthoredRectangleLayer,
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
  editorUiTheme,
  leftPanelAndInspectorStyles,
} from "../../theme/editor-ui";

type InspectorFeedback = {
  severity: "error" | "info" | "success";
  message: string;
};

type ComponentDescendantContext = {
  instance: AuthoredComponentInstanceLayer;
  descendant: AuthoredDesignLayerRecord;
};

type ComponentOverrideCommand =
  | { property: "text"; value: string }
  | { property: "solid-fill"; value: SrgbColor }
  | { property: "image-source"; value: ImageSourceIdentity }
  | { property: "visibility"; value: boolean };

type NumericScrub = {
  kind: "property";
  fieldId: string;
  pointerId: number;
  startX: number;
  startValue: number;
};

type LayoutScrubField = ResponsiveLayoutFieldIdentity["setting"];

type GapPaddingScrub = {
  kind: "layout";
  identity: ResponsiveLayoutFieldIdentity;
  pointerId: number;
  startX: number;
  startValue: number;
  lastResolvedValue: number;
  lastResolvedDesign: DesignCompositionSnapshot;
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
  return Object.values(design.layers).find(
    (layer) => layer.layerId === layerId,
  );
}

function findLayerEntry(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): [string, AuthoredDesignLayerRecord] | undefined {
  return Object.entries(design.layers).find(
    ([, layer]) => layer.layerId === layerId,
  );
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

function colorToHex(color: SrgbColor): string {
  const channel = (value: number): string =>
    Math.round(Math.max(0, Math.min(1, value)) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${channel(color.red)}${channel(color.green)}${channel(color.blue)}`;
}

function colorFromHex(value: string, alpha: number): SrgbColor | undefined {
  if (!/^#[0-9a-fA-F]{6}$/u.test(value)) {
    return undefined;
  }

  return {
    red: Number.parseInt(value.slice(1, 3), 16) / 255,
    green: Number.parseInt(value.slice(3, 5), 16) / 255,
    blue: Number.parseInt(value.slice(5, 7), 16) / 255,
    alpha,
  };
}

function readLayerFill(
  layer: AuthoredDesignLayerRecord,
): LayerFill | null | undefined {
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
      return undefined;
  }
}

function replaceLayerFill(
  layer: AuthoredDesignLayerRecord,
  fill: LayerFill | null,
): AuthoredDesignLayerRecord {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return { ...layer, background: fill };
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return {
        ...layer,
        appearance: { ...layer.appearance, fill },
      };
    default:
      throw new TypeError(
        `Layer kind ${layer.kind} does not support a fill property.`,
      );
  }
}

function readLayerStroke(
  layer: AuthoredDesignLayerRecord,
): LayerStroke | null | undefined {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "line":
    case "image":
      return layer.stroke;
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return layer.appearance.stroke;
    default:
      return undefined;
  }
}

function replaceLayerStroke(
  layer: AuthoredDesignLayerRecord,
  stroke: LayerStroke | null,
): AuthoredDesignLayerRecord {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return { ...layer, stroke };
    case "line":
      if (stroke === null) {
        throw new TypeError("A line layer requires a stroke.");
      }
      return { ...layer, stroke };
    case "image":
      return { ...layer, stroke };
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return { ...layer, appearance: { ...layer.appearance, stroke } };
    default:
      throw new TypeError(`Layer kind ${layer.kind} does not support a stroke.`);
  }
}

function readLayerShadow(
  layer: AuthoredDesignLayerRecord,
): LayerDropShadow | null | undefined {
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
      return undefined;
  }
}

function replaceLayerShadow(
  layer: AuthoredDesignLayerRecord,
  shadow: LayerDropShadow | null,
): AuthoredDesignLayerRecord {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "image":
      return { ...layer, shadow };
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return { ...layer, appearance: { ...layer.appearance, shadow } };
    default:
      throw new TypeError(`Layer kind ${layer.kind} does not support a shadow.`);
  }
}

function supportsCornerRadius(
  layer: AuthoredDesignLayerRecord,
): layer is
  | AuthoredFrameLayer
  | AuthoredComponentDefinitionLayer
  | AuthoredRectangleLayer {
  return (
    layer.kind === "frame" ||
    layer.kind === "component-definition" ||
    layer.kind === "rectangle"
  );
}

function replaceLayerCornerRadius(
  layer: AuthoredDesignLayerRecord,
  cornerRadius: number,
): AuthoredDesignLayerRecord {
  if (layer.kind === "frame" || layer.kind === "component-definition") {
    return { ...layer, cornerRadius };
  }
  if (layer.kind === "rectangle") {
    return {
      ...layer,
      appearance: { ...layer.appearance, cornerRadius },
    };
  }
  throw new TypeError(`Layer kind ${layer.kind} does not support a corner radius.`);
}

export type AppearanceColorTarget =
  | { kind: "solid-fill" }
  | { kind: "gradient-stop"; index: number }
  | { kind: "stroke" }
  | { kind: "shadow" }
  | { kind: "text" };

export type LayerAppearancePatch = {
  fill?: LayerFill | null;
  stroke?: LayerStroke | null;
  shadow?: LayerDropShadow | null;
  cornerRadius?: number;
};

export function applyLayerAppearancePatch(
  layer: AuthoredDesignLayerRecord,
  patch: LayerAppearancePatch,
): AuthoredDesignLayerRecord {
  let updated = layer;
  if ("fill" in patch) {
    updated = replaceLayerFill(updated, patch.fill ?? null);
  }
  if ("stroke" in patch) {
    updated = replaceLayerStroke(updated, patch.stroke ?? null);
  }
  if ("shadow" in patch) {
    updated = replaceLayerShadow(updated, patch.shadow ?? null);
  }
  if (patch.cornerRadius !== undefined) {
    updated = replaceLayerCornerRadius(updated, patch.cornerRadius);
  }
  return updated;
}

export type AuthoredTextStyleEdit =
  | { property: "italic"; value: boolean }
  | { property: "horizontalAlignment"; value: "left" | "center" | "right" };

export function applyAuthoredTextStyleEdit(
  layer: AuthoredTextLayer,
  edit: AuthoredTextStyleEdit,
): AuthoredTextLayer {
  return {
    ...layer,
    style: { ...layer.style, [edit.property]: edit.value },
  };
}

export function applyAppearanceColorEdit(
  layer: AuthoredDesignLayerRecord,
  target: AppearanceColorTarget,
  color: SrgbColor,
): AuthoredDesignLayerRecord {
  if (target.kind === "text") {
    if (layer.kind !== "text") {
      throw new TypeError("Text color requires a text layer.");
    }
    return { ...layer, style: { ...layer.style, color } };
  }

  if (target.kind === "solid-fill") {
    const fill = readLayerFill(layer);
    if (fill?.kind !== "solid") {
      throw new TypeError("Solid fill color requires a solid fill.");
    }
    return replaceLayerFill(layer, { ...fill, color });
  }

  if (target.kind === "gradient-stop") {
    const fill = readLayerFill(layer);
    if (fill?.kind !== "linear-gradient" || fill.stops[target.index] === undefined) {
      throw new TypeError("Gradient color requires an existing gradient stop.");
    }
    const stops = fill.stops.map((stop, index) =>
      index === target.index ? { ...stop, color } : stop,
    );
    return replaceLayerFill(layer, { ...fill, stops });
  }

  if (target.kind === "stroke") {
    const stroke = readLayerStroke(layer);
    if (stroke === undefined || stroke === null) {
      throw new TypeError("Stroke color requires an enabled stroke.");
    }
    return replaceLayerStroke(layer, { ...stroke, color });
  }

  const shadow = readLayerShadow(layer);
  if (shadow === undefined || shadow === null) {
    throw new TypeError("Shadow color requires an enabled shadow.");
  }
  return replaceLayerShadow(layer, { ...shadow, color });
}

export function applyAppearanceNumericEdit(
  layer: AuthoredDesignLayerRecord,
  fieldId: string,
  value: number,
): AuthoredDesignLayerRecord {
  if (!Number.isFinite(value)) {
    throw new TypeError("Appearance values must be finite numbers.");
  }

  const endpoint = /^appearance\.fill\.(start|end)\.(x|y)$/u.exec(fieldId);
  if (endpoint !== null) {
    const fill = readLayerFill(layer);
    if (fill?.kind !== "linear-gradient") {
      throw new TypeError("Gradient endpoints require a linear gradient.");
    }
    const pointName = endpoint[1] as "start" | "end";
    const coordinate = endpoint[2] as "x" | "y";
    const start = {
      ...fill.start,
      ...(pointName === "start" ? { [coordinate]: value } : {}),
    };
    const end = {
      ...fill.end,
      ...(pointName === "end" ? { [coordinate]: value } : {}),
    };
    const angleDegrees =
      (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI;
    return replaceLayerFill(layer, { ...fill, start, end, angleDegrees });
  }

  const stopPosition = /^appearance\.fill\.stop\.(\d+)\.position$/u.exec(fieldId);
  if (stopPosition !== null) {
    const fill = readLayerFill(layer);
    const index = Number(stopPosition[1]);
    if (fill?.kind !== "linear-gradient" || fill.stops[index] === undefined) {
      throw new TypeError("Gradient stop position requires an existing stop.");
    }
    return replaceLayerFill(layer, {
      ...fill,
      stops: fill.stops.map((stop, stopIndex) =>
        stopIndex === index ? { ...stop, positionPercent: value } : stop,
      ),
    });
  }

  if (fieldId === "appearance.cornerRadius") {
    return replaceLayerCornerRadius(layer, value);
  }

  if (fieldId === "appearance.stroke.width") {
    const stroke = readLayerStroke(layer);
    if (stroke === undefined || stroke === null || value < 0) {
      throw new TypeError("Stroke width must be non-negative on an enabled stroke.");
    }
    return replaceLayerStroke(layer, { ...stroke, width: value });
  }

  if (
    fieldId === "appearance.stroke.dashLength" ||
    fieldId === "appearance.stroke.gapLength"
  ) {
    const stroke = readLayerStroke(layer);
    if (stroke === undefined || stroke === null || stroke.dash === null || value < 0) {
      throw new TypeError("Dash values must be non-negative on a dashed stroke.");
    }
    const dash =
      fieldId === "appearance.stroke.dashLength"
        ? { ...stroke.dash, dashLength: value }
        : { ...stroke.dash, gapLength: value };
    return replaceLayerStroke(layer, { ...stroke, dash });
  }

  if (fieldId.startsWith("appearance.shadow.")) {
    const shadow = readLayerShadow(layer);
    if (shadow === undefined || shadow === null) {
      throw new TypeError("Shadow values require an enabled shadow.");
    }
    if (fieldId === "appearance.shadow.blur" && value < 0) {
      throw new TypeError("Shadow blur must be non-negative.");
    }
    const property = fieldId.slice("appearance.shadow.".length);
    if (property !== "offsetX" && property !== "offsetY" && property !== "blur") {
      throw new TypeError(`Unsupported shadow field ${fieldId}.`);
    }
    return replaceLayerShadow(layer, { ...shadow, [property]: value });
  }

  throw new TypeError(`Unsupported appearance field ${fieldId}.`);
}

function isFrameLayer(
  layer: AuthoredDesignLayerRecord,
): layer is AuthoredFrameLayer | AuthoredComponentDefinitionLayer {
  return layer.kind === "frame" || layer.kind === "component-definition";
}

function flowSizingModeForLayer(
  layer: AuthoredDesignLayerRecord,
  axis: "width" | "height",
): ChildSizingMode {
  const explicit = layer.responsiveRules?.flowSizing?.[axis];
  if (explicit !== undefined) {
    return explicit;
  }

  if (isFrameLayer(layer) && layer.layout.kind === "auto") {
    return axis === "width"
      ? layer.layout.widthSizing
      : layer.layout.heightSizing;
  }

  return "fixed";
}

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

function makeOverride(
  instance: AuthoredComponentInstanceLayer,
  descendantId: NonNullable<AuthoredDesignLayerRecord["logicalDescendantId"]>,
  command: ComponentOverrideCommand,
): AuthoredComponentInstanceLayer {
  const overrides = instance.overrides.filter(
    (override) =>
      !(
        override.descendantId === descendantId &&
        override.property === command.property
      ),
  );

  if (command.property === "text") {
    return {
      ...instance,
      overrides: [
        ...overrides,
        { descendantId, ...command },
      ],
    };
  }

  if (command.property === "solid-fill") {
    return {
      ...instance,
      overrides: [
        ...overrides,
        { descendantId, ...command },
      ],
    };
  }

  if (command.property === "image-source") {
    return {
      ...instance,
      overrides: [
        ...overrides,
        { descendantId, ...command },
      ],
    };
  }

  return {
    ...instance,
    overrides: [
      ...overrides,
      { descendantId, ...command },
    ],
  };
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
  onLocatePrototypeDestination(
    destinationFrameId: AuthoredDesignLayerIdentity,
  ): void;
  onEnterCropMode(layerId: AuthoredDesignLayerIdentity): void;
  onFinishCropEdit(): void;
  onNavigateToMainComponent(instanceId: AuthoredDesignLayerIdentity): void;
}

export function DesignInspector({
  onLocatePrototypeDestination,
  onEnterCropMode,
  onFinishCropEdit,
  onNavigateToMainComponent,
}: DesignInspectorProps): ReactElement {
  const queryClient = useQueryClient();
  const draftOwner = useMemo(() => new DesignDocumentDraft(), []);
  const textLayoutRules = useMemo(() => new SharedTextLayoutRules(), []);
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
  const responsiveGesturePreview = useEditorUiStore(
    (state) => state.gesturePreviewProposal?.responsiveLayout ?? null,
  );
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
  const selectedPageId = continuity.activePageId;
  const selectedPage =
    design === null || selectedPageId === undefined
      ? undefined
      : findPage(design, selectedPageId);
  const resolvedGeometryInspection = useMemo(() => {
    if (design === null || selectedLayer === undefined) {
      return null;
    }

    try {
      const geometry = new ResponsiveLayoutProcessor(
        textLayoutRules,
        design,
      ).resolvePreview({ snapshot: design }).geometry[selectedLayer.layerId];

      return geometry === undefined
        ? {
            state: "unavailable" as const,
            message: "Resolved geometry is unavailable for this layer.",
          }
        : { state: "available" as const, geometry };
    } catch (error: unknown) {
      return {
        state: "unavailable" as const,
        message:
          error instanceof Error
            ? error.message
            : "Resolved geometry is unavailable for this design.",
      };
    }
  }, [design, selectedLayer, textLayoutRules]);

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
  const [layoutPreview, setLayoutPreview] =
    useState<DesignCompositionSnapshot | null>(null);
  const [feedback, setFeedback] = useState<InspectorFeedback | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    appearance: true,
    geometry: true,
    layout: true,
    prototype: true,
    component: true,
    image: true,
  });
  const [replacementPending, setReplacementPending] = useState(false);
  const replacementPendingRef = useRef(false);
  const replacementInputRef = useRef<HTMLInputElement | null>(null);
  const scrubRef = useRef<ActiveScrub | null>(null);

  const setFeedbackMessage = useCallback(
    (message: string, severity: InspectorFeedback["severity"] = "error") => {
      setFeedback({ message, severity });
    },
    [],
  );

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
        JSON.stringify(current.currentDesign) === JSON.stringify(nextDesign)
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
    fieldDraftsRef.current = next;
    setFieldDrafts(next);
  }, []);

  const updateFieldDraft = useCallback(
    (fieldId: string, candidateValue: unknown): void => {
      if (typeof candidateValue !== "string") {
        throw new TypeError("Inspector field input must be text.");
      }

      setDraftValue(fieldId, candidateValue);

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
    [setDraftValue, setFeedbackMessage],
  );

  const readAuthoredFieldValue = useCallback(
    (fieldId: string): string => {
      if (design === null) {
        return "";
      }

      if (fieldId === "page.name") {
        return selectedPage?.name ?? "";
      }

      if (selectedLayer === undefined) {
        return "";
      }

      if (fieldId === "appearance.cornerRadius") {
        return supportsCornerRadius(selectedLayer)
          ? String(
              selectedLayer.kind === "rectangle"
                ? selectedLayer.appearance.cornerRadius ?? 0
                : selectedLayer.cornerRadius,
            )
          : "";
      }

      if (fieldId.startsWith("appearance.fill.")) {
        const fill = readLayerFill(selectedLayer);
        const endpoint = /^appearance\.fill\.(start|end)\.(x|y)$/u.exec(fieldId);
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
        const stroke = readLayerStroke(selectedLayer);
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
        const shadow = readLayerShadow(selectedLayer);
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
            ? String(selectedLayer.style.fontSize)
            : "";
        case "text.letterSpacing":
          return selectedLayer.kind === "text"
            ? String(selectedLayer.style.letterSpacing)
            : "";
        case "text.lineHeightPercent":
          return selectedLayer.kind === "text"
            ? String(selectedLayer.style.lineHeightPercent)
            : "";
        default:
          return "";
      }
    },
    [design, selectedLayer, selectedPage],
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

      const next = structuredClone(current.currentDesign);
      const layer = findLayer(next, layerId);

      if (layer === undefined) {
        throw new Error(`Layer ${layerId} does not exist.`);
      }

      replaceLayer(next, layerId, update(layer));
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

      if (layer?.locked && fieldId !== "layer.name") {
        setFeedbackMessage("Unlock the layer before editing its properties.");
        return false;
      }

      if (selectedComponent !== undefined) {
        const { instance, descendant } = selectedComponent;
        const logicalDescendantId = descendant.logicalDescendantId;

        if (logicalDescendantId === undefined) {
          throw new Error(
            "The selected component descendant has no stable logical identity.",
          );
        }

        if (instance.locked) {
          setFeedbackMessage("Unlock the component instance before editing it.");
          return false;
        }

        if (fieldId === "text.content") {
          if (
            descendant.kind !== "text" ||
            Array.from(value).length > 2000
          ) {
            setFeedbackMessage(
              descendant.kind === "text"
                ? "Text is limited to 2,000 Unicode code points."
                : "The selected component descendant is not a text layer.",
            );
            return false;
          }

          textLayoutRules.measureTextDraft(descendant, value);
          const proposedDesign = structuredClone(current.currentDesign);
          const proposedInstance = findLayer(proposedDesign, instance.layerId);
          if (
            proposedInstance === undefined ||
            proposedInstance.kind !== "component-instance"
          ) {
            setFeedbackMessage("The component instance changed during editing.");
            return false;
          }
          replaceLayer(
            proposedDesign,
            instance.layerId,
            makeOverride(proposedInstance, logicalDescendantId, {
              property: "text",
              value,
            }),
          );
          const command: ComponentPropertyEditCommand = {
            baseDesign: current.currentDesign,
            design: proposedDesign,
            target: {
              kind: "instance-descendant",
              instanceId: instance.layerId,
              descendantId: logicalDescendantId,
            },
            property: "text",
          };
          const result = componentProcessor.commitPropertyEdit(command);
          if (!result.accepted) {
            setFeedbackMessage(requireIssue(result.issue, "Component text edit").message);
            return false;
          }
          if (result.command !== undefined) {
            commitDocumentCommand(result.command);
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

        const updated: AuthoredTextLayer = { ...layer, text: value };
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

      if (fieldId.startsWith("appearance.")) {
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
        isSelectedLayerInComponentDefinition(current.currentDesign, layer)
      ) {
        const masterAppearanceOrTextEdit =
          fieldId.startsWith("appearance.") ||
          fieldId.startsWith("text.") ||
          fieldId === "layer.opacityPercent" ||
          fieldId === "layer.width" ||
          fieldId === "layer.height";
        if (!masterAppearanceOrTextEdit) {
          setFeedbackMessage(
            "This component property requires a supported master edit.",
          );
          return false;
        }
      }

      if (
        fieldId === "layer.x" ||
        fieldId === "layer.y" ||
        fieldId === "layer.rotationDegrees" ||
        fieldId === "layer.opacityPercent" ||
        fieldId === "layer.width" ||
        fieldId === "layer.height" ||
        fieldId === "text.fontSize" ||
        fieldId === "text.letterSpacing" ||
        fieldId === "text.lineHeightPercent"
      ) {
        if (value.trim() === "") {
          setFeedbackMessage("Enter a finite numeric value.");
          return false;
        }

        const parsed = Number(value);

        if (!Number.isFinite(parsed)) {
          setFeedbackMessage("Enter a finite numeric value.");
          return false;
        }

        if (
          fieldId === "layer.opacityPercent" &&
          (parsed < 0 || parsed > 100)
        ) {
          setFeedbackMessage("Opacity must be between 0 and 100 percent.");
          return false;
        }

        if (
          (fieldId === "layer.width" || fieldId === "layer.height") &&
          parsed <= 0
        ) {
          setFeedbackMessage("Layer dimensions must be greater than zero.");
          return false;
        }

        if (
          fieldId.startsWith("text.") &&
          layer.kind !== "text"
        ) {
          setFeedbackMessage("The selected layer is not a text layer.");
          return false;
        }

        if (
          (fieldId === "layer.width" || fieldId === "layer.height") &&
          layer.parentLayerId !== null
        ) {
          const parent = findLayer(
            current.currentDesign,
            layer.parentLayerId,
          );

          if (
            parent !== undefined &&
            isFrameLayer(parent) &&
            parent.layout.kind === "auto"
          ) {
            setFeedbackMessage(
              "Flow-managed layer dimensions are resolved by Auto layout.",
            );
            return false;
          }
        }

        if (
          (fieldId === "layer.width" || fieldId === "layer.height") &&
          isFrameLayer(layer)
        ) {
          const size = {
            ...layer.size,
            [fieldId === "layer.width" ? "width" : "height"]: parsed,
          };
          const result = new ResponsiveLayoutProcessor(
            textLayoutRules,
            current.currentDesign,
          ).resolvePlacementProposal({
            frameId: layer.layerId,
            size,
            fixedAxes: [fieldId === "layer.width" ? "width" : "height"],
          });

          if (!result.accepted) {
            setFeedbackMessage(
              requireReason(result.reason, "Frame resize"),
            );
            return false;
          }

          if (result.resolvedProposal !== undefined) {
            commitSnapshot(
              result.resolvedProposal.design,
              current.documentId,
            );
          }
          return true;
        }

        updateLayerRecord(layer.layerId, (currentLayer) => {
          if (
            fieldId === "layer.x" ||
            fieldId === "layer.y" ||
            fieldId === "layer.rotationDegrees"
          ) {
            const key =
              fieldId === "layer.rotationDegrees"
                ? "rotationDegrees"
                : fieldId.slice("layer.".length);

            return {
              ...currentLayer,
              transform: {
                ...currentLayer.transform,
                [key]: parsed,
              },
            };
          }

          if (fieldId === "layer.opacityPercent") {
            return { ...currentLayer, opacityPercent: parsed };
          }

          if (
            fieldId === "layer.width" ||
            fieldId === "layer.height"
          ) {
            if (
              currentLayer.kind !== "frame" &&
              currentLayer.kind !== "component-definition" &&
              currentLayer.kind !== "rectangle" &&
              currentLayer.kind !== "ellipse" &&
              currentLayer.kind !== "polygon" &&
              currentLayer.kind !== "image"
            ) {
              throw new TypeError(
                "The selected layer does not have editable dimensions.",
              );
            }

            return {
              ...currentLayer,
              size: {
                ...currentLayer.size,
                [fieldId === "layer.width" ? "width" : "height"]: parsed,
              },
            };
          }

          if (currentLayer.kind !== "text") {
            throw new TypeError("The selected layer is not a text layer.");
          }

          const styleKey =
            fieldId === "text.fontSize"
              ? "fontSize"
              : fieldId === "text.letterSpacing"
                ? "letterSpacing"
                : "lineHeightPercent";
          const updated: AuthoredTextLayer = {
            ...currentLayer,
            style: { ...currentLayer.style, [styleKey]: parsed },
          };
          textLayoutRules.measureTextDraft(updated, updated.text);
          return updated;
        });
        return true;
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
      setLayoutPreview(null);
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
    (
      event: PointerEvent<HTMLElement>,
      fieldId: string,
      startingValue: number,
    ): void => {
      if (!Number.isFinite(startingValue)) {
        throw new TypeError("A numeric scrub requires a finite starting value.");
      }

      event.currentTarget.setPointerCapture(event.pointerId);
      scrubRef.current = {
        kind: "property",
        fieldId,
        pointerId: event.pointerId,
        startX: event.clientX,
        startValue: startingValue,
      };
    },
    [],
  );

  const updateScrubDraft = useCallback(
    (fieldId: string, pointerDeltaCssPixels: number): void => {
      const scrub = scrubRef.current;

      if (
        scrub === null ||
        scrub.kind !== "property" ||
        scrub.fieldId !== fieldId
      ) {
        return;
      }

      updateFieldDraft(
        fieldId,
        String(scrub.startValue + pointerDeltaCssPixels),
      );
    },
    [updateFieldDraft],
  );

  const commitScrubValue = useCallback(
    (fieldId: string, value: unknown): void => {
      if (typeof value !== "string") {
        throw new TypeError("A scrub value must be represented as field text.");
      }

      setDraftValue(fieldId, value);
      if (fieldId === "layer.width" || fieldId === "layer.height") {
        const current = useDesignStore
          .getState()
          .getOpenDesignDraftProjection();
        const layer =
          current === null || selectedLayerId === null
            ? undefined
            : findLayer(current.currentDesign, selectedLayerId);

        if (current !== null && layer !== undefined && isFrameLayer(layer)) {
          const result = new ResponsiveLayoutProcessor(
            textLayoutRules,
            current.currentDesign,
          ).resolveScrubValue(
            fieldId,
            Number(value),
            layer.layerId,
          );
          if (!result.accepted) {
            setFeedbackMessage(
              requireReason(result.reason, "Frame resize scrub"),
            );
            return;
          }
          if (result.command !== undefined) {
            commitDocumentCommand(result.command);
          }
          clearDraftValue(fieldId);
          return;
        }
      }

      commitField(fieldId);
    },
    [
      clearDraftValue,
      commitDocumentCommand,
      commitField,
      selectedLayerId,
      setDraftValue,
      setFeedbackMessage,
      selectedLayer,
      textLayoutRules,
    ],
  );

  const clearScrubPreview = useCallback(
    (fieldId: string): void => {
      const scrub = scrubRef.current;

      if (
        scrub !== null &&
        scrub.kind === "property" &&
        scrub.fieldId === fieldId
      ) {
        scrubRef.current = null;
      }

      setLayoutPreview(null);
    },
    [],
  );

  const finishNumericScrub = useCallback(
    (
      fieldId: string,
      event: PointerEvent<HTMLElement>,
    ): void => {
      const scrub = scrubRef.current;

      if (
        scrub === null ||
        scrub.kind !== "property" ||
        scrub.fieldId !== fieldId ||
        scrub.pointerId !== event.pointerId
      ) {
        return;
      }

      const value = String(
        scrub.startValue + event.clientX - scrub.startX,
      );
      commitScrubValue(fieldId, value);
      clearScrubPreview(fieldId);
      event.currentTarget.releasePointerCapture(event.pointerId);
    },
    [clearScrubPreview, commitScrubValue],
  );

  const onNumericScrubPointerUp = useCallback(
    (
      fieldId: string,
      event: PointerEvent<HTMLElement>,
    ): void => {
      finishNumericScrub(fieldId, event);
    },
    [finishNumericScrub],
  );

  const beginGapPaddingScrub = useCallback(
    (
      event: PointerEvent<HTMLElement>,
      frameId: AuthoredDesignLayerIdentity,
      field: LayoutScrubField,
      currentValue: number,
    ): void => {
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

      event.currentTarget.setPointerCapture(event.pointerId);
      scrubRef.current = {
        kind: "layout",
        identity,
        pointerId: event.pointerId,
        startX: event.clientX,
        startValue: currentValue,
        lastResolvedValue: currentValue,
        lastResolvedDesign: current.currentDesign,
        lastResolvedGeometry: initialGeometry,
        showGeometry: false,
      };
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

      if (current === null) {
        throw new Error("Layout scrubbing requires an open design.");
      }

      const frame = findLayer(current.currentDesign, scrub.identity.frameId);

      if (
        frame === undefined ||
        !isFrameLayer(frame) ||
        frame.layout.kind !== "auto"
      ) {
        throw new Error("The Auto layout frame no longer exists.");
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
        setLayoutPreview(scrub.lastResolvedDesign);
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

      scrub.lastResolvedDesign = resolvedDesign;
      setLayoutPreview(resolvedDesign);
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
      setLayoutPreview(null);
      useEditorUiStore.getState().setResponsiveLayoutPreview(null);
      scrubRef.current = null;
      event.currentTarget.releasePointerCapture(event.pointerId);
    },
    [clearDraftValue, resolveGapPaddingScrub],
  );

  const onLayoutScrubPointerCancel = useCallback(
    (event: PointerEvent<HTMLElement>): void => {
      const scrub = scrubRef.current;

      if (scrub !== null && scrub.pointerId === event.pointerId) {
        clearDraftValue(
          scrub.kind === "layout"
            ? `layout.${scrub.identity.setting}`
            : scrub.fieldId,
        );
        scrubRef.current = null;
        setLayoutPreview(null);
        useEditorUiStore.getState().setResponsiveLayoutPreview(null);
      }
    },
    [clearDraftValue],
  );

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

  const handleAppearanceColorChange = useCallback(
    (target: AppearanceColorTarget, hex: string, alphaText: string): void => {
      const alpha = Number(alphaText);
      if (
        alphaText.trim() === "" ||
        !Number.isFinite(alpha) ||
        alpha < 0 ||
        alpha > 1
      ) {
        setFeedbackMessage("Color alpha must be between 0 and 1.");
        return;
      }
      const color = colorFromHex(hex, alpha);
      if (color === undefined) {
        setFeedbackMessage("Choose a valid color.");
        return;
      }
      if (selectedLayer === undefined) {
        setFeedbackMessage("Select a layer before editing its appearance.");
        return;
      }
      try {
        updateLayerRecord(selectedLayer.layerId, (layer) =>
          applyAppearanceColorEdit(layer, target, color),
        );
      } catch (error: unknown) {
        setFeedbackMessage(
          error instanceof Error ? error.message : "The color could not be applied.",
        );
      }
    },
    [selectedLayer, setFeedbackMessage, updateLayerRecord],
  );

  const handleFillKindChange = useCallback(
    (kind: string): void => {
      if (selectedLayer === undefined) {
        setFeedbackMessage("Select a fill-capable layer.");
        return;
      }
      if (kind !== "none" && kind !== "solid" && kind !== "linear-gradient") {
        setFeedbackMessage("Choose a supported fill type.");
        return;
      }
      const oldFill = readLayerFill(selectedLayer);
      if (oldFill === undefined) {
        setFeedbackMessage("The selected layer does not support a fill.");
        return;
      }
      const sourceColor =
        oldFill?.kind === "solid"
          ? oldFill.color
          : oldFill?.kind === "linear-gradient"
            ? oldFill.stops[0]?.color
            : undefined;
      const fallbackColor = { red: 0, green: 0, blue: 0, alpha: 1 };
      const color = sourceColor ?? fallbackColor;
      const width = "size" in selectedLayer ? selectedLayer.size.width : 100;
      const gradientStops: GradientStop[] =
        oldFill?.kind === "linear-gradient"
          ? oldFill.stops
          : oldFill?.kind === "solid"
            ? [
                { positionPercent: 0, color },
                { positionPercent: 100, color: { ...color, alpha: 0 } },
              ]
            : [
                { positionPercent: 0, color: fallbackColor },
                {
                  positionPercent: 100,
                  color: { red: 1, green: 1, blue: 1, alpha: 1 },
                },
              ];
      const gradientStart =
        oldFill?.kind === "linear-gradient"
          ? oldFill.start
          : { x: 0, y: 0 };
      const gradientEnd =
        oldFill?.kind === "linear-gradient"
          ? oldFill.end
          : { x: Math.max(width, 1), y: 0 };
      const nextFill: LayerFill | null =
        kind === "none"
          ? null
          : kind === "solid"
            ? {
                kind: "solid",
                enabled: oldFill?.enabled ?? true,
                color,
              }
            : {
                kind: "linear-gradient",
                enabled: oldFill?.enabled ?? true,
                angleDegrees:
                  oldFill?.kind === "linear-gradient"
                    ? oldFill.angleDegrees
                    : 0,
                start: gradientStart,
                end: gradientEnd,
                stops: gradientStops,
              };
      updateLayerRecord(selectedLayer.layerId, (layer) =>
        replaceLayerFill(layer, nextFill),
      );
    },
    [selectedLayer, setFeedbackMessage, updateLayerRecord],
  );

  const handleFillEnabledChange = useCallback(
    (enabled: boolean): void => {
      if (selectedLayer === undefined) {
        return;
      }
      const fill = readLayerFill(selectedLayer);
      if (fill === undefined || fill === null) {
        return;
      }
      updateLayerRecord(selectedLayer.layerId, (layer) =>
        applyLayerAppearancePatch(layer, { fill: { ...fill, enabled } }),
      );
    },
    [selectedLayer, updateLayerRecord],
  );

  const handleStrokeEnabledChange = useCallback(
    (enabled: boolean): void => {
      if (selectedLayer === undefined) {
        return;
      }
      const stroke = readLayerStroke(selectedLayer);
      if (stroke === undefined) {
        return;
      }
      if (selectedLayer.kind === "line" && !enabled) {
        return;
      }
      const nextStroke: LayerStroke | null = enabled
        ? stroke ?? {
            color: { red: 0, green: 0, blue: 0, alpha: 1 },
            width: 1,
            dash: null,
          }
        : null;
      updateLayerRecord(selectedLayer.layerId, (layer) =>
        applyLayerAppearancePatch(layer, { stroke: nextStroke }),
      );
    },
    [selectedLayer, updateLayerRecord],
  );

  const handleStrokeDashChange = useCallback(
    (enabled: boolean): void => {
      if (selectedLayer === undefined) {
        return;
      }
      const stroke = readLayerStroke(selectedLayer);
      if (stroke === undefined || stroke === null) {
        return;
      }
      const dash = enabled
        ? stroke.dash ?? { dashLength: 4, gapLength: 4 }
        : null;
      updateLayerRecord(selectedLayer.layerId, (layer) =>
        applyLayerAppearancePatch(layer, { stroke: { ...stroke, dash } }),
      );
    },
    [selectedLayer, updateLayerRecord],
  );

  const handleShadowEnabledChange = useCallback(
    (enabled: boolean): void => {
      if (selectedLayer === undefined) {
        return;
      }
      const shadow = readLayerShadow(selectedLayer);
      if (shadow === undefined) {
        return;
      }
      const nextShadow: LayerDropShadow | null = enabled
        ? shadow ?? {
            offsetX: 0,
            offsetY: 4,
            blur: 8,
            color: { red: 0, green: 0, blue: 0, alpha: 0.25 },
          }
        : null;
      updateLayerRecord(selectedLayer.layerId, (layer) =>
        applyLayerAppearancePatch(layer, { shadow: nextShadow }),
      );
    },
    [selectedLayer, updateLayerRecord],
  );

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
      const computed = geometryAdapter.computeBoolean(operationText, operands);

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
        booleanLayer.operandLayerIds.map((id) => id as string),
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
          operand.kind !== "vector-path"
        ) {
          throw new Error("Boolean operands must be editable closed geometry.");
        }

        return operand;
      });
      const geometry = geometryAdapter.computeBoolean(
        booleanLayer.operation,
        operands,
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
        booleanLayer.operandLayerIds.map((id) => id as string),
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

      if (_operandLayerIds.length < 2) {
        throw new Error(
          `Cannot flatten ${_operation} with fewer than two operands.`,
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
          ? ["left", "right", "center", "stretch"]
          : ["top", "bottom", "center", "stretch"];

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
    },
    [],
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
      } = {},
    ): ReactElement => {
      const authoredValue = readAuthoredFieldValue(fieldId);
      const value = fieldDrafts[fieldId] ?? authoredValue;
      const numericValue = Number(authoredValue);

      return (
        <Box
          onPointerDown={
            options.numericScrub
              ? (event) =>
                  beginNumericScrub(event, fieldId, numericValue)
              : undefined
          }
          onPointerMove={
            options.numericScrub
              ? (event) => {
                  const scrub = scrubRef.current;
                  if (
                    scrub !== null &&
                    scrub.kind === "property" &&
                    scrub.fieldId === fieldId &&
                    scrub.pointerId === event.pointerId
                  ) {
                    updateScrubDraft(
                      fieldId,
                      event.clientX - scrub.startX,
                    );
                  }
                }
              : undefined
          }
          onPointerUp={
            options.numericScrub
              ? (event) => onNumericScrubPointerUp(fieldId, event)
              : undefined
          }
          onPointerCancel={options.numericScrub ? onLayoutScrubPointerCancel : undefined}
        >
          <TextField
            fullWidth
            size="small"
            label={label}
            type={options.type ?? "text"}
            multiline={options.multiline ?? false}
            minRows={options.multiline ? 2 : undefined}
            value={value}
            disabled={options.disabled ?? false}
            helperText={options.helperText}
            error={
              fieldDrafts[fieldId] !== undefined &&
              feedback?.severity === "error"
            }
            onChange={(event) =>
              updateFieldDraft(fieldId, event.currentTarget.value)
            }
            onBlur={() => onPropertyFieldBlur(fieldId)}
            onKeyDown={(event) =>
              onPropertyFieldKeyDown(
                fieldId,
                event,
                !options.multiline,
              )
            }
            inputProps={
              options.numericScrub
                ? { "aria-label": label, inputMode: "decimal" }
                : { "aria-label": label }
            }
          />
        </Box>
      );
    },
    [
      beginNumericScrub,
      fieldDrafts,
      feedback?.severity,
      onLayoutScrubPointerCancel,
      onNumericScrubPointerUp,
      onPropertyFieldBlur,
      onPropertyFieldKeyDown,
      readAuthoredFieldValue,
      updateFieldDraft,
      updateScrubDraft,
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
          helperText={reason}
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
          <Stack spacing={1.25}>{content}</Stack>
        </AccordionDetails>
      </Accordion>
    ),
    [openSections, toggleSection],
  );

  const renderComponentDescendantProperties = useCallback((): ReactNode => {
    if (selectedDescendant === undefined) {
      return null;
    }

    const { instance, descendant } = selectedDescendant;
    const identity = descendant.logicalDescendantId;

    if (identity === undefined) {
      throw new Error(
        "The selected component descendant has no logical identity.",
      );
    }

    const overrides = instance.overrides.filter(
      (override) => override.descendantId === identity,
    );

    return (
      <Stack spacing={1}>
        <Typography variant="caption" color="text.secondary">
          {descendant.name} · linked instance override
        </Typography>
        {descendant.kind === "text" ? (
          renderPropertyField("text.content", "Text", {
            multiline: true,
          })
        ) : null}
        {descendant.kind === "image" ? (
          <Select
            size="small"
            displayEmpty
            value={
              overrides.find(
                (override) => override.property === "image-source",
              )?.value ?? descendant.sourceId
            }
            onChange={(event) => {
              const sourceId = event.target.value;

              if (typeof sourceId !== "string") {
                throw new TypeError("An image source identity must be text.");
              }

              void commitComponentImageSource(
                instance.layerId,
                identity,
                sourceId as ImageSourceIdentity,
              );
            }}
            SelectDisplayProps={{ "aria-label": "Component image source" }}
          >
            <MenuItem value={descendant.sourceId}>
              Inherited image
            </MenuItem>
            {(imageAssetsQuery.data?.assets ?? []).map((asset) => (
              <MenuItem key={asset.sourceId} value={asset.sourceId}>
                {asset.filename}
              </MenuItem>
            ))}
          </Select>
        ) : null}
        {(() => {
          const fill = readLayerFill(descendant);
          const color =
            fill?.kind === "solid"
              ? fill.color
              : { red: 0, green: 0, blue: 0, alpha: 1 };
          const override = overrides.find(
            (candidate) => candidate.property === "solid-fill",
          );

          return fill !== undefined &&
            (descendant.kind === "frame" ||
              descendant.kind === "component-definition" ||
              descendant.kind === "rectangle" ||
              descendant.kind === "ellipse" ||
              descendant.kind === "polygon" ||
              descendant.kind === "vector-path" ||
              descendant.kind === "boolean") ? (
            <Stack direction="row" spacing={1} alignItems="center">
              <TextField
                size="small"
                type="color"
                label="Solid fill"
                value={
                  override?.property === "solid-fill"
                    ? colorToHex(override.value)
                    : colorToHex(color)
                }
                onChange={(event) =>
                  handleFillColorChange(
                    event.currentTarget.value,
                    String(
                      override?.property === "solid-fill"
                        ? override.value.alpha
                        : color.alpha,
                    ),
                  )
                }
              />
              <TextField
                size="small"
                type="number"
                label="Fill alpha"
                value={
                  override?.property === "solid-fill"
                    ? override.value.alpha
                    : color.alpha
                }
                inputProps={{ min: 0, max: 1, step: 0.01 }}
                onChange={(event) =>
                  handleFillColorChange(
                    colorToHex(
                      override?.property === "solid-fill"
                        ? override.value
                        : color,
                    ),
                    event.currentTarget.value,
                  )
                }
              />
              <Button
                size="small"
                onClick={() =>
                  handleResetOverrideClick(
                    instance.layerId,
                    identity,
                    "solid-fill",
                  )
                }
                disabled={
                  !overrides.some(
                    (candidate) =>
                      candidate.property === "solid-fill",
                  )
                }
              >
                Reset fill
              </Button>
            </Stack>
          ) : null;
        })()}
        <FormControlLabel
          control={
            <Checkbox
              checked={
                overrides.find(
                  (override) => override.property === "visibility",
                )?.value !== false
            }
              onChange={(event) =>
                handleVisibilityOverride(
                  instance.layerId,
                  identity,
                  event.target.checked,
                )
              }
            />
          }
          label="Visible"
        />
        <Stack direction="row" spacing={1} flexWrap="wrap">
          {(
            ["text", "solid-fill", "image-source", "visibility"] as const
          ).map((property) => (
            <Button
              key={property}
              size="small"
              disabled={
                !overrides.some(
                  (override) => override.property === property,
                )
              }
              onClick={() =>
                handleResetOverrideClick(
                  instance.layerId,
                  identity,
                  property,
                )
              }
            >
              Reset {property}
            </Button>
          ))}
        </Stack>
        <Button
          size="small"
          onClick={() => handleResetAllOverridesClick(instance.layerId)}
          disabled={instance.overrides.length === 0}
        >
          Reset all overrides
        </Button>
        <Button
          size="small"
          disabled={instance.locked}
          onClick={() => handleDetachInstanceClick(instance.layerId)}
        >
          Detach instance
        </Button>
      </Stack>
    );
  }, [
    commitComponentImageSource,
    fieldDrafts,
    handleDetachInstanceClick,
    handleFillColorChange,
    handleResetAllOverridesClick,
    handleResetOverrideClick,
    handleVisibilityOverride,
    imageAssetsQuery.data,
    renderPropertyField,
    selectedDescendant,
  ]);

  const renderImageProperties = useCallback((): ReactNode => {
    if (selectedLayer?.kind !== "image") {
      return null;
    }

    return (
      <Stack spacing={1}>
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
        <Typography variant="caption" color="text.secondary">
          Source {selectedLayer.sourceId}; original image bytes are unchanged.
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button
            size="small"
            disabled={selectedLayer.fitting !== "cover"}
            onClick={() => handleCropControlClick(selectedLayer.layerId)}
          >
            Crop
          </Button>
          <Button
            size="small"
            disabled={selectedLayer.fitting !== "cover"}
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
    handleCropControlClick,
    handleImageFitChange,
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
    const childSizingControls = hasAutoLayoutParent ? (
      <>
        <Typography variant="subtitle2">Auto layout child sizing</Typography>
        <Stack direction="row" spacing={1}>
          <Select
            size="small"
            value={flowSizingModeForLayer(displayedLayer, "width")}
            onChange={(event) =>
              setFlowSizing(
                selectedLayer.layerId,
                "width",
                String(event.target.value),
              )
            }
            aria-label="Child width sizing"
          >
            {(["fixed", "hug", "fill"] as const).map((value) => (
              <MenuItem key={value} value={value}>
                Width {value}
              </MenuItem>
            ))}
          </Select>
          <Select
            size="small"
            value={flowSizingModeForLayer(displayedLayer, "height")}
            onChange={(event) =>
              setFlowSizing(
                selectedLayer.layerId,
                "height",
                String(event.target.value),
              )
            }
            aria-label="Child height sizing"
          >
            {(["fixed", "hug", "fill"] as const).map((value) => (
              <MenuItem key={value} value={value}>
                Height {value}
              </MenuItem>
            ))}
          </Select>
        </Stack>
      </>
    ) : null;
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
            aria-label="Horizontal constraint"
          >
            {(["left", "right", "center", "stretch"] as const).map((value) => (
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
            aria-label="Vertical constraint"
          >
            {(["top", "bottom", "center", "stretch"] as const).map((value) => (
              <MenuItem key={value} value={value}>
                Vertical {value}
              </MenuItem>
            ))}
          </Select>
        </>
      ) : null;

    if (isFrameLayer(selectedLayer)) {
      const layout = selectedLayer.layout;
      const children = Object.values(design.layers).filter(
        (layer) => layer.parentLayerId === selectedLayer.layerId,
      );

      return (
        <Stack spacing={1}>
          {childSizingControls}
          {responsiveConstraintControls}
          <FormControlLabel
            control={
              <Checkbox
                checked={layout.kind === "auto"}
                onChange={(event) =>
                  setAutoLayoutEnabled(
                    selectedLayer.layerId,
                    event.target.checked,
                  )
                }
              />
            }
            label="Auto layout"
          />
          {layout.kind === "auto" ? (
            <>
              <Select
                size="small"
                value={layout.direction}
                onChange={(event) =>
                  updateAutoLayoutSetting(
                    selectedLayer.layerId,
                    "direction",
                    String(event.target.value) as LayoutDirection,
                  )
                }
                aria-label="Layout direction"
              >
                <MenuItem value="horizontal">Horizontal</MenuItem>
                <MenuItem value="vertical">Vertical</MenuItem>
              </Select>
              <Select
                size="small"
                value={layout.mainAxisAlignment}
                onChange={(event) =>
                  updateAutoLayoutSetting(
                    selectedLayer.layerId,
                    "mainAxisAlignment",
                    String(event.target.value) as MainAxisAlignment,
                  )
                }
                aria-label="Main axis alignment"
              >
                {(["start", "center", "end", "space-between"] as const).map(
                  (value) => (
                    <MenuItem key={value} value={value}>
                      {value}
                    </MenuItem>
                  ),
                )}
              </Select>
              <Select
                size="small"
                value={layout.crossAxisAlignment}
                onChange={(event) =>
                  updateAutoLayoutSetting(
                    selectedLayer.layerId,
                    "crossAxisAlignment",
                    String(event.target.value) as CrossAxisAlignment,
                  )
                }
                aria-label="Cross axis alignment"
              >
                {(["start", "center", "end"] as const).map((value) => (
                  <MenuItem key={value} value={value}>
                    {value}
                  </MenuItem>
                ))}
              </Select>
              <Stack direction="row" spacing={1}>
                <Select
                  size="small"
                  value={
                    isFrameLayer(displayedLayer) &&
                    displayedLayer.layout.kind === "auto"
                      ? displayedLayer.layout.widthSizing
                      : layout.widthSizing
                  }
                  onChange={(event) =>
                    updateAutoLayoutSetting(
                      selectedLayer.layerId,
                      "widthSizing",
                      String(event.target.value),
                    )
                  }
                  aria-label="Frame width sizing"
                >
                  {(["fixed", "hug", "fill"] as const).map((value) => (
                    <MenuItem key={value} value={value}>
                      Width {value}
                    </MenuItem>
                  ))}
                </Select>
                <Select
                  size="small"
                  value={
                    isFrameLayer(displayedLayer) &&
                    displayedLayer.layout.kind === "auto"
                      ? displayedLayer.layout.heightSizing
                      : layout.heightSizing
                  }
                  onChange={(event) =>
                    updateAutoLayoutSetting(
                      selectedLayer.layerId,
                      "heightSizing",
                      String(event.target.value),
                    )
                  }
                  aria-label="Frame height sizing"
                >
                  {(["fixed", "hug", "fill"] as const).map((value) => (
                    <MenuItem key={value} value={value}>
                      Height {value}
                    </MenuItem>
                  ))}
                </Select>
              </Stack>
              <Box
                onPointerDown={(event) =>
                  beginGapPaddingScrub(
                    event,
                    selectedLayer.layerId,
                    "gap",
                    layout.gap,
                  )
                }
                onPointerMove={previewGapPaddingScrub}
                onPointerUp={commitGapPaddingScrub}
                onPointerCancel={onLayoutScrubPointerCancel}
              >
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label="Gap"
                  value={
                    fieldDrafts[`layout.gap`] ?? String(layout.gap)
                  }
                  onChange={(event) =>
                    updateFieldDraft(
                      "layout.gap",
                      event.currentTarget.value,
                    )
                  }
                />
              </Box>
              {(
                ["top", "right", "bottom", "left"] as const
              ).map((side) => {
                const field = `padding.${side}` as LayoutScrubField;

                return (
                  <Box
                    key={field}
                    onPointerDown={(event) =>
                      beginGapPaddingScrub(
                        event,
                        selectedLayer.layerId,
                        field,
                        layout.padding[side],
                      )
                    }
                    onPointerMove={previewGapPaddingScrub}
                    onPointerUp={commitGapPaddingScrub}
                    onPointerCancel={onLayoutScrubPointerCancel}
                  >
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      label={`Padding ${side}`}
                      value={
                        fieldDrafts[`layout.${field}`] ??
                        String(layout.padding[side])
                      }
                      onChange={(event) =>
                        updateFieldDraft(
                          `layout.${field}`,
                          event.currentTarget.value,
                        )
                      }
                    />
                  </Box>
                );
              })}
              {layoutPreview !== null ? (
                <Typography variant="caption" color="text.secondary">
                  Resolved layout preview:{" "}
                  {Object.keys(layoutPreview.layers).length} authored layers.
                </Typography>
              ) : null}
            </>
          ) : null}
          {pendingFixedSizingMessage === null ? null : (
            <Typography role="status" variant="caption" color="warning.main">
              {pendingFixedSizingMessage}
            </Typography>
          )}
          {children.length > 0 && layout.kind === "free" ? (
            <Typography variant="caption" color="text.secondary">
              Child geometry is preserved until a validated layout change.
            </Typography>
          ) : null}
        </Stack>
      );
    }

    if (selectedLayer.parentLayerId === null) {
      return null;
    }

    if (hasAutoLayoutParent) {
      return (
        <Stack spacing={1}>
          {childSizingControls}
          {pendingFixedSizingMessage === null ? null : (
            <Typography role="status" variant="caption" color="warning.main">
              {pendingFixedSizingMessage}
            </Typography>
          )}
        </Stack>
      );
    }

    if (parent === undefined || !isFrameLayer(parent)) {
      return (
        <Typography variant="caption" color="text.secondary">
          Responsive constraints apply to children of free-positioned frames.
        </Typography>
      );
    }

    return (
      <Stack spacing={1}>
        {responsiveConstraintControls}
      </Stack>
    );
  }, [
    beginGapPaddingScrub,
    commitGapPaddingScrub,
    design,
    fieldDrafts,
    layoutPreview,
    onLayoutScrubPointerCancel,
    previewGapPaddingScrub,
    selectedLayer,
    setAutoLayoutEnabled,
    setFlowSizing,
    responsiveGesturePreview,
    setResponsiveConstraint,
    textLayoutRules,
    updateAutoLayoutSetting,
    updateFieldDraft,
  ]);

  const renderPrototypeInspector = useCallback((): ReactNode => {
    if (design === null) {
      return null;
    }

    const selectedInteractionId =
      continuity.selectedPrototypeInteractionId;
    const selectedInteraction =
      selectedInteractionId === undefined
        ? undefined
        : Object.values(design.prototype.interactions).find(
            (interaction) =>
              interaction.interactionId === selectedInteractionId,
          );

    if (
      selectedInteractionId !== undefined &&
      selectedInteraction === undefined
    ) {
      throw new Error(
        `Selected prototype interaction ${selectedInteractionId} does not exist.`,
      );
    }

    const sourceId =
      selectedInteraction?.sourceLayerId ??
      interactionDraft?.sourceLayerId ??
      prototypeSourceLayerId ??
      (selectedLayer?.kind === "frame" ||
      selectedLayer?.kind === "component-instance"
        ? selectedLayer.layerId
        : undefined);
    const destinations = prototypeProcessor.getEligibleDestinations();
    const source = sourceId === undefined ? undefined : findLayer(design, sourceId);
    const action = selectedInteraction?.action;
    const currentAnimation =
      action === undefined ? undefined : interactionAnimation(action);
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
      <Stack spacing={1}>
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
              interactionDraft === null ? (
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
                  value={action?.kind ?? ""}
                  onChange={(event) =>
                    onInteractionActionChange(
                      sourceId,
                      String(event.target.value),
                    )
                  }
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
                    {destinations.map((group) => (
                      <Box key={group.pageId} component="span">
                        <MenuItem disabled value={`page:${group.pageId}`}>
                          {group.pageName}
                        </MenuItem>
                        {group.destinations.map((destination) => (
                          <MenuItem
                            key={destination.frameId}
                            value={destination.frameId}
                          >
                            {destination.name}
                          </MenuItem>
                        ))}
                      </Box>
                    ))}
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
          <Stack spacing={1}>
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
                {destinations.flatMap((group) => [
                  <MenuItem
                    key={`page:${group.pageId}`}
                    disabled
                    value={`page:${group.pageId}`}
                  >
                    {group.pageName}
                  </MenuItem>,
                  ...group.destinations.map((destination) => (
                    <MenuItem
                      key={destination.frameId}
                      value={destination.frameId}
                    >
                      {destination.name}
                    </MenuItem>
                  )),
                ])}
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

      {feedback !== null ? (
        <Alert
          severity={feedback.severity}
          onClose={() => setFeedback(null)}
          sx={{ m: 1 }}
        >
          {feedback.message}
        </Alert>
      ) : null}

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

      {selectedLayer !== undefined ? (
        <>
          {renderAccordion(
            "geometry",
            "Geometry",
            <>
              {resolvedGeometryInspection !== null ? (
                <Box
                  role="group"
                  aria-label="Resolved geometry"
                  data-testid="resolved-geometry"
                  sx={{ px: 0.5, pb: 1 }}
                >
                  <Typography variant="caption" color="text.secondary">
                    Resolved geometry
                  </Typography>
                  <Typography variant="body2">
                    {resolvedGeometryInspection.state === "available"
                      ? `X ${resolvedGeometryInspection.geometry.x} · Y ${resolvedGeometryInspection.geometry.y} · Width ${resolvedGeometryInspection.geometry.width} · Height ${resolvedGeometryInspection.geometry.height}`
                      : resolvedGeometryInspection.message}
                  </Typography>
                </Box>
              ) : null}
              {renderPropertyField("layer.name", "Name")}
              <Stack direction="row" spacing={1}>
                {renderPropertyField("layer.x", "X", {
                  type: "number",
                  numericScrub: true,
                })}
                {renderPropertyField("layer.y", "Y", {
                  type: "number",
                  numericScrub: true,
                })}
              </Stack>
              {renderPropertyField(
                "layer.rotationDegrees",
                "Rotation",
                { type: "number", numericScrub: true },
              )}
              {renderPropertyField(
                "layer.opacityPercent",
                "Opacity (%)",
                { type: "number", numericScrub: true },
              )}
              {(selectedLayer.kind === "frame" ||
                selectedLayer.kind === "component-definition" ||
                selectedLayer.kind === "rectangle" ||
                selectedLayer.kind === "ellipse" ||
                selectedLayer.kind === "polygon" ||
                selectedLayer.kind === "image") ? (
                <Stack direction="row" spacing={1}>
                  {renderPropertyField("layer.width", "Width", {
                    type: "number",
                    disabled:
                      isFrameLayer(selectedLayer) &&
                      Object.values(design.layers).some(
                        (layer) =>
                          layer.parentLayerId === selectedLayer.layerId,
                      ),
                    helperText:
                      isFrameLayer(selectedLayer) &&
                      Object.values(design.layers).some(
                        (layer) =>
                          layer.parentLayerId === selectedLayer.layerId,
                      )
                        ? "Frame resizing requires resolved child geometry."
                        : undefined,
                  })}
                  {renderPropertyField("layer.height", "Height", {
                    type: "number",
                    disabled:
                      isFrameLayer(selectedLayer) &&
                      Object.values(design.layers).some(
                        (layer) =>
                          layer.parentLayerId === selectedLayer.layerId,
                      ),
                  })}
                </Stack>
              ) : null}
            </>,
          )}

          {selectedLayer.kind === "text"
            ? renderAccordion(
                "appearance",
                "Text",
                <>
                  {renderPropertyField("text.content", "Text", {
                    multiline: true,
                  })}
                  {renderPropertyField("text.fontSize", "Font size", {
                    type: "number",
                    numericScrub: true,
                  })}
                  {renderPropertyField(
                    "text.letterSpacing",
                    "Letter spacing",
                    { type: "number", numericScrub: true },
                  )}
                  {renderPropertyField(
                    "text.lineHeightPercent",
                    "Line height (%)",
                    { type: "number", numericScrub: true },
                  )}
                  <Select
                    size="small"
                    value={selectedLayer.style.family}
                    onChange={(event) =>
                      updateLayerRecord(selectedLayer.layerId, (layer) => {
                        if (layer.kind !== "text") {
                          throw new Error("The selected text layer changed.");
                        }

                        const family = String(event.target.value);

                        if (
                          family !== "sans-serif" &&
                          family !== "serif" &&
                          family !== "monospace"
                        ) {
                          throw new TypeError("Choose a supported font family.");
                        }

                        const updated: AuthoredTextLayer = {
                          ...layer,
                          style: { ...layer.style, family },
                        };
                        textLayoutRules.measureTextDraft(
                          updated,
                          updated.text,
                        );
                        return updated;
                      })
                    }
                    aria-label="Font family"
                  >
                    <MenuItem value="sans-serif">Sans-serif</MenuItem>
                    <MenuItem value="serif">Serif</MenuItem>
                    <MenuItem value="monospace">Monospace</MenuItem>
                  </Select>
                  <Select
                    size="small"
                    value={selectedLayer.style.weight}
                    onChange={(event) =>
                      updateLayerRecord(selectedLayer.layerId, (layer) => {
                        if (layer.kind !== "text") {
                          throw new Error("The selected text layer changed.");
                        }

                        const weight = String(event.target.value);

                        if (weight !== "regular" && weight !== "bold") {
                          throw new TypeError("Choose a supported text weight.");
                        }

                        const updated: AuthoredTextLayer = {
                          ...layer,
                          style: { ...layer.style, weight },
                        };
                        textLayoutRules.measureTextDraft(
                          updated,
                          updated.text,
                        );
                        return updated;
                      })
                    }
                    aria-label="Font weight"
                  >
                    <MenuItem value="regular">Regular</MenuItem>
                    <MenuItem value="bold">Bold</MenuItem>
                  </Select>
                  <TextField
                    size="small"
                    type="color"
                    label="Text color"
                    value={colorToHex(selectedLayer.style.color)}
                    onChange={(event) =>
                      handleAppearanceColorChange(
                        { kind: "text" },
                        event.currentTarget.value,
                        String(selectedLayer.style.color.alpha),
                      )
                    }
                  />
                  <TextField
                    size="small"
                    type="number"
                    label="Text color alpha"
                    value={selectedLayer.style.color.alpha}
                    inputProps={{ min: 0, max: 1, step: 0.01 }}
                    onChange={(event) =>
                      handleAppearanceColorChange(
                        { kind: "text" },
                        colorToHex(selectedLayer.style.color),
                        event.currentTarget.value,
                      )
                    }
                  />
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={selectedLayer.style.italic}
                        onChange={(event) =>
                          updateLayerRecord(selectedLayer.layerId, (layer) => {
                            if (layer.kind !== "text") {
                              throw new Error("The selected text layer changed.");
                            }
                            return applyAuthoredTextStyleEdit(layer, {
                              property: "italic",
                              value: event.target.checked,
                            });
                          })
                        }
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
                        horizontalAlignment !== "right"
                      ) {
                        setFeedbackMessage("Choose a supported text alignment.");
                        return;
                      }
                      updateLayerRecord(selectedLayer.layerId, (layer) => {
                        if (layer.kind !== "text") {
                          throw new Error("The selected text layer changed.");
                        }
                        const updated: AuthoredTextLayer = {
                          ...applyAuthoredTextStyleEdit(layer, {
                            property: "horizontalAlignment",
                            value: horizontalAlignment,
                          }),
                        };
                        textLayoutRules.measureTextDraft(updated, updated.text);
                        return updated;
                      });
                    }}
                    aria-label="Text alignment"
                  >
                    <MenuItem value="left">Left</MenuItem>
                    <MenuItem value="center">Center</MenuItem>
                    <MenuItem value="right">Right</MenuItem>
                  </Select>
                </>,
              )
            : null}

          {(() => {
            const fill = readLayerFill(selectedLayer);
            const stroke = readLayerStroke(selectedLayer);
            const shadow = readLayerShadow(selectedLayer);
            if (
              fill === undefined &&
              stroke === undefined &&
              shadow === undefined &&
              !supportsCornerRadius(selectedLayer)
            ) {
              return null;
            }

            return renderAccordion(
              "appearance",
              "Appearance",
              <>
                {fill !== undefined ? (
                  <>
                    <Select
                      size="small"
                      value={fill?.kind ?? "none"}
                      onChange={(event) =>
                        handleFillKindChange(String(event.target.value))
                      }
                      aria-label="Fill type"
                    >
                      <MenuItem value="none">No fill</MenuItem>
                      <MenuItem value="solid">Solid fill</MenuItem>
                      <MenuItem value="linear-gradient">Linear gradient</MenuItem>
                    </Select>
                    {fill !== null ? (
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={fill.enabled}
                            onChange={(event) =>
                              handleFillEnabledChange(event.target.checked)
                            }
                          />
                        }
                        label="Fill enabled"
                      />
                    ) : null}
                    {fill?.kind === "solid" ? (
                      <>
                        <TextField
                          size="small"
                          type="color"
                          label="Solid fill color"
                          value={colorToHex(fill.color)}
                          onChange={(event) =>
                            handleFillColorChange(
                              event.currentTarget.value,
                              String(fill.color.alpha),
                            )
                          }
                        />
                        <TextField
                          size="small"
                          type="number"
                          label="Fill alpha"
                          value={fill.color.alpha}
                          inputProps={{ min: 0, max: 1, step: 0.01 }}
                          onChange={(event) =>
                            handleFillColorChange(
                              colorToHex(fill.color),
                              event.currentTarget.value,
                            )
                          }
                        />
                      </>
                    ) : null}
                    {fill?.kind === "linear-gradient" ? (
                      <>
                        <Typography variant="caption" color="text.secondary">
                          Gradient direction
                        </Typography>
                        <Stack direction="row" spacing={1}>
                          {renderPropertyField(
                            "appearance.fill.start.x",
                            "Start X",
                            { type: "number" },
                          )}
                          {renderPropertyField(
                            "appearance.fill.start.y",
                            "Start Y",
                            { type: "number" },
                          )}
                        </Stack>
                        <Stack direction="row" spacing={1}>
                          {renderPropertyField(
                            "appearance.fill.end.x",
                            "End X",
                            { type: "number" },
                          )}
                          {renderPropertyField(
                            "appearance.fill.end.y",
                            "End Y",
                            { type: "number" },
                          )}
                        </Stack>
                        {fill.stops.map((stop, index) => (
                          <Stack key={index} spacing={1}>
                            <TextField
                              size="small"
                              type="color"
                              label={`Gradient stop ${index + 1} color`}
                              value={colorToHex(stop.color)}
                              onChange={(event) =>
                                handleAppearanceColorChange(
                                  { kind: "gradient-stop", index },
                                  event.currentTarget.value,
                                  String(stop.color.alpha),
                                )
                              }
                            />
                            <Stack direction="row" spacing={1}>
                              {renderPropertyField(
                                `appearance.fill.stop.${index}.position`,
                                `Stop ${index + 1} position (%)`,
                                { type: "number" },
                              )}
                              <TextField
                                size="small"
                                type="number"
                                label={`Stop ${index + 1} alpha`}
                                value={stop.color.alpha}
                                inputProps={{ min: 0, max: 1, step: 0.01 }}
                                onChange={(event) =>
                                  handleAppearanceColorChange(
                                    { kind: "gradient-stop", index },
                                    colorToHex(stop.color),
                                    event.currentTarget.value,
                                  )
                                }
                              />
                            </Stack>
                          </Stack>
                        ))}
                      </>
                    ) : null}
                  </>
                ) : null}

                {stroke !== undefined ? (
                  <>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={stroke !== null}
                          disabled={selectedLayer.kind === "line"}
                          onChange={(event) =>
                            handleStrokeEnabledChange(event.target.checked)
                          }
                        />
                      }
                      label="Stroke enabled"
                    />
                    {stroke !== null ? (
                      <>
                        <TextField
                          size="small"
                          type="color"
                          label="Stroke color"
                          value={colorToHex(stroke.color)}
                          onChange={(event) =>
                            handleAppearanceColorChange(
                              { kind: "stroke" },
                              event.currentTarget.value,
                              String(stroke.color.alpha),
                            )
                          }
                        />
                        <TextField
                          size="small"
                          type="number"
                          label="Stroke alpha"
                          value={stroke.color.alpha}
                          inputProps={{ min: 0, max: 1, step: 0.01 }}
                          onChange={(event) =>
                            handleAppearanceColorChange(
                              { kind: "stroke" },
                              colorToHex(stroke.color),
                              event.currentTarget.value,
                            )
                          }
                        />
                        {renderPropertyField(
                          "appearance.stroke.width",
                          "Stroke width",
                          { type: "number" },
                        )}
                        <FormControlLabel
                          control={
                            <Checkbox
                              checked={stroke.dash !== null}
                              onChange={(event) =>
                                handleStrokeDashChange(event.target.checked)
                              }
                            />
                          }
                          label="Dashed stroke"
                        />
                        {stroke.dash !== null ? (
                          <Stack direction="row" spacing={1}>
                            {renderPropertyField(
                              "appearance.stroke.dashLength",
                              "Dash length",
                              { type: "number" },
                            )}
                            {renderPropertyField(
                              "appearance.stroke.gapLength",
                              "Dash gap",
                              { type: "number" },
                            )}
                          </Stack>
                        ) : null}
                      </>
                    ) : null}
                  </>
                ) : null}

                {shadow !== undefined ? (
                  <>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={shadow !== null}
                          onChange={(event) =>
                            handleShadowEnabledChange(event.target.checked)
                          }
                        />
                      }
                      label="Shadow enabled"
                    />
                    {shadow !== null ? (
                      <>
                        <Stack direction="row" spacing={1}>
                          {renderPropertyField(
                            "appearance.shadow.offsetX",
                            "Shadow X",
                            { type: "number" },
                          )}
                          {renderPropertyField(
                            "appearance.shadow.offsetY",
                            "Shadow Y",
                            { type: "number" },
                          )}
                          {renderPropertyField(
                            "appearance.shadow.blur",
                            "Shadow blur",
                            { type: "number" },
                          )}
                        </Stack>
                        <TextField
                          size="small"
                          type="color"
                          label="Shadow color"
                          value={colorToHex(shadow.color)}
                          onChange={(event) =>
                            handleAppearanceColorChange(
                              { kind: "shadow" },
                              event.currentTarget.value,
                              String(shadow.color.alpha),
                            )
                          }
                        />
                        <TextField
                          size="small"
                          type="number"
                          label="Shadow alpha"
                          value={shadow.color.alpha}
                          inputProps={{ min: 0, max: 1, step: 0.01 }}
                          onChange={(event) =>
                            handleAppearanceColorChange(
                              { kind: "shadow" },
                              colorToHex(shadow.color),
                              event.currentTarget.value,
                            )
                          }
                        />
                      </>
                    ) : null}
                  </>
                ) : null}

                {supportsCornerRadius(selectedLayer)
                  ? renderPropertyField(
                      "appearance.cornerRadius",
                      "Corner radius",
                      { type: "number" },
                    )
                  : null}
              </>,
            );
          })()}

          {selectedLayer.kind === "image"
            ? renderAccordion(
                "image",
                "Image",
                renderImageProperties(),
              )
            : null}

          {isFrameLayer(selectedLayer) ||
          selectedLayer.parentLayerId !== null
            ? renderAccordion(
                "layout",
                "Responsive layout",
                renderLayoutProperties(),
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
            <Stack spacing={1} sx={{ p: 1.5 }}>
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
                  <Stack spacing={1}>
                    <Typography variant="body2">{family.name}</Typography>
                    {Object.entries(family.memberValues).map(
                      ([memberIdText, memberValue]) => {
                        const memberId = memberIdText as ComponentVariantMemberIdentity;
                        return (
                          <Stack
                            key={memberId}
                            direction="row"
                            spacing={1}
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
            <Stack spacing={1} sx={{ p: 1.5 }}>
              <Typography variant="subtitle2">Component instance</Typography>
              {selectedLayer.component.kind === "variant-member" ? (
                <>
                  <Typography variant="caption" color="text.secondary">
                    Variant member {selectedLayer.component.memberId}
                  </Typography>
                  {(() => {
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
                        {Object.entries(family.memberValues).map(
                          ([memberId, memberValue]) => (
                            <MenuItem key={memberId} value={memberId}>
                              {memberValue}
                            </MenuItem>
                          ),
                        )}
                      </Select>
                    );
                  })()}
                </>
              ) : (
                <Typography variant="caption" color="text.secondary">
                  Definition {selectedLayer.component.definitionId}
                </Typography>
              )}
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
            <Stack spacing={1} sx={{ p: 1.5 }}>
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
            </Stack>
          ) : null}
        </>
      ) : selectedPage !== undefined ? (
        <Stack spacing={1.25} sx={{ p: 1.5 }}>
          {renderPropertyField("page.name", "Page name")}
          <Typography variant="caption" color="text.secondary">
            {selectedPage.guides.length} guides
          </Typography>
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
