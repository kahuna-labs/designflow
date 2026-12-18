import { getDesignIndex } from "../../../../../packages/design-core/scene/design-index";
import { recordResolvedSceneEdit } from "../../../../../packages/design-core/scene/scene-edits";
import { freeze } from "immer";
const validatedHierarchySnapshots = new WeakSet<object>();
import { resourceBudgets } from "../../../../../packages/design-core/resources/resource-budgets";
import { layerOperationMembers } from "./layer-selection-locks";
import { useDesignStore } from "../../state/useDesignStore";
import type { DocumentImageAssetsTransportResponse } from "../../contracts/image-transport";
import type { HierarchyPreviewProposal, LayerClipboardSnapshot } from "../../contracts/editor-state";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  ComponentDefinitionIdentity,
  DesignRect,
  ImageSourceIdentity,
} from "../../models/design-primitives";
import type {
  AuthoredComponentInstanceLayer,
  AuthoredComponentDefinitionLayer,
  AuthoredDesignLayerRecord,
  AuthoredFrameLayer,
  AuthoredGroupLayer,
  AuthoredMaskGroupLayer,
  AuthoredTextLayer,
} from "../../models/authored-design";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import { PrototypeConfigurationProcessor } from "../prototype/prototype-configuration-processor";
import {
  componentDomainLimits,
  ReusableComponentProcessor,
} from "../components/reusable-component-processor";
import { ResponsiveLayoutProcessor } from "../../../../../packages/design-core/layout/responsive-layout-processor";
import type {
  ResponsiveImagePlacementResult,
} from "../../../../../packages/design-core/layout/responsive-layout-processor";
import { SharedTextLayoutRules } from "../../../../../packages/design-core/text/shared-text-layout-rules";
import { PaperJsGeometryAdapter } from "../../../../../packages/renderer/geometry/paper-js-geometry-adapter";

type AffineTransform = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
};

type LayerBounds = DesignRect;

type ResolvedLayerGeometry = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type HierarchyDropProposal = HierarchyPreviewProposal;

export interface PageDuplicationLimits {
  maxAuthoredLayerCount: number;
  maxResolvedOccurrenceCount: number;
  maxComponentDefinitionCount: number;
  maxComponentInstanceCount: number;
}

type OperationResult = Readonly<{
  accepted: boolean;
  command?: DesignCompositionSnapshot;
  resolvedGeometry?: Record<string, ResolvedLayerGeometry>;
  reason?: string;
}>;

type LayoutResult = Readonly<
  | { accepted: true; geometry: Record<string, ResolvedLayerGeometry> }
  | { accepted: false; reason: string }
>;

class HierarchyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HierarchyValidationError";
  }
}

const identityTransform = (): AffineTransform => ({
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
});

function multiplyTransforms(
  left: AffineTransform,
  right: AffineTransform,
): AffineTransform {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function invertTransform(transform: AffineTransform): AffineTransform {
  const determinant =
    transform.a * transform.d - transform.b * transform.c;

  if (!Number.isFinite(determinant) || determinant === 0) {
    throw new HierarchyValidationError(
      "The hierarchy contains a non-invertible transform.",
    );
  }

  return {
    a: transform.d / determinant,
    b: -transform.b / determinant,
    c: -transform.c / determinant,
    d: transform.a / determinant,
    e:
      (transform.c * transform.f - transform.d * transform.e) /
      determinant,
    f:
      (transform.b * transform.e - transform.a * transform.f) /
      determinant,
  };
}

function transformPoint(
  transform: AffineTransform,
  point: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  };
}

function layerTransform(
  layer: AuthoredDesignLayerRecord,
): AffineTransform {
  const radians = (layer.transform.rotationDegrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);

  return {
    a: cosine,
    b: sine,
    c: -sine,
    d: cosine,
    e: layer.transform.x,
    f: layer.transform.y,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHierarchyDropProposal(
  value: unknown,
): value is HierarchyDropProposal {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.kind === "hierarchy-drop" &&
    isRecord(value.baseDesign) &&
    Array.isArray(value.baseDesign.pages) &&
    isRecord(value.baseDesign.layers) &&
    (value.candidateDesign === undefined ||
      (isRecord(value.candidateDesign) &&
        Array.isArray(value.candidateDesign.pages) &&
        isRecord(value.candidateDesign.layers))) &&
    Array.isArray(value.draggedLayerIds) &&
    value.draggedLayerIds.every((id) => typeof id === "string") &&
    (value.destinationParentLayerId === null ||
      typeof value.destinationParentLayerId === "string") &&
    Number.isSafeInteger(value.siblingOrder) &&
    isRecord(value.proposedGeometry) &&
    Object.values(value.proposedGeometry).every(
      (geometry) =>
        isRecord(geometry) &&
        ["x", "y", "width", "height"].every((key) =>
          Number.isFinite(geometry[key]),
        ),
    ) &&
    typeof value.valid === "boolean" &&
    (!value.valid || value.candidateDesign !== undefined) &&
    (value.reason === undefined || typeof value.reason === "string")
  );
}

function boundsFromPoints(points: Array<{ x: number; y: number }>): LayerBounds {
  if (points.length === 0) {
    throw new HierarchyValidationError(
      "The selected layer has no resolvable geometry bounds.",
    );
  }

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function unionBounds(bounds: LayerBounds[]): LayerBounds {
  if (bounds.length === 0) {
    throw new HierarchyValidationError(
      "The selected container has no resolvable child geometry.",
    );
  }

  const left = Math.min(...bounds.map((bound) => bound.x));
  const top = Math.min(...bounds.map((bound) => bound.y));
  const right = Math.max(
    ...bounds.map((bound) => bound.x + bound.width),
  );
  const bottom = Math.max(
    ...bounds.map((bound) => bound.y + bound.height),
  );

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

export class LayerHierarchyProcessor {
  private readonly prototype = new PrototypeConfigurationProcessor();
  private readonly components = new ReusableComponentProcessor();
  private readonly textLayout = new SharedTextLayoutRules();
  private readonly geometry = new PaperJsGeometryAdapter();

  private readOpenProjection() {
    const projection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (projection === null) {
      throw new Error("Hierarchy operations require an open design.");
    }

    return projection;
  }

  private readCurrentDesign(): DesignCompositionSnapshot {
    return this.readOpenProjection().currentDesign;
  }

  private findLayer(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
  ): AuthoredDesignLayerRecord {
    const direct = design.layers[layerId];
    const layer = direct?.layerId === layerId ? direct : getDesignIndex(design).layers.get(layerId);
    if (layer === undefined) throw new HierarchyValidationError(`Layer ${layerId} is unavailable.`);
    return layer;
  }

  private layerEntry(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
  ): [string, AuthoredDesignLayerRecord] {
    const direct = design.layers[layerId];
    if (direct?.layerId === layerId) return [layerId, direct];
    const index = getDesignIndex(design), key = index.keys.get(layerId), layer = index.layers.get(layerId);
    if (key === undefined || layer === undefined) throw new HierarchyValidationError(`Layer ${layerId} is unavailable.`);
    return [key, layer];
  }

  private replaceLayer(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    update: (layer: AuthoredDesignLayerRecord) => AuthoredDesignLayerRecord,
  ): void {
    const [key, layer] = this.layerEntry(design, layerId);
    design.layers[key] = update(layer);
  }

  private childrenOf(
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

  private rootsOfPage(
    design: DesignCompositionSnapshot,
    pageId: AuthoredDesignPageIdentity,
  ): AuthoredDesignLayerRecord[] {
    if (Object.isFrozen(design.layers)) return [...getDesignIndex(design).roots.get(pageId) ?? []];
    return Object.values(design.layers)
      .filter(
        (layer) =>
          layer.pageId === pageId && layer.parentLayerId === null,
      )
      .sort(
        (left, right) =>
          left.siblingOrder - right.siblingOrder ||
          left.layerId.localeCompare(right.layerId),
      );
  }

  private siblingsOf(
    design: DesignCompositionSnapshot,
    pageId: AuthoredDesignPageIdentity,
    parentLayerId: AuthoredDesignLayerIdentity | null,
  ): AuthoredDesignLayerRecord[] {
    return parentLayerId === null
      ? this.rootsOfPage(design, pageId)
      : this.childrenOf(design, parentLayerId);
  }

  private isContainer(
    layer: AuthoredDesignLayerRecord,
  ): layer is
    | AuthoredFrameLayer
    | AuthoredComponentDefinitionLayer
    | AuthoredGroupLayer
    | AuthoredMaskGroupLayer {
    return (
      layer.kind === "frame" ||
      layer.kind === "component-definition" ||
      layer.kind === "group" ||
      layer.kind === "mask-group"
    );
  }

  private validateHierarchy(design: DesignCompositionSnapshot): void {
    if (Object.isFrozen(design) && Object.isFrozen(design.layers) && Object.isFrozen(design.pages) && validatedHierarchySnapshots.has(design)) return;
    try { getDesignIndex(design); } catch (error) { throw new HierarchyValidationError(error instanceof Error ? error.message : "Invalid layer identities."); }
    const pageIds = new Set<string>();

    for (const page of design.pages) {
      if (pageIds.has(page.pageId)) {
        throw new HierarchyValidationError(
          `Page identity ${page.pageId} is duplicated.`,
        );
      }

      pageIds.add(page.pageId);
    }

    const siblingOrders = new Map<string, Set<number>>();

    for (const layer of Object.values(design.layers)) {
      if (!pageIds.has(layer.pageId)) {
        throw new HierarchyValidationError(
          `Layer ${layer.layerId} references a missing page.`,
        );
      }

      if (
        !Number.isSafeInteger(layer.siblingOrder) ||
        layer.siblingOrder < 0
      ) {
        throw new HierarchyValidationError(
          `Layer ${layer.layerId} has an invalid sibling order.`,
        );
      }

      const parentKey = JSON.stringify([
        layer.pageId,
        layer.parentLayerId,
      ]);
      const orders = siblingOrders.get(parentKey) ?? new Set<number>();

      if (orders.has(layer.siblingOrder)) {
        throw new HierarchyValidationError(
          "Sibling layers contain a duplicate stacking order.",
        );
      }

      orders.add(layer.siblingOrder);
      siblingOrders.set(parentKey, orders);

      if (layer.parentLayerId !== null) {
        const parent = this.findLayer(design, layer.parentLayerId);

        if (parent.pageId !== layer.pageId || !this.isContainer(parent)) {
          throw new HierarchyValidationError(
            `Layer ${layer.layerId} has an invalid containing parent.`,
          );
        }

      }

      const visited = new Set<AuthoredDesignLayerIdentity>([layer.layerId]);
      let parentId = layer.parentLayerId;

      while (parentId !== null) {
        if (visited.has(parentId)) {
          throw new HierarchyValidationError(
            "The authored layer hierarchy contains a cycle.",
          );
        }

        visited.add(parentId);
        parentId = this.findLayer(design, parentId).parentLayerId;
      }
    }
    if (Object.isFrozen(design) && Object.isFrozen(design.layers) && Object.isFrozen(design.pages)) validatedHierarchySnapshots.add(design);
  }

  private hasAncestor(
    design: DesignCompositionSnapshot,
    layer: AuthoredDesignLayerRecord,
    ancestorId: AuthoredDesignLayerIdentity,
  ): boolean {
    let parentId = layer.parentLayerId;
    const visited = new Set<AuthoredDesignLayerIdentity>();

    while (parentId !== null) {
      if (visited.has(parentId)) {
        throw new HierarchyValidationError(
          "The authored layer hierarchy contains a cycle.",
        );
      }

      visited.add(parentId);

      if (parentId === ancestorId) {
        return true;
      }

      parentId = this.findLayer(design, parentId).parentLayerId;
    }

    return false;
  }

  private subtree(
    design: DesignCompositionSnapshot,
    rootId: AuthoredDesignLayerIdentity,
  ): AuthoredDesignLayerRecord[] {
    return Object.values(design.layers).filter(
      (layer) =>
        layer.layerId === rootId ||
        this.hasAncestor(design, layer, rootId),
    );
  }

  private resolvedOccurrenceCount(
    design: DesignCompositionSnapshot,
    instances: readonly AuthoredComponentInstanceLayer[],
  ): number {
    const layerCounts = new Map<ComponentDefinitionIdentity, number>();
    let total = 0;

    for (const instance of instances) {
      const component = instance.component;
      let definitionId: ComponentDefinitionIdentity | undefined;
      if (component.kind === "definition") {
        definitionId = component.definitionId;
      } else {
        const family = Object.values(design.variantFamilies).find(
          (candidate) => candidate.familyId === component.familyId,
        );
        if (
          family !== undefined &&
          Object.prototype.hasOwnProperty.call(
            family.memberValues,
            component.memberId,
          )
        ) {
          definitionId =
            family.definitionIdsByMemberId[component.memberId];
        }
      }

      if (definitionId === undefined) {
        throw new HierarchyValidationError(
          `Component instance ${instance.name} has no resolvable definition.`,
        );
      }

      let layerCount = layerCounts.get(definitionId);
      if (layerCount === undefined) {
        const definition = Object.values(design.componentDefinitions).find(
          (candidate) => candidate.definitionId === definitionId,
        );
        const root =
          definition === undefined
            ? undefined
            : Object.values(design.layers).find(
                (layer) => layer.layerId === definition.rootLayerId,
              );
        if (root?.kind !== "component-definition") {
          throw new HierarchyValidationError(
            `Component instance ${instance.name} has no resolvable definition root.`,
          );
        }

        layerCount = this.subtree(design, root.layerId).length;
        layerCounts.set(definitionId, layerCount);
      }

      if (
        !Number.isSafeInteger(layerCount) ||
        layerCount < 1 ||
        total > Number.MAX_SAFE_INTEGER - layerCount
      ) {
        throw new HierarchyValidationError(
          "The resolved component occurrence count is invalid.",
        );
      }
      total += layerCount;
    }

    return total;
  }

  private assertUnlockedPath(
    design: DesignCompositionSnapshot,
    layer: AuthoredDesignLayerRecord,
  ): void {
    let current: AuthoredDesignLayerRecord | undefined = layer;

    while (current !== undefined) {
      if (current.locked) {
        throw new HierarchyValidationError(
          `Layer ${current.name} is locked.`,
        );
      }

      if (current.parentLayerId === null) {
        return;
      }

      current = this.findLayer(design, current.parentLayerId);
    }
  }

  private assertUnlockedSubtree(
    design: DesignCompositionSnapshot,
    rootId: AuthoredDesignLayerIdentity,
  ): void {
    for (const layer of this.subtree(design, rootId)) {
      if (layer.locked) {
        throw new HierarchyValidationError(
          `Layer ${layer.name} is locked and protects this operation.`,
        );
      }
    }

    this.assertUnlockedPath(design, this.findLayer(design, rootId));
  }

  private assertNoInstanceAncestor(
    design: DesignCompositionSnapshot,
    layer: AuthoredDesignLayerRecord,
  ): void {
    // The authored instance is a movable layer. Its resolved contents belong to its definition.
    let parentId = layer.parentLayerId;
    while (parentId !== null) {
      const parent = this.findLayer(design, parentId);
      if (parent.kind === "component-instance") {
        throw new HierarchyValidationError(
          "A linked component instance's resolved descendants cannot be restructured.",
        );
      }
      parentId = parent.parentLayerId;
    }
  }

  private selectedSiblings(
    design: DesignCompositionSnapshot,
    selectedLayerIds: AuthoredDesignLayerIdentity[],
    minimumCount = 1,
  ): {
    layers: AuthoredDesignLayerRecord[];
    siblings: AuthoredDesignLayerRecord[];
    pageId: AuthoredDesignPageIdentity;
    parentLayerId: AuthoredDesignLayerIdentity | null;
  } {
    if (
      selectedLayerIds.length < minimumCount ||
      new Set(selectedLayerIds).size !== selectedLayerIds.length
    ) {
      throw new HierarchyValidationError(
        `Select at least ${minimumCount} distinct layers.`,
      );
    }

    const layers = selectedLayerIds.map((id) => this.findLayer(design, id));
    const first = layers[0];

    if (first === undefined) {
      throw new HierarchyValidationError(
        "The selected layers are unavailable.",
      );
    }

    if (
      layers.some(
        (layer) =>
          layer.pageId !== first.pageId ||
          layer.parentLayerId !== first.parentLayerId,
      )
    ) {
      throw new HierarchyValidationError(
        "The selected layers must be siblings on the same page.",
      );
    }

    const siblings = this.siblingsOf(
      design,
      first.pageId,
      first.parentLayerId,
    );

    if (layers.some((layer) => !siblings.some((sibling) => sibling.layerId === layer.layerId))) {
      throw new HierarchyValidationError(
        "The selected layers are not present in their sibling hierarchy.",
      );
    }

    for (const layer of layers) {
      this.assertUnlockedSubtree(design, layer.layerId);
      this.assertNoInstanceAncestor(design, layer);
    }

    return {
      layers,
      siblings,
      pageId: first.pageId,
      parentLayerId: first.parentLayerId,
    };
  }

  private isAutoLayoutParent(
    design: DesignCompositionSnapshot,
    parentLayerId: AuthoredDesignLayerIdentity | null,
  ): boolean {
    if (parentLayerId === null) {
      return false;
    }

    const parent = this.findLayer(design, parentLayerId);

    return (
      (parent.kind === "frame" ||
        parent.kind === "component-definition") &&
      parent.layout.kind === "auto"
    );
  }

  private worldTransform(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    active = new Set<AuthoredDesignLayerIdentity>(),
  ): AffineTransform {
    if (active.has(layerId)) {
      throw new HierarchyValidationError(
        "The authored layer hierarchy contains a transform cycle.",
      );
    }

    active.add(layerId);
    const layer = this.findLayer(design, layerId);
    const parentTransform =
      layer.parentLayerId === null
        ? identityTransform()
        : this.worldTransform(design, layer.parentLayerId, active);
    active.delete(layerId);

    return multiplyTransforms(parentTransform, layerTransform(layer));
  }

  private worldRotationDegrees(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
  ): number {
    const layer = this.findLayer(design, layerId);

    return (
      layer.transform.rotationDegrees +
      (layer.parentLayerId === null
        ? 0
        : this.worldRotationDegrees(design, layer.parentLayerId))
    );
  }

  private transformForNewParent(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    newParentLayerId: AuthoredDesignLayerIdentity | null,
  ): AuthoredDesignLayerRecord["transform"] {
    const oldWorld = this.worldTransform(design, layerId);
    const newParentWorld =
      newParentLayerId === null
        ? identityTransform()
        : this.worldTransform(design, newParentLayerId);
    const newLocal = multiplyTransforms(
      invertTransform(newParentWorld),
      oldWorld,
    );
    const oldWorldRotation = this.worldRotationDegrees(design, layerId);
    const newParentRotation =
      newParentLayerId === null
        ? 0
        : this.worldRotationDegrees(design, newParentLayerId);

    return {
      x: newLocal.e,
      y: newLocal.f,
      rotationDegrees: oldWorldRotation - newParentRotation,
    };
  }

  private matrixInParentCoordinates(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    coordinateParentLayerId: AuthoredDesignLayerIdentity | null,
  ): AffineTransform {
    const layerWorld = this.worldTransform(design, layerId);
    const parentWorld =
      coordinateParentLayerId === null
        ? identityTransform()
        : this.worldTransform(design, coordinateParentLayerId);

    return multiplyTransforms(invertTransform(parentWorld), layerWorld);
  }

  private layerBoundsInParent(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    coordinateParentLayerId: AuthoredDesignLayerIdentity | null,
    active = new Set<AuthoredDesignLayerIdentity>(),
  ): LayerBounds {
    if (active.has(layerId)) {
      throw new HierarchyValidationError(
        "The authored hierarchy contains a geometry cycle.",
      );
    }

    active.add(layerId);
    const layer = this.findLayer(design, layerId);

    if (layer.kind === "group") {
      const bounds = this.childrenOf(design, layerId).map((child) =>
        this.layerBoundsInParent(
          design,
          child.layerId,
          coordinateParentLayerId,
          active,
        ),
      );
      active.delete(layerId);
      return unionBounds(bounds);
    }

    if (layer.kind === "mask-group") {
      const memberIds = [
        layer.boundaryLayerId,
        ...layer.contentLayerIds,
      ];
      const bounds = memberIds.map((memberId) => {
        const member = this.findLayer(design, memberId);

        if (member.parentLayerId !== layer.layerId) {
          throw new HierarchyValidationError(
            "The mask group references a layer outside its authored hierarchy.",
          );
        }

        return this.layerBoundsInParent(
          design,
          memberId,
          coordinateParentLayerId,
          active,
        );
      });
      active.delete(layerId);
      return unionBounds(bounds);
    }

    const relative = this.matrixInParentCoordinates(
      design,
      layerId,
      coordinateParentLayerId,
    );

    if (layer.kind === "component-instance") {
      const component = layer.component;
      const definitionId =
        component.kind === "definition"
          ? component.definitionId
          : Object.values(design.variantFamilies).find(
              (family) => family.familyId === component.familyId,
            )?.definitionIdsByMemberId[component.memberId];
      if (definitionId === undefined) {
        throw new HierarchyValidationError(
          "The component instance has no definition mapping.",
        );
      }
      const definition = Object.values(design.componentDefinitions).find(
        (candidate) => candidate.definitionId === definitionId,
      );

      if (definition === undefined) {
        throw new HierarchyValidationError(
          "The component instance references a missing definition.",
        );
      }

      const root = this.findLayer(design, definition.rootLayerId);

      if (
        root.kind !== "component-definition" &&
        root.kind !== "frame"
      ) {
        throw new HierarchyValidationError(
          "The component definition has no frame-sized root.",
        );
      }

      const bounds = this.boundsForRect(
        relative,
        root.size.width,
        root.size.height,
      );
      active.delete(layerId);
      return bounds;
    }

    switch (layer.kind) {
      case "frame":
      case "component-definition":
      case "rectangle":
      case "polygon":
      case "image": {
        const bounds = this.boundsForRect(
          relative,
          layer.size.width,
          layer.size.height,
        );
        active.delete(layerId);
        return bounds;
      }

      case "ellipse": {
        const center = transformPoint(relative, {
          x: layer.size.width / 2,
          y: layer.size.height / 2,
        });
        const radiusX = layer.size.width / 2;
        const radiusY = layer.size.height / 2;
        const extentX = Math.sqrt(
          (relative.a * radiusX) ** 2 +
            (relative.c * radiusY) ** 2,
        );
        const extentY = Math.sqrt(
          (relative.b * radiusX) ** 2 +
            (relative.d * radiusY) ** 2,
        );
        active.delete(layerId);
        return {
          x: center.x - extentX,
          y: center.y - extentY,
          width: extentX * 2,
          height: extentY * 2,
        };
      }

      case "line": {
        const bounds = boundsFromPoints([
          transformPoint(relative, layer.start),
          transformPoint(relative, layer.end),
        ]);
        active.delete(layerId);
        return bounds;
      }

      case "text": {
        const size = this.textLayout.measureTextDraft(
          layer,
          layer.text,
        ).size;
        const bounds = this.boundsForRect(
          relative,
          size.width,
          size.height,
        );
        active.delete(layerId);
        return bounds;
      }

      case "vector-path": {
        const bounds = this.readEditableGeometryBounds(
          design,
          layerId,
          coordinateParentLayerId,
        );
        active.delete(layerId);
        return bounds;
      }

      case "boolean": {
        const bounds = this.readEditableGeometryBounds(
          design,
          layerId,
          coordinateParentLayerId,
        );
        active.delete(layerId);
        return bounds;
      }

    }
  }

  private boundsForRect(
    transform: AffineTransform,
    width: number,
    height: number,
  ): LayerBounds {
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 0 ||
      height < 0
    ) {
      throw new HierarchyValidationError(
        "Layer dimensions must be finite and nonnegative.",
      );
    }

    return boundsFromPoints([
      transformPoint(transform, { x: 0, y: 0 }),
      transformPoint(transform, { x: width, y: 0 }),
      transformPoint(transform, { x: width, y: height }),
      transformPoint(transform, { x: 0, y: height }),
    ]);
  }

  private readEditableGeometryBounds(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    coordinateParentLayerId: AuthoredDesignLayerIdentity | null,
  ): LayerBounds {
    try {
      return this.geometry.getAuthoredLayerBounds(
        design,
        layerId,
        coordinateParentLayerId,
      );
    } catch (error) {
      throw new HierarchyValidationError(
        error instanceof Error
          ? error.message
          : "Editable path bounds could not be calculated.",
      );
    }
  }

  private reindexAllSiblings(design: DesignCompositionSnapshot): void {
    const groups = new Map<
      string,
      AuthoredDesignLayerRecord[]
    >();

    for (const layer of Object.values(design.layers)) {
      const key = JSON.stringify([layer.pageId, layer.parentLayerId]);
      const group = groups.get(key) ?? [];
      group.push(layer);
      groups.set(key, group);
    }

    for (const group of groups.values()) {
      group
        .sort(
          (left, right) =>
            left.siblingOrder - right.siblingOrder ||
            left.layerId.localeCompare(right.layerId),
        )
        .forEach((layer, siblingOrder) => {
          this.replaceLayer(design, layer.layerId, (current) => ({
            ...current,
            siblingOrder,
          }));
        });
    }
  }

  private containsComponentDefinitionEdit(
    before: DesignCompositionSnapshot,
    after: DesignCompositionSnapshot,
    changedLayerIds: AuthoredDesignLayerIdentity[],
  ): boolean {
    const isInsideDefinition = (
      design: DesignCompositionSnapshot,
      start: AuthoredDesignLayerRecord | undefined,
    ): boolean => {
      let current = start;
      const visited = new Set<AuthoredDesignLayerIdentity>();
      while (current !== undefined) {
        if (visited.has(current.layerId)) {
          throw new HierarchyValidationError(
            "The component hierarchy contains a cycle.",
          );
        }
        visited.add(current.layerId);
        if (current.kind === "component-definition") {
          return true;
        }
        current =
          current.parentLayerId === null
            ? undefined
            : design.layers[current.parentLayerId];
      }
      return false;
    };

    for (const layerId of changedLayerIds) {
      const beforeLayer = before.layers[layerId];

      if (beforeLayer === undefined) {
        const afterLayer = after.layers[layerId];
        if (isInsideDefinition(after, afterLayer)) {
          return true;
        }
        continue;
      }

      if (isInsideDefinition(before, beforeLayer)) {
        const priorRoot = this.componentDefinitionAncestor(before, beforeLayer);
        if (
          priorRoot !== undefined &&
          after.layers[priorRoot.layerId]?.kind === "component-definition"
        ) {
          return true;
        }
      }

      const afterLayer = after.layers[layerId];
      if (isInsideDefinition(after, afterLayer)) {
        return true;
      }
    }

    return false;
  }

  private componentDefinitionAncestor(
    design: DesignCompositionSnapshot,
    layer: AuthoredDesignLayerRecord,
  ): AuthoredComponentDefinitionLayer | undefined {
    let current: AuthoredDesignLayerRecord | undefined = layer;
    const visited = new Set<AuthoredDesignLayerIdentity>();
    while (current !== undefined) {
      if (visited.has(current.layerId)) {
        throw new HierarchyValidationError(
          "The component hierarchy contains a cycle.",
        );
      }
      visited.add(current.layerId);
      if (current.kind === "component-definition") {
        return current;
      }
      current =
        current.parentLayerId === null
          ? undefined
          : design.layers[current.parentLayerId];
    }
    return undefined;
  }

  private componentStructureCommand(
    before: DesignCompositionSnapshot,
    proposed: DesignCompositionSnapshot,
    changedLayerIds: AuthoredDesignLayerIdentity[],
  ):
    | { accepted: false; reason: string }
    | { accepted: true; command: DesignCompositionSnapshot } {
    if (
      !this.containsComponentDefinitionEdit(
        before,
        proposed,
        changedLayerIds,
      )
    ) {
      return { accepted: true, command: proposed };
    }

    const validation =
      this.components.validateDefinitionStructure(proposed);

    if (!validation.accepted) {
      return { accepted: false, reason: validation.issue.message };
    }

    return { accepted: true, command: validation.command };
  }

  private resolveResponsiveGeometry(
    sourceDesign: DesignCompositionSnapshot,
    candidateDesign: DesignCompositionSnapshot,
    destinationParentLayerId: AuthoredDesignLayerIdentity | null,
    insertionIndex: number,
    draggedLayerIds: AuthoredDesignLayerIdentity[],
  ): LayoutResult {
    if (
      destinationParentLayerId !== null &&
      this.isAutoLayoutParent(sourceDesign, destinationParentLayerId)
    ) {
      const result = new ResponsiveLayoutProcessor(
        undefined,
        sourceDesign,
      ).resolveDropLayout(
        {
          parentLayerId: destinationParentLayerId,
          insertionIndex,
        },
        draggedLayerIds,
      );

      return result;
    }

    const preview = new ResponsiveLayoutProcessor(
      undefined,
      candidateDesign,
    ).resolvePreview({ snapshot: candidateDesign });
    return { accepted: true, geometry: preview.geometry };
  }

  private intrinsicSize(
    design: DesignCompositionSnapshot,
    layer: AuthoredDesignLayerRecord,
  ): { width: number; height: number } {
    switch (layer.kind) {
      case "frame":
      case "component-definition":
      case "rectangle":
      case "ellipse":
      case "polygon":
      case "image":
        return layer.size;

      case "line":
        return {
          width: Math.abs(layer.end.x - layer.start.x),
          height: Math.abs(layer.end.y - layer.start.y),
        };

      case "text":
        return this.textLayout.measureTextDraft(
          layer,
          layer.text,
        ).size;

      case "group":
      case "mask-group": {
        const parentId = layer.parentLayerId;
        const bounds = this.layerBoundsInParent(
          design,
          layer.layerId,
          parentId,
        );
        return { width: bounds.width, height: bounds.height };
      }

      case "component-instance": {
        const resolved = new ResponsiveLayoutProcessor(
          this.textLayout,
          design,
        ).resolvePreview({ snapshot: design }).geometry[layer.layerId];
        if (resolved === undefined) {
          throw new HierarchyValidationError(
            "Responsive layout omitted component-instance geometry.",
          );
        }
        return { width: resolved.width, height: resolved.height };
      }

      case "vector-path":
      case "boolean":
        try {
          const bounds = this.geometry.getEditableLayerBounds(
            design,
            layer.layerId,
          );
          return { width: bounds.width, height: bounds.height };
        } catch (error: unknown) {
          throw new HierarchyValidationError(
            error instanceof Error
              ? error.message
              : `Geometry bounds for ${layer.kind} could not be calculated.`,
          );
        }
    }
  }

  private materializeResolvedGeometry(
    design: DesignCompositionSnapshot,
    geometry: Record<string, ResolvedLayerGeometry>,
    affectedIds?: ReadonlySet<string>,
  ): void {
    for (const [key, layer] of Object.entries(design.layers)) {
      if (affectedIds !== undefined && !affectedIds.has(layer.layerId)) continue;
      const resolved = geometry[layer.layerId];

      if (resolved === undefined) {
        throw new Error(
          `Responsive layout omitted geometry for layer ${layer.layerId}.`,
        );
      }

      if (
        resolved.width < 0 ||
        resolved.height < 0 ||
        !Number.isFinite(resolved.x) ||
        !Number.isFinite(resolved.y) ||
        !Number.isFinite(resolved.width) ||
        !Number.isFinite(resolved.height)
      ) {
        throw new HierarchyValidationError(
          `Responsive geometry for layer ${layer.layerId} is invalid.`,
        );
      }

      if (layer.kind === "component-instance") {
        if (layer.responsiveRules?.flowSizing?.width === "fill" || layer.responsiveRules?.flowSizing?.height === "fill") throw new HierarchyValidationError("Linked instances use their component dimensions; Fill is unsupported here.");
        if (layer.transform.x !== resolved.x || layer.transform.y !== resolved.y) design.layers[key] = { ...layer, transform: { ...layer.transform, x: resolved.x, y: resolved.y } };
        continue;
      }
      const baseline = this.intrinsicSize(design, layer);
      const positionChanged =
        layer.transform.x !== resolved.x ||
        layer.transform.y !== resolved.y;
      const sizeChanged =
        baseline.width !== resolved.width ||
        baseline.height !== resolved.height;

      if (!positionChanged && !sizeChanged) {
        continue;
      }

      const transform = {
        ...layer.transform,
        x: resolved.x,
        y: resolved.y,
      };

      switch (layer.kind) {
        case "frame":
        case "component-definition":
        case "rectangle":
        case "ellipse":
        case "polygon":
        case "image":
          design.layers[key] = {
            ...layer,
            transform,
            size: {
              width: resolved.width,
              height: resolved.height,
            },
          };
          break;

        case "text": {
          const nextText: AuthoredTextLayer =
            sizeChanged && baseline.width !== resolved.width
              ? {
                  ...layer,
                  widthMode: "fixed",
                  fixedWidth: resolved.width,
                }
              : layer;
          const measured = this.textLayout.measureTextDraft(
            nextText,
            nextText.text,
          );

          if (measured.size.height !== resolved.height) {
            throw new HierarchyValidationError(
              "Resolved text geometry cannot be represented by its authored text record.",
            );
          }

          design.layers[key] = {
            ...nextText,
            transform,
          };
          break;
        }

        case "line": {
          if (!sizeChanged) {
            design.layers[key] = { ...layer, transform };
            break;
          }

          const scale = (original: number, next: number): number => {
            if (original === 0) {
              if (next === 0) {
                return 1;
              }

              throw new HierarchyValidationError(
                "A zero-sized line cannot be resized to a nonzero dimension.",
              );
            }

            return next / original;
          };
          const scaleX = scale(baseline.width, resolved.width);
          const scaleY = scale(baseline.height, resolved.height);

          design.layers[key] = {
            ...layer,
            transform,
            end: {
              x:
                layer.start.x +
                (layer.end.x - layer.start.x) * scaleX,
              y:
                layer.start.y +
                (layer.end.y - layer.start.y) * scaleY,
            },
          };
          break;
        }

        case "group":
          if (layer.responsiveRules?.flowSizing?.width === "fill" || layer.responsiveRules?.flowSizing?.height === "fill") {
            throw new HierarchyValidationError("Groups use their children's bounds; Fill sizing is unsupported.");
          }
          // A group has no authored dimensions. Its children determine the
          // new bounds after their resolved geometry has been materialized.
          if (positionChanged) design.layers[key] = { ...layer, transform };
          break;

        case "mask-group":
          if (sizeChanged) {
            throw new HierarchyValidationError(
              `Resolved ${layer.kind} dimensions cannot be represented by its authored record.`,
            );
          }

          design.layers[key] = { ...layer, transform };
          break;

        case "vector-path":
          if (sizeChanged) {
            const resized = this.geometry.resizeVectorPath(layer, {
              width: resolved.width,
              height: resolved.height,
            });
            if (resized.status === "failure") {
              throw new HierarchyValidationError(resized.reason);
            }

            design.layers[key] = {
              ...resized.value,
              transform,
            };
            break;
          }

          design.layers[key] = { ...layer, transform };
          break;

        case "boolean":
          if (sizeChanged) {
            throw new HierarchyValidationError(
              "Resolved Boolean dimensions cannot be materialized while preserving its retained operands.",
            );
          }

          design.layers[key] = { ...layer, transform };
          break;
      }
    }
  }

  private normalizeDeletionRoots(
    design: DesignCompositionSnapshot,
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): AuthoredDesignLayerIdentity[] {
    if (
      selectedLayerIds.length === 0 ||
      new Set(selectedLayerIds).size !== selectedLayerIds.length
    ) {
      throw new HierarchyValidationError(
        "Select one or more distinct layers to delete.",
      );
    }

    const selected = selectedLayerIds.map((id) =>
      this.findLayer(design, id),
    );

    return selected
      .filter(
        (layer) =>
          !selected.some(
            (candidate) =>
              candidate.layerId !== layer.layerId &&
              this.hasAncestor(design, layer, candidate.layerId),
          ),
      )
      .map((layer) => layer.layerId);
  }

  private assertNoDanglingMaskOrBooleanReferences(
    design: DesignCompositionSnapshot,
    deletedIds: Set<AuthoredDesignLayerIdentity>,
  ): void {
    for (const layer of Object.values(design.layers)) {
      if (deletedIds.has(layer.layerId)) {
        continue;
      }

      if (
        layer.kind === "boolean" &&
        layer.operandLayerIds.some((id) => deletedIds.has(id))
      ) {
        throw new HierarchyValidationError(
          "The deletion would leave a Boolean object with a missing operand.",
        );
      }

      if (
        layer.kind === "mask-group" &&
        (deletedIds.has(layer.boundaryLayerId) ||
          layer.contentLayerIds.some((id) => deletedIds.has(id)))
      ) {
        throw new HierarchyValidationError(
          "The deletion would leave a mask group with a missing member.",
        );
      }
    }
  }

  private attempt<T>(
    operation: () => T,
  ):
    | { accepted: true; value: T }
    | { accepted: false; reason: string } {
    try {
      return { accepted: true, value: operation() };
    } catch (error) {
      if (error instanceof HierarchyValidationError) {
        return { accepted: false, reason: error.message };
      }

      throw error;
    }
  }

  private buildDrop(
    design: DesignCompositionSnapshot,
    destinationParentLayerId: AuthoredDesignLayerIdentity | null,
    siblingOrder: number,
    draggedLayerIds: AuthoredDesignLayerIdentity[],
  ): OperationResult {
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);

      if (
        !Number.isSafeInteger(siblingOrder) ||
        siblingOrder < 0 ||
        draggedLayerIds.length === 0 ||
        new Set(draggedLayerIds).size !== draggedLayerIds.length
      ) {
        throw new HierarchyValidationError(
          "The indicated drop position or selection is invalid.",
        );
      }

      const dragged = draggedLayerIds.map((id) =>
        this.findLayer(design, id),
      );
      const firstDragged = dragged[0];

      if (firstDragged === undefined) {
        throw new HierarchyValidationError(
          "The dragged layers are unavailable.",
        );
      }

      if (
        dragged.some((layer) => layer.pageId !== firstDragged.pageId)
      ) {
        throw new HierarchyValidationError(
          "Layers cannot be moved between pages by a hierarchy drop.",
        );
      }

      for (const layer of dragged) {
        this.assertUnlockedSubtree(design, layer.layerId);
        this.assertNoInstanceAncestor(design, layer);
      }

      let destinationPageId = firstDragged.pageId;

      if (destinationParentLayerId !== null) {
        const parent = this.findLayer(design, destinationParentLayerId);

        if (parent.kind === "component-instance") {
          throw new HierarchyValidationError("A linked component instance cannot contain authored layers.");
        }
        if (!this.isContainer(parent)) {
          throw new HierarchyValidationError(
            "The indicated destination cannot contain authored layers.",
          );
        }

        this.assertUnlockedPath(design, parent);
        this.assertNoInstanceAncestor(design, parent);

        if (parent.pageId !== firstDragged.pageId) {
          throw new HierarchyValidationError(
            "The indicated destination is on another page.",
          );
        }

        destinationPageId = parent.pageId;

        for (const layer of dragged) {
          if (
            layer.layerId === parent.layerId ||
            this.hasAncestor(design, parent, layer.layerId)
          ) {
            throw new HierarchyValidationError(
              "A layer cannot be moved into itself or one of its descendants.",
            );
          }
        }
      }

      for (const layer of dragged) {
        if (layer.kind === "component-definition") {
          if (
            destinationParentLayerId !== null ||
            layer.pageId !== destinationPageId
          ) {
            throw new HierarchyValidationError(
              "A component definition must remain a page-root layer.",
            );
          }
        }
      }

      const destinationSiblings = this.siblingsOf(
        design,
        destinationPageId,
        destinationParentLayerId,
      ).filter(
        (layer) => !draggedLayerIds.includes(layer.layerId),
      );

      if (siblingOrder > destinationSiblings.length) {
        throw new HierarchyValidationError(
          "The indicated insertion position is outside the destination.",
        );
      }

      const next = structuredClone(design);
      const transforms = new Map<
        AuthoredDesignLayerIdentity,
        AuthoredDesignLayerRecord["transform"]
      >(
        dragged.map((layer) => [
          layer.layerId,
          this.transformForNewParent(
            design,
            layer.layerId,
            destinationParentLayerId,
          ),
        ]),
      );
      const priorParents = new Set(
        dragged.map((layer) => layer.parentLayerId),
      );
      const sourceHasAutoLayoutParent = [...priorParents].some((parentId) =>
        this.isAutoLayoutParent(design, parentId),
      );
      const destinationIsAutoLayout =
        destinationParentLayerId !== null &&
        this.isAutoLayoutParent(design, destinationParentLayerId);

      for (const layer of dragged) {
        const transform = transforms.get(layer.layerId);

        if (transform === undefined) {
          throw new Error(
            `The drop omitted the transform for layer ${layer.layerId}.`,
          );
        }

        this.replaceLayer(next, layer.layerId, (current) => ({
          ...current,
          pageId: destinationPageId,
          parentLayerId: destinationParentLayerId,
          transform,
        }));
      }

      const ordered = [
        ...destinationSiblings.slice(0, siblingOrder),
        ...dragged,
        ...destinationSiblings.slice(siblingOrder),
      ];

      ordered.forEach((layer, order) => {
        this.replaceLayer(next, layer.layerId, (current) => ({
          ...current,
          siblingOrder: order,
        }));
      });
      this.reindexAllSiblings(next);

      if (destinationIsAutoLayout || sourceHasAutoLayoutParent) {
        const geometry = this.resolveResponsiveGeometry(
          design,
          next,
          destinationParentLayerId,
          siblingOrder,
          draggedLayerIds,
        );

        if (!geometry.accepted) {
          throw new HierarchyValidationError(geometry.reason);
        }

        this.materializeResolvedGeometry(next, geometry.geometry);
      }

      const reconciled =
        this.prototype.reconcileEligibilityAfterHierarchyChange(next);
      const componentResult = this.componentStructureCommand(
        design,
        reconciled,
        draggedLayerIds,
      );

      if (!componentResult.accepted) {
        throw new HierarchyValidationError(componentResult.reason);
      }

      let resolvedGeometry: Record<string, ResolvedLayerGeometry>;
      try {
        resolvedGeometry = new ResponsiveLayoutProcessor(
          undefined,
          componentResult.command,
        ).resolvePreview({ snapshot: componentResult.command }).geometry;
      } catch (error: unknown) {
        throw new HierarchyValidationError(
          error instanceof Error
            ? error.message
            : "The hierarchy drop geometry could not be resolved.",
        );
      }

      return { command: componentResult.command, resolvedGeometry };
    });

    return attempt.accepted
      ? {
          accepted: true,
          command: attempt.value.command,
          resolvedGeometry: attempt.value.resolvedGeometry,
        }
      : { accepted: false, reason: attempt.reason };
  }

  resolveDropProposal(input: {
    design: DesignCompositionSnapshot;
    draggedLayerIds: AuthoredDesignLayerIdentity[];
    destinationParentLayerId?: AuthoredDesignLayerIdentity;
    siblingOrder: number;
  }): HierarchyPreviewProposal {
    // 
    const parentLayerId = input.destinationParentLayerId ?? null;
    const result = this.buildDrop(
      input.design,
      parentLayerId,
      input.siblingOrder,
      input.draggedLayerIds,
    );

    if (result.accepted) {
      const baseGeometry = new ResponsiveLayoutProcessor(
        undefined,
        input.design,
      ).resolvePreview({ snapshot: input.design }).geometry;
      const resolvedGeometry = result.resolvedGeometry;
      if (resolvedGeometry === undefined) {
        throw new Error("The hierarchy drop omitted resolved preview geometry.");
      }
      if (!isRecord(result.command) || !Array.isArray(result.command.pages) || !isRecord(result.command.layers)) {
        throw new Error("The hierarchy drop omitted its complete validated design.");
      }

      return {
          kind: "hierarchy-drop",
          baseDesign: structuredClone(input.design),
          candidateDesign: structuredClone(result.command),
          draggedLayerIds: [...input.draggedLayerIds],
          destinationParentLayerId: parentLayerId,
          siblingOrder: input.siblingOrder,
          proposedGeometry: Object.fromEntries(
            Object.entries(resolvedGeometry).filter(
              ([layerId, bounds]) => {
                const previous = baseGeometry[layerId];
                return (
                  input.draggedLayerIds.includes(
                    layerId as AuthoredDesignLayerIdentity,
                  ) ||
                  previous === undefined ||
                  JSON.stringify(previous) !== JSON.stringify(bounds)
                );
              },
            ),
          ),
          valid: true,
        } satisfies HierarchyDropProposal;
    }

    return {
          kind: "hierarchy-drop",
          baseDesign: structuredClone(input.design),
          draggedLayerIds: [...input.draggedLayerIds],
          destinationParentLayerId: parentLayerId,
          siblingOrder: input.siblingOrder,
          proposedGeometry: {},
          valid: false,
          reason: result.reason,
        } satisfies HierarchyDropProposal;
  }

  applyGestureDrop(proposal: HierarchyPreviewProposal): OperationResult {
    // 
    if (!isHierarchyDropProposal(proposal)) {
      return {
        accepted: false,
        reason: "The hierarchy gesture proposal is invalid.",
      } satisfies OperationResult;
    }

    if (!proposal.valid) {
      if (proposal.reason === undefined) {
        throw new Error(
          "An invalid hierarchy proposal omitted its required reason.",
        );
      }

      return { accepted: false, reason: proposal.reason } satisfies OperationResult;
    }

    const current = this.readCurrentDesign();
    if (JSON.stringify(proposal.baseDesign) !== JSON.stringify(current)) {
      return {
        accepted: false,
        reason: "The design changed before the hierarchy drop completed.",
      } satisfies OperationResult;
    }
    if (proposal.candidateDesign === undefined) {
      return {
        accepted: false,
        reason: "The hierarchy proposal omitted its validated design.",
      } satisfies OperationResult;
    }

    const validation = this.buildDrop(
      current,
      proposal.destinationParentLayerId,
      proposal.siblingOrder,
      proposal.draggedLayerIds,
    );
    if (!validation.accepted) {
      return validation;
    }
    if (validation.command === undefined) {
      return {
        accepted: false,
        reason: "The hierarchy drop could not produce a complete command.",
      } satisfies OperationResult;
    }
    if (
      JSON.stringify(validation.command) !==
      JSON.stringify(proposal.candidateDesign)
    ) {
      return {
        accepted: false,
        reason: "The hierarchy proposal no longer matches its validated destination.",
      } satisfies OperationResult;
    }

    return {
      accepted: true,
      command: proposal.candidateDesign,
      resolvedGeometry: validation.resolvedGeometry,
    } satisfies OperationResult;
  }

  applyDrop(
    destination: {
      parentLayerId?: AuthoredDesignLayerIdentity;
      insertionIndex: number;
    },
    draggedIds: AuthoredDesignLayerIdentity[],
  ): OperationResult {
    // 
    return this.buildDrop(
      this.readCurrentDesign(),
      destination.parentLayerId ?? null,
      destination.insertionIndex,
      draggedIds,
    );
  }

  copySelection(selectedLayerIds: AuthoredDesignLayerIdentity[]): Readonly<{
    accepted: boolean; clipboard?: LayerClipboardSnapshot; reason?: string;
  }> {
    const projection = this.readOpenProjection();
    const attempt = this.attempt(() => {
      const source = projection.currentDesign;
      this.validateHierarchy(source);
      const roots = this.normalizeDeletionRoots(source, selectedLayerIds);
      const included = new Set<AuthoredDesignLayerIdentity>();
      const include = (id: AuthoredDesignLayerIdentity): void => {
        if (included.has(id)) return;
        included.add(id); const layer = this.findLayer(source, id);
        this.childrenOf(source, id).forEach(child => include(child.layerId));
        if (layer.kind === "boolean") layer.operandLayerIds.forEach(include);
        if (layer.kind === "mask-group") [layer.boundaryLayerId, ...layer.contentLayerIds].forEach(include);
      };
      roots.forEach(include);
      const owningRoots = new Set<AuthoredDesignLayerIdentity>();
      for (const id of roots) { let layer = this.findLayer(source, id); while (layer.parentLayerId !== null) layer = this.findLayer(source, layer.parentLayerId); owningRoots.add(layer.layerId); }
      const geometry = new ResponsiveLayoutProcessor(undefined, source).resolveNodesPreview(source, [...owningRoots]).geometry;
      for (const id of Object.keys(geometry)) { const layer = source.layers[id];
        if (layer?.kind === "mask-group") geometry[id] = { ...geometry[id]!, ...this.intrinsicSize(source, layer) };
      }
      const mutable = { ...source, layers: { ...source.layers } };
      this.materializeResolvedGeometry(mutable, geometry, new Set(Object.keys(geometry)));
      const design = freeze(mutable, true);
      const order = new Map<string, number[]>();
      const path = (id: AuthoredDesignLayerIdentity): number[] => {
        const cached = order.get(id); if (cached !== undefined) return cached;
        const layer = this.findLayer(source, id);
        const result = layer.parentLayerId === null ? [source.pages.findIndex(page => page.pageId === layer.pageId), layer.siblingOrder]
          : [...path(layer.parentLayerId), layer.siblingOrder]; order.set(id, result); return result;
      };
      const ordered = [...included].sort((a,b) => { const x = path(a), y = path(b); for (let i = 0; i < Math.min(x.length,y.length); i++) if (x[i] !== y[i]) return x[i] - y[i]; return x.length-y.length; });
      return { documentId: projection.documentId, design,
        rootIds: ordered.filter((id) => roots.includes(id)), layerIds: ordered };
    });
    return attempt.accepted ? { accepted: true, clipboard: attempt.value } : { accepted: false, reason: attempt.reason };
  }

  pasteSelection(clipboard: LayerClipboardSnapshot, destination: {
    pageId: AuthoredDesignPageIdentity;
    parentLayerId: AuthoredDesignLayerIdentity | null;
    insertionIndex?: number;
    position?: { x: number; y: number };
    offset?: number;
  }): Readonly<{ accepted: boolean; command?: DesignCompositionSnapshot;
    selectedLayerIds?: AuthoredDesignLayerIdentity[]; reason?: string }> {
    const projection = this.readOpenProjection();
    const before = projection.currentDesign;
    const attempt = this.attempt(() => {
      this.validateHierarchy(before);
      if (!before.pages.some((page) => page.pageId === destination.pageId)) throw new HierarchyValidationError("The paste page is unavailable.");
      if (destination.parentLayerId !== null) {
        const parent = this.findLayer(before, destination.parentLayerId);
        if (!this.isContainer(parent) || parent.kind === "mask-group" || parent.pageId !== destination.pageId) {
          throw new HierarchyValidationError("This container cannot accept pasted objects.");
        }
        this.assertUnlockedPath(before, parent);
        this.assertNoInstanceAncestor(before, parent);
      }
      const next = { ...before, layers: { ...before.layers } };
      const source = clipboard.design;
      const layerIds = new Map(clipboard.layerIds.map((id) => [id, globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity]));
      if (new Set(layerIds.values()).size !== layerIds.size || [...layerIds.values()].some((id) => next.layers[id] !== undefined)) {
        throw new HierarchyValidationError("A generated object identity already exists.");
      }
      const definitionIds = new Map<ComponentDefinitionIdentity, ComponentDefinitionIdentity>();
      for (const id of clipboard.layerIds) {
        const layer = this.findLayer(source, id);
        if (layer.kind === "component-definition") {
          if (destination.parentLayerId !== null) throw new HierarchyValidationError("Component definitions must remain at the page root.");
          definitionIds.set(layer.definitionId, globalThis.crypto.randomUUID() as ComponentDefinitionIdentity);
        }
      }
      if (definitionIds.size > 0) next.componentDefinitions = { ...before.componentDefinitions };
      const parentWorld = destination.parentLayerId === null ? identityTransform() : this.worldTransform(before, destination.parentLayerId);
      const sourceBounds = unionBounds(clipboard.rootIds.map((id) => this.layerBoundsInParent(source, id, null)));
      const offset = destination.offset ?? 16;
      const delta = destination.position === undefined ? { x: offset, y: offset }
        : { x: destination.position.x - sourceBounds.x, y: destination.position.y - sourceBounds.y };
      if (![delta.x, delta.y].every(Number.isFinite)) throw new HierarchyValidationError("The paste position is invalid.");
      const inserted: AuthoredDesignLayerRecord[] = [];
      for (const id of clipboard.layerIds) {
        const original = this.findLayer(source, id);
        if (original.kind === "image" && !next.imageSourceIds.includes(original.sourceId)) {
          throw new HierarchyValidationError("Import this image into the destination document before pasting it.");
        }
        const copy = structuredClone(original);
        copy.layerId = layerIds.get(id)!;
        copy.pageId = destination.pageId;
        const mappedParent = original.parentLayerId === null ? undefined : layerIds.get(original.parentLayerId);
        copy.parentLayerId = mappedParent ?? destination.parentLayerId;
        if (mappedParent === undefined) {
          const world = this.worldTransform(source, id);
          const local = multiplyTransforms(invertTransform(parentWorld), { ...world, e: world.e + delta.x, f: world.f + delta.y });
          copy.transform = { x: local.e, y: local.f, rotationDegrees: Math.atan2(local.b, local.a) * 180 / Math.PI };
          // Parent constraints belong to the old container; preserve effective size for the new one.
          copy.responsiveRules = { constraints: { horizontal: "left", vertical: "top" }, flowSizing: { width: "fixed", height: "fixed" } };
          delete copy.logicalDescendantId;
          inserted.push(copy);
        }
        if (copy.kind === "boolean") copy.operandLayerIds = copy.operandLayerIds.map((operandId) => layerIds.get(operandId)!);
        if (copy.kind === "mask-group") {
          copy.boundaryLayerId = layerIds.get(copy.boundaryLayerId)!;
          copy.contentLayerIds = copy.contentLayerIds.map((contentId) => layerIds.get(contentId)!);
        }
        if (copy.kind === "component-definition") {
          copy.definitionId = definitionIds.get(copy.definitionId)!;
          next.componentDefinitions[copy.definitionId] = { definitionId: copy.definitionId, rootLayerId: copy.layerId };
        }
        if (copy.kind === "component-instance" && copy.component.kind === "definition") {
          copy.component.definitionId = definitionIds.get(copy.component.definitionId) ?? copy.component.definitionId;
        }
        next.layers[copy.layerId] = copy;
      }
      const siblings = this.siblingsOf(before, destination.pageId, destination.parentLayerId);
      const index = destination.insertionIndex ?? siblings.length;
      if (!Number.isSafeInteger(index) || index < 0 || index > siblings.length) throw new HierarchyValidationError("The paste insertion position is invalid.");
      [...siblings.slice(0, index), ...inserted, ...siblings.slice(index)].forEach((layer, siblingOrder) => {
        this.replaceLayer(next, layer.layerId, (current) => ({ ...current, siblingOrder }));
      });
      for (const interaction of Object.values(source.prototype.interactions)) {
        const sourceLayerId = layerIds.get(interaction.sourceLayerId);
        if (sourceLayerId === undefined) continue;
        const copied = structuredClone(interaction);
        copied.interactionId = globalThis.crypto.randomUUID() as typeof copied.interactionId;
        copied.sourceLayerId = sourceLayerId;
        if (copied.action.kind === "navigate-to" || copied.action.kind === "open-overlay") {
          copied.action.destinationFrameId = layerIds.get(copied.action.destinationFrameId) ?? copied.action.destinationFrameId;
        }
        if (next.prototype === before.prototype) next.prototype = { ...before.prototype, interactions: { ...before.prototype.interactions } };
        next.prototype.interactions[copied.interactionId] = copied;
      }
      if (Object.keys(next.prototype.interactions).length > 50) throw new HierarchyValidationError("Paste would exceed the 50-interaction design limit.");
      const candidate = freeze(next, true);
      this.validateHierarchy(candidate);
      const changedIds = [...layerIds.values()];
      const definitionEdit = definitionIds.size > 0 || this.containsComponentDefinitionEdit(before, candidate, changedIds);
      let reconciled: DesignCompositionSnapshot;
      if (definitionEdit) {
        const components = this.components.validateDefinitionStructure(candidate);
        if (!components.accepted) throw new HierarchyValidationError(components.issue.message);
        reconciled = this.prototype.reconcileEligibilityAfterHierarchyChange(components.command);
      } else {
        const components = this.components.validatePreservedDefinitionInsertion(before, candidate, changedIds);
        if (!components.accepted) throw new HierarchyValidationError(components.issue.message);
        reconciled = candidate.prototype === before.prototype ? candidate : this.prototype.reconcileInsertedInteractions(before, candidate);
      }
      const selectedLayerIds = clipboard.rootIds.map(id => layerIds.get(id)!);
      const layoutProcessor = new ResponsiveLayoutProcessor(undefined, before);
      const layout = definitionEdit ? layoutProcessor.resolveGestureCommand({ kind: "responsive-layout-gesture", baseDesign: before, candidateDesign: reconciled })
        : layoutProcessor.resolveInsertionCommand(reconciled, selectedLayerIds);
      if (!layout.accepted) throw new HierarchyValidationError(layout.reason ?? "The pasted layout is invalid.");
      const command = layout.command?.design ?? reconciled;
      if (!definitionEdit) recordResolvedSceneEdit(command, before, Object.keys(command.layers).filter(id => command.layers[id] !== before.layers[id]));
      return { command, selectedLayerIds };
    });
    return attempt.accepted ? { accepted: true, ...attempt.value } : { accepted: false, reason: attempt.reason };
  }

  duplicateSelection(selectedLayerIds: AuthoredDesignLayerIdentity[]) {
    const before = this.readCurrentDesign();
    const validation = this.attempt(() => {
      this.validateHierarchy(before);
      const roots = this.normalizeDeletionRoots(before, selectedLayerIds);
      const layers = roots.map((id) => this.findLayer(before, id));
      const first = layers[0]!;
      if (layers.some((layer) => layer.pageId !== first.pageId || layer.parentLayerId !== first.parentLayerId)) {
        throw new HierarchyValidationError("Select sibling objects to duplicate.");
      }
      for (const layer of layers) {
        this.assertUnlockedSubtree(before, layer.layerId);
        this.assertNoInstanceAncestor(before, layer);
      }
      return { layers, roots, pageId: first.pageId, parentLayerId: first.parentLayerId };
    });
    if (!validation.accepted) return { accepted: false, reason: validation.reason };
    const copy = this.copySelection(validation.value.roots);
    if (!copy.accepted || copy.clipboard === undefined) return { accepted: false, reason: copy.reason };
    const lock = this.attempt(() => copy.clipboard!.layerIds.forEach((id) => this.assertUnlockedPath(before, this.findLayer(before, id))));
    if (!lock.accepted) return { accepted: false, reason: lock.reason };
    const selection = validation.value;
    return this.pasteSelection(copy.clipboard, { pageId: selection.pageId, parentLayerId: selection.parentLayerId,
      insertionIndex: Math.max(...selection.layers.map((layer) => layer.siblingOrder)) + 1 });
  }

  deleteSelection(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);
      const roots = this.normalizeDeletionRoots(
        design,
        selectedLayerIds,
      );

      for (const rootId of roots) {
        this.assertUnlockedSubtree(design, rootId);
        const root = this.findLayer(design, rootId);
        this.assertNoInstanceAncestor(design, root);
      }

      const definitionCheck =
        this.components.validateDefinitionDeletion(roots);

      if (!definitionCheck.allowed) {
        const issue = definitionCheck.issue;

        if (issue === undefined) {
          throw new Error(
            "Component deletion rejection omitted its required issue.",
          );
        }

        throw new HierarchyValidationError(issue.message);
      }

      const deletedIds = new Set<AuthoredDesignLayerIdentity>(
        roots.flatMap((rootId) =>
          [...layerOperationMembers(design, rootId)],
        ),
      );
      for (const id of deletedIds) this.assertUnlockedPath(design, this.findLayer(design, id));
      this.assertNoDanglingMaskOrBooleanReferences(
        design,
        deletedIds,
      );

      const next = structuredClone(design);

      for (const deletedId of deletedIds) {
        const [key] = this.layerEntry(next, deletedId);
        delete next.layers[key];
      }

      this.reindexAllSiblings(next);

      const componentCleanup =
        this.components.reconcileDeletedDefinitions(next);
      if (!componentCleanup.accepted) {
        throw new HierarchyValidationError(componentCleanup.issue.message);
      }

      const prototypeCleanup = this.prototype.cleanupDeletedReferences(
        design,
        componentCleanup.command,
      );
      if (!prototypeCleanup.accepted) {
        throw new HierarchyValidationError(prototypeCleanup.issue.message);
      }

      const componentResult = this.componentStructureCommand(
        design,
        prototypeCleanup.command,
        [...deletedIds],
      );

      if (!componentResult.accepted) {
        throw new HierarchyValidationError(componentResult.reason);
      }

      const layout = new ResponsiveLayoutProcessor(undefined, design).resolveGestureCommand({
        kind: "responsive-layout-gesture", baseDesign: design, candidateDesign: componentResult.command,
      });
      if (!layout.accepted) throw new HierarchyValidationError(layout.reason ?? "The deleted layout is invalid.");
      return layout.command?.design ?? componentResult.command;
    });

    return attempt.accepted
      ? { accepted: true, command: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  validateImagePlacement(
    sourceId: ImageSourceIdentity,
    destination: {
      documentId: AuthoredDocumentIdentity;
      pageId: AuthoredDesignPageIdentity;
      parentLayerId?: AuthoredDesignLayerIdentity;
      position: import("../../models/design-primitives").DesignPoint;
      insertionIndex?: number;
      layerId: AuthoredDesignLayerIdentity;
      name: string;
      intrinsicSize: import("../../models/design-primitives").DesignSize;
    },
    authorizedDocumentAssets?: DocumentImageAssetsTransportResponse,
  ): ResponsiveImagePlacementResult {
    // 
    const projection = this.readOpenProjection();
    const design = projection.currentDesign;

    if (projection.documentId !== destination.documentId) {
      return {
        accepted: false,
        reason: "The image placement targets a different open document.",
      };
    }

    const sourceInAuthorizedCollection =
      authorizedDocumentAssets?.documentId === destination.documentId &&
      authorizedDocumentAssets.assets.some(
        (asset) => asset.sourceId === sourceId,
      );

    if (
      !design.imageSourceIds.includes(sourceId) &&
      !sourceInAuthorizedCollection
    ) {
      return {
        accepted: false,
        reason: "The image source is not associated with this design.",
      };
    }

    const pageExists = design.pages.some(
      (page) => page.pageId === destination.pageId,
    );

    if (!pageExists) {
      return {
        accepted: false,
        reason: "The indicated image placement page does not exist.",
      };
    }

    const placement = new ResponsiveLayoutProcessor(
      undefined,
      design,
    ).resolveImagePlacement({ ...destination, sourceId });

    return placement;
  }

  private reorderSelection(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
    mode: "front" | "back" | "forward" | "backward",
  ): OperationResult {
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);
      const { layers, siblings, parentLayerId } =
        this.selectedSiblings(design, selectedLayerIds);

      if (this.isAutoLayoutParent(design, parentLayerId)) {
        throw new HierarchyValidationError(
          "Flow-managed siblings cannot be reordered independently.",
        );
      }

      const selected = new Set(layers.map((layer) => layer.layerId));
      const ordered = [...siblings];

      if (mode === "front") {
        const nextOrder = [
          ...ordered.filter((layer) => !selected.has(layer.layerId)),
          ...ordered.filter((layer) => selected.has(layer.layerId)),
        ];
        ordered.splice(0, ordered.length, ...nextOrder);
      } else if (mode === "back") {
        const nextOrder = [
          ...ordered.filter((layer) => selected.has(layer.layerId)),
          ...ordered.filter((layer) => !selected.has(layer.layerId)),
        ];
        ordered.splice(0, ordered.length, ...nextOrder);
      } else if (mode === "forward") {
        for (let index = ordered.length - 2; index >= 0; index -= 1) {
          const current = ordered[index];
          const next = ordered[index + 1];

          if (
            current !== undefined &&
            next !== undefined &&
            selected.has(current.layerId) &&
            !selected.has(next.layerId)
          ) {
            ordered[index] = next;
            ordered[index + 1] = current;
          }
        }
      } else {
        for (let index = 1; index < ordered.length; index += 1) {
          const current = ordered[index];
          const previous = ordered[index - 1];

          if (
            current !== undefined &&
            previous !== undefined &&
            selected.has(current.layerId) &&
            !selected.has(previous.layerId)
          ) {
            ordered[index] = previous;
            ordered[index - 1] = current;
          }
        }
      }

      if (
        ordered.every(
          (layer, index) => layer.layerId === siblings[index]?.layerId,
        )
      ) {
        return undefined;
      }

      const nextDesign = structuredClone(design);

      ordered.forEach((layer, siblingOrder) => {
        this.replaceLayer(nextDesign, layer.layerId, (current) => ({
          ...current,
          siblingOrder,
        }));
      });

      return nextDesign;
    });

    if (!attempt.accepted) {
      return { accepted: false, reason: attempt.reason };
    }

    return attempt.value === undefined
      ? { accepted: true }
      : { accepted: true, command: attempt.value };
  }

  bringSelectedSiblingsToFront(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): OperationResult {
    // 
    return this.reorderSelection(selectedLayerIds, "front");
  }

  sendSelectedSiblingsToBack(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): OperationResult {
    // 
    return this.reorderSelection(selectedLayerIds, "back");
  }

  moveSelectedSiblingsForward(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): OperationResult {
    // 
    return this.reorderSelection(selectedLayerIds, "forward");
  }

  moveSelectedSiblingsBackward(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): OperationResult {
    // 
    return this.reorderSelection(selectedLayerIds, "backward");
  }

  renameLayer(
    layerId: AuthoredDesignLayerIdentity,
    name: string,
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      const layer = this.findLayer(design, layerId);
      this.assertUnlockedPath(design, layer);

      if (name.trim() === "") {
        throw new HierarchyValidationError(
          "A layer name cannot be empty.",
        );
      }

      if (layer.name === name) {
        return undefined;
      }

      const next = structuredClone(design);
      this.replaceLayer(next, layerId, (current) => ({
        ...current,
        name,
      }));
      return next;
    });

    if (!attempt.accepted) {
      return { accepted: false, reason: attempt.reason };
    }

    return attempt.value === undefined
      ? { accepted: true }
      : { accepted: true, command: attempt.value };
  }

  toggleVisibility(
    layerId: AuthoredDesignLayerIdentity,
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      const next = structuredClone(design);
      this.replaceLayer(next, layerId, (layer) => ({
        ...layer,
        visible: !layer.visible,
      }));
      return next;
    });

    return attempt.accepted
      ? { accepted: true, command: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  toggleLock(
    layerId: AuthoredDesignLayerIdentity,
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      const next = structuredClone(design);
      this.replaceLayer(next, layerId, (layer) => ({
        ...layer,
        locked: !layer.locked,
      }));
      return next;
    });

    return attempt.accepted
      ? { accepted: true, command: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  private createGroupProposal(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): {
    design: DesignCompositionSnapshot;
    groupId: AuthoredDesignLayerIdentity;
    changedLayerIds: AuthoredDesignLayerIdentity[];
  } {
    const design = this.readCurrentDesign();
    this.validateHierarchy(design);
    const { layers, siblings, pageId, parentLayerId } =
      this.selectedSiblings(design, selectedLayerIds, 2);

    if (this.isAutoLayoutParent(design, parentLayerId)) {
      throw new HierarchyValidationError(
        "Flow-managed siblings cannot be grouped.",
      );
    }

    if (
      layers.some(
        (layer) =>
          layer.kind === "component-definition" ||
          layer.kind === "mask-group",
      )
    ) {
      throw new HierarchyValidationError(
        "The selection contains a layer that cannot be grouped.",
      );
    }

    const orderedSelection = siblings.filter((layer) =>
      layers.some((selected) => selected.layerId === layer.layerId),
    );
    const selectionIds = new Set(
      orderedSelection.map((layer) => layer.layerId),
    );
    const frontmost = Math.max(
      ...orderedSelection.map((layer) => layer.siblingOrder),
    );
    const insertionIndex = siblings
      .filter((layer) => !selectionIds.has(layer.layerId))
      .filter((layer) => layer.siblingOrder < frontmost).length;
    const bounds = unionBounds(
      orderedSelection.map((layer) =>
        this.layerBoundsInParent(
          design,
          layer.layerId,
          parentLayerId,
        ),
      ),
    );
    const groupId =
      globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
    const next = structuredClone(design);

    const group: AuthoredGroupLayer = {
      kind: "group",
      layerId: groupId,
      pageId,
      parentLayerId,
      siblingOrder: insertionIndex,
      name: "Group",
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: {
        x: bounds.x,
        y: bounds.y,
        rotationDegrees: 0,
      },
    };

    const remaining = siblings.filter(
      (layer) => !selectionIds.has(layer.layerId),
    );
    const nextSiblings = [
      ...remaining.slice(0, insertionIndex),
      group,
      ...remaining.slice(insertionIndex),
    ];

    for (const layer of nextSiblings) {
      if (layer.layerId !== groupId) {
        this.replaceLayer(next, layer.layerId, () => layer);
      }
    }

    next.layers[groupId] = group;

    orderedSelection.forEach((layer, siblingOrder) => {
      this.replaceLayer(next, layer.layerId, (current) => ({
        ...current,
        parentLayerId: groupId,
        siblingOrder,
        transform: {
          ...current.transform,
          x: current.transform.x - bounds.x,
          y: current.transform.y - bounds.y,
        },
      }));
    });

    this.reindexAllSiblings(next);

    const prototype =
      this.prototype.reconcileGroupingEligibility(next);
    next.prototype = prototype;

    return {
      design: next,
      groupId,
      changedLayerIds: orderedSelection.map((layer) => layer.layerId),
    };
  }

  groupSelectedSiblings(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const before = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      const proposal = this.createGroupProposal(selectedLayerIds);
      const componentResult = this.componentStructureCommand(
        before,
        proposal.design,
        proposal.changedLayerIds,
      );

      if (!componentResult.accepted) {
        throw new HierarchyValidationError(componentResult.reason);
      }

      return componentResult.command;
    });

    return attempt.accepted
      ? { accepted: true, command: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  ungroupSelectedGroup(
    groupId: AuthoredDesignLayerIdentity,
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);
      const group = this.findLayer(design, groupId);

      if (group.kind !== "group") {
        throw new HierarchyValidationError(
          "The selected layer is not a group.",
        );
      }

      this.assertUnlockedSubtree(design, groupId);
      this.assertNoInstanceAncestor(design, group);

      if (group.opacityPercent !== 100 || !group.visible) {
        throw new HierarchyValidationError(
          "The group appearance cannot be represented by its children.",
        );
      }

      if (this.isAutoLayoutParent(design, group.parentLayerId)) {
        throw new HierarchyValidationError(
          "A flow-managed group cannot be ungrouped independently.",
        );
      }

      const children = this.childrenOf(design, groupId);

      const next = structuredClone(design);
      const siblings = this.siblingsOf(
        design,
        group.pageId,
        group.parentLayerId,
      );
      const replacement: AuthoredDesignLayerRecord[] = [];

      for (const sibling of siblings) {
        if (sibling.layerId === groupId) {
          for (const child of children) {
            const transform = this.transformForNewParent(
              design,
              child.layerId,
              group.parentLayerId,
            );
            replacement.push({
              ...child,
              parentLayerId: group.parentLayerId,
              transform,
            });
          }
        } else {
          replacement.push(sibling);
        }
      }

      const groupEntry = this.layerEntry(next, groupId);
      delete next.layers[groupEntry[0]];

      replacement.forEach((siblingOrder, index) => {
        if (siblingOrder.layerId !== groupId) {
          this.replaceLayer(next, siblingOrder.layerId, (current) => ({
            ...current,
            parentLayerId: group.parentLayerId,
            siblingOrder: index,
            transform: siblingOrder.transform,
          }));
        }
      });

      const reconciliation =
        this.prototype.reconcileUngroupedInteractions(
          groupId,
          children.map((child) => child.layerId),
        );

      if (!reconciliation.accepted) {
        if (reconciliation.issue === undefined) {
          throw new Error(
            "Prototype ungrouping rejection omitted its required issue.",
          );
        }

        throw new HierarchyValidationError(
          reconciliation.issue.message,
        );
      }

      next.prototype = reconciliation.prototype;
      this.reindexAllSiblings(next);

      const componentResult = this.componentStructureCommand(
        design,
        next,
        [groupId, ...children.map((child) => child.layerId)],
      );

      if (!componentResult.accepted) {
        throw new HierarchyValidationError(componentResult.reason);
      }

      return componentResult.command;
    });

    return attempt.accepted
      ? { accepted: true, command: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  createFrameAroundSelection(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    frameId?: AuthoredDesignLayerIdentity;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);
      const { layers, siblings, pageId, parentLayerId } =
        this.selectedSiblings(design, selectedLayerIds, 1);

      if (this.isAutoLayoutParent(design, parentLayerId)) {
        throw new HierarchyValidationError(
          "Flow-managed siblings cannot be wrapped in a frame.",
        );
      }

      if (
        layers.some((layer) => layer.kind === "component-definition")
      ) {
        throw new HierarchyValidationError(
          "A component definition cannot be wrapped in another frame.",
        );
      }

      const selected = new Set(
        layers.map((layer) => layer.layerId),
      );
      const orderedSelection = siblings.filter((layer) =>
        selected.has(layer.layerId),
      );
      const frontmostOrder = Math.max(
        ...orderedSelection.map((layer) => layer.siblingOrder),
      );
      const insertionIndex = siblings
        .filter((layer) => !selected.has(layer.layerId))
        .filter((layer) => layer.siblingOrder < frontmostOrder).length;
      const bounds = unionBounds(
        orderedSelection.map((layer) =>
          this.layerBoundsInParent(
            design,
            layer.layerId,
            parentLayerId,
          ),
        ),
      );
      const frameId =
        globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
      const next = structuredClone(design);
      const frame: AuthoredFrameLayer = {
        kind: "frame",
        layerId: frameId,
        pageId,
        parentLayerId,
        siblingOrder: insertionIndex,
        name: "Frame",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: {
          x: bounds.x,
          y: bounds.y,
          rotationDegrees: 0,
        },
        size: {
          width: bounds.width,
          height: bounds.height,
        },
        background: null,
        stroke: null,
        shadow: null,
        cornerRadius: 0,
        clipContent: false,
        layout: { kind: "free" },
      };

      const remaining = siblings.filter(
        (layer) => !selected.has(layer.layerId),
      );
      const nextSiblings = [
        ...remaining.slice(0, insertionIndex),
        frame,
        ...remaining.slice(insertionIndex),
      ];

      for (const sibling of nextSiblings) {
        if (sibling.layerId !== frameId) {
          this.replaceLayer(next, sibling.layerId, () => sibling);
        }
      }

      next.layers[frameId] = frame;

      orderedSelection.forEach((layer, siblingOrder) => {
        this.replaceLayer(next, layer.layerId, (current) => ({
          ...current,
          parentLayerId: frameId,
          siblingOrder,
          transform: {
            ...current.transform,
            x: current.transform.x - bounds.x,
            y: current.transform.y - bounds.y,
          },
        }));
      });

      this.reindexAllSiblings(next);
      const reconciled =
        this.prototype.reconcileEligibilityAfterHierarchyChange(next);
      const componentResult = this.componentStructureCommand(
        design,
        reconciled,
        orderedSelection.map((layer) => layer.layerId),
      );

      if (!componentResult.accepted) {
        throw new HierarchyValidationError(componentResult.reason);
      }

      return { command: componentResult.command, frameId };
    });

    return attempt.accepted
      ? {
          accepted: true,
          command: attempt.value.command,
          frameId: attempt.value.frameId,
        }
      : { accepted: false, reason: attempt.reason };
  }

  alignSelectedLayers(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
    alignment: string,
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      if (
        alignment !== "left" &&
        alignment !== "center" &&
        alignment !== "right" &&
        alignment !== "top" &&
        alignment !== "middle" &&
        alignment !== "bottom"
      ) {
        throw new HierarchyValidationError(
          "The requested alignment is not supported.",
        );
      }

      const { layers, parentLayerId } =
        this.selectedSiblings(design, selectedLayerIds, 2);

      if (this.isAutoLayoutParent(design, parentLayerId)) {
        throw new HierarchyValidationError(
          "Flow-managed siblings cannot be aligned independently.",
        );
      }

      const bounds = layers.map((layer) =>
        this.layerBoundsInParent(
          design,
          layer.layerId,
          parentLayerId,
        ),
      );
      const left = Math.min(...bounds.map((bound) => bound.x));
      const top = Math.min(...bounds.map((bound) => bound.y));
      const right = Math.max(
        ...bounds.map((bound) => bound.x + bound.width),
      );
      const bottom = Math.max(
        ...bounds.map((bound) => bound.y + bound.height),
      );
      const next = structuredClone(design);
      let changed = false;

      layers.forEach((layer, index) => {
        const bound = bounds[index];

        if (bound === undefined) {
          throw new Error(
            `Alignment omitted bounds for layer ${layer.layerId}.`,
          );
        }

        let deltaX = 0;
        let deltaY = 0;

        switch (alignment) {
          case "left":
            deltaX = left - bound.x;
            break;
          case "center":
            deltaX =
              (left + right) / 2 -
              (bound.x + bound.width / 2);
            break;
          case "right":
            deltaX = right - (bound.x + bound.width);
            break;
          case "top":
            deltaY = top - bound.y;
            break;
          case "middle":
            deltaY =
              (top + bottom) / 2 -
              (bound.y + bound.height / 2);
            break;
          case "bottom":
            deltaY = bottom - (bound.y + bound.height);
            break;
        }

        if (deltaX !== 0 || deltaY !== 0) {
          changed = true;
          this.replaceLayer(next, layer.layerId, (current) => ({
            ...current,
            transform: {
              ...current.transform,
              x: current.transform.x + deltaX,
              y: current.transform.y + deltaY,
            },
          }));
        }
      });

      if (!changed) {
        return undefined;
      }

      return next;
    });

    if (!attempt.accepted) {
      return { accepted: false, reason: attempt.reason };
    }

    return attempt.value === undefined
      ? { accepted: true }
      : { accepted: true, command: attempt.value };
  }

  distributeSelectedLayers(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
    axis: string,
  ): Readonly<{
    accepted: boolean;
    command?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      if (axis !== "horizontal" && axis !== "vertical") {
        throw new HierarchyValidationError(
          "The requested distribution axis is not supported.",
        );
      }

      const { layers, parentLayerId } =
        this.selectedSiblings(design, selectedLayerIds, 3);

      if (this.isAutoLayoutParent(design, parentLayerId)) {
        throw new HierarchyValidationError(
          "Flow-managed siblings cannot be distributed independently.",
        );
      }

      const measured = layers.map((layer) => ({
        layer,
        bounds: this.layerBoundsInParent(
          design,
          layer.layerId,
          parentLayerId,
        ),
      }));
      measured.sort((left, right) => {
        const primary =
          axis === "horizontal"
            ? left.bounds.x - right.bounds.x
            : left.bounds.y - right.bounds.y;

        return (
          primary ||
          left.layer.siblingOrder - right.layer.siblingOrder ||
          left.layer.layerId.localeCompare(right.layer.layerId)
        );
      });

      const first = measured[0];
      const last = measured[measured.length - 1];

      if (first === undefined || last === undefined) {
        throw new HierarchyValidationError(
          "At least three eligible siblings are required.",
        );
      }

      const start =
        axis === "horizontal" ? first.bounds.x : first.bounds.y;
      const end =
        axis === "horizontal"
          ? last.bounds.x + last.bounds.width
          : last.bounds.y + last.bounds.height;
      const totalSize = measured.reduce(
        (sum, item) =>
          sum +
          (axis === "horizontal"
            ? item.bounds.width
            : item.bounds.height),
        0,
      );
      const gap = (end - start - totalSize) / (measured.length - 1);

      if (!Number.isFinite(gap)) {
        throw new HierarchyValidationError(
          "The selected layers do not produce a finite distribution.",
        );
      }

      const next = structuredClone(design);
      let cursor = start;
      let changed = false;

      measured.forEach((item, index) => {
        if (index === measured.length - 1) {
          return;
        }

        const currentStart =
          axis === "horizontal" ? item.bounds.x : item.bounds.y;
        const delta = cursor - currentStart;

        if (delta !== 0) {
          changed = true;
          this.replaceLayer(next, item.layer.layerId, (layer) => ({
            ...layer,
            transform:
              axis === "horizontal"
                ? {
                    ...layer.transform,
                    x: layer.transform.x + delta,
                  }
                : {
                    ...layer.transform,
                    y: layer.transform.y + delta,
                  },
          }));
        }

        cursor +=
          (axis === "horizontal"
            ? item.bounds.width
            : item.bounds.height) + gap;
      });

      if (!changed) {
        return undefined;
      }

      return next;
    });

    if (!attempt.accepted) {
      return { accepted: false, reason: attempt.reason };
    }

    return attempt.value === undefined
      ? { accepted: true }
      : { accepted: true, command: attempt.value };
  }

  validateMaskHierarchy(
    selectedLayerIds: AuthoredDesignLayerIdentity[],
  ): Readonly<{
    accepted: boolean;
    proposal?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);
      const { layers, siblings, pageId, parentLayerId } =
        this.selectedSiblings(design, selectedLayerIds, 2);

      if (this.isAutoLayoutParent(design, parentLayerId)) {
        throw new HierarchyValidationError(
          "Flow-managed siblings cannot be placed in a mask group.",
        );
      }

      const boundaryCandidates = layers.filter(
        (layer) =>
          layer.kind === "rectangle" ||
          layer.kind === "ellipse" ||
          layer.kind === "polygon" ||
          (layer.kind === "vector-path" &&
            layer.subpaths.length > 0 &&
            layer.subpaths.every(
              (subpath) =>
                subpath.closed && subpath.anchors.length >= 2,
            )),
      );

      const boundary = layers.reduce((backmost, layer) =>
        layer.siblingOrder < backmost.siblingOrder ? layer : backmost,
      );
      if (!boundaryCandidates.includes(boundary)) {
        throw new HierarchyValidationError(
          "Place a closed shape or closed vector behind the selected mask content.",
        );
      }

      if (!boundary.visible) {
        throw new HierarchyValidationError(
          "The mask boundary must be visible.",
        );
      }

      const content = layers
        .filter((layer) => layer.layerId !== boundary.layerId)
        .sort(
          (left, right) =>
            left.siblingOrder - right.siblingOrder ||
            left.layerId.localeCompare(right.layerId),
        );

      if (
        content.length === 0 ||
        content.some(
          (layer) => layer.siblingOrder <= boundary.siblingOrder,
        )
      ) {
        throw new HierarchyValidationError(
          "Mask content must contain one or more siblings above its boundary.",
        );
      }

      const selected = new Set(
        layers.map((layer) => layer.layerId),
      );
      const orderedSelection = siblings.filter((layer) =>
        selected.has(layer.layerId),
      );
      const frontmostOrder = Math.max(
        ...orderedSelection.map((layer) => layer.siblingOrder),
      );
      const insertionIndex = siblings
        .filter((layer) => !selected.has(layer.layerId))
        .filter((layer) => layer.siblingOrder < frontmostOrder).length;
      const bounds = unionBounds(
        orderedSelection.map((layer) =>
          this.layerBoundsInParent(
            design,
            layer.layerId,
            parentLayerId,
          ),
        ),
      );
      const maskId =
        globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity;
      const next = structuredClone(design);
      const mask: AuthoredMaskGroupLayer = {
        kind: "mask-group",
        layerId: maskId,
        pageId,
        parentLayerId,
        siblingOrder: insertionIndex,
        name: "Mask",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: {
          x: bounds.x,
          y: bounds.y,
          rotationDegrees: 0,
        },
        boundaryLayerId: boundary.layerId,
        contentLayerIds: content.map((layer) => layer.layerId),
      };
      const remaining = siblings.filter(
        (layer) => !selected.has(layer.layerId),
      );
      const nextSiblings = [
        ...remaining.slice(0, insertionIndex),
        mask,
        ...remaining.slice(insertionIndex),
      ];

      for (const sibling of nextSiblings) {
        if (sibling.layerId !== maskId) {
          this.replaceLayer(next, sibling.layerId, () => sibling);
        }
      }

      next.layers[maskId] = mask;
      const members = [boundary, ...content];

      members.forEach((layer, siblingOrder) => {
        this.replaceLayer(next, layer.layerId, (current) => ({
          ...current,
          parentLayerId: maskId,
          siblingOrder,
          transform: {
            ...current.transform,
            x: current.transform.x - bounds.x,
            y: current.transform.y - bounds.y,
          },
        }));
      });

      this.reindexAllSiblings(next);
      const reconciled =
        this.prototype.reconcileEligibilityAfterHierarchyChange(next);
      const componentResult = this.componentStructureCommand(
        design,
        reconciled,
        members.map((layer) => layer.layerId),
      );

      if (!componentResult.accepted) {
        throw new HierarchyValidationError(componentResult.reason);
      }

      return componentResult.command;
    });

    return attempt.accepted
      ? { accepted: true, proposal: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  validateMaskRelease(
    maskGroupId: AuthoredDesignLayerIdentity,
  ): Readonly<{
    accepted: boolean;
    proposal?: DesignCompositionSnapshot;
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);
      const mask = this.findLayer(design, maskGroupId);

      if (mask.kind !== "mask-group") {
        throw new HierarchyValidationError(
          "The selected layer is not a mask group.",
        );
      }

      this.assertUnlockedSubtree(design, maskGroupId);
      this.assertNoInstanceAncestor(design, mask);

      const memberIds = [
        mask.boundaryLayerId,
        ...mask.contentLayerIds,
      ];

      if (new Set(memberIds).size !== memberIds.length) {
        throw new HierarchyValidationError(
          "The mask group contains duplicate member identities.",
        );
      }

      const members = memberIds.map((id) => this.findLayer(design, id));

      if (
        members.some(
          (member) =>
            member.parentLayerId !== maskGroupId ||
            member.pageId !== mask.pageId,
        )
      ) {
        throw new HierarchyValidationError(
          "The mask members do not match the authored mask hierarchy.",
        );
      }

      const directChildren = this.childrenOf(design, maskGroupId);

      if (
        directChildren.length !== members.length ||
        directChildren.some(
          (child) => !memberIds.includes(child.layerId),
        )
      ) {
        throw new HierarchyValidationError(
          "The mask group contains unsupported additional children.",
        );
      }

      const siblings = this.siblingsOf(
        design,
        mask.pageId,
        mask.parentLayerId,
      );

      if (this.isAutoLayoutParent(design, mask.parentLayerId)) {
        const parent = mask.parentLayerId;

        if (parent === null) {
          throw new Error(
            "An auto-layout mask parent cannot be null.",
          );
        }

        const insertionIndex = siblings.filter(
          (sibling) =>
            sibling.layerId !== maskGroupId &&
            sibling.siblingOrder < mask.siblingOrder,
        ).length;
        const next = structuredClone(design);
        const maskEntry = this.layerEntry(next, maskGroupId);
        delete next.layers[maskEntry[0]];

        members.forEach((member, order) => {
          this.replaceLayer(next, member.layerId, (current) => ({
            ...current,
            parentLayerId: parent,
            siblingOrder: insertionIndex + order,
          }));
        });

        this.reindexAllSiblings(next);
        let currentGeometry: Record<string, ResolvedLayerGeometry>;
        let resolvedGeometry: Record<string, ResolvedLayerGeometry>;
        try {
          currentGeometry = new ResponsiveLayoutProcessor(
            undefined,
            design,
          ).resolvePreview({ snapshot: design }).geometry;
          resolvedGeometry = new ResponsiveLayoutProcessor(
            undefined,
            next,
          ).resolvePreview({ snapshot: next }).geometry;
        } catch (error: unknown) {
          throw new HierarchyValidationError(
            error instanceof Error
              ? error.message
              : "The released mask layout could not be resolved.",
          );
        }
        for (const memberId of memberIds) {
          const current = currentGeometry[memberId];
          const restored = resolvedGeometry[memberId];
          if (
            current === undefined ||
            restored === undefined ||
            current.x !== restored.x ||
            current.y !== restored.y ||
            current.width !== restored.width ||
            current.height !== restored.height
          ) {
            throw new HierarchyValidationError(
              "Releasing this mask would change member geometry in its auto-layout parent.",
            );
          }
        }
        this.materializeResolvedGeometry(next, resolvedGeometry);
        const reconciled =
          this.prototype.reconcileEligibilityAfterHierarchyChange(next);
        const componentResult = this.componentStructureCommand(
          design,
          reconciled,
          [maskGroupId, ...memberIds],
        );

        if (!componentResult.accepted) {
          throw new HierarchyValidationError(componentResult.reason);
        }

        return componentResult.command;
      }

      const next = structuredClone(design);
      const restored = members.map((member) => ({
        ...member,
        parentLayerId: mask.parentLayerId,
        transform: this.transformForNewParent(
          design,
          member.layerId,
          mask.parentLayerId,
        ),
      }));
      const siblingsWithoutMask = siblings.filter(
        (sibling) => sibling.layerId !== maskGroupId,
      );
      const insertionIndex = siblingsWithoutMask.filter(
        (sibling) => sibling.siblingOrder < mask.siblingOrder,
      ).length;
      const ordered = [
        ...siblingsWithoutMask.slice(0, insertionIndex),
        ...restored,
        ...siblingsWithoutMask.slice(insertionIndex),
      ];
      const maskEntry = this.layerEntry(next, maskGroupId);
      delete next.layers[maskEntry[0]];

      ordered.forEach((sibling, siblingOrder) => {
        if (!memberIds.includes(sibling.layerId)) {
          this.replaceLayer(next, sibling.layerId, (current) => ({
            ...current,
            siblingOrder,
          }));
        } else {
          this.replaceLayer(next, sibling.layerId, (current) => {
            const restoredLayer = restored.find(
              (candidate) => candidate.layerId === current.layerId,
            );

            if (restoredLayer === undefined) {
              throw new Error(
                `Mask release omitted layer ${current.layerId}.`,
              );
            }

            return {
              ...current,
              parentLayerId: mask.parentLayerId,
              siblingOrder,
              transform: restoredLayer.transform,
            };
          });
        }
      });

      this.reindexAllSiblings(next);
      const reconciled =
        this.prototype.reconcileEligibilityAfterHierarchyChange(next);
      const componentResult = this.componentStructureCommand(
        design,
        reconciled,
        [maskGroupId, ...memberIds],
      );

      if (!componentResult.accepted) {
        throw new HierarchyValidationError(componentResult.reason);
      }

      return componentResult.command;
    });

    return attempt.accepted
      ? { accepted: true, proposal: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  validatePageDuplication(
    pageId: AuthoredDesignPageIdentity,
  ): Readonly<{
    accepted: boolean;
    allocatedLayerIds?: AuthoredDesignLayerIdentity[];
    reason?: string;
  }> {
    // 
    const design = this.readCurrentDesign();
    const limits: PageDuplicationLimits = {
      maxAuthoredLayerCount: componentDomainLimits.maxAuthoredLayers,
      maxResolvedOccurrenceCount: componentDomainLimits.maxResolvedOccurrences,
      maxComponentDefinitionCount: componentDomainLimits.maxDefinitions,
      maxComponentInstanceCount: componentDomainLimits.maxInstances,
    };
    const attempt = this.attempt(() => {
      this.validateHierarchy(design);
      const page = design.pages.find(
        (candidate) => candidate.pageId === pageId,
      );

      if (page === undefined) {
        throw new HierarchyValidationError(
          `Page ${pageId} does not exist.`,
        );
      }

      if (design.pages.length >= resourceBudgets.maxDocumentPages) {
        throw new HierarchyValidationError(
          `A document cannot contain more than ${resourceBudgets.maxDocumentPages} pages.`,
        );
      }

      const layers = Object.values(design.layers).filter(
        (layer) => layer.pageId === pageId,
      );

      const definitionsOnPage = Object.values(
        design.componentDefinitions,
      ).filter((definition) => {
        const root = this.findLayer(design, definition.rootLayerId);
        if (root.kind !== "component-definition") {
          throw new HierarchyValidationError(
            `Component definition ${definition.definitionId} has no valid root.`,
          );
        }
        return root.pageId === pageId;
      });
      const instances = Object.values(design.layers).filter(
        (layer): layer is AuthoredComponentInstanceLayer =>
          layer.kind === "component-instance",
      );
      const instancesOnPage = layers.filter(
        (layer): layer is AuthoredComponentInstanceLayer =>
          layer.kind === "component-instance",
      );
      const projectedAuthoredLayerCount =
        Object.values(design.layers).length + layers.length;
      const projectedComponentDefinitionCount =
        Object.keys(design.componentDefinitions).length +
        definitionsOnPage.length;
      const projectedComponentInstanceCount =
        instances.length + instancesOnPage.length;
      const projectedResolvedOccurrenceCount =
        this.resolvedOccurrenceCount(design, instances) +
        this.resolvedOccurrenceCount(design, instancesOnPage);

      if (
        projectedAuthoredLayerCount >
        limits.maxAuthoredLayerCount
      ) {
        throw new HierarchyValidationError(
          `Duplicating this page would exceed the ${limits.maxAuthoredLayerCount}-authored-layer design limit.`,
        );
      }
      if (
        projectedResolvedOccurrenceCount >
        limits.maxResolvedOccurrenceCount
      ) {
        throw new HierarchyValidationError(
          `Duplicating this page would exceed the ${limits.maxResolvedOccurrenceCount}-resolved-component-occurrence design limit.`,
        );
      }
      if (
        projectedComponentDefinitionCount >
        limits.maxComponentDefinitionCount
      ) {
        throw new HierarchyValidationError(
          `Duplicating this page would exceed the ${limits.maxComponentDefinitionCount}-component-definition design limit.`,
        );
      }
      if (
        projectedComponentInstanceCount >
        limits.maxComponentInstanceCount
      ) {
        throw new HierarchyValidationError(
          `Duplicating this page would exceed the ${limits.maxComponentInstanceCount}-component-instance design limit.`,
        );
      }

      const layerIds = new Set(
        layers.map((layer) => layer.layerId),
      );
      const copiedInteractionCount = Object.values(
        design.prototype.interactions,
      ).filter((interaction) =>
        layerIds.has(interaction.sourceLayerId),
      ).length;

      if (
        Object.keys(design.prototype.interactions).length +
          copiedInteractionCount >
        50
      ) {
        throw new HierarchyValidationError(
          "Duplicating this page would exceed the 50-interaction design limit.",
        );
      }

      return layers.map(
        () =>
          globalThis.crypto.randomUUID() as AuthoredDesignLayerIdentity,
      );
    });

    return attempt.accepted
      ? { accepted: true, allocatedLayerIds: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }
}

// 
