import { validLayerCompatibility } from "../scene/layer-compatibility-validation.js";
import { autoLayoutChildSizing, participatesInAutoLayout } from "./auto-layout-sizing.js";
import { freeze } from "immer";
import { validLogicalDimensions } from "../geometry/logical-dimensions.js";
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
import { getDesignIndex, type DesignIndex } from "../scene/design-index";
import { recordedSceneEdit } from "../scene/scene-edits";
import { hugCrossAxisSize } from "./hug-cross-axis-size.js";
import { constrainAxis } from "./frame-constraint.js";
import { autoLayoutLeadingOffset } from "./auto-layout-overflow.js";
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
  scaleContents?: boolean;
  scaleTextHeight?: boolean;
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

let lastValidationLog: { details: string; timestamp: number } | undefined;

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
    constraint === "stretch" ||
    constraint === "scale"
  );
}

function isVerticalConstraint(
  constraint: HorizontalFrameConstraint | VerticalFrameConstraint,
): constraint is VerticalFrameConstraint {
  return (
    constraint === "top" ||
    constraint === "bottom" ||
    constraint === "center" ||
    constraint === "stretch" ||
    constraint === "scale"
  );
}

function isFiniteNonnegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function validateSize(size: LayerSize, description: string): void {
  if (
    !validLogicalDimensions(size)
  ) {
    throw new LayoutResolutionError(
      `${description} must have finite, nonnegative dimensions.`,
    );
  }
}

function validateRectangularSize(size: LayerSize, description: string): void {
  validateSize(size, description);
  if (size.width < 1 || size.height < 1) {
    throw new LayoutResolutionError(`${description} must be at least 1 unit on each axis.`);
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

function sizingModeForLayer(layer: AuthoredDesignLayerRecord, axis: FlowAxis): ChildSizingMode {
  return autoLayoutChildSizing(layer, axis === "horizontal" ? "width" : "height");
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
  private resolveDepth = 0;
  private readIndexes = new WeakMap<DesignCompositionSnapshot, DesignIndex>();
  private indexFor(snapshot: DesignCompositionSnapshot): DesignIndex {
    if (this.resolveDepth === 0) return getDesignIndex(snapshot);
    let index = this.readIndexes.get(snapshot);
    if (index === undefined) { index = getDesignIndex(snapshot); this.readIndexes.set(snapshot, index); }
    return index;
  }

  private resolveIndependentEdit(base: DesignCompositionSnapshot, candidate: DesignCompositionSnapshot): LayoutOperationResult | undefined {
    if (!Object.isFrozen(base.layers) || !Object.isFrozen(candidate.layers) || base.pages !== candidate.pages ||
        base.componentDefinitions !== candidate.componentDefinitions || base.variantFamilies !== candidate.variantFamilies ||
        base.prototype !== candidate.prototype || base.imageSourceIds !== candidate.imageSourceIds) return undefined;
    const hints = recordedSceneEdit(candidate, base);
    if (hints === undefined) return undefined;
    const index = getDesignIndex(base); const geometry: Record<string, ResolvedLayerGeometry> = {};
    const fields = new Set(["name", "transform", "size", "opacityPercent", "appearance", "background", "stroke", "shadow", "cornerRadius", "cornerRadii", "pluginData", "pluginRelaunchData", "exportPresets"]);
    for (const id of hints) {
      const before = index.layers.get(id); const layer = candidate.layers[index.keys.get(id) ?? id];
      if (before === undefined || layer === undefined || !validLayerCompatibility(layer) || layer.kind !== before.kind ||
          Object.keys(layer).some((key) => !fields.has(key) && (layer as unknown as Record<string, unknown>)[key] !== (before as unknown as Record<string, unknown>)[key])) return undefined;
      let parent: AuthoredDesignLayerRecord | undefined = before;
      const metadataOnly = Object.keys(layer).every(key => ["name", "pluginData", "pluginRelaunchData", "exportPresets"].includes(key) ||
        (layer as unknown as Record<string, unknown>)[key] === (before as unknown as Record<string, unknown>)[key]);
      const visited = new Set<string>();
      while (parent !== undefined) {
        if (visited.has(parent.layerId) || parent.locked) return { accepted: false, reason: "Unlock the affected layers and their containers before editing." };
        if (!metadataOnly && parent.layerId !== id && isFrameLayer(parent) && parent.layout.kind === "auto") return undefined;
        visited.add(parent.layerId); parent = parent.parentLayerId === null ? undefined : index.layers.get(parent.parentLayerId);
      }
      if (![layer.transform.x, layer.transform.y, layer.transform.rotationDegrees, layer.opacityPercent].every(Number.isFinite) || layer.opacityPercent < 0 || layer.opacityPercent > 100) return { accepted: false, reason: "The proposed geometry contains an invalid value." };
      if ("size" in layer) {
        const size = layer.size;
        if (!validLogicalDimensions(size) || size.width < 1 || size.height < 1) return { accepted: false, reason: "Layer dimensions must be finite and at least 1 unit." };
        if (isFrameLayer(layer) && !(layer.kind === "frame" && layer.containerRole === "section") && "size" in before && (size.width !== before.size.width || size.height !== before.size.height)) return undefined;
        geometry[id] = { x: layer.transform.x, y: layer.transform.y, ...size };
      }
    }
    return { accepted: true, command: { kind: "responsive-layout", design: candidate, resolvedGeometry: geometry } };
  }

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
      return this.createLayoutEditCommand(next, proposal.frameId, resizeBase);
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

    if (proposal.baseDesign !== current && JSON.stringify(proposal.baseDesign) !== JSON.stringify(current)) {
      return {
        accepted: false,
        reason: "The design changed before the responsive gesture completed.",
      };
    }

    const local = this.resolveIndependentEdit(current, proposal.candidateDesign);
    if (local !== undefined) return local;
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
        command.baseDesign !== undefined && command.baseDesign !== current &&
        JSON.stringify(command.baseDesign) !== JSON.stringify(current)
      ) {
        throw new LayoutResolutionError(
          "The design changed before the property edit could be resolved.",
        );
      }

      const local = this.resolveIndependentEdit(current, command.design);
      if (local !== undefined) {
        if (!local.accepted) throw new LayoutResolutionError(local.reason ?? "The property edit is invalid.");
        return local.command;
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
    previousDesign?: DesignCompositionSnapshot,
  ): Readonly<{
    accepted: boolean;
    design?: DesignCompositionSnapshot;
    resolvedGeometry?: Record<string, ResolvedLayerGeometry>;
    reason?: string;
  }> {
    if (previousDesign !== undefined) {
      const local = this.resolveIndependentEdit(previousDesign, proposedDesign);
      if (local !== undefined) return local.accepted ? { accepted: true, design: proposedDesign, resolvedGeometry: local.command?.resolvedGeometry } : { accepted: false, reason: local.reason };
    }
    const index = getDesignIndex(proposedDesign);
    if (index.autoLayoutIds.length === 0 && ![...index.layers.values()].some((layer) => layer.kind === "component-instance" && layer.overrides.some((override) => override.property === "text" || override.property === "visibility"))) {
      return { accepted: true, design: proposedDesign };
    }
    const attempt = this.attempt(() => {
      if (!isDesignCompositionSnapshot(proposedDesign)) {
        throw new LayoutResolutionError(
          "The component override proposal does not contain a complete design.",
        );
      }

      const design = structuredClone(proposedDesign);
      const projection = this.resolveComposition(design);
      const previousGeometry = previousDesign === undefined
        ? undefined
        : this.resolveComposition(previousDesign).geometry;
      // Only materialize layout changes caused by this override. Imported geometry
      // elsewhere in the document may differ from measurements with local fonts.
      const changedLayers = previousGeometry === undefined ? undefined : new Set(
        Object.entries(projection.geometry)
          .filter(([id, next]) => {
            const previous = previousGeometry[id];
            return previous === undefined
              || !sameNumber(previous.x, next.x)
              || !sameNumber(previous.y, next.y)
              || !sameNumber(previous.width, next.width)
              || !sameNumber(previous.height, next.height);
          })
          .map(([id]) => id as AuthoredDesignLayerIdentity),
      );
      return {
        design: this.applyResolvedGeometry(design, projection, changedLayers),
        resolvedGeometry: projection.geometry,
      };
    });

    return attempt.accepted
      ? { accepted: true, ...attempt.value }
      : { accepted: false, reason: attempt.reason };
  }

  resolveComponentOccurrence(
    snapshot: DesignCompositionSnapshot,
    instance: AuthoredComponentInstanceLayer,
    rootLayerId: AuthoredDesignLayerIdentity,
  ): DesignCompositionSnapshot {
    if (instance.sizeOverride === undefined && !instance.overrides.some(
      (override) => override.property === "text" || override.property === "visibility",
    )) {
      return snapshot;
    }

    const overridden = this.applyInstanceLayoutOverrides(snapshot, instance, rootLayerId);
    const effective = overridden === snapshot ? { ...snapshot, layers: { ...snapshot.layers } } : overridden;
    const geometry: Record<string, ResolvedLayerGeometry> = {};
    this.resolveLayer(effective, rootLayerId, instance.sizeOverride ?? {}, geometry, new Set());
    const resolvedIds = new Set(
      Object.keys(geometry) as AuthoredDesignLayerIdentity[],
    );
    return this.applyResolvedGeometry(effective, { geometry }, resolvedIds);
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

      this.replaceLayer(next, layerId, (layer) => {
        const flowSizing = {
          width: axis === "width" ? sizing : autoLayoutChildSizing(layer, "width"),
          height: axis === "height" ? sizing : autoLayoutChildSizing(layer, "height"),
        };
        const sizedLayer = { ...layer, responsiveRules: { ...layer.responsiveRules, flowSizing } };
        if (isFrameLayer(sizedLayer) && sizedLayer.layout.kind === "auto") {
          return { ...sizedLayer, layout: { ...sizedLayer.layout, [`${axis}Sizing`]: sizing } };
        }
        if (layer.kind === "text" && sizedLayer.kind === "text" && axis === "width") {
          if (sizing === "hug") return { ...sizedLayer, widthMode: "auto", fixedWidth: null };
          if (sizing === "fixed") return { ...sizedLayer, widthMode: "fixed", fixedWidth: this.measureText(layer, undefined).size.width };
        }
        return sizedLayer;
      });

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
            constraints: {
              horizontal: layer.responsiveRules?.constraints?.horizontal === "scale" ? "scale" : "left",
              vertical: layer.responsiveRules?.constraints?.vertical === "scale" ? "scale" : "top",
            },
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

        const parent = layer.parentLayerId === null ? undefined : this.getLayer(next, layer.parentLayerId);
        if (!participatesInAutoLayout(parent) ||
          (proposedSettings.widthSizing === undefined && proposedSettings.heightSizing === undefined)) {
          return { ...layer, layout: configuration };
        }
        return { ...layer, layout: configuration, responsiveRules: {
          ...layer.responsiveRules,
          flowSizing: {
            width: proposedSettings.widthSizing ?? autoLayoutChildSizing(layer, "width"),
            height: proposedSettings.heightSizing ?? autoLayoutChildSizing(layer, "height"),
          },
        } };
      });

      return this.createLayoutEditCommand(next, frameId);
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

  resolveNodesPreview(snapshot: DesignCompositionSnapshot, layerIds: readonly AuthoredDesignLayerIdentity[], resizeBase?: FrameResizeBase): ResolvedLayoutProjection {
    if (this.resolveDepth === 0) this.readIndexes = new WeakMap();
    this.resolveDepth++;
    try {
      this.indexFor(snapshot); const geometry: Record<string, ResolvedLayerGeometry> = {}; const active = new Set<AuthoredDesignLayerIdentity>();
      for (const id of layerIds) this.resolveLayer(snapshot, id, {}, geometry, active, resizeBase);
      return { geometry };
    } finally { this.resolveDepth--; }
  }

  resolveInsertionCommand(candidate: DesignCompositionSnapshot, insertedRootIds: readonly AuthoredDesignLayerIdentity[]): LayoutOperationResult {
    const attempt = this.attempt(() => {
      const roots = new Set<AuthoredDesignLayerIdentity>();
      for (const id of insertedRootIds) { let layer = this.getLayer(candidate, id); while (layer.parentLayerId !== null) layer = this.getLayer(candidate, layer.parentLayerId); roots.add(layer.layerId); }
      const projection = this.resolveNodesPreview(candidate, [...roots]);
      const next = { ...candidate, layers: { ...candidate.layers } };
      const design = freeze(this.applyResolvedGeometry(next, projection, new Set(Object.keys(projection.geometry) as AuthoredDesignLayerIdentity[])), true);
      return { kind: "responsive-layout" as const, design, resolvedGeometry: projection.geometry };
    });
    return attempt.accepted ? { accepted: true, command: attempt.value } : { accepted: false, reason: attempt.reason };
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
      case "frame-resize": {
        const { frameId } = input.transientConfiguration;
        const { size } = this.getFrame(snapshot, frameId);
        this.resizeFrame(proposed, input.transientConfiguration);
        return this.resolveComposition(proposed, { frameId, size });
      }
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

      next.layers[wrapperId] = wrapper;
      for (const [siblingOrder, sibling] of nextSiblings.entries()) {
        this.replaceLayer(next, sibling.layerId, (layer) => ({
          ...layer,
          siblingOrder,
        }));
      }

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
        const flowSizing = {
          width: autoLayoutChildSizing(layer, "width") === "hug" && sameNumber(intrinsic.width, resolved.width)
            ? "hug" as const : "fixed" as const,
          height: autoLayoutChildSizing(layer, "height") === "hug" && sameNumber(intrinsic.height, resolved.height)
            ? "hug" as const : "fixed" as const,
        };
        const layout = isFrameLayer(layer) && layer.layout.kind === "auto"
          ? { ...layer.layout, widthSizing: flowSizing.width, heightSizing: flowSizing.height } : undefined;

        this.replaceLayer(next, layer.layerId, (currentLayer) => ({
          ...currentLayer,
          parentLayerId: wrapperId,
          siblingOrder,
          responsiveRules: { ...currentLayer.responsiveRules, flowSizing },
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

      return this.createLayoutEditCommand(next, frameId);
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
    if (this.resolveDepth === 0) this.readIndexes = new WeakMap();
    this.resolveDepth++;
    try {
    this.indexFor(snapshot);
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
    } finally { this.resolveDepth--; }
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

    const intrinsic = this.measureLayer(
      snapshot, layerId, new Set(), layer.kind === "text" ? allocation.width : undefined,
    );
    const authoredSize = allocation.scaleContents
      ? this.measureLayer(snapshot, layerId, new Set()) : undefined;
    const width = allocation.width ?? intrinsic.width;
    const height = layer.kind === "text" && !(allocation.scaleTextHeight && layer.fixedHeight !== undefined)
      ? intrinsic.height : allocation.height ?? intrinsic.height;
    const x = allocation.x ?? layer.transform.x;
    const y = allocation.y ?? layer.transform.y;
    const size = { width, height };

    if (isFrameLayer(layer) || (layer.kind === "component-instance" && allocation.scaleContents) ||
        layer.kind === "rectangle" || layer.kind === "ellipse" ||
        layer.kind === "polygon" || layer.kind === "image") {
      validateRectangularSize(size, `Layer ${layer.name}`);
    } else {
      validateSize(size, `Layer ${layer.name}`);
    }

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
      const scaleChildren = authoredSize !== undefined &&
        (layer.kind === "group" || layer.kind === "mask-group" || layer.kind === "boolean");
      const children = scaleChildren && layer.kind === "boolean"
        ? layer.operandLayerIds.map((id) => this.getLayer(snapshot, id))
        : this.childrenOf(snapshot, layerId);
      for (const child of children) {
        if (!scaleChildren) {
          this.resolveLayer(snapshot, child.layerId, {}, geometry, active, resizeBase);
          continue;
        }
        if (layer.kind !== "boolean" &&
            this.indexFor(snapshot).booleanByOperand.get(child.layerId)?.parentLayerId === layerId) continue;
        const childSize = this.measureLayer(snapshot, child.layerId, new Set());
        const horizontal = constrainAxis("scale", child.transform.x, childSize.width, authoredSize.width, width);
        const vertical = constrainAxis("scale", child.transform.y, childSize.height, authoredSize.height, height);
        this.resolveLayer(snapshot, child.layerId, {
          x: horizontal.position + (layer.kind === "boolean" ? x - layer.transform.x : 0),
          y: vertical.position + (layer.kind === "boolean" ? y - layer.transform.y : 0),
          width: horizontal.size === childSize.width ? undefined : horizontal.size,
          height: vertical.size,
          scaleContents: true,
          scaleTextHeight: vertical.size !== childSize.height,
        }, geometry, active, resizeBase);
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

    const measured = this.measureAutoFrame(
      snapshot, frame, new Set([frame.layerId]), allocation.width,
    );
    const width = measured.size.width;
    const height = allocation.height ?? measured.size.height;
    const x = allocation.x ?? frame.transform.x;
    const y = allocation.y ?? frame.transform.y;
    const frameSize = { width, height };

    validateRectangularSize(frameSize, `Frame ${frame.name}`);

    geometry[frame.layerId] = { x, y, width, height };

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

    const mainHasFill = measured.children.some(child => (horizontal ? child.widthMode : child.heightMode) === "fill");
    const crossHasFill = measured.children.some(child => (horizontal ? child.heightMode : child.widthMode) === "fill");
    if (mainInnerSize < 0 && mainHasFill || crossInnerSize < 0 && crossHasFill) {
      throw this.reportAutoLayoutValidation(
        `Frame ${frame.name} has padding larger than its available size.`,
        this.autoLayoutValidationDetails(snapshot, frame, frameSize, allocation, measured.size, geometry),
      );
    }

    const measuredChildren = measured.children.map((child) => ({
      ...child,
      mainMode: horizontal ? child.widthMode : child.heightMode,
      crossMode: horizontal ? child.heightMode : child.widthMode,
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
        throw this.reportAutoLayoutValidation(
          `Frame ${frame.name} produces a nonpositive Fill child size.`,
          this.autoLayoutValidationDetails(snapshot, frame, frameSize, allocation, measured.size, geometry),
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
    const leadingMainOffset = autoLayoutLeadingOffset(configuration.mainAxisAlignment, surplus, fillCount > 0);
    let effectiveGap = configuration.gap;

    if (fillCount === 0 && surplus > 0 && configuration.mainAxisAlignment === "space-between" && measuredChildren.length > 1) {
      effectiveGap += surplus / (measuredChildren.length - 1);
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
          width: child.layer.kind === "text" && child.layer.widthMode === "auto" && child.widthMode !== "fill"
            ? undefined : childWidth,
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
    for (const child of this.childrenOf(snapshot, frame.layerId)) {
      const booleanOwner = this.indexFor(snapshot).booleanByOperand.get(child.layerId);
      if (booleanOwner?.parentLayerId === frame.layerId &&
          ((axisConstraint(booleanOwner.responsiveRules, "horizontal") === "scale" && originalSize.width !== targetSize.width) ||
           (axisConstraint(booleanOwner.responsiveRules, "vertical") === "scale" && originalSize.height !== targetSize.height))) continue;
      const oldSize = this.measureLayer(snapshot, child.layerId, new Set());
      const horizontal = axisConstraint(
        child.responsiveRules,
        "horizontal",
      );
      const vertical = axisConstraint(child.responsiveRules, "vertical");

      const { position: childX, size: childWidth } = constrainAxis(
        horizontal, child.transform.x, oldSize.width, originalSize.width, targetSize.width,
      );
      const { position: childY, size: childHeight } = constrainAxis(
        vertical, child.transform.y, oldSize.height, originalSize.height, targetSize.height,
      );
      const scaleWidth = horizontal === "scale" && originalSize.width !== targetSize.width;
      const scaleHeight = vertical === "scale" && originalSize.height !== targetSize.height;

      if (childWidth < 0 || childHeight < 0) {
        throw new LayoutResolutionError(
          `Resizing frame ${frame.name} produces a negative child dimension.`,
        );
      }

      this.resolveLayer(
        snapshot,
        child.layerId,
        {
          width: child.kind === "text" && child.widthMode === "auto" && childWidth === oldSize.width
            ? undefined : childWidth,
          height: childHeight,
          x: childX,
          y: childY,
          scaleContents: scaleWidth || scaleHeight,
          scaleTextHeight: scaleHeight,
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
    assignedWidth?: number,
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
            ? this.measureAutoFrame(snapshot, layer, active, assignedWidth).size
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
        size = this.measureText(layer, assignedWidth).size;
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

  private reportAutoLayoutValidation(message: string, details: string): LayoutResolutionError {
    const timestamp = Date.now();
    if (lastValidationLog?.details !== details || timestamp - lastValidationLog.timestamp >= 1000) {
      console.warn(`[DesignFlow] ${message}\n${details}`);
      lastValidationLog = { details, timestamp };
    }
    return new LayoutResolutionError(message);
  }

  private autoLayoutValidationDetails(
    snapshot: DesignCompositionSnapshot,
    frame: AuthoredFrameLayer | AuthoredComponentDefinitionLayer,
    validatedSize: LayerSize,
    allocation: LayerAllocation,
    measuredSize: LayerSize,
    geometry: Record<string, ResolvedLayerGeometry>,
  ): string {
    const ancestors: string[] = [];
    const visited = new Set<string>();
    let layer: AuthoredDesignLayerRecord | undefined = frame;
    while (layer !== undefined) {
      if (visited.has(layer.layerId)) { ancestors.push(`[hierarchy cycle: ${layer.layerId}]`); break; }
      visited.add(layer.layerId);
      ancestors.push(`${JSON.stringify(layer.name)} (${layer.kind}, id=${layer.layerId})`);
      if (layer.parentLayerId === null) break;
      const parentId: AuthoredDesignLayerIdentity = layer.parentLayerId;
      layer = snapshot.layers[parentId];
      if (layer === undefined) ancestors.push(`[missing parent: ${parentId}]`);
    }
    const page = snapshot.pages.find(candidate => candidate.pageId === frame.pageId);
    const pageLabel = `Page ${JSON.stringify(page?.name ?? "[missing page]")} (id=${frame.pageId})`;
    const padding = frame.layout.kind === "auto" ? frame.layout.padding : { top: 0, right: 0, bottom: 0, left: 0 };
    const parentGeometry = frame.parentLayerId === null ? undefined : geometry[frame.parentLayerId];
    return [
      "Processor: ResponsiveLayoutProcessor.resolveAutoFrame (padding validation).",
      `Layer ID: ${frame.layerId}`,
      `Hierarchy: ${[pageLabel, ...ancestors.reverse()].join(" > ")}`,
      `Validated dimensions: width=${validatedSize.width}, height=${validatedSize.height}`,
      `Validated padding: top=${padding.top}, right=${padding.right}, bottom=${padding.bottom}, left=${padding.left}`,
      `Inner dimensions: width=${validatedSize.width - padding.left - padding.right}, height=${validatedSize.height - padding.top - padding.bottom}`,
      `Authored dimensions: width=${frame.size.width}, height=${frame.size.height}`,
      `Measured dimensions: width=${measuredSize.width}, height=${measuredSize.height}`,
      `Allocated dimensions: width=${allocation.width ?? "unset"}, height=${allocation.height ?? "unset"}`,
      `Dimension sources: width=measurement${allocation.width === undefined ? "" : " using allocated width"}, height=${allocation.height === undefined ? "measurement" : "allocation"}`,
      ...(frame.layout.kind === "auto" ? [`Sizing: direction=${frame.layout.direction}, width=${frame.layout.widthSizing}, height=${frame.layout.heightSizing}`] : []),
      ...(frame.responsiveRules?.flowSizing === undefined ? [] : [`Child sizing: width=${frame.responsiveRules.flowSizing.width}, height=${frame.responsiveRules.flowSizing.height}`]),
      ...(parentGeometry === undefined ? [] : [`Resolved parent dimensions: width=${parentGeometry.width}, height=${parentGeometry.height}`]),
    ].join("\n");
  }

  private measureAutoFrame(
    snapshot: DesignCompositionSnapshot,
    frame: AuthoredFrameLayer | AuthoredComponentDefinitionLayer,
    active: Set<AuthoredDesignLayerIdentity>,
    assignedWidth?: number,
  ) {
    if (frame.layout.kind !== "auto") {
      throw new LayoutResolutionError("Auto layout measurements require an auto-layout frame.");
    }

    const configuration = frame.layout;
    this.validateConfiguration(configuration);

    const children = this.childrenOf(snapshot, frame.layerId).filter(
      (child) => child.visible,
    );
    const measured = children.map((layer) => ({
      layer,
      size: this.measureLayer(snapshot, layer.layerId, active),
      widthMode: sizingModeForLayer(layer, "horizontal"),
      heightMode: sizingModeForLayer(layer, "vertical"),
    }));

    const parent = frame.parentLayerId === null ? undefined : this.indexFor(snapshot).layers.get(frame.parentLayerId);
    const inFlow = participatesInAutoLayout(parent);
    const widthIsHug = (inFlow ? autoLayoutChildSizing(frame, "width") : configuration.widthSizing) === "hug";
    const heightIsHug = (inFlow ? autoLayoutChildSizing(frame, "height") : configuration.heightSizing) === "hug";
    const horizontal = configuration.direction === "horizontal";

    if (
      (horizontal && widthIsHug && measured.some((child) => child.widthMode === "fill")) ||
      (!horizontal && heightIsHug && measured.some((child) => child.heightMode === "fill"))
    ) {
      throw new LayoutResolutionError(
        `Frame ${frame.name} has a Hug/Fill sizing dependency cycle on its main axis.`,
      );
    }

    const gapTotal = Math.max(0, measured.length - 1) * configuration.gap;
    const widthPadding = configuration.padding.left + configuration.padding.right;
    const heightPadding = configuration.padding.top + configuration.padding.bottom;
    const contentWidth = horizontal
      ? measured.reduce((sum, child) => sum + child.size.width, 0) + gapTotal
      : hugCrossAxisSize(
        measured.filter((child) => child.widthMode !== "fill").map((child) => child.size.width),
        measured.length, frame.size.width, widthPadding,
      );
    const width = assignedWidth ?? (
      widthIsHug
        ? Math.max(
            1,
            contentWidth + widthPadding,
          )
        : frame.size.width
    );
    const innerWidth = width - configuration.padding.left - configuration.padding.right;
    const fillChildren = measured.filter((child) => child.widthMode === "fill");
    if (fillChildren.length > 0) {
      const fixedWidth = measured.reduce((sum, child) =>
        sum + (child.widthMode === "fill" ? 0 : child.size.width), 0);
      const fillWidth = horizontal
        ? (innerWidth - fixedWidth - gapTotal) / fillChildren.length
        : innerWidth;
      if (fillWidth <= 0) {
        throw new LayoutResolutionError(`Frame ${frame.name} produces a nonpositive Fill child size.`);
      }
      for (const child of fillChildren) {
        if (fillWidth !== child.size.width &&
            (child.layer.kind === "text" || (isFrameLayer(child.layer) && child.layer.layout.kind === "auto"))) {
          child.size = this.measureLayer(snapshot, child.layer.layerId, active, fillWidth);
        }
      }
    }
    const contentHeight = horizontal
      ? hugCrossAxisSize(
        measured.filter((child) => child.heightMode !== "fill").map((child) => child.size.height),
        measured.length, frame.size.height, heightPadding,
      )
      : measured.reduce((sum, child) => sum + child.size.height, 0) + gapTotal;

    const height =
      heightIsHug
        ? Math.max(
            1,
            contentHeight + heightPadding,
          )
        : frame.size.height;

    const size = { width, height };
    validateSize(size, `Frame ${frame.name}`);
    return { size, children: measured };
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
      true,
    );
    const inherited = this.measureLayer(effectiveSnapshot, definition.rootLayerId, active, instance.sizeOverride?.width);
    return { ...inherited, ...instance.sizeOverride };
  }

  private applyInstanceLayoutOverrides(
    snapshot: DesignCompositionSnapshot,
    instance: AuthoredComponentInstanceLayer,
    rootLayerId: AuthoredDesignLayerIdentity,
    scopeOnly = false,
  ): DesignCompositionSnapshot {
    const layoutOverrides = instance.overrides.filter(
      (override) => override.property === "text" || override.property === "visibility",
    );
    if (layoutOverrides.length === 0) {
      return snapshot;
    }
    const descendantIds = new Set<AuthoredDesignLayerIdentity>();
    const pending = [rootLayerId];

    while (pending.length > 0) {
      const layerId = pending.pop();
      if (layerId === undefined || descendantIds.has(layerId)) {
        continue;
      }
      descendantIds.add(layerId);
      for (const child of this.childrenOf(snapshot, layerId)) {
        pending.push(child.layerId);
      }
    }

    const lookup = this.indexFor(snapshot);
    const logical = new Map<string, [string, AuthoredDesignLayerRecord]>();
    for (const id of descendantIds) { const key = lookup.keys.get(id) ?? id, layer = snapshot.layers[key]; if (layer.logicalDescendantId !== undefined && !logical.has(layer.logicalDescendantId)) logical.set(layer.logicalDescendantId, [key, layer]); }
    let layers: DesignCompositionSnapshot["layers"];
    if (scopeOnly) {
      const included = new Set(descendantIds); const pending = [...descendantIds];
      while (pending.length) {
        const id = pending.pop()!, layer = this.getLayer(snapshot, id);
        const add = (childId: AuthoredDesignLayerIdentity): void => { if (!included.has(childId)) { included.add(childId); pending.push(childId); } };
        for (const child of this.childrenOf(snapshot, id)) add(child.layerId);
        if (layer.kind === "component-instance") {
          const reference = layer.component, definitionId = reference.kind === "definition" ? reference.definitionId : snapshot.variantFamilies[reference.familyId]?.definitionIdsByMemberId[reference.memberId];
          const definition = definitionId === undefined ? undefined : snapshot.componentDefinitions[definitionId];
          if (definition === undefined) throw new LayoutResolutionError("A nested component definition is unavailable."); add(definition.rootLayerId);
        }
      }
      layers = Object.fromEntries([...included].map(id => { const key = lookup.keys.get(id) ?? id; return [key, snapshot.layers[key]]; }));
    } else layers = { ...snapshot.layers };
    const effective = { ...snapshot, layers };
    for (const override of layoutOverrides) {
      const entry = logical.get(override.descendantId);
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

  private axisSize(size: LayerSize, axis: FlowAxis): number {
    return axis === "horizontal" ? size.width : size.height;
  }

  private getLayer(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
  ): AuthoredDesignLayerRecord {
    const layer = snapshot.layers[layerId]?.layerId === layerId ? snapshot.layers[layerId]
      : this.indexFor(snapshot).layers.get(layerId);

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

    if (!isFrameLayer(frame) || (frame.kind === "frame" && frame.containerRole === "section")) {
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
    validateRectangularSize(proposal.size, "Responsive frame resize");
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
    return [...this.indexFor(snapshot).children.get(parentLayerId) ?? []].map((layer) => this.getLayer(snapshot, layer.layerId));
  }

  private rootsOfPage(
    snapshot: DesignCompositionSnapshot,
    pageId: AuthoredDesignPageIdentity,
  ): AuthoredDesignLayerRecord[] {
    return [...this.indexFor(snapshot).roots.get(pageId) ?? []].map((layer) => this.getLayer(snapshot, layer.layerId));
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
    if (this.resolveDepth === 0) this.readIndexes = new WeakMap();
    this.resolveDepth++;
    try {
    // Derived layers have no editable size. Capture their baseline before
    // materializing any children or referenced definitions.
    const derivedBaselines = new Map<AuthoredDesignLayerIdentity, LayerSize>();
    for (const layer of Object.values(snapshot.layers)) {
      if ((layerIds === undefined || layerIds.has(layer.layerId)) &&
          (layer.kind === "group" || layer.kind === "mask-group" || layer.kind === "component-instance")) {
        derivedBaselines.set(layer.layerId, this.measureLayer(snapshot, layer.layerId, new Set()));
      }
    }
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
          : derivedBaselines.get(layer.layerId) ?? this.measureLayer(snapshot, layer.layerId, new Set());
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
          let nextText: AuthoredTextLayer =
            sizeChanged && !sameNumber(baseline.width, resolved.width)
              ? {
                  ...layer,
                  widthMode: "fixed",
                  fixedWidth: resolved.width,
                }
              : layer;
          if (layer.fixedHeight !== undefined && resolved.height !== layer.fixedHeight) {
            nextText = { ...nextText, fixedHeight: resolved.height };
          }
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
        case "group":
          if (layer.responsiveRules?.flowSizing?.width === "fill" || layer.responsiveRules?.flowSizing?.height === "fill") {
            throw new LayoutResolutionError("Groups use their children's bounds; Fill sizing is unsupported.");
          }
          // Derived extents are recomputed from the resolved children;
          // materialize only this group's actual parent-relative position.
          if (transformChanged) snapshot.layers[key] = { ...layer, transform };
          break;

        case "component-instance":
          snapshot.layers[key] = {
            ...layer,
            transform,
            ...(sizeChanged ? { sizeOverride: {
              ...layer.sizeOverride,
              ...(baseline.width === resolved.width ? {} : { width: resolved.width }),
              ...(baseline.height === resolved.height ? {} : { height: resolved.height }),
            } } : {}),
          };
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
        case "mask-group":
          if (transformChanged) snapshot.layers[key] = { ...layer, transform };
          break;
        case "boolean":
          // Boolean result geometry already includes its operands' transforms.
          break;
      }
    }

    return snapshot;
    } finally { this.resolveDepth--; }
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

  private createLayoutEditCommand(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    resizeBase?: FrameResizeBase,
  ): LayoutCommand | undefined {
    const layer = this.getLayer(snapshot, layerId);
    const ancestors: AuthoredDesignLayerRecord[] = [];
    const visited = new Set<AuthoredDesignLayerIdentity>([layerId]);
    let parentId = layer.parentLayerId;
    while (parentId !== null) {
      if (visited.has(parentId)) throw new LayoutResolutionError("The layout hierarchy contains a cycle.");
      visited.add(parentId);
      const parent = this.getLayer(snapshot, parentId);
      ancestors.push(parent);
      parentId = parent.parentLayerId;
    }
    // Main-component edits can affect instances in other document roots.
    if (layer.kind === "component-definition" || ancestors.some(parent => parent.kind === "component-definition"))
      return this.createCommand(snapshot, this.resolveComposition(snapshot, resizeBase));
    let root: AuthoredDesignLayerRecord = layer;
    for (const parent of ancestors) {
      if (isFrameLayer(parent) && parent.layout.kind === "free") break;
      if (isFrameLayer(parent) && parent.layout.kind === "auto") root = parent;
    }
    const projection = this.resolveNodesPreview(snapshot, [root.layerId], resizeBase);
    const resolvedIds = new Set(Object.keys(projection.geometry) as AuthoredDesignLayerIdentity[]);
    return this.createCommand(snapshot, projection, this.snapshot ?? snapshot, resolvedIds);
  }

  private createCommand(
    snapshot: DesignCompositionSnapshot,
    projection: ResolvedLayoutProjection,
    baseDesign: DesignCompositionSnapshot = this.snapshot ?? snapshot,
    resolvedIds?: ReadonlySet<AuthoredDesignLayerIdentity>,
  ): LayoutCommand | undefined {
    const design = this.applyResolvedGeometry(
      structuredClone(snapshot),
      projection,
      resolvedIds,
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
