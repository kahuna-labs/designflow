import { canEditLayerSubtree } from "./layer-selection-locks";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type {
  AuthoredDesignLayerIdentity,
} from "../../models/design-primitives";

export interface LayerHierarchyControlAvailability {
  group: boolean;
  ungroup: boolean;
  align: boolean;
  distribute: boolean;
  stack: boolean;
}

function isFlowManagedChild(
  design: DesignCompositionSnapshot,
  parentLayerId: AuthoredDesignLayerIdentity | null,
): boolean {
  if (parentLayerId === null) {
    return false;
  }

  const parent = Object.values(design.layers).find(
    (layer) => layer.layerId === parentLayerId,
  );

  return (
    (parent?.kind === "frame" || parent?.kind === "component-definition") &&
    parent.layout.kind === "auto"
  );
}

export function getLayerHierarchyControlAvailability(
  design: DesignCompositionSnapshot,
  selectedLayerIds: AuthoredDesignLayerIdentity[],
): LayerHierarchyControlAvailability {
  const uniqueIds = new Set(selectedLayerIds);
  const selectedLayers = selectedLayerIds.flatMap((layerId) => {
    const layer = Object.values(design.layers).find(
      (candidate) => candidate.layerId === layerId,
    );
    return layer === undefined ? [] : [layer];
  });
  const selectionIsComplete =
    selectedLayerIds.length > 0 &&
    uniqueIds.size === selectedLayerIds.length &&
    selectedLayers.length === selectedLayerIds.length;
  const flowManagedSelection = selectedLayers.some((layer) =>
    isFlowManagedChild(design, layer.parentLayerId),
  );
  const soleSelection =
    selectedLayers.length === 1 ? selectedLayers[0] : undefined;

  const first = selectedLayers[0];
  const unlockedSiblings = selectionIsComplete && first !== undefined && selectedLayers.every((layer) =>
    layer.pageId === first.pageId && layer.parentLayerId === first.parentLayerId &&
    canEditLayerSubtree(design, layer.layerId));
  const canAlign = unlockedSiblings &&
    first !== undefined &&
    !flowManagedSelection &&
    selectedLayers.every((layer) =>
      layer.pageId === first.pageId &&
      layer.parentLayerId === first.parentLayerId &&
      !layer.locked &&
      layer.kind !== "component-instance"
    );

  return {
    group:
      unlockedSiblings &&
      selectedLayers.every((layer) => layer.kind !== "component-definition" && layer.kind !== "component-instance" && layer.kind !== "mask-group") &&
      selectedLayers.length >= 2 &&
      !flowManagedSelection,
    ungroup:
      unlockedSiblings &&
      soleSelection?.kind === "group" && soleSelection.visible && soleSelection.opacityPercent === 100 &&
      !isFlowManagedChild(design, soleSelection.parentLayerId),
    align: canAlign && selectedLayers.length >= 2,
    distribute: canAlign && selectedLayers.length >= 3,
    stack: unlockedSiblings && !flowManagedSelection,
  };
}
