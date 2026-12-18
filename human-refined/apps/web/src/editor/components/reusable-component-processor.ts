import { assertDocumentResourceBudget } from "../../../../../packages/design-core/resources/resource-budgets";
import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index";
import { hasLockedLayerPath } from "../hierarchy/layer-selection-locks";
import { resourceBudgets } from "../../../../../packages/design-core/resources/resource-budgets";
import type {
  IReusableComponentProcessor,
} from "../../contracts/dependency-injection";
import type {
  ComponentCanvasHit,
  ComponentImageSourceOverrideCommand,
  ComponentOperationResult as ComponentOperationResultContract,
  ComponentPlacementPreview as ComponentPlacementPreviewContract,
  ComponentPlacementResolution as ComponentPlacementResolutionContract,
  ComponentPropertyEditCommand,
  ComponentPlacementProposal,
  ComponentStructureValidationResult,
  ComponentTreeOccurrenceReference,
  ValidatedDesignCommand,
} from "../../contracts/editor-state";
import type { RuntimeIssue } from "../../contracts/http";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import { ImageAssetInterface } from "../../data/api/image-asset-interface";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  ComponentDefinitionIdentity,
  ComponentInstanceOverride,
  ComponentOverrideProperty,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ImageSourceIdentity,
  LogicalComponentDescendantIdentity,
  SrgbColor,
} from "../../models/design-primitives";
import type {
  AuthoredComponentDefinitionLayer,
  AuthoredComponentInstanceLayer,
  AuthoredFrameLayer,
  AuthoredTextLayer,
  AuthoredDesignLayerRecord,
} from "../../models/authored-design";
import type {
  ComponentDefinitionRecord,
  ComponentDefinitionConversion,
  ComponentVariantFamilyRecord,
  DesignCompositionSnapshot,
  VariantMemberDuplication,
} from "../../models/design-composition";
import type {
  EditorLayerSelectionReference,
} from "../../models/runtime-projections";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor";
import { DesignDocumentDraft } from "../design-document-draft";
import { PrototypeConfigurationProcessor } from "../prototype/prototype-configuration-processor";

export type ComponentOperationResult<Command = never> =
  ComponentOperationResultContract<Command>;

export interface ComponentDomainLimits {
  maxDefinitions: number;
  maxFamilies: number;
  maxMembersPerFamily: number;
  maxInstances: number;
  maxAuthoredLayers: number;
  maxResolvedOccurrences: number;
}

export const componentDomainLimits: ComponentDomainLimits = {
  get maxDefinitions() { return resourceBudgets.maxComponentDefinitions; },
  get maxFamilies() { return resourceBudgets.maxVariantFamilies; },
  get maxMembersPerFamily() { return resourceBudgets.maxVariantsPerFamily; },
  get maxInstances() { return resourceBudgets.maxComponentInstances; },
  get maxAuthoredLayers() { return resourceBudgets.maxDocumentLayers; },
  get maxResolvedOccurrences() { return resourceBudgets.maxResolvedOccurrences; },
};

type ComponentImageSourceOverrideResult =
  | { accepted: true; command?: ComponentImageSourceOverrideCommand }
  | { accepted: false; issue: RuntimeIssue };

export type ComponentPlacementPreview = ComponentPlacementPreviewContract;
export type ComponentPlacementResolution = ComponentPlacementResolutionContract;

type DefinitionRoot = {
  definition: ComponentDefinitionRecord;
  layer: AuthoredComponentDefinitionLayer;
};

type ComponentPlacementAssetResolution =
  | {
      accepted: true;
      root: DefinitionRoot;
      familyId: ComponentVariantFamilyIdentity | null;
      memberId: ComponentVariantMemberIdentity | null;
    }
  | { accepted: false; issue: RuntimeIssue };

type DescendantResolution =
  | {
      accepted: true;
      instance: AuthoredComponentInstanceLayer;
      definitionId: ComponentDefinitionIdentity;
      root: AuthoredComponentDefinitionLayer;
      descendant: AuthoredDesignLayerRecord;
    }
  | {
      accepted: false;
      issue: RuntimeIssue;
    };

function makeIssue(code: string, message: string): RuntimeIssue {
  return {
    code,
    message,
    correlationId: globalThis.crypto.randomUUID(),
  };
}

function rejected(
  code: string,
  message: string,
): ComponentOperationResult {
  return { accepted: false, issue: makeIssue(code, message) };
}

function findLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord | undefined {
  const direct = design.layers[layerId]; return direct?.layerId === layerId ? direct : getDesignIndex(design).layers.get(layerId);
}

function findDefinitionRoot(
  design: DesignCompositionSnapshot,
  definitionId: ComponentDefinitionIdentity,
): DefinitionRoot | undefined {
  const definition = design.componentDefinitions[definitionId];

  if (definition === undefined) {
    return undefined;
  }

  const layer = findLayer(design, definition.rootLayerId);

  if (layer === undefined || layer.kind !== "component-definition") {
    return undefined;
  }

  return { definition, layer };
}

function componentInstanceDefinitionId(
  design: DesignCompositionSnapshot,
  instance: AuthoredComponentInstanceLayer,
): ComponentDefinitionIdentity | undefined {
  const component = instance.component;
  if (component.kind === "definition") {
    return component.definitionId;
  }

  const family = design.variantFamilies[component.familyId];
  if (
    family === undefined ||
    !Object.prototype.hasOwnProperty.call(
      family.memberValues,
      component.memberId,
    )
  ) {
    return undefined;
  }

  return family.definitionIdsByMemberId[component.memberId];
}

function scanDefinitionInstances(
  design: DesignCompositionSnapshot,
  definitionId: ComponentDefinitionIdentity,
  excludedLayerIds: ReadonlySet<AuthoredDesignLayerIdentity>,
): {
  referencing: AuthoredComponentInstanceLayer[];
  unresolved: AuthoredComponentInstanceLayer[];
} {
  const referencing: AuthoredComponentInstanceLayer[] = [];
  const unresolved: AuthoredComponentInstanceLayer[] = [];

  for (const layer of Object.values(design.layers)) {
    if (
      layer.kind !== "component-instance" ||
      excludedLayerIds.has(layer.layerId)
    ) {
      continue;
    }

    const linkedDefinitionId = componentInstanceDefinitionId(design, layer);
    if (linkedDefinitionId === undefined) {
      unresolved.push(layer);
    } else if (linkedDefinitionId === definitionId) {
      referencing.push(layer);
    }
  }

  return { referencing, unresolved };
}

function childrenOf(
  design: DesignCompositionSnapshot,
  parentLayerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord[] {
  if (Object.isFrozen(design.layers)) return [...getDesignIndex(design).children.get(parentLayerId) ?? []];
  return Object.values(design.layers)
    .filter((layer) => layer.parentLayerId === parentLayerId)
    .sort(
      (left, right) =>
        left.siblingOrder - right.siblingOrder ||
        left.layerId.localeCompare(right.layerId),
    );
}

function definitionSubtree(
  design: DesignCompositionSnapshot,
  root: AuthoredComponentDefinitionLayer,
  index = getDesignIndex(design),
): AuthoredDesignLayerRecord[] {
  const output: AuthoredDesignLayerRecord[] = [root];
  const visited = new Set<AuthoredDesignLayerIdentity>([root.layerId]);
  for (let cursor = 0; cursor < output.length; cursor++) {
    for (const indexed of index.children.get(output[cursor]!.layerId) ?? []) {
      if (visited.has(indexed.layerId)) {
        throw new Error("The component definition hierarchy contains a cycle.");
      }
      visited.add(indexed.layerId);
      output.push(design.layers[index.keys.get(indexed.layerId) ?? indexed.layerId] ?? indexed);
    }
  }

  return output;
}

function componentDomainLimitIssue(
  design: DesignCompositionSnapshot,
): RuntimeIssue | undefined {
  const definitions = Object.keys(design.componentDefinitions).length;
  if (definitions > componentDomainLimits.maxDefinitions) {
    return makeIssue(
      "component_definition_limit_exceeded",
      `A document can contain at most ${componentDomainLimits.maxDefinitions} component definitions.`,
    );
  }

  const families = Object.keys(design.variantFamilies).length;
  if (families > componentDomainLimits.maxFamilies) {
    return makeIssue(
      "component_family_limit_exceeded",
      `A document can contain at most ${componentDomainLimits.maxFamilies} component variant families.`,
    );
  }
  for (const family of Object.values(design.variantFamilies)) {
    if (
      Object.keys(family.memberValues).length >
      componentDomainLimits.maxMembersPerFamily
    ) {
      return makeIssue(
        "component_family_member_limit_exceeded",
        `A variant family can contain at most ${componentDomainLimits.maxMembersPerFamily} members.`,
      );
    }
  }

  const layers = Object.values(design.layers);
  const instances = layers.filter((layer) => layer.kind === "component-instance");
  if (instances.length > componentDomainLimits.maxInstances) {
    return makeIssue(
      "component_instance_limit_exceeded",
      `A document can contain at most ${componentDomainLimits.maxInstances} component instances.`,
    );
  }
  if (layers.length > componentDomainLimits.maxAuthoredLayers) {
    return makeIssue(
      "component_authored_layer_limit_exceeded",
      `A document can contain at most ${componentDomainLimits.maxAuthoredLayers} authored layers.`,
    );
  }

  for (const instance of instances) {
    const definitionId = componentInstanceDefinitionId(design, instance);
    if (definitionId === undefined || findDefinitionRoot(design, definitionId) === undefined) {
      return makeIssue("component_occurrence_definition_unavailable",
        `Component instance ${instance.name} has no resolvable definition.`);
    }
  }

  try {
    assertDocumentResourceBudget(design);
  } catch (error) {
    return makeIssue("component_occurrence_hierarchy_invalid",
      error instanceof Error ? error.message : "The linked component hierarchy is invalid.");
  }

  return undefined;
}

function componentDefinitionAncestor(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
): AuthoredComponentDefinitionLayer | undefined {
  let current: AuthoredDesignLayerRecord | undefined = layer;
  const visited = new Set<AuthoredDesignLayerIdentity>();

  while (current !== undefined) {
    if (visited.has(current.layerId)) {
      throw new Error("The authored layer hierarchy contains a cycle.");
    }

    visited.add(current.layerId);

    if (current.kind === "component-definition") {
      return current;
    }

    current =
      current.parentLayerId === null
        ? undefined
        : findLayer(design, current.parentLayerId);
  }

  return undefined;
}

function isSolidFillTarget(
  layer: AuthoredDesignLayerRecord,
): boolean {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
    case "text":
      return true;
    default:
      return false;
  }
}

function overrideSupportsLayer(
  layer: AuthoredDesignLayerRecord,
  property: ComponentOverrideProperty,
): boolean {
  switch (property) {
    case "text":
      return layer.kind === "text";
    case "solid-fill":
      return isSolidFillTarget(layer);
    case "image-source":
      return layer.kind === "image";
    case "visibility":
      return true;
  }
}

function isCompleteDesignSnapshot(
  value: unknown,
): value is DesignCompositionSnapshot {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const prototype = candidate["prototype"];
  return (
    Array.isArray(candidate["pages"]) &&
    typeof candidate["layers"] === "object" &&
    candidate["layers"] !== null &&
    !Array.isArray(candidate["layers"]) &&
    Array.isArray(candidate["imageSourceIds"]) &&
    typeof candidate["componentDefinitions"] === "object" &&
    candidate["componentDefinitions"] !== null &&
    !Array.isArray(candidate["componentDefinitions"]) &&
    typeof candidate["variantFamilies"] === "object" &&
    candidate["variantFamilies"] !== null &&
    !Array.isArray(candidate["variantFamilies"]) &&
    typeof prototype === "object" &&
    prototype !== null &&
    !Array.isArray(prototype) &&
    typeof (prototype as Record<string, unknown>)["interactions"] === "object" &&
    (prototype as Record<string, unknown>)["interactions"] !== null &&
    !Array.isArray((prototype as Record<string, unknown>)["interactions"]) &&
    ((prototype as Record<string, unknown>)["startFrameId"] === null ||
      typeof (prototype as Record<string, unknown>)["startFrameId"] === "string")
  );
}

function setSolidFill(
  layer: AuthoredDesignLayerRecord,
  color: SrgbColor,
): AuthoredDesignLayerRecord | undefined {
  const fill = { kind: "solid" as const, enabled: true, color };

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
    case "text":
      return { ...layer, style: { ...layer.style, color } };
    default:
      return undefined;
  }
}

function upsertOverride(
  overrides: ComponentInstanceOverride[],
  nextOverride: ComponentInstanceOverride,
): ComponentInstanceOverride[] {
  const filtered = overrides.filter(
    (override) =>
      override.descendantId !== nextOverride.descendantId ||
      override.property !== nextOverride.property,
  );

  return [...filtered, nextOverride];
}

function copyLayerWithIdentityMap(
  layer: AuthoredDesignLayerRecord,
  layerIds: ReadonlyMap<
    AuthoredDesignLayerIdentity,
    AuthoredDesignLayerIdentity
  >,
): AuthoredDesignLayerRecord {
  const layerId = layerIds.get(layer.layerId);
  if (layerId === undefined) {
    throw new Error(`The component copy omitted layer ${layer.layerId}.`);
  }
  const parentLayerId =
    layer.parentLayerId === null
      ? null
      : layerIds.get(layer.parentLayerId);
  if (layer.parentLayerId !== null && parentLayerId === undefined) {
    throw new Error(
      `The component copy omitted parent layer ${layer.parentLayerId}.`,
    );
  }

  const identity = {
    layerId,
    parentLayerId: parentLayerId ?? null,
  };
  if (layer.kind === "boolean") {
    return {
      ...layer,
      ...identity,
      operandLayerIds: layer.operandLayerIds.map((operandId) => {
        const mapped = layerIds.get(operandId);
        if (mapped === undefined) {
          throw new Error(
            `The component copy omitted Boolean operand ${operandId}.`,
          );
        }
        return mapped;
      }),
    };
  }
  if (layer.kind === "mask-group") {
    const boundaryLayerId = layerIds.get(layer.boundaryLayerId);
    if (boundaryLayerId === undefined) {
      throw new Error(
        `The component copy omitted mask boundary ${layer.boundaryLayerId}.`,
      );
    }
    return {
      ...layer,
      ...identity,
      boundaryLayerId,
      contentLayerIds: layer.contentLayerIds.map((contentId) => {
        const mapped = layerIds.get(contentId);
        if (mapped === undefined) {
          throw new Error(`The component copy omitted mask content ${contentId}.`);
        }
        return mapped;
      }),
    };
  }
  return { ...layer, ...identity };
}

function applyComponentOverride(
  layer: AuthoredDesignLayerRecord,
  override: ComponentInstanceOverride,
): AuthoredDesignLayerRecord {
  switch (override.property) {
    case "text":
      return layer.kind === "text" ? { ...layer, text: override.value } : layer;
    case "solid-fill":
      return setSolidFill(layer, override.value) ?? layer;
    case "image-source":
      return layer.kind === "image"
        ? { ...layer, sourceId: override.value }
        : layer;
    case "visibility":
      return { ...layer, visible: override.value };
  }
}

function sameColor(left: SrgbColor, right: SrgbColor): boolean {
  return (
    left.red === right.red &&
    left.green === right.green &&
    left.blue === right.blue &&
    left.alpha === right.alpha
  );
}

function makeLinkedInstanceCandidate(
  design: DesignCompositionSnapshot,
  proposal: ComponentPlacementProposal,
  instanceId: AuthoredDesignLayerIdentity,
): DesignCompositionSnapshot {
  const asset = resolveComponentPlacementAsset(design, proposal);

  if (!asset.accepted) {
    throw new Error(asset.issue.message);
  }

  const siblings =
    proposal.parentLayerId === null
      ? Object.values(design.layers).filter(
          (layer) =>
            layer.pageId === proposal.pageId && layer.parentLayerId === null,
        )
      : childrenOf(design, proposal.parentLayerId);
  const next = structuredClone(design);
  const parent = proposal.parentLayerId === null ? undefined : findLayer(design, proposal.parentLayerId);
  const instance: AuthoredComponentInstanceLayer = {
    kind: "component-instance",
    layerId: instanceId,
    pageId: proposal.pageId,
    parentLayerId: proposal.parentLayerId,
    siblingOrder: proposal.insertionPosition,
    name: asset.root.layer.name,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: {
      x: proposal.position.x,
      y: proposal.position.y,
      rotationDegrees: 0,
    },
    component:
      asset.familyId === null || asset.memberId === null
        ? {
            kind: "definition",
            definitionId: asset.root.definition.definitionId,
          }
        : {
            kind: "variant-member",
            familyId: asset.familyId,
            memberId: asset.memberId,
          },
    overrides: [],
    ...(parent !== undefined && componentDefinitionAncestor(design, parent) !== undefined
      ? { logicalDescendantId: globalThis.crypto.randomUUID() as LogicalComponentDescendantIdentity } : {}),
  };

  for (const sibling of siblings) {
    if (sibling.siblingOrder >= proposal.insertionPosition) {
      const nextSibling = findLayer(next, sibling.layerId);
      if (nextSibling !== undefined) {
        nextSibling.siblingOrder += 1;
      }
    }
  }

  next.layers[instanceId] = instance;
  return next;
}

function resolveComponentPlacementAsset(
  design: DesignCompositionSnapshot,
  proposal: ComponentPlacementProposal,
): ComponentPlacementAssetResolution {
  const definition = Object.values(design.componentDefinitions).find(
    (candidate) => candidate.definitionId === proposal.assetId,
  );

  if (definition !== undefined) {
    if (proposal.memberId !== null) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_definition_member_mismatch",
          "A component definition does not accept a variant member.",
        ),
      };
    }

    const root = findDefinitionRoot(design, definition.definitionId);
    return root === undefined
      ? {
          accepted: false,
          issue: makeIssue(
            "component_definition_root_missing",
            "The component definition has no authored root.",
          ),
        }
      : { accepted: true, root, familyId: null, memberId: null };
  }

  const family = Object.values(design.variantFamilies).find(
    (candidate) => candidate.familyId === proposal.assetId,
  );
  if (family === undefined) {
    return {
      accepted: false,
      issue: makeIssue(
        "component_asset_missing",
        `Component asset ${proposal.assetId} is no longer available.`,
      ),
    };
  }

  const memberId = proposal.memberId ?? family.defaultMemberId;
  if (!Object.prototype.hasOwnProperty.call(family.memberValues, memberId)) {
    return {
      accepted: false,
      issue: makeIssue(
        "component_variant_member_invalid",
        "The selected member does not belong to this family.",
      ),
    };
  }

  const definitionId = family.definitionIdsByMemberId[memberId];
  if (definitionId === undefined) {
    return {
      accepted: false,
      issue: makeIssue(
        "component_variant_definition_mapping_missing",
        "The selected variant member has no linked component definition.",
      ),
    };
  }

  const root = findDefinitionRoot(design, definitionId);
  return root === undefined
    ? {
        accepted: false,
        issue: makeIssue(
          "component_variant_definition_missing",
          "The selected variant member's component definition is unavailable.",
        ),
      }
    : { accepted: true, root, familyId: family.familyId, memberId };
}

export class ReusableComponentProcessor
  implements IReusableComponentProcessor
{
  private readonly draft = new DesignDocumentDraft();
  private readonly imageAssetInterface: ImageAssetInterface;

  constructor(imageAssetInterface = new ImageAssetInterface()) {
    this.imageAssetInterface = imageAssetInterface;
  }

  private readCurrentDesign(): DesignCompositionSnapshot {
    const projection = this.draft.getOpenDesignDraftProjection();

    if (projection === null) {
      throw new Error("Component editing requires an open design.");
    }

    return projection.currentDesign;
  }

  private resolveInstanceDescendant(
    design: DesignCompositionSnapshot,
    instanceId: AuthoredDesignLayerIdentity,
    descendantId: LogicalComponentDescendantIdentity,
  ): DescendantResolution {
    const instanceLayer = findLayer(design, instanceId);

    if (
      instanceLayer === undefined ||
      instanceLayer.kind !== "component-instance"
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_instance_missing",
          "The selected component instance no longer exists.",
        ),
      };
    }

    const definitionId =
      instanceLayer.component.kind === "definition"
        ? instanceLayer.component.definitionId
        : this.findFamily(design, instanceLayer.component.familyId)
            ?.definitionIdsByMemberId[instanceLayer.component.memberId];
    if (definitionId === undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_variant_definition_mapping_missing",
          "The selected variant member has no linked component definition.",
        ),
      };
    }

    const root = findDefinitionRoot(design, definitionId);

    if (root === undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_definition_missing",
          "The instance's component definition is unavailable.",
        ),
      };
    }

    const matches = definitionSubtree(design, root.layer).filter(
      (layer) => layer.logicalDescendantId === descendantId,
    );

    if (matches.length !== 1) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_descendant_ambiguous",
          "The logical descendant does not resolve to exactly one layer in the component definition.",
        ),
      };
    }

    const descendant = matches[0];

    if (descendant === undefined) {
      throw new Error("The resolved component descendant is unavailable.");
    }

    return {
      accepted: true,
      instance: instanceLayer,
      definitionId: root.definition.definitionId,
      root: root.layer,
      descendant,
    };
  }

  private findFamily(
    design: DesignCompositionSnapshot,
    familyId: ComponentVariantFamilyIdentity,
  ): ComponentVariantFamilyRecord | undefined {
    return Object.values(design.variantFamilies).find(
      (family) => family.familyId === familyId,
    );
  }

  private familyForMember(
    design: DesignCompositionSnapshot,
    memberId: ComponentVariantMemberIdentity,
  ): ComponentVariantFamilyRecord[] {
    return Object.values(design.variantFamilies).filter((family) =>
      Object.prototype.hasOwnProperty.call(family.memberValues, memberId),
    );
  }

  resolveInstancePlacementProposal(
    proposal: ComponentPlacementProposal,
    design = this.readCurrentDesign(),
  ): ComponentPlacementResolution {
    const openDocument = useDesignStore
      .getState()
      .getOpenDesignDraftProjection();
    if (
      openDocument === null ||
      openDocument.documentId !== proposal.documentId
    ) {
      return {
        valid: false,
        issue: makeIssue(
          "component_placement_document_mismatch",
          "The component placement belongs to a different open document.",
        ),
      };
    }

    if (
      !design.pages.some((page) => page.pageId === proposal.pageId) ||
      !Number.isFinite(proposal.position.x) ||
      !Number.isFinite(proposal.position.y)
    ) {
      return {
        valid: false,
        issue: makeIssue(
          "component_placement_context_invalid",
          "Choose an existing page and canvas position before placing a component.",
        ),
      };
    }

    const asset = resolveComponentPlacementAsset(design, proposal);
    if (!asset.accepted) {
      return { valid: false, issue: asset.issue };
    }
    const root = asset.root;

    let siblings: AuthoredDesignLayerRecord[];
    let requiresLayoutResolution = false;
    if (proposal.parentLayerId === null) {
      siblings = Object.values(design.layers)
        .filter(
          (layer) =>
            layer.pageId === proposal.pageId && layer.parentLayerId === null,
        )
        .sort(
          (left, right) =>
            left.siblingOrder - right.siblingOrder ||
            left.layerId.localeCompare(right.layerId),
        );
    } else {
      const parent = findLayer(design, proposal.parentLayerId);
      if (
        parent === undefined ||
        parent.pageId !== proposal.pageId ||
        parent.locked ||
        !(
          parent.kind === "frame" ||
          parent.kind === "component-definition" ||
          parent.kind === "group"
        )
      ) {
        return {
          valid: false,
          issue: makeIssue(
            "component_placement_destination_invalid",
            "The indicated component destination is not available.",
          ),
        };
      }

      if (
        (parent.kind === "frame" || parent.kind === "component-definition") &&
        parent.layout.kind === "auto"
      ) {
        requiresLayoutResolution = true;
      }

      siblings = childrenOf(design, proposal.parentLayerId);
    }

    if (
      !Number.isSafeInteger(proposal.insertionPosition) ||
      proposal.insertionPosition < 0 ||
      proposal.insertionPosition > siblings.length
    ) {
      return {
        valid: false,
        issue: makeIssue(
          "component_placement_position_invalid",
          "The indicated component insertion position is no longer available.",
        ),
      };
    }

    if (proposal.destinationLayerId !== null) {
      const destination = findLayer(design, proposal.destinationLayerId);
      if (destination === undefined || destination.pageId !== proposal.pageId) {
        return {
          valid: false,
          issue: makeIssue(
            "component_placement_target_missing",
            "The indicated component destination is no longer available.",
          ),
        };
      }

      const destinationIsContainer =
        destination.kind === "frame" ||
        destination.kind === "component-definition" ||
        destination.kind === "group";
      const expectedParentLayerId = destinationIsContainer
        ? destination.layerId
        : destination.parentLayerId;
      const expectedInsertionPosition = destinationIsContainer
        ? childrenOf(design, destination.layerId).length
        : destination.siblingOrder;

      if (
        proposal.parentLayerId !== expectedParentLayerId ||
        proposal.insertionPosition !== expectedInsertionPosition
      ) {
        return {
          valid: false,
          issue: makeIssue(
            "component_placement_target_mismatch",
            "The component proposal no longer matches its indicated target and insertion position.",
          ),
        };
      }
    }

    const instanceId =
      `component-placement-preview:${root.definition.definitionId}` as AuthoredDesignLayerIdentity;
    const safePreviewId = Object.prototype.hasOwnProperty.call(
      design.layers,
      instanceId,
    )
      ? (globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity)
      : instanceId;
    const candidateDesign = makeLinkedInstanceCandidate(
      design,
      proposal,
      safePreviewId,
    );
    const limitIssue = componentDomainLimitIssue(candidateDesign);
    if (limitIssue !== undefined) {
      return { valid: false, issue: limitIssue };
    }

    if (requiresLayoutResolution) {
      const layout = new ResponsiveLayoutProcessor(undefined, candidateDesign)
        .resolvePlacementProposal({
          kind: "component-instance-placement",
          candidateDesign,
          instanceId: safePreviewId,
        });

      if (!layout.accepted || layout.resolvedProposal === undefined) {
        return {
          valid: false,
          issue: makeIssue(
            "component_placement_layout_invalid",
            layout.reason ?? "The indicated Auto layout destination is invalid.",
          ),
        };
      }

      return {
        valid: true,
        preview: {
          instanceId: safePreviewId,
          design: layout.resolvedProposal.design,
        },
      };
    }

    return {
      valid: true,
      preview: { instanceId: safePreviewId, design: candidateDesign },
    };
  }

  createLinkedInstance(
    proposal: ComponentPlacementProposal,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    const design = this.readCurrentDesign();
    const resolved = this.resolveInstancePlacementProposal(proposal, design);
    if (!resolved.valid) {
      return {
        accepted: false,
        ...(resolved.issue === undefined ? {} : { issue: resolved.issue }),
      };
    }

    const instanceId = globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
    const candidateDesign = makeLinkedInstanceCandidate(
      design,
      proposal,
      instanceId,
    );
    const parent =
      proposal.parentLayerId === null
        ? undefined
        : findLayer(design, proposal.parentLayerId);
    const requiresLayoutResolution =
      (parent?.kind === "frame" || parent?.kind === "component-definition") &&
      parent.layout.kind === "auto";

    if (requiresLayoutResolution) {
      const layout = new ResponsiveLayoutProcessor(undefined, candidateDesign)
        .resolvePlacementProposal({
          kind: "component-instance-placement",
          candidateDesign,
          instanceId,
        });

      if (!layout.accepted || layout.resolvedProposal === undefined) {
        return rejected(
          "component_placement_layout_invalid",
          layout.reason ?? "The indicated Auto layout destination is invalid.",
        );
      }

      return {
        accepted: true,
        command: layout.resolvedProposal.design,
        instanceId,
      };
    }

    return { accepted: true, command: candidateDesign, instanceId };
  }

  resolveTreeTarget(
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ): EditorLayerSelectionReference {
    const design = this.readCurrentDesign();

    if (typeof target !== "string") {
      const resolved = this.resolveInstanceDescendant(
        design,
        target.instanceId,
        target.descendantId,
      );
      if (!resolved.accepted) {
        throw new Error(resolved.issue.message);
      }
      return {
        kind: "component-descendant",
        instanceId: target.instanceId,
        descendantId: target.descendantId,
      };
    }

    const layer = findLayer(design, target);

    if (layer === undefined) {
      throw new Error(`Layer ${target} does not exist in the open design.`);
    }

    return { kind: "authored-layer", layerId: layer.layerId };
  }

  commitPropertyEdit(
    command: ComponentPropertyEditCommand,
  ): ComponentOperationResult<ValidatedDesignCommand> {
    const draft = this.draft.getOpenDesignDraftProjection();
    if (draft === null) {
      return rejected(
        "component_property_document_unavailable",
        "Component property edits require an open design.",
      );
    }

    const current = draft.currentDesign;
    if (command.baseDesign !== current && JSON.stringify(command.baseDesign) !== JSON.stringify(current)) {
      return rejected(
        "component_property_stale",
        "The design changed before the component property edit could be applied.",
      );
    }

    if (command.target.kind === "instance-descendant") {
      const target = command.target;
      const resolved = this.resolveInstanceDescendant(
        current,
        target.instanceId,
        target.descendantId,
      );
      if (!resolved.accepted) {
        return { accepted: false, issue: resolved.issue };
      }
      if (hasLockedLayerPath(current, resolved.instance.layerId)) {
        return rejected(
          "component_instance_locked",
          "Unlock the component instance before editing its overrides.",
        );
      }
      if (!overrideSupportsLayer(resolved.descendant, command.property)) {
        return rejected(
          "component_override_unsupported",
          `The selected component descendant does not support a ${command.property} override.`,
        );
      }

      const proposedInstance = findLayer(
        command.design,
        target.instanceId,
      );
      const proposedOverride =
        proposedInstance?.kind === "component-instance"
          ? proposedInstance.overrides.find(
              (override) =>
                override.descendantId === target.descendantId &&
                override.property === command.property,
            )
          : undefined;
      const baseInstance = findLayer(
        command.baseDesign,
        target.instanceId,
      );
      const baseOverride =
        baseInstance?.kind === "component-instance"
          ? baseInstance.overrides.find(
              (override) =>
                override.descendantId === target.descendantId &&
                override.property === command.property,
            )
          : undefined;
      if (proposedOverride === undefined && baseOverride === undefined) {
        return rejected(
          "component_override_command_invalid",
          "The component property proposal does not set or reset its requested override.",
        );
      }

      if (command.property === "image-source" && proposedOverride !== undefined) {
        const projection = this.imageAssetInterface
          .getDocumentImageAssetCollectionProjection(draft.documentId);
        const sourceReady =
          command.design.imageSourceIds.includes(proposedOverride.value as ImageSourceIdentity) &&
          projection.documentId === draft.documentId &&
          projection.state === "available" &&
          projection.assets.some(
            (asset) =>
              asset.sourceId === proposedOverride.value &&
              asset.previewState === "ready",
          );
        if (!sourceReady) {
          return rejected(
            "component_image_source_not_ready",
            "The selected image source must be ready in the authorized document assets.",
          );
        }
      }

      const layout = new ResponsiveLayoutProcessor(undefined, current)
        .resolveComponentInstanceOverrideLayout(command.design, current);
      if (!layout.accepted || layout.design === undefined || layout.resolvedGeometry === undefined) {
        return rejected(
          "component_instance_layout_invalid",
          layout.reason ?? "The component property has invalid dependent layout.",
        );
      }
      return JSON.stringify(layout.design) === JSON.stringify(current)
        ? { accepted: true }
        : {
            accepted: true,
            command: {
              kind: "responsive-layout",
              design: layout.design,
              resolvedGeometry: layout.resolvedGeometry,
            },
          };
    }

    const layer = findLayer(current, command.target.layerId);
    if (layer === undefined || componentDefinitionAncestor(current, layer) === undefined) {
      return rejected(
        "component_definition_required",
        "Component master properties can only be edited on a definition or one of its descendants.",
      );
    }
    const proposedLayer = findLayer(command.design, command.target.layerId);
    if (
      proposedLayer === undefined ||
      !overrideSupportsLayer(proposedLayer, command.property)
    ) {
      return rejected(
        "component_definition_property_invalid",
        "The proposed component master property is not supported by the selected layer.",
      );
    }

    const structure = this.validateDefinitionStructure(command.design);
    if (!structure.accepted) {
      return { accepted: false, issue: structure.issue };
    }
    const layoutDesign = structure.command;
    const reconciled = new PrototypeConfigurationProcessor()
      .reconcileEligibilityAfterHierarchyChange(layoutDesign);
    return { accepted: true, command: reconciled };
  }

  validatePreservedDefinitionInsertion(before: DesignCompositionSnapshot, candidate: DesignCompositionSnapshot,
    insertedIds: readonly AuthoredDesignLayerIdentity[]): ComponentStructureValidationResult {
    try {
      if (before.componentDefinitions !== candidate.componentDefinitions || before.variantFamilies !== candidate.variantFamilies) throw new Error("Component metadata changed during this insertion.");
      assertDocumentResourceBudget(candidate);
      const descendants = new Map<ComponentDefinitionIdentity, Map<string, AuthoredDesignLayerRecord>>();
      const images = new Set(candidate.imageSourceIds);
      for (const id of insertedIds) {
        const instance = findLayer(candidate, id); if (instance?.kind !== "component-instance") continue;
        const definitionId = componentInstanceDefinitionId(candidate, instance);
        const root = definitionId === undefined ? undefined : findDefinitionRoot(candidate, definitionId);
        if (definitionId === undefined || root === undefined) throw new Error(`Component instance ${instance.name} references an unavailable definition.`);
        let logical = descendants.get(definitionId);
        if (logical === undefined) {
          logical = new Map(definitionSubtree(candidate, root.layer).flatMap(layer => layer.logicalDescendantId === undefined ? [] : [[layer.logicalDescendantId, layer] as const]));
          descendants.set(definitionId, logical);
        }
        const overrideKeys = new Set<string>();
        for (const override of instance.overrides) {
          const key = `${override.descendantId}:${override.property}`, target = logical.get(override.descendantId);
          if (overrideKeys.has(key) || target === undefined || !overrideSupportsLayer(target, override.property)) throw new Error(`Component instance ${instance.name} has an invalid override target.`);
          overrideKeys.add(key);
          if (override.property === "text" && (typeof override.value !== "string" || Array.from(override.value).length > 2000)) throw new Error("The copied text override is invalid.");
          if (override.property === "visibility" && typeof override.value !== "boolean") throw new Error("The copied visibility override is invalid.");
          if (override.property === "image-source" && !images.has(override.value)) throw new Error("Import the copied component image source first.");
          if (override.property === "solid-fill" && ![override.value.red,override.value.green,override.value.blue,override.value.alpha].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw new Error("The copied color override is invalid.");
        }
      }
      return { accepted: true, command: candidate };
    } catch (error) { return { accepted: false, issue: makeIssue("component_insertion_invalid", error instanceof Error ? error.message : "The copied component references are invalid.") }; }
  }

  validateDefinitionStructure(
    proposedDesign: DesignCompositionSnapshot,
  ): ComponentStructureValidationResult {
    if (!isCompleteDesignSnapshot(proposedDesign)) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_structure_proposal_invalid",
          "The proposed component structure is not a complete design snapshot.",
        ),
      };
    }

    const current = this.readCurrentDesign();
    const next = structuredClone(proposedDesign);
    const currentIndex = getDesignIndex(current);
    const nextIndex = getDesignIndex(next);
    const changedDefinitionIds = new Set<ComponentDefinitionIdentity>();

    try {
      for (const [definitionKey, definition] of Object.entries(
        next.componentDefinitions,
      )) {
        if (definitionKey !== definition.definitionId) {
          throw new Error("A component definition key does not match its identity.");
        }

        const root = findDefinitionRoot(next, definition.definitionId);
        if (
          root === undefined ||
          root.layer.definitionId !== definition.definitionId
        ) {
          throw new Error(
            `Component definition ${definition.definitionId} has no matching authored root.`,
          );
        }

        const previousRoot = findDefinitionRoot(current, definition.definitionId);
        const previousSubtree =
          previousRoot === undefined
            ? []
            : definitionSubtree(current, previousRoot.layer, currentIndex);
        const previousDescendants = new Map<
          AuthoredDesignLayerIdentity,
          LogicalComponentDescendantIdentity
        >();
        for (const layer of previousSubtree.slice(1)) {
          if (layer.logicalDescendantId !== undefined) {
            previousDescendants.set(layer.layerId, layer.logicalDescendantId);
          }
        }

        const subtree = definitionSubtree(next, root.layer, nextIndex);
        const seenLogicalIds = new Set<string>();
        const layersByLogicalId = new Map<
          LogicalComponentDescendantIdentity,
          AuthoredDesignLayerRecord
        >();
        for (const layer of subtree.slice(1)) {
          if (layer.kind === "component-definition") {
            throw new Error("A component definition cannot contain another main definition.");
          }

          const priorIdentity = previousDescendants.get(layer.layerId);
          const logicalDescendantId =
            priorIdentity ??
            (globalThis.crypto.randomUUID() as LogicalComponentDescendantIdentity);
          if (seenLogicalIds.has(logicalDescendantId)) {
            throw new Error(
              `Component definition ${definition.definitionId} has duplicate logical descendant identities.`,
            );
          }
          seenLogicalIds.add(logicalDescendantId);
          layer.logicalDescendantId = logicalDescendantId;
          layersByLogicalId.set(logicalDescendantId, layer);
        }

        if (
          previousRoot === undefined ||
          JSON.stringify(previousSubtree) !== JSON.stringify(subtree)
        ) {
          changedDefinitionIds.add(definition.definitionId);
        }

        if (!changedDefinitionIds.has(definition.definitionId)) {
          continue;
        }

        for (const [layerKey, layer] of Object.entries(next.layers)) {
          if (layer.kind !== "component-instance") {
            continue;
          }
          const linkedDefinitionId =
            layer.component.kind === "definition"
              ? layer.component.definitionId
              : this.findFamily(next, layer.component.familyId)
                  ?.definitionIdsByMemberId[layer.component.memberId];
          if (linkedDefinitionId !== definition.definitionId) {
            continue;
          }

          const compatibleOverrides = layer.overrides.filter((override) => {
            const descendant = layersByLogicalId.get(override.descendantId);
            return (
              descendant !== undefined &&
              overrideSupportsLayer(descendant, override.property)
            );
          });
          if (compatibleOverrides.length !== layer.overrides.length) {
            next.layers[layerKey] = {
              ...layer,
              overrides: compatibleOverrides,
            };
          }
        }
      }

      const limitIssue = componentDomainLimitIssue(next);
      if (limitIssue !== undefined) {
        return { accepted: false, issue: limitIssue };
      }

      const layout = new ResponsiveLayoutProcessor(undefined, next)
        .resolveComponentInstanceOverrideLayout(next, current);
      if (!layout.accepted || layout.design === undefined) {
        throw new Error(
          layout.reason ??
            "The component structure would invalidate an affected instance layout.",
        );
      }

      return { accepted: true, command: layout.design };
    } catch (error: unknown) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_structure_invalid",
          error instanceof Error
            ? error.message
            : "The proposed component structure is invalid.",
        ),
      };
    }
  }

  reconcileDeletedDefinitions(
    proposedDesign: DesignCompositionSnapshot,
  ): ComponentStructureValidationResult {
    const current = this.readCurrentDesign();
    const next = structuredClone(proposedDesign);
    const deletedDefinitionIds = new Set<ComponentDefinitionIdentity>();

    for (const definition of Object.values(current.componentDefinitions)) {
      const proposedRoot = findLayer(next, definition.rootLayerId);
      const proposedDefinition = next.componentDefinitions[definition.definitionId];
      if (
        proposedRoot?.kind !== "component-definition" ||
        proposedRoot.definitionId !== definition.definitionId ||
        proposedDefinition === undefined
      ) {
        deletedDefinitionIds.add(definition.definitionId);
      }
    }

    if (deletedDefinitionIds.size === 0) {
      return { accepted: true, command: next };
    }

    for (const definitionId of deletedDefinitionIds) {
      const dependencies = scanDefinitionInstances(
        next,
        definitionId,
        new Set(),
      );
      if (dependencies.unresolved.length > 0) {
        return {
          accepted: false,
          issue: makeIssue(
            "component_variant_definition_mapping_missing",
            "A surviving variant instance has no resolvable definition mapping, so this component deletion cannot be validated safely.",
          ),
        };
      }
      if (dependencies.referencing.length > 0) {
        return {
          accepted: false,
          issue: makeIssue(
            "component_definition_in_use",
            `The surviving component instances (${dependencies.referencing.map((instance) => instance.name).join(", ")}) still reference a definition being deleted.`,
          ),
        };
      }
    }

    for (const [key, definition] of Object.entries(next.componentDefinitions)) {
      if (deletedDefinitionIds.has(definition.definitionId)) {
        delete next.componentDefinitions[key];
      }
    }

    const variantFamilies: DesignCompositionSnapshot["variantFamilies"] = {};
    for (const [familyId, family] of Object.entries(next.variantFamilies)) {
      const memberIds = Object.keys(family.memberValues);
      const hasUnmappedMembers = memberIds.some(
        (memberId) =>
          !Object.prototype.hasOwnProperty.call(
            family.definitionIdsByMemberId,
            memberId,
          ),
      );
      const removedMembers = memberIds.filter((memberId) => {
        const definitionId = family.definitionIdsByMemberId[memberId];
        return definitionId !== undefined && deletedDefinitionIds.has(definitionId);
      });
      if (removedMembers.length === 0) {
        variantFamilies[familyId] = family;
        continue;
      }
      if (hasUnmappedMembers) {
        return {
          accepted: false,
          issue: makeIssue(
            "component_variant_definition_mapping_missing",
            `Variant family "${family.name}" has members whose definitions cannot be resolved during component deletion.`,
          ),
        };
      }
      if (removedMembers.length === memberIds.length) {
        continue;
      }
      if (removedMembers.includes(family.defaultMemberId)) {
        return {
          accepted: false,
          issue: makeIssue(
            "component_variant_default_would_be_deleted",
            `Deleting this component would remove the default member of variant family "${family.name}" while other members remain.`,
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

    next.variantFamilies = variantFamilies;
    return { accepted: true, command: next };
  }

  validateDefinitionDeletion(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): { allowed: boolean; issue?: RuntimeIssue } {
    //
    const design = this.readCurrentDesign();
    const removed = new Set(selectedLayerIds);

    for (const layerId of selectedLayerIds) {
      const layer = findLayer(design, layerId);

      if (layer === undefined) {
        return {
          allowed: false,
          issue: makeIssue(
            "component_deletion_target_missing",
            `Layer ${layerId} no longer exists.`,
          ),
        };
      }

      const queue = [layer.layerId];

      while (queue.length > 0) {
        const parentId = queue.shift();

        if (parentId === undefined) {
          continue;
        }

        for (const child of childrenOf(design, parentId)) {
          if (removed.has(child.layerId)) {
            continue;
          }

          removed.add(child.layerId);
          queue.push(child.layerId);
        }
      }
    }

    const removedDefinitions = Object.values(design.componentDefinitions)
      .filter((definition) => removed.has(definition.rootLayerId))
      .map((definition) => definition.definitionId);

    for (const definitionId of removedDefinitions) {
      const dependencies = scanDefinitionInstances(
        design,
        definitionId,
        removed,
      );

      if (dependencies.unresolved.length > 0) {
        return {
          allowed: false,
          issue: makeIssue(
            "component_variant_definition_mapping_missing",
            "A surviving variant instance has no resolvable definition mapping, so this component deletion cannot be validated safely.",
          ),
        };
      }

      if (dependencies.referencing.length > 0) {
        const names = dependencies.referencing.map((instance) => instance.name);
        return {
          allowed: false,
          issue: makeIssue(
            "component_definition_in_use",
            `Resolve or delete the surviving instances (${names.join(", ")}) before deleting this component definition.`,
          ),
        };
      }
    }

    for (const layerId of removed) {
      const layer = findLayer(design, layerId);

      if (layer === undefined) {
        continue;
      }

      const definitionRoot = componentDefinitionAncestor(design, layer);

      if (definitionRoot === undefined) {
        continue;
      }

      const definitionId = Object.values(design.componentDefinitions).find(
        (definition) => definition.rootLayerId === definitionRoot.layerId,
      )?.definitionId;

      if (definitionId === undefined) {
        continue;
      }

      const dependencies = scanDefinitionInstances(
        design,
        definitionId,
        removed,
      );

      if (dependencies.unresolved.length > 0) {
        return {
          allowed: false,
          issue: makeIssue(
            "component_variant_definition_mapping_missing",
            "A surviving variant instance has no resolvable definition mapping, so this component edit cannot be validated safely.",
          ),
        };
      }

      if (dependencies.referencing.length > 0) {
        return {
          allowed: false,
          issue: makeIssue(
            "component_descendant_in_use",
            "Deleting this layer would restructure the resolved subtree of a surviving component instance.",
          ),
        };
      }
    }

    return { allowed: true };
  }

  validatePageDeletion(
    pageId: AuthoredDesignPageIdentity,
  ): { allowed: boolean; issue?: RuntimeIssue } {
    //
    const design = this.readCurrentDesign();
    const page = design.pages.find((candidate) => candidate.pageId === pageId);

    if (page === undefined) {
      return {
        allowed: false,
        issue: makeIssue(
          "component_page_missing",
          "The page no longer exists in the open design.",
        ),
      };
    }

    const pageLayers = Object.values(design.layers).filter(
      (layer) => layer.pageId === pageId,
    );
    const definitionsOnPage = Object.values(design.componentDefinitions)
      .filter((definition) =>
        pageLayers.some((layer) => layer.layerId === definition.rootLayerId),
      );

    for (const definition of definitionsOnPage) {
      const dependencies = scanDefinitionInstances(
        design,
        definition.definitionId,
        new Set(
          pageLayers.map((layer) => layer.layerId),
        ),
      );

      if (dependencies.unresolved.length > 0) {
        return {
          allowed: false,
          issue: makeIssue(
            "component_variant_definition_mapping_missing",
            "A surviving variant instance has no resolvable definition mapping, so this page deletion cannot be validated safely.",
          ),
        };
      }

      if (dependencies.referencing.length > 0) {
        return {
          allowed: false,
          issue: makeIssue(
            "component_definition_in_use",
            `Resolve the component instances (${dependencies.referencing.map((instance) => instance.name).join(", ")}) on other pages before deleting page "${page.name}".`,
          ),
        };
      }
    }

    return { allowed: true };
  }

  duplicatePageComponents(
    design: DesignCompositionSnapshot,
    sourcePageId: AuthoredDesignPageIdentity,
    copiedLayerIds: ReadonlyMap<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >,
  ): {
    design: DesignCompositionSnapshot;
    copiedDefinitionIds: ReadonlyMap<
      ComponentDefinitionIdentity,
      ComponentDefinitionIdentity
    >;
    copiedFamilyIds: ReadonlyMap<
      ComponentVariantFamilyIdentity,
      ComponentVariantFamilyIdentity
    >;
  } {
    const sourcePage = design.pages.find((page) => page.pageId === sourcePageId);
    if (sourcePage === undefined) {
      throw new Error(`Page ${sourcePageId} does not exist in the proposed design.`);
    }

    const sourceLayers = Object.values(design.layers).filter(
      (layer) => layer.pageId === sourcePageId,
    );
    if (
      copiedLayerIds.size !== sourceLayers.length ||
      sourceLayers.some((layer) => !copiedLayerIds.has(layer.layerId))
    ) {
      throw new Error("Page duplication did not provide a complete layer map.");
    }

    const copiedLayers = [...copiedLayerIds.values()].map((layerId) =>
      findLayer(design, layerId),
    );
    if (copiedLayers.some((layer) => layer === undefined)) {
      throw new Error("The copied page layers are not present in the proposal.");
    }
    const copiedPageIds = new Set(
      copiedLayers.flatMap((layer) => (layer === undefined ? [] : [layer.pageId])),
    );
    if (copiedPageIds.size !== 1 || copiedPageIds.has(sourcePageId)) {
      throw new Error("The copied component layers do not belong to one new page.");
    }
    const copiedPageId = [...copiedPageIds][0];
    if (copiedPageId === undefined) {
      throw new Error("The copied page identity is unavailable.");
    }

    const copiedDesign = structuredClone(design);
    const copiedDefinitionIds = new Map<
      ComponentDefinitionIdentity,
      ComponentDefinitionIdentity
    >();
    const definitionsOnPage = Object.values(design.componentDefinitions).filter(
      (definition) =>
        findLayer(design, definition.rootLayerId)?.pageId === sourcePageId,
    );
    for (const definition of definitionsOnPage) {
      const copiedRootId = copiedLayerIds.get(definition.rootLayerId);
      const copiedRoot =
        copiedRootId === undefined ? undefined : findLayer(copiedDesign, copiedRootId);
      if (copiedRootId === undefined || copiedRoot?.kind !== "component-definition") {
        throw new Error(
          `The copied page omitted component definition root ${definition.rootLayerId}.`,
        );
      }
      const copiedDefinitionId =
        globalThis.crypto.randomUUID() as ComponentDefinitionIdentity;
      if (
        Object.values(copiedDesign.componentDefinitions).some(
          (candidate) => candidate.definitionId === copiedDefinitionId,
        ) ||
        [...copiedDefinitionIds.values()].includes(copiedDefinitionId)
      ) {
        throw new Error("A copied component definition identity already exists.");
      }
      copiedDefinitionIds.set(definition.definitionId, copiedDefinitionId);
      copiedDesign.componentDefinitions[copiedDefinitionId] = {
        definitionId: copiedDefinitionId,
        rootLayerId: copiedRootId,
      };
      copiedDesign.layers[copiedRoot.layerId] = {
        ...copiedRoot,
        definitionId: copiedDefinitionId,
      };
    }

    const copiedFamilyIds = new Map<
      ComponentVariantFamilyIdentity,
      ComponentVariantFamilyIdentity
    >();
    const memberIdsByFamily = new Map<
      ComponentVariantFamilyIdentity,
      ReadonlyMap<ComponentVariantMemberIdentity, ComponentVariantMemberIdentity>
    >();
    for (const family of Object.values(design.variantFamilies)) {
      const memberEntries = Object.entries(family.definitionIdsByMemberId);
      const copiedMemberDefinitions = memberEntries.filter(([, definitionId]) =>
        copiedDefinitionIds.has(definitionId),
      );
      if (copiedMemberDefinitions.length === 0) {
        continue;
      }
      if (copiedMemberDefinitions.length !== Object.keys(family.memberValues).length) {
        throw new Error(
          `Variant family ${family.name} spans definitions that are not all on the copied page.`,
        );
      }

      const copiedFamilyId =
        globalThis.crypto.randomUUID() as ComponentVariantFamilyIdentity;
      if (
        Object.values(copiedDesign.variantFamilies).some(
          (candidate) => candidate.familyId === copiedFamilyId,
        ) ||
        [...copiedFamilyIds.values()].includes(copiedFamilyId)
      ) {
        throw new Error("A copied variant-family identity already exists.");
      }
      const memberIds = new Map<
        ComponentVariantMemberIdentity,
        ComponentVariantMemberIdentity
      >();
      const memberValues: Record<string, string> = {};
      const definitionIdsByMemberId: Record<string, ComponentDefinitionIdentity> = {};
      for (const [oldMemberIdText, oldDefinitionId] of copiedMemberDefinitions) {
        const oldMemberId = oldMemberIdText as ComponentVariantMemberIdentity;
        const newMemberId =
          globalThis.crypto.randomUUID() as ComponentVariantMemberIdentity;
        if (
          Object.values(copiedDesign.variantFamilies).some((candidate) =>
            Object.prototype.hasOwnProperty.call(candidate.memberValues, newMemberId),
          ) ||
          [...memberIds.values()].includes(newMemberId)
        ) {
          throw new Error("A copied variant-member identity already exists.");
        }
        const memberValue = family.memberValues[oldMemberId];
        const copiedDefinitionId = copiedDefinitionIds.get(oldDefinitionId);
        if (memberValue === undefined || copiedDefinitionId === undefined) {
          throw new Error(
            `Variant member ${oldMemberId} has an incomplete copied relationship.`,
          );
        }
        memberIds.set(oldMemberId, newMemberId);
        memberValues[newMemberId] = memberValue;
        definitionIdsByMemberId[newMemberId] = copiedDefinitionId;
      }
      const copiedDefaultMemberId = memberIds.get(family.defaultMemberId);
      if (copiedDefaultMemberId === undefined) {
        throw new Error(`Variant family ${family.name} has no copied default member.`);
      }
      copiedFamilyIds.set(family.familyId, copiedFamilyId);
      memberIdsByFamily.set(family.familyId, memberIds);
      copiedDesign.variantFamilies[copiedFamilyId] = {
        ...family,
        familyId: copiedFamilyId,
        memberValues,
        definitionIdsByMemberId,
        defaultMemberId: copiedDefaultMemberId,
      };
    }

    for (const [sourceLayerId, copiedLayerId] of copiedLayerIds) {
      const sourceLayer = findLayer(design, sourceLayerId);
      const copiedLayer = findLayer(copiedDesign, copiedLayerId);
      if (
        sourceLayer?.kind !== "component-instance" ||
        copiedLayer?.kind !== "component-instance"
      ) {
        continue;
      }

      if (sourceLayer.component.kind === "definition") {
        const copiedDefinitionId = copiedDefinitionIds.get(
          sourceLayer.component.definitionId,
        );
        if (copiedDefinitionId !== undefined) {
          copiedDesign.layers[copiedLayerId] = {
            ...copiedLayer,
            component: { kind: "definition", definitionId: copiedDefinitionId },
          };
        }
        continue;
      }

      const copiedFamilyId = copiedFamilyIds.get(sourceLayer.component.familyId);
      const copiedMemberId = memberIdsByFamily
        .get(sourceLayer.component.familyId)
        ?.get(sourceLayer.component.memberId);
      if (copiedFamilyId !== undefined && copiedMemberId !== undefined) {
        copiedDesign.layers[copiedLayerId] = {
          ...copiedLayer,
          component: {
            kind: "variant-member",
            familyId: copiedFamilyId,
            memberId: copiedMemberId,
          },
        };
      }
    }

    const limitIssue = componentDomainLimitIssue(copiedDesign);
    if (limitIssue !== undefined) {
      throw new Error(limitIssue.message);
    }

    return {
      design: copiedDesign,
      copiedDefinitionIds,
      copiedFamilyIds,
    };
  }

  createDefinitionFromFrame(
    targetFrameId: AuthoredDesignLayerIdentity,
    componentName: string,
  ): ComponentOperationResult<ComponentDefinitionConversion> {
    //
    const design = this.readCurrentDesign();
    const target = findLayer(design, targetFrameId);

    if (target === undefined || target.kind !== "frame") {
      return rejected(
        "component_conversion_target_invalid",
        "Choose an ordinary frame to create a component definition.",
      );
    }

    if (target.parentLayerId !== null || target.locked) {
      return rejected(
        "component_conversion_target_ineligible",
        "A component definition must be created from an unlocked page-root frame.",
      );
    }

    if (componentName.trim().length === 0) {
      return rejected(
        "component_name_invalid",
        "Enter a non-empty component name.",
      );
    }

    let descendants: AuthoredDesignLayerRecord[];
    try {
      descendants = definitionSubtree(design, {
        ...target,
        kind: "component-definition",
        definitionId: "" as ComponentDefinitionIdentity,
      } satisfies AuthoredComponentDefinitionLayer).slice(1);
    } catch (error: unknown) {
      return rejected(
        "component_conversion_hierarchy_invalid",
        error instanceof Error
          ? error.message
          : "The frame hierarchy cannot be converted into a component definition.",
      );
    }

    if (descendants.some((layer) => layer.kind === "component-definition")) {
      return rejected("component_conversion_subtree_ineligible",
        "A component definition cannot contain another main definition.");
    }

    if (descendants.some((layer) => layer.pageId !== target.pageId)) {
      return rejected(
        "component_conversion_hierarchy_invalid",
        "Every layer in a component definition must belong to the same page.",
      );
    }

    const definitionId =
      globalThis.crypto.randomUUID() as ComponentDefinitionIdentity;
    if (Object.prototype.hasOwnProperty.call(design.componentDefinitions, definitionId)) {
      return rejected(
        "component_definition_identity_conflict",
        "A component definition with the generated identity already exists.",
      );
    }

    const next = structuredClone(design);
    const {
      logicalDescendantId: _rootLogicalDescendantId,
      ...rootFields
    } = target as AuthoredFrameLayer;
    void _rootLogicalDescendantId;
    const definitionRoot: AuthoredComponentDefinitionLayer = {
      ...rootFields,
      kind: "component-definition",
      definitionId,
      name: componentName.trim(),
    };
    next.layers[target.layerId] = definitionRoot;
    next.componentDefinitions[definitionId] = {
      definitionId,
      rootLayerId: target.layerId,
    };

    for (const descendant of descendants) {
      next.layers[descendant.layerId] = {
        ...descendant,
        logicalDescendantId:
          globalThis.crypto.randomUUID() as LogicalComponentDescendantIdentity,
      };
    }

    const cleanup = new PrototypeConfigurationProcessor().planEligibilityCleanup(
      targetFrameId,
    );
    next.prototype = {
      ...next.prototype,
      startFrameId: cleanup.startFrameId,
      interactions: cleanup.interactions,
    };

    const limitIssue = componentDomainLimitIssue(next);
    if (limitIssue !== undefined) {
      return { accepted: false, issue: limitIssue };
    }

    return {
      accepted: true,
      command: {
        layer: definitionRoot,
        descendants: descendants.map((descendant) => {
          const converted = findLayer(next, descendant.layerId);
          if (converted === undefined) {
            throw new Error(
              `The converted component omitted descendant ${descendant.layerId}.`,
            );
          }
          return converted;
        }),
        prototype: next.prototype,
      },
    };
  }

  createVariantFamily(
    selectedDefinitionId: ComponentDefinitionIdentity,
    familyName: string,
  ): ComponentOperationResult<ComponentVariantFamilyRecord> {
    //
    const design = this.readCurrentDesign();
    const root = findDefinitionRoot(design, selectedDefinitionId);

    if (root === undefined || root.layer.parentLayerId !== null) {
      return rejected(
        "component_family_definition_ineligible",
        "Choose a page-root component definition to create a variant family.",
      );
    }

    if (familyName.trim().length === 0) {
      return rejected(
        "component_family_name_invalid",
        "Enter a non-empty variant-family name.",
      );
    }

    if (
      Object.values(design.variantFamilies).some((family) =>
        Object.values(family.definitionIdsByMemberId).includes(selectedDefinitionId),
      )
    ) {
      return rejected(
        "component_definition_already_in_variant_family",
        "This component definition already belongs to a variant family.",
      );
    }

    const familyId =
      globalThis.crypto.randomUUID() as ComponentVariantFamilyIdentity;
    const memberId =
      globalThis.crypto.randomUUID() as ComponentVariantMemberIdentity;
    if (
      Object.prototype.hasOwnProperty.call(design.variantFamilies, familyId) ||
      Object.values(design.variantFamilies).some((family) =>
        Object.prototype.hasOwnProperty.call(family.memberValues, memberId),
      )
    ) {
      return rejected(
        "component_variant_identity_conflict",
        "A generated component family or member identity is already in use.",
      );
    }

    const family: ComponentVariantFamilyRecord = {
      familyId,
      name: familyName.trim(),
      propertyName: "State",
      memberValues: { [memberId]: "Default" },
      definitionIdsByMemberId: { [memberId]: selectedDefinitionId },
      defaultMemberId: memberId,
    };
    const next = structuredClone(design);
    next.variantFamilies[familyId] = family;
    const limitIssue = componentDomainLimitIssue(next);
    if (limitIssue !== undefined) {
      return { accepted: false, issue: limitIssue };
    }
    return { accepted: true, command: family };
  }

  duplicateFamilyMember(
    selectedDefinitionId: ComponentDefinitionIdentity,
  ): ComponentOperationResult<VariantMemberDuplication> {
    //
    const design = this.readCurrentDesign();
    const selectedRoot = findDefinitionRoot(design, selectedDefinitionId);

    if (selectedRoot === undefined) {
      return rejected(
        "component_definition_missing",
        "The selected component definition no longer exists.",
      );
    }

    const matches = Object.values(design.variantFamilies).flatMap((family) =>
      Object.entries(family.definitionIdsByMemberId)
        .filter(([, definitionId]) => definitionId === selectedDefinitionId)
        .map(([memberId]) => ({ family, memberId: memberId as ComponentVariantMemberIdentity })),
    );
    if (matches.length !== 1) {
      return rejected(
        "component_variant_definition_ambiguous",
        "The selected definition must map to exactly one family member before it can be duplicated.",
      );
    }
    const source = matches[0];
    if (source === undefined) {
      return rejected(
        "component_variant_definition_missing",
        "The selected definition has no family member to duplicate.",
      );
    }

    let sourceLayers: AuthoredDesignLayerRecord[];
    try {
      sourceLayers = definitionSubtree(design, selectedRoot.layer);
    } catch (error: unknown) {
      return rejected(
        "component_definition_hierarchy_invalid",
        error instanceof Error
          ? error.message
          : "The selected component hierarchy cannot be duplicated.",
      );
    }
    if (
      sourceLayers.some(
        (layer) =>
          layer.kind === "component-definition" &&
          layer.layerId !== selectedRoot.layer.layerId,
      )
    ) {
      return rejected(
        "component_definition_subtree_ineligible",
        "A family member definition cannot contain another main definition.",
      );
    }

    const existingLimitIssue = componentDomainLimitIssue(design);
    if (existingLimitIssue !== undefined) {
      return { accepted: false, issue: existingLimitIssue };
    }
    if (
      Object.keys(design.componentDefinitions).length >=
        componentDomainLimits.maxDefinitions ||
      Object.keys(source.family.memberValues).length >=
        componentDomainLimits.maxMembersPerFamily ||
      Object.keys(design.layers).length + sourceLayers.length >
        componentDomainLimits.maxAuthoredLayers
    ) {
      return rejected(
        "component_duplication_limit_exceeded",
        "Duplicating this variant would exceed the component definition, family-member, or authored-layer limit.",
      );
    }

    const layerIds = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >();
    for (const layer of sourceLayers) {
      const copiedLayerId =
        globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
      if (
        Object.values(design.layers).some(
          (existing) => existing.layerId === copiedLayerId,
        ) ||
        [...layerIds.values()].includes(copiedLayerId)
      ) {
        return rejected(
          "component_layer_identity_conflict",
          "A generated component layer identity is already in use.",
        );
      }
      layerIds.set(layer.layerId, copiedLayerId);
    }

    const definitionId =
      globalThis.crypto.randomUUID() as ComponentDefinitionIdentity;
    const memberId =
      globalThis.crypto.randomUUID() as ComponentVariantMemberIdentity;
    if (
      Object.prototype.hasOwnProperty.call(design.componentDefinitions, definitionId) ||
      Object.values(design.variantFamilies).some((family) =>
        Object.prototype.hasOwnProperty.call(family.memberValues, memberId),
      )
    ) {
      return rejected(
        "component_variant_identity_conflict",
        "A generated component definition or member identity is already in use.",
      );
    }

    const usedValues = new Set(Object.values(source.family.memberValues));
    let variantNumber = 2;
    while (usedValues.has(`Variant ${variantNumber}`)) {
      variantNumber += 1;
    }
    const memberValue = `Variant ${variantNumber}`;
    const siblings = Object.values(design.layers).filter(
      (layer) =>
        layer.pageId === selectedRoot.layer.pageId &&
        layer.parentLayerId === null,
    );
    const siblingOrder = siblings.reduce(
      (maximum, layer) => Math.max(maximum, layer.siblingOrder),
      -1,
    ) + 1;
    const copiedRootId = layerIds.get(selectedRoot.layer.layerId);
    if (copiedRootId === undefined) {
      return rejected(
        "component_definition_copy_invalid",
        "The copied component definition has no root identity.",
      );
    }

    const copiedLayers = sourceLayers.map((layer) => {
      if (layer.layerId !== selectedRoot.layer.layerId) {
        return copyLayerWithIdentityMap(layer, layerIds);
      }
      const { logicalDescendantId: _logicalDescendantId, ...rootFields } =
        selectedRoot.layer;
      void _logicalDescendantId;
      return {
        ...rootFields,
        layerId: copiedRootId,
        definitionId,
        parentLayerId: null,
        siblingOrder,
      };
    });
    const definition: ComponentDefinitionRecord = {
      definitionId,
      rootLayerId: copiedRootId,
    };
    const family: ComponentVariantFamilyRecord = {
      ...source.family,
      memberValues: {
        ...source.family.memberValues,
        [memberId]: memberValue,
      },
      definitionIdsByMemberId: {
        ...source.family.definitionIdsByMemberId,
        [memberId]: definitionId,
      },
    };
    const duplication: VariantMemberDuplication = {
      family,
      definition,
      layers: copiedLayers,
    };
    const next = structuredClone(design);
    next.componentDefinitions[definition.definitionId] = definition;
    next.variantFamilies[family.familyId] = family;
    for (const layer of copiedLayers) {
      next.layers[layer.layerId] = layer;
    }
    const limitIssue = componentDomainLimitIssue(next);
    if (limitIssue !== undefined) {
      return { accepted: false, issue: limitIssue };
    }
    return { accepted: true, command: duplication };
  }

  setVariantValueFromDraft(
    variantId: ComponentVariantMemberIdentity,
    value: string,
  ): ComponentOperationResult {
    //
    const design = this.readCurrentDesign();
    const families = this.familyForMember(design, variantId);

    if (families.length !== 1) {
      return rejected(
        "component_variant_member_ambiguous",
        "The variant member must belong to exactly one family.",
      );
    }

    const family = families[0];

    if (family === undefined) {
      throw new Error("The variant family is unavailable.");
    }

    if (value.trim().length === 0) {
      return rejected(
        "component_variant_value_invalid",
        "Enter a non-empty variant value.",
      );
    }

    const duplicateValue = Object.entries(family.memberValues).some(
      ([memberId, memberValue]) =>
        memberId !== variantId && memberValue === value,
    );

    if (duplicateValue) {
      return rejected(
        "component_variant_value_duplicate",
        "Variant values must be unique within their family.",
      );
    }

    if (family.memberValues[variantId] === value) {
      return { accepted: true };
    }

    useDesignStore.getState().applyVariantValueChange(variantId, value);
    return { accepted: true };
  }

  setDefaultMember(
    familyId: ComponentVariantFamilyIdentity,
    memberId: ComponentVariantMemberIdentity,
  ): ComponentOperationResult {
    //
    const design = this.readCurrentDesign();
    const family = this.findFamily(design, familyId);

    if (
      family === undefined ||
      !Object.prototype.hasOwnProperty.call(family.memberValues, memberId)
    ) {
      return rejected(
        "component_variant_member_invalid",
        "The selected variant member does not belong to this family.",
      );
    }

    if (family.defaultMemberId === memberId) {
      return { accepted: true };
    }

    useDesignStore
      .getState()
      .applyDefaultVariantMemberChange(familyId, memberId);
    return { accepted: true };
  }

  validateInsertionVariant(
    familyId: ComponentVariantFamilyIdentity,
    memberId: ComponentVariantMemberIdentity,
  ): { accepted: boolean; issue?: RuntimeIssue } {
    //
    const design = this.readCurrentDesign();
    const family = this.findFamily(design, familyId);

    if (
      family === undefined ||
      !Object.prototype.hasOwnProperty.call(family.memberValues, memberId)
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_variant_member_invalid",
          "The selected variant member does not belong to this family.",
        ),
      };
    }

    useEditorUiStore.setState({ pendingComponentVariant: { familyId, memberId } });
    return { accepted: true };
  }

  resolveInstanceHit(
    hit: ComponentCanvasHit,
  ): EditorLayerSelectionReference | undefined {
    const instance = findLayer(this.readCurrentDesign(), hit.instanceId);
    if (instance === undefined || instance.kind !== "component-instance") {
      return undefined;
    }

    if (hit.descendantId === undefined) {
      return { kind: "authored-layer", layerId: instance.layerId };
    }

    const resolved = this.resolveInstanceDescendant(
      this.readCurrentDesign(),
      hit.instanceId,
      hit.descendantId,
    );
    if (!resolved.accepted) {
      return undefined;
    }

    return {
      kind: "component-descendant",
      instanceId: hit.instanceId,
      descendantId: hit.descendantId,
    };
  }

  readInstanceText(
    design: DesignCompositionSnapshot,
    instanceId: AuthoredDesignLayerIdentity,
    descendantId: LogicalComponentDescendantIdentity,
    resolveLayout = false,
  ): AuthoredTextLayer | undefined {
    const resolved = this.resolveInstanceDescendant(design, instanceId, descendantId);
    if (!resolved.accepted || resolved.descendant.kind !== "text") {
      return undefined;
    }
    const { instance, root, descendant } = resolved;
    if (resolveLayout) {
      const occurrence = new ResponsiveLayoutProcessor().resolveComponentOccurrence(design, instance, root.layerId);
      const effectiveLayer = findLayer(occurrence, descendant.layerId);
      return effectiveLayer?.kind === "text" ? effectiveLayer : undefined;
    }
    const override = instance.overrides.find(
      (entry) => entry.property === "text" && entry.descendantId === descendantId,
    );
    return override?.property === "text" ? { ...descendant, text: override.value } : descendant;
  }

  proposeInstanceTextOverride(
    design: DesignCompositionSnapshot,
    instanceId: AuthoredDesignLayerIdentity,
    descendantId: LogicalComponentDescendantIdentity,
    value: string,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    const resolved = this.resolveInstanceDescendant(design, instanceId, descendantId);
    if (!resolved.accepted) {
      return { accepted: false, issue: resolved.issue };
    }
    if (resolved.descendant.kind !== "text" || Array.from(value).length > 2000) {
      return rejected("component_text_invalid", "Choose a text layer and enter at most 2,000 Unicode code points.");
    }
    if (hasLockedLayerPath(design, instanceId)) {
      return rejected("component_instance_locked", "Unlock the component instance and its containing layers before editing text.");
    }
    const existing = resolved.instance.overrides.find(
      (entry) => entry.property === "text" && entry.descendantId === descendantId,
    );
    if ((existing?.value ?? resolved.descendant.text) === value) {
      return { accepted: true };
    }
    const next = structuredClone(design);
    const instanceEntry = Object.entries(next.layers).find(([, layer]) => layer.layerId === instanceId);
    const instance = instanceEntry?.[1];
    if (instanceEntry === undefined || instance?.kind !== "component-instance") {
      return rejected("component_instance_missing", "The selected component instance no longer exists.");
    }
    next.layers[instanceEntry[0]] = {
      ...instance,
      overrides: upsertOverride(instance.overrides, { property: "text", descendantId, value }),
    };
    const resolution = new ResponsiveLayoutProcessor(undefined, design)
      .resolveComponentInstanceOverrideLayout(next, design);
    return resolution.accepted && resolution.design !== undefined
      ? { accepted: true, command: resolution.design }
      : rejected("component_instance_layout_invalid", resolution.reason ?? "The text override has invalid layout.");
  }

  applySolidFillChange(
    selection: EditorLayerSelectionReference[],
    value: SrgbColor,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    //
    const design = this.readCurrentDesign();
    const next = structuredClone(design);
    let hasDefinitionEdit = false;

    for (const reference of selection) {
      if (reference.kind === "component-descendant") {
        const resolved = this.resolveInstanceDescendant(
          design,
          reference.instanceId,
          reference.descendantId,
        );

        if (!resolved.accepted) {
          return { accepted: false, issue: resolved.issue };
        }

        if (resolved.instance.locked) {
          return rejected(
            "component_instance_locked",
            "Unlock the component instance before editing its overrides.",
          );
        }

        if (!isSolidFillTarget(resolved.descendant)) {
          return rejected(
            "component_solid_fill_unsupported",
            "The selected component descendant does not support a solid-fill override.",
          );
        }

        const instanceEntry = Object.entries(next.layers).find(
          ([, layer]) => layer.layerId === resolved.instance.layerId,
        );
        if (
          instanceEntry === undefined ||
          instanceEntry[1].kind !== "component-instance"
        ) {
          return rejected(
            "component_instance_missing",
            "The selected component instance is no longer available.",
          );
        }
        const currentInstance = instanceEntry[1];
        const existing = currentInstance.overrides.find(
          (override) =>
            override.descendantId === reference.descendantId &&
            override.property === "solid-fill",
        );

        if (
          existing?.property === "solid-fill" &&
          sameColor(existing.value, value)
        ) {
          continue;
        }

        const updatedInstance: AuthoredComponentInstanceLayer = {
          ...currentInstance,
          overrides: upsertOverride(currentInstance.overrides, {
            descendantId: reference.descendantId,
            property: "solid-fill",
            value,
          }),
        };
        next.layers[instanceEntry[0]] = updatedInstance;
        continue;
      }

      const layer = findLayer(design, reference.layerId);

      if (layer === undefined) {
        return rejected(
          "component_layer_missing",
          "The selected component layer no longer exists.",
        );
      }

      const root = componentDefinitionAncestor(design, layer);

      if (root === undefined) {
        return rejected(
          "component_definition_required",
          "Solid-fill propagation requires a component-definition layer or one of its authored descendants.",
        );
      }
      hasDefinitionEdit = true;

      if (!isSolidFillTarget(layer)) {
        return rejected(
          "component_solid_fill_unsupported",
          "The selected component layer does not support a solid fill.",
        );
      }

      const updated = setSolidFill(layer, value);

      if (updated === undefined) {
        throw new Error("The selected layer's solid fill cannot be updated.");
      }

      const entry = Object.entries(next.layers).find(
        ([, candidate]) => candidate.layerId === layer.layerId,
      );

      if (entry === undefined) {
        throw new Error("The selected component layer disappeared.");
      }

      next.layers[entry[0]] = updated;
    }

    if (hasDefinitionEdit) {
      const structure = this.validateDefinitionStructure(next);
      if (!structure.accepted) {
        return { accepted: false, issue: structure.issue };
      }
      return {
        accepted: true,
        command: new PrototypeConfigurationProcessor()
          .reconcileEligibilityAfterHierarchyChange(structure.command),
      };
    }

    const layout = new ResponsiveLayoutProcessor(undefined, design)
      .resolveComponentInstanceOverrideLayout(next, design);
    if (!layout.accepted || layout.design === undefined) {
      return rejected(
        "component_instance_layout_invalid",
        layout.reason ?? "The component fill override has invalid layout.",
      );
    }
    return { accepted: true, command: layout.design };
  }

  setImageSourceOverride(
    instanceId: AuthoredDesignLayerIdentity,
    descendantId: LogicalComponentDescendantIdentity,
    sourceId: ImageSourceIdentity,
  ): ComponentImageSourceOverrideResult {
    //
    const draft = this.draft.getOpenDesignDraftProjection();

    if (draft === null) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_image_document_unavailable",
          "Component image overrides require an open design.",
        ),
      };
    }

    const design = draft.currentDesign;
    const resolved = this.resolveInstanceDescendant(
      design,
      instanceId,
      descendantId,
    );

    if (!resolved.accepted) {
      return { accepted: false, issue: resolved.issue };
    }

    if (resolved.instance.locked) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_instance_locked",
          "Unlock the component instance before editing its overrides.",
        ),
      };
    }

    if (resolved.descendant.kind !== "image") {
      return {
        accepted: false,
        issue: makeIssue(
          "component_image_override_unsupported",
          "The selected component descendant is not an image.",
        ),
      };
    }

    if (!design.imageSourceIds.includes(sourceId)) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_image_source_unavailable",
          "The selected image source is not referenced by the open design.",
        ),
      };
    }

    const collection = this.imageAssetInterface
      .getDocumentImageAssetCollectionProjection(draft.documentId);

    if (
      collection.documentId !== draft.documentId ||
      collection.state !== "available"
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_image_asset_projection_unavailable",
          "The authorized document image assets are not available.",
        ),
      };
    }

    const asset = collection.assets.find(
      (candidate) => candidate.sourceId === sourceId,
    );

    if (asset === undefined) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_image_source_unavailable",
          "The selected image source is not available in the authorized document assets.",
        ),
      };
    }

    if (asset.previewState !== "ready") {
      return {
        accepted: false,
        issue: makeIssue(
          "component_image_source_not_ready",
          "The selected image source must finish authorized preview loading before it can be used.",
        ),
      };
    }

    const existingOverride = resolved.instance.overrides.find(
      (override) =>
        override.descendantId === descendantId &&
        override.property === "image-source",
    );

    if (
      (existingOverride?.property === "image-source" &&
        existingOverride.value === sourceId) ||
      (existingOverride === undefined && resolved.descendant.sourceId === sourceId)
    ) {
      return { accepted: true };
    }

    const instanceEntry = Object.entries(design.layers).find(
      ([, layer]) => layer.layerId === resolved.instance.layerId,
    );

    if (
      instanceEntry === undefined ||
      instanceEntry[1].kind !== "component-instance"
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_instance_unavailable",
          "The component instance changed before its image override could be applied.",
        ),
      };
    }

    const next = structuredClone(design);
    const nextInstance = next.layers[instanceEntry[0]];

    if (
      nextInstance === undefined ||
      nextInstance.kind !== "component-instance"
    ) {
      return {
        accepted: false,
        issue: makeIssue(
          "component_instance_unavailable",
          "The component instance changed before its image override could be applied.",
        ),
      };
    }

    nextInstance.overrides = upsertOverride(nextInstance.overrides, {
      descendantId,
      property: "image-source",
      value: sourceId,
    });
    return {
      accepted: true,
      command: {
        kind: "component-image-source-override",
        documentId: draft.documentId,
        instanceId,
        descendantId,
        sourceId,
        baseDesign: design,
        design: next,
      },
    };
  }

  setDescendantVisibilityOverride(
    instanceId: AuthoredDesignLayerIdentity,
    descendantId: LogicalComponentDescendantIdentity,
    visible: boolean,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    //
    const design = this.readCurrentDesign();
    const resolved = this.resolveInstanceDescendant(
      design,
      instanceId,
      descendantId,
    );

    if (!resolved.accepted) {
      return { accepted: false, issue: resolved.issue };
    }

    if (resolved.instance.locked) {
      return rejected(
        "component_instance_locked",
        "Unlock the component instance before editing its overrides.",
      );
    }

    const existing = resolved.instance.overrides.find(
      (override) =>
        override.descendantId === descendantId &&
        override.property === "visibility",
    );

    if (
      (existing?.property === "visibility" && existing.value === visible) ||
      (existing === undefined && resolved.descendant.visible === visible)
    ) {
      return { accepted: true };
    }

    const next = structuredClone(design);
    const entry = Object.entries(next.layers).find(
      ([, layer]) => layer.layerId === resolved.instance.layerId,
    );
    if (entry === undefined || entry[1].kind !== "component-instance") {
      throw new Error("The selected component instance disappeared.");
    }
    next.layers[entry[0]] = {
      ...entry[1],
      overrides: upsertOverride(entry[1].overrides, {
        descendantId,
        property: "visibility",
        value: visible,
      }),
    };

    const resolvedLayout = new ResponsiveLayoutProcessor(undefined, design)
      .resolveComponentInstanceOverrideLayout(next, design);
    if (!resolvedLayout.accepted || resolvedLayout.design === undefined) {
      return rejected(
        "component_instance_layout_invalid",
        resolvedLayout.reason ?? "The visibility override has invalid layout.",
      );
    }
    return { accepted: true, command: resolvedLayout.design };
  }

  resetPropertyOverride(
    instanceId: AuthoredDesignLayerIdentity,
    descendantId: LogicalComponentDescendantIdentity,
    property: ComponentOverrideProperty,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    //
    const design = this.readCurrentDesign();
    const resolved = this.resolveInstanceDescendant(
      design,
      instanceId,
      descendantId,
    );

    if (!resolved.accepted) {
      return { accepted: false, issue: resolved.issue };
    }

    if (hasLockedLayerPath(design, instanceId)) {
      return rejected(
        "component_instance_locked",
        "Unlock the component instance before resetting its overrides.",
      );
    }

    const matchingOverride = resolved.instance.overrides.find(
      (override) =>
        override.descendantId === descendantId &&
        override.property === property,
    );

    if (matchingOverride === undefined) {
      return { accepted: true };
    }

    const next = structuredClone(design);
    const entry = Object.entries(next.layers).find(
      ([, layer]) => layer.layerId === resolved.instance.layerId,
    );

    if (entry === undefined || entry[1].kind !== "component-instance") {
      throw new Error("The selected component instance disappeared.");
    }

    next.layers[entry[0]] = {
      ...entry[1],
      overrides: entry[1].overrides.filter(
        (override) =>
          override.descendantId !== descendantId ||
          override.property !== property,
      ),
    };
    const resolvedLayout = new ResponsiveLayoutProcessor(undefined, design)
      .resolveComponentInstanceOverrideLayout(next, design);
    if (!resolvedLayout.accepted || resolvedLayout.design === undefined) {
      return rejected(
        "component_instance_layout_invalid",
        resolvedLayout.reason ?? "The restored component value has invalid layout.",
      );
    }
    return { accepted: true, command: resolvedLayout.design };
  }

  resetAllInstanceOverrides(
    instanceId: AuthoredDesignLayerIdentity,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    //
    const design = this.readCurrentDesign();
    const layer = findLayer(design, instanceId);

    if (layer === undefined || layer.kind !== "component-instance") {
      return rejected(
        "component_instance_missing",
        "The selected component instance no longer exists.",
      );
    }

    if (layer.locked) {
      return rejected(
        "component_instance_locked",
        "Unlock the component instance before resetting its overrides.",
      );
    }

    if (layer.overrides.length === 0) {
      return { accepted: true };
    }

    const next = structuredClone(design);
    const entry = Object.entries(next.layers).find(
      ([, candidate]) => candidate.layerId === instanceId,
    );

    if (entry === undefined || entry[1].kind !== "component-instance") {
      throw new Error("The selected component instance disappeared.");
    }

    next.layers[entry[0]] = { ...entry[1], overrides: [] };
    const resolvedLayout = new ResponsiveLayoutProcessor(undefined, design)
      .resolveComponentInstanceOverrideLayout(next, design);
    if (!resolvedLayout.accepted || resolvedLayout.design === undefined) {
      return rejected(
        "component_instance_layout_invalid",
        resolvedLayout.reason ?? "Restoring the component overrides has invalid layout.",
      );
    }
    return { accepted: true, command: resolvedLayout.design };
  }

  switchInstanceVariant(
    instanceId: AuthoredDesignLayerIdentity,
    memberId: ComponentVariantMemberIdentity,
    presentationDesign?: DesignCompositionSnapshot,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    //
    const design = presentationDesign ?? this.readCurrentDesign();
    const instance = findLayer(design, instanceId);

    if (instance === undefined || instance.kind !== "component-instance") {
      return rejected(
        "component_instance_missing",
        "The selected component instance no longer exists.",
      );
    }

    if (instance.locked && presentationDesign === undefined) {
      return rejected(
        "component_instance_locked",
        "Unlock the component instance before changing its variant.",
      );
    }

    const families = this.familyForMember(design, memberId);

    if (families.length !== 1) {
      return rejected(
        "component_variant_member_ambiguous",
        "The selected variant member must belong to exactly one family.",
      );
    }

    if (
      instance.component.kind !== "variant-member" ||
      instance.component.familyId !== families[0]?.familyId
    ) {
      return rejected(
        "component_variant_family_mismatch",
        "The selected member does not belong to the instance's variant family.",
      );
    }

    const family = families[0];
    if (family === undefined) {
      return rejected(
        "component_variant_family_missing",
        "The selected component variant family is unavailable.",
      );
    }
    const definitionId = family.definitionIdsByMemberId[memberId];
    if (definitionId === undefined) {
      return rejected(
        "component_variant_definition_mapping_missing",
        "The selected variant member has no linked component definition.",
      );
    }
    if (
      family.familyId === instance.component.familyId &&
      memberId === instance.component.memberId
    ) {
      return { accepted: true };
    }
    const nextRoot = findDefinitionRoot(design, definitionId);
    if (nextRoot === undefined) {
      return rejected(
        "component_variant_definition_missing",
        "The selected variant member's component definition is unavailable.",
      );
    }

    let nextDefinitionLayers: AuthoredDesignLayerRecord[];
    try {
      nextDefinitionLayers = definitionSubtree(design, nextRoot.layer);
    } catch (error: unknown) {
      return rejected(
        "component_definition_hierarchy_invalid",
        error instanceof Error
          ? error.message
          : "The selected variant hierarchy cannot be resolved.",
      );
    }
    const nextLayersByLogicalId = new Map<
      LogicalComponentDescendantIdentity,
      AuthoredDesignLayerRecord
    >();
    for (const layer of nextDefinitionLayers.slice(1)) {
      if (layer.logicalDescendantId !== undefined) {
        nextLayersByLogicalId.set(layer.logicalDescendantId, layer);
      }
    }

    const compatibleOverrides = instance.overrides.filter((override) => {
      const target = nextLayersByLogicalId.get(override.descendantId);
      return target !== undefined && overrideSupportsLayer(target, override.property);
    });
    const next = structuredClone(design);
    const instanceEntry = Object.entries(next.layers).find(
      ([, layer]) => layer.layerId === instanceId,
    );
    if (
      instanceEntry === undefined ||
      instanceEntry[1].kind !== "component-instance"
    ) {
      return rejected(
        "component_instance_missing",
        "The selected component instance is no longer available.",
      );
    }
    next.layers[instanceEntry[0]] = {
      ...instanceEntry[1],
      component: { kind: "variant-member", familyId: family.familyId, memberId },
      overrides: compatibleOverrides,
    };

    const limitIssue = componentDomainLimitIssue(next);
    if (limitIssue !== undefined) {
      return { accepted: false, issue: limitIssue };
    }

    const layout = new ResponsiveLayoutProcessor(undefined, design)
      .resolveComponentInstanceOverrideLayout(next);
    if (!layout.accepted || layout.design === undefined) {
      return rejected(
        "component_variant_layout_invalid",
        layout.reason ?? "The selected variant has invalid dependent layout.",
      );
    }
    return { accepted: true, command: layout.design };
  }

  resolveMainDefinition(
    instanceId: AuthoredDesignLayerIdentity,
  ):
    | { found: false }
    | {
        found: true;
        definitionId: ComponentDefinitionIdentity;
        pageId: AuthoredDesignPageIdentity;
      } {
    //
    const design = this.readCurrentDesign();
    const instance = findLayer(design, instanceId);

    if (instance === undefined || instance.kind !== "component-instance") {
      return { found: false };
    }

    const component = instance.component;
    const definitionId =
      component.kind === "definition"
        ? component.definitionId
        : Object.values(design.variantFamilies).find(
            (family) => family.familyId === component.familyId,
          )?.definitionIdsByMemberId[component.memberId];
    if (definitionId === undefined) {
      return { found: false };
    }

    const root = findDefinitionRoot(design, definitionId);

    if (root === undefined) {
      return { found: false };
    }

    return {
      found: true,
      definitionId: root.definition.definitionId,
      pageId: root.layer.pageId,
    };
  }

  detachInstance(
    instanceId: AuthoredDesignLayerIdentity,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    //
    const design = this.readCurrentDesign();
    const instance = findLayer(design, instanceId);

    if (instance === undefined || instance.kind !== "component-instance") {
      return rejected(
        "component_instance_missing",
        "The selected component instance no longer exists.",
      );
    }

    if (instance.locked) {
      return rejected(
        "component_instance_locked",
        "Unlock the component instance before detaching it.",
      );
    }

    const definitionId = componentInstanceDefinitionId(design, instance);
    if (definitionId === undefined) {
      return rejected(
        "component_variant_definition_mapping_missing",
        "The component instance has no definition mapping.",
      );
    }
    const definitionRoot = findDefinitionRoot(design, definitionId);
    if (definitionRoot === undefined) {
      return rejected(
        "component_definition_missing",
        "The instance's component definition is unavailable.",
      );
    }

    let resolvedLayers: AuthoredDesignLayerRecord[];
    try {
      resolvedLayers = definitionSubtree(design, definitionRoot.layer);
    } catch (error: unknown) {
      return rejected(
        "component_definition_hierarchy_invalid",
        error instanceof Error
          ? error.message
          : "The component definition hierarchy cannot be detached.",
      );
    }
    if (
      resolvedLayers.some(
        (layer) =>
          (layer.kind === "component-definition" &&
            layer.layerId !== definitionRoot.layer.layerId) ||
          layer.kind === "component-instance",
      )
    ) {
      return rejected(
        "component_detach_subtree_unsupported",
        "The component hierarchy contains a nested definition or linked instance that cannot be detached.",
      );
    }

    let resolvedInstanceGeometry:
      | { x: number; y: number; width: number; height: number }
      | undefined;
    try {
      resolvedInstanceGeometry = new ResponsiveLayoutProcessor(undefined, design)
        .resolvePreview({ snapshot: design }).geometry[instance.layerId];
    } catch (error: unknown) {
      return rejected(
        "component_detach_layout_invalid",
        error instanceof Error
          ? error.message
          : "The component instance layout cannot be resolved.",
      );
    }
    if (resolvedInstanceGeometry === undefined) {
      return rejected(
        "component_detach_layout_invalid",
        "The component instance has no resolved bounds.",
      );
    }

    const layerIds = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >([[definitionRoot.layer.layerId, instance.layerId]]);
    for (const layer of resolvedLayers.slice(1)) {
      const copiedId =
        globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
      if (
        Object.values(design.layers).some(
          (existing) => existing.layerId === copiedId,
        ) ||
        [...layerIds.values()].includes(copiedId)
      ) {
        return rejected(
          "component_detach_identity_conflict",
          "A generated detached-layer identity is already in use.",
        );
      }
      layerIds.set(layer.layerId, copiedId);
    }

    const next = structuredClone(design);
    const { logicalDescendantId: _rootLogicalId, ...rootFields } =
      definitionRoot.layer;
    void _rootLogicalId;
    const detachedRoot: AuthoredFrameLayer = {
      ...rootFields,
      kind: "frame",
      layerId: instance.layerId,
      pageId: instance.pageId,
      parentLayerId: instance.parentLayerId,
      siblingOrder: instance.siblingOrder,
      name: instance.name,
      visible: instance.visible,
      locked: instance.locked,
      opacityPercent: instance.opacityPercent * definitionRoot.layer.opacityPercent / 100,
      transform: {
        ...instance.transform,
        x: resolvedInstanceGeometry.x,
        y: resolvedInstanceGeometry.y,
      },
      responsiveRules: instance.responsiveRules,
      size: {
        width: resolvedInstanceGeometry.width,
        height: resolvedInstanceGeometry.height,
      },
    };
    const instanceEntry = Object.entries(next.layers).find(
      ([, layer]) => layer.layerId === instance.layerId,
    );
    if (instanceEntry === undefined) {
      return rejected(
        "component_instance_missing",
        "The component instance is no longer available.",
      );
    }
    next.layers[instanceEntry[0]] = detachedRoot;

    for (const layer of resolvedLayers.slice(1)) {
      const copiedLayer = copyLayerWithIdentityMap(layer, layerIds);
      const { logicalDescendantId: _logicalId, ...detachedFields } =
        copiedLayer;
      void _logicalId;
      const overrides = instance.overrides.filter(
        (override) => override.descendantId === layer.logicalDescendantId,
      );
      const resolvedLayer = overrides.reduce(
        (currentLayer, override) => applyComponentOverride(currentLayer, override),
        detachedFields as AuthoredDesignLayerRecord,
      );
      next.layers[resolvedLayer.layerId] = {
        ...resolvedLayer,
        pageId: instance.pageId,
      };
    }

    const limitIssue = componentDomainLimitIssue(next);
    if (limitIssue !== undefined) {
      return { accepted: false, issue: limitIssue };
    }

    const layout = new ResponsiveLayoutProcessor(undefined, design)
      .resolveComponentInstanceOverrideLayout(next);
    if (!layout.accepted || layout.design === undefined) {
      return rejected(
        "component_detach_layout_invalid",
        layout.reason ?? "The detached component hierarchy has invalid layout.",
      );
    }
    const prototypeCleanup = new PrototypeConfigurationProcessor()
      .cleanupDeletedReferences(design, layout.design);
    if (!prototypeCleanup.accepted) {
      return { accepted: false, issue: prototypeCleanup.issue };
    }
    return { accepted: true, command: prototypeCleanup.command };
  }

  removeVariantMember(
    familyId: ComponentVariantFamilyIdentity,
    memberId: ComponentVariantMemberIdentity,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    //
    const design = this.readCurrentDesign();
    const family = this.findFamily(design, familyId);

    if (
      family === undefined ||
      !Object.prototype.hasOwnProperty.call(family.memberValues, memberId)
    ) {
      return rejected(
        "component_variant_member_invalid",
        "The selected variant member does not belong to this family.",
      );
    }

    if (family.defaultMemberId === memberId) {
      return rejected(
        "component_default_member_reassignment_required",
        "Choose another default member before removing the current default.",
      );
    }

    const referencedInstances = Object.values(design.layers).filter(
      (layer) =>
        layer.kind === "component-instance" &&
        layer.component.kind === "variant-member" &&
        layer.component.familyId === familyId &&
        layer.component.memberId === memberId,
    );

    if (referencedInstances.length > 0) {
      return rejected(
        "component_variant_member_in_use",
        `Detach or remove these instances before removing the variant: ${referencedInstances
          .map((instance) => `${instance.name} (${instance.layerId})`)
          .join(", ")}.`,
      );
    }

    const definitionId = family.definitionIdsByMemberId[memberId];
    if (definitionId === undefined) {
      return rejected(
        "component_variant_definition_mapping_missing",
        "The selected variant member has no linked component definition.",
      );
    }
    const root = findDefinitionRoot(design, definitionId);
    if (root === undefined) {
      return rejected(
        "component_definition_missing",
        "The selected variant member's component definition is unavailable.",
      );
    }
    const dependencies = scanDefinitionInstances(
      design,
      definitionId,
      new Set(),
    );
    if (dependencies.unresolved.length > 0) {
      return rejected(
        "component_variant_definition_mapping_missing",
        "A surviving component instance has no resolvable definition mapping, so this member cannot be removed safely.",
      );
    }
    if (dependencies.referencing.length > 0) {
      return rejected(
        "component_definition_in_use",
        `The component definition is still used by ${dependencies.referencing.map((instance) => instance.name).join(", ")}.`,
      );
    }

    let subtree: AuthoredDesignLayerRecord[];
    try {
      subtree = definitionSubtree(design, root.layer);
    } catch (error: unknown) {
      return rejected(
        "component_definition_hierarchy_invalid",
        error instanceof Error
          ? error.message
          : "The selected component definition cannot be removed safely.",
      );
    }
    const next = structuredClone(design);
    for (const layer of subtree) {
      const entry = Object.entries(next.layers).find(
        ([, candidate]) => candidate.layerId === layer.layerId,
      );
      if (entry !== undefined) {
        delete next.layers[entry[0]];
      }
    }
    const definitionEntry = Object.entries(next.componentDefinitions).find(
      ([, definition]) => definition.definitionId === definitionId,
    );
    if (definitionEntry !== undefined) {
      delete next.componentDefinitions[definitionEntry[0]];
    }

    const memberValues = { ...family.memberValues };
    const definitionIdsByMemberId = { ...family.definitionIdsByMemberId };
    delete memberValues[memberId];
    delete definitionIdsByMemberId[memberId];
    next.variantFamilies[family.familyId] = {
      ...family,
      memberValues,
      definitionIdsByMemberId,
    };

    for (const [key, layer] of Object.entries(next.layers)) {
      if (
        layer.pageId === root.layer.pageId &&
        layer.parentLayerId === null &&
        layer.siblingOrder > root.layer.siblingOrder
      ) {
        next.layers[key] = { ...layer, siblingOrder: layer.siblingOrder - 1 };
      }
    }

    const prototypeCleanup = new PrototypeConfigurationProcessor()
      .cleanupDeletedReferences(design, next);
    if (!prototypeCleanup.accepted) {
      return { accepted: false, issue: prototypeCleanup.issue };
    }
    return { accepted: true, command: prototypeCleanup.command };
  }

  resolve_instance_placement_proposal(
    asset_id: ComponentDefinitionIdentity | ComponentVariantFamilyIdentity,
    member_id: ComponentVariantMemberIdentity | null,
    placement: ComponentPlacementProposal,
  ): ComponentPlacementResolution {
    if (
      placement.assetId !== asset_id ||
      placement.memberId !== member_id
    ) {
      return {
        valid: false,
        issue: makeIssue(
          "component_placement_identity_mismatch",
          "The placement proposal no longer matches the selected component asset and member.",
        ),
      };
    }

    return this.resolveInstancePlacementProposal(placement);
  }

  create_linked_instance(
    proposal: ComponentPlacementProposal,
  ): ComponentOperationResult<DesignCompositionSnapshot> {
    return this.createLinkedInstance(proposal);
  }

  resolve_tree_target(
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ): EditorLayerSelectionReference {
    return this.resolveTreeTarget(target);
  }

  validate_definition_structure(
    proposedDesign: DesignCompositionSnapshot,
  ): ComponentStructureValidationResult {
    return this.validateDefinitionStructure(proposedDesign);
  }

  validate_definition_deletion(
    selected_layer_ids: AuthoredDesignLayerIdentity[],
  ): { allowed: boolean; issue?: RuntimeIssue } {
    return this.validateDefinitionDeletion(selected_layer_ids);
  }

  create_definition_from_frame(
    target_frame_id: AuthoredDesignLayerIdentity,
    component_name: string,
  ): ComponentOperationResult<ComponentDefinitionConversion> {
    return this.createDefinitionFromFrame(target_frame_id, component_name);
  }

  resolve_instance_hit(
    hit: ComponentCanvasHit,
  ): EditorLayerSelectionReference | undefined {
    return this.resolveInstanceHit(hit);
  }

  resolve_main_definition(
    instance_id: AuthoredDesignLayerIdentity,
  ):
    | { found: false }
    | {
        found: true;
        definitionId: ComponentDefinitionIdentity;
        pageId: AuthoredDesignPageIdentity;
      } {
    return this.resolveMainDefinition(instance_id);
  }
}

//
//
