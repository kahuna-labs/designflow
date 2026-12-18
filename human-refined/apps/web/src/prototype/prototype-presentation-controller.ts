import { FeedbackAlert } from "../components/FeedbackAlert";
import { isCanvasScreen } from "../../../../packages/design-core/scene/canvas-sections";
import * as React from "react";
import type {
  AuthoredComponentInstanceLayer,
  AuthoredDesignLayerRecord,
  AuthoredEllipseLayer,
  AuthoredFrameLayer,
  AuthoredImageLayer,
  AuthoredRectangleLayer,
  AuthoredTextLayer,
} from "../models/authored-design";
import type {
  AuthoredDesignLayerIdentity,
  ComponentDefinitionIdentity,
  ComponentVariantMemberIdentity,
  DesignPoint,
  DesignRect,
  DesignSize,
  ImageSourceIdentity,
  LayerFill,
  PrototypeAction,
  PrototypeAnimation,
  ShapeAppearance,
  SrgbColor,
  VectorSubpath,
} from "../models/design-primitives";
import type {
  BrowserEditorContinuityProjection,
  PrototypePlaybackRuntimeProjection,
} from "../models/runtime-projections";
import type {
  ComponentDefinitionRecord,
  ComponentVariantFamilyRecord,
  DesignCompositionSnapshot,
} from "../models/design-composition";
import {
  groupChildrenByParent,
  overlayOrigin,
  presentationFrameBounds as boundsForFrame,
  PrototypePresentationAuthoredScreen,
} from "./PrototypePresentationAuthoredScreen";
import { ResponsiveLayoutProcessor } from "../../../../packages/design-core/layout/responsive-layout-processor";
import { ReusableComponentProcessor } from "../editor/components/reusable-component-processor";
import { PaperJsGeometryAdapter } from "../../../../packages/renderer/geometry/paper-js-geometry-adapter";
import { SharedTextLayoutRules } from "../../../../packages/design-core/text/shared-text-layout-rules";

interface ImageSourceAsset {
  href: string;
  width: number;
  height: number;
}

interface PrototypePresentationControllerProps {
  imageSourceAssets?: ReadonlyMap<ImageSourceIdentity, ImageSourceAsset>;
  onClose?: () => void;
}

interface OverlayPresentationSettings {
  position:
    | { kind: "centered" }
    | { kind: "explicit"; x: number; y: number };
  dimmingPercent: number;
  closeOnOutsideClick: boolean;
}

type PresentationTransitionKind = "navigate" | "open-overlay" | "close-overlay";
const PRESENTATION_TOOLBAR_HEIGHT = 52;

interface AffineTransform {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

interface HitResult {
  layerId: AuthoredDesignLayerIdentity;
  interactionAncestors: AuthoredDesignLayerIdentity[];
  componentInstanceId: AuthoredDesignLayerIdentity | null;
}

export type SmartAnimateInterpolatedProperties =
  | ({ kind: "rectangle" } & Pick<
      AuthoredRectangleLayer,
      "transform" | "opacityPercent" | "size" | "appearance"
    >)
  | ({ kind: "ellipse" } & Pick<
      AuthoredEllipseLayer,
      "transform" | "opacityPercent" | "size" | "appearance"
    >)
  | ({ kind: "image" } & Pick<
      AuthoredImageLayer,
      "transform" | "opacityPercent" | "size"
    >);

export interface SmartAnimateInterpolationContract {
  matchedPairs: Array<{
    sourceLayerId: AuthoredDesignLayerIdentity;
    destinationLayerId: AuthoredDesignLayerIdentity;
    interpolatedProperties: SmartAnimateInterpolatedProperties;
  }>;
  unmatchedSourceLayerIds: AuthoredDesignLayerIdentity[];
  unmatchedDestinationLayerIds: AuthoredDesignLayerIdentity[];
  limitation: string | null;
}

export type ResolvedTransitionFrame =
  | {
      kind: "native";
      animation: PrototypeAnimation;
      progress: number;
    }
  | {
      kind: "endpoint";
      snapshot: DesignCompositionSnapshot;
      frameId: AuthoredDesignLayerIdentity;
      view: PrototypePlaybackRuntimeProjection["view"];
    }
  | {
      kind: "smart-animate";
      snapshot: DesignCompositionSnapshot;
      frameId: AuthoredDesignLayerIdentity;
      view: PrototypePlaybackRuntimeProjection["view"];
      interpolation: SmartAnimateInterpolationContract;
      backgroundBlend: { outgoing: AuthoredFrameLayer; progress: number };
    }
  | {
      kind: "dissolve";
      message: string;
    };

interface ControllerState {
  active: boolean;
  presentationSnapshot: DesignCompositionSnapshot | null;
  startFrameId: AuthoredDesignLayerIdentity | null;
  runtime: PrototypePlaybackRuntimeProjection | null;
  overlaySettings: OverlayPresentationSettings | null;
  transitionOverlaySettings: OverlayPresentationSettings | null;
  transitionKind: PresentationTransitionKind | null;
  transitionResolution: ResolvedTransitionFrame | null;
  cursorInteractive: boolean;
  feedback: string | null;
}

interface PendingPresentation {
  snapshot: DesignCompositionSnapshot;
  startFrameId: AuthoredDesignLayerIdentity;
}

function multiplyTransforms(
  parent: AffineTransform,
  child: AffineTransform,
): AffineTransform {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    e: parent.a * child.e + parent.c * child.f + parent.e,
    f: parent.b * child.e + parent.d * child.f + parent.f,
  };
}

function translationTransform(x: number, y: number): AffineTransform {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

function rotationTransform(rotationDegrees: number): AffineTransform {
  const radians = (rotationDegrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);

  return {
    a: cosine,
    b: sine,
    c: -sine,
    d: cosine,
    e: 0,
    f: 0,
  };
}

function inverseTransformPoint(
  transform: AffineTransform,
  point: DesignPoint,
): DesignPoint {
  const determinant = transform.a * transform.d - transform.b * transform.c;
  const x = point.x - transform.e;
  const y = point.y - transform.f;

  return {
    x: (transform.d * x - transform.c * y) / determinant,
    y: (-transform.b * x + transform.a * y) / determinant,
  };
}

function layerTransform(layer: AuthoredDesignLayerRecord): AffineTransform {
  return multiplyTransforms(
    translationTransform(layer.transform.x, layer.transform.y),
    rotationTransform(layer.transform.rotationDegrees),
  );
}

function fittedView(
  bounds: DesignRect,
  viewport: DesignSize,
): PrototypePlaybackRuntimeProjection["view"] {
  const scale = Math.min(
    viewport.width / bounds.width,
    viewport.height / bounds.height,
  );

  return {
    scale,
    scrollX: bounds.x + bounds.width / 2 - viewport.width / (2 * scale),
    scrollY: bounds.y + bounds.height / 2 - viewport.height / (2 * scale),
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function interpolateNumber(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

function interpolateColor(
  from: SrgbColor,
  to: SrgbColor,
  progress: number,
): SrgbColor {
  return {
    red: interpolateNumber(from.red, to.red, progress),
    green: interpolateNumber(from.green, to.green, progress),
    blue: interpolateNumber(from.blue, to.blue, progress),
    alpha: interpolateNumber(from.alpha, to.alpha, progress),
  };
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function pointDistanceToSegment(
  point: DesignPoint,
  start: DesignPoint,
  end: DesignPoint,
): number {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;

  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const projection = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * deltaX + (point.y - start.y) * deltaY) /
        lengthSquared,
    ),
  );
  const closestX = start.x + projection * deltaX;
  const closestY = start.y + projection * deltaY;

  return Math.hypot(point.x - closestX, point.y - closestY);
}

function pointInPolygon(point: DesignPoint, polygon: DesignPoint[]): boolean {
  let inside = false;

  for (
    let current = 0, previous = polygon.length - 1;
    current < polygon.length;
    previous = current, current += 1
  ) {
    const currentPoint = polygon[current];
    const previousPoint = polygon[previous];
    const crosses =
      currentPoint.y > point.y !== previousPoint.y > point.y &&
      point.x <
        ((previousPoint.x - currentPoint.x) *
          (point.y - currentPoint.y)) /
          (previousPoint.y - currentPoint.y) +
          currentPoint.x;

    if (crosses) {
      inside = !inside;
    }
  }

  return inside;
}

function polygonPoints(
  size: DesignSize,
  sides: number,
): DesignPoint[] {
  return Array.from({ length: sides }, (_, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / sides;

    return {
      x: size.width / 2 + (size.width / 2) * Math.cos(angle),
      y: size.height / 2 + (size.height / 2) * Math.sin(angle),
    };
  });
}

function flattenSubpath(subpath: VectorSubpath): DesignPoint[] {
  if (subpath.anchors.length === 0) {
    return [];
  }

  const points: DesignPoint[] = [subpath.anchors[0].point];
  const segmentCount = subpath.closed
    ? subpath.anchors.length
    : subpath.anchors.length - 1;

  for (let index = 0; index < segmentCount; index += 1) {
    const start = subpath.anchors[index];
    const end = subpath.anchors[(index + 1) % subpath.anchors.length];
    const control1 = {
      x: start.point.x + (start.outgoingHandle?.x ?? 0),
      y: start.point.y + (start.outgoingHandle?.y ?? 0),
    };
    const control2 = {
      x: end.point.x + (end.incomingHandle?.x ?? 0),
      y: end.point.y + (end.incomingHandle?.y ?? 0),
    };

    for (let step = 1; step <= 16; step += 1) {
      const t = step / 16;
      const inverse = 1 - t;
      const inverseSquared = inverse * inverse;
      const tSquared = t * t;

      points.push({
        x:
          inverseSquared * inverse * start.point.x +
          3 * inverseSquared * t * control1.x +
          3 * inverse * tSquared * control2.x +
          tSquared * t * end.point.x,
        y:
          inverseSquared * inverse * start.point.y +
          3 * inverseSquared * t * control1.y +
          3 * inverse * tSquared * control2.y +
          tSquared * t * end.point.y,
      });
    }
  }

  return points;
}

const sharedTextLayoutRules = new SharedTextLayoutRules();

function textBounds(layer: AuthoredTextLayer): DesignSize {
  return sharedTextLayoutRules.measureTextDraft(layer, layer.text).size;
}

function containsRoundedRectangle(
  point: DesignPoint,
  size: DesignSize,
  cornerRadius: number | undefined,
): boolean {
  if (
    point.x < 0 ||
    point.y < 0 ||
    point.x > size.width ||
    point.y > size.height
  ) {
    return false;
  }

  const radius = Math.max(
    0,
    Math.min(cornerRadius ?? 0, size.width / 2, size.height / 2),
  );

  if (
    point.x >= radius &&
    point.x <= size.width - radius ||
    point.y >= radius &&
    point.y <= size.height - radius
  ) {
    return true;
  }

  const centerX = point.x < radius ? radius : size.width - radius;
  const centerY = point.y < radius ? radius : size.height - radius;

  return Math.hypot(point.x - centerX, point.y - centerY) <= radius;
}

function containsLayerGeometry(
  layer: AuthoredDesignLayerRecord,
  point: DesignPoint,
  scale: number,
  resolvedBooleanSubpaths?: VectorSubpath[],
): boolean {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "image":
      return (
        point.x >= 0 &&
        point.y >= 0 &&
        point.x <= layer.size.width &&
        point.y <= layer.size.height
      );

    case "rectangle":
      return containsRoundedRectangle(
        point,
        layer.size,
        layer.appearance.cornerRadius,
      );

    case "ellipse": {
      const radiusX = layer.size.width / 2;
      const radiusY = layer.size.height / 2;

      if (radiusX === 0 || radiusY === 0) {
        return false;
      }

      const normalizedX = (point.x - radiusX) / radiusX;
      const normalizedY = (point.y - radiusY) / radiusY;

      return normalizedX * normalizedX + normalizedY * normalizedY <= 1;
    }

    case "polygon":
      return pointInPolygon(point, polygonPoints(layer.size, layer.sides));

    case "line":
      return (
        pointDistanceToSegment(point, layer.start, layer.end) <=
        Math.max(layer.stroke.width / 2, 5 / scale)
      );

    case "vector-path":
    case "boolean": {
      const subpaths = layer.kind === "vector-path"
        ? layer.subpaths
        : resolvedBooleanSubpaths;
      if (subpaths === undefined) {
        throw new TypeError(
          `Boolean layer ${layer.layerId} has no resolved presentation geometry.`,
        );
      }
      const tolerance = Math.max(
        (layer.appearance.stroke?.width ?? 0) / 2,
        5 / scale,
      );
      let inside = false;

      for (const subpath of subpaths) {
        const points = flattenSubpath(subpath);

        if (
          subpath.closed &&
          points.length > 2 &&
          pointInPolygon(point, points)
        ) {
          inside = !inside;
        }

        for (let index = 1; index < points.length; index += 1) {
          if (
            pointDistanceToSegment(
              point,
              points[index - 1],
              points[index],
            ) <= tolerance
          ) {
            return true;
          }
        }
      }

      return inside;
    }

    case "text": {
      const size = textBounds(layer);

      return (
        point.x >= 0 &&
        point.y >= 0 &&
        point.x <= size.width &&
        point.y <= size.height
      );
    }

    case "component-instance":
    case "group":
    case "mask-group":
      return false;
  }
}

function interpolateFill(
  from: LayerFill | null,
  to: LayerFill | null,
  progress: number,
): LayerFill | null | undefined {
  if (sameValue(from, to)) {
    return from;
  }

  if ((from?.enabled && from.kind !== "solid") ||
      (to?.enabled && to.kind !== "solid")) {
    return undefined;
  }

  const fromSolid = from?.kind === "solid" && from.enabled ? from : null;
  const toSolid = to?.kind === "solid" && to.enabled ? to : null;

  if (fromSolid === null && toSolid === null) {
    return null;
  }

  const colorFrom =
    fromSolid?.color ??
    ({
      ...(toSolid as Extract<LayerFill, { kind: "solid" }>).color,
      alpha: 0,
    } satisfies SrgbColor);
  const colorTo =
    toSolid?.color ??
    ({
      ...(fromSolid as Extract<LayerFill, { kind: "solid" }>).color,
      alpha: 0,
    } satisfies SrgbColor);

  return {
    kind: "solid",
    enabled: true,
    color: interpolateColor(colorFrom, colorTo, progress),
  };
}

function interpolateAppearance(
  from: ShapeAppearance,
  to: ShapeAppearance,
  progress: number,
): ShapeAppearance | null {
  if (!sameValue(from.stroke, to.stroke) || !sameValue(from.shadow, to.shadow)) {
    return null;
  }

  const fill = interpolateFill(from.fill, to.fill, progress);

  if (fill === undefined) {
    return null;
  }

  return {
    fill,
    stroke: from.stroke,
    shadow: from.shadow,
    ...(from.cornerRadius === undefined && to.cornerRadius === undefined
      ? {}
      : {
          cornerRadius: interpolateNumber(
            from.cornerRadius ?? 0,
            to.cornerRadius ?? 0,
            progress,
          ),
        }),
  };
}

function shortestRotation(from: number, to: number, progress: number): number {
  const difference = ((to - from + 540) % 360) - 180;

  return from + difference * progress;
}

type SmartAnimateLayer =
  | AuthoredRectangleLayer
  | AuthoredEllipseLayer
  | AuthoredImageLayer;

function isSmartAnimateLayer(
  layer: AuthoredDesignLayerRecord,
): layer is SmartAnimateLayer {
  switch (layer.kind) {
    case "rectangle":
    case "ellipse":
      return (
        layer.visible &&
        layer.appearance.stroke === null &&
        layer.appearance.shadow === null &&
        (layer.appearance.fill?.kind !== "linear-gradient" ||
          !layer.appearance.fill.enabled)
      );
    case "image":
      return layer.visible && layer.stroke === null && layer.shadow === null;
    default:
      return false;
  }
}

function compatibleSmartAnimatePair(
  source: AuthoredDesignLayerRecord,
  destination: AuthoredDesignLayerRecord,
): source is SmartAnimateLayer {
  if (
    !isSmartAnimateLayer(source) ||
    !isSmartAnimateLayer(destination) ||
    source.kind !== destination.kind
  ) {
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

function interpolateMatchedLayer(
  from: AuthoredDesignLayerRecord,
  to: AuthoredDesignLayerRecord,
  targetFrame: AuthoredFrameLayer,
  siblingOrder: number,
  progress: number,
): AuthoredDesignLayerRecord | null {
  if (!compatibleSmartAnimatePair(from, to)) {
    return null;
  }

  const common = {
    pageId: targetFrame.pageId,
    parentLayerId: targetFrame.layerId,
    siblingOrder,
    transform: {
      x: interpolateNumber(from.transform.x, to.transform.x, progress),
      y: interpolateNumber(from.transform.y, to.transform.y, progress),
      rotationDegrees: shortestRotation(
        from.transform.rotationDegrees,
        to.transform.rotationDegrees,
        progress,
      ),
    },
    opacityPercent: interpolateNumber(
      from.opacityPercent,
      to.opacityPercent,
      progress,
    ),
  };

  switch (from.kind) {
    case "rectangle": {
      if (to.kind !== "rectangle") {
        return null;
      }

      const appearance = interpolateAppearance(
        from.appearance,
        to.appearance,
        progress,
      );

      return appearance === null
        ? null
        : {
            ...from,
            ...common,
            size: {
              width: interpolateNumber(
                from.size.width,
                to.size.width,
                progress,
              ),
              height: interpolateNumber(
                from.size.height,
                to.size.height,
                progress,
              ),
            },
            appearance,
          };
    }

    case "ellipse": {
      if (to.kind !== "ellipse") {
        return null;
      }

      const appearance = interpolateAppearance(
        from.appearance,
        to.appearance,
        progress,
      );

      return appearance === null
        ? null
        : {
            ...from,
            ...common,
            size: {
              width: interpolateNumber(
                from.size.width,
                to.size.width,
                progress,
              ),
              height: interpolateNumber(
                from.size.height,
                to.size.height,
                progress,
              ),
            },
            appearance,
          };
    }

    case "image":
      if (to.kind !== "image") {
        return null;
      }

      return {
        ...from,
        ...common,
        size: {
          width: interpolateNumber(from.size.width, to.size.width, progress),
          height: interpolateNumber(from.size.height, to.size.height, progress),
        },
      };
  }
}

function smartAnimateInterpolatedProperties(
  layer: AuthoredDesignLayerRecord,
): SmartAnimateInterpolatedProperties {
  switch (layer.kind) {
    case "rectangle":
    case "ellipse":
      return {
        kind: layer.kind,
        transform: layer.transform,
        opacityPercent: layer.opacityPercent,
        size: layer.size,
        appearance: layer.appearance,
      };
    case "image":
      return {
        kind: "image",
        transform: layer.transform,
        opacityPercent: layer.opacityPercent,
        size: layer.size,
      };
    default:
      throw new Error(
        `Layer ${layer.layerId} is not eligible for smart-animate interpolation.`,
      );
  }
}

function isRectWithin(point: DesignPoint, rect: DesignRect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function componentDefinitionForInstance(
  snapshot: DesignCompositionSnapshot,
  instance: AuthoredComponentInstanceLayer,
  runtimeVariantByInstanceId: Readonly<
    Record<string, ComponentVariantMemberIdentity>
  >,
): ComponentDefinitionRecord | undefined {
  if (instance.component.kind === "definition") {
    return snapshot.componentDefinitions[instance.component.definitionId];
  }

  const family = snapshot.variantFamilies[instance.component.familyId];
  const memberId =
    runtimeVariantByInstanceId[instance.layerId] ?? instance.component.memberId;
  const definitionId: ComponentDefinitionIdentity | undefined =
    family?.definitionIdsByMemberId[memberId];

  return definitionId === undefined
    ? undefined
    : snapshot.componentDefinitions[definitionId];
}

export class PrototypePresentationController extends React.Component<
  PrototypePresentationControllerProps,
  ControllerState
> {
  private readonly geometryAdapter = new PaperJsGeometryAdapter();

  state: ControllerState = {
    active: false,
    presentationSnapshot: null,
    startFrameId: null,
    runtime: null,
    overlaySettings: null,
    transitionOverlaySettings: null,
    transitionKind: null,
    transitionResolution: null,
    cursorInteractive: false,
    feedback: null,
  };

  private pendingPresentation: PendingPresentation | null = null;
  private animationFrameId: number | null = null;
  private playbackEpoch = 0;
  private transitionStartedAt: number | null = null;
  private overlayBaseVariants: Record<string, ComponentVariantMemberIdentity> | null =
    null;
  private actualSize = false;
  private readonly presentationSurface = React.createRef<HTMLDivElement>();
  private previousFocus: HTMLElement | null = null;
  private runtimeDesignCache?: {
    snapshot: DesignCompositionSnapshot;
    variants: PrototypePlaybackRuntimeProjection["runtimeVariantByInstanceId"];
    design: DesignCompositionSnapshot;
  };

  componentDidMount(): void {
    window.addEventListener("resize", this.handleViewportResize);
  }

  componentWillUnmount(): void {
    window.removeEventListener("resize", this.handleViewportResize);
    this.invalidateTransition();
  }

  componentDidUpdate(_props: PrototypePresentationControllerProps, previous: ControllerState): void {
    if (this.state.active && !previous.active) {
      this.presentationSurface.current?.focus({ preventScroll: true });
    }
  }

  private handleViewportResize = (): void => {
    const { presentationSnapshot: snapshot, runtime } = this.state;
    if (snapshot === null || runtime === null) {
      return;
    }
    const frame = this.getFrame(this.runtimeDesign(snapshot, runtime), runtime.currentFrameId);
    if (frame !== null) {
      this.setState({ runtime: { ...runtime, view: this.viewForFrame(frame) } });
    }
  };

  launch(
    document: DesignCompositionSnapshot,
    launchContext: BrowserEditorContinuityProjection,
  ): boolean {
    //
    if (this.state.active) {
      this.setState({
        feedback: "Close the current presentation before launching another screen.",
      });
      return false;
    }

    const resolved = new ResponsiveLayoutProcessor().resolveComponentInstanceOverrideLayout(document);
    if (!resolved.accepted || resolved.design === undefined) {
      const requestedIds = launchContext.selection.flatMap(reference =>
        reference.kind === "authored-layer" ? [reference.layerId] : [reference.instanceId]);
      if (requestedIds.length === 0 && document.prototype.startFrameId !== null) requestedIds.push(document.prototype.startFrameId);
      const requested = requestedIds.map(id => `${JSON.stringify(document.layers[id]?.name ?? "[missing layer]")} (id=${id})`).join(", ") || "none";
      console.warn("[DesignFlow] Presentation preflight failed", {
        scope: "entire document", requestedPresentationLayer: requested, reason: resolved.reason,
      });
      this.setFeedback(resolved.reason ?? "The presentation layout could not be resolved.");
      return false;
    }
    const snapshot = resolved.design;
    const resolution = this.resolveLaunchFrame(snapshot, launchContext);

    if (resolution.kind === "failure") {
      this.setState({
        active: false,
        presentationSnapshot: null,
        startFrameId: null,
        runtime: null,
        overlaySettings: null,
        transitionOverlaySettings: null,
        transitionKind: null,
        transitionResolution: null,
        cursorInteractive: false,
        feedback: resolution.message,
      });
      return false;
    }

    this.initializePresentationRuntime(snapshot, resolution.frameId);
    const activeElement = globalThis.document.activeElement;
    this.previousFocus = typeof HTMLElement !== "undefined" && activeElement instanceof HTMLElement
      ? activeElement
      : null;
    this.mountPresentationScreen(snapshot, resolution.frameId);
    return true;
  }

  initializePresentationRuntime(
    snapshot: DesignCompositionSnapshot,
    startFrameId: AuthoredDesignLayerIdentity,
  ): void {
    const frame = this.getFrame(snapshot, startFrameId);

    if (frame === null) {
      throw new Error(`Presentation start frame ${startFrameId} is unavailable.`);
    }

    const reason = this.frameContentIssue(snapshot, frame);

    if (reason !== null) {
      throw new Error(reason);
    }

    this.actualSize = false;
    const view = this.viewForFrame(frame);
    const runtime: PrototypePlaybackRuntimeProjection = {
      startFrameId,
      currentFrameId: startFrameId,
      navigationHistory: [],
      overlayFrameId: null,
      runtimeVariantByInstanceId: {},
      transition: { state: "idle" },
      view,
    };

    this.pendingPresentation = { snapshot, startFrameId };
    this.overlayBaseVariants = null;
    this.setState({
      active: false,
      presentationSnapshot: snapshot,
      startFrameId,
      runtime,
      overlaySettings: null,
      transitionOverlaySettings: null,
      transitionKind: null,
      transitionResolution: null,
      cursorInteractive: false,
      feedback: null,
    });
  }

  mountPresentationScreen(
    snapshot: DesignCompositionSnapshot,
    startFrameId: AuthoredDesignLayerIdentity,
  ): void {
    const pending = this.pendingPresentation;

    if (
      pending === null ||
      pending.snapshot !== snapshot ||
      pending.startFrameId !== startFrameId
    ) {
      throw new Error(
        "The presentation screen must use the initialized captured snapshot and frame.",
      );
    }

    this.pendingPresentation = null;
    this.setState({ active: true, feedback: null });
  }

  handleScreenPointerUp(pointer: DesignPoint): void {
    //
    const captured = this.state.presentationSnapshot;
    const runtime = this.state.runtime;

    if (
      !this.state.active ||
      captured === null ||
      runtime === null ||
      runtime.transition.state === "active"
    ) {
      return;
    }
    const snapshot = this.runtimeDesign(captured, runtime);

    const frameId = runtime.overlayFrameId ?? runtime.currentFrameId;
    const frame = this.getFrame(snapshot, frameId);

    if (frame === null) {
      this.setFeedback(`The active presentation frame ${frameId} is unavailable.`);
      return;
    }

    const rootPosition =
      runtime.overlayFrameId === null
        ? undefined
        : this.overlayOrigin(
            frame,
            runtime,
            this.state.overlaySettings,
          );
    const worldPoint = this.pointerToWorld(pointer, runtime.view);
    const hit = this.hitTestFrame(snapshot, frame, worldPoint, rootPosition);

    if (hit === null) {
      return;
    }

    const interactions = Object.values(snapshot.prototype.interactions);
    let interaction:
      | DesignCompositionSnapshot["prototype"]["interactions"][string]
      | undefined;

    for (const ancestorId of hit.interactionAncestors) {
      const matches = interactions.filter(
        (candidate) => candidate.sourceLayerId === ancestorId,
      );

      if (matches.length > 1) {
        this.setFeedback(
          `Layer ${ancestorId} has more than one prototype interaction.`,
        );
        return;
      }

      if (matches.length === 1) {
        interaction = matches[0];
        break;
      }
    }

    if (interaction === undefined) {
      return;
    }

    if ((interaction.trigger ?? "click") !== "click") {
      this.setFeedback("This prototype interaction has an unsupported trigger.");
      return;
    }

    this.applyPresentationAction(snapshot, runtime, hit, interaction.action);
  }

  handleScreenPointerMove(pointer: DesignPoint): void {
    //
    const captured = this.state.presentationSnapshot;
    const runtime = this.state.runtime;

    if (
      !this.state.active ||
      captured === null ||
      runtime === null ||
      runtime.transition.state === "active"
    ) {
      if (this.state.cursorInteractive) {
        this.setState({ cursorInteractive: false });
      }
      return;
    }
    const snapshot = this.runtimeDesign(captured, runtime);

    const frameId = runtime.overlayFrameId ?? runtime.currentFrameId;
    const frame = this.getFrame(snapshot, frameId);

    if (frame === null) {
      this.setState({ cursorInteractive: false });
      return;
    }

    const rootPosition =
      runtime.overlayFrameId === null
        ? undefined
        : this.overlayOrigin(
            frame,
            runtime,
            this.state.overlaySettings,
          );
    const hit = this.hitTestFrame(
      snapshot,
      frame,
      this.pointerToWorld(pointer, runtime.view),
      rootPosition,
    );
    const actionable =
      hit !== null &&
      hit.interactionAncestors.some((ancestorId) =>
        Object.values(snapshot.prototype.interactions).some(
          (interaction) => interaction.sourceLayerId === ancestorId,
        ),
      );

    if (actionable !== this.state.cursorInteractive) {
      this.setState({ cursorInteractive: actionable });
    }
  }

  handleOverlayOutsidePointerUp(
    pointer: DesignPoint,
    overlayBounds: DesignRect,
  ): void {
    //
    const runtime = this.state.runtime;

    if (
      !this.state.active ||
      runtime === null ||
      runtime.overlayFrameId === null ||
      runtime.transition.state === "active" ||
      isRectWithin(pointer, overlayBounds)
    ) {
      return;
    }

    if (this.state.overlaySettings?.closeOnOutsideClick !== true) {
      return;
    }

    this.closeOverlayImmediately();
  }

  handleFit(frameBounds: DesignRect, viewport: DesignSize): void {
    //
    const runtime = this.state.runtime;

    if (!this.state.active || runtime === null) {
      return;
    }

    this.actualSize = false;
    this.setState({
      runtime: {
        ...runtime,
        view: fittedView(frameBounds, viewport),
      },
    });
  }

  handle100Percent(): void {
    //
    const snapshot = this.state.presentationSnapshot;
    const runtime = this.state.runtime;

    if (!this.state.active || snapshot === null || runtime === null) {
      return;
    }

    const frameId = runtime.currentFrameId;
    const frame = this.getFrame(this.runtimeDesign(snapshot, runtime), frameId);

    if (frame === null) {
      this.setFeedback(`The active presentation frame ${frameId} is unavailable.`);
      return;
    }

    this.actualSize = true;
    this.setState({
      runtime: {
        ...runtime,
        view: this.viewForFrame(frame),
      },
    });
  }

  handleRestart(): void {
    //
    const snapshot = this.state.presentationSnapshot;
    const startFrameId = this.state.startFrameId;

    if (!this.state.active || snapshot === null || startFrameId === null) {
      return;
    }

    this.invalidateTransition();
    const frame = this.getFrame(snapshot, startFrameId);

    if (frame === null) {
      throw new Error(`Presentation start frame ${startFrameId} is unavailable.`);
    }

    this.overlayBaseVariants = null;
    this.pendingPresentation = null;
    this.setState({
      active: true,
      presentationSnapshot: snapshot,
      startFrameId,
      runtime: {
        startFrameId,
        currentFrameId: startFrameId,
        navigationHistory: [],
        overlayFrameId: null,
        runtimeVariantByInstanceId: {},
        transition: { state: "idle" },
        view: this.viewForFrame(frame),
      },
      overlaySettings: null,
      transitionOverlaySettings: null,
      transitionKind: null,
      transitionResolution: null,
      cursorInteractive: false,
      feedback: null,
    });
  }

  handleClose(): void {
    //
    this.invalidateTransition();
    this.pendingPresentation = null;
    this.overlayBaseVariants = null;
    this.setState({
      active: false,
      presentationSnapshot: null,
      startFrameId: null,
      runtime: null,
      overlaySettings: null,
      transitionOverlaySettings: null,
      transitionKind: null,
      transitionResolution: null,
      cursorInteractive: false,
      feedback: null,
    });
    this.props.onClose?.();
    this.previousFocus?.focus({ preventScroll: true });
    this.previousFocus = null;
  }

  handleEscape(event: KeyboardEvent): void {
    //
    if (event.key !== "Escape" || !this.state.active) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (this.state.runtime?.overlayFrameId !== null && this.state.runtime !== null) {
      this.closeOverlayImmediately();
      return;
    }

    this.handleClose();
  }

  handle_escape(): void {
    if (!this.state.active) {
      return;
    }

    if (this.state.runtime?.overlayFrameId !== null && this.state.runtime !== null) {
      this.closeOverlayImmediately();
      return;
    }

    this.handleClose();
  }

  advanceTransition(timestamp: number): void {
    //
    const runtime = this.state.runtime;

    if (
      !this.state.active ||
      runtime === null ||
      runtime.transition.state !== "active"
    ) {
      return;
    }

    const transition = runtime.transition;
    const durationMs =
      transition.animation.kind === "instant"
        ? 0
        : transition.animation.durationMs;

    if (this.transitionStartedAt === null) {
      this.transitionStartedAt = timestamp;
    }

    const elapsed = timestamp - this.transitionStartedAt;
    const rawProgress =
      durationMs <= 0 ? 1 : clamp01(elapsed / durationMs);
    const progress =
      transition.animation.kind !== "instant" &&
      transition.animation.easing === "ease-in-out"
        ? rawProgress * rawProgress * (3 - 2 * rawProgress)
        : rawProgress;

    if (rawProgress >= 1) {
      this.finishTransition(runtime);
      return;
    }

    let transitionResolution: ResolvedTransitionFrame | null = null;
    let feedback = this.state.feedback;

    if (transition.animation.kind === "smart-animate") {
      const snapshot = this.state.presentationSnapshot;

      if (snapshot === null) {
        throw new Error("Smart animate requires the captured presentation snapshot.");
      }

      transitionResolution = this.resolveTransitionFrameInternal(
        snapshot,
        transition.outgoingFrameId,
        transition.incomingFrameId,
        progress,
        transition.animation,
      );

      if (transitionResolution.kind === "dissolve") {
        feedback = transitionResolution.message;
      }
    }

    this.setState({
      runtime: {
        ...runtime,
        transition: {
          ...transition,
          progress,
        },
      },
      transitionResolution,
      feedback,
    });

    const epoch = this.playbackEpoch;
    this.animationFrameId = requestAnimationFrame((nextTimestamp) => {
      if (epoch !== this.playbackEpoch) {
        return;
      }

      this.animationFrameId = null;
      this.advanceTransition(nextTimestamp);
    });
  }

  resolveTransitionFrame(
    fromFrameId: AuthoredDesignLayerIdentity,
    toFrameId: AuthoredDesignLayerIdentity,
    progress: number,
    animation: PrototypeAnimation,
  ): ResolvedTransitionFrame {
    const snapshot = this.state.presentationSnapshot;

    if (snapshot === null) {
      throw new Error("Transition resolution requires a captured presentation.");
    }

    return this.resolveTransitionFrameInternal(
      snapshot,
      fromFrameId,
      toFrameId,
      progress,
      animation,
    );
  }

  render(): React.ReactNode {
    const {
      active,
      presentationSnapshot,
      startFrameId,
      runtime,
      overlaySettings,
      transitionOverlaySettings,
      transitionKind,
      transitionResolution,
      cursorInteractive,
      feedback,
    } = this.state;

    if (
      !active ||
      presentationSnapshot === null ||
      startFrameId === null ||
      runtime === null
    ) {
      return this.renderFeedback(feedback, false);
    }

    let screenSnapshot = this.runtimeDesign(presentationSnapshot, runtime);
    let screenRuntime = runtime;
    let backgroundBlend: Extract<ResolvedTransitionFrame, { kind: "smart-animate" }>["backgroundBlend"] | undefined;
    let screenTransitionKind:
      | "navigate"
      | "open-overlay"
      | "close-overlay"
      | undefined = transitionKind ?? undefined;

    if (
      runtime.transition.state === "active" &&
      runtime.transition.animation.kind === "smart-animate"
    ) {
      const resolution = transitionResolution;

      if (resolution?.kind === "endpoint") {
        screenSnapshot = resolution.snapshot;
        screenRuntime = {
          ...runtime,
          currentFrameId: resolution.frameId,
          overlayFrameId: null,
          transition: { state: "idle" },
          view: resolution.view,
        };
        screenTransitionKind = undefined;
      } else if (resolution?.kind === "smart-animate") {
        screenSnapshot = resolution.snapshot;
        backgroundBlend = resolution.backgroundBlend;
        screenRuntime = {
          ...runtime,
          currentFrameId: resolution.frameId,
          overlayFrameId: null,
          transition: { state: "idle" },
          view: resolution.view,
        };
        screenTransitionKind = undefined;
      } else if (resolution?.kind === "dissolve") {
        const transition = runtime.transition;
        const originalAnimation = transition.animation;

        if (originalAnimation.kind === "smart-animate") {
          screenRuntime = {
            ...runtime,
            transition: {
              ...transition,
              animation: {
                kind: "dissolve",
                durationMs: originalAnimation.durationMs,
                easing: originalAnimation.easing,
              },
            },
          };
        }

        screenTransitionKind = "navigate";
      }
    }

    const viewport = this.presentationViewport();
    const displayedFrame = this.getFrame(screenSnapshot, screenRuntime.currentFrameId);
    const currentFrameBounds = displayedFrame === null ? null : boundsForFrame(displayedFrame);
    const screenSize = this.actualSize && currentFrameBounds !== null
      ? {
          width: Math.max(viewport.width, currentFrameBounds.width),
          height: Math.max(viewport.height, currentFrameBounds.height),
        }
      : viewport;

    return React.createElement(
      "div",
      {
        ref: this.presentationSurface,
        tabIndex: -1,
        role: "dialog",
        "aria-label": "Prototype presentation",
        "aria-modal": true,
        onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.handle_escape();
          }
        },
        style: {
          position: "fixed",
          inset: 0,
          zIndex: 1400,
          overflow: "auto",
          background: "var(--df-app-bg, #f3f4f7)",
          color: "var(--df-text, #202632)",
          font: '13px/1.4 "DesignFlow Sans", sans-serif',
        },
      },
      React.createElement(
        "div",
        {
          style: {
            position: "absolute",
            inset: `${PRESENTATION_TOOLBAR_HEIGHT}px 0 0`,
            overflow: "auto",
          },
        },
        React.createElement(PrototypePresentationAuthoredScreen, {
          snapshot: screenSnapshot,
          startFrameId,
          runtime: screenRuntime,
          viewport: screenSize,
          actualSize: this.actualSize,
          backgroundBlend,
          controller: this,
          overlaySettings,
          transitionKind: screenTransitionKind,
          transitionOverlaySettings,
          cursorInteractive,
          imageSourceAssets: this.props.imageSourceAssets,
        }),
      ),
      React.createElement(
        "div",
        {
          role: "toolbar",
          "aria-label": "Prototype presentation controls",
          style: {
            position: "absolute",
            left: "50%",
            top: 8,
            zIndex: 1,
            display: "flex",
            alignItems: "center",
            gap: 8,
            maxWidth: "calc(100% - 32px)",
            padding: "6px 8px",
            transform: "translateX(-50%)",
            border: "1px solid var(--df-border, #dfe3eb)",
            borderRadius: 6,
            background: "#fff",
            boxShadow: "0 4px 18px rgba(32, 38, 50, 0.14)",
          },
        },
        React.createElement(
          "button",
          {
            type: "button",
            onClick: () => {
              if (currentFrameBounds !== null) {
                this.handleFit(currentFrameBounds, viewport);
              }
            },
          },
          "Fit",
        ),
        React.createElement(
          "button",
          { type: "button", onClick: () => this.handle100Percent() },
          "100%",
        ),
        React.createElement(
          "button",
          { type: "button", onClick: () => this.handleRestart() },
          "Restart",
        ),
        React.createElement(
          "button",
          { type: "button", onClick: () => this.handleClose() },
          "Close",
        ),
      ),
      this.renderFeedback(feedback, true),
    );
  }

  private resolveLaunchFrame(
    snapshot: DesignCompositionSnapshot,
    launchContext: BrowserEditorContinuityProjection,
  ):
    | { kind: "success"; frameId: AuthoredDesignLayerIdentity }
    | { kind: "failure"; message: string } {
    let frameId: AuthoredDesignLayerIdentity;

    if (launchContext.selection.length > 0) {
      if (launchContext.selection.length !== 1) {
        return {
          kind: "failure",
          message: "Select one eligible top-level frame to present.",
        };
      }

      const selection = launchContext.selection[0];

      if (selection.kind !== "authored-layer") {
        return {
          kind: "failure",
          message: "A component descendant is not an eligible presentation frame.",
        };
      }

      const selectedLayer = snapshot.layers[selection.layerId];

      if (selectedLayer === undefined) {
        return {
          kind: "failure",
          message: `Selected layer ${selection.layerId} is unavailable in the captured design.`,
        };
      }

      if (selectedLayer.pageId !== launchContext.activePageId) {
        return {
          kind: "failure",
          message: "The selected frame is not on the active design page.",
        };
      }

      frameId = selection.layerId;
    } else {
      const startFrameId = snapshot.prototype.startFrameId;

      if (startFrameId === null) {
        return {
          kind: "failure",
          message: "Choose a presentation frame or configure a prototype start frame.",
        };
      }

      frameId = startFrameId;
    }

    const frame = this.getFrame(snapshot, frameId);

    if (frame === null) {
      return {
        kind: "failure",
        message: `Layer ${frameId} is unavailable or is not an authored frame.`,
      };
    }

    if (!isCanvasScreen(snapshot, frame)) {
      return {
        kind: "failure",
        message: "Presentation requires an ordinary top-level frame.",
      };
    }

    if (
      frame.size.width <= 0 ||
      frame.size.height <= 0 ||
      !Number.isFinite(frame.size.width) ||
      !Number.isFinite(frame.size.height)
    ) {
      return {
        kind: "failure",
        message: "The selected frame has no usable presentation dimensions.",
      };
    }

    const contentIssue = this.frameContentIssue(snapshot, frame);

    return contentIssue === null
      ? { kind: "success", frameId }
      : { kind: "failure", message: contentIssue };
  }

  private frameContentIssue(
    snapshot: DesignCompositionSnapshot,
    frame: AuthoredFrameLayer,
  ): string | null {
    const childrenByParent = groupChildrenByParent(snapshot);
    const visiting = new Set<AuthoredDesignLayerIdentity>();

    const inspect = (
      layer: AuthoredDesignLayerRecord,
      componentPath: Set<AuthoredDesignLayerIdentity>,
    ): string | null => {
      if (!layer.visible) {
        return null;
      }

      if (visiting.has(layer.layerId)) {
        throw new Error(`Presentation hierarchy contains a cycle at ${layer.layerId}.`);
      }

      visiting.add(layer.layerId);
      try {
        if (layer.kind === "boolean") {
          try {
            this.geometryAdapter.resolveBooleanGeometry(snapshot, layer.layerId);
          } catch (error) {
            const detail = error instanceof Error ? `: ${error.message}` : ".";
            return `Boolean layer “${layer.name}” has unresolved presentation geometry${detail}`;
          }
        }

        if (layer.kind === "image") {
          const asset = this.props.imageSourceAssets?.get(layer.sourceId);

          if (asset === undefined) {
            return `Image “${layer.name}” has no resolved presentation asset.`;
          }

          if (
            !Number.isFinite(asset.width) ||
            !Number.isFinite(asset.height) ||
            asset.width <= 0 ||
            asset.height <= 0
          ) {
            return `Image “${layer.name}” has invalid intrinsic dimensions.`;
          }
        }

        if (
          layer.kind === "text" &&
          layer.widthMode === "fixed" &&
          layer.fixedWidth === null
        ) {
          return `Text layer “${layer.name}” has no fixed width for presentation.`;
        }

        if (layer.kind === "component-instance") {
          const definition = componentDefinitionForInstance(
            snapshot,
            layer,
            {},
          );

          if (definition === undefined) {
            return layer.component.kind === "variant-member"
              ? `Component instance “${layer.name}” references an unavailable variant definition.`
              : `Component instance “${layer.name}” references an unavailable definition.`;
          }

          const root = snapshot.layers[definition.rootLayerId];

          if (root === undefined || root.kind !== "component-definition") {
            return `Component instance “${layer.name}” has no authored component root.`;
          }

          if (componentPath.has(root.layerId)) {
            throw new Error(`Component presentation contains a cycle at ${root.layerId}.`);
          }

          const nextPath = new Set(componentPath);
          nextPath.add(root.layerId);
          const issue = inspect(root, nextPath);

          if (issue !== null) {
            return issue;
          }
        }

        if (layer.kind === "mask-group") {
          const boundary = snapshot.layers[layer.boundaryLayerId];

          if (boundary === undefined) {
            return `Mask “${layer.name}” references an unavailable boundary layer.`;
          }

          if (
            boundary.kind === "component-instance" ||
            boundary.kind === "group" ||
            boundary.kind === "mask-group"
          ) {
            return `Mask “${layer.name}” has unsupported boundary geometry.`;
          }

          const boundaryIssue = inspect(boundary, componentPath);

          if (boundaryIssue !== null) {
            return boundaryIssue;
          }

          for (const contentLayerId of layer.contentLayerIds) {
            const content = snapshot.layers[contentLayerId];

            if (content === undefined) {
              return `Mask “${layer.name}” references unavailable content.`;
            }

            const issue = inspect(content, componentPath);

            if (issue !== null) {
              return issue;
            }
          }
        } else {
          for (const child of childrenByParent.get(layer.layerId) ?? []) {
            const issue = inspect(child, componentPath);

            if (issue !== null) {
              return issue;
            }
          }
        }

        return null;
      } finally {
        visiting.delete(layer.layerId);
      }
    };

    return inspect(frame, new Set());
  }

  private applyPresentationAction(
    snapshot: DesignCompositionSnapshot,
    runtime: PrototypePlaybackRuntimeProjection,
    hit: HitResult,
    action: PrototypeAction,
  ): void {
    switch (action.kind) {
      case "navigate-to": {
        const destination = this.getFrame(snapshot, action.destinationFrameId);

        if (
          destination === null ||
          !isCanvasScreen(snapshot, destination) ||
          destination.size.width <= 0 ||
          destination.size.height <= 0
        ) {
          this.setFeedback("The prototype destination is unavailable or ineligible.");
          return;
        }

        const issue = this.frameContentIssue(snapshot, destination);

        if (issue !== null) {
          this.setFeedback(issue);
          return;
        }

        const history = [...runtime.navigationHistory, runtime.currentFrameId];
        this.startFrameTransition(
          runtime,
          runtime.overlayFrameId ?? runtime.currentFrameId,
          destination.layerId,
          action.animation,
          "navigate",
          history,
          null,
          null,
        );
        return;
      }

      case "back": {
        const history = [...runtime.navigationHistory];
        const destinationId = history.pop();

        if (destinationId === undefined) {
          this.setFeedback("There is no previous prototype screen.");
          return;
        }

        const destination = this.getFrame(snapshot, destinationId);

        if (destination === null) {
          this.setFeedback("The previous prototype screen is unavailable.");
          return;
        }

        this.startFrameTransition(
          runtime,
          runtime.overlayFrameId ?? runtime.currentFrameId,
          destination.layerId,
          action.animation,
          "navigate",
          history,
          null,
          null,
        );
        return;
      }

      case "open-overlay": {
        const destination = this.getFrame(snapshot, action.destinationFrameId);

        if (
          destination === null ||
          !isCanvasScreen(snapshot, destination) ||
          destination.size.width <= 0 ||
          destination.size.height <= 0
        ) {
          this.setFeedback("The overlay destination is unavailable or ineligible.");
          return;
        }

        const issue = this.frameContentIssue(snapshot, destination);

        if (issue !== null) {
          this.setFeedback(issue);
          return;
        }

        const animation = this.overlayAnimation(action.animation);

        if (animation === null) {
          return;
        }

        const settings: OverlayPresentationSettings = {
          position: action.position,
          dimmingPercent: action.dimmingPercent,
          closeOnOutsideClick: action.closeOnOutsideClick,
        };

        this.overlayBaseVariants ??= runtime.runtimeVariantByInstanceId;
        this.startFrameTransition(
          runtime,
          runtime.currentFrameId,
          destination.layerId,
          animation,
          "open-overlay",
          runtime.navigationHistory,
          settings,
          settings,
        );
        return;
      }

      case "close-overlay": {
        if (runtime.overlayFrameId === null) {
          return;
        }

        const animation = this.overlayAnimation(action.animation);

        if (animation === null) {
          return;
        }

        this.startFrameTransition(
          runtime,
          runtime.overlayFrameId,
          runtime.currentFrameId,
          animation,
          "close-overlay",
          runtime.navigationHistory,
          null,
          this.state.overlaySettings,
        );
        return;
      }

      case "change-variant":
        this.changeRuntimeVariant(snapshot, runtime, hit, action.memberId);
        return;
    }
  }

  private changeRuntimeVariant(
    snapshot: DesignCompositionSnapshot,
    runtime: PrototypePlaybackRuntimeProjection,
    hit: HitResult,
    memberId: ComponentVariantMemberIdentity,
  ): void {
    if (hit.componentInstanceId === null) {
      this.setFeedback("This prototype action is not associated with a component instance.");
      return;
    }

    const instance = snapshot.layers[hit.componentInstanceId];

    if (instance === undefined || instance.kind !== "component-instance") {
      this.setFeedback("The component instance for this variant action is unavailable.");
      return;
    }

    if (instance.component.kind !== "variant-member") {
      this.setFeedback(
        "This component instance has no authored variant-family association.",
      );
      return;
    }

    const family: ComponentVariantFamilyRecord | undefined =
      snapshot.variantFamilies[instance.component.familyId];

    if (
      family === undefined ||
      (family.defaultMemberId !== memberId &&
        family.memberValues[memberId] === undefined)
    ) {
      this.setFeedback("The requested component variant is unavailable.");
      return;
    }

    const change = new ReusableComponentProcessor().switchInstanceVariant(
      instance.layerId,
      memberId,
      snapshot,
    );
    if (!change.accepted) {
      this.setFeedback(change.issue?.message ?? "The selected variant cannot be presented.");
      return;
    }
    if (change.command === undefined) {
      return;
    }
    const runtimeVariants = {
      ...runtime.runtimeVariantByInstanceId,
      [instance.layerId]: memberId,
    };
    if (this.state.presentationSnapshot !== null) {
      this.runtimeDesignCache = {
        snapshot: this.state.presentationSnapshot,
        variants: runtimeVariants,
        design: change.command,
      };
    }
    this.setState({
      runtime: {
        ...runtime,
        runtimeVariantByInstanceId: runtimeVariants,
      },
      feedback: null,
    });
  }

  private overlayAnimation(
    animation: Extract<PrototypeAction, { kind: "open-overlay" }>["animation"],
  ): PrototypeAnimation | null {
    if (animation.kind === "instant") {
      return { kind: "instant" };
    }

    if (animation.durationMs === undefined || animation.easing === undefined) {
      this.setFeedback(
        "The overlay dissolve requires an authored duration and easing.",
      );
      return null;
    }

    return {
      kind: "dissolve",
      durationMs: animation.durationMs,
      easing: animation.easing,
    };
  }

  private startFrameTransition(
    runtime: PrototypePlaybackRuntimeProjection,
    outgoingFrameId: AuthoredDesignLayerIdentity,
    incomingFrameId: AuthoredDesignLayerIdentity,
    animation: PrototypeAnimation,
    kind: PresentationTransitionKind,
    navigationHistory: AuthoredDesignLayerIdentity[],
    overlaySettings: OverlayPresentationSettings | null,
    transitionOverlaySettings: OverlayPresentationSettings | null,
  ): void {
    this.invalidateTransition();

    if (animation.kind === "instant") {
      this.completeImmediateTransition(
        runtime,
        incomingFrameId,
        kind,
        navigationHistory,
        overlaySettings,
        transitionOverlaySettings,
      );
      return;
    }

    if (animation.durationMs <= 0) {
      this.setFeedback("The authored prototype transition duration must be positive.");
      return;
    }

    const nextRuntime: PrototypePlaybackRuntimeProjection = {
      ...runtime,
      navigationHistory,
      overlayFrameId:
        kind === "open-overlay"
          ? incomingFrameId
          : kind === "close-overlay"
            ? null
            : null,
      runtimeVariantByInstanceId:
        kind === "navigate"
          ? {}
          : kind === "open-overlay"
            ? this.overlayBaseVariants ?? {}
            : runtime.runtimeVariantByInstanceId,
      transition: {
        state: "active",
        outgoingFrameId,
        incomingFrameId,
        animation,
        progress: 0,
      },
    };
    let transitionResolution: ResolvedTransitionFrame | null = null;

    if (animation.kind === "smart-animate") {
      const snapshot = this.state.presentationSnapshot;

      if (snapshot === null) {
        throw new Error("Smart animate requires the captured presentation snapshot.");
      }

      transitionResolution = this.resolveTransitionFrameInternal(
        snapshot,
        outgoingFrameId,
        incomingFrameId,
        0,
        animation,
      );
    }

    this.transitionStartedAt = null;
    this.setState({
      runtime: nextRuntime,
      transitionKind: kind,
      transitionOverlaySettings,
      overlaySettings:
        kind === "close-overlay"
          ? this.state.overlaySettings
          : overlaySettings,
      transitionResolution,
      cursorInteractive: false,
      feedback:
        transitionResolution?.kind === "dissolve"
          ? transitionResolution.message
          : null,
    });

    const epoch = this.playbackEpoch;
    this.animationFrameId = requestAnimationFrame((timestamp) => {
      if (epoch !== this.playbackEpoch) {
        return;
      }

      this.animationFrameId = null;
      this.advanceTransition(timestamp);
    });
  }

  private completeImmediateTransition(
    runtime: PrototypePlaybackRuntimeProjection,
    incomingFrameId: AuthoredDesignLayerIdentity,
    kind: PresentationTransitionKind,
    navigationHistory: AuthoredDesignLayerIdentity[],
    overlaySettings: OverlayPresentationSettings | null,
    transitionOverlaySettings: OverlayPresentationSettings | null,
  ): void {
    const nextOverlayFrameId =
      kind === "open-overlay" ? incomingFrameId : null;
    const variants =
      kind === "navigate"
        ? {}
        : this.overlayBaseVariants ?? runtime.runtimeVariantByInstanceId;
    const snapshot = this.state.presentationSnapshot;
    const destination = kind === "navigate" && snapshot !== null
      ? this.getFrame(snapshot, incomingFrameId)
      : null;

    if (kind === "close-overlay" || kind === "navigate") {
      this.overlayBaseVariants = null;
    }

    this.setState({
      runtime: {
        ...runtime,
        currentFrameId:
          kind === "navigate" ? incomingFrameId : runtime.currentFrameId,
        navigationHistory,
        overlayFrameId: nextOverlayFrameId,
        runtimeVariantByInstanceId: variants,
        transition: { state: "idle" },
        view: destination === null ? runtime.view : this.viewForFrame(destination),
      },
      overlaySettings:
        kind === "open-overlay" ? overlaySettings : null,
      transitionOverlaySettings:
        kind === "open-overlay" ? transitionOverlaySettings : null,
      transitionKind: null,
      transitionResolution: null,
      cursorInteractive: false,
      feedback: null,
    });
  }

  private finishTransition(
    runtime: PrototypePlaybackRuntimeProjection,
  ): void {
    const transition = runtime.transition;

    if (transition.state !== "active") {
      return;
    }

    const kind = this.state.transitionKind;
    const nextRuntime: PrototypePlaybackRuntimeProjection = {
      ...runtime,
      currentFrameId:
        kind === "navigate"
          ? transition.incomingFrameId
          : runtime.currentFrameId,
      overlayFrameId:
        kind === "open-overlay"
          ? transition.incomingFrameId
          : kind === "close-overlay"
            ? null
            : runtime.overlayFrameId,
      runtimeVariantByInstanceId:
        kind === "close-overlay" && this.overlayBaseVariants !== null
          ? this.overlayBaseVariants
          : runtime.runtimeVariantByInstanceId,
      transition: { state: "idle" },
    };

    if (kind === "close-overlay" || kind === "navigate") {
      this.overlayBaseVariants = null;
    }

    const snapshot = this.state.presentationSnapshot;
    const finalFrame =
      kind !== "navigate" || snapshot === null
        ? null
        : this.getFrame(snapshot, nextRuntime.currentFrameId);

    this.transitionStartedAt = null;
    this.setState({
      runtime:
        finalFrame === null
          ? nextRuntime
          : {
              ...nextRuntime,
              view: this.viewForFrame(finalFrame),
            },
      overlaySettings:
        kind === "open-overlay"
          ? this.state.transitionOverlaySettings
          : kind === "close-overlay" || kind === "navigate"
            ? null
            : this.state.overlaySettings,
      transitionOverlaySettings: null,
      transitionKind: null,
      transitionResolution: null,
      cursorInteractive: false,
    });

    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  private closeOverlayImmediately(): void {
    const runtime = this.state.runtime;

    if (runtime === null || runtime.overlayFrameId === null) {
      return;
    }

    this.invalidateTransition();
    this.setState({
      runtime: {
        ...runtime,
        overlayFrameId: null,
        runtimeVariantByInstanceId:
          this.overlayBaseVariants ??
          runtime.runtimeVariantByInstanceId,
        transition: { state: "idle" },
      },
      overlaySettings: null,
      transitionOverlaySettings: null,
      transitionKind: null,
      transitionResolution: null,
      cursorInteractive: false,
      feedback: null,
    });
    this.overlayBaseVariants = null;
  }

  private invalidateTransition(): void {
    this.playbackEpoch += 1;
    this.transitionStartedAt = null;

    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  private resolveTransitionFrameInternal(
    snapshot: DesignCompositionSnapshot,
    fromFrameId: AuthoredDesignLayerIdentity,
    toFrameId: AuthoredDesignLayerIdentity,
    progress: number,
    animation: PrototypeAnimation,
  ): ResolvedTransitionFrame {
    const boundedProgress = clamp01(progress);

    if (boundedProgress === 0 || animation.kind === "instant" || fromFrameId === toFrameId) {
      const frameId =
        animation.kind === "instant" || boundedProgress === 1
          ? toFrameId
          : fromFrameId;
      const frame = this.getFrame(snapshot, frameId);

      if (frame === null) {
        throw new Error(`Transition frame ${frameId} is unavailable.`);
      }

      return {
        kind: "endpoint",
        snapshot,
        frameId,
        view: this.viewForFrame(frame),
      };
    }

    if (boundedProgress === 1) {
      const frame = this.getFrame(snapshot, toFrameId);

      if (frame === null) {
        throw new Error(`Transition frame ${toFrameId} is unavailable.`);
      }

      return {
        kind: "endpoint",
        snapshot,
        frameId: toFrameId,
        view: this.viewForFrame(frame),
      };
    }

    if (
      animation.kind !== "smart-animate"
    ) {
      return {
        kind: "native",
        animation,
        progress: boundedProgress,
      };
    }

    const fromFrame = this.getFrame(snapshot, fromFrameId);
    const toFrame = this.getFrame(snapshot, toFrameId);

    if (fromFrame === null || toFrame === null) {
      throw new Error("Smart animate requires two authored frames.");
    }

    if (
      Math.abs(fromFrame.size.width - toFrame.size.width) > 1e-8 ||
      Math.abs(fromFrame.size.height - toFrame.size.height) > 1e-8
    ) {
      return {
        kind: "dissolve",
        message: "Smart animate fell back to dissolve because the frame sizes differ.",
      };
    }

    const childrenByParent = groupChildrenByParent(snapshot);
    const outgoing = childrenByParent.get(fromFrameId) ?? [];
    const incoming = childrenByParent.get(toFrameId) ?? [];
    const outgoingCounts = this.countNames(outgoing);
    const incomingCounts = this.countNames(incoming);
    const matched = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerRecord
    >();
    const outgoingMatched = new Set<AuthoredDesignLayerIdentity>();
    const incomingMatched = new Set<AuthoredDesignLayerIdentity>();
    const matchedPairs: SmartAnimateInterpolationContract["matchedPairs"] = [];

    for (const targetLayer of incoming) {
      if (
        incomingCounts.get(targetLayer.name) !== 1 ||
        outgoingCounts.get(targetLayer.name) !== 1
      ) {
        continue;
      }

      const sourceLayer = outgoing.find(
        (candidate) => candidate.name === targetLayer.name,
      );

      if (sourceLayer === undefined) {
        continue;
      }

      if (
        (childrenByParent.get(sourceLayer.layerId)?.length ?? 0) > 0 ||
        (childrenByParent.get(targetLayer.layerId)?.length ?? 0) > 0
      ) {
        continue;
      }

      const resolved = interpolateMatchedLayer(
        sourceLayer,
        targetLayer,
        toFrame,
        targetLayer.siblingOrder,
        boundedProgress,
      );

      if (resolved !== null) {
        matched.set(targetLayer.layerId, resolved);
        outgoingMatched.add(sourceLayer.layerId);
        incomingMatched.add(targetLayer.layerId);
        matchedPairs.push({
          sourceLayerId: sourceLayer.layerId,
          destinationLayerId: targetLayer.layerId,
          interpolatedProperties:
            smartAnimateInterpolatedProperties(resolved),
        });
      }
    }

    if (matchedPairs.length === 0) {
      return {
        kind: "dissolve",
        message: "Smart animate fell back to dissolve because no eligible layers matched.",
      };
    }

    const interpolation: SmartAnimateInterpolationContract = {
      matchedPairs,
      unmatchedSourceLayerIds: outgoing
        .filter((layer) => !outgoingMatched.has(layer.layerId))
        .map((layer) => layer.layerId),
      unmatchedDestinationLayerIds: incoming
        .filter((layer) => !incomingMatched.has(layer.layerId))
        .map((layer) => layer.layerId),
      limitation: null,
    };

    const resolvedSnapshot = structuredClone(snapshot);
    const outgoingOnly = outgoing.filter(
      (layer) => interpolation.unmatchedSourceLayerIds.includes(layer.layerId),
    );
    const orderedIncoming = [...incoming].sort(
      (left, right) =>
        left.siblingOrder - right.siblingOrder ||
        left.layerId.localeCompare(right.layerId),
    );
    let order = 0;

    for (const sourceLayer of outgoingOnly) {
      this.reparentTransitionSubtree(
        resolvedSnapshot,
        childrenByParent,
        sourceLayer,
        toFrame,
        order,
        1 - boundedProgress,
      );
      order += 1;
    }

    for (const targetLayer of orderedIncoming) {
      if (incomingMatched.has(targetLayer.layerId)) {
        const sourceLayer = outgoing.find(
          (candidate) => candidate.name === targetLayer.name,
        );

        if (sourceLayer === undefined) {
          throw new Error("A matched smart-animate source layer is unavailable.");
        }

        const resolvedLayer = matched.get(targetLayer.layerId);

        if (resolvedLayer === undefined) {
          throw new Error("A matched smart-animate layer has no interpolated result.");
        }

        resolvedSnapshot.layers[sourceLayer.layerId] = {
          ...resolvedLayer,
          siblingOrder: order,
        };
        resolvedSnapshot.layers[targetLayer.layerId] = {
          ...targetLayer,
          parentLayerId: null,
        };
      } else {
        const current = resolvedSnapshot.layers[targetLayer.layerId];

        if (current === undefined) {
          throw new Error("An incoming smart-animate layer is unavailable.");
        }

        resolvedSnapshot.layers[targetLayer.layerId] = {
          ...current,
          siblingOrder: order,
          opacityPercent: current.opacityPercent * boundedProgress,
        };
      }

      order += 1;
    }

    const frame = this.getFrame(resolvedSnapshot, toFrameId);

    if (frame === null) {
      throw new Error(`Smart-animate frame ${toFrameId} is unavailable.`);
    }

    return {
      kind: "smart-animate",
      snapshot: resolvedSnapshot,
      frameId: toFrameId,
      view: this.viewForFrame(frame),
      interpolation,
      backgroundBlend: { outgoing: fromFrame, progress: boundedProgress },
    };
  }

  private reparentTransitionSubtree(
    snapshot: DesignCompositionSnapshot,
    childrenByParent: ReadonlyMap<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerRecord[]
    >,
    root: AuthoredDesignLayerRecord,
    targetFrame: AuthoredFrameLayer,
    siblingOrder: number,
    opacityScale: number,
  ): void {
    const visit = (
      layer: AuthoredDesignLayerRecord,
      isRoot: boolean,
    ): void => {
      snapshot.layers[layer.layerId] = {
        ...layer,
        pageId: targetFrame.pageId,
        parentLayerId: isRoot ? targetFrame.layerId : layer.parentLayerId,
        siblingOrder: isRoot ? siblingOrder : layer.siblingOrder,
        opacityPercent: isRoot
          ? layer.opacityPercent * opacityScale
          : layer.opacityPercent,
      };

      for (const child of childrenByParent.get(layer.layerId) ?? []) {
        visit(child, false);
      }
    };

    visit(root, true);
  }

  private countNames(
    layers: AuthoredDesignLayerRecord[],
  ): Map<string, number> {
    const counts = new Map<string, number>();

    for (const layer of layers) {
      counts.set(layer.name, (counts.get(layer.name) ?? 0) + 1);
    }

    return counts;
  }

  private overlayOrigin(
    frame: AuthoredFrameLayer,
    runtime: PrototypePlaybackRuntimeProjection,
    settings: OverlayPresentationSettings | null,
  ): DesignPoint {
    const snapshot = this.state.presentationSnapshot;
    const base = snapshot === null
      ? null
      : this.getFrame(this.runtimeDesign(snapshot, runtime), runtime.currentFrameId);
    if (settings === null || base === null) {
      throw new Error("The open prototype overlay needs its base screen and settings.");
    }
    return overlayOrigin(frame, base, settings.position);
  }

  private pointerToWorld(
    pointer: DesignPoint,
    view: PrototypePlaybackRuntimeProjection["view"],
  ): DesignPoint {
    return {
      x: view.scrollX + pointer.x / view.scale,
      y: view.scrollY + pointer.y / view.scale,
    };
  }

  private hitTestFrame(
    snapshot: DesignCompositionSnapshot,
    frame: AuthoredFrameLayer,
    worldPoint: DesignPoint,
    rootPosition?: DesignPoint,
  ): HitResult | null {
    const childrenByParent = groupChildrenByParent(snapshot);
    const origin = rootPosition ?? frame.transform;
    const rootMatrix = translationTransform(origin.x, origin.y);
    const rootPoint = inverseTransformPoint(rootMatrix, worldPoint);

    // The authored presentation renderer clips the selected frame even when
    // authored child frames opt out of clipping their own contents.
    if (
      rootPoint.x < 0 ||
      rootPoint.y < 0 ||
      rootPoint.x > frame.size.width ||
      rootPoint.y > frame.size.height
    ) {
      return null;
    }

    const viewScale = this.state.runtime?.view.scale ?? 1;
    const runtimeVariantByInstanceId =
      this.state.runtime?.runtimeVariantByInstanceId ?? {};
    const interactionAncestorsForInstance = (
      ancestorPath: AuthoredDesignLayerIdentity[],
      instanceId: AuthoredDesignLayerIdentity,
    ): AuthoredDesignLayerIdentity[] => {
      const instanceIndex = ancestorPath.indexOf(instanceId);

      return instanceIndex < 0
        ? [instanceId]
        : ancestorPath.slice(instanceIndex);
    };

    const visit = (
      layer: AuthoredDesignLayerRecord,
      parentTransform: AffineTransform,
      ancestors: AuthoredDesignLayerIdentity[],
      componentInstanceId: AuthoredDesignLayerIdentity | null,
      scene = snapshot,
      sceneChildren = childrenByParent,
      componentRoot = false,
    ): HitResult | null => {
      if (!layer.visible) {
        return null;
      }

      const transform = componentRoot
        ? parentTransform
        : multiplyTransforms(
            parentTransform,
            layerTransform(layer),
          );
      const localPoint = inverseTransformPoint(transform, worldPoint);
      const currentAncestors = [layer.layerId, ...ancestors];

      if (
        (layer.kind === "frame" || layer.kind === "component-definition") &&
        layer.clipContent &&
        (localPoint.x < 0 ||
          localPoint.y < 0 ||
          localPoint.x > layer.size.width ||
          localPoint.y > layer.size.height)
      ) {
        return null;
      }

      if (layer.kind === "component-instance") {
        const definition = componentDefinitionForInstance(
          snapshot,
          layer,
          runtimeVariantByInstanceId,
        );

        if (definition === undefined) {
          throw new Error(
            `Component instance ${layer.layerId} references an unavailable definition.`,
          );
        }

        const rootLayer = snapshot.layers[definition.rootLayerId];

        if (
          rootLayer === undefined ||
          rootLayer.kind !== "component-definition"
        ) {
          throw new Error("Component definition has no authored component root.");
        }

        const occurrence = new ResponsiveLayoutProcessor()
          .resolveComponentOccurrence(scene, layer, rootLayer.layerId);
        const root = occurrence.layers[rootLayer.layerId];
        return visit(
          { ...root, visible: true },
          transform,
          currentAncestors,
          componentInstanceId ?? layer.layerId,
          occurrence,
          occurrence === scene ? sceneChildren : groupChildrenByParent(occurrence),
          true,
        );
      }

      if (layer.kind === "mask-group") {
        const boundary = scene.layers[layer.boundaryLayerId];

        if (boundary === undefined) {
          throw new Error(`Mask boundary ${layer.boundaryLayerId} is unavailable.`);
        }

        const boundaryTransform = multiplyTransforms(transform, layerTransform(boundary));
        const boundaryPoint = inverseTransformPoint(
          boundaryTransform,
          worldPoint,
        );
        const resolvedBooleanSubpaths = boundary.kind === "boolean"
          ? this.geometryAdapter.resolveBooleanGeometry(
              scene,
              boundary.layerId,
            )
          : undefined;

        if (
          !containsLayerGeometry(
            boundary,
            boundaryPoint,
            viewScale,
            resolvedBooleanSubpaths,
          )
        ) {
          return null;
        }

        for (let index = layer.contentLayerIds.length - 1; index >= 0; index -= 1) {
          const content = scene.layers[layer.contentLayerIds[index]];

          if (content === undefined) {
            throw new Error("Mask content layer is unavailable.");
          }

          const hit = visit(
            content,
            transform,
            currentAncestors,
            componentInstanceId,
            scene,
            sceneChildren,
          );

          if (hit !== null) {
            return hit;
          }
        }

        return null;
      }

      const children = layer.kind === "boolean" ? [] : sceneChildren.get(layer.layerId) ?? [];
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const hit = visit(
          children[index],
          transform,
          currentAncestors,
          componentInstanceId,
          scene,
          sceneChildren,
        );
        if (hit !== null) {
          return hit;
        }
      }

      const resolvedBooleanSubpaths = layer.kind === "boolean"
        ? this.geometryAdapter.resolveBooleanGeometry(scene, layer.layerId)
        : undefined;
      const geometryPoint = layer.kind === "boolean"
        ? inverseTransformPoint(parentTransform, worldPoint)
        : localPoint;

      return containsLayerGeometry(
        layer,
        geometryPoint,
        viewScale,
        resolvedBooleanSubpaths,
      )
        ? {
            layerId: componentInstanceId ?? layer.layerId,
            interactionAncestors:
              componentInstanceId === null
                ? currentAncestors
                : interactionAncestorsForInstance(
                    currentAncestors,
                    componentInstanceId,
                  ),
            componentInstanceId,
          }
        : null;
    };

    const topLevelChildren = childrenByParent.get(frame.layerId) ?? [];
    for (let index = topLevelChildren.length - 1; index >= 0; index -= 1) {
      const child = topLevelChildren[index];
      const hit = visit(
        child,
        rootMatrix,
        [frame.layerId],
        null,
      );

      if (hit !== null) {
        return hit;
      }
    }

    return containsLayerGeometry(
      frame,
      rootPoint,
      viewScale,
    )
      ? {
          layerId: frame.layerId,
          interactionAncestors: [frame.layerId],
          componentInstanceId: null,
        }
      : null;
  }

  private getFrame(
    snapshot: DesignCompositionSnapshot,
    frameId: AuthoredDesignLayerIdentity,
  ): AuthoredFrameLayer | null {
    const layer = snapshot.layers[frameId];

    return layer !== undefined && layer.kind === "frame" ? layer : null;
  }

  private runtimeDesign(
    snapshot: DesignCompositionSnapshot,
    runtime: PrototypePlaybackRuntimeProjection,
  ): DesignCompositionSnapshot {
    const variants = runtime.runtimeVariantByInstanceId;
    const cached = this.runtimeDesignCache;
    if (cached?.snapshot === snapshot && cached.variants === variants) {
      return cached.design;
    }

    let design = snapshot;
    const processor = new ReusableComponentProcessor();
    for (const [instanceId, memberId] of Object.entries(variants)) {
      const result = processor.switchInstanceVariant(
        instanceId as AuthoredDesignLayerIdentity,
        memberId,
        design,
      );
      if (result.accepted && result.command !== undefined) {
        design = result.command;
      }
    }
    this.runtimeDesignCache = { snapshot, variants, design };
    return design;
  }

  private viewForFrame(frame: AuthoredFrameLayer): PrototypePlaybackRuntimeProjection["view"] {
    const bounds = boundsForFrame(frame);
    return this.actualSize
      ? { scale: 1, scrollX: bounds.x, scrollY: bounds.y }
      : fittedView(bounds, this.presentationViewport());
  }

  private presentationViewport(): DesignSize {
    return {
      width: window.innerWidth,
      height: Math.max(1, window.innerHeight - PRESENTATION_TOOLBAR_HEIGHT),
    };
  }

  private renderFeedback(feedback: string | null, duringPresentation: boolean): React.ReactNode {
    if (feedback === null) return null;
    return React.createElement(FeedbackAlert, {
      severity: duringPresentation ? "info" : "error",
      role: duringPresentation ? "status" : "alert",
      onClose: () => this.setState({ feedback: null }),
      sx: duringPresentation ? {
        position: "absolute", left: 16, top: 12, zIndex: 1,
        width: "max(0px, calc(50% - 155px))", bgcolor: "background.paper",
        "& .MuiAlert-message": { minWidth: 0, whiteSpace: "pre-line", overflowWrap: "anywhere", maxHeight: "min(50vh, 320px)", overflowY: "auto" },
        "& .MuiAlert-action": { flexShrink: 0 },
      } : {
        position: "fixed", inset: "16px 16px auto", zIndex: 1401,
        bgcolor: "background.paper", color: "error.main", borderColor: "error.main",
        "& .MuiAlert-message": { minWidth: 0, whiteSpace: "pre-line", overflowWrap: "anywhere", maxHeight: "min(60vh, 480px)", overflowY: "auto" },
        "& .MuiAlert-action": { flexShrink: 0 },
      },
    }, feedback);
  }

  private setFeedback(feedback: string): void {
    this.setState({ feedback });
  }
}

//
