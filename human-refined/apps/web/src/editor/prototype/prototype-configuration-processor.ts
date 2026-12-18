import { isCanvasScreen } from "../../../../../packages/design-core/scene/canvas-sections";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import type {
  PrototypeConnectionValidation,
  PrototypeInteractionDraft,
  UseEditorUiStoreAccess,
} from "../../contracts/editor-state";
import type { RuntimeIssue } from "../../contracts/http";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  ComponentVariantMemberIdentity,
  PrototypeAction,
  PrototypeActionKind,
  PrototypeAnimation,
  PrototypeInteractionIdentity,
  PrototypeTrigger,
} from "../../models/design-primitives";
import type {
  AuthoredDesignLayerRecord,
  AuthoredEllipseLayer,
  AuthoredFrameLayer,
  AuthoredImageLayer,
  AuthoredRectangleLayer,
} from "../../models/authored-design";
import type {
  AuthoredPrototypeInteraction,
  ComponentVariantFamilyRecord,
  DesignCompositionSnapshot,
  PrototypeInteractionRecord,
} from "../../models/design-composition";
import type { EditorLayerSelectionReference } from "../../models/runtime-projections";

export type PrototypeConnectionProposal = Exclude<
  Parameters<UseEditorUiStoreAccess["setPrototypeConnectionProposal"]>[0],
  null
>;

export type PrototypeInteractionSetting =
  | "action"
  | "destinationFrameId"
  | "animation"
  | "position"
  | "dimmingPercent"
  | "closeOnOutsideClick"
  | "memberId"
  | "trigger";

export type PrototypeNumericInteractionField =
  | "x"
  | "y"
  | "dimmingPercent"
  | "durationMs";

export interface PrototypeDestinationPageGroup {
  pageId: AuthoredDesignPageIdentity;
  pageName: string;
  destinations: Array<{
    frameId: AuthoredDesignLayerIdentity;
    name: string;
  }>;
}

export interface PrototypeEligibilityCleanupPlan {
  startFrameId: AuthoredDesignLayerIdentity | null;
  interactions: Record<string, PrototypeInteractionRecord>;
}

export interface PrototypePageDeletionCommand {
  proposedDesign: DesignCompositionSnapshot;
}

export type PrototypeConnectionCommitResult =
  | {
      accepted: true;
      interactionId: PrototypeInteractionIdentity;
    }
  | {
      accepted: false;
      issue: RuntimeIssue;
    };

export type PrototypeInteractionUpdateResult =
  | {
      accepted: true;
      interaction: AuthoredPrototypeInteraction;
      feedback?: RuntimeIssue;
    }
  | {
      accepted: false;
      issue: RuntimeIssue;
    };

export type PrototypeInteractionDraftUpdateResult =
  | { accepted: true; draft: PrototypeInteractionDraft }
  | { accepted: false; issue: RuntimeIssue };

export type PrototypeInteractionDraftCommitResult =
  | { accepted: true; interaction: AuthoredPrototypeInteraction }
  | { accepted: false; issue: RuntimeIssue };

export type PrototypeNumericDraftCommitResult =
  | {
      accepted: true;
      interaction: AuthoredPrototypeInteraction;
    }
  | {
      accepted: false;
      issue: RuntimeIssue;
    };

export type PrototypeStartFrameUpdateResult =
  | { accepted: true }
  | { accepted: false; issue: RuntimeIssue };

export interface SmartAnimateValidationResult {
  animation: PrototypeAnimation;
  matchedPairs: Array<{
    sourceLayerId: AuthoredDesignLayerIdentity;
    destinationLayerId: AuthoredDesignLayerIdentity;
  }>;
  unmatchedSourceLayerIds: AuthoredDesignLayerIdentity[];
  unmatchedDestinationLayerIds: AuthoredDesignLayerIdentity[];
  limitation: string | null;
}

export type UngroupedInteractionReconciliationResult =
  | {
      accepted: true;
      prototype: DesignCompositionSnapshot["prototype"];
    }
  | {
      accepted: false;
      issue: RuntimeIssue;
    };

type SmartAnimateLayer =
  | AuthoredRectangleLayer
  | AuthoredEllipseLayer
  | AuthoredImageLayer;

function makeIssue(code: string, message: string): RuntimeIssue {
  return {
    code,
    message,
    correlationId: globalThis.crypto.randomUUID(),
  };
}

function findLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord | undefined {
  const direct = design.layers[layerId]; return direct?.layerId === layerId ? direct : Object.values(design.layers).find(layer => layer.layerId === layerId);
}

function isOrdinaryTopLevelFrame(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord | undefined,
): layer is AuthoredFrameLayer {
  return (
    layer !== undefined &&
    layer.kind === "frame" &&
    isCanvasScreen(design, layer)
  );
}

function hasForbiddenAncestor(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
): boolean {
  let parentLayerId = layer.parentLayerId;

  while (parentLayerId !== null) {
    const parent = findLayer(design, parentLayerId);

    if (
      parent === undefined ||
      parent.kind === "component-definition" ||
      parent.kind === "component-instance"
    ) {
      return true;
    }

    parentLayerId = parent.parentLayerId;
  }

  return false;
}

function rootLayer(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
): AuthoredDesignLayerRecord | undefined {
  let current = layer;

  while (current.parentLayerId !== null) {
    const parent = findLayer(design, current.parentLayerId);

    if (parent === undefined) {
      return undefined;
    }

    if (parent.kind === "frame" && parent.containerRole === "section") return current;
    current = parent;
  }

  return current;
}

function isEligiblePrototypeSource(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord | undefined,
): layer is AuthoredDesignLayerRecord {
  if (layer === undefined) {
    return false;
  }

  if (isOrdinaryTopLevelFrame(design, layer)) {
    return true;
  }

  if (
    layer.parentLayerId === null ||
    hasForbiddenAncestor(design, layer)
  ) {
    return false;
  }

  return rootLayer(design, layer)?.kind === "frame";
}

function containingScreenFrame(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
): AuthoredFrameLayer | undefined {
  if (isOrdinaryTopLevelFrame(design, layer)) {
    return layer;
  }

  const root = rootLayer(design, layer);
  return isOrdinaryTopLevelFrame(design, root) ? root : undefined;
}

function findVariantMember(
  design: DesignCompositionSnapshot,
  memberId: string,
): {
  family: ComponentVariantFamilyRecord;
  memberId: ComponentVariantMemberIdentity;
} | undefined {
  for (const family of Object.values(design.variantFamilies)) {
    if (Object.prototype.hasOwnProperty.call(family.memberValues, memberId)) {
      // Membership in the authored family record proves this is a member identity.
      return {
        family,
        memberId: memberId as ComponentVariantMemberIdentity,
      };
    }
  }

  return undefined;
}

function isEligiblePrototypeInteraction(
  design: DesignCompositionSnapshot,
  interaction: PrototypeInteractionRecord,
): boolean {
  const source = findLayer(design, interaction.sourceLayerId);

  if (!isEligiblePrototypeSource(design, source)) {
    return false;
  }

  switch (interaction.action.kind) {
    case "navigate-to":
    case "open-overlay":
      return isOrdinaryTopLevelFrame(design,
        findLayer(design, interaction.action.destinationFrameId),
      );
    case "change-variant":
      return (
        source.kind === "component-instance" &&
        source.component.kind === "variant-member" &&
        findVariantMember(design, interaction.action.memberId)?.family
          .familyId === source.component.familyId
      );
    case "back":
    case "close-overlay":
      return true;
  }
}

function reconciledPrototype(
  design: DesignCompositionSnapshot,
): DesignCompositionSnapshot["prototype"] {
  const startFrameId =
    design.prototype.startFrameId !== null &&
    isOrdinaryTopLevelFrame(design,
      findLayer(design, design.prototype.startFrameId),
    )
      ? design.prototype.startFrameId
      : null;

  const interactions: Record<string, PrototypeInteractionRecord> = {};

  for (const [key, interaction] of Object.entries(
    design.prototype.interactions,
  )) {
    if (isEligiblePrototypeInteraction(design, interaction)) {
      interactions[key] = interaction;
    }
  }

  return { startFrameId, interactions };
}

function actionAnimation(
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

function replaceActionAnimation(
  action: PrototypeAction,
  animation: PrototypeAnimation,
): PrototypeAction | undefined {
  switch (action.kind) {
    case "navigate-to":
    case "back":
      return { ...action, animation };
    case "open-overlay":
    case "close-overlay":
      if (animation.kind === "instant") {
        return {
          ...action,
          animation: { kind: "instant" },
        };
      }

      if (animation.kind === "dissolve") {
        return {
          ...action,
          animation: {
            kind: "dissolve",
            durationMs: animation.durationMs,
            easing: animation.easing,
          },
        };
      }

      return undefined;
    case "change-variant":
      return undefined;
  }
}

function isPrototypeActionKind(value: unknown): value is PrototypeActionKind {
  return (
    value === "navigate-to" ||
    value === "back" ||
    value === "open-overlay" ||
    value === "close-overlay" ||
    value === "change-variant"
  );
}

function readFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value !== "string" || value.trim() === "") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseAnimation(value: unknown): PrototypeAnimation | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as Record<string, unknown>;

  if (candidate.kind === "instant") {
    return { kind: "instant" };
  }

  if (
    candidate.kind !== "dissolve" &&
    candidate.kind !== "slide-left" &&
    candidate.kind !== "slide-right" &&
    candidate.kind !== "smart-animate"
  ) {
    return undefined;
  }

  const durationMs = readFiniteNumber(candidate.durationMs);
  const easing = candidate.easing;

  if (
    durationMs === undefined ||
    durationMs < 100 ||
    durationMs > 1000 ||
    (easing !== "linear" && easing !== "ease-in-out")
  ) {
    return undefined;
  }

  return {
    kind: candidate.kind,
    durationMs,
    easing,
  };
}

function sortLayersByTreeOrder(
  layers: AuthoredDesignLayerRecord[],
): AuthoredDesignLayerRecord[] {
  return [...layers].sort((left, right) => {
    if (left.siblingOrder !== right.siblingOrder) {
      return left.siblingOrder - right.siblingOrder;
    }

    return left.layerId < right.layerId
      ? -1
      : left.layerId > right.layerId
        ? 1
        : 0;
  });
}

function isSmartAnimateLayer(
  layer: AuthoredDesignLayerRecord,
): layer is SmartAnimateLayer {
  if (!layer.visible) {
    return false;
  }

  switch (layer.kind) {
    case "rectangle":
    case "ellipse":
      return (
        (layer.appearance.stroke === null || layer.appearance.stroke.enabled === false) &&
        (layer.appearance.shadow === null || layer.appearance.shadow.enabled === false) &&
        (layer.appearance.fill?.kind !== "linear-gradient" ||
          !layer.appearance.fill.enabled)
      );
    case "image":
      return (layer.stroke === null || layer.stroke.enabled === false) &&
        (layer.shadow === null || layer.shadow.enabled === false);
    default:
      return false;
  }
}

function compatibleSmartAnimatePair(
  source: SmartAnimateLayer,
  destination: SmartAnimateLayer,
): boolean {
  if (source.kind !== destination.kind) {
    return false;
  }

  if (source.kind === "image" && destination.kind === "image") {
    return (
      source.sourceId === destination.sourceId &&
      source.fitting === destination.fitting &&
      source.cropSourceOffset.x === destination.cropSourceOffset.x &&
      source.cropSourceOffset.y === destination.cropSourceOffset.y
    );
  }

  return source.kind === "rectangle" || source.kind === "ellipse";
}

function countNames(
  layers: AuthoredDesignLayerRecord[],
): Map<string, number> {
  const counts = new Map<string, number>();

  for (const layer of layers) {
    counts.set(layer.name, (counts.get(layer.name) ?? 0) + 1);
  }

  return counts;
}

export class PrototypeConfigurationProcessor {
  private readCurrentDesign(): DesignCompositionSnapshot {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      throw new Error("Prototype configuration requires an open design.");
    }

    return projection.currentDesign;
  }

  private findInteractionForSource(
    design: DesignCompositionSnapshot,
    sourceId: AuthoredDesignLayerIdentity,
  ): PrototypeInteractionRecord | undefined {
    return Object.values(design.prototype.interactions).find(
      (interaction) => interaction.sourceLayerId === sourceId,
    );
  }

  private setPrototypeSourceContext(
    sourceId: AuthoredDesignLayerIdentity,
    pageId: AuthoredDesignPageIdentity,
  ): void {
    const selection: EditorLayerSelectionReference[] = [
      { kind: "authored-layer", layerId: sourceId },
    ];

    useEditorUiStore.setState((state) => {
      const continuity = { ...state.continuity };
      delete continuity.selectedPrototypeInteractionId;

      return {
        prototypeSourceLayerId: sourceId,
        continuity: {
          ...continuity,
          activePageId: pageId,
          selection,
        },
      };
    });

    useEditorUiStore
      .getState()
      .setPrototypeConnectionProposal(null);
  }

  reconcileInsertedInteractions(before: DesignCompositionSnapshot, candidate: DesignCompositionSnapshot): DesignCompositionSnapshot {
    const interactions = { ...candidate.prototype.interactions }; let changed = false;
    for (const [id, interaction] of Object.entries(interactions)) {
      if (before.prototype.interactions[id] === interaction) continue;
      if (!isEligiblePrototypeInteraction(candidate, interaction)) { delete interactions[id]; changed = true; }
    }
    return changed ? { ...candidate, prototype: { ...candidate.prototype, interactions } } : candidate;
  }

  getEligibleDestinations(): PrototypeDestinationPageGroup[] {
    const design = this.readCurrentDesign();

    return design.pages.map((page) => ({
      pageId: page.pageId,
      pageName: page.name,
      destinations: sortLayersByTreeOrder(
        Object.values(design.layers).filter(
          (layer) =>
            layer.pageId === page.pageId &&
            isOrdinaryTopLevelFrame(design, layer),
        ),
      ).map((frame) => ({
        frameId: frame.layerId,
        name: frame.name,
      })),
    }));
  }

  reconcileEligibilityChanges(
    proposedDesign: DesignCompositionSnapshot,
  ): DesignCompositionSnapshot {
    return {
      ...proposedDesign,
      prototype: reconciledPrototype(proposedDesign),
    };
  }

  cleanupDeletedReferences(
    baseDesign: DesignCompositionSnapshot,
    proposedDesign: DesignCompositionSnapshot,
  ):
    | { accepted: true; command: DesignCompositionSnapshot }
    | { accepted: false; issue: RuntimeIssue } {
    const projection = useDesignStore.getState().getOpenDesignDraftProjection();
    if (projection === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for deletion cleanup.",
        ),
      };
    }
    if (projection.currentDesign !== baseDesign) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_deletion_stale",
          "The design changed before deletion cleanup completed.",
        ),
      };
    }

    return {
      accepted: true,
      command: {
        ...proposedDesign,
        prototype: reconciledPrototype(proposedDesign),
      },
    };
  }

  cleanupDeletedPageReferences(
    pageId: AuthoredDesignPageIdentity,
    proposedDesign: DesignCompositionSnapshot,
  ):
    | { accepted: true; command: PrototypePageDeletionCommand }
    | { accepted: false; issue: RuntimeIssue } {
    const currentDesign = useDesignStore
      .getState()
      .getOpenDesignDraftProjection()?.currentDesign;

    if (currentDesign === undefined || currentDesign === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for page deletion cleanup.",
        ),
      };
    }

    if (!currentDesign.pages.some((page) => page.pageId === pageId)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_page_missing",
          "The page no longer exists in the open design.",
        ),
      };
    }

    if (proposedDesign.pages.some((page) => page.pageId === pageId)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_page_deletion_proposal_incomplete",
          "The proposed composition still contains the page being deleted.",
        ),
      };
    }

    const deletedLayerIds = new Set(
      Object.values(currentDesign.layers)
        .filter((layer) => layer.pageId === pageId)
        .map((layer) => layer.layerId),
    );
    if (
      Object.values(proposedDesign.layers).some((layer) =>
        deletedLayerIds.has(layer.layerId),
      )
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_page_deletion_proposal_incomplete",
          "The proposed composition still contains authored layers from the page being deleted.",
        ),
      };
    }
    const deletedDefinitionIds = new Set(
      Object.values(currentDesign.componentDefinitions)
        .filter((definition) => deletedLayerIds.has(definition.rootLayerId))
        .map((definition) => definition.definitionId),
    );
    if (
      Object.values(proposedDesign.componentDefinitions).some((definition) =>
        deletedDefinitionIds.has(definition.definitionId),
      )
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_page_deletion_proposal_incomplete",
          "The proposed composition still contains component definitions from the page being deleted.",
        ),
      };
    }
    const deletedMemberIds = new Set<string>();
    const variantFamilies: DesignCompositionSnapshot["variantFamilies"] = {};
    const currentDefinitionIds = new Set(
      Object.values(currentDesign.componentDefinitions).map(
        (definition) => definition.definitionId,
      ),
    );

    for (const [familyId, family] of Object.entries(currentDesign.variantFamilies)) {
      const memberIds = Object.keys(family.memberValues);
      const hasUnmappedMembers = memberIds.some(
        (memberId) => {
          const definitionId = family.definitionIdsByMemberId[memberId];
          return (
            definitionId === undefined ||
            !currentDefinitionIds.has(definitionId)
          );
        },
      );
      const hasOrphanedDefinitionMappings = Object.keys(
        family.definitionIdsByMemberId,
      ).some((memberId) => !memberIds.includes(memberId));
      if (
        deletedDefinitionIds.size > 0 &&
        (hasUnmappedMembers || hasOrphanedDefinitionMappings)
      ) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_variant_mapping_incomplete",
            `Variant family "${family.name}" has incomplete member-to-definition mappings, so page deletion cannot be validated safely.`,
          ),
        };
      }
      const removedMembers = memberIds.filter((memberId) => {
        const definitionId = family.definitionIdsByMemberId[memberId];
        return definitionId !== undefined && deletedDefinitionIds.has(definitionId);
      });

      if (removedMembers.length === 0) {
        variantFamilies[familyId] = family;
        continue;
      }

      removedMembers.forEach((memberId) => deletedMemberIds.add(memberId));
      if (removedMembers.length === Object.keys(family.memberValues).length) {
        continue;
      }

      if (removedMembers.includes(family.defaultMemberId)) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_variant_default_would_be_deleted",
            `Page deletion would remove the default member of variant family "${family.name}" while other members remain.`,
          ),
        };
      }

      const memberValues = { ...family.memberValues };
      const definitionIdsByMemberId = { ...family.definitionIdsByMemberId };
      for (const memberId of removedMembers) {
        delete memberValues[memberId];
        delete definitionIdsByMemberId[memberId];
      }
      variantFamilies[familyId] = {
        ...family,
        memberValues,
        definitionIdsByMemberId,
      };
    }

    const interactions: Record<string, PrototypeInteractionRecord> = {};
    for (const [interactionId, interaction] of Object.entries(
      proposedDesign.prototype.interactions,
    )) {
      if (deletedLayerIds.has(interaction.sourceLayerId)) {
        continue;
      }

      if (
        (interaction.action.kind === "navigate-to" ||
          interaction.action.kind === "open-overlay") &&
        deletedLayerIds.has(interaction.action.destinationFrameId)
      ) {
        continue;
      }

      if (
        interaction.action.kind === "change-variant" &&
        deletedMemberIds.has(interaction.action.memberId)
      ) {
        continue;
      }

      interactions[interactionId] = interaction;
    }

    return {
      accepted: true,
      command: {
        proposedDesign: {
          ...proposedDesign,
          variantFamilies,
          prototype: {
            startFrameId:
              proposedDesign.prototype.startFrameId !== null &&
              deletedLayerIds.has(proposedDesign.prototype.startFrameId)
              ? null
              : proposedDesign.prototype.startFrameId,
            interactions,
          },
        },
      },
    };
  }

  selectEligibleSource(
    candidateSource: AuthoredDesignLayerIdentity,
  ): { accepted: boolean; issue?: RuntimeIssue } {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for prototype source selection.",
        ),
      };
    }

    const source = findLayer(projection.currentDesign, candidateSource);

    if (!isEligiblePrototypeSource(projection.currentDesign, source)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_ineligible",
          "Prototype interactions can be owned only by eligible authored sources or instance roots.",
        ),
      };
    }

    this.setPrototypeSourceContext(source.layerId, source.pageId);
    useEditorUiStore.getState().setPrototypeInteractionDraft(null);
    return { accepted: true };
  }

  enterPrototypeMode(): void {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    useEditorUiStore.setState((state) => {
      const selection = state.continuity.selection ?? [];
      const selectedLayerId =
        selection.length === 1 && selection[0]?.kind === "authored-layer"
          ? selection[0].layerId
          : undefined;
      const selectedLayer =
        projection === null || selectedLayerId === undefined
          ? undefined
          : findLayer(projection.currentDesign, selectedLayerId);

      return {
        ...(projection !== null &&
        isEligiblePrototypeSource(projection.currentDesign, selectedLayer)
          ? { prototypeSourceLayerId: selectedLayer.layerId }
          : {}),
        continuity: {
          ...state.continuity,
          mode: "prototype",
        },
      };
    });
  }

  canStartConnection(sourceLayerId: AuthoredDesignLayerIdentity): boolean {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return false;
    }

    const design = projection.currentDesign;
    return (
      isEligiblePrototypeSource(design, findLayer(design, sourceLayerId)) &&
      this.findInteractionForSource(design, sourceLayerId) === undefined &&
      Object.keys(design.prototype.interactions).length < 50
    );
  }

  beginInteractionDraft(
    sourceLayerId: AuthoredDesignLayerIdentity,
  ): { started: boolean; issue?: RuntimeIssue } {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        started: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for prototype interaction configuration.",
        ),
      };
    }

    const design = projection.currentDesign;
    const source = findLayer(design, sourceLayerId);

    if (!isEligiblePrototypeSource(design, source)) {
      return {
        started: false,
        issue: makeIssue(
          "prototype_source_ineligible",
          "The selected layer cannot own a prototype interaction.",
        ),
      };
    }

    if (this.findInteractionForSource(design, sourceLayerId) !== undefined) {
      return {
        started: false,
        issue: makeIssue(
          "prototype_source_already_connected",
          "This source already owns a prototype interaction.",
        ),
      };
    }

    if (Object.keys(design.prototype.interactions).length >= 50) {
      return {
        started: false,
        issue: makeIssue(
          "prototype_interaction_limit",
          "A design can contain no more than 50 prototype interactions.",
        ),
      };
    }

    this.setPrototypeSourceContext(source.layerId, source.pageId);
    useEditorUiStore.getState().setPrototypeInteractionDraft(null);
    useEditorUiStore.getState().setPrototypeInteractionDraft({
      sourceLayerId,
      actionKind: null,
      destinationFrameId: null,
      memberId: null,
      trigger: "click",
    });

    return { started: true };
  }

  updateInteractionDraftSetting(
    sourceId: AuthoredDesignLayerIdentity,
    setting: "action" | "destinationFrameId" | "memberId",
    value: unknown,
  ): PrototypeInteractionDraftUpdateResult {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();
    const draft = useEditorUiStore.getState().prototypeInteractionDraft;

    if (projection === null || draft === null || draft.sourceLayerId !== sourceId) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_interaction_draft_missing",
          "The selected source has no active prototype interaction draft.",
        ),
      };
    }

    const design = projection.currentDesign;
    const source = findLayer(design, sourceId);

    if (!isEligiblePrototypeSource(design, source)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_ineligible",
          "The interaction source is no longer eligible.",
        ),
      };
    }

    if (this.findInteractionForSource(design, sourceId) !== undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_already_connected",
          "This source already owns a prototype interaction.",
        ),
      };
    }

    let updated: PrototypeInteractionDraft;

    if (setting === "action") {
      if (!isPrototypeActionKind(value)) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_action_invalid",
            "Choose a supported prototype action.",
          ),
        };
      }

      if (
        value === "change-variant" &&
        (source.kind !== "component-instance" ||
          source.component.kind !== "variant-member")
      ) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_variant_source_invalid",
            "Change variant is available only for an instance linked to a variant family.",
          ),
        };
      }

      updated = {
        ...draft,
        actionKind: value,
        destinationFrameId:
          value === "navigate-to" || value === "open-overlay"
            ? draft.destinationFrameId
            : null,
        memberId:
          value === "change-variant" ? draft.memberId : null,
      };
    } else if (setting === "destinationFrameId") {
      if (
        (draft.actionKind !== "navigate-to" &&
          draft.actionKind !== "open-overlay") ||
        typeof value !== "string"
      ) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_setting_inapplicable",
            "Choose an action with a destination before selecting a destination frame.",
          ),
        };
      }

      const target = Object.values(design.layers).find(
        (layer) => layer.layerId === value,
      );

      if (!isOrdinaryTopLevelFrame(design, target)) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_destination_invalid",
            "The destination must be an ordinary top-level frame.",
          ),
        };
      }

      updated = { ...draft, destinationFrameId: target.layerId };
    } else {
      if (
        draft.actionKind !== "change-variant" ||
        source.kind !== "component-instance" ||
        source.component.kind !== "variant-member" ||
        typeof value !== "string"
      ) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_setting_inapplicable",
            "Variant selection applies only to a Change variant draft on an instance.",
          ),
        };
      }

      const member = findVariantMember(design, value);
      if (member === undefined || member.family.familyId !== source.component.familyId) {
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_variant_invalid",
            "Choose a member from the source instance’s variant family.",
          ),
        };
      }

      updated = { ...draft, memberId: member.memberId };
    }

    useEditorUiStore.getState().setPrototypeInteractionDraft(updated);
    return { accepted: true, draft: updated };
  }

  commitInteractionDraft(): PrototypeInteractionDraftCommitResult {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();
    const draft = useEditorUiStore.getState().prototypeInteractionDraft;

    if (projection === null || draft === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_interaction_draft_missing",
          "There is no active prototype interaction draft to commit.",
        ),
      };
    }

    const design = projection.currentDesign;
    const source = findLayer(design, draft.sourceLayerId);
    if (!isEligiblePrototypeSource(design, source)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_ineligible",
          "The interaction source is no longer eligible.",
        ),
      };
    }
    if (this.findInteractionForSource(design, draft.sourceLayerId) !== undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_already_connected",
          "This source already owns a prototype interaction.",
        ),
      };
    }
    if (Object.keys(design.prototype.interactions).length >= 50) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_interaction_limit",
          "A design can contain no more than 50 prototype interactions.",
        ),
      };
    }

    let action: PrototypeAction;
    switch (draft.actionKind) {
      case "navigate-to":
      case "open-overlay": {
        const destination =
          draft.destinationFrameId === null
            ? undefined
            : findLayer(design, draft.destinationFrameId);
        if (!isOrdinaryTopLevelFrame(design, destination)) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_destination_required",
              "Choose an eligible destination frame before committing the interaction.",
            ),
          };
        }
        action =
          draft.actionKind === "navigate-to"
            ? {
                kind: "navigate-to",
                destinationFrameId: destination.layerId,
                animation: { kind: "instant" },
              }
            : {
                kind: "open-overlay",
                destinationFrameId: destination.layerId,
                position: { kind: "centered" },
                dimmingPercent: 0,
                closeOnOutsideClick: false,
                animation: { kind: "instant" },
              };
        break;
      }
      case "back":
        action = { kind: "back", animation: { kind: "instant" } };
        break;
      case "close-overlay":
        action = {
          kind: "close-overlay",
          animation: { kind: "instant" },
        };
        break;
      case "change-variant": {
        if (
          source.kind !== "component-instance" ||
          source.component.kind !== "variant-member" ||
          draft.memberId === null
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_variant_required",
              "Choose a member of the source instance’s variant family before committing the interaction.",
            ),
          };
        }
        const member = findVariantMember(design, draft.memberId);
        if (
          member === undefined ||
          member.family.familyId !== source.component.familyId
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_variant_invalid",
              "Choose a member from the source instance’s variant family.",
            ),
          };
        }
        action = { kind: "change-variant", memberId: member.memberId };
        break;
      }
      case null:
        return {
          accepted: false,
          issue: makeIssue(
            "prototype_action_required",
            "Choose a prototype action before committing the interaction.",
          ),
        };
    }

    const interaction: PrototypeInteractionRecord = {
      interactionId:
        globalThis.crypto.randomUUID() as PrototypeInteractionIdentity,
      sourceLayerId: source.layerId,
      trigger: draft.trigger,
      action,
    };
    useDesignStore.getState().applyPrototypeConnection(interaction);
    useEditorUiStore.getState().setPrototypeInteractionDraft(null);
    this.selectConnection(interaction.interactionId);
    return { accepted: true, interaction };
  }

  selectConnection(connectionId: PrototypeInteractionIdentity): void {
    const design = this.readCurrentDesign();
    const interaction = design.prototype.interactions[connectionId];

    if (interaction === undefined) {
      throw new Error(
        `Prototype interaction ${connectionId} does not exist in the open design.`,
      );
    }

    const source = findLayer(design, interaction.sourceLayerId);

    if (source === undefined) {
      throw new Error(
        `Prototype source ${interaction.sourceLayerId} does not exist in the open design.`,
      );
    }

    const selection: EditorLayerSelectionReference[] = [
      { kind: "authored-layer", layerId: source.layerId },
    ];

    useEditorUiStore.setState((state) => ({
      prototypeSourceLayerId: source.layerId,
      continuity: {
        ...state.continuity,
        activePageId: source.pageId,
        selection,
        selectedPrototypeInteractionId: interaction.interactionId,
      },
    }));
    useEditorUiStore.getState().setPrototypeInteractionDraft(null);

    useEditorUiStore
      .getState()
      .setPrototypeConnectionProposal(null);
  }

  removeInteraction(connectionId: PrototypeInteractionIdentity): void {
    const design = this.readCurrentDesign();
    if (design.prototype.interactions[connectionId] === undefined) {
      return;
    }

    const next = {
      ...design,
      prototype: {
        ...design.prototype,
        interactions: { ...design.prototype.interactions },
      },
    };
    delete next.prototype.interactions[connectionId];
    useDesignStore.getState().commitValidatedCommand(next);
    useEditorUiStore.setState((state) => {
      const continuity = { ...state.continuity };
      delete continuity.selectedPrototypeInteractionId;
      return { continuity };
    });
  }

  validateConnectionTarget(
    sourceId: AuthoredDesignLayerIdentity,
    candidateTargetId?: AuthoredDesignLayerIdentity,
  ): PrototypeConnectionValidation {
    const targetFields =
      candidateTargetId === undefined
        ? {}
        : { targetFrameId: candidateTargetId };
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        sourceLayerId: sourceId,
        ...targetFields,
        valid: false,
        reason: "No open design is available.",
      };
    }

    const design = projection.currentDesign;
    const source = findLayer(design, sourceId);

    if (!isEligiblePrototypeSource(design, source)) {
      return {
        sourceLayerId: sourceId,
        ...targetFields,
        valid: false,
        reason: "The connection source is not eligible.",
      };
    }

    if (this.findInteractionForSource(design, sourceId) !== undefined) {
      return {
        sourceLayerId: sourceId,
        ...targetFields,
        valid: false,
        reason: "This source already owns a prototype interaction.",
      };
    }

    if (Object.keys(design.prototype.interactions).length >= 50) {
      return {
        sourceLayerId: sourceId,
        ...targetFields,
        valid: false,
        reason: "The design has reached its 50-interaction limit.",
      };
    }

    if (candidateTargetId === undefined) {
      return {
        sourceLayerId: sourceId,
        valid: false,
        reason: "Drop the connector onto an eligible destination frame.",
      };
    }

    if (
      !isOrdinaryTopLevelFrame(design, findLayer(design, candidateTargetId))
    ) {
      return {
        sourceLayerId: sourceId,
        targetFrameId: candidateTargetId,
        valid: false,
        reason: "The destination must be an ordinary top-level frame.",
      };
    }

    return {
      sourceLayerId: sourceId,
      targetFrameId: candidateTargetId,
      valid: true,
    };
  }

  commitPrototypeConnection(
    proposal: PrototypeConnectionProposal,
  ): PrototypeConnectionCommitResult {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for this connection.",
        ),
      };
    }

    if (!proposal.valid || proposal.targetFrameId === undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_connection_invalid",
          proposal.reason ?? "The connection proposal is invalid.",
        ),
      };
    }

    const design = projection.currentDesign;
    const source = findLayer(design, proposal.sourceLayerId);
    const target = findLayer(design, proposal.targetFrameId);

    if (!isEligiblePrototypeSource(design, source)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_ineligible",
          "The connection source is no longer eligible.",
        ),
      };
    }

    if (!isOrdinaryTopLevelFrame(design, target)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_target_ineligible",
          "The indicated destination is no longer an eligible frame.",
        ),
      };
    }

    if (this.findInteractionForSource(design, source.layerId) !== undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_already_connected",
          "This source already owns a prototype interaction.",
        ),
      };
    }

    if (Object.keys(design.prototype.interactions).length >= 50) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_interaction_limit",
          "The design has reached its 50-interaction limit.",
        ),
      };
    }

    const interactionId =
      globalThis.crypto.randomUUID() as PrototypeInteractionIdentity;
    const interaction: PrototypeInteractionRecord = {
      interactionId,
      sourceLayerId: source.layerId,
      trigger: "click",
      action: {
        kind: "navigate-to",
        destinationFrameId: target.layerId,
        animation: { kind: "instant" },
      },
    };

    useDesignStore
      .getState()
      .applyPrototypeConnection(interaction);
    this.selectConnection(interactionId);

    return { accepted: true, interactionId };
  }

  updateInteractionSetting(
    sourceId: AuthoredDesignLayerIdentity,
    setting: PrototypeInteractionSetting,
    value: unknown,
  ): PrototypeInteractionUpdateResult {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for this interaction edit.",
        ),
      };
    }

    const design = projection.currentDesign;
    const existing = this.findInteractionForSource(design, sourceId);
    const source = findLayer(design, sourceId);

    if (existing === undefined || source === undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_interaction_missing",
          "The selected source has no authored prototype interaction.",
        ),
      };
    }

    if (!isEligiblePrototypeSource(design, source)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_source_ineligible",
          "The interaction source is no longer eligible.",
        ),
      };
    }

    let nextAction: PrototypeAction = existing.action;
    let nextTrigger: PrototypeTrigger = existing.trigger ?? "click";

    switch (setting) {
      case "action": {
        const options = typeof value === "object" && value !== null && !Array.isArray(value)
          ? value as Record<string, unknown>
          : undefined;
        const requestedAction = options?.kind ?? value;

        if (!isPrototypeActionKind(requestedAction)) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_action_invalid",
              "Choose a supported prototype action.",
            ),
          };
        }

        const currentAction = existing.action;
        const currentDestination =
          typeof options?.destinationFrameId === "string"
            ? Object.values(design.layers).find(
              (layer) => layer.layerId === options.destinationFrameId,
            )?.layerId
            : currentAction.kind === "navigate-to" || currentAction.kind === "open-overlay"
              ? currentAction.destinationFrameId
              : undefined;
        const currentAnimation = actionAnimation(currentAction) ?? {
          kind: "instant" as const,
        };

        switch (requestedAction) {
          case "navigate-to":
            if (
              currentDestination === undefined ||
              !isOrdinaryTopLevelFrame(design,
                findLayer(design, currentDestination),
              )
            ) {
              return {
                accepted: false,
                issue: makeIssue(
                  "prototype_destination_required",
                  "Choose an eligible destination before using Navigate to.",
                ),
              };
            }
            nextAction = {
              kind: "navigate-to",
              destinationFrameId: currentDestination,
              animation: currentAnimation,
            };
            break;
          case "back":
            nextAction = {
              kind: "back",
              animation: currentAnimation,
            };
            break;
          case "open-overlay":
            if (
              currentDestination === undefined ||
              !isOrdinaryTopLevelFrame(design,
                findLayer(design, currentDestination),
              )
            ) {
              return {
                accepted: false,
                issue: makeIssue(
                  "prototype_destination_required",
                  "Choose an eligible overlay frame before using Open overlay.",
                ),
              };
            }
            nextAction = {
              kind: "open-overlay",
              destinationFrameId: currentDestination,
              position: { kind: "centered" },
              dimmingPercent: 0,
              closeOnOutsideClick: false,
              animation:
                currentAnimation.kind === "instant" ||
                currentAnimation.kind === "dissolve"
                  ? currentAnimation
                  : { kind: "instant" },
            };
            break;
          case "close-overlay":
            nextAction = {
              kind: "close-overlay",
              animation:
                currentAnimation.kind === "instant" ||
                currentAnimation.kind === "dissolve"
                  ? currentAnimation
                  : { kind: "instant" },
            };
            break;
          case "change-variant":
            {
              const requestedMemberId =
                typeof value === "object" &&
                value !== null &&
                !Array.isArray(value) &&
                typeof (value as Record<string, unknown>).memberId === "string"
                  ? ((value as Record<string, unknown>)
                      .memberId as string)
                  : currentAction.kind === "change-variant"
                    ? currentAction.memberId
                    : undefined;
              const member =
                requestedMemberId === undefined
                  ? undefined
                  : findVariantMember(design, requestedMemberId);

              if (
                source.kind !== "component-instance" ||
                source.component.kind !== "variant-member" ||
                member === undefined ||
                member.family.familyId !== source.component.familyId
              ) {
              return {
                accepted: false,
                issue: makeIssue(
                  "prototype_variant_required",
                  "Change variant requires an eligible instance and a selected family member.",
                ),
              };
              }
              nextAction = {
                kind: "change-variant",
                memberId: member.memberId,
              };
            }
            break;
        }
        break;
      }

      case "destinationFrameId": {
        if (typeof value !== "string") {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_destination_invalid",
              "Choose an eligible destination frame.",
            ),
          };
        }

        const destination = Object.values(design.layers).find(
          (layer) => layer.layerId === value,
        );

        if (!isOrdinaryTopLevelFrame(design, destination)) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_destination_invalid",
              "The destination must be an ordinary top-level frame.",
            ),
          };
        }

        if (existing.action.kind === "navigate-to") {
          nextAction = {
            ...existing.action,
            destinationFrameId: destination.layerId,
          };
        } else if (existing.action.kind === "open-overlay") {
          nextAction = {
            ...existing.action,
            destinationFrameId: destination.layerId,
          };
        } else {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_setting_inapplicable",
              "This action does not have a destination setting.",
            ),
          };
        }
        break;
      }

      case "animation": {
        const animation = parseAnimation(value);

        if (animation === undefined) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_animation_invalid",
              "Animation timing must be finite and between 100 and 1000 ms, with a supported easing.",
            ),
          };
        }

        const updatedAction = replaceActionAnimation(
          existing.action,
          animation,
        );

        if (updatedAction === undefined) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_setting_inapplicable",
              "This action does not support the selected animation.",
            ),
          };
        }

        nextAction = updatedAction;
        break;
      }

      case "position": {
        if (existing.action.kind !== "open-overlay") {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_setting_inapplicable",
              "Overlay position applies only to Open overlay.",
            ),
          };
        }

        if (
          typeof value !== "object" ||
          value === null ||
          Array.isArray(value)
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_overlay_position_invalid",
              "Choose centered positioning or provide finite explicit coordinates.",
            ),
          };
        }

        const position = value as Record<string, unknown>;

        if (position.kind === "centered") {
          nextAction = {
            ...existing.action,
            position: { kind: "centered" },
          };
          break;
        }

        if (
          position.kind !== "explicit" ||
          typeof position.x !== "number" ||
          !Number.isFinite(position.x) ||
          typeof position.y !== "number" ||
          !Number.isFinite(position.y)
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_overlay_position_invalid",
              "Explicit overlay coordinates must be finite.",
            ),
          };
        }

        nextAction = {
          ...existing.action,
          position: {
            kind: "explicit",
            x: position.x,
            y: position.y,
          },
        };
        break;
      }

      case "dimmingPercent": {
        const dimmingPercent = readFiniteNumber(value);

        if (
          existing.action.kind !== "open-overlay" ||
          dimmingPercent === undefined ||
          dimmingPercent < 0 ||
          dimmingPercent > 75
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_dimming_invalid",
              "Overlay dimming must be between 0 and 75 percent.",
            ),
          };
        }

        nextAction = {
          ...existing.action,
          dimmingPercent,
        };
        break;
      }

      case "closeOnOutsideClick": {
        if (
          existing.action.kind !== "open-overlay" ||
          typeof value !== "boolean"
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_setting_inapplicable",
              "Outside-click closing applies only to Open overlay.",
            ),
          };
        }

        nextAction = {
          ...existing.action,
          closeOnOutsideClick: value,
        };
        break;
      }

      case "memberId": {
        if (
          existing.action.kind !== "change-variant" ||
          source.kind !== "component-instance" ||
          typeof value !== "string"
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_setting_inapplicable",
              "Variant selection applies only to a Change variant interaction on an instance.",
            ),
          };
        }

        const member = findVariantMember(design, value);

        if (
          member === undefined ||
          source.component.kind !== "variant-member" ||
          member.family.familyId !== source.component.familyId
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_variant_invalid",
              "The selected member does not exist in a component variant family.",
            ),
          };
        }

        nextAction = {
          kind: "change-variant",
          memberId: member.memberId,
        };
        break;
      }

      case "trigger":
        if (value !== "click") {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_trigger_invalid",
              "Choose the supported click trigger.",
            ),
          };
        }
        nextTrigger = value;
        break;
    }

    const interaction: PrototypeInteractionRecord = {
      ...existing,
      trigger: nextTrigger,
      action: nextAction,
    };
    useDesignStore
      .getState()
      .applyPrototypeInteraction(interaction);
    return { accepted: true, interaction };
  }

  validateSmartAnimate(
    interaction: AuthoredPrototypeInteraction,
  ): SmartAnimateValidationResult {
    const design = this.readCurrentDesign();
    const animation = actionAnimation(interaction.action);

    if (animation === undefined) {
      throw new Error(
        "Smart animate validation requires an animation-bearing action.",
      );
    }

    if (animation.kind !== "smart-animate") {
      return {
        animation,
        matchedPairs: [],
        unmatchedSourceLayerIds: [],
        unmatchedDestinationLayerIds: [],
        limitation: null,
      };
    }

    const fallback = (limitation: string): SmartAnimateValidationResult => ({
      animation: {
        kind: "dissolve",
        durationMs: animation.durationMs,
        easing: animation.easing,
      },
      matchedPairs: [],
      unmatchedSourceLayerIds: [],
      unmatchedDestinationLayerIds: [],
      limitation,
    });

    if (interaction.action.kind === "back") {
      return {
        animation,
        matchedPairs: [],
        unmatchedSourceLayerIds: [],
        unmatchedDestinationLayerIds: [],
        limitation: "Back matches layers against the previous screen during playback. Dissolve is used when the screens have different sizes or no eligible pairs.",
      };
    }

    if (interaction.action.kind !== "navigate-to") {
      return fallback(
        "Smart animate requires a statically identifiable destination frame.",
      );
    }

    const sourceLayer = findLayer(design, interaction.sourceLayerId);
    const sourceFrame =
      sourceLayer === undefined
        ? undefined
        : containingScreenFrame(design, sourceLayer);
    const destinationFrame = findLayer(
      design,
      interaction.action.destinationFrameId,
    );

    if (
      sourceFrame === undefined ||
      !isOrdinaryTopLevelFrame(design, destinationFrame)
    ) {
      return fallback(
        "Smart animate requires eligible source and destination frames.",
      );
    }

    if (
      Math.abs(sourceFrame.size.width - destinationFrame.size.width) > 1e-8 ||
      Math.abs(sourceFrame.size.height - destinationFrame.size.height) > 1e-8
    ) {
      return fallback(
        "The screens have different dimensions. Playback uses Dissolve.",
      );
    }

    const sourceChildren = sortLayersByTreeOrder(
      Object.values(design.layers).filter(
        (layer) => layer.parentLayerId === sourceFrame.layerId,
      ),
    );
    const destinationChildren = sortLayersByTreeOrder(
      Object.values(design.layers).filter(
        (layer) => layer.parentLayerId === destinationFrame.layerId,
      ),
    );
    const sourceNameCounts = countNames(sourceChildren);
    const destinationNameCounts = countNames(destinationChildren);
    const destinationByName = new Map(
      destinationChildren.map((layer) => [layer.name, layer]),
    );
    const matchedPairs: SmartAnimateValidationResult["matchedPairs"] = [];
    const matchedSourceIds = new Set<string>();
    const matchedDestinationIds = new Set<string>();

    for (const sourceChild of sourceChildren) {
      if (
        sourceNameCounts.get(sourceChild.name) !== 1 ||
        destinationNameCounts.get(sourceChild.name) !== 1 ||
        !isSmartAnimateLayer(sourceChild)
      ) {
        continue;
      }

      const destinationChild = destinationByName.get(sourceChild.name);

      if (
        destinationChild === undefined ||
        !isSmartAnimateLayer(destinationChild) ||
        !compatibleSmartAnimatePair(sourceChild, destinationChild)
      ) {
        continue;
      }

      matchedPairs.push({
        sourceLayerId: sourceChild.layerId,
        destinationLayerId: destinationChild.layerId,
      });
      matchedSourceIds.add(sourceChild.layerId);
      matchedDestinationIds.add(destinationChild.layerId);
    }

    if (matchedPairs.length === 0) {
      return fallback(
        "Playback uses Dissolve until the screens have an eligible pair of immediate children with the same unique name.",
      );
    }

    // Runtime interpolation values and unmatched-layer fades are resolved from the captured snapshot by PrototypePresentationController.
    return {
      animation,
      matchedPairs,
      unmatchedSourceLayerIds: sourceChildren
        .filter((layer) => !matchedSourceIds.has(layer.layerId))
        .map((layer) => layer.layerId),
      unmatchedDestinationLayerIds: destinationChildren
        .filter((layer) => !matchedDestinationIds.has(layer.layerId))
        .map((layer) => layer.layerId),
      limitation: null,
    };
  }

  commitInteractionNumericDraft(
    sourceId: AuthoredDesignLayerIdentity,
    field: PrototypeNumericInteractionField,
    draftValue: string,
  ): PrototypeNumericDraftCommitResult {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for this numeric edit.",
        ),
      };
    }

    const design = projection.currentDesign;
    const existing = this.findInteractionForSource(design, sourceId);

    if (existing === undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_interaction_missing",
          "The selected source has no authored prototype interaction.",
        ),
      };
    }

    if (draftValue.trim() === "") {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_numeric_invalid",
          "Enter a finite numeric value.",
        ),
      };
    }

    const value = Number(draftValue);

    if (!Number.isFinite(value)) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_numeric_invalid",
          "Enter a finite numeric value.",
        ),
      };
    }

    let nextAction: PrototypeAction = existing.action;

    switch (field) {
      case "x":
      case "y": {
        if (
          existing.action.kind !== "open-overlay" ||
          existing.action.position.kind !== "explicit"
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_overlay_coordinates_invalid",
              "Choose explicit overlay positioning before editing its coordinates.",
            ),
          };
        }

        nextAction = {
          ...existing.action,
          position:
            field === "x"
              ? { ...existing.action.position, x: value }
              : { ...existing.action.position, y: value },
        };
        break;
      }

      case "dimmingPercent":
        if (
          existing.action.kind !== "open-overlay" ||
          value < 0 ||
          value > 75
        ) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_dimming_invalid",
              "Overlay dimming must be between 0 and 75 percent.",
            ),
          };
        }

        nextAction = {
          ...existing.action,
          dimmingPercent: value,
        };
        break;

      case "durationMs": {
        if (value < 100 || value > 1000) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_duration_invalid",
              "Animation duration must be between 100 and 1000 ms.",
            ),
          };
        }

        const animation = actionAnimation(existing.action);

        if (animation === undefined || animation.kind === "instant") {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_duration_inapplicable",
              "Choose a timed animation before editing its duration.",
            ),
          };
        }

        const updatedAction = replaceActionAnimation(existing.action, {
          ...animation,
          durationMs: value,
        });

        if (updatedAction === undefined) {
          return {
            accepted: false,
            issue: makeIssue(
              "prototype_duration_inapplicable",
              "This action does not support an animation duration.",
            ),
          };
        }

        nextAction = updatedAction;
        break;
      }
    }

    const interaction: PrototypeInteractionRecord = {
      ...existing,
      action: nextAction,
    };

    useDesignStore
      .getState()
      .applyPrototypeInteraction(interaction);

    return { accepted: true, interaction };
  }

  setStartFrame(
    selectedFrameId: AuthoredDesignLayerIdentity,
  ): PrototypeStartFrameUpdateResult {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for start-frame configuration.",
        ),
      };
    }

    if (
      !isOrdinaryTopLevelFrame(projection.currentDesign,
        findLayer(projection.currentDesign, selectedFrameId),
      )
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_start_frame_ineligible",
          "The start frame must be an ordinary top-level frame.",
        ),
      };
    }

    useDesignStore
      .getState()
      .applyPrototypeStartFrame(selectedFrameId);

    return { accepted: true };
  }

  planEligibilityCleanup(
    targetFrameId: AuthoredDesignLayerIdentity,
  ): PrototypeEligibilityCleanupPlan {
    const design = this.readCurrentDesign();
    const target = findLayer(design, targetFrameId);

    if (target === undefined) {
      throw new Error(
        `Component conversion target ${targetFrameId} does not exist in the open design.`,
      );
    }

    const affectedIds = new Set<string>([target.layerId]);

    for (const layer of Object.values(design.layers)) {
      let parentLayerId = layer.parentLayerId;

      while (parentLayerId !== null) {
        if (parentLayerId === targetFrameId) {
          affectedIds.add(layer.layerId);
          break;
        }

        const parent = findLayer(design, parentLayerId);

        if (parent === undefined) {
          break;
        }

        parentLayerId = parent.parentLayerId;
      }
    }

    const interactions: Record<string, PrototypeInteractionRecord> = {};

    for (const [key, interaction] of Object.entries(
      design.prototype.interactions,
    )) {
      const destinationId =
        interaction.action.kind === "navigate-to" ||
        interaction.action.kind === "open-overlay"
          ? interaction.action.destinationFrameId
          : undefined;

      if (
        !affectedIds.has(interaction.sourceLayerId) &&
        (destinationId === undefined ||
          !affectedIds.has(destinationId))
      ) {
        interactions[key] = interaction;
      }
    }

    return {
      startFrameId:
        design.prototype.startFrameId !== null &&
        affectedIds.has(design.prototype.startFrameId)
          ? null
          : design.prototype.startFrameId,
      interactions,
    };
  }

  reconcileGroupingEligibility(
    groupingChange: DesignCompositionSnapshot,
  ): DesignCompositionSnapshot["prototype"] {
    return reconciledPrototype(groupingChange);
  }

  reconcileUngroupedInteractions(
    groupId: AuthoredDesignLayerIdentity,
    childIds: AuthoredDesignLayerIdentity[],
  ): UngroupedInteractionReconciliationResult {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_design_unavailable",
          "No open design is available for ungrouping reconciliation.",
        ),
      };
    }

    const design = projection.currentDesign;
    const group = findLayer(design, groupId);

    if (group === undefined || group.kind !== "group") {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_ungroup_invalid",
          "The selected layer is not an authored group.",
        ),
      };
    }

    if (
      Object.values(design.prototype.interactions).some(
        (interaction) => interaction.sourceLayerId === groupId,
      )
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_group_connection_unrepresentable",
          "A group-owned prototype interaction cannot be preserved by ungrouping.",
        ),
      };
    }

    const directChildren = sortLayersByTreeOrder(
      Object.values(design.layers).filter(
        (layer) => layer.parentLayerId === groupId,
      ),
    );
    const suppliedIds = new Set(childIds);

    if (
      suppliedIds.size !== childIds.length ||
      suppliedIds.size !== directChildren.length ||
      directChildren.some((child) => !suppliedIds.has(child.layerId))
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "prototype_ungroup_children_invalid",
          "The supplied child identities do not match the selected group.",
        ),
      };
    }

    const originalSiblings = sortLayersByTreeOrder(
      Object.values(design.layers).filter(
        (layer) => layer.parentLayerId === group.parentLayerId,
      ),
    );
    const replacementSiblings: AuthoredDesignLayerRecord[] = [];

    for (const sibling of originalSiblings) {
      if (sibling.layerId === groupId) {
        for (const child of directChildren) {
          replacementSiblings.push({
            ...child,
            parentLayerId: group.parentLayerId,
          });
        }
      } else {
        replacementSiblings.push(sibling);
      }
    }

    const layers: Record<string, AuthoredDesignLayerRecord> = {
      ...design.layers,
    };
    delete layers[groupId];

    replacementSiblings.forEach((sibling, siblingOrder) => {
      const updatedSibling: AuthoredDesignLayerRecord = {
        ...sibling,
        siblingOrder,
      };
      layers[updatedSibling.layerId] = updatedSibling;
    });

    const proposedDesign: DesignCompositionSnapshot = {
      ...design,
      layers,
    };

    return {
      accepted: true,
      prototype: reconciledPrototype(proposedDesign),
    };
  }

  reconcileEligibilityAfterHierarchyChange(
    proposedDesign: DesignCompositionSnapshot,
  ): DesignCompositionSnapshot {
    return this.reconcileEligibilityChanges(proposedDesign);
  }
}

// : Source selection updates editor context only; authored state remains unchanged.
// : Prototype mode changes transient editor context while retaining selection and view.
// : Connection selection resolves the authored interaction and projects its source.
// : Target validation preserves the indicated candidate and never substitutes another frame.
// : A valid terminal connection commits one instant Navigate to interaction and selects it.
// : Supported authored settings, including the click trigger, validate before one interaction update.
// : Numeric drafts validate ranges and use the store's equality-aware update to avoid duplicate history.
// : Destination groups retain document page order and frame tree order.
// : Start-frame changes accept only ordinary top-level frames.
// : Component conversion receives a prototype-reference cleanup plan without an independent commit.
// : Grouping reconciliation returns prototype references for the proposed design only.
// : Ungrouping rejects group-owned connections and returns representable prototype references.
// : Hierarchy reconciliation returns a proposal with invalid prototype references removed.
//
