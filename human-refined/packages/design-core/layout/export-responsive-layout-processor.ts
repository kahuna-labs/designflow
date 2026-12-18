import { PaperJsGeometryAdapter } from "../../renderer/geometry/paper-js-geometry-adapter.js";
import { autoLayoutChildSizing as sizingMode, participatesInAutoLayout } from "./auto-layout-sizing.js";
import type { TextStyleRange } from "../typography/text-runs.js";
import { hugCrossAxisSize } from "./hug-cross-axis-size.js";
import { constrainAxis } from "./frame-constraint.js";
import { autoLayoutLeadingOffset } from "./auto-layout-overflow.js";
import type {
  AuthoredDesignLayerIdentity,
  ComponentDefinitionIdentity,
} from "../types/domain-identities";
import type {
  DesignCompositionSnapshot,
} from "../types/design-composition";
import type {
  DesignPoint,
  DesignRect,
  DesignSize,
  TextLayerStyle,
  VectorAnchor,
  VectorSubpath,
} from "../types/design-geometry";
import type {
  AuthoredDesignLayerRecord,
} from "../types/design-layers";
import type {
  AutoLayoutFrameConfiguration,
  FrameLayoutConfiguration,
} from "../types/responsive-layout";

export interface ExportTextBoundsResolver {
  resolveTextBounds(
    text: string,
    properties: TextLayerStyle,
    assignedWidth: number | null,
    fixedHeight?: number,
    textRuns?: TextStyleRange[],
  ): DesignSize;
}

interface IntrinsicBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export interface ResolvedLayoutTransform {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

type Matrix = ResolvedLayoutTransform;

/** Captured layer geometry needed by export rendering, in document coordinates. */
export interface ResolvedCapturedLayerGeometry {
  bounds: DesignRect;
  /** Authored local bounds used while resolving intrinsic and path geometry. */
  localBounds: DesignRect;
  /** Effective placement dimensions assigned by constraints and auto layout. */
  size: DesignSize;
  /** Maps the layer's local design coordinates into document coordinates. */
  transform: ResolvedLayoutTransform;
}

interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
}

const identityMatrix: Matrix = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
};

function multiplyMatrices(left: Matrix, right: Matrix): Matrix {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function translationMatrix(x: number, y: number): Matrix {
  return { ...identityMatrix, e: x, f: y };
}

function rotationMatrix(degrees: number): Matrix {
  const radians = (degrees * Math.PI) / 180;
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

function transformPoint(matrix: Matrix, point: DesignPoint): DesignPoint {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  };
}

function transformedRect(
  matrix: Matrix,
  minX: number,
  minY: number,
  width: number,
  height: number,
): DesignRect {
  const corners = [
    transformPoint(matrix, { x: minX, y: minY }),
    transformPoint(matrix, { x: minX + width, y: minY }),
    transformPoint(matrix, { x: minX, y: minY + height }),
    transformPoint(matrix, { x: minX + width, y: minY + height }),
  ];

  let left = corners[0].x;
  let right = corners[0].x;
  let top = corners[0].y;
  let bottom = corners[0].y;

  for (const corner of corners.slice(1)) {
    left = Math.min(left, corner.x);
    right = Math.max(right, corner.x);
    top = Math.min(top, corner.y);
    bottom = Math.max(bottom, corner.y);
  }

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function rotatedSize(width: number, height: number, degrees: number): DesignSize {
  const radians = (degrees * Math.PI) / 180;
  const cosine = Math.abs(Math.cos(radians));
  const sine = Math.abs(Math.sin(radians));

  return {
    width: cosine * width + sine * height,
    height: sine * width + cosine * height,
  };
}

function unionRects(rectangles: DesignRect[]): DesignRect {
  if (rectangles.length === 0) {
    throw new Error("Cannot derive a bounding box from an empty rectangle collection.");
  }

  let left = rectangles[0].x;
  let top = rectangles[0].y;
  let right = rectangles[0].x + rectangles[0].width;
  let bottom = rectangles[0].y + rectangles[0].height;

  for (const rectangle of rectangles.slice(1)) {
    left = Math.min(left, rectangle.x);
    top = Math.min(top, rectangle.y);
    right = Math.max(right, rectangle.x + rectangle.width);
    bottom = Math.max(bottom, rectangle.y + rectangle.height);
  }

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function cubicValue(
  start: number,
  controlOne: number,
  controlTwo: number,
  end: number,
  t: number,
): number {
  const inverse = 1 - t;
  return (
    inverse * inverse * inverse * start +
    3 * inverse * inverse * t * controlOne +
    3 * inverse * t * t * controlTwo +
    t * t * t * end
  );
}

function cubicExtrema(
  start: number,
  controlOne: number,
  controlTwo: number,
  end: number,
): number[] {
  const a = -start + 3 * controlOne - 3 * controlTwo + end;
  const b = 2 * (start - 2 * controlOne + controlTwo);
  const c = controlOne - start;
  const roots: number[] = [];

  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) >= 1e-12) {
      roots.push(-c / b);
    }
  } else {
    const discriminant = b * b - 4 * a * c;
    if (discriminant >= 0) {
      const squareRoot = Math.sqrt(discriminant);
      roots.push((-b + squareRoot) / (2 * a));
      roots.push((-b - squareRoot) / (2 * a));
    }
  }

  return roots.filter((root) => root > 0 && root < 1);
}

function vectorPathBounds(subpaths: VectorSubpath[]): IntrinsicBox {
  const points: DesignPoint[] = [];

  const addPoint = (point: DesignPoint): void => {
    points.push(point);
  };

  const addSegment = (start: VectorAnchor, end: VectorAnchor): void => {
    const startPoint = start.point;
    const endPoint = end.point;
    const controlOne = start.outgoingHandle === null
      ? startPoint
      : {
          x: startPoint.x + start.outgoingHandle.x,
          y: startPoint.y + start.outgoingHandle.y,
        };
    const controlTwo = end.incomingHandle === null
      ? endPoint
      : {
          x: endPoint.x + end.incomingHandle.x,
          y: endPoint.y + end.incomingHandle.y,
        };

    addPoint(startPoint);
    addPoint(endPoint);

    for (const t of cubicExtrema(startPoint.x, controlOne.x, controlTwo.x, endPoint.x)) {
      addPoint({
        x: cubicValue(startPoint.x, controlOne.x, controlTwo.x, endPoint.x, t),
        y: cubicValue(startPoint.y, controlOne.y, controlTwo.y, endPoint.y, t),
      });
    }

    for (const t of cubicExtrema(startPoint.y, controlOne.y, controlTwo.y, endPoint.y)) {
      addPoint({
        x: cubicValue(startPoint.x, controlOne.x, controlTwo.x, endPoint.x, t),
        y: cubicValue(startPoint.y, controlOne.y, controlTwo.y, endPoint.y, t),
      });
    }
  };

  for (const subpath of subpaths) {
    for (const anchor of subpath.anchors) {
      addPoint(anchor.point);
    }

    for (let index = 0; index < subpath.anchors.length - 1; index += 1) {
      addSegment(subpath.anchors[index], subpath.anchors[index + 1]);
    }

    if (subpath.closed && subpath.anchors.length > 1) {
      addSegment(
        subpath.anchors[subpath.anchors.length - 1],
        subpath.anchors[0],
      );
    }
  }

  if (points.length === 0) {
    return { minX: 0, minY: 0, width: 0, height: 0 };
  }

  let minX = points[0].x;
  let maxX = points[0].x;
  let minY = points[0].y;
  let maxY = points[0].y;

  for (const point of points.slice(1)) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }

  return {
    minX,
    minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function frameLayout(
  layer: AuthoredDesignLayerRecord,
): FrameLayoutConfiguration | null {
  if (layer.kind === "frame" || layer.kind === "component-definition") {
    return layer.layout;
  }

  return null;
}

function authoredDimension(
  layer: AuthoredDesignLayerRecord,
  metric: IntrinsicBox,
  axis: "width" | "height",
): number {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "image":
      return layer.size[axis];
    case "group":
    case "line":
    case "vector-path":
    case "text":
    case "boolean":
    case "mask-group":
    case "component-instance":
      return metric[axis];
  }
}

function constrainPlacement(
  layer: AuthoredDesignLayerRecord,
  metric: IntrinsicBox,
  parentSize: DesignSize | null,
  originalParentSize: DesignSize | undefined,
): Placement {
  const { x, y } = layer.transform;
  const constraints = layer.responsiveRules?.constraints;
  if (parentSize === null || originalParentSize === undefined || constraints === undefined) {
    return { x, y, width: metric.width, height: metric.height };
  }
  const horizontal = constrainAxis(constraints.horizontal, x, metric.width, originalParentSize.width, parentSize.width);
  const vertical = constrainAxis(constraints.vertical, y, metric.height, originalParentSize.height, parentSize.height);
  return { x: horizontal.position, y: vertical.position, width: horizontal.size, height: vertical.size };
}

function nodeMatrix(
  parentMatrix: Matrix,
  placement: Placement,
  metric: IntrinsicBox,
  rotationDegrees: number,
): Matrix {
  const centerX = placement.width / 2;
  const centerY = placement.height / 2;

  return multiplyMatrices(
    parentMatrix,
    multiplyMatrices(
      translationMatrix(placement.x + centerX, placement.y + centerY),
      multiplyMatrices(
        rotationMatrix(rotationDegrees),
        translationMatrix(
          -(metric.minX + centerX),
          -(metric.minY + centerY),
        ),
      ),
    ),
  );
}

function autoLayoutPlacements(
  layout: AutoLayoutFrameConfiguration,
  frameWidth: number,
  frameHeight: number,
  children: AuthoredDesignLayerRecord[],
  getMetric: (layerId: AuthoredDesignLayerIdentity) => IntrinsicBox,
  textBounds: ExportTextBoundsResolver,
): Map<AuthoredDesignLayerIdentity, Placement> {
  const contentWidth =
    frameWidth - layout.padding.left - layout.padding.right;
  const contentHeight =
    frameHeight - layout.padding.top - layout.padding.bottom;
  const horizontal = layout.direction === "horizontal";
  const contentMain = horizontal ? contentWidth : contentHeight;
  const baseGap = layout.gap;

  const metrics = children.map((child) => getMetric(child.layerId));
  const widthModes = children.map((child) => sizingMode(child, "width"));
  const heightModes = children.map((child) => sizingMode(child, "height"));
  if (contentWidth < 0 && widthModes.includes("fill") || contentHeight < 0 && heightModes.includes("fill"))
    throw new Error("Auto layout padding leaves a negative dimension for a Fill child.");

  const widths = children.map((child, index) => {
    const mode = widthModes[index];
    if (mode === "fill") {
      return 0;
    }
    if (mode === "fixed") {
      return authoredDimension(child, metrics[index], "width");
    }
    return metrics[index].width;
  });

  const heights = children.map((child, index) => {
    const mode = heightModes[index];
    if (mode === "fill") {
      return 0;
    }
    if (mode === "fixed") {
      return authoredDimension(child, metrics[index], "height");
    }
    return metrics[index].height;
  });

  for (const [index, child] of children.entries()) {
    if (!horizontal && widthModes[index] === "fill") {
      widths[index] = contentWidth;
    }
    if (!horizontal && child.kind === "text" && (widthModes[index] === "fill" || child.widthMode === "fixed")) {
      heights[index] = child.fixedHeight ?? textBounds.resolveTextBounds(child.text, child.style, widths[index], child.fixedHeight, child.textRuns).height;
    }
  }

  const mainModes = horizontal ? widthModes : heightModes;
  const mainSizes = horizontal ? widths : heights;
  const mainFillCount = mainModes.filter((mode) => mode === "fill").length;
  const occupiedMain =
    mainSizes.reduce((sum, size) => sum + size, 0) +
    baseGap * Math.max(0, children.length - 1);
  const fillMainSize =
    mainFillCount === 0
      ? 0
      : (contentMain - occupiedMain) / mainFillCount;
  if (mainFillCount > 0 && (!Number.isFinite(fillMainSize) || fillMainSize <= 0))
    throw new Error("Auto layout produces a nonpositive Fill child size.");

  for (let index = 0; index < children.length; index += 1) {
    if (mainModes[index] === "fill") {
      mainSizes[index] = fillMainSize;
    }

    if (horizontal && heightModes[index] === "fill") {
      heights[index] = contentHeight;
    }
  }

  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    if (horizontal && child.kind === "text" && heightModes[index] !== "fill") {
      heights[index] = child.fixedHeight ?? textBounds.resolveTextBounds(
        child.text,
        child.style,
        widths[index], child.fixedHeight, child.textRuns,
      ).height;
    }
  }

  const totalMain =
    mainSizes.reduce((sum, size) => sum + size, 0) +
    baseGap * Math.max(0, children.length - 1);
  const remainingMain = mainFillCount === 0 ? contentMain - totalMain : 0;
  const mainOffset = autoLayoutLeadingOffset(layout.mainAxisAlignment, remainingMain, mainFillCount > 0);
  let distributedGap = 0;

  if (layout.mainAxisAlignment === "space-between" && children.length > 1) {
    distributedGap = Math.max(0, remainingMain) / (children.length - 1);
  }

  const placements = new Map<AuthoredDesignLayerIdentity, Placement>();
  let cursor = mainOffset;

  for (let index = 0; index < children.length; index += 1) {
    const childWidth = widths[index];
    const childHeight = heights[index];
    let x: number;
    let y: number;

    if (horizontal) {
      x = layout.padding.left + cursor;
      const crossSpace = contentHeight - childHeight;
      const crossOffset =
        layout.crossAxisAlignment === "center"
          ? crossSpace / 2
          : layout.crossAxisAlignment === "end"
            ? crossSpace
            : 0;
      y = layout.padding.top + crossOffset;
      cursor += childWidth + baseGap + distributedGap;
    } else {
      y = layout.padding.top + cursor;
      const crossSpace = contentWidth - childWidth;
      const crossOffset =
        layout.crossAxisAlignment === "center"
          ? crossSpace / 2
          : layout.crossAxisAlignment === "end"
            ? crossSpace
            : 0;
      x = layout.padding.left + crossOffset;
      cursor += childHeight + baseGap + distributedGap;
    }

    placements.set(children[index].layerId, {
      x,
      y,
      width: childWidth,
      height: childHeight,
    });
  }

  return placements;
}

export class ResponsiveLayoutProcessor_A {
  // 
  static async resolveCapturedLayout(
    snapshot: DesignCompositionSnapshot,
    textBounds: ExportTextBoundsResolver,
    rootSizes?: ReadonlyMap<string, Partial<DesignSize>>,
  ): Promise<Record<string, ResolvedCapturedLayerGeometry>> {
    const layers = Object.values(snapshot.layers);
    const layersById = new Map<AuthoredDesignLayerIdentity, AuthoredDesignLayerRecord>();
    const definitionsById = new Map<ComponentDefinitionIdentity, (typeof snapshot.componentDefinitions)[string]>();
    const childrenByParent = new Map<
      AuthoredDesignLayerIdentity,
      AuthoredDesignLayerRecord[]
    >();

    for (const layer of layers) {
      layersById.set(layer.layerId, layer);
      if (layer.parentLayerId !== null) {
        const siblings = childrenByParent.get(layer.parentLayerId) ?? [];
        siblings.push(layer);
        childrenByParent.set(layer.parentLayerId, siblings);
      }
    }

    for (const definition of Object.values(snapshot.componentDefinitions)) {
      definitionsById.set(definition.definitionId, definition);
    }

    for (const siblings of childrenByParent.values()) {
      siblings.sort((left, right) => left.siblingOrder - right.siblingOrder);
    }

    const getLayer = (layerId: AuthoredDesignLayerIdentity): AuthoredDesignLayerRecord => {
      const layer = layersById.get(layerId);
      if (layer === undefined) {
        throw new Error(`Captured composition references missing layer ${layerId}.`);
      }
      return layer;
    };

    const booleanGeometry = new PaperJsGeometryAdapter();
    const metricCache = new Map<AuthoredDesignLayerIdentity, IntrinsicBox>();
    const measuring = new Set<AuthoredDesignLayerIdentity>();

    const getMetric = (layerId: AuthoredDesignLayerIdentity): IntrinsicBox => {
      const cached = metricCache.get(layerId);
      if (cached !== undefined) {
        return cached;
      }
      if (measuring.has(layerId)) {
        throw new Error(`Captured layer geometry contains a cycle at ${layerId}.`);
      }

      measuring.add(layerId);
      const layer = getLayer(layerId);
      let metric: IntrinsicBox;

      switch (layer.kind) {
        case "frame":
        case "component-definition": {
          let width = layer.size.width;
          let height = layer.size.height;
          if (layer.layout.kind === "auto") {
            const children = (childrenByParent.get(layer.layerId) ?? [])
              .filter((child) => child.visible);
            const childMetrics = children.map((child) => getMetric(child.layerId));
            const main = layer.layout.direction === "horizontal";
            const parent = layer.parentLayerId === null ? undefined : layersById.get(layer.parentLayerId);
            const inFlow = participatesInAutoLayout(parent);
            const widthIsHug = (inFlow ? sizingMode(layer, "width") : layer.layout.widthSizing) === "hug";
            const heightIsHug = (inFlow ? sizingMode(layer, "height") : layer.layout.heightSizing) === "hug";
            const widthPadding = layer.layout.padding.left + layer.layout.padding.right;
            const heightPadding = layer.layout.padding.top + layer.layout.padding.bottom;
            if (
              (main && widthIsHug && children.some((child) => sizingMode(child, "width") === "fill")) ||
              (!main && heightIsHug && children.some((child) => sizingMode(child, "height") === "fill"))
            ) {
              throw new Error(`Frame ${layer.name} has a Hug/Fill sizing dependency cycle on its main axis.`);
            }
            const contentWidth = main
              ? childMetrics.reduce((sum, child) => sum + child.width, 0) +
                layer.layout.gap * Math.max(0, children.length - 1)
              : hugCrossAxisSize(
                childMetrics.filter((_, index) => sizingMode(children[index]!, "width") !== "fill").map((child) => child.width),
                children.length, width, widthPadding,
              );
            const contentHeight = main
              ? hugCrossAxisSize(
                childMetrics.filter((_, index) => sizingMode(children[index]!, "height") !== "fill").map((child) => child.height),
                children.length, height, heightPadding,
              )
              : childMetrics.reduce((sum, child) => sum + child.height, 0) +
                layer.layout.gap * Math.max(0, children.length - 1);

            if (widthIsHug) {
              width = Math.max(1, contentWidth + widthPadding);
            }
            if (heightIsHug) {
              height = Math.max(1, contentHeight + heightPadding);
            }
          }
          metric = { minX: 0, minY: 0, width, height };
          break;
        }
        case "rectangle":
        case "ellipse":
        case "polygon":
        case "image":
          metric = {
            minX: 0,
            minY: 0,
            width: layer.size.width,
            height: layer.size.height,
          };
          break;
        case "line": {
          const minX = Math.min(layer.start.x, layer.end.x);
          const minY = Math.min(layer.start.y, layer.end.y);
          metric = {
            minX,
            minY,
            width: Math.abs(layer.end.x - layer.start.x),
            height: Math.abs(layer.end.y - layer.start.y),
          };
          break;
        }
        case "vector-path":
          metric = vectorPathBounds(layer.subpaths);
          break;
        case "group": {
          const children = childrenByParent.get(layer.layerId) ?? [];
          if (children.length === 0) {
            metric = { minX: 0, minY: 0, width: 0, height: 0 };
            break;
          }

          let minX = Number.POSITIVE_INFINITY;
          let minY = Number.POSITIVE_INFINITY;
          let maxX = Number.NEGATIVE_INFINITY;
          let maxY = Number.NEGATIVE_INFINITY;

          for (const child of children) {
            const childMetric = getMetric(child.layerId);
            const visual = rotatedSize(
              childMetric.width,
              childMetric.height,
              child.transform.rotationDegrees,
            );
            const left =
              child.transform.x + (childMetric.width - visual.width) / 2;
            const top =
              child.transform.y + (childMetric.height - visual.height) / 2;
            minX = Math.min(minX, left);
            minY = Math.min(minY, top);
            maxX = Math.max(maxX, left + visual.width);
            maxY = Math.max(maxY, top + visual.height);
          }

          metric = {
            minX,
            minY,
            width: maxX - minX,
            height: maxY - minY,
          };
          break;
        }
        case "boolean": {
          const bounds = booleanGeometry.getEditableLayerBounds(snapshot, layer.layerId);
          metric = { minX: bounds.x, minY: bounds.y, width: bounds.width, height: bounds.height };
          break;
        }
        case "mask-group":
          metric = getMetric(layer.boundaryLayerId);
          break;
        case "component-instance":
          if (layer.component.kind === "variant-member") {
            const family = snapshot.variantFamilies[layer.component.familyId];
            if (
              family === undefined ||
              !Object.hasOwn(family.memberValues, layer.component.memberId)
            ) {
              throw new Error(
                `Captured composition references missing variant member ${layer.component.memberId} in family ${layer.component.familyId}.`,
              );
            }
            const definitionId =
              family.definitionIdsByMemberId[layer.component.memberId];
            if (definitionId === undefined) {
              throw new Error(
                `Variant member ${layer.component.memberId} has no component definition mapping.`,
              );
            }
            const definition = definitionsById.get(definitionId);
            if (definition === undefined) {
              throw new Error(
                `Captured composition references missing component definition ${definitionId}.`,
              );
            }
            metric = getMetric(definition.rootLayerId);
          } else {
            const definition = definitionsById.get(layer.component.definitionId);
            if (definition === undefined) {
              throw new Error(
                `Captured composition references missing component definition ${layer.component.definitionId}.`,
              );
            }
            metric = getMetric(definition.rootLayerId);
          }
          if (layer.sizeOverride !== undefined) metric = { ...metric, ...layer.sizeOverride };
          break;
        case "text": {
          const size = textBounds.resolveTextBounds(
            layer.text,
            layer.style,
            layer.widthMode === "fixed" ? layer.fixedWidth : null, layer.fixedHeight, layer.textRuns,
          );
          metric = {
            minX: 0,
            minY: 0,
            width: size.width,
            height: size.height,
          };
          break;
        }
      }

      measuring.delete(layerId);
      metricCache.set(layerId, metric);
      return metric;
    };

    const boxes = new Map<AuthoredDesignLayerIdentity, DesignRect>();
    const resolvedGeometry = new Map<
      AuthoredDesignLayerIdentity,
      ResolvedCapturedLayerGeometry
    >();
    const visited = new Set<AuthoredDesignLayerIdentity>();
    const visiting = new Set<AuthoredDesignLayerIdentity>();

    const resolveLayer = (
      layerId: AuthoredDesignLayerIdentity,
      parentMatrix: Matrix,
      parentSize: DesignSize | null,
      placementOverride?: Placement,
      originalParentSize?: DesignSize,
    ): void => {
      if (visiting.has(layerId)) {
        throw new Error(`Captured layer hierarchy contains a cycle at ${layerId}.`);
      }
      if (visited.has(layerId)) {
        throw new Error(`Captured layer ${layerId} occurs more than once in the hierarchy.`);
      }

      visiting.add(layerId);
      const layer = getLayer(layerId);
      const metric = getMetric(layerId);
      let placement =
        placementOverride ??
        constrainPlacement(layer, metric, parentSize, originalParentSize);
      if (layer.kind === "text") {
        const textSize = textBounds.resolveTextBounds(
          layer.text,
          layer.style,
          placement.width, layer.fixedHeight, layer.textRuns,
        );
        if (
          placementOverride === undefined ||
          sizingMode(layer, "height") !== "fill"
        ) {
          const scaledHeight = parentSize !== null && originalParentSize !== undefined &&
            parentSize.height !== originalParentSize.height && layer.responsiveRules?.constraints?.vertical === "scale";
          placement = { ...placement, height: layer.fixedHeight === undefined ? textSize.height :
            scaledHeight ? placement.height : layer.fixedHeight };
        }
      }
      const worldMatrix = nodeMatrix(
        parentMatrix,
        placement,
        metric,
        layer.transform.rotationDegrees,
      );
      const ownBox = transformedRect(
        worldMatrix,
        metric.minX,
        metric.minY,
        placement.width,
        placement.height,
      );
      boxes.set(layerId, ownBox);
      resolvedGeometry.set(layerId, {
        bounds: ownBox,
        localBounds: {
          x: metric.minX,
          y: metric.minY,
          width: metric.width,
          height: metric.height,
        },
        size: { width: placement.width, height: placement.height },
        transform: worldMatrix,
      });

      const children = childrenByParent.get(layerId) ?? [];
      const layout = frameLayout(layer);
      const childPlacements =
        layout?.kind === "auto"
          ? autoLayoutPlacements(
              layout,
              placement.width,
              placement.height,
              children.filter((child) => child.visible),
              getMetric,
              textBounds,
            )
          : null;

      for (const child of children) {
        resolveLayer(
          child.layerId,
          worldMatrix,
          { width: placement.width, height: placement.height },
          childPlacements?.get(child.layerId),
          (layer.kind === "frame" || layer.kind === "component-definition") && layer.layout.kind === "free" ? layer.size : undefined,
        );
      }

      if (layer.kind === "group" && children.length > 0) {
        const groupBounds = unionRects(
          children.map((child) => boxes.get(child.layerId) as DesignRect),
        );
        boxes.set(layerId, groupBounds);
        const groupGeometry = resolvedGeometry.get(layerId);
        if (groupGeometry !== undefined) {
          groupGeometry.bounds = groupBounds;
        }
      }

      visiting.delete(layerId);
      visited.add(layerId);
    };

    const rootLayers = layers.filter((layer) => layer.parentLayerId === null);
    for (const root of rootLayers) {
      const size = rootSizes?.get(root.layerId);
      const placement = size === undefined ? undefined : {
        x: root.transform.x,
        y: root.transform.y,
        width: size.width ?? getMetric(root.layerId).width,
        height: size.height ?? getMetric(root.layerId).height,
      };
      resolveLayer(root.layerId, identityMatrix, null, placement);
    }

    if (visited.size !== layers.length) {
      throw new Error("Captured composition contains layers outside its rooted hierarchy.");
    }

    const refreshed = new Set<AuthoredDesignLayerIdentity>();
    const refreshing = new Set<AuthoredDesignLayerIdentity>();

    const refreshDerivedBox = (layerId: AuthoredDesignLayerIdentity): DesignRect => {
      const existing = boxes.get(layerId);
      if (existing === undefined) {
        throw new Error(`No resolved geometry exists for layer ${layerId}.`);
      }
      if (refreshed.has(layerId)) {
        return existing;
      }
      if (refreshing.has(layerId)) {
        throw new Error(`Derived layer geometry contains a cycle at ${layerId}.`);
      }

      refreshing.add(layerId);
      const layer = getLayer(layerId);
      let result = existing;

      if (layer.kind === "boolean") {
        const operands = layer.operandLayerIds.map(getLayer);
        const parent = layer.parentLayerId === null ? identityMatrix : resolvedGeometry.get(layer.parentLayerId)?.transform;
        if (parent === undefined) throw new Error("The Boolean parent has no resolved geometry.");
        result = booleanGeometry.getBooleanResultBounds(layer.operation, operands, parent, snapshot.layers);
      } else if (layer.kind === "mask-group") {
        result = refreshDerivedBox(layer.boundaryLayerId);
      } else if (layer.kind === "group") {
        const children = childrenByParent.get(layerId) ?? [];
        if (children.length > 0) {
          result = unionRects(children.map((child) => refreshDerivedBox(child.layerId)));
        }
      }

      boxes.set(layerId, result);
      const geometry = resolvedGeometry.get(layerId);
      if (geometry !== undefined) {
        geometry.bounds = result;
      }
      refreshing.delete(layerId);
      refreshed.add(layerId);
      return result;
    };

    for (const layer of layers) {
      refreshDerivedBox(layer.layerId);
    }

    const resolved: Record<string, ResolvedCapturedLayerGeometry> = {};
    for (const [layerId, box] of boxes) {
      const geometry = resolvedGeometry.get(layerId);
      if (geometry === undefined) {
        throw new Error(`No resolved transform exists for layer ${layerId}.`);
      }
      resolved[layerId] = { ...geometry, bounds: box };
    }
    return resolved;
  }
}
