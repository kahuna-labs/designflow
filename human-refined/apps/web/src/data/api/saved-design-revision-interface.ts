import { isStraightOpenSubpath } from "../../../../../packages/design-core/geometry/line-stroke-geometry.js";
import { assertLayerCompatibility } from "../../../../../packages/design-core/scene/layer-compatibility-validation.js";
import { validInstanceSizeOverride, validLogicalDimensions } from "../../../../../packages/design-core/geometry/logical-dimensions.js";
import { isCanvasScreen } from "../../../../../packages/design-core/scene/canvas-sections.js";
import type { GetApiDocumentByDocumentId } from "../../contracts/api-routes";
import { assertDocumentResourceBudget, resourceBudgets } from "../../../../../packages/design-core/resources/resource-budgets";
import type { GetApiDocumentRevision } from "../../contracts/api-routes";
import type { SavedDocumentTransportResponse } from "../../contracts/document-transport";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../../models/design-primitives";
import type {
  AuthoredDesignLayerRecord,
  AuthoredDesignPageRecord,
} from "../../models/authored-design";
import type {
  ComponentDefinitionRecord,
  ComponentVariantFamilyRecord,
  DesignCompositionSnapshot,
} from "../../models/design-composition";
import { DesignDocumentDraft } from "../../editor/design-document-draft";
import { EditorContinuity } from "../../editor/editor-continuity";
import { useDesignStore } from "../../state/useDesignStore";
import { FrontendRuntimeConfig } from "./frontend-runtime-config";
import { HttpApiClient } from "./http-api-client";

const selectedDocumentRoutePath: GetApiDocumentByDocumentId["path"] =
  "/api/documents/{document_id}";
const savedRevisionRoutePath: GetApiDocumentRevision["path"] =
  "/api/documents/{document_id}/revisions/{revision_id}";

export interface OpenDocumentIntent {
  readonly kind: "open";
  readonly documentId: AuthoredDocumentIdentity;
  readonly attemptId: string;
}

export interface SavedRevisionReloadIntent {
  readonly kind: "reload";
  readonly documentId: AuthoredDocumentIdentity;
  readonly revisionId: SavedRevisionIdentity;
  readonly attemptId: string;
}

export type DocumentLoadIntent =
  | OpenDocumentIntent
  | SavedRevisionReloadIntent;

class StaleSavedDocumentReadError extends Error {
  constructor() {
    super("The saved-document read no longer matches the active load intent.");
    this.name = "StaleSavedDocumentReadError";
  }
}

function invalid(path: string, expected: string): never {
  throw new TypeError(`Saved design field ${path} must be ${expected}.`);
}

function assertRecord(
  value: unknown,
  path: string,
): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    invalid(path, "an object");
  }
}

function assertArray(value: unknown, path: string): asserts value is unknown[] {
  if (!Array.isArray(value)) {
    invalid(path, "an array");
  }
}

function assertString(value: unknown, path: string): asserts value is string {
  if (typeof value !== "string") {
    invalid(path, "a string");
  }
}

function assertBoolean(value: unknown, path: string): asserts value is boolean {
  if (typeof value !== "boolean") {
    invalid(path, "a boolean");
  }
}

function assertFiniteNumber(
  value: unknown,
  path: string,
): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    invalid(path, "a finite number");
  }
}

function assertIntegerAtLeast(
  value: unknown,
  minimum: number,
  path: string,
): asserts value is number {
  assertFiniteNumber(value, path);
  if (!Number.isInteger(value) || value < minimum) {
    invalid(path, `an integer of at least ${minimum}`);
  }
}

function assertOneOf(
  value: unknown,
  choices: readonly string[],
  path: string,
): asserts value is string {
  if (typeof value !== "string" || !choices.includes(value)) {
    invalid(path, `one of ${choices.join(", ")}`);
  }
}

function validatePoint(value: unknown, path: string): void {
  assertRecord(value, path);
  assertFiniteNumber(value.x, `${path}.x`);
  assertFiniteNumber(value.y, `${path}.y`);
}

function validateSize(value: unknown, path: string): void {
  assertRecord(value, path);
  assertFiniteNumber(value.width, `${path}.width`);
  assertFiniteNumber(value.height, `${path}.height`);
  if (!validLogicalDimensions({ width: value.width, height: value.height })) {
    invalid(path, "a size with non-negative dimensions");
  }
}

function validateColor(value: unknown, path: string): void {
  assertRecord(value, path);
  assertFiniteNumber(value.red, `${path}.red`);
  assertFiniteNumber(value.green, `${path}.green`);
  assertFiniteNumber(value.blue, `${path}.blue`);
  assertFiniteNumber(value.alpha, `${path}.alpha`);
}

function validateFill(value: unknown, path: string): void {
  if (value === null) {
    return;
  }

  assertRecord(value, path);
  assertOneOf(value.kind, ["solid", "linear-gradient"], `${path}.kind`);
  assertBoolean(value.enabled, `${path}.enabled`);

  if (value.kind === "solid") {
    validateColor(value.color, `${path}.color`);
    return;
  }

  assertFiniteNumber(value.angleDegrees, `${path}.angleDegrees`);
  validatePoint(value.start, `${path}.start`);
  validatePoint(value.end, `${path}.end`);
  assertArray(value.stops, `${path}.stops`);

  for (let index = 0; index < value.stops.length; index += 1) {
    const stopPath = `${path}.stops[${index}]`;
    const stop = value.stops[index];
    assertRecord(stop, stopPath);
    assertFiniteNumber(stop.positionPercent, `${stopPath}.positionPercent`);
    validateColor(stop.color, `${stopPath}.color`);
  }
}

function validateStroke(value: unknown, path: string): void {
  if (value === null) {
    return;
  }

  assertRecord(value, path);
  assertLayerCompatibility(value);
  validateColor(value.color, `${path}.color`);
  assertFiniteNumber(value.width, `${path}.width`);
  if (value.width < 0) {
    invalid(`${path}.width`, "a non-negative number");
  }

  if (value.dash === null) {
    return;
  }

  assertRecord(value.dash, `${path}.dash`);
  assertFiniteNumber(value.dash.dashLength, `${path}.dash.dashLength`);
  assertFiniteNumber(value.dash.gapLength, `${path}.dash.gapLength`);
  if (value.dash.dashLength < 0 || value.dash.gapLength < 0) {
    invalid(`${path}.dash`, "non-negative dash and gap lengths");
  }
}

function validateShadow(value: unknown, path: string): void {
  if (value === null) {
    return;
  }

  assertRecord(value, path);
  assertFiniteNumber(value.offsetX, `${path}.offsetX`);
  assertFiniteNumber(value.offsetY, `${path}.offsetY`);
  assertFiniteNumber(value.blur, `${path}.blur`);
  if (value.blur < 0) {
    invalid(`${path}.blur`, "a non-negative number");
  }
  validateColor(value.color, `${path}.color`);
}

function validateAppearance(value: unknown, path: string): void {
  assertRecord(value, path);
  assertLayerCompatibility(value);
  validateFill(value.fill, `${path}.fill`);
  validateStroke(value.stroke, `${path}.stroke`);
  validateShadow(value.shadow, `${path}.shadow`);
  if ("cornerRadius" in value) {
    assertFiniteNumber(value.cornerRadius, `${path}.cornerRadius`);
  }
}

function validateFrameLayout(value: unknown, path: string): void {
  assertRecord(value, path);
  assertOneOf(value.kind, ["free", "auto"], `${path}.kind`);

  if (value.kind === "free") {
    return;
  }

  assertOneOf(value.direction, ["horizontal", "vertical"], `${path}.direction`);
  assertRecord(value.padding, `${path}.padding`);
  assertFiniteNumber(value.padding.top, `${path}.padding.top`);
  assertFiniteNumber(value.padding.right, `${path}.padding.right`);
  assertFiniteNumber(value.padding.bottom, `${path}.padding.bottom`);
  assertFiniteNumber(value.padding.left, `${path}.padding.left`);
  assertFiniteNumber(value.gap, `${path}.gap`);
  assertOneOf(
    value.mainAxisAlignment,
    ["start", "center", "end", "space-between"],
    `${path}.mainAxisAlignment`,
  );
  assertOneOf(
    value.crossAxisAlignment,
    ["start", "center", "end"],
    `${path}.crossAxisAlignment`,
  );
  assertOneOf(value.widthSizing, ["fixed", "hug", "fill"], `${path}.widthSizing`);
  assertOneOf(
    value.heightSizing,
    ["fixed", "hug", "fill"],
    `${path}.heightSizing`,
  );
}

function validateResponsiveRules(value: unknown, path: string): void {
  assertRecord(value, path);

  if ("constraints" in value) {
    assertRecord(value.constraints, `${path}.constraints`);
    assertOneOf(
      value.constraints.horizontal,
      ["left", "right", "center", "stretch", "scale"],
      `${path}.constraints.horizontal`,
    );
    assertOneOf(
      value.constraints.vertical,
      ["top", "bottom", "center", "stretch", "scale"],
      `${path}.constraints.vertical`,
    );
  }

  if ("flowSizing" in value) {
    assertRecord(value.flowSizing, `${path}.flowSizing`);
    assertOneOf(
      value.flowSizing.width,
      ["fixed", "hug", "fill"],
      `${path}.flowSizing.width`,
    );
    assertOneOf(
      value.flowSizing.height,
      ["fixed", "hug", "fill"],
      `${path}.flowSizing.height`,
    );
  }
}

function validateTextStyle(value: unknown, path: string): void {
  assertRecord(value, path);
  assertOneOf(value.family, ["sans-serif", "serif", "monospace"], `${path}.family`);
  assertOneOf(value.weight, ["regular", "bold"], `${path}.weight`);
  assertBoolean(value.italic, `${path}.italic`);
  assertFiniteNumber(value.fontSize, `${path}.fontSize`);
  assertFiniteNumber(value.lineHeightPercent, `${path}.lineHeightPercent`);
  assertFiniteNumber(value.letterSpacing, `${path}.letterSpacing`);
  assertOneOf(
    value.horizontalAlignment,
    ["left", "center", "right", "justify"],
    `${path}.horizontalAlignment`,
  );
  validateColor(value.color, `${path}.color`);
}

function validateVectorSubpaths(value: unknown, path: string): void {
  assertArray(value, path);

  for (let subpathIndex = 0; subpathIndex < value.length; subpathIndex += 1) {
    const subpathPath = `${path}[${subpathIndex}]`;
    const subpath = value[subpathIndex];
    assertRecord(subpath, subpathPath);
    assertBoolean(subpath.closed, `${subpathPath}.closed`);
    assertArray(subpath.anchors, `${subpathPath}.anchors`);

    for (
      let anchorIndex = 0;
      anchorIndex < subpath.anchors.length;
      anchorIndex += 1
    ) {
      const anchorPath = `${subpathPath}.anchors[${anchorIndex}]`;
      const anchor = subpath.anchors[anchorIndex];
      assertRecord(anchor, anchorPath);
      validatePoint(anchor.point, `${anchorPath}.point`);
      if (anchor.incomingHandle !== null) {
        validatePoint(anchor.incomingHandle, `${anchorPath}.incomingHandle`);
      }
      if (anchor.outgoingHandle !== null) {
        validatePoint(anchor.outgoingHandle, `${anchorPath}.outgoingHandle`);
      }
      assertOneOf(anchor.type, ["corner", "smooth"], `${anchorPath}.type`);
    }
  }
}

function validateLayerBase(value: Record<string, unknown>, path: string): void {
  assertLayerCompatibility(value);
  assertString(value.layerId, `${path}.layerId`);
  assertString(value.pageId, `${path}.pageId`);
  if (value.parentLayerId !== null) {
    assertString(value.parentLayerId, `${path}.parentLayerId`);
  }
  assertIntegerAtLeast(value.siblingOrder, 0, `${path}.siblingOrder`);
  assertString(value.name, `${path}.name`);
  assertBoolean(value.visible, `${path}.visible`);
  assertBoolean(value.locked, `${path}.locked`);
  assertFiniteNumber(value.opacityPercent, `${path}.opacityPercent`);
  if (value.opacityPercent < 0 || value.opacityPercent > 100) {
    invalid(`${path}.opacityPercent`, "a value from 0 to 100");
  }

  assertRecord(value.transform, `${path}.transform`);
  assertFiniteNumber(value.transform.x, `${path}.transform.x`);
  assertFiniteNumber(value.transform.y, `${path}.transform.y`);
  assertFiniteNumber(
    value.transform.rotationDegrees,
    `${path}.transform.rotationDegrees`,
  );

  if ("logicalDescendantId" in value) {
    assertString(value.logicalDescendantId, `${path}.logicalDescendantId`);
  }
  if ("responsiveRules" in value) {
    validateResponsiveRules(value.responsiveRules, `${path}.responsiveRules`);
  }
}

function validateLayer(value: unknown, path: string): void {
  assertRecord(value, path);
  validateLayerBase(value, path);
  assertOneOf(
    value.kind,
    [
      "frame",
      "group",
      "rectangle",
      "ellipse",
      "polygon",
      "line",
      "vector-path",
      "text",
      "image",
      "boolean",
      "mask-group",
      "component-definition",
      "component-instance",
    ],
    `${path}.kind`,
  );

  switch (value.kind) {
    case "frame":
    case "component-definition":
      if (value.containerRole !== undefined) {
        if (value.containerRole !== "section") throw new Error(`${path}.containerRole must be section.`);
        if (value.kind !== "frame" || (value.layout as { kind?: string })?.kind !== "free") invalid(path, "a free-positioned section container");
      }
      validateSize(value.size, `${path}.size`);
      validateFill(value.background, `${path}.background`);
      validateStroke(value.stroke, `${path}.stroke`);
      validateShadow(value.shadow, `${path}.shadow`);
      assertFiniteNumber(value.cornerRadius, `${path}.cornerRadius`);
      assertBoolean(value.clipContent, `${path}.clipContent`);
      validateFrameLayout(value.layout, `${path}.layout`);
      if (value.kind === "component-definition") {
        assertString(value.definitionId, `${path}.definitionId`);
      }
      return;
    case "group":
      return;
    case "rectangle":
    case "ellipse":
      validateSize(value.size, `${path}.size`);
      validateAppearance(value.appearance, `${path}.appearance`);
      return;
    case "polygon":
      validateSize(value.size, `${path}.size`);
      assertIntegerAtLeast(value.sides, 3, `${path}.sides`);
      validateAppearance(value.appearance, `${path}.appearance`);
      return;
    case "line":
      validatePoint(value.start, `${path}.start`);
      validatePoint(value.end, `${path}.end`);
      validateStroke(value.stroke, `${path}.stroke`);
      return;
    case "vector-path":
      validateVectorSubpaths(value.subpaths, `${path}.subpaths`);
      validateAppearance(value.appearance, `${path}.appearance`);
      return;
    case "text":
      assertString(value.text, `${path}.text`);
      validateTextStyle(value.style, `${path}.style`);
      assertOneOf(value.widthMode, ["auto", "fixed"], `${path}.widthMode`);
      if (value.fixedWidth !== null) {
        assertFiniteNumber(value.fixedWidth, `${path}.fixedWidth`);
      }
      return;
    case "image":
      assertString(value.sourceId, `${path}.sourceId`);
      validateSize(value.size, `${path}.size`);
      assertOneOf(value.fitting, ["contain", "cover"], `${path}.fitting`);
      validatePoint(value.cropSourceOffset, `${path}.cropSourceOffset`);
      validateStroke(value.stroke, `${path}.stroke`);
      validateShadow(value.shadow, `${path}.shadow`);
      return;
    case "boolean":
      assertOneOf(
        value.operation,
        ["union", "subtract", "intersect", "exclude"],
        `${path}.operation`,
      );
      assertArray(value.operandLayerIds, `${path}.operandLayerIds`);
      for (let index = 0; index < value.operandLayerIds.length; index += 1) {
        assertString(
          value.operandLayerIds[index],
          `${path}.operandLayerIds[${index}]`,
        );
      }
      validateAppearance(value.appearance, `${path}.appearance`);
      return;
    case "mask-group":
      assertString(value.boundaryLayerId, `${path}.boundaryLayerId`);
      assertArray(value.contentLayerIds, `${path}.contentLayerIds`);
      for (let index = 0; index < value.contentLayerIds.length; index += 1) {
        assertString(value.contentLayerIds[index], `${path}.contentLayerIds[${index}]`);
      }
      return;
    case "component-instance":
      if (value.sizeOverride !== undefined && !validInstanceSizeOverride(value.sizeOverride)) {
        throw new TypeError(`${path}.sizeOverride must have a width or height of at least 1`);
      }
      assertRecord(value.component, `${path}.component`);
      assertOneOf(
        value.component.kind,
        ["definition", "variant-member"],
        `${path}.component.kind`,
      );
      if (value.component.kind === "definition") {
        assertString(
          value.component.definitionId,
          `${path}.component.definitionId`,
        );
      } else {
        assertString(value.component.familyId, `${path}.component.familyId`);
        assertString(value.component.memberId, `${path}.component.memberId`);
      }
      assertArray(value.overrides, `${path}.overrides`);
      for (let index = 0; index < value.overrides.length; index += 1) {
        const overridePath = `${path}.overrides[${index}]`;
        const override = value.overrides[index];
        assertRecord(override, overridePath);
        assertString(override.descendantId, `${overridePath}.descendantId`);
        assertOneOf(
          override.property,
          ["text", "solid-fill", "image-source", "visibility"],
          `${overridePath}.property`,
        );
        if (override.property === "text") {
          assertString(override.value, `${overridePath}.value`);
        } else if (override.property === "solid-fill") {
          validateColor(override.value, `${overridePath}.value`);
        } else if (override.property === "image-source") {
          assertString(override.value, `${overridePath}.value`);
        } else {
          assertBoolean(override.value, `${overridePath}.value`);
        }
      }
      return;
  }
}

function validatePage(value: unknown, path: string): void {
  assertRecord(value, path);
  assertLayerCompatibility(value);
  assertString(value.pageId, `${path}.pageId`);
  assertString(value.name, `${path}.name`);
  assertArray(value.guides, `${path}.guides`);

  for (let index = 0; index < value.guides.length; index += 1) {
    const guidePath = `${path}.guides[${index}]`;
    const guide = value.guides[index];
    assertRecord(guide, guidePath);
    assertString(guide.guideId, `${guidePath}.guideId`);
    assertOneOf(
      guide.orientation,
      ["horizontal", "vertical"],
      `${guidePath}.orientation`,
    );
    assertFiniteNumber(guide.coordinate, `${guidePath}.coordinate`);
  }
}

function validatePrototypeAnimation(value: unknown, path: string): void {
  assertRecord(value, path);
  assertOneOf(
    value.kind,
    ["instant", "dissolve", "slide-left", "slide-right", "smart-animate"],
    `${path}.kind`,
  );
  if (value.kind !== "instant") {
    assertFiniteNumber(value.durationMs, `${path}.durationMs`);
    assertOneOf(value.easing, ["linear", "ease-in-out"], `${path}.easing`);
  }
}

function validateOptionalOverlayAnimation(
  value: unknown,
  path: string,
): void {
  assertRecord(value, path);
  assertOneOf(value.kind, ["instant", "dissolve"], `${path}.kind`);
  if ("durationMs" in value) {
    assertFiniteNumber(value.durationMs, `${path}.durationMs`);
  }
  if ("easing" in value) {
    assertOneOf(value.easing, ["linear", "ease-in-out"], `${path}.easing`);
  }
}

function validatePrototypeAction(value: unknown, path: string): void {
  assertRecord(value, path);
  assertOneOf(
    value.kind,
    ["navigate-to", "back", "open-overlay", "close-overlay", "change-variant"],
    `${path}.kind`,
  );

  switch (value.kind) {
    case "navigate-to":
      assertString(value.destinationFrameId, `${path}.destinationFrameId`);
      validatePrototypeAnimation(value.animation, `${path}.animation`);
      return;
    case "back":
      validatePrototypeAnimation(value.animation, `${path}.animation`);
      return;
    case "open-overlay":
      assertString(value.destinationFrameId, `${path}.destinationFrameId`);
      assertRecord(value.position, `${path}.position`);
      assertOneOf(
        value.position.kind,
        ["centered", "explicit"],
        `${path}.position.kind`,
      );
      if (value.position.kind === "explicit") {
        assertFiniteNumber(value.position.x, `${path}.position.x`);
        assertFiniteNumber(value.position.y, `${path}.position.y`);
      }
      assertFiniteNumber(value.dimmingPercent, `${path}.dimmingPercent`);
      if (value.dimmingPercent < 0 || value.dimmingPercent > 100) {
        invalid(`${path}.dimmingPercent`, "a value from 0 to 100");
      }
      assertBoolean(
        value.closeOnOutsideClick,
        `${path}.closeOnOutsideClick`,
      );
      validateOptionalOverlayAnimation(value.animation, `${path}.animation`);
      return;
    case "close-overlay":
      validateOptionalOverlayAnimation(value.animation, `${path}.animation`);
      return;
    case "change-variant":
      assertString(value.memberId, `${path}.memberId`);
      return;
  }
}

function validateCompositionShape(value: unknown): asserts value is DesignCompositionSnapshot {
  assertRecord(value, "design");
  assertLayerCompatibility(value);
  assertArray(value.pages, "design.pages");
  if (value.pages.length < 1 || value.pages.length > resourceBudgets.maxDocumentPages) {
    invalid("design.pages", `an array containing between 1 and ${resourceBudgets.maxDocumentPages} pages`);
  }
  for (let index = 0; index < value.pages.length; index += 1) {
    validatePage(value.pages[index], `design.pages[${index}]`);
  }

  assertRecord(value.layers, "design.layers");
  for (const [key, layer] of Object.entries(value.layers)) {
    validateLayer(layer, `design.layers[${key}]`);
  }

  assertArray(value.imageSourceIds, "design.imageSourceIds");
  assertDocumentResourceBudget(value as unknown as DesignCompositionSnapshot);
  for (let index = 0; index < value.imageSourceIds.length; index += 1) {
    assertString(value.imageSourceIds[index], `design.imageSourceIds[${index}]`);
  }

  assertRecord(value.componentDefinitions, "design.componentDefinitions");
  for (const [key, definition] of Object.entries(value.componentDefinitions)) {
    const path = `design.componentDefinitions[${key}]`;
    assertRecord(definition, path);
    assertString(definition.definitionId, `${path}.definitionId`);
    assertString(definition.rootLayerId, `${path}.rootLayerId`);
  }

  assertRecord(value.variantFamilies, "design.variantFamilies");
  for (const [key, family] of Object.entries(value.variantFamilies)) {
    const path = `design.variantFamilies[${key}]`;
    assertRecord(family, path);
    assertString(family.familyId, `${path}.familyId`);
    assertString(family.name, `${path}.name`);
    assertString(family.propertyName, `${path}.propertyName`);
    assertRecord(family.memberValues, `${path}.memberValues`);
    for (const [memberId, memberValue] of Object.entries(family.memberValues)) {
      assertString(memberId, `${path}.memberValues member identity`);
      assertString(memberValue, `${path}.memberValues[${memberId}]`);
    }
    assertRecord(
      family.definitionIdsByMemberId,
      `${path}.definitionIdsByMemberId`,
    );
    for (const [memberId, definitionId] of Object.entries(
      family.definitionIdsByMemberId,
    )) {
      assertString(
        memberId,
        `${path}.definitionIdsByMemberId member identity`,
      );
      assertString(
        definitionId,
        `${path}.definitionIdsByMemberId[${memberId}]`,
      );
    }
    assertString(family.defaultMemberId, `${path}.defaultMemberId`);
  }

  assertRecord(value.prototype, "design.prototype");
  if (value.prototype.startFrameId !== null) {
    assertString(value.prototype.startFrameId, "design.prototype.startFrameId");
  }
  assertRecord(value.prototype.interactions, "design.prototype.interactions");
  for (const [key, interaction] of Object.entries(
    value.prototype.interactions,
  )) {
    const path = `design.prototype.interactions[${key}]`;
    assertRecord(interaction, path);
    assertString(interaction.interactionId, `${path}.interactionId`);
    assertString(interaction.sourceLayerId, `${path}.sourceLayerId`);
    if (interaction.trigger !== undefined) {
      assertOneOf(interaction.trigger, ["click"], `${path}.trigger`);
    }
    validatePrototypeAction(interaction.action, `${path}.action`);
  }

  validateCompositionRelationships(value as unknown as DesignCompositionSnapshot);
}

function validateCompositionRelationships(
  design: DesignCompositionSnapshot,
): void {
  const pageIds = new Set<string>();
  const pagesById = new Map<string, AuthoredDesignPageRecord>();

  for (const page of design.pages) {
    if (pageIds.has(page.pageId)) {
      invalid(`design.pages.${page.pageId}`, "a unique page identity");
    }
    pageIds.add(page.pageId);
    pagesById.set(page.pageId, page);

    const guideIds = new Set<string>();
    for (const guide of page.guides) {
      if (guideIds.has(guide.guideId)) {
        invalid(
          `design.pages.${page.pageId}.guides`,
          "unique guide identities",
        );
      }
      guideIds.add(guide.guideId);
    }
  }

  const layersById = new Map<
    AuthoredDesignLayerIdentity,
    AuthoredDesignLayerRecord
  >();
  for (const [key, layer] of Object.entries(design.layers)) {
    if (layer.layerId !== key) {
      invalid(`design.layers[${key}].layerId`, "to match its record key");
    }
    if (layersById.has(layer.layerId)) {
      invalid(`design.layers[${key}].layerId`, "a unique layer identity");
    }
    if (!pageIds.has(layer.pageId)) {
      invalid(`design.layers[${key}].pageId`, "an existing page identity");
    }
    layersById.set(layer.layerId, layer);
  }

  const siblingOrders = new Map<string, Set<number>>();
  for (const layer of layersById.values()) {
    if (layer.parentLayerId !== null) {
      const parent = layersById.get(layer.parentLayerId);
      if (parent === undefined) {
        invalid(
          `design.layers.${layer.layerId}.parentLayerId`,
          "an existing layer identity",
        );
      }
      if (parent.pageId !== layer.pageId) {
        invalid(
          `design.layers.${layer.layerId}.parentLayerId`,
          "a parent on the same page",
        );
      }
      if (
        parent.kind !== "frame" &&
        parent.kind !== "group" &&
        parent.kind !== "component-definition" &&
        parent.kind !== "mask-group" &&
        parent.kind !== "boolean"
      ) {
        invalid(
          `design.layers.${layer.layerId}.parentLayerId`,
          "a container layer identity",
        );
      }
      if (parent.kind === "boolean" && !parent.operandLayerIds.includes(layer.layerId)) {
        invalid(
          `design.layers.${layer.layerId}.parentLayerId`,
          "a Boolean container that lists this layer as an operand",
        );
      }
    }

    const siblingKey = `${layer.pageId}\u0000${layer.parentLayerId ?? ""}`;
    const orders = siblingOrders.get(siblingKey) ?? new Set<number>();
    if (orders.has(layer.siblingOrder)) {
      invalid(
        `design.layers.${layer.layerId}.siblingOrder`,
        "a unique order among its siblings",
      );
    }
    orders.add(layer.siblingOrder);
    siblingOrders.set(siblingKey, orders);
  }

  for (const layer of layersById.values()) {
    const seen = new Set<AuthoredDesignLayerIdentity>();
    let current: AuthoredDesignLayerRecord | undefined = layer;
    while (current !== undefined) {
      if (seen.has(current.layerId)) {
        invalid(`design.layers.${layer.layerId}`, "an acyclic hierarchy");
      }
      seen.add(current.layerId);
      current =
        current.parentLayerId === null
          ? undefined
          : layersById.get(current.parentLayerId);
    }
  }

  const sourceIds = new Set<string>();
  for (const sourceId of design.imageSourceIds) {
    if (sourceIds.has(sourceId)) {
      invalid("design.imageSourceIds", "unique image source identities");
    }
    sourceIds.add(sourceId);
  }

  for (const layer of layersById.values()) {
    if (layer.kind === "image" && !sourceIds.has(layer.sourceId)) {
      invalid(
        `design.layers.${layer.layerId}.sourceId`,
        "an identity present in imageSourceIds",
      );
    }

    if (layer.kind === "boolean") {
      const operandIds = new Set<AuthoredDesignLayerIdentity>();
      for (const operandId of layer.operandLayerIds) {
        if (operandIds.has(operandId) || operandId === layer.layerId) {
          invalid(
            `design.layers.${layer.layerId}.operandLayerIds`,
            "distinct operand identities",
          );
        }
        operandIds.add(operandId);
        const operand = layersById.get(operandId);
        if (operand === undefined) {
          invalid(
            `design.layers.${layer.layerId}.operandLayerIds`,
            "existing layer identities",
          );
        }
        if (
          operand.pageId !== layer.pageId ||
          (operand.parentLayerId !== layer.layerId &&
            operand.parentLayerId !== layer.parentLayerId) ||
          (operand.kind !== "rectangle" &&
            operand.kind !== "ellipse" &&
            operand.kind !== "polygon" &&
            operand.kind !== "line" &&
            operand.kind !== "boolean" &&
            operand.kind !== "vector-path")
        ) {
          invalid(
            `design.layers.${layer.layerId}.operandLayerIds`,
            "closed shape or stroked line operands within the Boolean object or among the same-page siblings",
          );
        }
        if (
          operand.kind === "vector-path" &&
          operand.subpaths.some((subpath) => !subpath.closed && !isStraightOpenSubpath(subpath))
        ) {
          invalid(
            `design.layers.${layer.layerId}.operandLayerIds`,
            "closed vector paths or straight open stroke operands",
          );
        }
      }
    }

    if (layer.kind === "mask-group") {
      const boundary = layersById.get(layer.boundaryLayerId);
      if (
        boundary === undefined ||
        boundary.pageId !== layer.pageId ||
        (boundary.kind !== "rectangle" &&
          boundary.kind !== "ellipse" &&
          boundary.kind !== "polygon" &&
          boundary.kind !== "vector-path")
      ) {
        invalid(
          `design.layers.${layer.layerId}.boundaryLayerId`,
          "an existing closed shape on the same page",
        );
      }
      if (
        boundary.kind === "vector-path" &&
        boundary.subpaths.some((subpath) => !subpath.closed)
      ) {
        invalid(
          `design.layers.${layer.layerId}.boundaryLayerId`,
          "a vector path with closed subpaths",
        );
      }

      const contentIds = new Set<AuthoredDesignLayerIdentity>();
      for (const contentId of layer.contentLayerIds) {
        if (
          contentIds.has(contentId) ||
          contentId === layer.layerId ||
          contentId === layer.boundaryLayerId
        ) {
          invalid(
            `design.layers.${layer.layerId}.contentLayerIds`,
            "distinct content identities separate from the mask and boundary",
          );
        }
        contentIds.add(contentId);
        const content = layersById.get(contentId);
        if (content === undefined || content.pageId !== layer.pageId) {
          invalid(
            `design.layers.${layer.layerId}.contentLayerIds`,
            "existing layers on the same page",
          );
        }
      }
    }
  }

  const definitionsById = new Map<string, ComponentDefinitionRecord>();
  const definitionRoots = new Set<AuthoredDesignLayerIdentity>();
  for (const [key, definition] of Object.entries(design.componentDefinitions)) {
    if (definition.definitionId !== key) {
      invalid(
        `design.componentDefinitions[${key}].definitionId`,
        "to match its record key",
      );
    }
    if (definitionsById.has(definition.definitionId)) {
      invalid(
        `design.componentDefinitions[${key}].definitionId`,
        "a unique definition identity",
      );
    }
    const root = layersById.get(definition.rootLayerId);
    if (
      root === undefined ||
      root.kind !== "component-definition" ||
      root.definitionId !== definition.definitionId ||
      root.parentLayerId !== null
    ) {
      invalid(
        `design.componentDefinitions[${key}].rootLayerId`,
        "a matching top-level component-definition layer",
      );
    }
    if (definitionRoots.has(definition.rootLayerId)) {
      invalid(
        `design.componentDefinitions[${key}].rootLayerId`,
        "a unique component root",
      );
    }
    definitionRoots.add(definition.rootLayerId);
    definitionsById.set(definition.definitionId, definition);
  }

  for (const layer of layersById.values()) {
    if (
      layer.kind === "component-definition" &&
      definitionsById.get(layer.definitionId)?.rootLayerId !== layer.layerId
    ) {
      invalid(
        `design.layers.${layer.layerId}.definitionId`,
        "a matching component definition record",
      );
    }
  }

  const familiesById = new Map<string, ComponentVariantFamilyRecord>();
  for (const [key, family] of Object.entries(design.variantFamilies)) {
    if (family.familyId !== key) {
      invalid(`design.variantFamilies[${key}].familyId`, "to match its record key");
    }
    if (familiesById.has(family.familyId)) {
      invalid(`design.variantFamilies[${key}].familyId`, "a unique family identity");
    }
    if (!Object.prototype.hasOwnProperty.call(
      family.memberValues,
      family.defaultMemberId,
    )) {
      invalid(
        `design.variantFamilies[${key}].defaultMemberId`,
        "a member identity in memberValues",
      );
    }
    for (const memberId of Object.keys(family.memberValues)) {
      const definitionId = family.definitionIdsByMemberId[memberId];
      if (
        definitionId === undefined ||
        !definitionsById.has(definitionId)
      ) {
        invalid(
          `design.variantFamilies[${key}].definitionIdsByMemberId.${memberId}`,
          "an existing component definition for every family member",
        );
      }
    }
    for (const memberId of Object.keys(family.definitionIdsByMemberId)) {
      if (!Object.prototype.hasOwnProperty.call(family.memberValues, memberId)) {
        invalid(
          `design.variantFamilies[${key}].definitionIdsByMemberId.${memberId}`,
          "a member identity in memberValues",
        );
      }
    }
    familiesById.set(family.familyId, family);
  }

  const logicalDescendantsByDefinition = new Map<string, Set<string>>();
  for (const definition of definitionsById.values()) {
    const descendants = new Set<string>();
    for (const candidate of layersById.values()) {
      if (candidate.layerId === definition.rootLayerId) {
        continue;
      }

      let current: AuthoredDesignLayerRecord | undefined = candidate;
      let belongsToDefinition = false;
      while (current !== undefined) {
        if (current.layerId === definition.rootLayerId) {
          belongsToDefinition = true;
          break;
        }
        current =
          current.parentLayerId === null
            ? undefined
            : layersById.get(current.parentLayerId);
      }

      if (!belongsToDefinition) {
        continue;
      }
      if (candidate.logicalDescendantId === undefined) {
        invalid(
          `design.layers.${candidate.layerId}.logicalDescendantId`,
          "a stable identity for a component descendant",
        );
      }
      if (descendants.has(candidate.logicalDescendantId)) {
        invalid(
          `design.componentDefinitions.${definition.definitionId}`,
          "unique logical descendant identities",
        );
      }
      descendants.add(candidate.logicalDescendantId);
    }
    logicalDescendantsByDefinition.set(definition.definitionId, descendants);
  }

  for (const layer of layersById.values()) {
    if (layer.kind !== "component-instance") {
      continue;
    }

    let descendants: Set<string>;
    if (layer.component.kind === "definition") {
      if (!definitionsById.has(layer.component.definitionId)) {
        invalid(
          `design.layers.${layer.layerId}.component.definitionId`,
          "an existing component definition identity",
        );
      }
      descendants =
        logicalDescendantsByDefinition.get(layer.component.definitionId) ??
        new Set<string>();
    } else {
      const family = familiesById.get(layer.component.familyId);
      if (
        family === undefined ||
        !Object.prototype.hasOwnProperty.call(
          family.memberValues,
          layer.component.memberId,
        )
      ) {
        invalid(
          `design.layers.${layer.layerId}.component`,
          "an existing variant family and one of its members",
        );
      }
      const definitionId = family.definitionIdsByMemberId[
        layer.component.memberId
      ];
      if (definitionId === undefined || !definitionsById.has(definitionId)) {
        invalid(
          `design.layers.${layer.layerId}.component.memberId`,
          "a variant member mapped to an existing component definition",
        );
      }
      descendants =
        logicalDescendantsByDefinition.get(definitionId) ?? new Set<string>();
    }

    const overriddenProperties = new Set<string>();
    for (const override of layer.overrides) {
      if (!descendants.has(override.descendantId)) {
        invalid(
          `design.layers.${layer.layerId}.overrides`,
          "logical descendants of the referenced component definition",
        );
      }
      const propertyKey = `${override.descendantId}\u0000${override.property}`;
      if (overriddenProperties.has(propertyKey)) {
        invalid(
          `design.layers.${layer.layerId}.overrides`,
          "at most one override for each descendant property",
        );
      }
      overriddenProperties.add(propertyKey);
      if (
        override.property === "image-source" &&
        !sourceIds.has(override.value)
      ) {
        invalid(
          `design.layers.${layer.layerId}.overrides`,
          "image-source identities present in imageSourceIds",
        );
      }
    }
  }

  const interactionIds = new Set<string>();
  for (const [key, interaction] of Object.entries(
    design.prototype.interactions,
  )) {
    if (interaction.interactionId !== key || interactionIds.has(key)) {
      invalid(
        `design.prototype.interactions[${key}].interactionId`,
        "to match a unique interaction record key",
      );
    }
    interactionIds.add(key);

    if (!layersById.has(interaction.sourceLayerId)) {
      invalid(
        `design.prototype.interactions[${key}].sourceLayerId`,
        "an existing layer identity",
      );
    }

    const action = interaction.action;
    if (action.kind === "navigate-to" || action.kind === "open-overlay") {
      const destination = layersById.get(action.destinationFrameId);
      if (
        destination === undefined ||
        destination.kind !== "frame" ||
        !isCanvasScreen(design, destination)
      ) {
        invalid(
          `design.prototype.interactions[${key}].action.destinationFrameId`,
          "an existing top-level frame identity",
        );
      }
    } else if (action.kind === "change-variant") {
      const source = layersById.get(interaction.sourceLayerId);
      const family =
        source?.kind === "component-instance" &&
        source.component.kind === "variant-member"
          ? familiesById.get(source.component.familyId)
          : undefined;
      if (
        family === undefined ||
        !Object.prototype.hasOwnProperty.call(
          family.memberValues,
          action.memberId,
        )
      ) {
        invalid(
          `design.prototype.interactions[${key}].action.memberId`,
          "a member identity in the source instance’s variant family",
        );
      }
    }
  }

  if (design.prototype.startFrameId !== null) {
    const startFrame = layersById.get(design.prototype.startFrameId);
    if (
      startFrame === undefined ||
      startFrame.kind !== "frame" ||
      !isCanvasScreen(design, startFrame)
    ) {
      invalid(
        "design.prototype.startFrameId",
        "an existing top-level frame identity",
      );
    }
  }
}

function assertIntent(intent: DocumentLoadIntent): void {
  assertString(intent.attemptId, "loadIntent.attemptId");
  if (intent.attemptId.length === 0) {
    invalid("loadIntent.attemptId", "a non-empty attempt identity");
  }

  if (intent.kind === "open") {
    assertString(intent.documentId, "loadIntent.documentId");
    return;
  }

  if (intent.kind === "reload") {
    assertString(intent.documentId, "loadIntent.documentId");
    assertString(intent.revisionId, "loadIntent.revisionId");
    return;
  }

  invalid("loadIntent.kind", "open or reload");
}

function assertSavedDocumentResponse(
  value: unknown,
  intent: DocumentLoadIntent,
): asserts value is SavedDocumentTransportResponse {
  assertIntent(intent);
  assertRecord(value, "savedDocumentResponse");
  assertString(value.documentId, "savedDocumentResponse.documentId");
  assertString(value.name, "savedDocumentResponse.name");
  assertString(value.revisionId, "savedDocumentResponse.revisionId");
  assertRecord(value.design, "savedDocumentResponse.design");
  validateCompositionShape(value.design);

  if (value.documentId !== intent.documentId) {
    invalid("savedDocumentResponse.documentId", "the requested document identity");
  }
  if (intent.kind === "reload" && value.revisionId !== intent.revisionId) {
    invalid("savedDocumentResponse.revisionId", "the requested revision identity");
  }
}

function parseTransportResponse(value: unknown): SavedDocumentTransportResponse {
  assertRecord(value, "savedDocumentResponse");
  assertString(value.documentId, "savedDocumentResponse.documentId");
  assertString(value.name, "savedDocumentResponse.name");
  assertString(value.revisionId, "savedDocumentResponse.revisionId");
  assertRecord(value.design, "savedDocumentResponse.design");
  return value as unknown as SavedDocumentTransportResponse;
}

export class SavedDesignRevisionInterface {
  private readonly httpApiClient = new HttpApiClient();
  private readonly designDraft = new DesignDocumentDraft();
  private readonly editorContinuity = new EditorContinuity();
  private activeLoadIntent: DocumentLoadIntent | null = null;
  private requestSequence = 0;

  async readSelectedDocument(
    documentId: AuthoredDocumentIdentity,
    openIntent: OpenDocumentIntent,
  ): Promise<SavedDocumentTransportResponse> {
    //
    assertIntent(openIntent);
    if (openIntent.kind !== "open" || openIntent.documentId !== documentId) {
      throw new TypeError("The open intent must identify the requested document.");
    }

    this.activeLoadIntent = openIntent;
    const requestSequence = ++this.requestSequence;
    this.assertApiConfigured();

    const response = await this.httpApiClient.request<unknown>({
      method: "GET",
      path: selectedDocumentRoutePath,
      pathParams: { document_id: documentId },
    });
    const savedDocument = parseTransportResponse(response.body);

    if (!this.isCurrentAttempt(openIntent, requestSequence)) {
      throw new StaleSavedDocumentReadError();
    }

    if (!this.installAuthorizedDocument(savedDocument, openIntent)) {
      throw new StaleSavedDocumentReadError();
    }

    return savedDocument;
  }

  async readCurrentSavedDocument(
    documentId: AuthoredDocumentIdentity,
  ): Promise<SavedDocumentTransportResponse> {
    this.assertApiConfigured();

    const response = await this.httpApiClient.request<unknown>({
      method: "GET",
      path: selectedDocumentRoutePath,
      pathParams: { document_id: documentId },
    });
    const savedDocument = parseTransportResponse(response.body);
    const inspectionIntent: OpenDocumentIntent = {
      kind: "open",
      documentId,
      attemptId: "current-revision-inspection",
    };

    return this.validateLoadResult(savedDocument, inspectionIntent);
  }

  async readSavedRevision(
    documentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
    reloadIntent: SavedRevisionReloadIntent,
  ): Promise<SavedDocumentTransportResponse> {
    //
    assertIntent(reloadIntent);
    if (
      reloadIntent.kind !== "reload" ||
      reloadIntent.documentId !== documentId ||
      reloadIntent.revisionId !== revisionId
    ) {
      throw new TypeError("The reload intent must retain the requested document and revision.");
    }
    if (this.activeLoadIntent !== reloadIntent) {
      throw new StaleSavedDocumentReadError();
    }

    const requestSequence = ++this.requestSequence;
    this.assertApiConfigured();

    const response = await this.httpApiClient.request<unknown>({
      method: "GET",
      path: savedRevisionRoutePath,
      pathParams: {
        document_id: documentId,
        revision_id: revisionId,
      },
    });
    const savedDocument = parseTransportResponse(response.body);

    if (!this.isCurrentAttempt(reloadIntent, requestSequence)) {
      throw new StaleSavedDocumentReadError();
    }

    if (!this.installAuthorizedDocument(savedDocument, reloadIntent)) {
      throw new StaleSavedDocumentReadError();
    }

    return savedDocument;
  }

  validateLoadResult(
    result: SavedDocumentTransportResponse,
    intent: DocumentLoadIntent,
  ): SavedDocumentTransportResponse {
    //
    const candidate: unknown = result;
    assertSavedDocumentResponse(candidate, intent);
    return candidate;
  }

  installAuthorizedDocument(
    result: SavedDocumentTransportResponse,
    intent: DocumentLoadIntent,
  ): boolean {
    //
    if (this.activeLoadIntent !== intent) {
      return false;
    }
    if (result.documentId !== intent.documentId) {
      return false;
    }
    if (intent.kind === "reload" && result.revisionId !== intent.revisionId) {
      return false;
    }

    if (intent.kind === "reload") {
      const currentDraft =
        useDesignStore.getState().getOpenDesignDraftProjection();
      if (currentDraft === null || currentDraft.documentId !== intent.documentId) {
        return false;
      }
    }

    const validatedResult = this.validateLoadResult(result, intent);

    if (intent.kind === "open") {
      this.designDraft.installLoadedDocument(validatedResult);
    } else {
      this.designDraft.installReloadedRevision(validatedResult, {
        documentId: intent.documentId,
        revisionId: intent.revisionId,
      });
    }

    this.editorContinuity.initializeOpenedDocument(validatedResult.design);

    if (intent.kind === "open") {
      //TODO: related to component flow id(s) (ABReqId45, ABReqId83, ABReqId87, ABReqId275): ApplicationShellPassage.selectWorkspace is scoped inside the React component and is not available as a callable integration API here.
    }

    return true;
  }

  retainReloadIntent(
    documentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
  ): SavedRevisionReloadIntent {
    //
    const intent: SavedRevisionReloadIntent = {
      kind: "reload",
      documentId,
      revisionId,
      attemptId: globalThis.crypto.randomUUID(),
    };
    this.activeLoadIntent = intent;
    this.requestSequence += 1;
    return intent;
  }

  cancelReloadIntent(intent: SavedRevisionReloadIntent): void {
    //
    if (this.activeLoadIntent === intent) {
      this.activeLoadIntent = null;
      this.requestSequence += 1;
    }
  }

  private assertApiConfigured(): void {
    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      throw new Error(
        "The frontend HTTP API is missing or invalid; no saved-design request was sent.",
      );
    }
  }

  private isCurrentAttempt(
    intent: DocumentLoadIntent,
    requestSequence: number,
  ): boolean {
    return (
      this.activeLoadIntent === intent &&
      this.requestSequence === requestSequence
    );
  }
}

//

