import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  AutoLayoutFrameConfiguration,
  ChildSizingMode,
  DesignPoint,
  HorizontalFrameConstraint,
  ImageSourceIdentity,
  VerticalFrameConstraint,
} from "../../../apps/web/src/models/design-primitives";
import type {
  AuthoredComponentDefinitionLayer,
  AuthoredComponentInstanceLayer,
  AuthoredDesignLayerRecord,
  AuthoredFrameLayer,
  AuthoredGroupLayer,
  AuthoredImageLayer,
  AuthoredMaskGroupLayer,
  AuthoredTextLayer,
} from "../../../apps/web/src/models/authored-design";
import type { DesignCompositionSnapshot } from "../../../apps/web/src/models/design-composition";
import type { ResponsiveChildRules } from "../../../apps/web/src/models/design-domain";
import type {
  ResponsiveLayoutGestureProposal,
  ResponsiveLayoutFieldIdentity,
  ResponsiveLayoutValidatedCommand,
} from "../../../apps/web/src/contracts/editor-state";
import type { RuntimeIssue } from "../../../apps/web/src/contracts/http";
import {
  SharedTextLayoutRules,
} from "../text/shared-text-layout-rules";
import { PaperJsGeometryAdapter } from "../../renderer/geometry/paper-js-geometry-adapter";

export type ResolvedLayerGeometry = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ResolvedLayoutProjection = {
  geometry: Record<string, ResolvedLayerGeometry>;
};

export type AutoLayoutSettingsProposal = Partial<
  Omit<AutoLayoutFrameConfiguration, "kind" | "padding">
> & {
  padding?: Partial<AutoLayoutFrameConfiguration["padding"]>;
};

export type ResponsiveLayoutPropertyCommand =
  | {
      kind: "layout-settings";
      frameId: AuthoredDesignLayerIdentity;
      proposedSettings: AutoLayoutSettingsProposal;
    }
  | {
      kind: "flow-sizing";
      layerId: AuthoredDesignLayerIdentity;
      axis: "width" | "height";
      sizing: ChildSizingMode;
    }
  | {
      kind: "constraint";
      layerId: AuthoredDesignLayerIdentity;
      axis: "horizontal" | "vertical";
      constraint: HorizontalFrameConstraint | VerticalFrameConstraint;
    };

type LayoutOperationResult = Readonly<{
  accepted: boolean;
  command?: ResponsiveLayoutValidatedCommand;
  reason?: string;
}>;

type LayoutAttempt<T> =
  | { accepted: true; value: T }
  | { accepted: false; reason: string };

type LayerSize = {
  width: number;
  height: number;
};

type LayerAllocation = {
  width?: number;
  height?: number;
  x?: number;
  y?: number;
};

type FrameResizeBase = {
  frameId: AuthoredDesignLayerIdentity;
  size: LayerSize;
};

type FlowAxis = "horizontal" | "vertical";

type LayoutCommand = ResponsiveLayoutValidatedCommand;

export type ResponsiveLayoutWrapResult = Readonly<
  | {
      accepted: true;
      frame: AuthoredFrameLayer;
      updatedLayers: AuthoredDesignLayerRecord[];
      command?: ResponsiveLayoutValidatedCommand;
    }
  | { accepted: false; issue: RuntimeIssue }
>;

export interface ResponsiveComponentPlacementProposal {
  kind: "component-instance-placement";
  candidateDesign: DesignCompositionSnapshot;
  instanceId: AuthoredDesignLayerIdentity;
}

export interface ResponsiveFrameResizeProposal {
  frameId: AuthoredDesignLayerIdentity;
  size: { width: number; height: number };
  fixedAxes?: ("width" | "height")[];
}

export interface ResponsiveLayoutPropertyProposal {
  design: DesignCompositionSnapshot;
  baseDesign?: DesignCompositionSnapshot;
}

export interface ResponsiveLayoutNudgeProposal {
  baseDesign: DesignCompositionSnapshot;
  candidateDesign: DesignCompositionSnapshot;
}

export type ResponsiveLayoutField = ResponsiveLayoutFieldIdentity["setting"];

export type ResponsiveLayoutTransientConfiguration =
  | {
      kind: "layout-settings";
      frameId: AuthoredDesignLayerIdentity;
      settings: AutoLayoutSettingsProposal;
    }
  | {
      kind: "frame-resize";
      frameId: AuthoredDesignLayerIdentity;
      size: { width: number; height: number };
      fixedAxes?: ("width" | "height")[];
    }
  | {
      kind: "candidate-design";
      design: DesignCompositionSnapshot;
      baseDesign?: DesignCompositionSnapshot;
    };

export interface ResponsiveImagePlacementProposal {
  documentId: AuthoredDocumentIdentity;
  pageId: AuthoredDesignPageIdentity;
  parentLayerId?: AuthoredDesignLayerIdentity;
  /** Parent-local coordinates when a parent is supplied; otherwise page coordinates. */
  position: DesignPoint;
  insertionIndex?: number;
  layerId: AuthoredDesignLayerIdentity;
  sourceId: ImageSourceIdentity;
  name: string;
  intrinsicSize: { width: number; height: number };
}

export interface ResponsiveImagePlacement {
  documentId: AuthoredDocumentIdentity;
  pageId: AuthoredDesignPageIdentity;
  parentLayerId: AuthoredDesignLayerIdentity | null;
  /** Parent-local coordinates; root placement uses page coordinates. */
  position: DesignPoint;
  insertionIndex: number;
  layerId: AuthoredDesignLayerIdentity;
  design: DesignCompositionSnapshot;
  resolvedGeometry: Record<string, ResolvedLayerGeometry>;
}

export type ResponsiveImagePlacementResult = Readonly<
  | { accepted: true; placement: ResponsiveImagePlacement }
  | { accepted: false; reason: string }
>;

export type ResponsiveDropLayoutResult = Readonly<
  | {
      accepted: true;
      geometry: Record<string, ResolvedLayerGeometry>;
    }
  | { accepted: false; reason: string }
>;

type ResponsiveComponentPlacementResolution = {
  design: DesignCompositionSnapshot;
  geometry: Record<string, ResolvedLayerGeometry>;
};

class LayoutResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LayoutResolutionError";
  }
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

const defaultAutoLayout = (): AutoLayoutFrameConfiguration => ({
  kind: "auto",
  direction: "horizontal",
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  gap: 0,
  mainAxisAlignment: "start",
  crossAxisAlignment: "start",
  widthSizing: "fixed",
  heightSizing: "fixed",
});

function isFrameLayer(
  layer: AuthoredDesignLayerRecord,
): layer is AuthoredFrameLayer | AuthoredComponentDefinitionLayer {
  return layer.kind === "frame" || layer.kind === "component-definition";
}

function isHorizontalConstraint(
  constraint: HorizontalFrameConstraint | VerticalFrameConstraint,
): constraint is HorizontalFrameConstraint {
  return (
    constraint === "left" ||
    constraint === "right" ||
    constraint === "center" ||
    constraint === "stretch"
  );
}

function isVerticalConstraint(
  constraint: HorizontalFrameConstraint | VerticalFrameConstraint,
): constraint is VerticalFrameConstraint {
  return (
    constraint === "top" ||
    constraint === "bottom" ||
    constraint === "center" ||
    constraint === "stretch"
  );
}

function isFiniteNonnegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function validateSize(size: LayerSize, description: string): void {
  if (
    !isFiniteNonnegative(size.width) ||
    !isFiniteNonnegative(size.height)
  ) {
    throw new LayoutResolutionError(
      `${description} must have finite, nonnegative dimensions.`,
    );
  }
}

function validatePoint(point: DesignPoint, description: string): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new LayoutResolutionError(
      `${description} must have finite coordinates.`,
    );
  }
}

function sameNumber(left: number, right: number): boolean {
  return left === right;
}

function sizingModeForLayer(
  layer: AuthoredDesignLayerRecord,
  axis: FlowAxis,
): ChildSizingMode {
  const authoredMode =
    axis === "horizontal"
      ? layer.responsiveRules?.flowSizing?.width
      : layer.responsiveRules?.flowSizing?.height;

  if (authoredMode !== undefined) {
    return authoredMode;
  }

  if (isFrameLayer(layer) && layer.layout.kind === "auto") {
    return axis === "horizontal"
      ? layer.layout.widthSizing
      : layer.layout.heightSizing;
  }

  return "fixed";
}

function axisConstraint(
  rules: ResponsiveChildRules | undefined,
  axis: FlowAxis,
): HorizontalFrameConstraint | VerticalFrameConstraint {
  if (axis === "horizontal") {
    return rules?.constraints?.horizontal ?? "left";
  }

  return rules?.constraints?.vertical ?? "top";
}

export class ResponsiveLayoutProcessor {
  private readonly geometry = new PaperJsGeometryAdapter();

  constructor(
    private readonly textLayoutRules: SharedTextLayoutRules =
      new SharedTextLayoutRules(),
    private readonly snapshot?: DesignCompositionSnapshot,
  ) {}

  /** Resolves a provisional component instance in an auto-layout parent. */
  resolvePlacementProposal(
    proposal: ResponsiveComponentPlacementProposal,
  ): Readonly<{
    accepted: boolean;
    resolvedProposal?: ResponsiveComponentPlacementResolution;
    reason?: string;
  }>;
  resolvePlacementProposal(
    proposal: ResponsiveFrameResizeProposal,
  ): Readonly<{
    accepted: boolean;
    resolvedProposal?: ResponsiveLayoutValidatedCommand;
    reason?: string;
  }>;
  resolvePlacementProposal(
    proposal:
      | ResponsiveComponentPlacementProposal
      | ResponsiveFrameResizeProposal,
  ): Readonly<{
    accepted: boolean;
    resolvedProposal?:
      | ResponsiveComponentPlacementResolution
      | ResponsiveLayoutValidatedCommand;
    reason?: string;
  }> {
    if ("kind" in proposal) {
      const attempt = this.attempt(() => {
        if (!isDesignCompositionSnapshot(proposal.candidateDesign)) {
          throw new LayoutResolutionError(
            "The component placement candidate is incomplete.",
          );
        }

        const candidate = this.getLayer(
          proposal.candidateDesign,
          proposal.instanceId,
        );
        if (
          candidate.kind !== "component-instance" ||
          candidate.parentLayerId === null
        ) {
          throw new LayoutResolutionError(
            "A responsive component placement requires a linked instance inside a frame.",
          );
        }

        const parent = this.getFrame(
          proposal.candidateDesign,
          candidate.parentLayerId,
        );
        if (parent.layout.kind !== "auto") {
          throw new LayoutResolutionError(
            "The indicated component destination does not use auto layout.",
          );
        }

        const geometry = this.resolveComposition(proposal.candidateDesign);
        const command = this.createCommand(
          proposal.candidateDesign,
          geometry,
        );
        return {
          design:
            command?.design ?? structuredClone(proposal.candidateDesign),
          geometry: geometry.geometry,
        };
      });

      return attempt.accepted
        ? { accepted: true, resolvedProposal: attempt.value }
        : { accepted: false, reason: attempt.reason };
    }

    const attempt = this.attempt(() => {
      const current = this.requireSnapshot();
      const originalFrame = this.getFrame(current, proposal.frameId);
      const resizeBase: FrameResizeBase = {
        frameId: proposal.frameId,
        size: { ...originalFrame.size },
      };
      const next = structuredClone(current);
      this.resizeFrame(next, proposal);
      const geometry = this.resolveComposition(next, resizeBase);
      const command = this.createCommand(next, geometry);
      return command;
    });

    return attempt.accepted
      ? { accepted: true, resolvedProposal: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  /** Resolves a caller-proposed responsive composition without mutating authored state. */
  resolveGestureCommand(
    proposal: ResponsiveLayoutGestureProposal,
  ): LayoutOperationResult {
    if (
      !isRecord(proposal) ||
      proposal.kind !== "responsive-layout-gesture" ||
      !isDesignCompositionSnapshot(proposal.baseDesign) ||
      !isDesignCompositionSnapshot(proposal.candidateDesign)
    ) {
      return {
        accepted: false,
        reason: "The responsive gesture proposal is incomplete.",
      };
    }

    const current = this.snapshot;

    if (current === undefined) {
      return {
        accepted: false,
        reason: "Responsive gestures require the current design snapshot.",
      };
    }

    if (JSON.stringify(proposal.baseDesign) !== JSON.stringify(current)) {
      return {
        accepted: false,
        reason: "The design changed before the responsive gesture completed.",
      };
    }

    const attempt = this.attempt(() => {
      const candidate = structuredClone(proposal.candidateDesign);
      const projection = this.resolveComposition(candidate);
      const design = this.applyResolvedGeometry(candidate, projection);

      if (JSON.stringify(design) === JSON.stringify(current)) {
        if (JSON.stringify(candidate) !== JSON.stringify(current)) {
          throw new LayoutResolutionError(
            "The responsive layout does not permit the proposed geometry change.",
          );
        }
        return undefined;
      }

      return {
        kind: "responsive-layout",
        design,
        resolvedGeometry: projection.geometry,
      } satisfies ResponsiveLayoutValidatedCommand;
    });

    return attempt.accepted
      ? {
          accepted: true,
          ...(attempt.value === undefined ? {} : { command: attempt.value }),
        }
      : { accepted: false, reason: attempt.reason };
  }

  /**
   * Resolves layout-dependent property edits before the caller commits them.
   */
  resolvePropertyCommand(
    command: ResponsiveLayoutPropertyProposal | ResponsiveLayoutPropertyCommand,
  ): LayoutOperationResult {
    if ("kind" in command) {
      if (command.kind === "layout-settings") {
        return this.resolveLayoutSettings(
          command.frameId,
          command.proposedSettings,
        );
      }

      if (command.kind === "flow-sizing") {
        return this.resolveFlowSizingChange(
          command.layerId,
          command.axis,
          command.sizing,
        );
      }

      return this.resolveConstraintChange(
        command.layerId,
        command.axis,
        command.constraint,
      );
    }

    const attempt = this.attempt(() => {
      if (!isDesignCompositionSnapshot(command.design)) {
        throw new LayoutResolutionError(
          "The proposed property edit does not contain a complete design.",
        );
      }

      const current = this.requireSnapshot();
      if (
        command.baseDesign !== undefined &&
        JSON.stringify(command.baseDesign) !== JSON.stringify(current)
      ) {
        throw new LayoutResolutionError(
          "The design changed before the property edit could be resolved.",
        );
      }

      const proposed = structuredClone(command.design);
      const projection = this.resolveComposition(proposed);
      return this.createCommand(proposed, projection);
    });

    return attempt.accepted
      ? {
          accepted: true,
          ...(attempt.value === undefined ? {} : { command: attempt.value }),
        }
      : { accepted: false, reason: attempt.reason };
  }

  resolveComponentInstanceOverrideLayout(
    proposedDesign: DesignCompositionSnapshot,
  ): Readonly<{
    accepted: boolean;
    design?: DesignCompositionSnapshot;
    resolvedGeometry?: Record<string, ResolvedLayerGeometry>;
    reason?: string;
  }> {
    const attempt = this.attempt(() => {
      if (!isDesignCompositionSnapshot(proposedDesign)) {
        throw new LayoutResolutionError(
          "The component override proposal does not contain a complete design.",
        );
      }

      const design = structuredClone(proposedDesign);
      const projection = this.resolveComposition(design);
      return {
        design: this.applyResolvedGeometry(design, projection),
        resolvedGeometry: projection.geometry,
      };
    });

    return attempt.accepted
      ? { accepted: true, ...attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  resolveConstraintChange(
    layerId: AuthoredDesignLayerIdentity,
    axis: "horizontal" | "vertical",
    constraint: HorizontalFrameConstraint | VerticalFrameConstraint,
  ): LayoutOperationResult {
    //
    const attempt = this.attempt(() => {
      if (
        (axis === "horizontal" && !isHorizontalConstraint(constraint)) ||
        (axis === "vertical" && !isVerticalConstraint(constraint))
      ) {
        throw new LayoutResolutionError(
          `The requested ${axis} constraint is not valid for that axis.`,
        );
      }

      const current = this.requireSnapshot();
      const next = structuredClone(current);
      const child = this.getLayer(next, layerId);
      const parentId = child.parentLayerId;

      if (parentId === null) {
        throw new LayoutResolutionError(
          "Responsive constraints require a parent frame.",
        );
      }

      const parent = this.getLayer(next, parentId);

      if (!isFrameLayer(parent)) {
        throw new LayoutResolutionError(
          "Responsive constraints require an immediate frame parent.",
        );
      }

      if (parent.layout.kind === "auto") {
        throw new LayoutResolutionError(
          "Flow-managed children use auto-layout sizing rather than frame constraints.",
        );
      }

      const existing = child.responsiveRules?.constraints;
      const constraints =
        axis === "horizontal"
          ? {
              horizontal: constraint as HorizontalFrameConstraint,
              vertical: existing?.vertical ?? "top",
            }
          : {
              horizontal: existing?.horizontal ?? "left",
              vertical: constraint as VerticalFrameConstraint,
            };

      this.replaceLayer(next, layerId, (layer) => ({
        ...layer,
        responsiveRules: {
          ...layer.responsiveRules,
          constraints,
        },
      }));

      const geometry = this.resolveComposition(next);
      return this.createCommand(next, geometry);
    });

    return attempt.accepted
      ? { accepted: true, ...(attempt.value === undefined ? {} : { command: attempt.value }) }
      : { accepted: false, reason: attempt.reason };
  }

  resolveFlowSizingChange(
    layerId: AuthoredDesignLayerIdentity,
    axis: "width" | "height",
    sizing: ChildSizingMode,
  ): LayoutOperationResult {
    const attempt = this.attempt(() => {
      if (sizing !== "fixed" && sizing !== "hug" && sizing !== "fill") {
        throw new LayoutResolutionError("The flow sizing mode is invalid.");
      }

      const current = this.requireSnapshot();
      const next = structuredClone(current);
      const child = this.getLayer(next, layerId);

      if (child.parentLayerId === null) {
        throw new LayoutResolutionError(
          "Flow sizing requires a child of an Auto layout frame.",
        );
      }

      const parent = this.getLayer(next, child.parentLayerId);

      if (!isFrameLayer(parent) || parent.layout.kind !== "auto") {
        throw new LayoutResolutionError(
          "Flow sizing applies only to children of Auto layout frames.",
        );
      }

      this.replaceLayer(next, layerId, (layer) => ({
        ...layer,
        responsiveRules: {
          ...layer.responsiveRules,
          flowSizing: {
            width:
              axis === "width"
                ? sizing
                : sizingModeForLayer(layer, "horizontal"),
            height:
              axis === "height"
                ? sizing
                : sizingModeForLayer(layer, "vertical"),
          },
        },
      }));

      const geometry = this.resolveComposition(next);
      return this.createCommand(next, geometry);
    });

    return attempt.accepted
      ? { accepted: true, ...(attempt.value === undefined ? {} : { command: attempt.value }) }
      : { accepted: false, reason: attempt.reason };
  }

  setAutoLayoutEnabled(
    frameId: AuthoredDesignLayerIdentity,
    enabled: boolean,
  ): LayoutOperationResult {
    //
    const current = this.requireSnapshot();
    const frame = this.getFrame(current, frameId);

    if (!enabled) {
      return this.disableAutoLayout(frameId);
    }

    const configuration =
      frame.layout.kind === "auto" ? frame.layout : defaultAutoLayout();

    return this.applyFrameLayout(frameId, configuration);
  }

  disableAutoLayout(
    frameId: AuthoredDesignLayerIdentity,
  ): LayoutOperationResult {
    //
    const attempt = this.attempt(() => {
      const current = this.requireSnapshot();
      const currentFrame = this.getFrame(current, frameId);

      if (currentFrame.layout.kind === "free") {
        return undefined;
      }

      const resolved = this.resolveComposition(current);
      const next = this.applyResolvedGeometry(
        structuredClone(current),
        resolved,
      );
      const frameAfterResolution = this.getFrame(next, frameId);

      this.replaceLayer(next, frameId, (layer) => {
        if (!isFrameLayer(layer)) {
          throw new LayoutResolutionError(
            "Only a frame can have auto layout disabled.",
          );
        }

        return { ...layer, layout: { kind: "free" } };
      });

      for (const child of this.childrenOf(next, frameId)) {
        this.replaceLayer(next, child.layerId, (layer) => ({
          ...layer,
          responsiveRules: {
            ...layer.responsiveRules,
            constraints: { horizontal: "left", vertical: "top" },
            flowSizing: { width: "fixed", height: "fixed" },
          },
        }));
      }

      const geometry = this.resolveComposition(next);
      const command = this.createCommand(next, geometry);

      if (command === undefined && frameAfterResolution.layout.kind === "free") {
        return undefined;
      }

      return command;
    });

    return attempt.accepted
      ? { accepted: true, ...(attempt.value === undefined ? {} : { command: attempt.value }) }
      : { accepted: false, reason: attempt.reason };
  }

  resolveLayoutSettings(
    frameId: AuthoredDesignLayerIdentity,
    proposedSettings: AutoLayoutSettingsProposal,
  ): LayoutOperationResult {
    //
    const attempt = this.attempt(() => {
      const current = this.requireSnapshot();
      const next = structuredClone(current);
      const frame = this.getFrame(next, frameId);
      const existing =
        frame.layout.kind === "auto" ? frame.layout : defaultAutoLayout();
      const configuration = this.mergeLayoutSettings(
        existing,
        proposedSettings,
      );

      this.replaceLayer(next, frameId, (layer) => {
        if (!isFrameLayer(layer)) {
          throw new LayoutResolutionError(
            "Auto layout settings require a frame.",
          );
        }

        return { ...layer, layout: configuration };
      });

      const geometry = this.resolveComposition(next);
      return this.createCommand(next, geometry);
    });

    return attempt.accepted
      ? { accepted: true, ...(attempt.value === undefined ? {} : { command: attempt.value }) }
      : { accepted: false, reason: attempt.reason };
  }

  resolveDropLayout(
    destination: {
      parentLayerId: AuthoredDesignLayerIdentity;
      insertionIndex: number;
    },
    draggedIds: AuthoredDesignLayerIdentity[],
  ): ResponsiveDropLayoutResult {
    const attempt = this.attempt(() => {
      const next = structuredClone(this.requireSnapshot());
      const destinationParent = this.getFrame(next, destination.parentLayerId);

      if (destinationParent.layout.kind !== "auto") {
        throw new LayoutResolutionError(
          "The indicated destination does not use auto layout.",
        );
      }

      if (
        !Number.isSafeInteger(destination.insertionIndex) ||
        destination.insertionIndex < 0
      ) {
        throw new LayoutResolutionError(
          "The indicated insertion index is invalid.",
        );
      }

      const uniqueDraggedIds = new Set(draggedIds);

      if (uniqueDraggedIds.size !== draggedIds.length) {
        throw new LayoutResolutionError(
          "A layer cannot appear more than once in a drop.",
        );
      }

      const dragged = draggedIds.map((id) => this.getLayer(next, id));
      const draggedSet = new Set(draggedIds);

      for (const layer of dragged) {
        if (layer.pageId !== destinationParent.pageId) {
          throw new LayoutResolutionError(
            "A layer cannot be dropped into a frame on another page.",
          );
        }

        if (layer.layerId === destination.parentLayerId) {
          throw new LayoutResolutionError(
            "A frame cannot be dropped into itself.",
          );
        }

        let ancestorId: AuthoredDesignLayerIdentity | null =
          destination.parentLayerId;

        while (ancestorId !== null) {
          if (draggedSet.has(ancestorId)) {
            throw new LayoutResolutionError(
              "A layer cannot be dropped into one of its descendants.",
            );
          }

          ancestorId = this.getLayer(next, ancestorId).parentLayerId;
        }
      }

      const destinationChildren = this.childrenOf(
        next,
        destination.parentLayerId,
      ).filter((layer) => !draggedSet.has(layer.layerId));

      if (destination.insertionIndex > destinationChildren.length) {
        throw new LayoutResolutionError(
          "The indicated insertion index is outside the destination.",
        );
      }

      const insertion = [
        ...destinationChildren.slice(0, destination.insertionIndex),
        ...dragged,
        ...destinationChildren.slice(destination.insertionIndex),
      ];

      const oldParents = new Set(
        dragged.map((layer) => layer.parentLayerId),
      );

      for (const layer of dragged) {
        this.replaceLayer(next, layer.layerId, (currentLayer) => ({
          ...currentLayer,
          parentLayerId: destination.parentLayerId,
        }));
      }

      for (const oldParentId of oldParents) {
        if (oldParentId !== null && oldParentId !== destination.parentLayerId) {
          this.reindexChildren(next, oldParentId);
        } else if (oldParentId === null) {
          this.reindexPageRoots(next, destinationParent.pageId);
        }
      }

      insertion.forEach((layer, siblingOrder) => {
        this.replaceLayer(next, layer.layerId, (currentLayer) => ({
          ...currentLayer,
          siblingOrder,
        }));
      });

      const geometry = this.resolveComposition(next);
      return geometry.geometry;
    });

    return attempt.accepted
      ? { accepted: true, geometry: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  resolveNudge(
    selection: AuthoredDesignLayerIdentity[],
    proposal: ResponsiveLayoutNudgeProposal,
  ): Readonly<{
    accepted: boolean;
    resolvedGeometry?: Record<string, ResolvedLayerGeometry>;
    command?: ResponsiveLayoutValidatedCommand;
    reason?: string;
  }> {
    const attempt = this.attempt(() => {
      const current = this.requireSnapshot();
      if (
        !isDesignCompositionSnapshot(proposal.baseDesign) ||
        !isDesignCompositionSnapshot(proposal.candidateDesign) ||
        JSON.stringify(proposal.baseDesign) !== JSON.stringify(current)
      ) {
        throw new LayoutResolutionError(
          "The nudge proposal is incomplete or based on a stale design.",
        );
      }

      if (selection.length === 0 || new Set(selection).size !== selection.length) {
        throw new LayoutResolutionError(
          "A responsive nudge requires distinct selected layers.",
        );
      }

      for (const layerId of selection) {
        const layer = this.getLayer(current, layerId);
        if (layer.locked) {
          throw new LayoutResolutionError(
            `Layer ${layer.name} is locked and cannot be nudged.`,
          );
        }

        if (layer.parentLayerId !== null) {
          const parent = this.getLayer(current, layer.parentLayerId);
          if (isFrameLayer(parent) && parent.layout.kind === "auto") {
            throw new LayoutResolutionError(
              `Layer ${layer.name} is flow-managed and cannot be nudged independently.`,
            );
          }
        }
      }

      const candidate = structuredClone(proposal.candidateDesign);
      for (const layerId of selection) {
        const proposedLayer = this.getLayer(candidate, layerId);
        if (proposedLayer.locked) {
          throw new LayoutResolutionError(
            `Layer ${proposedLayer.name} is locked and cannot be nudged.`,
          );
        }
      }

      const projection = this.resolveComposition(candidate);
      return {
        resolvedGeometry: projection.geometry,
        command: this.createCommand(candidate, projection),
      };
    });

    return attempt.accepted
      ? {
          accepted: true,
          resolvedGeometry: attempt.value.resolvedGeometry,
          ...(attempt.value.command === undefined
            ? {}
            : { command: attempt.value.command }),
        }
      : { accepted: false, reason: attempt.reason };
  }

  restoreAuthoredLayoutProjection(
    field: ResponsiveLayoutFieldIdentity,
  ): Readonly<{
    accepted: boolean;
    geometry?: Record<string, ResolvedLayerGeometry>;
    reason?: string;
  }> {
    const attempt = this.attempt(() => {
      const snapshot = this.requireSnapshot();
      const frame = this.getFrame(snapshot, field.frameId);
      if (frame.layout.kind !== "auto") {
        throw new LayoutResolutionError(
          "The authored layout field no longer belongs to an Auto layout frame.",
        );
      }

      return this.resolveComposition(snapshot).geometry;
    });

    return attempt.accepted
      ? { accepted: true, geometry: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  resolveScrubValue(
    field: ResponsiveLayoutFieldIdentity,
    value: number,
  ): Readonly<{
    accepted: boolean;
    resolvedGeometry?: Record<string, ResolvedLayerGeometry>;
    command?: ResponsiveLayoutValidatedCommand;
    reason?: string;
  }>;
  resolveScrubValue(
    field: "layer.width" | "layer.height",
    value: number,
    frameId: AuthoredDesignLayerIdentity,
  ): Readonly<{
    accepted: boolean;
    resolvedGeometry?: Record<string, ResolvedLayerGeometry>;
    command?: ResponsiveLayoutValidatedCommand;
    reason?: string;
  }>;
  resolveScrubValue(
    field: ResponsiveLayoutFieldIdentity | "layer.width" | "layer.height",
    value: number,
    frameId?: AuthoredDesignLayerIdentity,
  ): Readonly<{
    accepted: boolean;
    resolvedGeometry?: Record<string, ResolvedLayerGeometry>;
    command?: ResponsiveLayoutValidatedCommand;
    reason?: string;
  }> {
    if (!Number.isFinite(value) || value < 0) {
      return {
        accepted: false,
        reason: "A responsive layout value must be finite and nonnegative.",
      };
    }

    if (typeof field === "string") {
      if (frameId === undefined || value === 0) {
        return {
          accepted: false,
          reason: "A frame resize scrub requires a frame and positive dimension.",
        };
      }
      const resize = this.attempt(() => {
        const current = this.requireSnapshot();
        const frame = this.getFrame(current, frameId);
        const axis = field === "layer.width" ? "width" : "height";
        return this.resolvePlacementProposal({
          frameId,
          size: { ...frame.size, [axis]: value },
          fixedAxes: [axis],
        });
      });
      if (!resize.accepted) {
        return { accepted: false, reason: resize.reason };
      }
      const result = resize.value;
      return result.accepted
        ? {
            accepted: true,
            ...(result.resolvedProposal === undefined
              ? {}
              : {
                  command: result.resolvedProposal,
                  resolvedGeometry:
                    result.resolvedProposal.resolvedGeometry,
                }),
          }
        : { accepted: false, reason: result.reason };
    }

    const attempt = this.attempt(() => {
      const snapshot = this.requireSnapshot();
      const frame = this.getFrame(snapshot, field.frameId);
      if (frame.layout.kind !== "auto") {
        throw new LayoutResolutionError(
          "The numeric field no longer belongs to an Auto layout frame.",
        );
      }

      const settings: AutoLayoutSettingsProposal =
        field.setting === "gap"
          ? { gap: value }
          : {
              padding: {
                [field.setting.slice("padding.".length) as
                  | "top"
                  | "right"
                  | "bottom"
                  | "left"]: value,
              },
            };
      const result = this.resolveLayoutSettings(field.frameId, settings);
      if (!result.accepted) {
        throw new LayoutResolutionError(
          result.reason ?? "The responsive numeric value is invalid.",
        );
      }

      return result.command;
    });

    return attempt.accepted
      ? {
          accepted: true,
          ...(attempt.value === undefined
            ? {}
            : {
                command: attempt.value,
                resolvedGeometry: attempt.value.resolvedGeometry,
              }),
        }
      : { accepted: false, reason: attempt.reason };
  }

  resolveImagePlacement(
    destination: ResponsiveImagePlacementProposal,
  ): ResponsiveImagePlacementResult {
    const attempt = this.attempt(() => {
      validatePoint(destination.position, "Image placement");
      validateSize(destination.intrinsicSize, "Image source");
      if (
        destination.intrinsicSize.width === 0 ||
        destination.intrinsicSize.height === 0
      ) {
        throw new LayoutResolutionError(
          "The image source must have positive intrinsic dimensions.",
        );
      }

      const snapshot = this.requireSnapshot();
      const pageExists = snapshot.pages.some(
        (page) => page.pageId === destination.pageId,
      );

      if (!pageExists) {
        throw new LayoutResolutionError(
          "The indicated image placement page does not exist.",
        );
      }

      const parent =
        destination.parentLayerId === undefined
          ? null
          : this.getLayer(snapshot, destination.parentLayerId);
      if (parent !== null) {
        if (parent.pageId !== destination.pageId || parent.locked) {
          throw new LayoutResolutionError(
            "The indicated image placement parent is unavailable.",
          );
        }
        if (
          parent.kind !== "frame" &&
          parent.kind !== "component-definition" &&
          parent.kind !== "group"
        ) {
          throw new LayoutResolutionError(
            "The indicated image placement parent cannot contain an image.",
          );
        }
      }

      const siblings =
        parent === null
          ? this.rootsOfPage(snapshot, destination.pageId)
          : this.childrenOf(snapshot, parent.layerId);
      const autoLayoutParent =
        parent !== null &&
        isFrameLayer(parent) &&
        parent.layout.kind === "auto"
          ? parent
          : null;
      const insertionIndex =
        destination.insertionIndex ??
        (autoLayoutParent !== null
          ? this.inferFlowInsertionIndex(
              snapshot,
              autoLayoutParent,
              destination.position,
            )
          : siblings.length);
      if (
        !Number.isSafeInteger(insertionIndex) ||
        insertionIndex < 0 ||
        insertionIndex > siblings.length
      ) {
        throw new LayoutResolutionError(
          "The indicated image insertion index is invalid.",
        );
      }

      if (Object.prototype.hasOwnProperty.call(snapshot.layers, destination.layerId)) {
        throw new LayoutResolutionError(
          "The proposed image identity is already in use.",
        );
      }

      const next = structuredClone(snapshot);
      const nextSiblings = [
        ...siblings.slice(0, insertionIndex),
        ...siblings.slice(insertionIndex),
      ];
      const parentLayerId = destination.parentLayerId ?? null;
      const image: AuthoredImageLayer = {
        kind: "image",
        layerId: destination.layerId,
        pageId: destination.pageId,
        parentLayerId,
        siblingOrder: insertionIndex,
        name: destination.name,
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: {
          x: destination.position.x,
          y: destination.position.y,
          rotationDegrees: 0,
        },
        sourceId: destination.sourceId,
        size: destination.intrinsicSize,
        fitting: "cover",
        cropSourceOffset: { x: 0, y: 0 },
        stroke: null,
        shadow: null,
      };
      next.layers[image.layerId] = image;
      if (!next.imageSourceIds.includes(destination.sourceId)) {
        next.imageSourceIds.push(destination.sourceId);
      }
      const orderedSiblings = [
        ...nextSiblings.slice(0, insertionIndex),
        image,
        ...nextSiblings.slice(insertionIndex),
      ];
      orderedSiblings.forEach((layer, siblingOrder) => {
        this.replaceLayer(next, layer.layerId, (currentLayer) => ({
          ...currentLayer,
          siblingOrder,
        }));
      });

      const projection = this.resolveComposition(next);
      const command = this.createCommand(next, projection);
      if (command === undefined) {
        throw new LayoutResolutionError(
          "The proposed image placement did not produce a resolved design.",
        );
      }

      return {
        documentId: destination.documentId,
        pageId: destination.pageId,
        parentLayerId,
        position: destination.position,
        insertionIndex,
        layerId: destination.layerId,
        design: command.design,
        resolvedGeometry: command.resolvedGeometry,
      };
    });

    return attempt.accepted
      ? { accepted: true, placement: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  resolveImagePlacementInsertionIndex(destination: {
    pageId: AuthoredDesignPageIdentity;
    parentLayerId?: AuthoredDesignLayerIdentity;
    position: DesignPoint;
  }): Readonly<
    | { accepted: true; insertionIndex: number }
    | { accepted: false; reason: string }
  > {
    const attempt = this.attempt(() => {
      validatePoint(destination.position, "Image placement");
      const snapshot = this.requireSnapshot();
      if (!snapshot.pages.some((page) => page.pageId === destination.pageId)) {
        throw new LayoutResolutionError(
          "The indicated image placement page does not exist.",
        );
      }

      const parent =
        destination.parentLayerId === undefined
          ? null
          : this.getLayer(snapshot, destination.parentLayerId);
      if (
        parent !== null &&
        (parent.pageId !== destination.pageId ||
          parent.locked ||
          (parent.kind !== "frame" &&
            parent.kind !== "component-definition" &&
            parent.kind !== "group"))
      ) {
        throw new LayoutResolutionError(
          "The indicated image placement parent is unavailable.",
        );
      }

      const siblings =
        parent === null
          ? this.rootsOfPage(snapshot, destination.pageId)
          : this.childrenOf(snapshot, parent.layerId);
      if (
        parent !== null &&
        isFrameLayer(parent) &&
        parent.layout.kind === "auto"
      ) {
        return this.inferFlowInsertionIndex(
          snapshot,
          parent,
          destination.position,
        );
      }
      return siblings.length;
    });

    return attempt.accepted
      ? { accepted: true, insertionIndex: attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  resolvePreview(input: {
    snapshot?: DesignCompositionSnapshot;
    transientConfiguration?: ResponsiveLayoutTransientConfiguration;
  }): ResolvedLayoutProjection {
    const snapshot = input.snapshot ?? this.requireSnapshot();
    if (input.transientConfiguration === undefined) {
      return this.resolveComposition(snapshot);
    }

    const proposed = structuredClone(snapshot);
    switch (input.transientConfiguration.kind) {
      case "candidate-design":
        if (!isDesignCompositionSnapshot(input.transientConfiguration.design)) {
          throw new TypeError("The responsive preview design is incomplete.");
        }
        if (
          input.transientConfiguration.baseDesign !== undefined &&
          JSON.stringify(input.transientConfiguration.baseDesign) !==
            JSON.stringify(snapshot)
        ) {
          throw new LayoutResolutionError(
            "The responsive preview is based on a stale design.",
          );
        }
        return this.resolveComposition(input.transientConfiguration.design);
      case "frame-resize":
        this.resizeFrame(proposed, input.transientConfiguration);
        break;
      case "layout-settings": {
        const frame = this.getFrame(
          proposed,
          input.transientConfiguration.frameId,
        );
        const current =
          frame.layout.kind === "auto" ? frame.layout : defaultAutoLayout();
        const settings = this.mergeLayoutSettings(
          current,
          input.transientConfiguration.settings,
        );
        this.replaceLayer(proposed, frame.layerId, (layer) => {
          if (!isFrameLayer(layer)) {
            throw new LayoutResolutionError(
              "Auto layout previews require a frame.",
            );
          }
          return { ...layer, layout: settings };
        });
        break;
      }
    }

    return this.resolveComposition(proposed);
  }

  wrapSelectedSiblings(
    selection: AuthoredDesignLayerIdentity[],
  ): ResponsiveLayoutWrapResult {
    const attempt = this.attempt(() => {
      const original = this.requireSnapshot();
      const next = structuredClone(original);

      if (selection.length === 0 || new Set(selection).size !== selection.length) {
        throw new LayoutResolutionError(
          "Select one or more distinct sibling layers to wrap.",
        );
      }

      const selectedLayers = selection.map((id) => this.getLayer(next, id));
      const first = selectedLayers[0];

      if (first === undefined) {
        throw new LayoutResolutionError(
          "The selected layers are unavailable.",
        );
      }

      const sameSiblingSet = selectedLayers.every(
        (layer) =>
          layer.pageId === first.pageId &&
          layer.parentLayerId === first.parentLayerId,
      );

      if (!sameSiblingSet) {
        throw new LayoutResolutionError(
          "Only layers from the same page and parent can be wrapped.",
        );
      }

      if (
        selectedLayers.some(
          (layer) =>
            layer.locked ||
            layer.kind === "component-definition" ||
            layer.kind === "component-instance",
        )
      ) {
        throw new LayoutResolutionError(
          "The selection contains a locked or linked component layer.",
        );
      }

      const currentGeometry = this.resolveComposition(next);
      const siblings =
        first.parentLayerId === null
          ? this.rootsOfPage(next, first.pageId)
          : this.childrenOf(next, first.parentLayerId);
      const selectedSet = new Set(selection);
      const orderedSelection = siblings.filter((layer) =>
        selectedSet.has(layer.layerId),
      );

      if (orderedSelection.length !== selection.length) {
        throw new LayoutResolutionError(
          "The selected layers are not all present in their sibling hierarchy.",
        );
      }

      const insertionIndex = siblings.findIndex((layer) =>
        selectedSet.has(layer.layerId),
      );
      const selectedGeometry = orderedSelection.map((layer) => {
        const geometry = currentGeometry.geometry[layer.layerId];

        if (geometry === undefined) {
          throw new LayoutResolutionError(
            "A selected layer has no resolved geometry.",
          );
        }

        return { layer, geometry };
      });
      this.applyResolvedGeometry(next, currentGeometry, selectedSet);

      const minimumX = Math.min(
        ...selectedGeometry.map(({ geometry }) => geometry.x),
      );
      const minimumY = Math.min(
        ...selectedGeometry.map(({ geometry }) => geometry.y),
      );
      const maximumX = Math.max(
        ...selectedGeometry.map(
          ({ geometry }) => geometry.x + geometry.width,
        ),
      );
      const maximumY = Math.max(
        ...selectedGeometry.map(
          ({ geometry }) => geometry.y + geometry.height,
        ),
      );

      const wrapperId =
        crypto.randomUUID() as AuthoredDesignLayerIdentity;
      const wrapper: AuthoredFrameLayer = {
        kind: "frame",
        layerId: wrapperId,
        pageId: first.pageId,
        parentLayerId: first.parentLayerId,
        siblingOrder: insertionIndex,
        name: "Frame",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: {
          x: minimumX,
          y: minimumY,
          rotationDegrees: 0,
        },
        size: {
          width: Math.max(1, maximumX - minimumX),
          height: Math.max(1, maximumY - minimumY),
        },
        background: null,
        stroke: null,
        shadow: null,
        cornerRadius: 0,
        clipContent: false,
        layout: {
          ...defaultAutoLayout(),
          widthSizing: "hug",
          heightSizing: "hug",
        },
      };

      const remainingSiblings = siblings.filter(
        (layer) => !selectedSet.has(layer.layerId),
      );
      const nextSiblings = [
        ...remainingSiblings.slice(0, insertionIndex),
        wrapper,
        ...remainingSiblings.slice(insertionIndex),
      ];

      for (const [siblingOrder, sibling] of nextSiblings.entries()) {
        this.replaceLayer(next, sibling.layerId, (layer) => ({
          ...layer,
          siblingOrder,
        }));
      }

      next.layers[wrapperId] = wrapper;

      orderedSelection.forEach((layer, siblingOrder) => {
        const resolved = currentGeometry.geometry[layer.layerId];
        if (resolved === undefined) {
          throw new LayoutResolutionError(
            "A selected layer has no resolved geometry.",
          );
        }
        const intrinsic = this.measureLayer(
          original,
          layer.layerId,
          new Set(),
        );
        const layout =
          layer.kind === "frame" && layer.layout.kind === "auto"
            ? {
                ...layer.layout,
                ...(layer.layout.widthSizing === "hug" &&
                !sameNumber(intrinsic.width, resolved.width)
                  ? { widthSizing: "fixed" as const }
                  : {}),
                ...(layer.layout.heightSizing === "hug" &&
                !sameNumber(intrinsic.height, resolved.height)
                  ? { heightSizing: "fixed" as const }
                  : {}),
              }
            : undefined;

        this.replaceLayer(next, layer.layerId, (currentLayer) => ({
          ...currentLayer,
          parentLayerId: wrapperId,
          siblingOrder,
          responsiveRules: {
            ...currentLayer.responsiveRules,
            flowSizing: {
              ...currentLayer.responsiveRules?.flowSizing,
              width: "fixed",
              height: "fixed",
            },
          },
          ...(layout === undefined ? {} : { layout }),
          transform: {
            ...currentLayer.transform,
            x: resolved.x - minimumX,
            y: resolved.y - minimumY,
          },
        }));
      });

      const resolvedGeometry = this.resolveComposition(next);
      const command = this.createCommand(next, resolvedGeometry);
      const resolvedDesign = command?.design ?? next;
      const frame = this.getLayer(resolvedDesign, wrapperId);
      if (frame.kind !== "frame") {
        throw new LayoutResolutionError(
          "The resolved wrapper is not an authored frame.",
        );
      }
      const updatedLayers = Object.values(resolvedDesign.layers).filter(
        (layer) =>
          JSON.stringify(layer) !==
          JSON.stringify(original.layers[layer.layerId]),
      );

      return { frame, updatedLayers, command };
    });

    if (attempt.accepted) {
      return {
        accepted: true,
        frame: attempt.value.frame,
        updatedLayers: attempt.value.updatedLayers,
        ...(attempt.value.command === undefined
          ? {}
          : { command: attempt.value.command }),
      };
    }

    return {
      accepted: false,
      issue: {
        code: "responsive-layout-rejected",
        message: attempt.reason,
        correlationId: crypto.randomUUID(),
      },
    };
  }

  private applyFrameLayout(
    frameId: AuthoredDesignLayerIdentity,
    configuration: AutoLayoutFrameConfiguration,
  ): LayoutOperationResult {
    const attempt = this.attempt(() => {
      const next = structuredClone(this.requireSnapshot());
      this.replaceLayer(next, frameId, (layer) => {
        if (!isFrameLayer(layer)) {
          throw new LayoutResolutionError(
            "Auto layout settings require a frame.",
          );
        }

        return { ...layer, layout: configuration };
      });

      const geometry = this.resolveComposition(next);
      return this.createCommand(next, geometry);
    });

    return attempt.accepted
      ? { accepted: true, ...(attempt.value === undefined ? {} : { command: attempt.value }) }
      : { accepted: false, reason: attempt.reason };
  }

  private mergeLayoutSettings(
    current: AutoLayoutFrameConfiguration,
    proposed: AutoLayoutSettingsProposal,
  ): AutoLayoutFrameConfiguration {
    const allowedKeys = new Set([
      "direction",
      "padding",
      "gap",
      "mainAxisAlignment",
      "crossAxisAlignment",
      "widthSizing",
      "heightSizing",
    ]);

    for (const key of Object.keys(proposed)) {
      if (!allowedKeys.has(key)) {
        throw new LayoutResolutionError(
          `Unsupported auto-layout setting: ${key}.`,
        );
      }
    }

    const padding = {
      top: proposed.padding?.top ?? current.padding.top,
      right: proposed.padding?.right ?? current.padding.right,
      bottom: proposed.padding?.bottom ?? current.padding.bottom,
      left: proposed.padding?.left ?? current.padding.left,
    };

    const configuration: AutoLayoutFrameConfiguration = {
      kind: "auto",
      direction: proposed.direction ?? current.direction,
      padding,
      gap: proposed.gap ?? current.gap,
      mainAxisAlignment:
        proposed.mainAxisAlignment ?? current.mainAxisAlignment,
      crossAxisAlignment:
        proposed.crossAxisAlignment ?? current.crossAxisAlignment,
      widthSizing: proposed.widthSizing ?? current.widthSizing,
      heightSizing: proposed.heightSizing ?? current.heightSizing,
    };

    this.validateConfiguration(configuration);
    return configuration;
  }

  private validateConfiguration(
    configuration: AutoLayoutFrameConfiguration,
  ): void {
    if (
      configuration.direction !== "horizontal" &&
      configuration.direction !== "vertical"
    ) {
      throw new LayoutResolutionError(
        "Auto-layout direction is invalid.",
      );
    }

    if (
      configuration.mainAxisAlignment !== "start" &&
      configuration.mainAxisAlignment !== "center" &&
      configuration.mainAxisAlignment !== "end" &&
      configuration.mainAxisAlignment !== "space-between"
    ) {
      throw new LayoutResolutionError(
        "Auto-layout main-axis alignment is invalid.",
      );
    }

    if (
      configuration.crossAxisAlignment !== "start" &&
      configuration.crossAxisAlignment !== "center" &&
      configuration.crossAxisAlignment !== "end"
    ) {
      throw new LayoutResolutionError(
        "Auto-layout cross-axis alignment is invalid.",
      );
    }

    if (
      configuration.widthSizing !== "fixed" &&
      configuration.widthSizing !== "hug" &&
      configuration.widthSizing !== "fill"
    ) {
      throw new LayoutResolutionError(
        "Auto-layout width sizing is invalid.",
      );
    }

    if (
      configuration.heightSizing !== "fixed" &&
      configuration.heightSizing !== "hug" &&
      configuration.heightSizing !== "fill"
    ) {
      throw new LayoutResolutionError(
        "Auto-layout height sizing is invalid.",
      );
    }

    if (!isFiniteNonnegative(configuration.gap)) {
      throw new LayoutResolutionError(
        "Auto-layout gap must be finite and nonnegative.",
      );
    }

    for (const value of Object.values(configuration.padding)) {
      if (!isFiniteNonnegative(value)) {
        throw new LayoutResolutionError(
          "Auto-layout padding must be finite and nonnegative.",
        );
      }
    }
  }

  private resolveComposition(
    snapshot: DesignCompositionSnapshot,
    resizeBase?: FrameResizeBase,
  ): ResolvedLayoutProjection {
    const geometry: Record<string, ResolvedLayerGeometry> = {};
    const active = new Set<AuthoredDesignLayerIdentity>();
    const roots = Object.values(snapshot.layers)
      .filter((layer) => layer.parentLayerId === null)
      .sort(
        (left, right) =>
          left.pageId.localeCompare(right.pageId) ||
          left.siblingOrder - right.siblingOrder ||
          left.layerId.localeCompare(right.layerId),
      );

    for (const root of roots) {
      this.resolveLayer(snapshot, root.layerId, {}, geometry, active, resizeBase);
    }

    if (Object.keys(geometry).length !== Object.values(snapshot.layers).length) {
      throw new LayoutResolutionError(
        "The layer hierarchy contains an unreachable layer or a cycle.",
      );
    }

    return { geometry };
  }

  private resolveLayer(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    allocation: LayerAllocation,
    geometry: Record<string, ResolvedLayerGeometry>,
    active: Set<AuthoredDesignLayerIdentity>,
    resizeBase?: FrameResizeBase,
  ): LayerSize {
    const alreadyResolved = geometry[layerId];

    if (alreadyResolved !== undefined) {
      return {
        width: alreadyResolved.width,
        height: alreadyResolved.height,
      };
    }

    if (active.has(layerId)) {
      throw new LayoutResolutionError(
        "The layer hierarchy contains a dependency cycle.",
      );
    }

    active.add(layerId);
    const layer = this.getLayer(snapshot, layerId);

    if (isFrameLayer(layer) && layer.layout.kind === "auto") {
      const size = this.resolveAutoFrame(
        snapshot,
        layer,
        allocation,
        geometry,
        active,
        resizeBase,
      );
      active.delete(layerId);
      return size;
    }

    const intrinsic = this.measureLayer(snapshot, layerId, new Set());
    const width = allocation.width ?? intrinsic.width;
    const height = allocation.height ?? intrinsic.height;
    const x = allocation.x ?? layer.transform.x;
    const y = allocation.y ?? layer.transform.y;
    const size = { width, height };

    validateSize(size, `Layer ${layer.name}`);

    geometry[layerId] = { x, y, width, height };

    if (isFrameLayer(layer)) {
      this.resolveFreeFrameChildren(
        snapshot,
        layer,
        { width, height },
        geometry,
        active,
        resizeBase,
      );
    } else {
      for (const child of this.childrenOf(snapshot, layerId)) {
        this.resolveLayer(snapshot, child.layerId, {}, geometry, active, resizeBase);
      }
    }

    active.delete(layerId);
    return size;
  }

  private resolveAutoFrame(
    snapshot: DesignCompositionSnapshot,
    frame: AuthoredFrameLayer | AuthoredComponentDefinitionLayer,
    allocation: LayerAllocation,
    geometry: Record<string, ResolvedLayerGeometry>,
    active: Set<AuthoredDesignLayerIdentity>,
    resizeBase?: FrameResizeBase,
  ): LayerSize {
    const configuration = frame.layout;

    if (configuration.kind !== "auto") {
      throw new LayoutResolutionError(
        "An auto-layout resolver received a free-positioned frame.",
      );
    }

    this.validateConfiguration(configuration);

    const intrinsic = this.measureAutoFrame(
      snapshot,
      frame,
      new Set([frame.layerId]),
    );
    const width = allocation.width ?? intrinsic.width;
    const height = allocation.height ?? intrinsic.height;
    const x = allocation.x ?? frame.transform.x;
    const y = allocation.y ?? frame.transform.y;
    const frameSize = { width, height };

    validateSize(frameSize, `Frame ${frame.name}`);

    geometry[frame.layerId] = { x, y, width, height };

    const visibleChildren = this.childrenOf(snapshot, frame.layerId).filter(
      (child) => child.visible,
    );
    const hiddenChildren = this.childrenOf(snapshot, frame.layerId).filter(
      (child) => !child.visible,
    );

    const horizontal = configuration.direction === "horizontal";
    const mainAxis: FlowAxis = horizontal ? "horizontal" : "vertical";
    const crossAxis: FlowAxis = horizontal ? "vertical" : "horizontal";
    const mainInnerSize = horizontal
      ? width - configuration.padding.left - configuration.padding.right
      : height - configuration.padding.top - configuration.padding.bottom;
    const crossInnerSize = horizontal
      ? height - configuration.padding.top - configuration.padding.bottom
      : width - configuration.padding.left - configuration.padding.right;

    if (mainInnerSize < 0 || crossInnerSize < 0) {
      throw new LayoutResolutionError(
        `Frame ${frame.name} has padding larger than its available size.`,
      );
    }

    const measuredChildren = visibleChildren.map((child) => ({
      layer: child,
      size: this.measureLayer(snapshot, child.layerId, new Set()),
      mainMode: sizingModeForLayer(child, mainAxis),
      crossMode: sizingModeForLayer(child, crossAxis),
    }));

    const gapCount = Math.max(0, measuredChildren.length - 1);
    const fixedMainTotal = measuredChildren.reduce(
      (sum, child) =>
        sum + (child.mainMode === "fill" ? 0 : this.axisSize(child.size, mainAxis)),
      0,
    );
    const totalConfiguredGaps = gapCount * configuration.gap;
    const fillCount = measuredChildren.filter(
      (child) => child.mainMode === "fill",
    ).length;
    const remainingMain =
      mainInnerSize - fixedMainTotal - totalConfiguredGaps;

    let fillMainSize = 0;

    if (fillCount > 0) {
      fillMainSize = remainingMain / fillCount;

      if (!Number.isFinite(fillMainSize) || fillMainSize <= 0) {
        throw new LayoutResolutionError(
          `Frame ${frame.name} produces a nonpositive Fill child size.`,
        );
      }
    }

    const mainSizes = measuredChildren.map((child) =>
      child.mainMode === "fill"
        ? fillMainSize
        : this.axisSize(child.size, mainAxis),
    );
    const occupiedMain =
      mainSizes.reduce((sum, size) => sum + size, 0) +
      totalConfiguredGaps;
    const surplus = mainInnerSize - occupiedMain;
    let leadingMainOffset = 0;
    let effectiveGap = configuration.gap;

    if (fillCount === 0 && surplus > 0) {
      if (configuration.mainAxisAlignment === "center") {
        leadingMainOffset = surplus / 2;
      } else if (configuration.mainAxisAlignment === "end") {
        leadingMainOffset = surplus;
      } else if (
        configuration.mainAxisAlignment === "space-between" &&
        measuredChildren.length > 1
      ) {
        effectiveGap += surplus / (measuredChildren.length - 1);
      }
    }

    let mainCursor =
      (horizontal ? configuration.padding.left : configuration.padding.top) +
      leadingMainOffset;

    measuredChildren.forEach((child, index) => {
      const mainSize = mainSizes[index];

      if (mainSize === undefined) {
        throw new LayoutResolutionError(
          "A flow child has no resolved main-axis size.",
        );
      }

      const childCrossSize =
        child.crossMode === "fill"
          ? crossInnerSize
          : this.axisSize(child.size, crossAxis);

      if (!isFiniteNonnegative(childCrossSize)) {
        throw new LayoutResolutionError(
          "A flow child has an invalid cross-axis size.",
        );
      }

      let crossOffset = 0;

      if (child.crossMode !== "fill") {
        if (configuration.crossAxisAlignment === "center") {
          crossOffset = (crossInnerSize - childCrossSize) / 2;
        } else if (configuration.crossAxisAlignment === "end") {
          crossOffset = crossInnerSize - childCrossSize;
        }
      }

      const childWidth = horizontal ? mainSize : childCrossSize;
      const childHeight = horizontal ? childCrossSize : mainSize;
      const childX = horizontal
        ? mainCursor
        : configuration.padding.left + crossOffset;
      const childY = horizontal
        ? configuration.padding.top + crossOffset
        : mainCursor;

      this.resolveLayer(
        snapshot,
        child.layer.layerId,
        {
          width: childWidth,
          height: childHeight,
          x: childX,
          y: childY,
        },
        geometry,
        active,
        resizeBase,
      );

      mainCursor += mainSize + effectiveGap;
    });

    for (const child of hiddenChildren) {
      this.resolveLayer(snapshot, child.layerId, {}, geometry, active, resizeBase);
    }

    return frameSize;
  }

  private resolveFreeFrameChildren(
    snapshot: DesignCompositionSnapshot,
    frame: AuthoredFrameLayer | AuthoredComponentDefinitionLayer,
    targetSize: LayerSize,
    geometry: Record<string, ResolvedLayerGeometry>,
    active: Set<AuthoredDesignLayerIdentity>,
    resizeBase?: FrameResizeBase,
  ): void {
    const originalSize =
      resizeBase?.frameId === frame.layerId ? resizeBase.size : frame.size;
    const deltaWidth = targetSize.width - originalSize.width;
    const deltaHeight = targetSize.height - originalSize.height;

    for (const child of this.childrenOf(snapshot, frame.layerId)) {
      const oldSize = this.measureLayer(snapshot, child.layerId, new Set());
      const horizontal = axisConstraint(
        child.responsiveRules,
        "horizontal",
      );
      const vertical = axisConstraint(child.responsiveRules, "vertical");

      let childX = child.transform.x;
      let childY = child.transform.y;
      let childWidth = oldSize.width;
      let childHeight = oldSize.height;

      if (horizontal === "right") {
        childX += deltaWidth;
      } else if (horizontal === "center") {
        childX += deltaWidth / 2;
      } else if (horizontal === "stretch") {
        childWidth += deltaWidth;
      }

      if (vertical === "bottom") {
        childY += deltaHeight;
      } else if (vertical === "center") {
        childY += deltaHeight / 2;
      } else if (vertical === "stretch") {
        childHeight += deltaHeight;
      }

      if (childWidth < 0 || childHeight < 0) {
        throw new LayoutResolutionError(
          `Resizing frame ${frame.name} produces a negative child dimension.`,
        );
      }

      this.resolveLayer(
        snapshot,
        child.layerId,
        {
          width: childWidth,
          height: childHeight,
          x: childX,
          y: childY,
        },
        geometry,
        active,
        resizeBase,
      );
    }
  }

  private measureLayer(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    active: Set<AuthoredDesignLayerIdentity>,
  ): LayerSize {
    if (active.has(layerId)) {
      throw new LayoutResolutionError(
        "The responsive sizing dependencies contain a cycle.",
      );
    }

    active.add(layerId);
    const layer = this.getLayer(snapshot, layerId);
    let size: LayerSize;

    switch (layer.kind) {
      case "frame":
      case "component-definition":
        size =
          layer.layout.kind === "auto"
            ? this.measureAutoFrame(snapshot, layer, active)
            : { ...layer.size };
        break;
      case "rectangle":
      case "ellipse":
      case "polygon":
      case "image":
        size = { ...layer.size };
        break;
      case "line":
        size = {
          width: Math.abs(layer.end.x - layer.start.x),
          height: Math.abs(layer.end.y - layer.start.y),
        };
        break;
      case "text":
        size = this.measureText(layer, undefined).size;
        break;
      case "group":
        size = this.measureGroup(snapshot, layer, active);
        break;
      case "mask-group":
        size = this.measureMaskGroup(snapshot, layer, active);
        break;
      case "component-instance":
        size = this.measureComponentInstance(snapshot, layer, active);
        break;
      case "boolean":
      case "vector-path":
        try {
          const bounds = this.geometry.getEditableLayerBounds(
            snapshot,
            layer.layerId,
          );
          size = { width: bounds.width, height: bounds.height };
        } catch (error) {
          throw new LayoutResolutionError(
            error instanceof Error
              ? error.message
              : `Geometry bounds for ${layer.kind} layers could not be calculated.`,
          );
        }
        break;
    }

    active.delete(layerId);
    validateSize(size, `Layer ${layer.name}`);
    return size;
  }

  private measureAutoFrame(
    snapshot: DesignCompositionSnapshot,
    frame: AuthoredFrameLayer | AuthoredComponentDefinitionLayer,
    active: Set<AuthoredDesignLayerIdentity>,
  ): LayerSize {
    if (frame.layout.kind !== "auto") {
      return { ...frame.size };
    }

    const configuration = frame.layout;
    this.validateConfiguration(configuration);

    const children = this.childrenOf(snapshot, frame.layerId).filter(
      (child) => child.visible,
    );
    const measured = children.map((layer) => ({
      size: this.measureLayer(snapshot, layer.layerId, active),
      widthMode: sizingModeForLayer(layer, "horizontal"),
      heightMode: sizingModeForLayer(layer, "vertical"),
    }));

    const widthIsHug = configuration.widthSizing === "hug";
    const heightIsHug = configuration.heightSizing === "hug";

    if (
      (widthIsHug && measured.some((child) => child.widthMode === "fill")) ||
      (heightIsHug && measured.some((child) => child.heightMode === "fill"))
    ) {
      throw new LayoutResolutionError(
        `Frame ${frame.name} has a Hug/Fill sizing dependency cycle.`,
      );
    }

    const horizontal = configuration.direction === "horizontal";
    const gapTotal = Math.max(0, measured.length - 1) * configuration.gap;
    const contentWidth = horizontal
      ? measured.reduce((sum, child) => sum + child.size.width, 0) + gapTotal
      : measured.reduce(
          (maximum, child) => Math.max(maximum, child.size.width),
          0,
        );
    const contentHeight = horizontal
      ? measured.reduce(
          (maximum, child) => Math.max(maximum, child.size.height),
          0,
        )
      : measured.reduce((sum, child) => sum + child.size.height, 0) + gapTotal;

    const width =
      configuration.widthSizing === "hug"
        ? Math.max(
            1,
            contentWidth +
              configuration.padding.left +
              configuration.padding.right,
          )
        : frame.size.width;
    const height =
      configuration.heightSizing === "hug"
        ? Math.max(
            1,
            contentHeight +
              configuration.padding.top +
              configuration.padding.bottom,
          )
        : frame.size.height;

    const size = { width, height };
    validateSize(size, `Frame ${frame.name}`);
    return size;
  }

  private measureGroup(
    snapshot: DesignCompositionSnapshot,
    group: AuthoredGroupLayer,
    active: Set<AuthoredDesignLayerIdentity>,
  ): LayerSize {
    return this.measureBoundsOfLayers(
      snapshot,
      this.childrenOf(snapshot, group.layerId),
      active,
    );
  }

  private measureMaskGroup(
    snapshot: DesignCompositionSnapshot,
    mask: AuthoredMaskGroupLayer,
    active: Set<AuthoredDesignLayerIdentity>,
  ): LayerSize {
    const memberIds = [mask.boundaryLayerId, ...mask.contentLayerIds];
    const members = memberIds.map((id) => this.getLayer(snapshot, id));
    return this.measureBoundsOfLayers(snapshot, members, active);
  }

  private measureBoundsOfLayers(
    snapshot: DesignCompositionSnapshot,
    layers: AuthoredDesignLayerRecord[],
    active: Set<AuthoredDesignLayerIdentity>,
  ): LayerSize {
    const visibleLayers = layers.filter((layer) => layer.visible);

    if (visibleLayers.length === 0) {
      return { width: 0, height: 0 };
    }

    let minimumX = Number.POSITIVE_INFINITY;
    let minimumY = Number.POSITIVE_INFINITY;
    let maximumX = Number.NEGATIVE_INFINITY;
    let maximumY = Number.NEGATIVE_INFINITY;

    for (const layer of visibleLayers) {
      const size = this.measureLayer(snapshot, layer.layerId, active);
      minimumX = Math.min(minimumX, layer.transform.x);
      minimumY = Math.min(minimumY, layer.transform.y);
      maximumX = Math.max(maximumX, layer.transform.x + size.width);
      maximumY = Math.max(maximumY, layer.transform.y + size.height);
    }

    return {
      width: maximumX - minimumX,
      height: maximumY - minimumY,
    };
  }

  private measureComponentInstance(
    snapshot: DesignCompositionSnapshot,
    instance: AuthoredComponentInstanceLayer,
    active: Set<AuthoredDesignLayerIdentity>,
  ): LayerSize {
    let definitionId: AuthoredComponentDefinitionLayer["definitionId"] | undefined;
    if (instance.component.kind === "definition") {
      definitionId = instance.component.definitionId;
    } else {
      const { familyId, memberId } = instance.component;
      definitionId = Object.values(snapshot.variantFamilies).find(
        (family) => family.familyId === familyId,
      )?.definitionIdsByMemberId[memberId];
    }
    if (definitionId === undefined) {
      throw new LayoutResolutionError(
        "The component instance references an unavailable variant member.",
      );
    }

    const definition = Object.values(snapshot.componentDefinitions).find(
      (candidate) => candidate.definitionId === definitionId,
    );

    if (definition === undefined) {
      throw new LayoutResolutionError(
        "The component instance references a missing definition.",
      );
    }

    const effectiveSnapshot = this.applyInstanceLayoutOverrides(
      snapshot,
      instance,
      definition.rootLayerId,
    );
    return this.measureLayer(effectiveSnapshot, definition.rootLayerId, active);
  }

  private applyInstanceLayoutOverrides(
    snapshot: DesignCompositionSnapshot,
    instance: AuthoredComponentInstanceLayer,
    rootLayerId: AuthoredDesignLayerIdentity,
  ): DesignCompositionSnapshot {
    const effective = structuredClone(snapshot);
    const descendantIds = new Set<AuthoredDesignLayerIdentity>();
    const pending = [rootLayerId];

    while (pending.length > 0) {
      const layerId = pending.pop();
      if (layerId === undefined || descendantIds.has(layerId)) {
        continue;
      }
      descendantIds.add(layerId);
      for (const child of this.childrenOf(effective, layerId)) {
        pending.push(child.layerId);
      }
    }

    for (const override of instance.overrides) {
      const entry = Object.entries(effective.layers).find(
        ([, layer]) =>
          descendantIds.has(layer.layerId) &&
          layer.logicalDescendantId === override.descendantId,
      );
      if (entry === undefined) {
        throw new LayoutResolutionError(
          "A component override references a missing logical descendant.",
        );
      }

      const [key, layer] = entry;
      if (override.property === "visibility") {
        effective.layers[key] = { ...layer, visible: override.value };
      } else if (override.property === "text") {
        if (layer.kind !== "text") {
          throw new LayoutResolutionError(
            "A text override references a non-text descendant.",
          );
        }
        effective.layers[key] = { ...layer, text: override.value };
      }
    }

    return effective;
  }

  private measureText(
    layer: AuthoredTextLayer,
    assignedWidth: number | undefined,
  ) {
    if (assignedWidth === undefined) {
      return this.textLayoutRules.measureTextDraft(layer, layer.text);
    }

    const widthAssignedLayer: AuthoredTextLayer = {
      ...layer,
      widthMode: "fixed",
      fixedWidth: assignedWidth,
    };

    //
    return this.textLayoutRules.measureTextDraft(
      widthAssignedLayer,
      layer.text,
    );
  }

  private resolveFreeText(
    layer: AuthoredTextLayer,
    allocation: LayerAllocation,
  ): LayerSize {
    const textLayout = this.measureText(layer, allocation.width);

    if (
      allocation.height !== undefined &&
      allocation.height !== textLayout.size.height
    ) {
      throw new LayoutResolutionError(
        "Text cannot be assigned a height that differs from its measured content.",
      );
    }

    return textLayout.size;
  }

  private axisSize(size: LayerSize, axis: FlowAxis): number {
    return axis === "horizontal" ? size.width : size.height;
  }

  private getLayer(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
  ): AuthoredDesignLayerRecord {
    const matches = Object.values(snapshot.layers).filter(
      (layer) => layer.layerId === layerId,
    );

    if (matches.length !== 1) {
      throw new LayoutResolutionError(
        `Layer ${layerId} is missing or has a duplicate identity.`,
      );
    }

    const layer = matches[0];

    if (layer === undefined) {
      throw new LayoutResolutionError(
        `Layer ${layerId} is unavailable.`,
      );
    }

    return layer;
  }

  private getFrame(
    snapshot: DesignCompositionSnapshot,
    frameId: AuthoredDesignLayerIdentity,
  ): AuthoredFrameLayer | AuthoredComponentDefinitionLayer {
    const frame = this.getLayer(snapshot, frameId);

    if (!isFrameLayer(frame)) {
      throw new LayoutResolutionError(
        "The selected layer is not a frame.",
      );
    }

    return frame;
  }

  private resizeFrame(
    snapshot: DesignCompositionSnapshot,
    proposal: ResponsiveFrameResizeProposal,
  ): void {
    validateSize(proposal.size, "Responsive frame resize");
    const frame = this.getFrame(snapshot, proposal.frameId);
    const fixedAxes =
      proposal.fixedAxes ??
      [
        ...(proposal.size.width === frame.size.width ? [] : ["width" as const]),
        ...(proposal.size.height === frame.size.height
          ? []
          : ["height" as const]),
      ];
    const parent =
      frame.parentLayerId === null
        ? undefined
        : this.getLayer(snapshot, frame.parentLayerId);
    const isFlowChild =
      parent !== undefined &&
      isFrameLayer(parent) &&
      parent.layout.kind === "auto";

    this.replaceLayer(snapshot, proposal.frameId, (layer) => {
      if (!isFrameLayer(layer)) {
        throw new LayoutResolutionError(
          "Responsive frame resizing requires a frame.",
        );
      }

      const layout =
        layer.layout.kind === "auto"
          ? {
              ...layer.layout,
              ...(fixedAxes.includes("width")
                ? { widthSizing: "fixed" as const }
                : {}),
              ...(fixedAxes.includes("height")
                ? { heightSizing: "fixed" as const }
                : {}),
            }
          : layer.layout;
      const responsiveRules = isFlowChild
        ? {
            ...layer.responsiveRules,
            flowSizing: {
              width: fixedAxes.includes("width")
                ? "fixed"
                : sizingModeForLayer(layer, "horizontal"),
              height: fixedAxes.includes("height")
                ? "fixed"
                : sizingModeForLayer(layer, "vertical"),
            },
          }
        : layer.responsiveRules;
      return {
        ...layer,
        size: proposal.size,
        layout,
        ...(responsiveRules === undefined ? {} : { responsiveRules }),
      };
    });
  }

  private inferFlowInsertionIndex(
    snapshot: DesignCompositionSnapshot,
    parent: AuthoredFrameLayer | AuthoredComponentDefinitionLayer,
    position: DesignPoint,
  ): number {
    if (parent.layout.kind !== "auto") {
      return this.childrenOf(snapshot, parent.layerId).length;
    }

    const children = this.childrenOf(snapshot, parent.layerId);
    const geometry = this.resolveComposition(snapshot).geometry;
    const horizontal = parent.layout.direction === "horizontal";
    const insertionCoordinate = horizontal ? position.x : position.y;

    for (const [index, child] of children.entries()) {
      if (!child.visible) {
        continue;
      }
      const childGeometry = geometry[child.layerId];
      if (childGeometry === undefined) {
        continue;
      }
      const midpoint = horizontal
        ? childGeometry.x + childGeometry.width / 2
        : childGeometry.y + childGeometry.height / 2;
      if (insertionCoordinate < midpoint) {
        return index;
      }
    }

    return children.length;
  }

  private childrenOf(
    snapshot: DesignCompositionSnapshot,
    parentLayerId: AuthoredDesignLayerIdentity,
  ): AuthoredDesignLayerRecord[] {
    return Object.values(snapshot.layers)
      .filter((layer) => layer.parentLayerId === parentLayerId)
      .sort(
        (left, right) =>
          left.siblingOrder - right.siblingOrder ||
          left.layerId.localeCompare(right.layerId),
      );
  }

  private rootsOfPage(
    snapshot: DesignCompositionSnapshot,
    pageId: AuthoredDesignPageIdentity,
  ): AuthoredDesignLayerRecord[] {
    return Object.values(snapshot.layers)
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

  private replaceLayer(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    update: (
      layer: AuthoredDesignLayerRecord,
    ) => AuthoredDesignLayerRecord,
  ): void {
    const entries = Object.entries(snapshot.layers).filter(
      ([, layer]) => layer.layerId === layerId,
    );

    if (entries.length !== 1) {
      throw new LayoutResolutionError(
        `Layer ${layerId} is missing or has a duplicate identity.`,
      );
    }

    const entry = entries[0];

    if (entry === undefined) {
      throw new LayoutResolutionError(
        `Layer ${layerId} is unavailable.`,
      );
    }

    snapshot.layers[entry[0]] = update(entry[1]);
  }

  private reindexChildren(
    snapshot: DesignCompositionSnapshot,
    parentLayerId: AuthoredDesignLayerIdentity,
  ): void {
    this.childrenOf(snapshot, parentLayerId).forEach((layer, index) => {
      this.replaceLayer(snapshot, layer.layerId, (current) => ({
        ...current,
        siblingOrder: index,
      }));
    });
  }

  private reindexPageRoots(
    snapshot: DesignCompositionSnapshot,
    pageId: AuthoredDesignPageIdentity,
  ): void {
    this.rootsOfPage(snapshot, pageId).forEach((layer, index) => {
      this.replaceLayer(snapshot, layer.layerId, (current) => ({
        ...current,
        siblingOrder: index,
      }));
    });
  }

  private applyResolvedGeometry(
    snapshot: DesignCompositionSnapshot,
    projection: ResolvedLayoutProjection,
    layerIds?: ReadonlySet<AuthoredDesignLayerIdentity>,
  ): DesignCompositionSnapshot {
    for (const [key, layer] of Object.entries(snapshot.layers)) {
      if (layerIds !== undefined && !layerIds.has(layer.layerId)) {
        continue;
      }

      const resolved = projection.geometry[layer.layerId];

      if (resolved === undefined) {
        throw new LayoutResolutionError(
          `Layer ${layer.layerId} has no resolved geometry.`,
        );
      }

      const baseline =
        layer.kind === "frame" || layer.kind === "component-definition"
          ? layer.size
          : this.measureLayer(snapshot, layer.layerId, new Set());
      const transformChanged =
        !sameNumber(layer.transform.x, resolved.x) ||
        !sameNumber(layer.transform.y, resolved.y);
      const sizeChanged =
        !sameNumber(baseline.width, resolved.width) ||
        !sameNumber(baseline.height, resolved.height);

      if (!transformChanged && !sizeChanged) {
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
          snapshot.layers[key] = {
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
            sizeChanged && !sameNumber(baseline.width, resolved.width)
              ? {
                  ...layer,
                  widthMode: "fixed",
                  fixedWidth: resolved.width,
                }
              : layer;
          const measured = this.measureText(
            nextText,
            nextText.widthMode === "fixed"
              ? nextText.fixedWidth ?? undefined
              : undefined,
          );

          if (!sameNumber(measured.size.height, resolved.height)) {
            throw new LayoutResolutionError(
              "Resolved text geometry cannot be materialized without changing its measured height.",
            );
          }

          snapshot.layers[key] = {
            ...nextText,
            transform,
          };
          break;
        }
        case "line":
          if (sizeChanged) {
            snapshot.layers[key] = {
              ...layer,
              transform,
              start: {
                x: layer.start.x,
                y: layer.start.y,
              },
              end: {
                x:
                  layer.start.x +
                  (layer.end.x - layer.start.x) *
                    this.scaleFactor(
                      baseline.width,
                      resolved.width,
                    ),
                y:
                  layer.start.y +
                  (layer.end.y - layer.start.y) *
                    this.scaleFactor(
                      baseline.height,
                      resolved.height,
                    ),
              },
            };
          } else {
            snapshot.layers[key] = { ...layer, transform };
          }
          break;
        case "component-instance":
        case "group":
        case "mask-group":
          if (sizeChanged) {
            throw new LayoutResolutionError(
              `Resolved dimensions for ${layer.kind} cannot be materialized in its authored record.`,
            );
          }

          snapshot.layers[key] = { ...layer, transform };
          break;
        case "vector-path":
          if (sizeChanged) {
            const resized = this.geometry.resizeVectorPath(layer, {
              width: resolved.width,
              height: resolved.height,
            });
            if (resized.status === "failure") {
              throw new LayoutResolutionError(resized.reason);
            }

            snapshot.layers[key] = {
              ...resized.value,
              transform,
            };
            break;
          }

          snapshot.layers[key] = { ...layer, transform };
          break;
        case "boolean":
          if (sizeChanged) {
            throw new LayoutResolutionError(
              "Resolved Boolean dimensions cannot be materialized while preserving its retained operands.",
            );
          }

          snapshot.layers[key] = { ...layer, transform };
          break;
      }
    }

    return snapshot;
  }

  private scaleFactor(original: number, next: number): number {
    if (original === 0) {
      if (next === 0) {
        return 1;
      }

      throw new LayoutResolutionError(
        "A zero-sized layer cannot be scaled to a nonzero dimension.",
      );
    }

    return next / original;
  }

  private createCommand(
    snapshot: DesignCompositionSnapshot,
    projection: ResolvedLayoutProjection,
    baseDesign: DesignCompositionSnapshot = this.snapshot ?? snapshot,
  ): LayoutCommand | undefined {
    const design = this.applyResolvedGeometry(
      structuredClone(snapshot),
      projection,
    );

    if (JSON.stringify(design) === JSON.stringify(baseDesign)) {
      return undefined;
    }

    return {
      kind: "responsive-layout",
      design,
      resolvedGeometry: projection.geometry,
    };
  }

  private requireSnapshot(): DesignCompositionSnapshot {
    if (this.snapshot === undefined) {
      throw new TypeError(
        "Responsive layout operations require the current design snapshot.",
      );
    }

    return this.snapshot;
  }

  private attempt<T>(operation: () => T): LayoutAttempt<T> {
    try {
      return { accepted: true, value: operation() };
    } catch (error) {
      if (error instanceof LayoutResolutionError) {
        return { accepted: false, reason: error.message };
      }

      throw error;
    }
  }
}

//
