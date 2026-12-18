import { validLayerCompatibility } from "../../../../packages/design-core/scene/layer-compatibility-validation.js";
import { validInstanceSizeOverride } from "../../../../packages/design-core/geometry/logical-dimensions.js";
import type { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import type { SQLiteDatastore } from "../db/sqlite-datastore.js";
import type {
  DesignCompositionSnapshot,
} from "../domain/designModels.js";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type { SavedDocumentTransportResponse } from "../contracts/transportSchemas.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isOneOf(value: unknown, choices: readonly string[]): boolean {
  return typeof value === "string" && choices.includes(value);
}

function isArrayOf(
  value: unknown,
  isItem: (item: unknown) => boolean,
): value is unknown[] {
  return Array.isArray(value) && value.every(isItem);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    isRecord(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

function isPoint(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y)
  );
}

function isSize(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.width) &&
    isFiniteNumber(value.height)
  );
}

function isColor(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.red) &&
    isFiniteNumber(value.green) &&
    isFiniteNumber(value.blue) &&
    isFiniteNumber(value.alpha)
  );
}

function isFill(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  if (!isRecord(value) || !isBoolean(value.enabled)) {
    return false;
  }
  if (value.kind === "solid") {
    return isColor(value.color);
  }
  if (value.kind === "linear-gradient") {
    return (
      isFiniteNumber(value.angleDegrees) &&
      isPoint(value.start) &&
      isPoint(value.end) &&
      isArrayOf(value.stops, (stop): stop is Record<string, unknown> => {
        return (
          isRecord(stop) &&
          isFiniteNumber(stop.positionPercent) &&
          isColor(stop.color)
        );
      })
    );
  }
  return false;
}

function isStroke(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  return (
    isRecord(value) && validLayerCompatibility(value) &&
    isColor(value.color) &&
    isFiniteNumber(value.width) &&
    (value.dash === null ||
      (isRecord(value.dash) &&
        isFiniteNumber(value.dash.dashLength) &&
        isFiniteNumber(value.dash.gapLength)))
  );
}

function isShadow(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  return (
    isRecord(value) &&
    isFiniteNumber(value.offsetX) &&
    isFiniteNumber(value.offsetY) &&
    isFiniteNumber(value.blur) &&
    isColor(value.color)
  );
}

function isShapeAppearance(value: unknown): boolean {
  return (
    isRecord(value) && validLayerCompatibility(value) &&
    isFill(value.fill) &&
    isStroke(value.stroke) &&
    isShadow(value.shadow) &&
    (value.cornerRadius === undefined || isFiniteNumber(value.cornerRadius))
  );
}

function isResponsiveRules(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  if (value.constraints !== undefined) {
    if (
      !isRecord(value.constraints) ||
      !isOneOf(value.constraints.horizontal, [
        "left",
        "right",
        "center",
        "stretch",
        "scale",
      ]) ||
      !isOneOf(value.constraints.vertical, [
        "top",
        "bottom",
        "center",
        "stretch",
        "scale",
      ])
    ) {
      return false;
    }
  }

  if (value.flowSizing !== undefined) {
    if (
      !isRecord(value.flowSizing) ||
      !isOneOf(value.flowSizing.width, ["fixed", "hug", "fill"]) ||
      !isOneOf(value.flowSizing.height, ["fixed", "hug", "fill"])
    ) {
      return false;
    }
  }

  return true;
}

function isLayerBase(value: Record<string, unknown>): boolean {
  return (
    isString(value.layerId) &&
    isString(value.pageId) &&
    (value.parentLayerId === null || isString(value.parentLayerId)) &&
    isFiniteNumber(value.siblingOrder) &&
    isString(value.name) &&
    isBoolean(value.visible) &&
    isBoolean(value.locked) &&
    isFiniteNumber(value.opacityPercent) &&
    isRecord(value.transform) &&
    isFiniteNumber(value.transform.x) &&
    isFiniteNumber(value.transform.y) &&
    isFiniteNumber(value.transform.rotationDegrees) &&
    (value.logicalDescendantId === undefined ||
      isString(value.logicalDescendantId)) &&
    (value.responsiveRules === undefined ||
      isResponsiveRules(value.responsiveRules))
  );
}

function isFrameLayout(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  if (value.kind === "free") {
    return true;
  }
  return (
    value.kind === "auto" &&
    isOneOf(value.direction, ["horizontal", "vertical"]) &&
    isRecord(value.padding) &&
    isFiniteNumber(value.padding.top) &&
    isFiniteNumber(value.padding.right) &&
    isFiniteNumber(value.padding.bottom) &&
    isFiniteNumber(value.padding.left) &&
    isFiniteNumber(value.gap) &&
    isOneOf(value.mainAxisAlignment, [
      "start",
      "center",
      "end",
      "space-between",
    ]) &&
    isOneOf(value.crossAxisAlignment, ["start", "center", "end"]) &&
    isOneOf(value.widthSizing, ["fixed", "hug", "fill"]) &&
    isOneOf(value.heightSizing, ["fixed", "hug", "fill"])
  );
}

function isVectorAnchor(value: unknown): boolean {
  return (
    isRecord(value) &&
    isPoint(value.point) &&
    (value.incomingHandle === null || isPoint(value.incomingHandle)) &&
    (value.outgoingHandle === null || isPoint(value.outgoingHandle)) &&
    isOneOf(value.type, ["corner", "smooth"])
  );
}

function isVectorSubpath(value: unknown): boolean {
  return (
    isRecord(value) &&
    isBoolean(value.closed) &&
    isArrayOf(value.anchors, isVectorAnchor)
  );
}

function isComponentOverride(value: unknown): boolean {
  if (!isRecord(value) || !isString(value.descendantId)) {
    return false;
  }
  switch (value.property) {
    case "text":
    case "image-source":
      return isString(value.value);
    case "solid-fill":
      return isColor(value.value);
    case "visibility":
      return isBoolean(value.value);
    default:
      return false;
  }
}

function isPrototypeAnimation(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  if (value.kind === "instant") {
    return true;
  }
  return (
    isOneOf(value.kind, [
      "dissolve",
      "slide-left",
      "slide-right",
      "smart-animate",
    ]) &&
    isFiniteNumber(value.durationMs) &&
    isOneOf(value.easing, ["linear", "ease-in-out"])
  );
}

function isOverlayAnimation(value: unknown): boolean {
  return (
    isRecord(value) &&
    isOneOf(value.kind, ["instant", "dissolve"]) &&
    (value.durationMs === undefined || isFiniteNumber(value.durationMs)) &&
    (value.easing === undefined ||
      isOneOf(value.easing, ["linear", "ease-in-out"]))
  );
}

function isPrototypeAction(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  switch (value.kind) {
    case "navigate-to":
      return isString(value.destinationFrameId) &&
        isPrototypeAnimation(value.animation);
    case "back":
      return isPrototypeAnimation(value.animation);
    case "open-overlay":
      return (
        isString(value.destinationFrameId) &&
        isRecord(value.position) &&
        (value.position.kind === "centered" ||
          (value.position.kind === "explicit" &&
            isFiniteNumber(value.position.x) &&
            isFiniteNumber(value.position.y))) &&
        isFiniteNumber(value.dimmingPercent) &&
        isBoolean(value.closeOnOutsideClick) &&
        isOverlayAnimation(value.animation)
      );
    case "close-overlay":
      return isOverlayAnimation(value.animation);
    case "change-variant":
      return isString(value.memberId);
    default:
      return false;
  }
}

function isAuthoredLayer(value: unknown): boolean {
  if (!isRecord(value) || !validLayerCompatibility(value) || !isLayerBase(value)) {
    return false;
  }

  switch (value.kind) {
    case "frame":
    case "component-definition":
      return (
        (value.kind !== "component-definition" ||
          isString(value.definitionId)) &&
        isSize(value.size) &&
        isFill(value.background) &&
        isStroke(value.stroke) &&
        isShadow(value.shadow) &&
        isFiniteNumber(value.cornerRadius) &&
        isBoolean(value.clipContent) &&
        isFrameLayout(value.layout)
      );
    case "group":
      return true;
    case "rectangle":
    case "ellipse":
      return isSize(value.size) && isShapeAppearance(value.appearance);
    case "polygon":
      return (
        isSize(value.size) &&
        isFiniteNumber(value.sides) &&
        isShapeAppearance(value.appearance)
      );
    case "line":
      return (
        isPoint(value.start) &&
        isPoint(value.end) &&
        isStroke(value.stroke)
      );
    case "vector-path":
      return (
        isArrayOf(value.subpaths, isVectorSubpath) &&
        isShapeAppearance(value.appearance)
      );
    case "text":
      return (
        isString(value.text) &&
        isRecord(value.style) &&
        isOneOf(value.style.family, ["sans-serif", "serif", "monospace"]) &&
        isOneOf(value.style.weight, ["regular", "bold"]) &&
        isBoolean(value.style.italic) &&
        isFiniteNumber(value.style.fontSize) &&
        isFiniteNumber(value.style.lineHeightPercent) &&
        isFiniteNumber(value.style.letterSpacing) &&
        isOneOf(value.style.horizontalAlignment, ["left", "center", "right", "justify"]) &&
        isColor(value.style.color) &&
        isOneOf(value.widthMode, ["auto", "fixed"]) &&
        (value.fixedWidth === null || isFiniteNumber(value.fixedWidth))
      );
    case "image":
      return (
        isString(value.sourceId) &&
        isSize(value.size) &&
        isOneOf(value.fitting, ["contain", "cover"]) &&
        isPoint(value.cropSourceOffset) &&
        isStroke(value.stroke) &&
        isShadow(value.shadow)
      );
    case "boolean":
      return (
        isOneOf(value.operation, ["union", "subtract", "intersect", "exclude"]) &&
        isArrayOf(value.operandLayerIds, isString) &&
        isShapeAppearance(value.appearance)
      );
    case "mask-group":
      return (
        isString(value.boundaryLayerId) &&
        isArrayOf(value.contentLayerIds, isString)
      );
    case "component-instance":
      return (
        isRecord(value.component) &&
        ((value.component.kind === "definition" &&
          isString(value.component.definitionId)) ||
          (value.component.kind === "variant-member" &&
            isString(value.component.familyId) &&
            isString(value.component.memberId))) &&
        (value.sizeOverride === undefined || validInstanceSizeOverride(value.sizeOverride)) &&
        isArrayOf(value.overrides, isComponentOverride)
      );
    default:
      return false;
  }
}

function isDesignPage(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.pageId) &&
    isString(value.name) &&
    isArrayOf(value.guides, (guide): guide is Record<string, unknown> => {
      return (
        isRecord(guide) &&
        isString(guide.guideId) &&
        isOneOf(guide.orientation, ["horizontal", "vertical"]) &&
        isFiniteNumber(guide.coordinate)
      );
    })
  );
}

function isComponentDefinition(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.definitionId) &&
    isString(value.rootLayerId)
  );
}

function isVariantFamily(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.familyId) &&
    isString(value.name) &&
    isString(value.propertyName) &&
    isStringRecord(value.memberValues) &&
    isStringRecord(value.definitionIdsByMemberId) &&
    isString(value.defaultMemberId)
  );
}

function isPrototypeInteraction(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.interactionId) &&
    isString(value.sourceLayerId) &&
    (value.trigger === undefined || value.trigger === "click") &&
    isPrototypeAction(value.action)
  );
}

function isDesignCompositionSnapshot(
  value: unknown,
): value is DesignCompositionSnapshot {
  if (
    !isRecord(value) ||
    !isArrayOf(value.pages, isDesignPage) ||
    !isRecord(value.layers) ||
    !isArrayOf(value.imageSourceIds, isString) ||
    !isRecord(value.componentDefinitions) ||
    !isRecord(value.variantFamilies) ||
    !isRecord(value.prototype)
  ) {
    return false;
  }

  if (
    !Object.entries(value.layers).every(
      ([key, layer]) =>
        isAuthoredLayer(layer) &&
        isRecord(layer) &&
        layer.layerId === key,
    )
  ) {
    return false;
  }

  if (
    !Object.entries(value.componentDefinitions).every(
      ([key, definition]) =>
        isComponentDefinition(definition) &&
        isRecord(definition) &&
        definition.definitionId === key,
    )
  ) {
    return false;
  }

  if (
    !Object.entries(value.variantFamilies).every(
      ([key, family]) =>
        isVariantFamily(family) &&
        isRecord(family) &&
        family.familyId === key,
    )
  ) {
    return false;
  }

  for (const family of Object.values(value.variantFamilies)) {
    if (
      !isRecord(family) ||
      !isStringRecord(family.memberValues) ||
      !isStringRecord(family.definitionIdsByMemberId)
    ) {
      return false;
    }
    const memberValues = family.memberValues;
    if (!Object.hasOwn(memberValues, family.defaultMemberId as string)) {
      return false;
    }
    for (const [memberId, definitionId] of Object.entries(
      family.definitionIdsByMemberId,
    )) {
      const definition = value.componentDefinitions[definitionId];
      if (
        !Object.hasOwn(memberValues, memberId) ||
        !isRecord(definition) ||
        definition.definitionId !== definitionId
      ) {
        return false;
      }
    }
    if (
      Object.keys(memberValues).length !==
      Object.keys(family.definitionIdsByMemberId).length
    ) {
      return false;
    }
  }

  if (
    (value.prototype.startFrameId !== null &&
      !isString(value.prototype.startFrameId)) ||
    !isRecord(value.prototype.interactions) ||
    !Object.entries(value.prototype.interactions).every(
      ([key, interaction]) =>
        isPrototypeInteraction(interaction) &&
        isRecord(interaction) &&
        interaction.interactionId === key,
    )
  ) {
    return false;
  }

  return true;
}

class SavedStateUnavailableError extends Error {
  public readonly statusCode = 404;
  public readonly code = "RESOURCE_NOT_FOUND";

  public constructor() {
    super("The requested saved state is unavailable.");
    this.name = "SavedStateUnavailableError";
  }
}

function savedStateUnavailable(): SavedStateUnavailableError {
  return new SavedStateUnavailableError();
}

export class SavedRevisionRetrievalProcessor {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly dataStore: SQLiteDatastore,
  ) {}

  public async readSelectedDocument(
    documentId: AuthoredDocumentIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<SavedDocumentTransportResponse> {
    // 
    const decision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        authenticationEvidence,
        documentId,
        "read_document",
      );

    if (decision !== "permitted") {
      throw savedStateUnavailable();
    }

    const document = await this.dataStore.findDocument(documentId);
    if (document === null) {
      throw savedStateUnavailable();
    }

    const revision = await this.dataStore.findCurrentRevision(documentId);
    if (
      revision === null ||
      revision.documentId !== document.documentId ||
      revision.revisionId !== document.currentRevisionId ||
      !isDesignCompositionSnapshot(revision.design)
    ) {
      throw savedStateUnavailable();
    }

    return {
      documentId: revision.documentId,
      name: document.name,
      revisionId: revision.revisionId,
      design: revision.design,
    };
  }

  public async readSavedRevision(
    documentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<SavedDocumentTransportResponse> {
    // 
    const revisionDecision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        authenticationEvidence,
        revisionId,
        "read_saved_revision",
      );

    if (revisionDecision !== "permitted") {
      throw savedStateUnavailable();
    }

    const documentDecision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        authenticationEvidence,
        documentId,
        "read_document",
      );

    if (documentDecision !== "permitted") {
      throw savedStateUnavailable();
    }

    const document = await this.dataStore.findDocument(documentId);
    if (document === null) {
      throw savedStateUnavailable();
    }

    const revision = await this.dataStore.findRevision(documentId, revisionId);
    if (
      revision === null ||
      revision.documentId !== document.documentId ||
      revision.revisionId !== revisionId ||
      !isDesignCompositionSnapshot(revision.design)
    ) {
      throw savedStateUnavailable();
    }

    return {
      documentId: revision.documentId,
      name: document.name,
      revisionId: revision.revisionId,
      design: revision.design,
    };
  }
}

// 
