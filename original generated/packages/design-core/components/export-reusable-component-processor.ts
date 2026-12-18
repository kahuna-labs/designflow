import type {
  AuthoredDesignLayerIdentity,
  ComponentDefinitionIdentity,
} from "../types/domain-identities";
import type { DesignCompositionSnapshot } from "../types/design-composition";
import type {
  AuthoredComponentInstanceLayer,
  AuthoredDesignLayerRecord,
} from "../types/design-layers";
import type {
  ComponentInstanceOverride,
  ResolvedComponentOccurrence,
} from "../types/reusable-components";

export class ReusableComponentProcessor_A {
  async resolveCapturedComponents(
    snapshot: DesignCompositionSnapshot,
  ): Promise<ResolvedComponentOccurrence[]> {
    const instances = Object.values(snapshot.layers).filter(
      (layer): layer is AuthoredComponentInstanceLayer =>
        layer.kind === "component-instance",
    );
    const occurrences: ResolvedComponentOccurrence[] = [];

    for (const instance of instances) {
      const definitionId = this.resolveDefinitionId(snapshot, instance);
      const definition = snapshot.componentDefinitions[definitionId];
      if (definition === undefined || definition.definitionId !== definitionId) {
        throw new Error(`Missing component definition ${definitionId}`);
      }

      const rootLayer = snapshot.layers[definition.rootLayerId];
      if (
        rootLayer === undefined ||
        rootLayer.kind !== "component-definition" ||
        rootLayer.definitionId !== definitionId
      ) {
        throw new Error(
          `Missing component root ${definition.rootLayerId} for definition ${definitionId}`,
        );
      }

      const definitionLayers = this.collectDefinitionLayers(
        snapshot,
        rootLayer,
        instance.overrides,
      );
      occurrences.push({
        instance,
        definitionId,
        rootLayerId: rootLayer.layerId,
        definitionLayers,
      });
    }

    return occurrences;
  }

  private resolveDefinitionId(
    snapshot: DesignCompositionSnapshot,
    instance: AuthoredComponentInstanceLayer,
  ): ComponentDefinitionIdentity {
    if (instance.component.kind === "definition") {
      return instance.component.definitionId;
    }

    const { familyId, memberId } = instance.component;
    const family = snapshot.variantFamilies[familyId];
    if (family === undefined || family.familyId !== familyId) {
      throw new Error(`Missing component variant family ${familyId}`);
    }
    if (!Object.hasOwn(family.memberValues, memberId)) {
      throw new Error(
        `Missing component variant member ${memberId} in family ${familyId}`,
      );
    }

    const definitionId = family.definitionIdsByMemberId[memberId];
    if (definitionId === undefined) {
      throw new Error(
        `Variant member ${memberId} in family ${familyId} has no component definition mapping`,
      );
    }
    return definitionId;
  }

  private collectDefinitionLayers(
    snapshot: DesignCompositionSnapshot,
    rootLayer: AuthoredDesignLayerRecord,
    overrides: ComponentInstanceOverride[],
  ): AuthoredDesignLayerRecord[] {
    const childrenByParent = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerRecord[]
    >();
    for (const layer of Object.values(snapshot.layers)) {
      if (layer.parentLayerId === null) {
        continue;
      }
      const children = childrenByParent.get(layer.parentLayerId) ?? [];
      children.push(layer);
      childrenByParent.set(layer.parentLayerId, children);
    }
    for (const children of childrenByParent.values()) {
      children.sort(
        (left, right) =>
          left.siblingOrder - right.siblingOrder ||
          left.layerId.localeCompare(right.layerId),
      );
    }

    const sourceLayers: AuthoredDesignLayerRecord[] = [];
    const visiting = new Set<AuthoredDesignLayerIdentity>();
    const visited = new Set<AuthoredDesignLayerIdentity>();
    const visit = (layer: AuthoredDesignLayerRecord): void => {
      if (visiting.has(layer.layerId)) {
        throw new Error(
          `Component definition contains a layer-parent cycle at ${layer.layerId}`,
        );
      }
      if (visited.has(layer.layerId)) {
        throw new Error(
          `Component definition reaches layer ${layer.layerId} more than once`,
        );
      }

      visiting.add(layer.layerId);
      visited.add(layer.layerId);
      sourceLayers.push(layer);
      for (const child of childrenByParent.get(layer.layerId) ?? []) {
        visit(child);
      }
      visiting.delete(layer.layerId);
    };
    visit(rootLayer);

    const descendantsById = new Map<string, AuthoredDesignLayerIdentity>();
    for (const layer of sourceLayers.slice(1)) {
      if (layer.logicalDescendantId === undefined) {
        throw new Error(
          `Component descendant ${layer.layerId} has no stable logical identity`,
        );
      }
      const existingLayerId = descendantsById.get(layer.logicalDescendantId);
      if (existingLayerId !== undefined) {
        throw new Error(
          `Component definition has duplicate logical descendant identity ${layer.logicalDescendantId} on layers ${existingLayerId} and ${layer.layerId}`,
        );
      }
      descendantsById.set(layer.logicalDescendantId, layer.layerId);
    }

    for (const override of overrides) {
      if (!descendantsById.has(override.descendantId)) {
        throw new Error(
          `Component override references missing descendant ${override.descendantId}`,
        );
      }
    }

    return sourceLayers.map((sourceLayer) => {
      if (sourceLayer.logicalDescendantId === undefined) {
        return sourceLayer;
      }
      const layerOverrides = overrides.filter(
        (override) =>
          override.descendantId === sourceLayer.logicalDescendantId,
      );
      return layerOverrides.reduce(
        (layer, override) => this.applyOverride(layer, override, snapshot),
        sourceLayer,
      );
    });
  }

  private applyOverride(
    layer: AuthoredDesignLayerRecord,
    override: ComponentInstanceOverride,
    snapshot: DesignCompositionSnapshot,
  ): AuthoredDesignLayerRecord {
    switch (override.property) {
      case "visibility":
        return { ...layer, visible: override.value };
      case "text":
        if (layer.kind !== "text") {
          throw new Error(
            `Text override targets incompatible component layer ${layer.layerId}`,
          );
        }
        return { ...layer, text: override.value };
      case "image-source":
        if (layer.kind !== "image") {
          throw new Error(
            `Image-source override targets incompatible component layer ${layer.layerId}`,
          );
        }
        if (!snapshot.imageSourceIds.includes(override.value)) {
          throw new Error(
            `Image-source override references missing source ${override.value}`,
          );
        }
        return { ...layer, sourceId: override.value };
      case "solid-fill": {
        const fill = {
          kind: "solid" as const,
          enabled: true,
          color: override.value,
        };
        switch (layer.kind) {
          case "rectangle":
          case "ellipse":
          case "polygon":
          case "vector-path":
          case "boolean":
            return { ...layer, appearance: { ...layer.appearance, fill } };
          case "frame":
          case "component-definition":
            return { ...layer, background: fill };
          default:
            throw new Error(
              `Solid-fill override targets incompatible component layer ${layer.layerId}`,
            );
        }
      }
    }
  }
}
