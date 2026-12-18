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

  return {
    group:
      selectionIsComplete &&
      selectedLayers.length >= 2 &&
      !flowManagedSelection,
    ungroup:
      selectionIsComplete &&
      soleSelection?.kind === "group" &&
      !isFlowManagedChild(design, soleSelection.parentLayerId),
    align: selectionIsComplete && selectedLayers.length >= 2,
    distribute: selectionIsComplete && selectedLayers.length >= 3,
    stack: selectionIsComplete,
  };
}
