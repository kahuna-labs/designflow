import { assertLayerCompatibility } from "../../../../packages/design-core/scene/layer-compatibility-validation.js";
import { validInstanceSizeOverride, validLogicalDimensions } from "../../../../packages/design-core/geometry/logical-dimensions.js";
import { isCanvasScreen } from "../../../../packages/design-core/scene/canvas-sections.js";
import { randomUUID } from "node:crypto";
import { assertDocumentResourceBudget, resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";
import { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import { BackendSourceFileStorage } from "../storage/backend-source-file-storage.js";
import { SQLiteDatastore } from "../db/sqlite-datastore.js";
import { SqliteTransactionScope } from "../db/sqlite-transaction-scope.js";
import type {
  CreatedDocumentTransportResponse,
  CreateDocumentTransportRequest,
  RenameDocumentTransportRequest,
  SaveDesignTransportRequest,
  SaveDesignTransportResponse,
} from "../contracts/transportSchemas.js";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  LogicalComponentDescendantIdentity,
  OwnedResourceOperationDecision,
  SavedRevisionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type {
  AuthoredComponentDefinitionLayer,
  AuthoredDesignLayerRecord,
  AuthoredFrameLayer,
  AuthoredPrototypeInteraction,
  ComponentDefinitionRecord,
  ComponentInstanceOverride,
  ComponentVariantFamilyRecord,
  DesignCompositionSnapshot,
  FrameLayoutConfiguration,
  ImmutableSavedDesignRevisionRecord,
  PersonalEditableDesignDocumentAggregate,
  PrototypeAction,
  PrototypeAnimation,
} from "../domain/designModels.js";

class DocumentOperationError extends Error {
  public constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DocumentOperationError";
  }
}

function operationError(
  statusCode: number,
  code: string,
  message: string,
): never {
  throw new DocumentOperationError(statusCode, code, message);
}

function invalidInput(path: string, reason: string): never {
  return operationError(400, "invalid_request", `${path}: ${reason}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertRecord(
  value: unknown,
  path: string,
): asserts value is Record<string, unknown> {
  if (!isRecord(value)) {
    invalidInput(path, "must be an object");
  }
}

function assertString(
  value: unknown,
  path: string,
): asserts value is string {
  if (typeof value !== "string") {
    invalidInput(path, "must be a string");
  }
}

function assertIdentity(value: unknown, path: string): asserts value is string {
  assertString(value, path);
  if (value.length === 0) {
    invalidInput(path, "must not be empty");
  }
}

function assertFiniteNumber(
  value: unknown,
  path: string,
): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    invalidInput(path, "must be a finite number");
  }
}

function assertChoice(
  value: unknown,
  choices: readonly string[],
  path: string,
): asserts value is string {
  if (typeof value !== "string" || !choices.some((choice) => choice === value)) {
    invalidInput(path, "has an unsupported value");
  }
}

function assertFiniteTreeNumbers(
  value: unknown,
  path: string,
  visited = new Set<object>(),
): void {
  if (typeof value === "number") {
    assertFiniteNumber(value, path);
    return;
  }

  if (typeof value !== "object" || value === null || visited.has(value)) {
    return;
  }

  visited.add(value);

  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      assertFiniteTreeNumbers(entry, `${path}[${index}]`, visited),
    );
    return;
  }

  for (const [key, entry] of Object.entries(value)) {
    assertFiniteTreeNumbers(entry, `${path}.${key}`, visited);
  }
}

function assertTextStyle(style: unknown, path: string): void {
  assertRecord(style, `${path}`);
  assertChoice(
    style.family,
    ["sans-serif", "serif", "monospace"],
    `${path}.family`,
  );
  for (const key of ["fontFamily", "fontStyleName", "fontPostScriptName"] as const) {
    if (style[key] !== undefined) assertString(style[key], `${path}.${key}`);
  }
  if (style.fontWeight !== undefined) assertFiniteNumber(style.fontWeight, `${path}.fontWeight`);
  if (style.lineHeight !== undefined) {
    assertRecord(style.lineHeight, `${path}.lineHeight`);
    assertChoice(style.lineHeight.unit, ["auto", "percent", "px"], `${path}.lineHeight.unit`);
    if (style.lineHeight.unit !== "auto") {
      assertFiniteNumber(style.lineHeight.value, `${path}.lineHeight.value`);
      if (style.lineHeight.value <= 0) invalidInput(`${path}.lineHeight.value`, "must be positive");
    }
  }
  if (style.paragraphSpacing !== undefined) assertFiniteNumber(style.paragraphSpacing, `${path}.paragraphSpacing`);
  if (style.decoration !== undefined) assertChoice(style.decoration, ["none", "underline", "line-through"], `${path}.decoration`);
  if (style.verticalAlignment !== undefined) assertChoice(style.verticalAlignment, ["top", "center", "bottom"], `${path}.verticalAlignment`);
  for (const [key, settings] of [["fontAxes", style.fontAxes], ["fontFeatures", style.fontFeatures]] as const) {
    if (settings === undefined) continue;
    assertRecord(settings, `${path}.${key}`);
    for (const [tag, value] of Object.entries(settings)) {
      if (!/^[A-Za-z0-9 ]{4}$/u.test(tag) || (key === "fontAxes" ? typeof value !== "number" || !Number.isFinite(value) : typeof value !== "boolean")) {
        invalidInput(`${path}.${key}`, "contains an invalid OpenType setting");
      }
    }
  }
  assertChoice(style.weight, ["regular", "bold"], `${path}.weight`);
  if (typeof style.italic !== "boolean") {
    invalidInput(`${path}.italic`, "must be a boolean");
  }
  assertFiniteNumber(style.fontSize, `${path}.fontSize`);
  assertFiniteNumber(
    style.lineHeightPercent,
    `${path}.lineHeightPercent`,
  );
  assertFiniteNumber(
    style.letterSpacing,
    `${path}.letterSpacing`,
  );
  assertChoice(
    style.horizontalAlignment,
    ["left", "center", "right", "justify"],
    `${path}.horizontalAlignment`,
  );
  assertRecord(style.color, `${path}.color`);
  assertFiniteNumber(style.color.red, `${path}.color.red`);
  assertFiniteNumber(style.color.green, `${path}.color.green`);
  assertFiniteNumber(style.color.blue, `${path}.color.blue`);
  assertFiniteNumber(style.color.alpha, `${path}.color.alpha`);
}

function assertDesignPoint(value: unknown, path: string): void {
  assertRecord(value, path);
  assertFiniteNumber(value.x, `${path}.x`);
  assertFiniteNumber(value.y, `${path}.y`);
}

function assertDesignSize(value: unknown, path: string): void {
  assertRecord(value, path);
  assertFiniteNumber(value.width, `${path}.width`);
  assertFiniteNumber(value.height, `${path}.height`);
  if (!validLogicalDimensions({ width: value.width, height: value.height })) invalidInput(path, "must have nonnegative logical dimensions");
}

function assertPaintEnabled(value: Record<string, unknown>, path: string): void {
  if (value.enabled !== undefined && typeof value.enabled !== "boolean") {
    invalidInput(`${path}.enabled`, "must be a boolean");
  }
}

function assertLayerStroke(value: unknown, path: string): void {
  assertRecord(value, path);
  assertLayerCompatibility(value);
  assertPaintEnabled(value, path);
  assertRecord(value.color, `${path}.color`);
  assertFiniteNumber(value.color.red, `${path}.color.red`);
  assertFiniteNumber(value.color.green, `${path}.color.green`);
  assertFiniteNumber(value.color.blue, `${path}.color.blue`);
  assertFiniteNumber(value.color.alpha, `${path}.color.alpha`);
  assertFiniteNumber(value.width, `${path}.width`);

  if (value.dash !== null) {
    assertRecord(value.dash, `${path}.dash`);
    assertFiniteNumber(value.dash.dashLength, `${path}.dash.dashLength`);
    assertFiniteNumber(value.dash.gapLength, `${path}.dash.gapLength`);
  }
}

function assertLayerFill(value: unknown, path: string): void {
  assertRecord(value, path);
  assertChoice(value.kind, ["solid", "linear-gradient"], `${path}.kind`);

  if (typeof value.enabled !== "boolean") {
    invalidInput(`${path}.enabled`, "must be a boolean");
  }

  if (value.kind === "solid") {
    assertRecord(value.color, `${path}.color`);
    assertFiniteNumber(value.color.red, `${path}.color.red`);
    assertFiniteNumber(value.color.green, `${path}.color.green`);
    assertFiniteNumber(value.color.blue, `${path}.color.blue`);
    assertFiniteNumber(value.color.alpha, `${path}.color.alpha`);
    return;
  }

  assertFiniteNumber(value.angleDegrees, `${path}.angleDegrees`);
  assertDesignPoint(value.start, `${path}.start`);
  assertDesignPoint(value.end, `${path}.end`);

  if (!Array.isArray(value.stops)) {
    invalidInput(`${path}.stops`, "must be an array");
  }

  value.stops.forEach((stop: unknown, index: number) => {
    const stopPath = `${path}.stops[${index}]`;
    assertRecord(stop, stopPath);
    assertFiniteNumber(stop.positionPercent, `${stopPath}.positionPercent`);
    assertRecord(stop.color, `${stopPath}.color`);
    assertFiniteNumber(stop.color.red, `${stopPath}.color.red`);
    assertFiniteNumber(stop.color.green, `${stopPath}.color.green`);
    assertFiniteNumber(stop.color.blue, `${stopPath}.color.blue`);
    assertFiniteNumber(stop.color.alpha, `${stopPath}.color.alpha`);
  });
}

function assertShapeAppearance(value: unknown, path: string): void {
  assertRecord(value, path);
  assertLayerCompatibility(value);

  if (value.fill !== null) {
    assertLayerFill(value.fill, `${path}.fill`);
  }

  if (value.stroke !== null) {
    assertLayerStroke(value.stroke, `${path}.stroke`);
  }

  if (value.shadow !== null) {
    assertRecord(value.shadow, `${path}.shadow`);
    assertPaintEnabled(value.shadow, `${path}.shadow`);
    assertFiniteNumber(value.shadow.offsetX, `${path}.shadow.offsetX`);
    assertFiniteNumber(value.shadow.offsetY, `${path}.shadow.offsetY`);
    assertFiniteNumber(value.shadow.blur, `${path}.shadow.blur`);
    assertRecord(value.shadow.color, `${path}.shadow.color`);
    assertFiniteNumber(value.shadow.color.red, `${path}.shadow.color.red`);
    assertFiniteNumber(value.shadow.color.green, `${path}.shadow.color.green`);
    assertFiniteNumber(value.shadow.color.blue, `${path}.shadow.color.blue`);
    assertFiniteNumber(value.shadow.color.alpha, `${path}.shadow.color.alpha`);
  }

  if (value.cornerRadius !== undefined) {
    assertFiniteNumber(value.cornerRadius, `${path}.cornerRadius`);
  }
}

function assertFrameLayout(
  layout: FrameLayoutConfiguration,
  path: string,
): void {
  assertRecord(layout, path);

  if (layout.kind === "free") {
    return;
  }

  if (layout.kind !== "auto") {
    invalidInput(`${path}.kind`, "has an unsupported value");
  }

  assertChoice(layout.direction, ["horizontal", "vertical"], `${path}.direction`);
  assertRecord(layout.padding, `${path}.padding`);
  assertFiniteNumber(layout.padding.top, `${path}.padding.top`);
  assertFiniteNumber(layout.padding.right, `${path}.padding.right`);
  assertFiniteNumber(layout.padding.bottom, `${path}.padding.bottom`);
  assertFiniteNumber(layout.padding.left, `${path}.padding.left`);
  assertFiniteNumber(layout.gap, `${path}.gap`);
  assertChoice(
    layout.mainAxisAlignment,
    ["start", "center", "end", "space-between"],
    `${path}.mainAxisAlignment`,
  );
  assertChoice(
    layout.crossAxisAlignment,
    ["start", "center", "end"],
    `${path}.crossAxisAlignment`,
  );
  assertChoice(
    layout.widthSizing,
    ["fixed", "hug", "fill"],
    `${path}.widthSizing`,
  );
  assertChoice(
    layout.heightSizing,
    ["fixed", "hug", "fill"],
    `${path}.heightSizing`,
  );
}

function assertResponsiveRules(value: unknown, path: string): void {
  assertRecord(value, path);

  if (value.constraints !== undefined) {
    assertRecord(value.constraints, `${path}.constraints`);
    assertChoice(
      value.constraints.horizontal,
      ["left", "right", "center", "stretch", "scale"],
      `${path}.constraints.horizontal`,
    );
    assertChoice(
      value.constraints.vertical,
      ["top", "bottom", "center", "stretch", "scale"],
      `${path}.constraints.vertical`,
    );
  }

  if (value.flowSizing !== undefined) {
    assertRecord(value.flowSizing, `${path}.flowSizing`);
    assertChoice(
      value.flowSizing.width,
      ["fixed", "hug", "fill"],
      `${path}.flowSizing.width`,
    );
    assertChoice(
      value.flowSizing.height,
      ["fixed", "hug", "fill"],
      `${path}.flowSizing.height`,
    );
  }
}

function assertPrototypeAnimation(
  animation: PrototypeAnimation,
  path: string,
): void {
  assertRecord(animation, path);

  if (animation.kind === "instant") {
    return;
  }

  assertChoice(
    animation.kind,
    ["dissolve", "slide-left", "slide-right", "smart-animate"],
    `${path}.kind`,
  );
  assertFiniteNumber(animation.durationMs, `${path}.durationMs`);
  assertChoice(animation.easing, ["linear", "ease-in-out"], `${path}.easing`);
}

function isFrameLayer(
  layer: AuthoredDesignLayerRecord,
): layer is AuthoredFrameLayer | AuthoredComponentDefinitionLayer {
  return layer.kind === "frame" || layer.kind === "component-definition";
}

function validateLayerBase(
  layer: AuthoredDesignLayerRecord,
  path: string,
): void {
  assertIdentity(layer.layerId, `${path}.layerId`);
  assertIdentity(layer.pageId, `${path}.pageId`);
  assertString(layer.name, `${path}.name`);

  if (layer.parentLayerId !== null) {
    assertIdentity(layer.parentLayerId, `${path}.parentLayerId`);
  }

  if (typeof layer.visible !== "boolean" || typeof layer.locked !== "boolean") {
    invalidInput(path, "visible and locked must be booleans");
  }

  assertFiniteNumber(layer.siblingOrder, `${path}.siblingOrder`);
  if (!Number.isInteger(layer.siblingOrder)) {
    invalidInput(`${path}.siblingOrder`, "must be an integer");
  }

  assertFiniteNumber(layer.opacityPercent, `${path}.opacityPercent`);
  assertFiniteNumber(layer.transform.x, `${path}.transform.x`);
  assertFiniteNumber(layer.transform.y, `${path}.transform.y`);
  assertFiniteNumber(
    layer.transform.rotationDegrees,
    `${path}.transform.rotationDegrees`,
  );

  if (layer.logicalDescendantId !== undefined) {
    assertIdentity(layer.logicalDescendantId, `${path}.logicalDescendantId`);
  }

  if (layer.responsiveRules !== undefined) {
    assertResponsiveRules(layer.responsiveRules, `${path}.responsiveRules`);
  }
}

function validateLayerSpecific(
  layer: AuthoredDesignLayerRecord,
  path: string,
): void {
  switch (layer.kind) {
    case "frame":
      if (layer.containerRole !== undefined && (layer.containerRole !== "section" || layer.layout.kind !== "free")) invalidInput(path, "section containers require free positioning");
      assertDesignSize(layer.size, `${path}.size`);
      if (layer.background !== null) {
        assertLayerFill(layer.background, `${path}.background`);
      }
      if (layer.stroke !== null) {
        assertLayerStroke(layer.stroke, `${path}.stroke`);
      }
      if (layer.shadow !== null) {
        assertRecord(layer.shadow, `${path}.shadow`);
        assertPaintEnabled(layer.shadow, `${path}.shadow`);
      }
      assertFiniteNumber(layer.cornerRadius, `${path}.cornerRadius`);
      if (typeof layer.clipContent !== "boolean") {
        invalidInput(`${path}.clipContent`, "must be a boolean");
      }
      assertFrameLayout(layer.layout, `${path}.layout`);
      return;

    case "group":
      return;

    case "rectangle":
    case "ellipse":
      assertDesignSize(layer.size, `${path}.size`);
      assertShapeAppearance(layer.appearance, `${path}.appearance`);
      return;

    case "polygon":
      assertDesignSize(layer.size, `${path}.size`);
      assertFiniteNumber(layer.sides, `${path}.sides`);
      if (!Number.isInteger(layer.sides)) {
        invalidInput(`${path}.sides`, "must be an integer");
      }
      assertShapeAppearance(layer.appearance, `${path}.appearance`);
      return;

    case "line":
      assertDesignPoint(layer.start, `${path}.start`);
      assertDesignPoint(layer.end, `${path}.end`);
      assertLayerStroke(layer.stroke, `${path}.stroke`);
      return;

    case "vector-path":
      if (!Array.isArray(layer.subpaths)) {
        invalidInput(`${path}.subpaths`, "must be an array");
      }
      layer.subpaths.forEach((subpath, subpathIndex) => {
        const subpathPath = `${path}.subpaths[${subpathIndex}]`;
        if (typeof subpath.closed !== "boolean" || !Array.isArray(subpath.anchors)) {
          invalidInput(subpathPath, "has an invalid shape");
        }
        subpath.anchors.forEach((anchor, anchorIndex) => {
          const anchorPath = `${subpathPath}.anchors[${anchorIndex}]`;
          assertDesignPoint(anchor.point, `${anchorPath}.point`);
          if (anchor.incomingHandle !== null) {
            assertDesignPoint(
              anchor.incomingHandle,
              `${anchorPath}.incomingHandle`,
            );
          }
          if (anchor.outgoingHandle !== null) {
            assertDesignPoint(
              anchor.outgoingHandle,
              `${anchorPath}.outgoingHandle`,
            );
          }
          assertChoice(anchor.type, ["corner", "smooth"], `${anchorPath}.type`);
        });
      });
      assertShapeAppearance(layer.appearance, `${path}.appearance`);
      return;

    case "text":
      assertString(layer.text, `${path}.text`);
      assertTextStyle(layer.style, `${path}.style`);
      if (layer.textRuns !== undefined) {
        if (!Array.isArray(layer.textRuns)) invalidInput(`${path}.textRuns`, "must be an array");
        let previousEnd = 0;
        const textLength = layer.text.length;
        layer.textRuns.forEach((range, index) => {
          const rangePath = `${path}.textRuns[${index}]`;
          assertRecord(range, rangePath);
          assertFiniteNumber(range.start, `${rangePath}.start`);
          assertFiniteNumber(range.end, `${rangePath}.end`);
          if (!Number.isInteger(range.start) || !Number.isInteger(range.end) ||
            range.start < previousEnd || range.end <= range.start || range.end > textLength) {
            invalidInput(rangePath, "must have ordered, non-overlapping offsets within the text");
          }
          assertRecord(range.style, `${rangePath}.style`);
          assertTextStyle({ ...layer.style, ...range.style }, `${rangePath}.style`);
          previousEnd = range.end;
        });
      }
      assertChoice(layer.widthMode, ["auto", "fixed"], `${path}.widthMode`);
      if (layer.fixedHeight !== undefined) {
        assertFiniteNumber(layer.fixedHeight, `${path}.fixedHeight`);
        if (layer.fixedHeight <= 0) invalidInput(`${path}.fixedHeight`, "must be positive");
      }
      if (layer.fixedWidth !== null) {
        assertFiniteNumber(layer.fixedWidth, `${path}.fixedWidth`);
      }
      return;

    case "image":
      assertIdentity(layer.sourceId, `${path}.sourceId`);
      assertDesignSize(layer.size, `${path}.size`);
      assertChoice(layer.fitting, ["contain", "cover"], `${path}.fitting`);
      assertDesignPoint(layer.cropSourceOffset, `${path}.cropSourceOffset`);
      if (layer.stroke !== null) {
        assertLayerStroke(layer.stroke, `${path}.stroke`);
      }
      if (layer.shadow !== null) {
        assertRecord(layer.shadow, `${path}.shadow`);
        assertPaintEnabled(layer.shadow, `${path}.shadow`);
      }
      return;

    case "boolean":
      assertChoice(
        layer.operation,
        ["union", "subtract", "intersect", "exclude"],
        `${path}.operation`,
      );
      layer.operandLayerIds.forEach((operandId, index) =>
        assertIdentity(operandId, `${path}.operandLayerIds[${index}]`),
      );
      assertShapeAppearance(layer.appearance, `${path}.appearance`);
      return;

    case "mask-group":
      assertIdentity(layer.boundaryLayerId, `${path}.boundaryLayerId`);
      layer.contentLayerIds.forEach((contentId, index) =>
        assertIdentity(contentId, `${path}.contentLayerIds[${index}]`),
      );
      return;

    case "component-definition":
      assertIdentity(layer.definitionId, `${path}.definitionId`);
      assertDesignSize(layer.size, `${path}.size`);
      if (layer.background !== null) {
        assertLayerFill(layer.background, `${path}.background`);
      }
      if (layer.stroke !== null) {
        assertLayerStroke(layer.stroke, `${path}.stroke`);
      }
      if (layer.shadow !== null) {
        assertRecord(layer.shadow, `${path}.shadow`);
        assertPaintEnabled(layer.shadow, `${path}.shadow`);
      }
      assertFiniteNumber(layer.cornerRadius, `${path}.cornerRadius`);
      if (typeof layer.clipContent !== "boolean") {
        invalidInput(`${path}.clipContent`, "must be a boolean");
      }
      assertFrameLayout(layer.layout, `${path}.layout`);
      return;

    case "component-instance":
      if (layer.sizeOverride !== undefined && !validInstanceSizeOverride(layer.sizeOverride)) {
        invalidInput(`${path}.sizeOverride`, "must have a width or height of at least 1");
      }
      assertRecord(layer.component, `${path}.component`);
      if (layer.component.kind === "definition") {
        assertIdentity(
          layer.component.definitionId,
          `${path}.component.definitionId`,
        );
      } else if (layer.component.kind === "variant-member") {
        assertIdentity(layer.component.familyId, `${path}.component.familyId`);
        assertIdentity(layer.component.memberId, `${path}.component.memberId`);
      } else {
        invalidInput(`${path}.component.kind`, "has an unsupported value");
      }

      if (!Array.isArray(layer.overrides)) {
        invalidInput(`${path}.overrides`, "must be an array");
      }

      layer.overrides.forEach((override, index) => {
        const overridePath = `${path}.overrides[${index}]`;
        assertIdentity(override.descendantId, `${overridePath}.descendantId`);
        if (override.property === "text") {
          assertString(override.value, `${overridePath}.value`);
        } else if (override.property === "solid-fill") {
          assertRecord(override.value, `${overridePath}.value`);
          assertFiniteNumber(override.value.red, `${overridePath}.value.red`);
          assertFiniteNumber(override.value.green, `${overridePath}.value.green`);
          assertFiniteNumber(override.value.blue, `${overridePath}.value.blue`);
          assertFiniteNumber(override.value.alpha, `${overridePath}.value.alpha`);
        } else if (override.property === "image-source") {
          assertIdentity(override.value, `${overridePath}.value`);
        } else if (override.property === "visibility") {
          if (typeof override.value !== "boolean") {
            invalidInput(`${overridePath}.value`, "must be a boolean");
          }
        } else {
          invalidInput(`${overridePath}.property`, "has an unsupported value");
        }
      });
      return;

    default:
      invalidInput(path, "has an unsupported layer kind");
  }
}

function validatePrototypeAction(
  action: PrototypeAction,
  path: string,
): void {
  assertRecord(action, path);

  switch (action.kind) {
    case "navigate-to":
      assertIdentity(action.destinationFrameId, `${path}.destinationFrameId`);
      assertPrototypeAnimation(action.animation, `${path}.animation`);
      return;

    case "back":
      assertPrototypeAnimation(action.animation, `${path}.animation`);
      return;

    case "open-overlay":
      assertIdentity(action.destinationFrameId, `${path}.destinationFrameId`);
      assertRecord(action.position, `${path}.position`);
      if (action.position.kind === "explicit") {
        assertFiniteNumber(action.position.x, `${path}.position.x`);
        assertFiniteNumber(action.position.y, `${path}.position.y`);
      } else if (action.position.kind !== "centered") {
        invalidInput(`${path}.position.kind`, "has an unsupported value");
      }
      assertFiniteNumber(action.dimmingPercent, `${path}.dimmingPercent`);
      if (typeof action.closeOnOutsideClick !== "boolean") {
        invalidInput(`${path}.closeOnOutsideClick`, "must be a boolean");
      }
      assertRecord(action.animation, `${path}.animation`);
      assertChoice(
        action.animation.kind,
        ["instant", "dissolve"],
        `${path}.animation.kind`,
      );
      if (action.animation.durationMs !== undefined) {
        assertFiniteNumber(
          action.animation.durationMs,
          `${path}.animation.durationMs`,
        );
      }
      if (action.animation.easing !== undefined) {
        assertChoice(
          action.animation.easing,
          ["linear", "ease-in-out"],
          `${path}.animation.easing`,
        );
      }
      return;

    case "close-overlay":
      assertRecord(action.animation, `${path}.animation`);
      assertChoice(
        action.animation.kind,
        ["instant", "dissolve"],
        `${path}.animation.kind`,
      );
      if (action.animation.durationMs !== undefined) {
        assertFiniteNumber(
          action.animation.durationMs,
          `${path}.animation.durationMs`,
        );
      }
      if (action.animation.easing !== undefined) {
        assertChoice(
          action.animation.easing,
          ["linear", "ease-in-out"],
          `${path}.animation.easing`,
        );
      }
      return;

    case "change-variant":
      assertIdentity(action.memberId, `${path}.memberId`);
      return;

    default:
      invalidInput(`${path}.kind`, "has an unsupported value");
  }
}

function validateDesign(design: DesignCompositionSnapshot): void {
  assertRecord(design, "design");
  assertLayerCompatibility(design);
  assertFiniteTreeNumbers(design, "design");

  if (!Array.isArray(design.pages)) {
    invalidInput("design.pages", "must be an array");
  }
  if (!isRecord(design.layers)) {
    invalidInput("design.layers", "must be an object");
  }
  if (!Array.isArray(design.imageSourceIds)) {
    invalidInput("design.imageSourceIds", "must be an array");
  }
  if (!isRecord(design.componentDefinitions)) {
    invalidInput("design.componentDefinitions", "must be an object");
  }
  if (!isRecord(design.variantFamilies)) {
    invalidInput("design.variantFamilies", "must be an object");
  }
  assertRecord(design.prototype, "design.prototype");
  if (!isRecord(design.prototype.interactions)) {
    invalidInput("design.prototype.interactions", "must be an object");
  }

  const pageIds = new Set<string>();
  for (const [pageIndex, page] of design.pages.entries()) {
    const path = `design.pages[${pageIndex}]`;
    assertRecord(page, path);
    assertIdentity(page.pageId, `${path}.pageId`);
    assertString(page.name, `${path}.name`);

    if (pageIds.has(page.pageId)) {
      invalidInput(`${path}.pageId`, "must be unique");
    }
    pageIds.add(page.pageId);

    if (!Array.isArray(page.guides)) {
      invalidInput(`${path}.guides`, "must be an array");
    }

    const guideIds = new Set<string>();
    page.guides.forEach((guide, guideIndex) => {
      const guidePath = `${path}.guides[${guideIndex}]`;
      assertIdentity(guide.guideId, `${guidePath}.guideId`);
      assertChoice(
        guide.orientation,
        ["horizontal", "vertical"],
        `${guidePath}.orientation`,
      );
      assertFiniteNumber(guide.coordinate, `${guidePath}.coordinate`);
      if (guideIds.has(guide.guideId)) {
        invalidInput(`${guidePath}.guideId`, "must be unique within its page");
      }
      guideIds.add(guide.guideId);
    });
  }

  const sourceIds = new Set<string>();
  design.imageSourceIds.forEach((sourceId, index) => {
    assertIdentity(sourceId, `design.imageSourceIds[${index}]`);
    if (sourceIds.has(sourceId)) {
      invalidInput(`design.imageSourceIds[${index}]`, "must be unique");
    }
    sourceIds.add(sourceId);
  });

  const layerIds = new Set<string>();
  const siblingOrders = new Set<string>();

  for (const [mapKey, layer] of Object.entries(design.layers)) {
    const path = `design.layers.${mapKey}`;
    assertRecord(layer, path);
    if (mapKey !== layer.layerId) {
      invalidInput(path, "map key must match layerId");
    }
    if (layerIds.has(layer.layerId)) {
      invalidInput(`${path}.layerId`, "must be unique");
    }
    layerIds.add(layer.layerId);

    if (!pageIds.has(layer.pageId)) {
      invalidInput(`${path}.pageId`, "does not identify a page in this design");
    }

    if (layer.parentLayerId !== null && !Object.hasOwn(design.layers, layer.parentLayerId)) {
      invalidInput(`${path}.parentLayerId`, "does not identify a layer in this design");
    }

    if (layer.parentLayerId !== null) {
      const parent = design.layers[layer.parentLayerId];
      if (parent.pageId !== layer.pageId) {
        invalidInput(`${path}.parentLayerId`, "must belong to the same page");
      }
    }

    const siblingKey = JSON.stringify([
      layer.pageId,
      layer.parentLayerId,
      layer.siblingOrder,
    ]);
    if (siblingOrders.has(siblingKey)) {
      invalidInput(`${path}.siblingOrder`, "must be unique among siblings");
    }
    siblingOrders.add(siblingKey);

    assertLayerCompatibility(layer);
    validateLayerBase(layer, path);
    validateLayerSpecific(layer, path);
  }

  for (const layer of Object.values(design.layers)) {
    const ancestry = new Set<string>([layer.layerId]);
    let parentId = layer.parentLayerId;
    while (parentId !== null) {
      if (ancestry.has(parentId)) {
        invalidInput(`design.layers.${layer.layerId}`, "contains a hierarchy cycle");
      }
      ancestry.add(parentId);
      parentId = design.layers[parentId].parentLayerId;
    }
  }

  const definitions = new Map<string, ComponentDefinitionRecord>();
  for (const [mapKey, definition] of Object.entries(design.componentDefinitions)) {
    const path = `design.componentDefinitions.${mapKey}`;
    assertRecord(definition, path);
    assertIdentity(definition.definitionId, `${path}.definitionId`);
    assertIdentity(definition.rootLayerId, `${path}.rootLayerId`);
    if (mapKey !== definition.definitionId) {
      invalidInput(path, "map key must match definitionId");
    }
    definitions.set(definition.definitionId, definition);

    const root = design.layers[definition.rootLayerId];
    if (
      root === undefined ||
      root.kind !== "component-definition" ||
      root.definitionId !== definition.definitionId
    ) {
      invalidInput(`${path}.rootLayerId`, "must identify its component-definition layer");
    }
  }

  const familyMembers = new Set<string>();
  const familyIdByMemberId = new Map<string, string>();
  for (const [mapKey, family] of Object.entries(design.variantFamilies)) {
    const path = `design.variantFamilies.${mapKey}`;
    assertRecord(family, path);
    assertIdentity(family.familyId, `${path}.familyId`);
    assertString(family.name, `${path}.name`);
    assertString(family.propertyName, `${path}.propertyName`);
    if (mapKey !== family.familyId) {
      invalidInput(path, "map key must match familyId");
    }
    assertRecord(family.memberValues, `${path}.memberValues`);
    assertRecord(
      family.definitionIdsByMemberId,
      `${path}.definitionIdsByMemberId`,
    );

    for (const [memberId, memberValue] of Object.entries(family.memberValues)) {
      assertIdentity(memberId, `${path}.memberValues key`);
      assertString(memberValue, `${path}.memberValues.${memberId}`);
      familyMembers.add(memberId);
      familyIdByMemberId.set(memberId, family.familyId);
      if (!Object.hasOwn(family.definitionIdsByMemberId, memberId)) {
        invalidInput(
          `${path}.definitionIdsByMemberId`,
          `must map variant member ${memberId} to a component definition`,
        );
      }
    }
    for (const [memberId, definitionId] of Object.entries(
      family.definitionIdsByMemberId,
    )) {
      assertIdentity(memberId, `${path}.definitionIdsByMemberId key`);
      assertIdentity(
        definitionId,
        `${path}.definitionIdsByMemberId.${memberId}`,
      );
      if (!Object.hasOwn(family.memberValues, memberId)) {
        invalidInput(
          `${path}.definitionIdsByMemberId.${memberId}`,
          "must map an existing variant member",
        );
      }
      if (!definitions.has(definitionId)) {
        invalidInput(
          `${path}.definitionIdsByMemberId.${memberId}`,
          "must reference an existing component definition",
        );
      }
    }

    assertIdentity(family.defaultMemberId, `${path}.defaultMemberId`);
    if (!Object.hasOwn(family.memberValues, family.defaultMemberId)) {
      invalidInput(`${path}.defaultMemberId`, "must identify a member of this family");
    }
  }

  const descendantsByDefinition = new Map<string, Set<string>>();
  for (const definition of definitions.values()) {
    const descendants = new Set<string>();
    for (const candidate of Object.values(design.layers)) {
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
            : design.layers[current.parentLayerId];
      }

      if (!belongsToDefinition) {
        continue;
      }
      if (candidate.logicalDescendantId === undefined) {
        invalidInput(
          `design.layers.${candidate.layerId}.logicalDescendantId`,
          "must identify every component definition descendant",
        );
      }
      if (descendants.has(candidate.logicalDescendantId)) {
        invalidInput(
          `design.componentDefinitions.${definition.definitionId}`,
          "must have unique logical descendant identities",
        );
      }
      descendants.add(candidate.logicalDescendantId);
    }
    descendantsByDefinition.set(definition.definitionId, descendants);
  }

  for (const [mapKey, layer] of Object.entries(design.layers)) {
    const path = `design.layers.${mapKey}`;

    if (layer.kind === "image" && !sourceIds.has(layer.sourceId)) {
      invalidInput(`${path}.sourceId`, "must be listed in imageSourceIds");
    }

    if (layer.kind === "boolean") {
      const operands = new Set<string>();
      for (const operandId of layer.operandLayerIds) {
        if (!Object.hasOwn(design.layers, operandId)) {
          invalidInput(`${path}.operandLayerIds`, "references a missing layer");
        }
        if (operands.has(operandId)) {
          invalidInput(`${path}.operandLayerIds`, "must not contain duplicates");
        }
        operands.add(operandId);
      }
    }

    if (layer.kind === "mask-group") {
      if (!Object.hasOwn(design.layers, layer.boundaryLayerId)) {
        invalidInput(`${path}.boundaryLayerId`, "references a missing layer");
      }
      for (const contentId of layer.contentLayerIds) {
        if (!Object.hasOwn(design.layers, contentId)) {
          invalidInput(`${path}.contentLayerIds`, "references a missing layer");
        }
      }
    }

    if (layer.kind === "component-instance") {
      let definitionId: ComponentDefinitionIdentity;
      if (layer.component.kind === "definition") {
        definitionId = layer.component.definitionId;
        if (!definitions.has(definitionId)) {
          invalidInput(
            `${path}.component.definitionId`,
            "references a missing component definition",
          );
        }
      } else {
        const family = design.variantFamilies[layer.component.familyId];
        if (family === undefined) {
          invalidInput(
            `${path}.component.familyId`,
            "references a missing variant family",
          );
        }
        if (!Object.hasOwn(family.memberValues, layer.component.memberId)) {
          invalidInput(
            `${path}.component.memberId`,
            "references a missing variant member",
          );
        }
        const mappedDefinitionId =
          family.definitionIdsByMemberId[layer.component.memberId];
        if (mappedDefinitionId === undefined || !definitions.has(mappedDefinitionId)) {
          invalidInput(
            `${path}.component.memberId`,
            "must map to an existing component definition",
          );
        }
        definitionId = mappedDefinitionId;
      }

      const componentDescendants = descendantsByDefinition.get(definitionId);
      if (componentDescendants === undefined) {
        invalidInput(
          `${path}.component`,
          "references a component definition with no descendant map",
        );
      }
      const overrideTargets = new Set<string>();
      layer.overrides.forEach((override, index) => {
        const overridePath = `${path}.overrides[${index}]`;
        if (!componentDescendants.has(override.descendantId)) {
          invalidInput(
            `${overridePath}.descendantId`,
            "does not identify a descendant of this component definition",
          );
        }
        const overrideTarget = `${override.descendantId}\u0000${override.property}`;
        if (overrideTargets.has(overrideTarget)) {
          invalidInput(
            `${overridePath}`,
            "must not duplicate a property override on the same descendant",
          );
        }
        overrideTargets.add(overrideTarget);

        if (
          override.property === "image-source" &&
          !sourceIds.has(override.value)
        ) {
          invalidInput(`${overridePath}.value`, "must be listed in imageSourceIds");
        }
      });
    }
  }

  if (design.prototype.startFrameId !== null) {
    const startFrame = design.layers[design.prototype.startFrameId];
    if (startFrame === undefined || !isFrameLayer(startFrame) || startFrame.kind === "frame" && !isCanvasScreen(design, startFrame)) {
      invalidInput(
        "design.prototype.startFrameId",
        "must identify a frame in this design",
      );
    }
  }

  const interactionIds = new Set<string>();
  const interactionSources = new Set<string>();
  for (const [mapKey, interaction] of Object.entries(
    design.prototype.interactions,
  )) {
    const path = `design.prototype.interactions.${mapKey}`;
    assertRecord(interaction, path);
    assertIdentity(interaction.interactionId, `${path}.interactionId`);
    assertIdentity(interaction.sourceLayerId, `${path}.sourceLayerId`);
    if (mapKey !== interaction.interactionId) {
      invalidInput(path, "map key must match interactionId");
    }
    if (interactionIds.has(interaction.interactionId)) {
      invalidInput(`${path}.interactionId`, "must be unique");
    }
    interactionIds.add(interaction.interactionId);

    if (!Object.hasOwn(design.layers, interaction.sourceLayerId)) {
      invalidInput(`${path}.sourceLayerId`, "references a missing layer");
    }
    if (interactionSources.has(interaction.sourceLayerId)) {
      invalidInput(
        `${path}.sourceLayerId`,
        "may have at most one prototype interaction",
      );
    }
    interactionSources.add(interaction.sourceLayerId);

    if (
      interaction.trigger !== undefined &&
      interaction.trigger !== "click"
    ) {
      invalidInput(`${path}.trigger`, "must be the supported click trigger");
    }

    validatePrototypeAction(interaction.action, `${path}.action`);

    if (
      interaction.action.kind === "navigate-to" ||
      interaction.action.kind === "open-overlay"
    ) {
      const destination = design.layers[interaction.action.destinationFrameId];
      if (destination === undefined || !isFrameLayer(destination) || destination.kind === "frame" && !isCanvasScreen(design, destination)) {
        invalidInput(
          `${path}.action.destinationFrameId`,
          "must identify a frame in this design",
        );
      }
    }

    if (interaction.action.kind === "change-variant") {
      const source = design.layers[interaction.sourceLayerId];
      if (
        !familyMembers.has(interaction.action.memberId) ||
        source?.kind !== "component-instance" ||
        source.component.kind !== "variant-member" ||
        familyIdByMemberId.get(interaction.action.memberId) !==
          source.component.familyId
      ) {
        invalidInput(
          `${path}.action.memberId`,
          "must identify a member of the source instance’s variant family",
        );
      }
    }
  }
  try { assertDocumentResourceBudget(design); } catch (error) { invalidInput("design", error instanceof Error ? error.message : "exceeds resource budgets"); }
  if (new TextEncoder().encode(JSON.stringify(design)).byteLength > resourceBudgets.maxDocumentJsonBytes) invalidInput("design", "exceeds the configured document memory budget");
}

export function validateDesignCompositionSnapshot(
  value: unknown,
): asserts value is DesignCompositionSnapshot {
  if (!isRecord(value)) {
    invalidInput("design", "must be an object");
  }
  validateDesign(value as unknown as DesignCompositionSnapshot);

}

function requireMapped<T>(map: Map<string, T>, identity: string, path: string): T {
  const mapped = map.get(identity);
  if (mapped === undefined) {
    operationError(400, "invalid_design", `${path} has no corresponding identity`);
  }
  return mapped;
}

function remapPrototypeAction(
  action: PrototypeAction,
  layerIds: Map<string, AuthoredDesignLayerIdentity>,
  memberIds: Map<string, ComponentVariantMemberIdentity>,
): PrototypeAction {
  switch (action.kind) {
    case "navigate-to":
    case "open-overlay":
      return {
        ...action,
        destinationFrameId: requireMapped(
          layerIds,
          action.destinationFrameId,
          "prototype destination",
        ),
      };

    case "change-variant":
      return {
        ...action,
        memberId: requireMapped(
          memberIds,
          action.memberId,
          "prototype variant member",
        ),
      };

    case "back":
    case "close-overlay":
      return { ...action };
  }
}

export class DesignDocumentOperationProcessor {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly dataStore: SQLiteDatastore,
    private readonly transactionScope: SqliteTransactionScope,
  ) {}

  public async saveDesign(
    documentId: AuthoredDocumentIdentity,
    request: SaveDesignTransportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<SaveDesignTransportResponse> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      await this.authorizeOwnedResource(
        authenticationEvidence,
        documentId,
        "save_document",
      );

      const document = await this.dataStore.findDocument(documentId);
      if (document === null) {
        operationError(404, "not_found", "The document is not available.");
      }

      validateDesign(request.design);
      await this.assertDesignSourcesOwnedBy(request.design, document.ownerAccountId);

      if (!(await this.checkBaseRevision(documentId, request.baseRevisionId))) {
        operationError(409, "revision_conflict", "The document revision is no longer current.");
      }

      const currentRevision = await this.dataStore.findCurrentRevision(documentId);
      if (
        currentRevision === null ||
        currentRevision.revisionId !== request.baseRevisionId
      ) {
        operationError(409, "revision_conflict", "The document revision is no longer current.");
      }

      const revision: ImmutableSavedDesignRevisionRecord = {
        revisionId: randomUUID() as SavedRevisionIdentity,
        documentId,
        revisionNumber: currentRevision.revisionNumber + 1,
        design: request.design,
        createdAt: new Date().toISOString(),
      };

      const revisionId = await this.commitRevision(
        documentId,
        request.baseRevisionId,
        revision,
      );
      return { revisionId };
    });
  }

  public async checkBaseRevision(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
  ): Promise<boolean> {
    const document = await this.dataStore.findDocument(documentId);
    return document !== null && document.currentRevisionId === baseRevisionId;
  }

  public async commitRevision(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    revision: ImmutableSavedDesignRevisionRecord,
  ): Promise<SavedRevisionIdentity> {
    const committedRevisionId = await this.transactionScope.runTransaction(() =>
      this.dataStore.insertRevisionIfCurrent(
        documentId,
        baseRevisionId,
        revision,
      ),
    );

    if (committedRevisionId === null) {
      operationError(409, "revision_conflict", "The document revision is no longer current.");
    }

    return committedRevisionId;
  }

  public async createDocument(
    request: CreateDocumentTransportRequest,
    authenticatedAccountId: import("../domain/primitives.js").AccountIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<CreatedDocumentTransportResponse> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      assertRecord(request, "request");
      const name = this.validateDocumentName(request.name);

      switch (request.kind) {
        case "blank": {
          await this.authorizeAuthenticatedAccount(
            authenticationEvidence,
            "create_blank_document",
          );

          const design: DesignCompositionSnapshot = {
            pages: [
              {
                pageId: randomUUID() as AuthoredDesignPageIdentity,
                name: "Page 1",
                guides: [],
              },
            ],
            layers: {},
            imageSourceIds: [],
            componentDefinitions: {},
            variantFamilies: {},
            prototype: {
              startFrameId: null,
              interactions: {},
            },
          };

          return this.createPersistedDocument(
            authenticatedAccountId,
            name,
            design,
          );
        }

        case "from-template": {
          await this.authorizeOwnedResource(
            authenticationEvidence,
            request.templateId,
            "create_document_from_template",
          );

          const template = await this.dataStore.findTemplate(request.templateId);
          if (
            template === null ||
            template.ownerAccountId !== authenticatedAccountId
          ) {
            operationError(404, "not_found", "The template is not available.");
          }

          validateDesign(template.design);
          await this.assertDesignSourcesOwnedBy(
            template.design,
            authenticatedAccountId,
          );

          const design = this.remapDuplicatedIdentities(template.design);
          return this.createPersistedDocument(
            authenticatedAccountId,
            name,
            design,
          );
        }

        case "save-as-new": {
          await this.authorizeAuthenticatedAccount(
            authenticationEvidence,
            "create_document_from_save_as_new",
          );

          return this.createPersistedDocument(
            authenticatedAccountId,
            name,
            request.design,
          );
        }

        default:
          return invalidInput("request.kind", "has an unsupported value");
      }
    });
  }

  public async documentOperation(
    documentId: AuthoredDocumentIdentity,
    operationIdentifier: string,
    requestBody: unknown,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    //
    switch (operationIdentifier) {
      case "rename_document": {
        assertRecord(requestBody, "requestBody");
        if (
          Object.keys(requestBody).length !== 1 ||
          typeof requestBody.name !== "string"
        ) {
          invalidInput("requestBody", "must contain only a string name");
        }
        const name = this.validateDocumentName(requestBody.name);
        await this.authorizeOwnedResource(
          authenticationEvidence,
          documentId,
          "rename_document",
        );
        await this.renameAuthorizedDocument(documentId, name);
        return;
      }

      case "duplicate_document":
        assertRecord(requestBody, "requestBody");
        if (Object.keys(requestBody).length !== 0) {
          invalidInput("requestBody", "must be an empty object");
        }
        await this.authorizeOwnedResource(
          authenticationEvidence,
          documentId,
          "duplicate_document",
        );
        await this.duplicateAuthorizedDocument(documentId);
        return;

      case "delete_document":
        if (requestBody !== undefined) {
          invalidInput("requestBody", "must be absent");
        }
        await this.authorizeOwnedResource(
          authenticationEvidence,
          documentId,
          "delete_document",
        );
        await this.deleteAuthorizedDocument(documentId);
        return;

      default:
        invalidInput(
          "operationIdentifier",
          "must be rename_document, duplicate_document, or delete_document",
        );
    }
  }

  public async renameDocument(
    documentId: AuthoredDocumentIdentity,
    request: RenameDocumentTransportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    //
    const name = this.validateDocumentName(request.name);
    await this.authorizeOwnedResource(
      authenticationEvidence,
      documentId,
      "rename_document",
    );
    await this.renameAuthorizedDocument(documentId, name);
  }

  public async duplicateDocument(
    documentId: AuthoredDocumentIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    //
    await this.authorizeOwnedResource(
      authenticationEvidence,
      documentId,
      "duplicate_document",
    );
    await this.duplicateAuthorizedDocument(documentId);
  }

  public remapDuplicatedIdentities(
    design: DesignCompositionSnapshot,
  ): DesignCompositionSnapshot {
    return DesignDocumentOperationProcessor.remapDesignIdentities(design);
  }

  public static remapDesignIdentities(
    design: DesignCompositionSnapshot,
  ): DesignCompositionSnapshot {
    validateDesign(design);

    const pageIds = new Map<string, AuthoredDesignPageIdentity>();
    for (const page of design.pages) {
      pageIds.set(
        page.pageId,
        randomUUID() as AuthoredDesignPageIdentity,
      );
    }

    const layerIds = new Map<string, AuthoredDesignLayerIdentity>();
    for (const layer of Object.values(design.layers)) {
      layerIds.set(
        layer.layerId,
        randomUUID() as AuthoredDesignLayerIdentity,
      );
    }

    const definitionIds = new Map<string, ComponentDefinitionIdentity>();
    for (const definition of Object.values(design.componentDefinitions)) {
      definitionIds.set(
        definition.definitionId,
        randomUUID() as ComponentDefinitionIdentity,
      );
    }

    const familyIds = new Map<string, ComponentVariantFamilyIdentity>();
    const memberIds = new Map<string, ComponentVariantMemberIdentity>();
    for (const family of Object.values(design.variantFamilies)) {
      familyIds.set(
        family.familyId,
        randomUUID() as ComponentVariantFamilyIdentity,
      );
      for (const memberId of Object.keys(family.memberValues)) {
        memberIds.set(
          memberId,
          randomUUID() as ComponentVariantMemberIdentity,
        );
      }
    }

    const descendantIds = new Map<string, LogicalComponentDescendantIdentity>();
    for (const layer of Object.values(design.layers)) {
      if (layer.logicalDescendantId !== undefined) {
        descendantIds.set(
          layer.logicalDescendantId,
          randomUUID() as LogicalComponentDescendantIdentity,
        );
      }
    }

    const guideIds = new Map<string, string>();
    for (const page of design.pages) {
      for (const guide of page.guides) {
        guideIds.set(guide.guideId, randomUUID());
      }
    }

    const interactionIds = new Map<string, import("../domain/primitives.js").PrototypeInteractionIdentity>();
    for (const interaction of Object.values(design.prototype.interactions)) {
      interactionIds.set(
        interaction.interactionId,
        randomUUID() as import("../domain/primitives.js").PrototypeInteractionIdentity,
      );
    }

    const remapLayer = (
      layer: AuthoredDesignLayerRecord,
    ): AuthoredDesignLayerRecord => {
      const common = {
        layerId: requireMapped(layerIds, layer.layerId, "layer"),
        pageId: requireMapped(pageIds, layer.pageId, "layer page"),
        parentLayerId:
          layer.parentLayerId === null
            ? null
            : requireMapped(layerIds, layer.parentLayerId, "layer parent"),
        ...(layer.logicalDescendantId === undefined
          ? {}
          : {
              logicalDescendantId: requireMapped(
                descendantIds,
                layer.logicalDescendantId,
                "logical descendant",
              ),
            }),
      };

      switch (layer.kind) {
        case "frame":
        case "group":
        case "rectangle":
        case "ellipse":
        case "polygon":
        case "line":
        case "text":
        case "image":
        case "vector-path":
          return { ...layer, ...common };

        case "boolean":
          return {
            ...layer,
            ...common,
            operandLayerIds: layer.operandLayerIds.map((id) =>
              requireMapped(layerIds, id, "Boolean operand"),
            ),
          };

        case "mask-group":
          return {
            ...layer,
            ...common,
            boundaryLayerId: requireMapped(
              layerIds,
              layer.boundaryLayerId,
              "mask boundary",
            ),
            contentLayerIds: layer.contentLayerIds.map((id) =>
              requireMapped(layerIds, id, "mask content"),
            ),
          };

        case "component-definition":
          return {
            ...layer,
            ...common,
            definitionId: requireMapped(
              definitionIds,
              layer.definitionId,
              "component definition",
            ),
          };

        case "component-instance": {
          const component =
            layer.component.kind === "definition"
              ? {
                  kind: "definition" as const,
                  definitionId: requireMapped(
                    definitionIds,
                    layer.component.definitionId,
                    "component instance definition",
                  ),
                }
              : {
                  kind: "variant-member" as const,
                  familyId: requireMapped(
                    familyIds,
                    layer.component.familyId,
                    "component variant family",
                  ),
                  memberId: requireMapped(
                    memberIds,
                    layer.component.memberId,
                    "component variant member",
                  ),
                };

          const overrides: ComponentInstanceOverride[] = layer.overrides.map(
            (override) => ({
              ...override,
              descendantId: requireMapped(
                descendantIds,
                override.descendantId,
                "override descendant",
              ),
            }),
          );

          return { ...layer, ...common, component, overrides };
        }
      }
    };

    const layers: Record<string, AuthoredDesignLayerRecord> = {};
    for (const layer of Object.values(design.layers)) {
      const remappedLayer = remapLayer(layer);
      layers[remappedLayer.layerId] = remappedLayer;
    }

    const componentDefinitions: Record<string, ComponentDefinitionRecord> = {};
    for (const definition of Object.values(design.componentDefinitions)) {
      const remappedDefinition: ComponentDefinitionRecord = {
        definitionId: requireMapped(
          definitionIds,
          definition.definitionId,
          "component definition",
        ),
        rootLayerId: requireMapped(
          layerIds,
          definition.rootLayerId,
          "component definition root",
        ),
      };
      componentDefinitions[remappedDefinition.definitionId] = remappedDefinition;
    }

    const variantFamilies: Record<string, ComponentVariantFamilyRecord> = {};
    for (const family of Object.values(design.variantFamilies)) {
      const memberValues: Record<string, string> = {};
      for (const [memberId, memberValue] of Object.entries(family.memberValues)) {
        memberValues[
          requireMapped(memberIds, memberId, "component variant member")
        ] = memberValue;
      }
      const definitionIdsByMemberId: Record<string, ComponentDefinitionIdentity> = {};
      for (const [memberId, definitionId] of Object.entries(
        family.definitionIdsByMemberId,
      )) {
        definitionIdsByMemberId[
          requireMapped(memberIds, memberId, "component variant member")
        ] = requireMapped(
          definitionIds,
          definitionId,
          "component variant definition",
        );
      }

      const remappedFamily: ComponentVariantFamilyRecord = {
        ...family,
        familyId: requireMapped(familyIds, family.familyId, "variant family"),
        memberValues,
        definitionIdsByMemberId,
        defaultMemberId: requireMapped(
          memberIds,
          family.defaultMemberId,
          "default variant member",
        ),
      };
      variantFamilies[remappedFamily.familyId] = remappedFamily;
    }

    const interactions: Record<string, AuthoredPrototypeInteraction> = {};
    for (const interaction of Object.values(design.prototype.interactions)) {
      const remappedInteraction: AuthoredPrototypeInteraction = {
        interactionId: requireMapped(
          interactionIds,
          interaction.interactionId,
          "prototype interaction",
        ),
        sourceLayerId: requireMapped(
          layerIds,
          interaction.sourceLayerId,
          "prototype source",
        ),
        trigger: interaction.trigger ?? "click",
        action: remapPrototypeAction(
          interaction.action,
          layerIds,
          memberIds,
        ),
      };
      interactions[remappedInteraction.interactionId] = remappedInteraction;
    }

    return {
      ...design,
      pages: design.pages.map((page) => ({
        ...page,
        pageId: requireMapped(pageIds, page.pageId, "page"),
        guides: page.guides.map((guide) => ({
          ...guide,
          guideId: requireMapped(guideIds, guide.guideId, "page guide"),
        })),
      })),
      layers,
      imageSourceIds: [...design.imageSourceIds],
      componentDefinitions,
      variantFamilies,
      prototype: {
        startFrameId:
          design.prototype.startFrameId === null
            ? null
            : requireMapped(
                layerIds,
                design.prototype.startFrameId,
                "prototype start frame",
              ),
        interactions,
      },
    };
  }

  public async deleteDocument(request: {
    documentId: AuthoredDocumentIdentity;
    authenticationEvidence: ServerValidatedAuthenticationEvidence;
  }): Promise<void> {
    //
    await this.authorizeOwnedResource(
      request.authenticationEvidence,
      request.documentId,
      "delete_document",
    );
    await this.deleteAuthorizedDocument(request.documentId);
  }

  private async authorizeOwnedResource(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    resourceId: string,
    operationIdentifier: string,
  ): Promise<void> {
    const decision: OwnedResourceOperationDecision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        authenticationEvidence,
        resourceId,
        operationIdentifier,
      );

    if (decision !== "permitted") {
      operationError(403, "forbidden", "The requested operation is not permitted.");
    }
  }

  private async authorizeAuthenticatedAccount(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    operationIdentifier: string,
  ): Promise<void> {
    const decision: OwnedResourceOperationDecision =
      await this.authorizationProducer.AuthorizeAuthenticatedAccountOperation(
        authenticationEvidence,
        operationIdentifier,
      );

    if (decision !== "permitted") {
      operationError(403, "forbidden", "The requested operation is not permitted.");
    }
  }

  private validateDocumentName(name: string): string {
    assertString(name, "name");
    const normalizedName = name.trim();
    if (normalizedName.length === 0) {
      invalidInput("name", "must not be empty");
    }
    return normalizedName;
  }

  private async assertDesignSourcesOwnedBy(
    design: DesignCompositionSnapshot,
    accountId: import("../domain/primitives.js").AccountIdentity,
  ): Promise<void> {
    for (const sourceId of design.imageSourceIds) {
      const source = await this.dataStore.findImageSource(sourceId);
      if (source === null || source.ownerAccountId !== accountId) {
        invalidInput(
          "design.imageSourceIds",
          "contains an unavailable image source",
        );
      }
    }
  }

  private async createPersistedDocument(
    ownerAccountId: import("../domain/primitives.js").AccountIdentity,
    name: string,
    design: DesignCompositionSnapshot,
  ): Promise<CreatedDocumentTransportResponse> {
    validateDesign(design);
    await this.assertDesignSourcesOwnedBy(design, ownerAccountId);

    const now = new Date().toISOString();
    const documentId = randomUUID() as AuthoredDocumentIdentity;
    const revisionId = randomUUID() as SavedRevisionIdentity;
    const document: PersonalEditableDesignDocumentAggregate = {
      documentId,
      ownerAccountId,
      name,
      currentRevisionId: revisionId,
      createdAt: now,
      modifiedAt: now,
    };
    const revision: ImmutableSavedDesignRevisionRecord = {
      revisionId,
      documentId,
      revisionNumber: 1,
      design,
      createdAt: now,
    };

    await this.transactionScope.runTransaction(() =>
      this.dataStore.insertDocumentWithInitialRevision(document, revision),
    );

    return { documentId, name, revisionId, design };
  }

  private async renameAuthorizedDocument(
    documentId: AuthoredDocumentIdentity,
    name: string,
  ): Promise<void> {
    await this.transactionScope.runTransaction(async () => {
      const document = await this.dataStore.findDocument(documentId);
      if (document === null) {
        operationError(404, "not_found", "The document is not available.");
      }
      await this.dataStore.updateDocumentName(
        documentId,
        name,
        new Date().toISOString(),
      );
    });
  }

  private async duplicateAuthorizedDocument(
    documentId: AuthoredDocumentIdentity,
  ): Promise<void> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      await this.transactionScope.runTransaction(async () => {
        const sourceDocument = await this.dataStore.findDocument(documentId);
        if (sourceDocument === null) {
          operationError(404, "not_found", "The document is not available.");
        }

        const sourceRevision = await this.dataStore.findCurrentRevision(documentId);
        if (sourceRevision === null) {
          operationError(404, "not_found", "The document is not available.");
        }

        validateDesign(sourceRevision.design);
        await this.assertDesignSourcesOwnedBy(
          sourceRevision.design,
          sourceDocument.ownerAccountId,
        );

        const design = this.remapDuplicatedIdentities(sourceRevision.design);
        const now = new Date().toISOString();
        const duplicateDocumentId = randomUUID() as AuthoredDocumentIdentity;
        const duplicateRevisionId = randomUUID() as SavedRevisionIdentity;
        const duplicate: PersonalEditableDesignDocumentAggregate = {
          documentId: duplicateDocumentId,
          ownerAccountId: sourceDocument.ownerAccountId,
          name: `${sourceDocument.name} (copy)`,
          currentRevisionId: duplicateRevisionId,
          createdAt: now,
          modifiedAt: now,
        };
        const revision: ImmutableSavedDesignRevisionRecord = {
          revisionId: duplicateRevisionId,
          documentId: duplicateDocumentId,
          revisionNumber: 1,
          design,
          createdAt: now,
        };

        await this.dataStore.insertDocumentWithInitialRevision(
          duplicate,
          revision,
        );
      });
    });
  }

  private async deleteAuthorizedDocument(
    documentId: AuthoredDocumentIdentity,
  ): Promise<void> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      const sourceIds = await this.transactionScope.runTransaction(async () => {
        const document = await this.dataStore.findDocument(documentId);
        if (document === null) {
          operationError(404, "not_found", "The document is not available.");
        }

        const sources = await this.dataStore.listImageSourcesByDocumentHistory(
          documentId,
        );
        await this.dataStore.deleteDocument(documentId);
        return sources.map((source) => source.sourceId);
      });

      for (const sourceId of sourceIds) {
        const retained =
          await this.dataStore.hasRetainedImageSourceReferences(sourceId);
        if (!retained) {
          await BackendSourceFileStorage.removeUnreferencedSource(sourceId);
        }
      }
    });
  }
}

//
