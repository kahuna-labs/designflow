import { normalizeMaskHierarchy } from "../../../../packages/design-core/scene/normalize-mask-hierarchy.js";
import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { temporal } from "zundo";
import { captureImmutableTree, recordedSceneEdit } from "../../../../packages/design-core/scene/scene-edits";

import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";
import type { AuthoredDesignLayerRecord } from "../models/authored-design";
import type {
  ComponentDefinitionConversion,
  ComponentVariantFamilyRecord,
  VariantMemberDuplication,
  DesignCompositionSnapshot,
  PrototypeInteractionRecord,
} from "../models/design-composition";
import type {
  ImportedDocumentTransportResponse,
} from "../contracts/document-transport";
import type { SavedDocumentTransportResponse } from "../contracts/document-transport";
import type { OpenDesignDraftProjection } from "../models/runtime-projections";
import type {
  ComponentImageSourceOverrideCommand,
  ResponsiveLayerGeometry,
  ValidatedDesignCommand,
} from "../contracts/editor-state";

interface DesignStoreState {
  documentId: AuthoredDocumentIdentity | null;
  documentName: string | null;
  acknowledgedRevisionId: SavedRevisionIdentity | null;
  acknowledgedDesign: DesignCompositionSnapshot | null;
  currentDesign: DesignCompositionSnapshot | null;

  getOpenDesignDraftProjection(): OpenDesignDraftProjection | null;
  setOpenDocumentName(
    documentId: AuthoredDocumentIdentity,
    documentName: string,
  ): void;

  acknowledgeSavedRevision(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    snapshot: DesignCompositionSnapshot,
    revisionId: SavedRevisionIdentity,
  ): void;
  applyGuideDeletion(
    pageId: AuthoredDesignPageIdentity,
    guideId: string,
  ): void;
  applyPrototypeConnection(interaction: PrototypeInteractionRecord): void;
  applyPrototypeInteraction(interaction: PrototypeInteractionRecord): void;
  applyPrototypeStartFrame(
    selectedFrameId: import("../models/design-primitives").AuthoredDesignLayerIdentity,
  ): void;
  applyComponentDefinitionConversion(conversion: ComponentDefinitionConversion): void;
  applyVariantFamilyCreation(family: ComponentVariantFamilyRecord): void;
  applyVariantMemberDuplication(duplication: VariantMemberDuplication): void;
  applyVariantValueChange(
    variantId: ComponentVariantMemberIdentity,
    value: string,
  ): void;
  applyDefaultVariantMemberChange(
    familyId: ComponentVariantFamilyIdentity,
    memberId: ComponentVariantMemberIdentity,
  ): void;
  hydrateSavedDocument(result: SavedDocumentTransportResponse): void;
  hydrateImportedDocument(result: ImportedDocumentTransportResponse): void;
  applyComponentImageSourceOverride(
    command: ComponentImageSourceOverrideCommand,
  ): void;
  commitValidatedCommand(command: ValidatedDesignCommand): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDesignCompositionSnapshot(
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
    (value.prototype.startFrameId === null ||
      typeof value.prototype.startFrameId === "string") &&
    isRecord(value.prototype.interactions)
  );
}

function isResponsiveLayoutGeometry(
  value: unknown,
): value is Record<string, ResponsiveLayerGeometry> {
  if (!isRecord(value)) {
    return false;
  }

  return Object.values(value).every((geometry) => {
    if (!isRecord(geometry)) {
      return false;
    }

    const { x, y, width, height } = geometry;
    return (
      typeof x === "number" &&
      Number.isFinite(x) &&
      typeof y === "number" &&
      Number.isFinite(y) &&
      typeof width === "number" &&
      Number.isFinite(width) &&
      width >= 0 &&
      typeof height === "number" &&
      Number.isFinite(height) &&
      height >= 0
    );
  });
}

function readValidatedCommandDesign(
  command: unknown,
): DesignCompositionSnapshot | null {
  if (isDesignCompositionSnapshot(command)) {
    return command;
  }

  if (
    isRecord(command) &&
    command.kind === "responsive-layout" &&
    isDesignCompositionSnapshot(command.design) &&
    isResponsiveLayoutGeometry(command.resolvedGeometry)
  ) {
    return command.design;
  }

  return null;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (
    typeof left !== "object" ||
    left === null ||
    typeof right !== "object" ||
    right === null
  ) {
    return false;
  }

  if (Array.isArray(left) !== Array.isArray(right)) {
    return false;
  }

  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);

  if (leftKeys.length !== rightKeys.length) {
    return false;
  }

  for (const key of leftKeys) {
    if (
      !Object.prototype.hasOwnProperty.call(right, key) ||
      !valuesEqual(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
      )
    ) {
      return false;
    }
  }

  return true;
}

export const useDesignStore = create<DesignStoreState>()(
  temporal(
    immer((set, get) => {
      let hasCachedProjection = false;
      let cachedProjection: OpenDesignDraftProjection | null = null;
      let cachedDocumentId: AuthoredDocumentIdentity | null = null;
      let cachedDocumentName: string | null = null;
      let cachedRevisionId: SavedRevisionIdentity | null = null;
      let cachedAcknowledgedDesign: DesignCompositionSnapshot | null = null;
      let cachedCurrentDesign: DesignCompositionSnapshot | null = null;

      const getOpenDesignDraftProjection =
        (): OpenDesignDraftProjection | null => {
          const state = get();

          if (state.documentId === null) {
            hasCachedProjection = true;
            cachedProjection = null;
            cachedDocumentId = null;
            cachedDocumentName = null;
            cachedRevisionId = null;
            cachedAcknowledgedDesign = null;
            cachedCurrentDesign = null;
            return null;
          }

          const acknowledgedRevisionId = state.acknowledgedRevisionId;
          const documentName = state.documentName;
          const acknowledgedDesign = state.acknowledgedDesign;
          const currentDesign = state.currentDesign;

          if (
            acknowledgedRevisionId === null ||
            documentName === null ||
            acknowledgedDesign === null ||
            currentDesign === null
          ) {
            throw new Error("The open design draft is incomplete.");
          }

          if (
            hasCachedProjection &&
            cachedDocumentId === state.documentId &&
            cachedDocumentName === documentName &&
            cachedRevisionId === acknowledgedRevisionId &&
            cachedAcknowledgedDesign === acknowledgedDesign &&
            cachedCurrentDesign === currentDesign
          ) {
            return cachedProjection;
          }

          cachedProjection = {
            documentId: state.documentId,
            documentName,
            acknowledgedRevisionId,
            acknowledgedDesign,
            currentDesign,
            isDirty: !valuesEqual(currentDesign, acknowledgedDesign),
          };
          cachedDocumentId = state.documentId;
          cachedDocumentName = documentName;
          cachedRevisionId = acknowledgedRevisionId;
          cachedAcknowledgedDesign = acknowledgedDesign;
          cachedCurrentDesign = currentDesign;
          hasCachedProjection = true;

          return cachedProjection;
        };

      return {
        documentId: null,
        documentName: null,
        acknowledgedRevisionId: null,
        acknowledgedDesign: null,
        currentDesign: null,

        getOpenDesignDraftProjection,

        setOpenDocumentName: (documentId, documentName) => {
          const state = get();
          if (state.documentId !== documentId || state.documentName === documentName) {
            return;
          }
          set((draft) => {
            if (draft.documentId === documentId) {
              draft.documentName = documentName;
            }
          });
        },

        acknowledgeSavedRevision: (
          documentId,
          baseRevisionId,
          snapshot,
          revisionId,
        ) => {
          const state = get();

          if (
            state.documentId !== documentId ||
            state.acknowledgedRevisionId !== baseRevisionId
          ) {
            return;
          }

          set((draft) => {
            draft.acknowledgedDesign = snapshot;
            draft.acknowledgedRevisionId = revisionId;
          });
        },

        applyGuideDeletion: (pageId, guideId) => {
          set((draft) => {
            const design = draft.currentDesign;

            if (design === null) {
              throw new Error("Cannot delete a guide without an open design.");
            }

            const page = design.pages.find(
              (candidate) => candidate.pageId === pageId,
            );

            if (page === undefined) {
              throw new Error(`Page ${pageId} does not exist in the open design.`);
            }

            const guideIndex = page.guides.findIndex(
              (guide) => guide.guideId === guideId,
            );

            if (guideIndex === -1) {
              throw new Error(
                `Guide ${guideId} does not exist on page ${pageId}.`,
              );
            }

            page.guides.splice(guideIndex, 1);
          });
        },

        applyPrototypeConnection: (interaction) => {
          set((draft) => {
            const design = draft.currentDesign;

            if (design === null) {
              throw new Error(
                "Cannot add a prototype connection without an open design.",
              );
            }

            const interactions = design.prototype.interactions;

            if (
              Object.prototype.hasOwnProperty.call(
                interactions,
                interaction.interactionId,
              )
            ) {
              throw new Error(
                `Prototype interaction ${interaction.interactionId} already exists.`,
              );
            }

            interactions[interaction.interactionId] = interaction;
          });
        },

        applyPrototypeInteraction: (interaction) => {
          set((draft) => {
            const design = draft.currentDesign;

            if (design === null) {
              throw new Error(
                "Cannot update a prototype interaction without an open design.",
              );
            }

            const interactions = design.prototype.interactions;
            const existing = interactions[interaction.interactionId];

            if (existing === undefined) {
              throw new Error(
                `Prototype interaction ${interaction.interactionId} does not exist.`,
              );
            }

            if (valuesEqual(existing, interaction)) {
              return;
            }

            interactions[interaction.interactionId] = interaction;
          });
        },

        applyPrototypeStartFrame: (selectedFrameId) => {
          set((draft) => {
            const design = draft.currentDesign;

            if (design === null) {
              throw new Error(
                "Cannot set a prototype start frame without an open design.",
              );
            }

            if (design.prototype.startFrameId !== selectedFrameId) {
              design.prototype.startFrameId = selectedFrameId;
            }
          });
        },

        applyComponentDefinitionConversion: (conversion) => {
          const current = get();
          const design = current.currentDesign;
          const existing =
            design === null
              ? undefined
              : Object.values(design.layers).find(
                  (layer) => layer.layerId === conversion.layer.layerId,
                );

          const expectedDescendants = new Map<
            AuthoredDesignLayerIdentity,
            AuthoredDesignLayerRecord
          >();
          if (design !== null && existing !== undefined) {
            const visited = new Set([existing.layerId]);
            const pending = [existing.layerId];
            while (pending.length > 0) {
              const parentLayerId = pending.shift();
              if (parentLayerId === undefined) {
                continue;
              }
              for (const child of Object.values(design.layers).filter(
                (layer) => layer.parentLayerId === parentLayerId,
              )) {
                if (visited.has(child.layerId)) {
                  throw new Error(
                    "The component definition conversion hierarchy contains a cycle.",
                  );
                }
                visited.add(child.layerId);
                expectedDescendants.set(child.layerId, child);
                pending.push(child.layerId);
              }
            }
          }
          const convertedDescendants = new Map<
            AuthoredDesignLayerIdentity,
            AuthoredDesignLayerRecord
          >(
            conversion.descendants.map(
              (layer) => [layer.layerId, layer] as const,
            ),
          );
          const logicalDescendantIds = conversion.descendants.map(
            (layer) => layer.logicalDescendantId,
          );
          const descendantsMatch =
            expectedDescendants.size === conversion.descendants.length &&
            convertedDescendants.size === conversion.descendants.length &&
            new Set(logicalDescendantIds).size ===
              logicalDescendantIds.length &&
            [...expectedDescendants].every(([layerId, currentLayer]) => {
              const converted = convertedDescendants.get(layerId);
              if (
                converted === undefined ||
                converted.logicalDescendantId === undefined ||
                converted.logicalDescendantId.trim().length === 0
              ) {
                return false;
              }
              const {
                logicalDescendantId: _currentLogicalId,
                ...currentFields
              } = currentLayer;
              void _currentLogicalId;
              const {
                logicalDescendantId: _convertedLogicalId,
                ...convertedFields
              } = converted;
              void _convertedLogicalId;
              return JSON.stringify(currentFields) === JSON.stringify(convertedFields);
            });

          if (
            design === null ||
            current.documentId === null ||
            existing?.kind !== "frame" ||
            existing.parentLayerId !== null ||
            existing.locked ||
            conversion.layer.kind !== "component-definition" ||
            conversion.layer.layerId !== existing.layerId ||
            conversion.layer.pageId !== existing.pageId ||
            conversion.layer.parentLayerId !== existing.parentLayerId ||
            !descendantsMatch ||
            Object.prototype.hasOwnProperty.call(
              design.componentDefinitions,
              conversion.layer.definitionId,
            )
          ) {
            throw new Error(
              "The component definition conversion no longer matches an eligible frame.",
            );
          }

          set((draft) => {
            if (
              draft.currentDesign === null ||
              draft.documentId !== current.documentId
            ) {
              throw new Error(
                "The open design changed before the component conversion was applied.",
              );
            }

            draft.currentDesign.layers[conversion.layer.layerId] =
              conversion.layer;
            for (const descendant of conversion.descendants) {
              draft.currentDesign.layers[descendant.layerId] = descendant;
            }
            draft.currentDesign.componentDefinitions[
              conversion.layer.definitionId
            ] = {
              definitionId: conversion.layer.definitionId,
              rootLayerId: conversion.layer.layerId,
            };
            draft.currentDesign.prototype = conversion.prototype;
          });
        },

        applyVariantFamilyCreation: (family) => {
          const current = get();
          const design = current.currentDesign;
          const memberIds = Object.keys(family.memberValues);
          const mappedDefinitionIds = Object.values(
            family.definitionIdsByMemberId,
          );
          if (
            design === null ||
            current.documentId === null ||
            Object.keys(family.definitionIdsByMemberId).length !== memberIds.length ||
            Object.prototype.hasOwnProperty.call(
              design.variantFamilies,
              family.familyId,
            ) ||
            memberIds.length === 0 ||
            !memberIds.includes(family.defaultMemberId) ||
            new Set(mappedDefinitionIds).size !== mappedDefinitionIds.length ||
            memberIds.some((memberId) => {
              const definitionId = family.definitionIdsByMemberId[memberId];
              return (
                definitionId === undefined ||
                !Object.values(design.componentDefinitions).some(
                  (definition) => definition.definitionId === definitionId,
                ) ||
                Object.values(design.variantFamilies).some((existing) =>
                  Object.values(existing.definitionIdsByMemberId).includes(
                    definitionId,
                  ),
                ) ||
                Object.values(design.variantFamilies).some((existing) =>
                  Object.prototype.hasOwnProperty.call(
                    existing.memberValues,
                    memberId,
                  ),
                )
              );
            })
          ) {
            throw new Error(
              "The variant family no longer matches the open component definitions.",
            );
          }

          set((draft) => {
            if (
              draft.currentDesign === null ||
              draft.documentId !== current.documentId
            ) {
              throw new Error(
                "The open design changed before the variant family was applied.",
              );
            }

            draft.currentDesign.variantFamilies[family.familyId] = family;
          });
        },

        applyVariantMemberDuplication: (duplication) => {
          const current = get();
          const design = current.currentDesign;
          const existingFamily =
            design?.variantFamilies[duplication.family.familyId];
          const layerIds = duplication.layers.map((layer) => layer.layerId);
          const root = duplication.layers.find(
            (layer) => layer.layerId === duplication.definition.rootLayerId,
          );
          const newMemberIds = Object.keys(duplication.family.memberValues)
            .filter((memberId) =>
              existingFamily !== undefined &&
              !Object.prototype.hasOwnProperty.call(
                existingFamily.memberValues,
                memberId,
              ),
            );
          const newMemberId = newMemberIds[0];
          const newMemberValue =
            newMemberId === undefined
              ? undefined
              : duplication.family.memberValues[newMemberId];
          const copiedLayerIds = new Set(layerIds);
          const mappingsPreserved =
            existingFamily !== undefined &&
            Object.entries(existingFamily.memberValues).every(
              ([memberId, value]) =>
                duplication.family.memberValues[memberId] === value &&
                duplication.family.definitionIdsByMemberId[memberId] ===
                  existingFamily.definitionIdsByMemberId[memberId],
            );

          if (
            design === null ||
            current.documentId === null ||
            existingFamily === undefined ||
            duplication.family.name !== existingFamily.name ||
            duplication.family.propertyName !== existingFamily.propertyName ||
            duplication.family.defaultMemberId !== existingFamily.defaultMemberId ||
            Object.prototype.hasOwnProperty.call(
              design.componentDefinitions,
              duplication.definition.definitionId,
            ) ||
            Object.values(design.componentDefinitions).some(
              (definition) =>
                definition.rootLayerId === duplication.definition.rootLayerId,
            ) ||
            root?.kind !== "component-definition" ||
            root.definitionId !== duplication.definition.definitionId ||
            root.parentLayerId !== null ||
            new Set(layerIds).size !== layerIds.length ||
            duplication.layers.some(
              (layer) =>
                Object.prototype.hasOwnProperty.call(design.layers, layer.layerId) ||
                layer.pageId !== root.pageId ||
                (layer.layerId !== root.layerId && layer.parentLayerId === null) ||
                (layer.layerId !== root.layerId &&
                  layer.parentLayerId !== null &&
                  !copiedLayerIds.has(layer.parentLayerId)),
            ) ||
            !mappingsPreserved ||
            newMemberIds.length !== 1 ||
            Object.keys(duplication.family.memberValues).length !==
              Object.keys(existingFamily.memberValues).length + 1 ||
            newMemberId === undefined ||
            newMemberValue === undefined ||
            Object.values(design.variantFamilies).some((family) =>
              Object.prototype.hasOwnProperty.call(family.memberValues, newMemberId),
            ) ||
            duplication.family.definitionIdsByMemberId[newMemberId] !==
              duplication.definition.definitionId ||
            Object.values(existingFamily.memberValues).includes(
              newMemberValue,
            ) ||
            Object.keys(duplication.family.definitionIdsByMemberId).length !==
              Object.keys(duplication.family.memberValues).length
          ) {
            throw new Error(
              "The duplicated variant member no longer matches its family or authored layers.",
            );
          }

          set((draft) => {
            if (
              draft.currentDesign === null ||
              draft.documentId !== current.documentId
            ) {
              throw new Error(
                "The open design changed before the variant member was applied.",
              );
            }

            for (const layer of duplication.layers) {
              draft.currentDesign.layers[layer.layerId] = layer;
            }
            draft.currentDesign.componentDefinitions[
              duplication.definition.definitionId
            ] = duplication.definition;
            draft.currentDesign.variantFamilies[
              duplication.family.familyId
            ] = duplication.family;
          });
        },

        applyVariantValueChange: (variantId, value) => {
          set((draft) => {
            const design = draft.currentDesign;

            if (design === null) {
              throw new Error(
                "Cannot change a variant value without an open design.",
              );
            }

            const familyEntry = Object.entries(design.variantFamilies).find(
              ([, family]) =>
                Object.prototype.hasOwnProperty.call(
                  family.memberValues,
                  variantId,
                ),
            );

            if (familyEntry === undefined) {
              throw new Error(`Variant member ${variantId} does not exist.`);
            }

            const [familyKey, family] = familyEntry;

            if (family.memberValues[variantId] !== value) {
              design.variantFamilies[familyKey].memberValues[variantId] = value;
            }
          });
        },

        applyDefaultVariantMemberChange: (familyId, memberId) => {
          set((draft) => {
            const design = draft.currentDesign;

            if (design === null) {
              throw new Error(
                "Cannot change a default variant member without an open design.",
              );
            }

            const familyEntry = Object.entries(design.variantFamilies).find(
              ([, family]) => family.familyId === familyId,
            );

            if (familyEntry === undefined) {
              throw new Error(`Variant family ${familyId} does not exist.`);
            }

            const [familyKey, family] = familyEntry;

            if (
              !Object.prototype.hasOwnProperty.call(
                family.memberValues,
                memberId,
              )
            ) {
              throw new Error(
                `Variant member ${memberId} does not belong to family ${familyId}.`,
              );
            }

            if (family.defaultMemberId !== memberId) {
              design.variantFamilies[familyKey].defaultMemberId = memberId;
            }
          });
        },

        hydrateSavedDocument: (result) => {
          const design = normalizeMaskHierarchy(result.design);
          set((draft) => {
            draft.documentId = result.documentId;
            draft.documentName = result.name;
            draft.acknowledgedRevisionId = result.revisionId;
            draft.acknowledgedDesign = design;
            draft.currentDesign = design;
          });

          useDesignStore.temporal.getState().clear();
          // 
        },

        hydrateImportedDocument: (result) => {
          const design = normalizeMaskHierarchy(result.design);
          set((draft) => {
            draft.documentId = result.documentId;
            draft.documentName = result.name;
            draft.acknowledgedRevisionId = result.revisionId;
            draft.acknowledgedDesign = design;
            draft.currentDesign = design;
          });

          useDesignStore.temporal.getState().clear();
          // 
        },

        applyComponentImageSourceOverride: (command) => {
          const current = get();

          if (
            command.kind !== "component-image-source-override" ||
            current.documentId !== command.documentId ||
            current.currentDesign === null ||
            current.currentDesign !== command.baseDesign
          ) {
            throw new Error(
              "The component image override no longer matches the open design.",
            );
          }

          set((state) => {
            if (
              state.documentId !== command.documentId ||
              state.currentDesign === null ||
              !state.currentDesign.imageSourceIds.includes(command.sourceId) ||
              !command.design.imageSourceIds.includes(command.sourceId)
            ) {
              throw new Error(
                "The component image override no longer matches the open design.",
              );
            }

            const currentInstance = Object.values(state.currentDesign.layers).find(
              (layer) => layer.layerId === command.instanceId,
            );
            const updatedInstance = Object.values(command.design.layers).find(
              (layer) => layer.layerId === command.instanceId,
            );

            if (
              currentInstance?.kind !== "component-instance" ||
              updatedInstance?.kind !== "component-instance" ||
              !updatedInstance.overrides.some(
                (override) =>
                  override.descendantId === command.descendantId &&
                  override.property === "image-source" &&
                  override.value === command.sourceId,
              )
            ) {
              throw new Error(
                "The component image override command has no matching authored target.",
              );
            }

            state.currentDesign = command.design;
          });
        },

        commitValidatedCommand: (command) => {
          const design = readValidatedCommandDesign(command);

          if (design === null) {
            throw new TypeError(
              "A validated design command must contain a complete authored composition.",
            );
          }

          const current = get();

          if (current.documentId === null || current.currentDesign === null) {
            throw new Error(
              "Cannot commit a validated design command without an open design.",
            );
          }

          const committedDesign = recordedSceneEdit(design, current.currentDesign) !== undefined ? design : captureImmutableTree(current.currentDesign, design);
          if (committedDesign === current.currentDesign) return;
          set((state) => {
            if (state.documentId === null || state.currentDesign === null) {
              throw new Error(
                "Cannot commit a validated design command without an open design.",
              );
            }

            state.currentDesign = committedDesign;
          });
        },
      };
    }),
    {
      limit: 30,
      partialize: (state) => ({ currentDesign: state.currentDesign }),
      equality: (previous, current) => previous.currentDesign === current.currentDesign,
    },
  ),
);

//  zundo history contains authored design state only; editor context and save metadata remain outside it.
//  Guide deletion updates only the identified page guide.
//  New validated prototype connections enter the authored interaction map.
//  Validated prototype interaction updates replace the matching authored interaction.
//  The validated start-frame identity updates authored prototype configuration.
//  Variant values and defaults update their existing authored family records.
//  Saved-document hydration installs a clean baseline without history.
//  Complete saved and imported responses hydrate the same open-draft source.
// 
