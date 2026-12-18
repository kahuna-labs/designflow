import { resourceBudgets } from "../../../../../packages/design-core/resources/resource-budgets";
import type { DragEvent } from "react";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import { LayerHierarchyProcessor } from "../hierarchy/layer-hierarchy-processor";
import { PrototypeConfigurationProcessor } from "../prototype/prototype-configuration-processor";
import { ReusableComponentProcessor } from "../components/reusable-component-processor";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  PrototypeAction,
  PrototypeInteractionIdentity,
} from "../../models/design-primitives";
import type {
  AuthoredDesignLayerRecord,
  AuthoredDesignPageRecord,
} from "../../models/authored-design";
import type {
  DesignCompositionSnapshot,
  PrototypeInteractionRecord,
} from "../../models/design-composition";

type PageDuplicationValidation = ReturnType<
  LayerHierarchyProcessor["validatePageDuplication"]
>;

export class DocumentPageManagementProcessor {
  private readonly hierarchy = new LayerHierarchyProcessor();
  private readonly prototype = new PrototypeConfigurationProcessor();
  private readonly components = new ReusableComponentProcessor();

  private readCurrentDesign(): DesignCompositionSnapshot {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      throw new Error("Page operations require an open design.");
    }

    return projection.currentDesign;
  }

  private findPageIndex(
    design: DesignCompositionSnapshot,
    pageId: AuthoredDesignPageIdentity,
  ): number | undefined {
    const matches = design.pages.flatMap((page, index) =>
      page.pageId === pageId ? [index] : [],
    );

    if (matches.length > 1) {
      throw new Error(`Page identity ${pageId} is duplicated.`);
    }

    return matches[0];
  }

  private findLayer(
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

  private newPageId(): AuthoredDesignPageIdentity {
    return globalThis.crypto.randomUUID() as AuthoredDesignPageIdentity;
  }

  private newLayerId(): AuthoredDesignLayerIdentity {
    return globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
  }

  private newInteractionId(): PrototypeInteractionIdentity {
    return globalThis.crypto.randomUUID() as PrototypeInteractionIdentity;
  }

  private setFeedback(message: string): void {
    useEditorUiStore.setState((state) =>
      state.viewValidationFeedback === message
        ? state
        : { viewValidationFeedback: message },
    );
  }

  private clearFeedback(): void {
    useEditorUiStore.setState((state) =>
      state.viewValidationFeedback === null
        ? state
        : { viewValidationFeedback: null },
    );
  }

  private commitDesign(design: DesignCompositionSnapshot): void {
    // Zustand's public setState is wrapped by the existing Immer and zundo middleware.
    useDesignStore.setState({ currentDesign: design });
  }

  private isContainer(layer: AuthoredDesignLayerRecord): boolean {
    return (
      layer.kind === "frame" ||
      layer.kind === "component-definition" ||
      layer.kind === "group" ||
      layer.kind === "mask-group"
    );
  }

  private validatePageHierarchy(
    design: DesignCompositionSnapshot,
    pageId: AuthoredDesignPageIdentity,
    pageLayers: AuthoredDesignLayerRecord[],
  ): string | undefined {
    const layersById = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerRecord
    >();
    const siblingOrders = new Map<string, Set<number>>();

    for (const layer of pageLayers) {
      if (layer.pageId !== pageId) {
        return `Layer ${layer.layerId} does not belong to the selected page.`;
      }

      if (layersById.has(layer.layerId)) {
        return `Layer identity ${layer.layerId} is duplicated.`;
      }

      layersById.set(layer.layerId, layer);

      if (
        !Number.isSafeInteger(layer.siblingOrder) ||
        layer.siblingOrder < 0
      ) {
        return `Layer ${layer.layerId} has an invalid sibling order.`;
      }

      const parentKey = JSON.stringify([
        layer.pageId,
        layer.parentLayerId,
      ]);
      const orders = siblingOrders.get(parentKey) ?? new Set<number>();

      if (orders.has(layer.siblingOrder)) {
        return "Sibling layers contain a duplicate stacking order.";
      }

      orders.add(layer.siblingOrder);
      siblingOrders.set(parentKey, orders);
    }

    for (const layer of pageLayers) {
      if (layer.parentLayerId !== null) {
        const parent = layersById.get(layer.parentLayerId);

        if (parent === undefined || !this.isContainer(parent)) {
          return `Layer ${layer.layerId} has an invalid containing parent.`;
        }

        if (parent.kind === "component-instance") {
          return "A linked component instance cannot contain authored children.";
        }
      }

      const visited = new Set<AuthoredDesignLayerIdentity>([layer.layerId]);
      let parentId = layer.parentLayerId;

      while (parentId !== null) {
        if (visited.has(parentId)) {
          return "The authored layer hierarchy contains a cycle.";
        }

        visited.add(parentId);
        const parent = layersById.get(parentId);

        if (parent === undefined) {
          return `Layer ${layer.layerId} references a parent outside its page.`;
        }

        parentId = parent.parentLayerId;
      }

      if (layer.kind === "boolean") {
        for (const operandId of layer.operandLayerIds) {
          const matches = Object.values(design.layers).filter(
            (candidate) => candidate.layerId === operandId,
          );

          if (matches.length !== 1) {
            return `Boolean layer ${layer.layerId} references a missing or duplicated operand.`;
          }
        }
      }

      if (layer.kind === "mask-group") {
        const memberIds = [
          layer.boundaryLayerId,
          ...layer.contentLayerIds,
        ];

        if (new Set(memberIds).size !== memberIds.length) {
          return `Mask group ${layer.layerId} contains duplicate members.`;
        }

        for (const memberId of memberIds) {
          const member = layersById.get(memberId);

          if (member === undefined || member.parentLayerId !== layer.layerId) {
            return `Mask group ${layer.layerId} references a member outside its hierarchy.`;
          }
        }

        const directChildren = pageLayers.filter(
          (candidate) => candidate.parentLayerId === layer.layerId,
        );

        if (
          directChildren.length !== memberIds.length ||
          directChildren.some((child) => !memberIds.includes(child.layerId))
        ) {
          return `Mask group ${layer.layerId} contains unsupported children.`;
        }
      }
    }

    return undefined;
  }

  private remapLayerReference(
    layerId: AuthoredDesignLayerIdentity,
    layerIds: ReadonlyMap<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >,
  ): AuthoredDesignLayerIdentity {
    return layerIds.get(layerId) ?? layerId;
  }

  private requireMappedLayerId(
    layerId: AuthoredDesignLayerIdentity,
    layerIds: ReadonlyMap<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >,
  ): AuthoredDesignLayerIdentity {
    const mappedId = layerIds.get(layerId);

    if (mappedId === undefined) {
      throw new Error(`Page duplication omitted copied layer ${layerId}.`);
    }

    return mappedId;
  }

  private copyLayer(
    layer: AuthoredDesignLayerRecord,
    newLayerId: AuthoredDesignLayerIdentity,
    newPageId: AuthoredDesignPageIdentity,
    layerIds: ReadonlyMap<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >,
  ): AuthoredDesignLayerRecord {
    const parentLayerId =
      layer.parentLayerId === null
        ? null
        : this.requireMappedLayerId(layer.parentLayerId, layerIds);
    const identity = {
      layerId: newLayerId,
      pageId: newPageId,
      parentLayerId,
    };

    switch (layer.kind) {
      case "boolean":
        return {
          ...layer,
          ...identity,
          operandLayerIds: layer.operandLayerIds.map((operandId) =>
            this.remapLayerReference(operandId, layerIds),
          ),
        };

      case "mask-group":
        return {
          ...layer,
          ...identity,
          boundaryLayerId: this.remapLayerReference(
            layer.boundaryLayerId,
            layerIds,
          ),
          contentLayerIds: layer.contentLayerIds.map((contentId) =>
            this.remapLayerReference(contentId, layerIds),
          ),
        };

      case "component-instance":
        return { ...layer, ...identity };

      default:
        return { ...layer, ...identity };
    }
  }

  private copyPrototypeInteraction(
    interaction: PrototypeInteractionRecord,
    layerIds: ReadonlyMap<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >,
    variantMemberIds: ReadonlyMap<string, string>,
  ): PrototypeInteractionRecord {
    const sourceLayerId = layerIds.get(interaction.sourceLayerId);

    if (sourceLayerId === undefined) {
      throw new Error(
        `Page duplication omitted interaction source ${interaction.sourceLayerId}.`,
      );
    }

    let action: PrototypeAction = interaction.action;

    switch (interaction.action.kind) {
      case "navigate-to":
      case "open-overlay":
        action = {
          ...interaction.action,
          destinationFrameId: this.remapLayerReference(
            interaction.action.destinationFrameId,
            layerIds,
          ),
        };
        break;
      case "back":
      case "close-overlay":
        action = interaction.action;
        break;
      case "change-variant":
        action = {
          ...interaction.action,
          memberId: (variantMemberIds.get(interaction.action.memberId) ??
            interaction.action.memberId) as typeof interaction.action.memberId,
        };
        break;
    }

    return {
      ...interaction,
      interactionId: this.newInteractionId(),
      sourceLayerId,
      trigger: interaction.trigger ?? "click",
      action,
    };
  }

  private clearPageReorderProposal(): void {
    useEditorUiStore.setState((state) =>
      state.pageReorderProposal === null
        ? state
        : { pageReorderProposal: null },
    );
  }

  private clearPendingPageDeletion(): void {
    useEditorUiStore.setState((state) =>
      state.pendingPageDeletionId === null
        ? state
        : { pendingPageDeletionId: null },
    );
  }

  createPage(): void {
    // 
    const design = this.readCurrentDesign();

    if (design.pages.length >= resourceBudgets.maxDocumentPages) {
      this.setFeedback(`A document cannot contain more than ${resourceBudgets.maxDocumentPages} pages.`);
      return;
    }

    const pageId = this.newPageId();

    if (design.pages.some((page) => page.pageId === pageId)) {
      throw new Error(`Generated page identity ${pageId} already exists.`);
    }

    const page: AuthoredDesignPageRecord = {
      pageId,
      name: `Page ${design.pages.length + 1}`,
      guides: [],
    };
    const next = structuredClone(design);
    next.pages.push(page);
    this.commitDesign(next);
    this.switchPage(pageId);
    this.clearFeedback();
  }

  switchPage(pageId: AuthoredDesignPageIdentity): void {
    // 
    const design = this.readCurrentDesign();
    const pageIndex = this.findPageIndex(design, pageId);

    if (pageIndex === undefined) {
      this.setFeedback(`Page ${pageId} does not exist in the open design.`);
      return;
    }

    useEditorUiStore.setState((state) => {
      const continuity = { ...state.continuity };
      delete continuity.selectedPrototypeInteractionId;

      return {
        continuity: {
          ...continuity,
          activePageId: pageId,
          selection: [],
          expandedLayerIds: [],
        },
        hover: null,
        prototypeSourceLayerId: null,
        prototypeInteractionDraft: null,
        prototypeConnectionProposal: null,
        responsiveLayoutPreview: null,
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
      };
    });
    this.clearFeedback();
  }

  renamePage(pageId: AuthoredDesignPageIdentity, name: string): void {
    // 
    const design = this.readCurrentDesign();
    const pageIndex = this.findPageIndex(design, pageId);

    if (pageIndex === undefined) {
      this.setFeedback(`Page ${pageId} does not exist in the open design.`);
      return;
    }

    const page = design.pages[pageIndex];

    if (page === undefined) {
      throw new Error(`Page ${pageId} is unavailable.`);
    }

    if (page.name === name) {
      this.clearFeedback();
      return;
    }

    const next = structuredClone(design);
    const nextPage = next.pages[pageIndex];

    if (nextPage === undefined) {
      throw new Error(`Page ${pageId} is unavailable in the proposed design.`);
    }

    next.pages[pageIndex] = { ...nextPage, name };
    this.commitDesign(next);
    this.clearFeedback();
  }

  beginPageReorder(
    pageId: AuthoredDesignPageIdentity,
    event: DragEvent<HTMLElement>,
  ): void {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", pageId);

    const design = this.readCurrentDesign();

    if (this.findPageIndex(design, pageId) === undefined) {
      this.setFeedback(`Page ${pageId} does not exist in the open design.`);
      return;
    }

    useEditorUiStore.setState({
      pageReorderProposal: {
        draggedPageId: pageId,
        insertionPosition: null,
        active: true,
      },
    });
    this.clearFeedback();
  }

  previewPageReorder(
    targetPageId: AuthoredDesignPageIdentity,
    event: DragEvent<HTMLElement>,
  ): void {
    // 
    event.preventDefault();

    const proposal = useEditorUiStore.getState().pageReorderProposal;

    if (proposal === null || !proposal.active) {
      return;
    }

    const design = this.readCurrentDesign();
    const targetIndex = this.findPageIndex(design, targetPageId);

    if (targetIndex === undefined) {
      this.setFeedback(`Page ${targetPageId} does not exist in the open design.`);
      return;
    }

    const bounds = event.currentTarget.getBoundingClientRect();
    const insertionPosition =
      targetIndex + (event.clientY >= bounds.top + bounds.height / 2 ? 1 : 0);

    useEditorUiStore.setState((state) => {
      const current = state.pageReorderProposal;

      if (
        current === null ||
        !current.active ||
        current.draggedPageId !== proposal.draggedPageId ||
        current.insertionPosition === insertionPosition
      ) {
        return state;
      }

      return {
        pageReorderProposal: {
          ...current,
          insertionPosition,
        },
      };
    });
    this.clearFeedback();
  }

  reorderPage(
    pageId: AuthoredDesignPageIdentity,
    insertionPosition: number,
  ): void {
    // 
    const design = this.readCurrentDesign();
    const targetIndex = this.findPageIndex(design, pageId);

    if (targetIndex === undefined) {
      this.setFeedback(`Page ${pageId} does not exist in the open design.`);
      this.clearPageReorderProposal();
      return;
    }

    if (
      !Number.isSafeInteger(insertionPosition) ||
      insertionPosition < 0 ||
      insertionPosition > design.pages.length
    ) {
      this.setFeedback("The indicated page insertion position is invalid.");
      this.clearPageReorderProposal();
      return;
    }

    const proposal = useEditorUiStore.getState().pageReorderProposal;
    const movedPageId =
      proposal !== null && proposal.active ? proposal.draggedPageId : pageId;
    const sourceIndex = this.findPageIndex(design, movedPageId);

    if (sourceIndex === undefined) {
      this.setFeedback(`Page ${movedPageId} does not exist in the open design.`);
      this.clearPageReorderProposal();
      return;
    }

    const pages = [...design.pages];
    const movedPage = pages.splice(sourceIndex, 1)[0];

    if (movedPage === undefined) {
      throw new Error(`Page ${movedPageId} is unavailable.`);
    }

    const adjustedPosition = Math.min(
      insertionPosition - (sourceIndex < insertionPosition ? 1 : 0),
      pages.length,
    );

    if (
      adjustedPosition < 0 ||
      adjustedPosition > pages.length
    ) {
      this.setFeedback("The indicated page insertion position is invalid.");
      this.clearPageReorderProposal();
      return;
    }

    pages.splice(adjustedPosition, 0, movedPage);

    const changed = pages.some(
      (page, index) => page.pageId !== design.pages[index]?.pageId,
    );

    if (changed) {
      const next = structuredClone(design);
      next.pages = pages;
      this.commitDesign(next);
    }

    this.clearPageReorderProposal();
    this.clearFeedback();
  }

  cancelPageReorder(): void {
    // 
    this.clearPageReorderProposal();
  }

  cancelPageReorderIfUncommitted(): void {
    // 
    this.clearPageReorderProposal();
  }

  clearUncommittedPageReorder(): void {
    // 
    this.clearPageReorderProposal();
  }

  duplicatePage(pageId: AuthoredDesignPageIdentity): void {
    // 
    const design = this.readCurrentDesign();
    const sourceIndex = this.findPageIndex(design, pageId);

    if (sourceIndex === undefined) {
      this.setFeedback(`Page ${pageId} does not exist in the open design.`);
      return;
    }

    const sourcePage = design.pages[sourceIndex];

    if (sourcePage === undefined) {
      throw new Error(`Page ${pageId} is unavailable.`);
    }

    const pageLayers = Object.values(design.layers).filter(
      (layer) => layer.pageId === pageId,
    );
    const hierarchyIssue = this.validatePageHierarchy(
      design,
      pageId,
      pageLayers,
    );

    if (hierarchyIssue !== undefined) {
      this.setFeedback(hierarchyIssue);
      return;
    }

    const validation: PageDuplicationValidation =
      this.hierarchy.validatePageDuplication(pageId);

    if (!validation.accepted) {
      if (validation.reason === undefined) {
        throw new Error(
          "Page duplication rejection omitted its required reason.",
        );
      }

      this.setFeedback(validation.reason);
      return;
    }

    const allocatedLayerIds = validation.allocatedLayerIds;

    if (allocatedLayerIds === undefined) {
      throw new Error(
        "Page duplication acceptance omitted its allocated layer identities.",
      );
    }

    if (allocatedLayerIds.length !== pageLayers.length) {
      throw new Error(
        "Page duplication allocated an incomplete set of layer identities.",
      );
    }

    if (
      new Set(allocatedLayerIds).size !== allocatedLayerIds.length ||
      allocatedLayerIds.some((layerId) =>
        Object.values(design.layers).some(
          (layer) => layer.layerId === layerId,
        ),
      )
    ) {
      throw new Error("Page duplication allocated a conflicting layer identity.");
    }

    const sourceLayerIds = new Set(
      pageLayers.map((layer) => layer.layerId),
    );
    const layerIds = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerIdentity
    >();

    pageLayers.forEach((layer, index) => {
      const allocatedId = allocatedLayerIds[index];

      if (allocatedId === undefined) {
        throw new Error(
          `Page duplication omitted an identity for layer ${layer.layerId}.`,
        );
      }

      layerIds.set(layer.layerId, allocatedId);
    });

    for (const layer of pageLayers) {
      if (layer.kind === "component-instance") {
        const component = layer.component;
        if (component.kind === "definition") {
          if (
            !Object.values(design.componentDefinitions).some(
              (definition) =>
                definition.definitionId === component.definitionId,
            )
          ) {
            throw new Error(
              `Component instance ${layer.layerId} references a missing definition.`,
            );
          }
        } else {
          const family = Object.values(design.variantFamilies).find(
            (candidate) => candidate.familyId === component.familyId,
          );
          if (
            family === undefined ||
            !Object.prototype.hasOwnProperty.call(
              family.memberValues,
              component.memberId,
            ) ||
            family.definitionIdsByMemberId[component.memberId] === undefined
          ) {
            throw new Error(
              `Component instance ${layer.layerId} references a missing variant member.`,
            );
          }
        }
      }

      if (
        layer.kind === "boolean" &&
        layer.operandLayerIds.some(
          (operandId) => !sourceLayerIds.has(operandId),
        )
      ) {
        for (const operandId of layer.operandLayerIds) {
          if (this.findLayer(design, operandId) === undefined) {
            throw new Error(
              `Boolean layer ${layer.layerId} references missing operand ${operandId}.`,
            );
          }
        }
      }
    }

    const copiedPageId = this.newPageId();

    if (
      design.pages.some((page) => page.pageId === copiedPageId)
    ) {
      throw new Error(`Generated page identity ${copiedPageId} already exists.`);
    }

    const copiedGuides = sourcePage.guides.map((guide) => {
      const guideId = globalThis.crypto.randomUUID();

      if (
        design.pages.some((page) =>
          page.guides.some((existingGuide) => existingGuide.guideId === guideId),
        )
      ) {
        throw new Error(`Generated guide identity ${guideId} already exists.`);
      }

      return { ...guide, guideId };
    });

    const copiedPage: AuthoredDesignPageRecord = {
      pageId: copiedPageId,
      name: `${sourcePage.name} (copy)`,
      guides: copiedGuides,
    };

    const copiedLayers = pageLayers.map((layer, index) => {
      const copiedLayerId = allocatedLayerIds[index];

      if (copiedLayerId === undefined) {
        throw new Error(
          `Page duplication omitted an identity for layer ${layer.layerId}.`,
        );
      }

      return this.copyLayer(
        layer,
        copiedLayerId,
        copiedPageId,
        layerIds,
      );
    });

    let next = structuredClone(design);
    next.pages.splice(sourceIndex + 1, 0, copiedPage);

    for (const copiedLayer of copiedLayers) {
      if (Object.prototype.hasOwnProperty.call(next.layers, copiedLayer.layerId)) {
        throw new Error(
          `Copied layer identity ${copiedLayer.layerId} already exists.`,
        );
      }

      next.layers[copiedLayer.layerId] = copiedLayer;
    }

    let componentDuplication: ReturnType<
      ReusableComponentProcessor["duplicatePageComponents"]
    >;
    try {
      componentDuplication = this.components.duplicatePageComponents(
        next,
        pageId,
        layerIds,
      );
    } catch (error: unknown) {
      this.setFeedback(
        error instanceof Error
          ? error.message
          : "The component page copy could not be validated.",
      );
      return;
    }
    next = componentDuplication.design;
    const copiedVariantMemberIds = new Map<string, string>();
    for (const [sourceFamilyId, copiedFamilyId] of
      componentDuplication.copiedFamilyIds) {
      const sourceFamily = design.variantFamilies[sourceFamilyId];
      const copiedFamily = next.variantFamilies[copiedFamilyId];
      if (sourceFamily === undefined || copiedFamily === undefined) {
        throw new Error("Page duplication omitted a copied variant family.");
      }
      for (const sourceMemberId of Object.keys(sourceFamily.memberValues)) {
        const sourceDefinitionId =
          sourceFamily.definitionIdsByMemberId[sourceMemberId];
        const copiedDefinitionId =
          sourceDefinitionId === undefined
            ? undefined
            : componentDuplication.copiedDefinitionIds.get(
                sourceDefinitionId,
              );
        const copiedMemberId =
          copiedDefinitionId === undefined
            ? undefined
            : Object.entries(copiedFamily.definitionIdsByMemberId).find(
                ([, definitionId]) => definitionId === copiedDefinitionId,
              )?.[0];
        if (copiedMemberId === undefined) {
          throw new Error(
            `Page duplication omitted copied variant member ${sourceMemberId}.`,
          );
        }
        if (
          !Object.prototype.hasOwnProperty.call(
            copiedFamily.memberValues,
            copiedMemberId,
          )
        ) {
          throw new Error(
            `Copied variant member ${copiedMemberId} has no member value.`,
          );
        }
        copiedVariantMemberIds.set(sourceMemberId, copiedMemberId);
      }
    }

    const copiedInteractionIds = new Set<PrototypeInteractionIdentity>();

    for (const interaction of Object.values(design.prototype.interactions)) {
      if (!layerIds.has(interaction.sourceLayerId)) {
        continue;
      }

      const copiedInteraction = this.copyPrototypeInteraction(
        interaction,
        layerIds,
        copiedVariantMemberIds,
      );

      if (
        Object.prototype.hasOwnProperty.call(
          next.prototype.interactions,
          copiedInteraction.interactionId,
        )
      ) {
        throw new Error(
          `Copied interaction identity ${copiedInteraction.interactionId} already exists.`,
        );
      }

      copiedInteractionIds.add(copiedInteraction.interactionId);
      next.prototype.interactions[copiedInteraction.interactionId] =
        copiedInteraction;
    }

    // Validate only the copied interactions; preserve existing interactions and the document's start frame.
    const reconciled = this.prototype.reconcileEligibilityAfterHierarchyChange(
      next,
    );
    const validCopiedInteractions: Record<
      string,
      PrototypeInteractionRecord
    > = {};

    for (const interactionId of copiedInteractionIds) {
      const interaction =
        reconciled.prototype.interactions[interactionId];

      if (interaction !== undefined) {
        validCopiedInteractions[interactionId] = interaction;
      }
    }

    next.prototype = {
      startFrameId: design.prototype.startFrameId,
      interactions: {
        ...design.prototype.interactions,
        ...validCopiedInteractions,
      },
    };

    this.commitDesign(next);
    this.switchPage(copiedPageId);
    this.clearFeedback();
  }

  requestPageDeletion(pageId: AuthoredDesignPageIdentity): void {
    // 
    const design = this.readCurrentDesign();
    const pageIndex = this.findPageIndex(design, pageId);

    if (pageIndex === undefined) {
      this.setFeedback(`Page ${pageId} does not exist in the open design.`);
      return;
    }

    if (design.pages.length <= 1) {
      this.setFeedback("The final page in a document cannot be deleted.");
      return;
    }

    const page = design.pages[pageIndex];

    if (page === undefined) {
      throw new Error(`Page ${pageId} is unavailable.`);
    }

    const hasLayers = Object.values(design.layers).some(
      (layer) => layer.pageId === pageId,
    );

    if (!hasLayers && page.guides.length === 0) {
      this.deletePage(pageId);
      return;
    }

    useEditorUiStore.setState((state) =>
      state.pendingPageDeletionId === pageId
        ? state
        : { pendingPageDeletionId: pageId },
    );
    this.clearFeedback();
  }

  cancelPageDeletion(): void {
    // 
    this.clearPendingPageDeletion();
  }

  deletePage(pageId: AuthoredDesignPageIdentity): void {
    // 
    const design = this.readCurrentDesign();
    const pageIndex = this.findPageIndex(design, pageId);

    if (pageIndex === undefined) {
      this.setFeedback(`Page ${pageId} does not exist in the open design.`);
      return;
    }

    if (design.pages.length <= 1) {
      this.setFeedback("The final page in a document cannot be deleted.");
      return;
    }

    const componentValidation = this.components.validatePageDeletion(pageId);

    if (!componentValidation.allowed) {
      const issue = componentValidation.issue;

      if (issue === undefined) {
        throw new Error(
          "Component page-deletion rejection omitted its required issue.",
        );
      }

      this.setFeedback(issue.message);
      return;
    }

    const pageLayers = Object.values(design.layers).filter(
      (layer) => layer.pageId === pageId,
    );
    const deletedLayerIds = new Set(
      pageLayers.map((layer) => layer.layerId),
    );
    let next = structuredClone(design);

    for (const [key, layer] of Object.entries(next.layers)) {
      if (layer.pageId === pageId) {
        delete next.layers[key];
      }
    }

    for (const [key, definition] of Object.entries(
      next.componentDefinitions,
    )) {
      if (deletedLayerIds.has(definition.rootLayerId)) {
        delete next.componentDefinitions[key];
      }
    }

    next.pages.splice(pageIndex, 1);
    const prototypeCleanup = this.prototype.cleanupDeletedPageReferences(
      pageId,
      next,
    );
    if (!prototypeCleanup.accepted) {
      this.setFeedback(prototypeCleanup.issue.message);
      return;
    }
    next = prototypeCleanup.command.proposedDesign;

    const reconciled =
      this.prototype.reconcileEligibilityAfterHierarchyChange(next);
    next.prototype = reconciled.prototype;

    this.commitDesign(next);

    const activePageId =
      useEditorUiStore.getState().continuity.activePageId;

    if (activePageId === pageId) {
      const replacementIndex = Math.min(pageIndex, next.pages.length - 1);
      const replacementPage = next.pages[replacementIndex];

      if (replacementPage === undefined) {
        throw new Error(
          "Page deletion did not leave an available active page.",
        );
      }

      this.switchPage(replacementPage.pageId);
    } else {
      this.clearPendingPageDeletion();
    }

    this.clearFeedback();
  }
}

// 
