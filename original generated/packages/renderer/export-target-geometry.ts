import type {
  AuthoredDesignLayerIdentity,
} from "../design-core/types/domain-identities.js";
import type {
  DesignPoint,
  DesignRect,
  LayerStroke,
  ShapeAppearance,
} from "../design-core/types/design-geometry.js";
import type {
  AuthoredDesignLayerRecord,
} from "../design-core/types/design-layers.js";
import type {
  ResolvedCapturedLayerGeometry,
  ResolvedLayoutTransform,
} from "../design-core/layout/export-responsive-layout-processor.js";
import type {
  ResolvedComponentOccurrence,
} from "../design-core/types/reusable-components.js";

/** Captured layer tree and resolved data required to draw one export target. */
export interface ResolvedExportTarget {
  layer: AuthoredDesignLayerRecord;
  geometry: ResolvedCapturedLayerGeometry;
  /** Parent-space mapping used for derived Boolean path geometry. */
  parentTransform: ResolvedLayoutTransform;
  children: ResolvedExportTarget[];
  booleanOperands: AuthoredDesignLayerRecord[];
  /** Resolved component definition tree for an authored instance layer. */
  componentContent?: ResolvedExportTarget;
}

const identityTransform: ResolvedLayoutTransform = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
};

function multiplyTransforms(
  left: ResolvedLayoutTransform,
  right: ResolvedLayoutTransform,
): ResolvedLayoutTransform {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function invertTransform(
  transform: ResolvedLayoutTransform,
): ResolvedLayoutTransform {
  const determinant = transform.a * transform.d - transform.b * transform.c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
    throw new Error("Resolved component geometry has a singular transform.");
  }

  const a = transform.d / determinant;
  const b = -transform.b / determinant;
  const c = -transform.c / determinant;
  const d = transform.a / determinant;
  return {
    a,
    b,
    c,
    d,
    e: -(a * transform.e + c * transform.f),
    f: -(b * transform.e + d * transform.f),
  };
}

function transformBounds(
  bounds: DesignRect,
  transform: ResolvedLayoutTransform,
): DesignRect {
  const corners: DesignPoint[] = [
    { x: bounds.x, y: bounds.y },
    { x: bounds.x + bounds.width, y: bounds.y },
    { x: bounds.x, y: bounds.y + bounds.height },
    { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
  ].map((point) => ({
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  }));
  const left = Math.min(...corners.map((point) => point.x));
  const top = Math.min(...corners.map((point) => point.y));
  const right = Math.max(...corners.map((point) => point.x));
  const bottom = Math.max(...corners.map((point) => point.y));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function validateBounds(bounds: DesignRect): void {
  if (
    !Number.isFinite(bounds.x) ||
    !Number.isFinite(bounds.y) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height) ||
    bounds.width < 0 ||
    bounds.height < 0
  ) {
    throw new Error("An export target has invalid resolved bounds.");
  }
}

function unionBounds(bounds: DesignRect[]): DesignRect {
  const left = Math.min(...bounds.map((item) => item.x));
  const top = Math.min(...bounds.map((item) => item.y));
  const right = Math.max(...bounds.map((item) => item.x + item.width));
  const bottom = Math.max(...bounds.map((item) => item.y + item.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function shapeAppearance(layer: AuthoredDesignLayerRecord): ShapeAppearance | null {
  switch (layer.kind) {
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return layer.appearance;
    default:
      return null;
  }
}

export function exportLayerStroke(
  layer: AuthoredDesignLayerRecord,
): LayerStroke | null {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "image":
    case "line":
      return layer.stroke;
    default:
      return shapeAppearance(layer)?.stroke ?? null;
  }
}

export function exportLayerShadow(
  layer: AuthoredDesignLayerRecord,
) {
  return layer.kind === "frame" || layer.kind === "component-definition"
    ? layer.shadow
    : shapeAppearance(layer)?.shadow ??
        (layer.kind === "image" ? layer.shadow : null);
}

/** Builds the same resolved layer tree consumed by the export renderer. */
export function resolveExportTarget(
  layerId: AuthoredDesignLayerIdentity,
  layers: Record<string, AuthoredDesignLayerRecord>,
  capturedLayers: Record<string, AuthoredDesignLayerRecord>,
  resolvedLayout: Record<string, ResolvedCapturedLayerGeometry>,
  occurrencesByInstanceId: Map<string, ResolvedComponentOccurrence>,
  componentPath: ReadonlySet<string> = new Set(),
  layerPath: ReadonlySet<string> = new Set(),
): ResolvedExportTarget {
  const layer = layers[layerId] ?? capturedLayers[layerId];
  if (layer === undefined) {
    throw new Error(`Captured export target references missing layer ${layerId}.`);
  }
  const geometry = resolvedLayout[layerId];
  if (geometry === undefined) {
    throw new Error(`No resolved geometry exists for layer ${layerId}.`);
  }
  if (layerPath.has(layerId)) {
    throw new Error(`Captured export target hierarchy contains a cycle at ${layerId}.`);
  }

  const nextLayerPath = new Set(layerPath);
  nextLayerPath.add(layerId);
  const children = Object.values(layers)
    .filter((candidate) => candidate.parentLayerId === layerId)
    .sort(
      (left, right) =>
        left.siblingOrder - right.siblingOrder ||
        left.layerId.localeCompare(right.layerId),
    )
    .map((child) =>
      resolveExportTarget(
        child.layerId,
        layers,
        capturedLayers,
        resolvedLayout,
        occurrencesByInstanceId,
        componentPath,
        nextLayerPath,
      ),
    );

  const parentTransform =
    layer.parentLayerId === null
      ? identityTransform
      : resolvedLayout[layer.parentLayerId]?.transform;
  if (parentTransform === undefined) {
    throw new Error(
      `Resolved parent transform is missing for layer ${layer.layerId}.`,
    );
  }

  const booleanOperands =
    layer.kind === "boolean"
      ? layer.operandLayerIds.map((operandId) => {
          const operand = layers[operandId] ?? capturedLayers[operandId];
          if (operand === undefined) {
            throw new Error(`Boolean operand ${operandId} is missing from the captured composition.`);
          }
          return operand;
        })
      : [];

  let componentContent: ResolvedExportTarget | undefined;
  if (layer.kind === "component-instance") {
    const occurrence = occurrencesByInstanceId.get(layer.layerId);
    if (occurrence === undefined) {
      throw new Error(`Component instance ${layer.layerId} has no resolved captured occurrence.`);
    }
    if (componentPath.has(occurrence.definitionId)) {
      throw new Error(`Captured component definitions contain a cycle at ${occurrence.definitionId}.`);
    }
    const root = occurrence.definitionLayers.find(
      (candidate) => candidate.layerId === occurrence.rootLayerId,
    );
    if (root === undefined) {
      throw new Error(`Component occurrence ${layer.layerId} has no resolved definition root.`);
    }
    const componentLayers: Record<string, AuthoredDesignLayerRecord> = {
      ...capturedLayers,
    };
    for (const definitionLayer of occurrence.definitionLayers) {
      componentLayers[definitionLayer.layerId] = definitionLayer;
    }
    const nextComponentPath = new Set(componentPath);
    nextComponentPath.add(occurrence.definitionId);
    componentContent = resolveExportTarget(
      root.layerId,
      componentLayers,
      capturedLayers,
      resolvedLayout,
      occurrencesByInstanceId,
      nextComponentPath,
    );
  }

  return {
    layer,
    geometry,
    parentTransform,
    children,
    booleanOperands,
    ...(componentContent === undefined ? {} : { componentContent }),
  };
}

function expandPaintBounds(
  bounds: DesignRect,
  layer: AuthoredDesignLayerRecord,
  transform: ResolvedLayoutTransform,
): DesignRect {
  const strokeOutset = (exportLayerStroke(layer)?.width ?? 0) / 2;
  const strokeOutsetX =
    strokeOutset * Math.hypot(transform.a, transform.c);
  const strokeOutsetY =
    strokeOutset * Math.hypot(transform.b, transform.d);
  const shadow = exportLayerShadow(layer);
  const shadowBlur = (shadow?.blur ?? 0) * 1.5;
  const shadowBlurX =
    shadowBlur * Math.hypot(transform.a, transform.c);
  const shadowBlurY =
    shadowBlur * Math.hypot(transform.b, transform.d);
  const shadowX =
    transform.a * (shadow?.offsetX ?? 0) +
    transform.c * (shadow?.offsetY ?? 0);
  const shadowY =
    transform.b * (shadow?.offsetX ?? 0) +
    transform.d * (shadow?.offsetY ?? 0);
  const left =
    bounds.x - strokeOutsetX + Math.min(0, shadowX - shadowBlurX);
  const top =
    bounds.y - strokeOutsetY + Math.min(0, shadowY - shadowBlurY);
  const right =
    bounds.x + bounds.width + strokeOutsetX + Math.max(0, shadowX + shadowBlurX);
  const bottom =
    bounds.y + bounds.height + strokeOutsetY + Math.max(0, shadowY + shadowBlurY);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function getExportTargetPaintedBounds(
  target: ResolvedExportTarget,
): DesignRect | null {
  const layer = target.layer;
  if (!layer.visible) {
    return null;
  }
  const authoredBounds = target.geometry.bounds;
  validateBounds(authoredBounds);

  if (layer.kind === "frame" || layer.kind === "mask-group") {
    return authoredBounds;
  }

  if (layer.kind === "component-instance" && target.componentContent !== undefined) {
    const componentBounds = getExportTargetPaintedBounds(target.componentContent);
    if (componentBounds === null) {
      return null;
    }
    const componentToInstance = multiplyTransforms(
      target.geometry.transform,
      invertTransform(target.componentContent.geometry.transform),
    );
    return transformBounds(componentBounds, componentToInstance);
  }

  const childBounds = target.children.flatMap((child) => {
    const bounds = getExportTargetPaintedBounds(child);
    return bounds === null ? [] : [bounds];
  });
  if (layer.kind === "group" && childBounds.length === 0) {
    return null;
  }
  const bounds =
    layer.kind === "group" && childBounds.length > 0
      ? unionBounds(childBounds)
      : layer.kind === "component-definition" &&
          !layer.clipContent &&
          childBounds.length > 0
        ? unionBounds([authoredBounds, ...childBounds])
        : authoredBounds;
  const paintTransform =
    layer.kind === "boolean" ? target.parentTransform : target.geometry.transform;
  const rounded = expandPaintBounds(bounds, layer, paintTransform);
  const left = Math.floor(rounded.x);
  const top = Math.floor(rounded.y);
  const right = Math.ceil(rounded.x + rounded.width);
  const bottom = Math.ceil(rounded.y + rounded.height);
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

/** Matches the renderer's union viewport and empty-selection fallback. */
export function getExportTargetsPaintedBounds(
  targets: ResolvedExportTarget[],
): DesignRect {
  if (targets.length === 0) {
    throw new Error("At least one resolved export target is required.");
  }
  const painted = targets.flatMap((target) => {
    const bounds = getExportTargetPaintedBounds(target);
    return bounds === null ? [] : [bounds];
  });
  const bounds = painted.length > 0 ? painted : [{ x: 0, y: 0, width: 1, height: 1 }];
  bounds.forEach(validateBounds);
  const { x: left, y: top, width, height } = unionBounds(bounds);
  return {
    x: left,
    y: top,
    width: Math.max(1, width),
    height: Math.max(1, height),
  };
}
