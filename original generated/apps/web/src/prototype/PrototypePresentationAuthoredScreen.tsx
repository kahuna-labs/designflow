import * as React from "react";
import type {
  AuthoredDesignLayerIdentity,
  ComponentDefinitionIdentity,
  ComponentInstanceOverride,
  ComponentVariantMemberIdentity,
  DesignPoint,
  DesignRect,
  DesignSize,
  ImageSourceIdentity,
  LayerDropShadow,
  LayerFill,
  LayerStroke,
  ParentRelativeLayerTransform,
  PrototypeAnimation,
  SrgbColor,
  VectorSubpath,
} from "../models/design-primitives";
import type {
  AuthoredComponentInstanceLayer,
  AuthoredComponentDefinitionLayer,
  AuthoredDesignLayerRecord,
  AuthoredFrameLayer,
  AuthoredTextLayer,
} from "../models/authored-design";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type { PrototypePlaybackRuntimeProjection } from "../models/runtime-projections";
import type { PrototypePresentationController } from "./prototype-presentation-controller";
import { PaperJsGeometryAdapter } from "../../../../packages/renderer/geometry/paper-js-geometry-adapter";
import {
  bundledTextFontFamilyByStyle,
  SharedTextLayoutRules,
} from "../../../../packages/design-core/text/shared-text-layout-rules";

type PresentationControllerBindings = Pick<
  PrototypePresentationController,
  | "handleScreenPointerUp"
  | "handleScreenPointerMove"
  | "handleOverlayOutsidePointerUp"
  | "handle_escape"
>;

interface OverlayPresentationSettings {
  position:
    | { kind: "centered" }
    | { kind: "explicit"; x: number; y: number };
  dimmingPercent: number;
  closeOnOutsideClick: boolean;
}

interface ImageSourceAsset {
  href: string;
  width: number;
  height: number;
}

interface PrototypePresentationAuthoredScreenProps {
  snapshot?: DesignCompositionSnapshot | null;
  startFrameId?: AuthoredDesignLayerIdentity | null;
  runtime?: PrototypePlaybackRuntimeProjection | null;
  controller?: PresentationControllerBindings;
  overlaySettings?: OverlayPresentationSettings | null;
  transitionKind?: "navigate" | "open-overlay" | "close-overlay";
  transitionOverlaySettings?: OverlayPresentationSettings | null;
  cursorInteractive?: boolean;
  imageSourceAssets?: ReadonlyMap<ImageSourceIdentity, ImageSourceAsset>;
}

interface AffineTransform {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LayoutPlacement {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

interface RenderContext {
  snapshot: DesignCompositionSnapshot;
  childrenByParent: ReadonlyMap<
    AuthoredDesignLayerIdentity,
    AuthoredDesignLayerRecord[]
  >;
  imageSourceAssets: ReadonlyMap<ImageSourceIdentity, ImageSourceAsset> | undefined;
  runtimeVariantByInstanceId: Readonly<
    Record<string, ComponentVariantMemberIdentity>
  >;
  geometryAdapter: PaperJsGeometryAdapter;
  idPrefix: string;
}

interface LayerRenderOptions {
  placement?: LayoutPlacement;
  componentRoot?: boolean;
  presentationRoot?: boolean;
  rootPosition?: DesignPoint;
  inheritedOverrides?: ComponentInstanceOverride[];
}

const identityTransform: AffineTransform = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
};

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function layerDomId(context: RenderContext, path: string, suffix: string): string {
  return `${context.idPrefix}-${safeId(path)}-${suffix}`;
}

function colorCss(color: SrgbColor): string {
  return `rgb(${color.red * 100}% ${color.green * 100}% ${color.blue * 100}%)`;
}

const textLayoutRules = new SharedTextLayoutRules();

function textElement(
  layer: AuthoredTextLayer,
  key: string,
  fill: string,
): React.ReactElement {
  const layout = textLayoutRules.measureTextDraft(layer, layer.text);

  return (
    <text
      key={key}
      fill={fill}
      fontFamily={bundledTextFontFamilyByStyle[layer.style.family]}
      fontSize={layer.style.fontSize}
      fontWeight={layer.style.weight === "bold" ? 700 : 400}
      fontStyle={layer.style.italic ? "italic" : "normal"}
      letterSpacing={layer.style.letterSpacing}
      xmlSpace="preserve"
    >
      {layout.lines.map((line, index) => (
        <tspan
          key={`${key}-line-${index}`}
          x={line.x}
          y={line.baseline}
          xmlSpace="preserve"
        >
          {line.text}
        </tspan>
      ))}
    </text>
  );
}

function pointTransform(
  transform: AffineTransform,
  point: DesignPoint,
): DesignPoint {
  return {
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  };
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

function layerTransform(transform: ParentRelativeLayerTransform): AffineTransform {
  const radians = (transform.rotationDegrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);

  return {
    a: cosine,
    b: sine,
    c: -sine,
    d: cosine,
    e: transform.x,
    f: transform.y,
  };
}

function transformAttribute(transform: AffineTransform): string {
  return `matrix(${transform.a} ${transform.b} ${transform.c} ${transform.d} ${transform.e} ${transform.f})`;
}

function rectangleBounds(
  transform: AffineTransform,
  size: DesignSize,
): Bounds {
  const points = [
    pointTransform(transform, { x: 0, y: 0 }),
    pointTransform(transform, { x: size.width, y: 0 }),
    pointTransform(transform, { x: size.width, y: size.height }),
    pointTransform(transform, { x: 0, y: size.height }),
  ];
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function unionBounds(left: Bounds | null, right: Bounds): Bounds {
  if (left === null) {
    return right;
  }

  const minX = Math.min(left.x, right.x);
  const minY = Math.min(left.y, right.y);
  const maxX = Math.max(left.x + left.width, right.x + right.width);
  const maxY = Math.max(left.y + left.height, right.y + right.height);

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function vectorPathData(subpaths: VectorSubpath[]): string {
  const commands: string[] = [];

  for (const subpath of subpaths) {
    if (subpath.anchors.length === 0) {
      continue;
    }

    const first = subpath.anchors[0];
    commands.push(`M ${first.point.x} ${first.point.y}`);

    const segmentCount = subpath.closed
      ? subpath.anchors.length
      : subpath.anchors.length - 1;

    for (let index = 0; index < segmentCount; index += 1) {
      const start = subpath.anchors[index];
      const end = subpath.anchors[(index + 1) % subpath.anchors.length];
      const control1 = start.outgoingHandle ?? start.point;
      const control2 = end.incomingHandle ?? end.point;

      commands.push(
        `C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${end.point.x} ${end.point.y}`,
      );
    }

    if (subpath.closed) {
      commands.push("Z");
    }
  }

  return commands.join(" ");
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

function requireLayer(
  snapshot: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord {
  const layer = snapshot.layers[layerId];

  if (layer === undefined) {
    throw new Error(`Presentation layer ${layerId} is unavailable.`);
  }

  return layer;
}

function requireFrame(
  snapshot: DesignCompositionSnapshot,
  frameId: AuthoredDesignLayerIdentity,
): AuthoredFrameLayer {
  const layer = requireLayer(snapshot, frameId);

  if (layer.kind !== "frame") {
    throw new Error(`Presentation layer ${frameId} is not an authored frame.`);
  }

  return layer;
}

function definitionRoot(
  snapshot: DesignCompositionSnapshot,
  definitionId: ComponentDefinitionIdentity,
): AuthoredComponentDefinitionLayer {
  const definition = snapshot.componentDefinitions[definitionId];

  if (definition === undefined) {
    throw new Error("Component instance references a missing definition.");
  }

  const root = requireLayer(snapshot, definition.rootLayerId);

  if (root.kind !== "component-definition") {
    throw new Error("Component definition has no authored component root.");
  }

  return root;
}

function definitionRootForInstance(
  context: RenderContext,
  instance: AuthoredComponentInstanceLayer,
): AuthoredComponentDefinitionLayer {
  if (instance.component.kind === "definition") {
    return definitionRoot(context.snapshot, instance.component.definitionId);
  }

  const family = context.snapshot.variantFamilies[instance.component.familyId];
  const memberId =
    context.runtimeVariantByInstanceId[instance.layerId] ??
    instance.component.memberId;
  const definitionId = family?.definitionIdsByMemberId[memberId];

  if (definitionId === undefined) {
    throw new Error(
      `Variant member ${memberId} has no authored component definition.`,
    );
  }

  return definitionRoot(context.snapshot, definitionId);
}

function applyOverride(
  layer: AuthoredDesignLayerRecord,
  override: ComponentInstanceOverride,
): AuthoredDesignLayerRecord {
  if (layer.logicalDescendantId !== override.descendantId) {
    return layer;
  }

  switch (override.property) {
    case "visibility":
      return { ...layer, visible: override.value };

    case "text":
      if (layer.kind !== "text") {
        throw new Error("Text component override targets a non-text layer.");
      }
      return { ...layer, text: override.value };

    case "image-source":
      if (layer.kind !== "image") {
        throw new Error("Image component override targets a non-image layer.");
      }
      return { ...layer, sourceId: override.value };

    case "solid-fill": {
      const fill: LayerFill = {
        kind: "solid",
        enabled: true,
        color: override.value,
      };

      switch (layer.kind) {
        case "rectangle":
        case "ellipse":
        case "polygon":
        case "vector-path":
        case "boolean":
          return {
            ...layer,
            appearance: { ...layer.appearance, fill },
          };
        case "frame":
        case "component-definition":
          return { ...layer, background: fill };
        default:
          throw new Error("Solid-fill component override targets an incompatible layer.");
      }
    }
  }
}

function applyOverrides(
  layer: AuthoredDesignLayerRecord,
  overrides: ComponentInstanceOverride[],
): AuthoredDesignLayerRecord {
  return overrides.reduce(
    (currentLayer, override) => applyOverride(currentLayer, override),
    layer,
  );
}

function ownTextSize(layer: AuthoredTextLayer): DesignSize {
  return textLayoutRules.measureTextDraft(layer, layer.text).size;
}

function layerLocalBounds(
  context: RenderContext,
  sourceLayer: AuthoredDesignLayerRecord,
  overrides: ComponentInstanceOverride[],
): Bounds {
  const layer = applyOverrides(sourceLayer, overrides);

  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "image":
      return {
        x: 0,
        y: 0,
        width: layer.size.width,
        height: layer.size.height,
      };

    case "text": {
      const size = ownTextSize(layer);
      return { x: 0, y: 0, width: size.width, height: size.height };
    }

    case "line": {
      const minX = Math.min(layer.start.x, layer.end.x);
      const minY = Math.min(layer.start.y, layer.end.y);
      const maxX = Math.max(layer.start.x, layer.end.x);
      const maxY = Math.max(layer.start.y, layer.end.y);
      return {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      };
    }

    case "vector-path": {
      const points = layer.subpaths.flatMap((subpath) =>
        subpath.anchors.flatMap((anchor) => [
          anchor.point,
          ...(anchor.incomingHandle === null ? [] : [anchor.incomingHandle]),
          ...(anchor.outgoingHandle === null ? [] : [anchor.outgoingHandle]),
        ]),
      );

      if (points.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
      }

      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const maxX = Math.max(...xs);
      const maxY = Math.max(...ys);

      return {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      };
    }

    case "component-instance":
      return layerLocalBounds(
        context,
        definitionRootForInstance(context, layer),
        [],
      );

    case "group": {
      let bounds: Bounds | null = null;
      const children = context.childrenByParent.get(layer.layerId) ?? [];

      for (const child of children) {
        const childBounds = layerLocalBounds(context, child, overrides);
        bounds = unionBounds(
          bounds,
          rectangleBounds(layerTransform(child.transform), {
            width: childBounds.x + childBounds.width,
            height: childBounds.y + childBounds.height,
          }),
        );
      }

      return bounds ?? { x: 0, y: 0, width: 0, height: 0 };
    }

    case "mask-group": {
      const boundary = requireLayer(context.snapshot, layer.boundaryLayerId);
      return layerLocalBounds(context, boundary, overrides);
    }

    case "boolean": {
      const bounds = context.geometryAdapter.getEditableLayerBounds(
        context.snapshot,
        layer.layerId,
      );
      return {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
      };
    }
  }
}

function layerIntrinsicSize(
  context: RenderContext,
  layer: AuthoredDesignLayerRecord,
  overrides: ComponentInstanceOverride[],
): DesignSize {
  const bounds = layerLocalBounds(context, layer, overrides);
  return { width: bounds.width, height: bounds.height };
}

function autoLayoutPlacements(
  context: RenderContext,
  parent: AuthoredFrameLayer | AuthoredComponentDefinitionLayer,
  children: AuthoredDesignLayerRecord[],
  overrides: ComponentInstanceOverride[],
): ReadonlyMap<AuthoredDesignLayerIdentity, LayoutPlacement> {
  if (parent.layout.kind !== "auto") {
    return new Map();
  }

  const layout = parent.layout;
  const parentSize = parent.size;
  const horizontal = layout.direction === "horizontal";
  const padding = layout.padding;
  const innerWidth = parentSize.width - padding.left - padding.right;
  const innerHeight = parentSize.height - padding.top - padding.bottom;
  const mainAvailable = horizontal ? innerWidth : innerHeight;
  const crossAvailable = horizontal ? innerHeight : innerWidth;
  const visibleChildren = children
    .map((child) => applyOverrides(child, overrides))
    .filter((child) => child.visible);

  const childMeasurements = visibleChildren.map((child) => {
    const size = layerIntrinsicSize(context, child, overrides);
    const widthMode = child.responsiveRules?.flowSizing?.width ?? "fixed";
    const heightMode = child.responsiveRules?.flowSizing?.height ?? "fixed";
    const mainMode = horizontal ? widthMode : heightMode;

    return {
      child,
      size,
      widthMode,
      heightMode,
      mainMode,
      mainSize: horizontal ? size.width : size.height,
    };
  });

  const baseMainSize = childMeasurements.reduce(
    (total, item) =>
      total + (item.mainMode === "fill" ? 0 : item.mainSize),
    0,
  );
  const fillCount = childMeasurements.filter(
    (item) => item.mainMode === "fill",
  ).length;
  const mainGapTotal =
    Math.max(0, childMeasurements.length - 1) * layout.gap;
  const fillSize =
    fillCount === 0
      ? 0
      : (mainAvailable - baseMainSize - mainGapTotal) / fillCount;

  const measured = childMeasurements.map((item) => {
    const width =
      item.widthMode === "fill"
        ? innerWidth / (horizontal ? fillCount || 1 : childMeasurements.length || 1)
        : item.size.width;
    const height =
      item.heightMode === "fill"
        ? innerHeight / (horizontal ? childMeasurements.length || 1 : fillCount || 1)
        : item.size.height;
    const mainSize = item.mainMode === "fill" ? fillSize : item.mainSize;

    return {
      ...item,
      width: horizontal && item.mainMode === "fill" ? mainSize : width,
      height: !horizontal && item.mainMode === "fill" ? mainSize : height,
      mainSize,
    };
  });

  const totalMainSize = measured.reduce(
    (total, item) => total + item.mainSize,
    0,
  );
  const remainingMainSpace =
    mainAvailable - totalMainSize - mainGapTotal;
  const leadingSpace =
    layout.mainAxisAlignment === "center"
      ? remainingMainSpace / 2
      : layout.mainAxisAlignment === "end"
        ? remainingMainSpace
        : 0;
  const betweenSpace =
    layout.mainAxisAlignment === "space-between" && measured.length > 1
      ? layout.gap + remainingMainSpace / (measured.length - 1)
      : layout.gap;

  let cursor = leadingSpace;
  const placements = new Map<
    AuthoredDesignLayerIdentity,
    LayoutPlacement
  >();

  for (const item of measured) {
    const crossSize = horizontal ? item.height : item.width;
    const crossPosition =
      layout.crossAxisAlignment === "center"
        ? (crossAvailable - crossSize) / 2
        : layout.crossAxisAlignment === "end"
          ? crossAvailable - crossSize
          : 0;
    const x = horizontal
      ? padding.left + cursor
      : padding.left + crossPosition;
    const y = horizontal
      ? padding.top + crossPosition
      : padding.top + cursor;

    placements.set(item.child.layerId, {
      x,
      y,
      scaleX: item.width / item.size.width,
      scaleY: item.height / item.size.height,
    });

    cursor += item.mainSize + betweenSpace;
  }

  return placements;
}

function fillPaint(
  fill: LayerFill | null,
  id: string,
): { value: string; definition: React.ReactNode } {
  if (fill === null || !fill.enabled) {
    return { value: "none", definition: null };
  }

  if (fill.kind === "solid") {
    return {
      value: colorCss(fill.color),
      definition: null,
    };
  }

  return {
    value: `url(#${id})`,
    definition: (
      <linearGradient
        id={id}
        key={id}
        gradientUnits="userSpaceOnUse"
        x1={fill.start.x}
        y1={fill.start.y}
        x2={fill.end.x}
        y2={fill.end.y}
      >
        {fill.stops.map((stop, index) => (
          <stop
            key={`${id}-stop-${index}`}
            offset={stop.positionPercent / 100}
            stopColor={colorCss(stop.color)}
            stopOpacity={stop.color.alpha}
          />
        ))}
      </linearGradient>
    ),
  };
}

function strokeAttributes(stroke: LayerStroke | null): {
  stroke: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  strokeDasharray?: string;
} {
  if (stroke === null) {
    return { stroke: "none" };
  }

  return {
    stroke: colorCss(stroke.color),
    strokeWidth: stroke.width,
    strokeOpacity: stroke.color.alpha,
    strokeDasharray:
      stroke.dash === null
        ? undefined
        : `${stroke.dash.dashLength} ${stroke.dash.gapLength}`,
  };
}

function shadowDefinition(
  shadow: LayerDropShadow | null,
  id: string,
): React.ReactNode {
  if (shadow === null) {
    return null;
  }

  return (
    <filter
      id={id}
      key={id}
      x="-100%"
      y="-100%"
      width="300%"
      height="300%"
      colorInterpolationFilters="sRGB"
    >
      <feDropShadow
        dx={shadow.offsetX}
        dy={shadow.offsetY}
        stdDeviation={shadow.blur}
        floodColor={colorCss(shadow.color)}
        floodOpacity={shadow.color.alpha}
      />
    </filter>
  );
}

function parentRelativeMatrix(
  context: RenderContext,
  descendant: AuthoredDesignLayerRecord,
  ancestorId: AuthoredDesignLayerIdentity,
): AffineTransform {
  let current = descendant;
  let result = identityTransform;

  while (current.layerId !== ancestorId) {
    result = multiplyTransforms(layerTransform(current.transform), result);

    if (current.parentLayerId === null) {
      throw new Error(
        `Mask boundary ${descendant.layerId} is not inside mask ${ancestorId}.`,
      );
    }

    current = requireLayer(context.snapshot, current.parentLayerId);
  }

  return result;
}

function clipGeometry(
  context: RenderContext,
  layer: AuthoredDesignLayerRecord,
  key: string,
): React.ReactNode {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "rectangle":
    case "image":
      return (
        <rect
          key={key}
          width={layer.size.width}
          height={layer.size.height}
        />
      );

    case "ellipse":
      return (
        <ellipse
          key={key}
          cx={layer.size.width / 2}
          cy={layer.size.height / 2}
          rx={layer.size.width / 2}
          ry={layer.size.height / 2}
        />
      );

    case "polygon":
      return (
        <polygon
          key={key}
          points={polygonPoints(layer.size, layer.sides)
            .map((point) => `${point.x},${point.y}`)
            .join(" ")}
        />
      );

    case "line":
      return (
        <line
          key={key}
          x1={layer.start.x}
          y1={layer.start.y}
          x2={layer.end.x}
          y2={layer.end.y}
          stroke="black"
          strokeWidth={layer.stroke.width}
        />
      );

    case "vector-path":
      return (
        <path
          key={key}
          d={vectorPathData(layer.subpaths)}
          fill="black"
          fillRule="evenodd"
        />
      );

    case "boolean":
      return (
        <path
          key={key}
          d={vectorPathData(
            context.geometryAdapter.resolveBooleanGeometry(
              context.snapshot,
              layer.layerId,
            ),
          )}
          fill="black"
          fillRule="evenodd"
        />
      );

    case "text":
      return textElement(layer, key, "black");

    case "component-instance":
      throw new Error("Component instances cannot be mask boundaries.");

    case "group":
    case "mask-group":
      throw new Error("Mask boundaries require an authored geometric layer.");
  }
}

function renderChildren(
  context: RenderContext,
  parent: AuthoredDesignLayerRecord,
  path: string,
  inheritedOverrides: ComponentInstanceOverride[],
): React.ReactNode[] {
  const allChildren = context.childrenByParent.get(parent.layerId) ?? [];
  const suppressed = new Set<AuthoredDesignLayerIdentity>();

  for (const child of allChildren) {
    if (child.kind !== "mask-group") {
      continue;
    }

    suppressed.add(child.boundaryLayerId);
    for (const contentLayerId of child.contentLayerIds) {
      suppressed.add(contentLayerId);
    }
  }

  const children = allChildren.filter(
    (child) =>
      child.kind === "mask-group" || !suppressed.has(child.layerId),
  );
  const visibleChildren = children.filter(
    (child) => applyOverrides(child, inheritedOverrides).visible,
  );
  let placements: ReadonlyMap<
    AuthoredDesignLayerIdentity,
    LayoutPlacement
  > = new Map();

  if (
    (parent.kind === "frame" || parent.kind === "component-definition") &&
    parent.layout.kind === "auto"
  ) {
    placements = autoLayoutPlacements(
      context,
      parent,
      visibleChildren,
      inheritedOverrides,
    );
  }

  return visibleChildren.map((child) =>
    renderLayer(context, child, `${path}/${child.layerId}`, {
      placement: placements.get(child.layerId),
      inheritedOverrides,
    }),
  );
}

function renderLayer(
  context: RenderContext,
  sourceLayer: AuthoredDesignLayerRecord,
  path: string,
  options: LayerRenderOptions = {},
): React.ReactNode {
  const inheritedOverrides = options.inheritedOverrides ?? [];
  const layer = applyOverrides(sourceLayer, inheritedOverrides);

  if (!layer.visible) {
    return null;
  }

  const transform =
    layer.kind === "boolean"
      ? "translate(0 0)"
      : options.componentRoot
        ? "translate(0 0)"
        : options.placement === undefined
          ? (() => {
              const x = options.rootPosition?.x ?? layer.transform.x;
              const y = options.rootPosition?.y ?? layer.transform.y;
              return `translate(${x} ${y}) rotate(${layer.transform.rotationDegrees})`;
            })()
          : `translate(${options.placement.x} ${options.placement.y}) rotate(${layer.transform.rotationDegrees}) scale(${options.placement.scaleX} ${options.placement.scaleY})`;
  const opacity = layer.opacityPercent / 100;

  switch (layer.kind) {
    case "frame":
    case "component-definition": {
      const fillId = layerDomId(context, path, "fill");
      const shadowId = layerDomId(context, path, "shadow");
      const fill = fillPaint(layer.background, fillId);
      const stroke = strokeAttributes(layer.stroke);
      const clipId = layerDomId(context, path, "clip");
      const clipChildren = options.presentationRoot || layer.clipContent;
      const children = renderChildren(
        context,
        layer,
        path,
        inheritedOverrides,
      );
      const cornerRadius = layer.cornerRadius;

      return (
        <g
          key={path}
          transform={transform}
          opacity={opacity}
        >
          <defs>
            {fill.definition}
            {shadowDefinition(layer.shadow, shadowId)}
            {clipChildren && (
              <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
                <rect
                  width={layer.size.width}
                  height={layer.size.height}
                  rx={cornerRadius}
                />
              </clipPath>
            )}
          </defs>
          <rect
            width={layer.size.width}
            height={layer.size.height}
            rx={cornerRadius}
            fill={fill.value}
            stroke="none"
            filter={layer.shadow === null ? undefined : `url(#${shadowId})`}
          />
          {clipChildren ? (
            <g clipPath={`url(#${clipId})`}>{children}</g>
          ) : (
            children
          )}
          <rect
            width={layer.size.width}
            height={layer.size.height}
            rx={cornerRadius}
            fill="none"
            {...stroke}
          />
        </g>
      );
    }

    case "group":
      return (
        <g key={path} transform={transform} opacity={opacity}>
          {renderChildren(context, layer, path, inheritedOverrides)}
        </g>
      );

    case "mask-group": {
      const boundary = applyOverrides(
        requireLayer(context.snapshot, layer.boundaryLayerId),
        inheritedOverrides,
      );
      const clipId = layerDomId(context, path, "mask-clip");
      const boundaryTransform = parentRelativeMatrix(
        context,
        boundary,
        layer.layerId,
      );

      return (
        <g key={path} transform={transform} opacity={opacity}>
          <defs>
            <clipPath
              id={clipId}
              clipPathUnits="userSpaceOnUse"
            >
              <g transform={transformAttribute(boundaryTransform)}>
                {clipGeometry(context, boundary, `${path}-boundary`)}
              </g>
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            {layer.contentLayerIds.map((contentLayerId) =>
              renderLayer(
                context,
                requireLayer(context.snapshot, contentLayerId),
                `${path}/${contentLayerId}`,
                { inheritedOverrides },
              ),
            )}
          </g>
        </g>
      );
    }

    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean": {
      const fillId = layerDomId(context, path, "fill");
      const shadowId = layerDomId(context, path, "shadow");
      const fill = fillPaint(layer.appearance.fill, fillId);
      const stroke = strokeAttributes(layer.appearance.stroke);
      const filter =
        layer.appearance.shadow === null ? undefined : `url(#${shadowId})`;
      const defs = (
        <defs>
          {fill.definition}
          {shadowDefinition(layer.appearance.shadow, shadowId)}
        </defs>
      );
      const shape =
        layer.kind === "rectangle" ? (
          <rect
            width={layer.size.width}
            height={layer.size.height}
            rx={layer.appearance.cornerRadius}
            fill={fill.value}
            {...stroke}
            filter={filter}
          />
        ) : layer.kind === "ellipse" ? (
          <ellipse
            cx={layer.size.width / 2}
            cy={layer.size.height / 2}
            rx={layer.size.width / 2}
            ry={layer.size.height / 2}
            fill={fill.value}
            {...stroke}
            filter={filter}
          />
        ) : layer.kind === "polygon" ? (
          <polygon
            points={polygonPoints(layer.size, layer.sides)
              .map((point) => `${point.x},${point.y}`)
              .join(" ")}
            fill={fill.value}
            {...stroke}
            filter={filter}
          />
        ) : (
          <path
            d={vectorPathData(
              layer.kind === "boolean"
                ? context.geometryAdapter.resolveBooleanGeometry(
                    context.snapshot,
                    layer.layerId,
                  )
                : layer.subpaths,
            )}
            fill={fill.value}
            fillRule="evenodd"
            {...stroke}
            filter={filter}
          />
        );

      return (
        <g key={path} transform={transform} opacity={opacity}>
          {defs}
          {shape}
        </g>
      );
    }

    case "line":
      return (
        <g key={path} transform={transform} opacity={opacity}>
          <line
            x1={layer.start.x}
            y1={layer.start.y}
            x2={layer.end.x}
            y2={layer.end.y}
            fill="none"
            {...strokeAttributes(layer.stroke)}
            strokeLinecap="round"
          />
        </g>
      );

    case "text":
      return (
        <g key={path} transform={transform} opacity={opacity}>
          {textElement(layer, path, colorCss(layer.style.color))}
        </g>
      );

    case "image": {
      const asset = context.imageSourceAssets?.get(layer.sourceId);

      if (asset === undefined) {
        //Authorized presentation setup supplies each source URL and intrinsic size through the controller props.
        throw new Error(
          `Image source ${layer.sourceId} has no resolved presentation asset.`,
        );
      }

      const scale =
        layer.fitting === "contain"
          ? Math.min(
              layer.size.width / asset.width,
              layer.size.height / asset.height,
            )
          : Math.max(
              layer.size.width / asset.width,
              layer.size.height / asset.height,
            );
      const imageWidth = asset.width * scale;
      const imageHeight = asset.height * scale;
      const cropOffsetX =
        layer.fitting === "cover" ? layer.cropSourceOffset.x * scale : 0;
      const cropOffsetY =
        layer.fitting === "cover" ? layer.cropSourceOffset.y * scale : 0;
      const imageX =
        (layer.size.width - imageWidth) / 2 - cropOffsetX;
      const imageY =
        (layer.size.height - imageHeight) / 2 - cropOffsetY;
      const clipId = layerDomId(context, path, "image-clip");
      const shadowId = layerDomId(context, path, "shadow");

      return (
        <g key={path} transform={transform} opacity={opacity}>
          <defs>
            <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
              <rect width={layer.size.width} height={layer.size.height} />
            </clipPath>
            {shadowDefinition(layer.shadow, shadowId)}
          </defs>
          <image
            href={asset.href}
            x={imageX}
            y={imageY}
            width={imageWidth}
            height={imageHeight}
            preserveAspectRatio="none"
            clipPath={`url(#${clipId})`}
            filter={layer.shadow === null ? undefined : `url(#${shadowId})`}
          />
          {layer.stroke !== null && (
            <rect
              width={layer.size.width}
              height={layer.size.height}
              fill="none"
              {...strokeAttributes(layer.stroke)}
            />
          )}
        </g>
      );
    }

    case "component-instance": {
      const root = definitionRootForInstance(context, layer);

      return (
        <g key={path} transform={transform} opacity={opacity}>
          {renderLayer(
            context,
            root,
            `${path}/definition-${root.definitionId}`,
            {
              componentRoot: true,
              inheritedOverrides: layer.overrides,
            },
          )}
        </g>
      );
    }
  }
}

function frameRootTransform(
  frame: AuthoredFrameLayer,
  rootPosition?: DesignPoint,
): AffineTransform {
  return layerTransform({
    ...frame.transform,
    x: rootPosition?.x ?? frame.transform.x,
    y: rootPosition?.y ?? frame.transform.y,
  });
}

function frameWorldBounds(
  frame: AuthoredFrameLayer,
  rootPosition?: DesignPoint,
): Bounds {
  return rectangleBounds(frameRootTransform(frame, rootPosition), frame.size);
}

function fittedView(
  frame: AuthoredFrameLayer,
  viewport: DesignSize,
): PrototypePlaybackRuntimeProjection["view"] {
  const bounds = frameWorldBounds(frame);
  const scale = Math.min(
    viewport.width / bounds.width,
    viewport.height / bounds.height,
  );

  return {
    scale,
    scrollX:
      bounds.x + bounds.width / 2 - viewport.width / (2 * scale),
    scrollY:
      bounds.y + bounds.height / 2 - viewport.height / (2 * scale),
  };
}

function overlayOrigin(
  frame: AuthoredFrameLayer,
  runtime: PrototypePlaybackRuntimeProjection,
  settings: OverlayPresentationSettings,
  viewport: DesignSize,
): DesignPoint {
  if (settings.position.kind === "explicit") {
    return { x: settings.position.x, y: settings.position.y };
  }

  return {
    x:
      runtime.view.scrollX +
      viewport.width / (2 * runtime.view.scale) -
      frame.size.width / 2,
    y:
      runtime.view.scrollY +
      viewport.height / (2 * runtime.view.scale) -
      frame.size.height / 2,
  };
}

function viewportBounds(
  worldBounds: Bounds,
  view: PrototypePlaybackRuntimeProjection["view"],
): DesignRect {
  return {
    x: (worldBounds.x - view.scrollX) * view.scale,
    y: (worldBounds.y - view.scrollY) * view.scale,
    width: worldBounds.width * view.scale,
    height: worldBounds.height * view.scale,
  };
}

function pointInRect(point: DesignPoint, rect: DesignRect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

export function PrototypePresentationAuthoredScreen(
  props: PrototypePresentationAuthoredScreenProps,
): React.ReactElement | null {
  const [viewport, setViewport] = React.useState<DesignSize>(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const snapshot = props.snapshot ?? null;
  const childrenByParent = React.useMemo(() => {
    const result = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerRecord[]
    >();

    if (snapshot === null) {
      return result;
    }

    for (const layer of Object.values(snapshot.layers)) {
      if (layer.parentLayerId === null) {
        continue;
      }

      const siblings = result.get(layer.parentLayerId) ?? [];
      siblings.push(layer);
      result.set(layer.parentLayerId, siblings);
    }

    for (const siblings of result.values()) {
      siblings.sort(
        (left, right) =>
          left.siblingOrder - right.siblingOrder ||
          left.layerId.localeCompare(right.layerId),
      );
    }

    return result;
  }, [snapshot]);

  React.useEffect(() => {
    const updateViewport = (): void => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  const startFrameId = props?.startFrameId ?? null;

  //React reconciliation reassesses the captured composition and chosen start frame whenever the controller supplies updated props.
  if (snapshot === null || startFrameId === null) {
    return null;
  }

  const runtime = props?.runtime ?? null;
  const controller = props?.controller;
  const cursorInteractive = props?.cursorInteractive;

  if (runtime === null || controller === undefined || cursorInteractive === undefined) {
    //A missing controller projection is an invalid host state; do not render a partial presentation.
    throw new Error(
      "Presentation screen requires the controller's captured runtime and event bindings.",
    );
  }

  const context: RenderContext = {
    snapshot,
    childrenByParent,
    imageSourceAssets: props?.imageSourceAssets,
    runtimeVariantByInstanceId: runtime.runtimeVariantByInstanceId,
    geometryAdapter: new PaperJsGeometryAdapter(),
    idPrefix: safeId(React.useId()),
  };
  const runtimeTransition = runtime.transition;

  const cameraTransform = (
    view: PrototypePlaybackRuntimeProjection["view"],
  ): string =>
    `matrix(${view.scale} 0 0 ${view.scale} ${-view.scrollX * view.scale} ${-view.scrollY * view.scale})`;

  const renderFrame = (
    frameId: AuthoredDesignLayerIdentity,
    view: PrototypePlaybackRuntimeProjection["view"],
    key: string,
    options: {
      rootPosition?: DesignPoint;
      opacity?: number;
      screenOffsetX?: number;
      presentationRoot?: boolean;
    } = {},
  ): React.ReactElement => {
    const frame = requireFrame(snapshot, frameId);
    const opacity = options.opacity ?? 1;
    const screenOffsetX = options.screenOffsetX ?? 0;

    return (
      <g
        key={key}
        transform={`translate(${screenOffsetX} 0)`}
        opacity={opacity}
      >
        <g transform={cameraTransform(view)}>
          {renderLayer(context, frame, key, {
            rootPosition: options.rootPosition,
            presentationRoot: options.presentationRoot ?? true,
          })}
        </g>
      </g>
    );
  };

  const dimOverlay = (opacity: number, key: string): React.ReactElement => (
    <rect
      key={key}
      x={0}
      y={0}
      width={viewport.width}
      height={viewport.height}
      fill="black"
      opacity={opacity}
      pointerEvents="none"
    />
  );

  const onPointerPoint = (
    event: React.PointerEvent<SVGSVGElement>,
  ): DesignPoint => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
  };

  const onPointerUp = (
    event: React.PointerEvent<SVGSVGElement>,
  ): void => {
    const point = onPointerPoint(event);
    event.preventDefault();
    event.stopPropagation();

    if (
      runtime.transition.state !== "active" &&
      runtime.overlayFrameId !== null
    ) {
      const settings = props?.overlaySettings ?? null;

      if (settings === null) {
        //An active overlay must carry its authored settings from the controller.
        throw new Error("Open presentation overlay has no rendered settings.");
      }

      const frame = requireFrame(snapshot, runtime.overlayFrameId);
      const origin = overlayOrigin(frame, runtime, settings, viewport);
      const bounds = viewportBounds(
        frameWorldBounds(frame, origin),
        runtime.view,
      );

      if (!pointInRect(point, bounds)) {
        controller.handleOverlayOutsidePointerUp(point, bounds);
        return;
      }
    }

    //Forward pointer-up to the controller; the authored screen does not perform hit testing or mutate the design.
    controller.handleScreenPointerUp(point);
  };

  const onPointerMove = (
    event: React.PointerEvent<SVGSVGElement>,
  ): void => {
    const point = onPointerPoint(event);
    event.stopPropagation();

    //The controller owns actionable-hit detection and presentation-only cursor updates.
    controller.handleScreenPointerMove(point);
  };

  const onKeyDown = (
    event: React.KeyboardEvent<SVGSVGElement>,
  ): void => {
    if (event.key !== "Escape") {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    //Escape is forwarded to the presentation controller and is not an editor command.
    controller.handle_escape();
  };

  let renderedScenes: React.ReactNode;

  if (runtimeTransition.state === "idle") {
    const currentFrameId = runtime.overlayFrameId ?? runtime.currentFrameId;
    const currentFrame = requireFrame(snapshot, currentFrameId);

    if (runtime.overlayFrameId === null) {
      renderedScenes = renderFrame(
        currentFrameId,
        runtime.view,
        "current-screen",
      );
    } else {
      const settings = props?.overlaySettings ?? null;

      if (settings === null) {
        //An active overlay must carry its authored settings from the controller.
        throw new Error("Open presentation overlay has no rendered settings.");
      }

      const overlayPosition = overlayOrigin(
        currentFrame,
        runtime,
        settings,
        viewport,
      );

      renderedScenes = (
        <>
          {renderFrame(runtime.currentFrameId, runtime.view, "base-screen")}
          {dimOverlay(settings.dimmingPercent / 100, "overlay-dimming")}
          {renderFrame(
            currentFrameId,
            runtime.view,
            "overlay-screen",
            { rootPosition: overlayPosition },
          )}
        </>
      );
    }
  } else {
    //Render transition progress from the controller's transient projection without writing to authored state.
    const transition = runtimeTransition;
    const transitionKind = props?.transitionKind;

    if (transitionKind === undefined) {
      //The controller supplies transition kind separately from the playback projection.
      throw new Error("Active prototype transition has no declared transition kind.");
    }

    if (transitionKind === "open-overlay") {
      const settings = props?.transitionOverlaySettings ?? null;

      if (settings === null) {
        //Opening an overlay transition must carry its pending authored settings.
        throw new Error("Opening overlay transition has no rendered settings.");
      }

      const overlayFrame = requireFrame(snapshot, transition.incomingFrameId);
      const overlayPosition = overlayOrigin(
        overlayFrame,
        runtime,
        settings,
        viewport,
      );

      renderedScenes = (
        <>
          {renderFrame(
            transition.outgoingFrameId,
            runtime.view,
            "overlay-open-base",
          )}
          {dimOverlay(
            (settings.dimmingPercent / 100) * transition.progress,
            "overlay-open-dimming",
          )}
          {renderFrame(
            transition.incomingFrameId,
            runtime.view,
            "overlay-open-screen",
            {
              rootPosition: overlayPosition,
              opacity: transition.progress,
            },
          )}
        </>
      );
    } else if (transitionKind === "close-overlay") {
      const settings = props?.overlaySettings ?? null;

      if (settings === null) {
        //Closing an overlay transition must carry the active authored settings.
        throw new Error("Closing overlay transition has no rendered settings.");
      }

      const overlayFrame = requireFrame(snapshot, transition.outgoingFrameId);
      const overlayPosition = overlayOrigin(
        overlayFrame,
        runtime,
        settings,
        viewport,
      );

      renderedScenes = (
        <>
          {renderFrame(
            transition.incomingFrameId,
            runtime.view,
            "overlay-close-base",
          )}
          {dimOverlay(
            (settings.dimmingPercent / 100) * (1 - transition.progress),
            "overlay-close-dimming",
          )}
          {renderFrame(
            transition.outgoingFrameId,
            runtime.view,
            "overlay-close-screen",
            {
              rootPosition: overlayPosition,
              opacity: 1 - transition.progress,
            },
          )}
        </>
      );
    } else {
      const animation: PrototypeAnimation = transition.animation;

      if (animation.kind === "smart-animate") {
        //The controller resolves Smart animate into an authored snapshot before rendering this transition branch.
        throw new Error(
          "Smart-animate presentation requires the controller's resolved transition-frame projection.",
        );
      }

      if (animation.kind === "instant") {
        throw new Error("An instant prototype transition cannot remain active.");
      }

      const outgoingFrame = requireFrame(snapshot, transition.outgoingFrameId);
      const incomingFrame = requireFrame(snapshot, transition.incomingFrameId);
      const outgoingView = fittedView(outgoingFrame, viewport);
      const incomingView = fittedView(incomingFrame, viewport);
      const progress = transition.progress;

      if (animation.kind === "dissolve") {
        renderedScenes = (
          <>
            {renderFrame(
              transition.outgoingFrameId,
              outgoingView,
              "dissolve-outgoing",
              { opacity: 1 - progress },
            )}
            {renderFrame(
              transition.incomingFrameId,
              incomingView,
              "dissolve-incoming",
              { opacity: progress },
            )}
          </>
        );
      } else {
        const direction = animation.kind === "slide-left" ? -1 : 1;
        renderedScenes = (
          <>
            {renderFrame(
              transition.outgoingFrameId,
              outgoingView,
              "slide-outgoing",
              { screenOffsetX: direction * viewport.width * progress },
            )}
            {renderFrame(
              transition.incomingFrameId,
              incomingView,
              "slide-incoming",
              {
                screenOffsetX:
                  -direction * viewport.width * (1 - progress),
              },
            )}
          </>
        );
      }
    }
  }

  return (
    <svg
      role="img"
      aria-label="Prototype presentation screen"
      tabIndex={0}
      data-start-frame-id={startFrameId}
      width="100%"
      height="100%"
      viewBox={`0 0 ${viewport.width} ${viewport.height}`}
      preserveAspectRatio="none"
      style={{
        display: "block",
        overflow: "visible",
        background: "var(--df-app-bg, #f3f4f7)",
        cursor: cursorInteractive ? "pointer" : "default",
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={onPointerUp}
      onPointerMove={onPointerMove}
      onKeyDown={onKeyDown}
      onClick={(event) => event.stopPropagation()}
    >
      <rect
        x={0}
        y={0}
        width={viewport.width}
        height={viewport.height}
        fill="var(--df-app-bg, #f3f4f7)"
        pointerEvents="all"
      />
      {renderedScenes}
    </svg>
  );
}

//
