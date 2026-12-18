import paper from "paper";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  BooleanGeometryOperation,
  DesignRect,
  DesignPoint,
  ParentRelativeLayerTransform,
  VectorSubpath,
} from "../../../apps/web/src/models/design-primitives";
import type { DesignCompositionSnapshot } from "../../../apps/web/src/models/design-composition";
import type {
  AuthoredBooleanLayer,
  AuthoredDesignLayerRecord,
  AuthoredEllipseLayer,
  AuthoredLayerBase,
  AuthoredPolygonLayer,
  AuthoredRectangleLayer,
  AuthoredVectorPathLayer,
} from "../../../apps/web/src/models/authored-design";

export type GeometryAdapterResult<T> =
  | { status: "success"; value: T }
  | { status: "failure"; reason: string };

export interface BooleanGeometryProposal {
  operation: BooleanGeometryOperation;
  subpaths: VectorSubpath[];
  empty: boolean;
}

export type GeometryEditProposal =
  | {
      kind: "vector";
      layer: AuthoredVectorPathLayer;
      subpaths: VectorSubpath[];
    }
  | {
      kind: "boolean";
      layer: AuthoredBooleanLayer;
      operands: AuthoredDesignLayerRecord[];
    };

export type AppliedGeometryEdit =
  | {
      kind: "vector";
      layer: AuthoredVectorPathLayer;
    }
  | {
      kind: "boolean";
      layer: AuthoredBooleanLayer;
      geometry: BooleanGeometryProposal;
    };

const PaperScope = paper.PaperScope;

type PaperScopeInstance = InstanceType<typeof PaperScope>;
type PaperPath = InstanceType<PaperScopeInstance["Path"]>;
type PaperCompoundPath = InstanceType<PaperScopeInstance["CompoundPath"]>;
type PaperPoint = InstanceType<PaperScopeInstance["Point"]>;
type PaperPathItem = ReturnType<PaperPath["unite"]>;

const MAX_APPROXIMATION_ERROR = 1.5;
const MIN_BOOLEAN_OPERANDS = 2;
const MAX_BOOLEAN_OPERANDS = 8;

type AffineTransform = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
};

const IDENTITY_TRANSFORM: AffineTransform = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
};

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
  const determinant = transform.a * transform.d - transform.b * transform.c;
  if (!Number.isFinite(determinant) || determinant === 0) {
    throw new TypeError("The layer hierarchy contains a non-invertible transform.");
  }

  return {
    a: transform.d / determinant,
    b: -transform.b / determinant,
    c: -transform.c / determinant,
    d: transform.a / determinant,
    e: (transform.c * transform.f - transform.d * transform.e) / determinant,
    f: (transform.b * transform.e - transform.a * transform.f) / determinant,
  };
}

export class PaperJsGeometryAdapter {
  /**
   * Resolves editable path data through Paper.js without mutating the source layer
   * or document. 
   */
  resolvePathProposal(
    vector: AuthoredVectorPathLayer,
    proposedSubpaths: VectorSubpath[],
  ): GeometryAdapterResult<AuthoredVectorPathLayer> {
    const validation = this.validateSubpaths(proposedSubpaths, false);
    if (validation !== null) {
      return { status: "failure", reason: validation };
    }

    const layer: AuthoredVectorPathLayer = {
      ...vector,
      subpaths: this.withPaperScope((scope) => {
        const item = this.paperItemFromSubpaths(scope, proposedSubpaths);
        return this.paperItemToSubpaths(scope, item);
      }),
    };

    return { status: "success", value: layer };
  }

  /**
   * Resizes editable vector geometry while retaining its anchor and handle
   * structure. The authored transform remains responsible for placement.
   */
  resizeVectorPath(
    vector: AuthoredVectorPathLayer,
    size: { width: number; height: number },
  ): GeometryAdapterResult<AuthoredVectorPathLayer> {
    if (
      !Number.isFinite(size.width) ||
      !Number.isFinite(size.height) ||
      size.width < 0 ||
      size.height < 0
    ) {
      return {
        status: "failure",
        reason: "Vector path dimensions must be finite and nonnegative.",
      };
    }

    let bounds: DesignRect;
    try {
      bounds = this.subpathBounds(vector.subpaths);
    } catch (error) {
      return {
        status: "failure",
        reason:
          error instanceof Error
            ? error.message
            : "Vector path bounds could not be calculated.",
      };
    }

    const scale = (current: number, next: number): number | null => {
      if (current === 0) {
        return next === 0 ? 1 : null;
      }
      return next / current;
    };
    const scaleX = scale(bounds.width, size.width);
    const scaleY = scale(bounds.height, size.height);
    if (scaleX === null || scaleY === null) {
      return {
        status: "failure",
        reason: "A zero-sized vector path cannot be resized to a nonzero dimension.",
      };
    }

    const point = (value: DesignPoint): DesignPoint => ({
      x: bounds.x + (value.x - bounds.x) * scaleX,
      y: bounds.y + (value.y - bounds.y) * scaleY,
    });
    const handle = (value: DesignPoint | null): DesignPoint | null =>
      value === null
        ? null
        : { x: value.x * scaleX, y: value.y * scaleY };
    const subpaths = vector.subpaths.map((subpath) => ({
      ...subpath,
      anchors: subpath.anchors.map((anchor) => ({
        ...anchor,
        point: point(anchor.point),
        incomingHandle: handle(anchor.incomingHandle),
        outgoingHandle: handle(anchor.outgoingHandle),
      })),
    }));

    return this.resolvePathProposal(vector, subpaths);
  }

  /**
   * Applies an already caller-validated edit to a returned proposal only.
   * This method never writes to authored document state. 
   */
  applyVectorOrBooleanEdit(
    proposal: GeometryEditProposal,
  ): GeometryAdapterResult<AppliedGeometryEdit> {
    if (proposal.kind === "vector") {
      const resolved = this.resolvePathProposal(
        proposal.layer,
        proposal.subpaths,
      );
      if (resolved.status === "failure") {
        return resolved;
      }

      return {
        status: "success",
        value: { kind: "vector", layer: resolved.value },
      };
    }

    const geometry = this.computeBoolean(
      proposal.layer.operation,
      proposal.operands,
    );
    if (geometry.status === "failure") {
      return geometry;
    }

    return {
      status: "success",
      value: {
        kind: "boolean",
        layer: proposal.layer,
        geometry: geometry.value,
      },
    };
  }

  /**
   * Computes preview geometry from the supplied current operands without
   * changing either the operands or the document. 
   */
  recomputeBooleanPreview(
    operation: BooleanGeometryOperation,
    operands: AuthoredDesignLayerRecord[],
  ): GeometryAdapterResult<BooleanGeometryProposal> {
    return this.computeBoolean(operation, operands);
  }

  /**
   * Subdivides the indexed Paper.js curve and returns editable path data.
   * segmentId is the zero-based curve index across the vector's subpaths.
   * pointerPosition is in the vector's parent coordinate space. 
   */
  insertAnchorOnCurve(
    vector: AuthoredVectorPathLayer,
    segmentId: number,
    pointerPosition: DesignPoint,
  ): GeometryAdapterResult<AuthoredVectorPathLayer> {
    const validation = this.validateSubpaths(vector.subpaths, false);
    if (validation !== null) {
      return { status: "failure", reason: validation };
    }

    if (!Number.isInteger(segmentId) || segmentId < 0) {
      return { status: "failure", reason: "The segment index is invalid." };
    }

    if (
      !Number.isFinite(pointerPosition.x) ||
      !Number.isFinite(pointerPosition.y)
    ) {
      return { status: "failure", reason: "The pointer position is invalid." };
    }

    const curveAddress = this.resolveCurveAddress(
      vector.subpaths,
      segmentId,
    );
    if (curveAddress === null) {
      return { status: "failure", reason: "The segment does not exist." };
    }

    const localPointer = this.toLayerLocalPoint(
      pointerPosition,
      vector.transform,
    );

    const subpaths = this.withPaperScope((scope) => {
      const paths = vector.subpaths.map((subpath) =>
        this.paperPathFromSubpath(scope, subpath),
      );
      const path = paths[curveAddress.subpathIndex];
      const curve = path.curves[curveAddress.curveIndex];
      const location = curve.getNearestLocation(
        new scope.Point(localPointer.x, localPointer.y),
      );

      if (location === null) {
        return null;
      }

      curve.divideAtTime(location.time);

      const item = this.paperItemFromPaths(scope, paths);
      return this.paperItemToSubpaths(scope, item);
    });

    if (subpaths === null) {
      return { status: "failure", reason: "The segment has no curve location." };
    }

    return {
      status: "success",
      value: { ...vector, subpaths },
    };
  }

  /**
   * Converts eligible primitive layers to editable path layers. Curved
   * boundaries use straight-segment approximations whose sagitta is at most
   * 1.5 design units. 
   */
  convertPrimitivesToPaths(
    selectedLayers: AuthoredDesignLayerRecord[],
  ): GeometryAdapterResult<AuthoredVectorPathLayer[]> {
    const converted: AuthoredVectorPathLayer[] = [];

    for (const layer of selectedLayers) {
      const conversion = this.convertPrimitive(layer);
      if (conversion.status === "failure") {
        return conversion;
      }
      converted.push(conversion.value);
    }

    return { status: "success", value: converted };
  }

  /**
   * Computes actual transformed fill geometry and returns it as editable paths.
   * Subtract uses the backmost operand; Exclude retains odd-coverage regions.
   * Empty geometry is a successful result. 
   */
  computeBoolean(
    operation: BooleanGeometryOperation,
    operands: AuthoredDesignLayerRecord[],
  ): GeometryAdapterResult<BooleanGeometryProposal> {
    if (
      operands.length < MIN_BOOLEAN_OPERANDS ||
      operands.length > MAX_BOOLEAN_OPERANDS
    ) {
      return {
        status: "failure",
        reason: "Boolean operations require between two and eight operands.",
      };
    }

    const first = operands[0];
    if (first === undefined) {
      return { status: "failure", reason: "No Boolean operands were supplied." };
    }

    if (
      operands.some(
        (operand) =>
          operand.pageId !== first.pageId ||
          operand.parentLayerId !== first.parentLayerId,
      )
    ) {
      return {
        status: "failure",
        reason: "Boolean operands must share a page and parent.",
      };
    }

    const orderedOperands = [...operands].sort(
      (left, right) =>
        left.siblingOrder - right.siblingOrder ||
        String(left.layerId).localeCompare(String(right.layerId)),
    );

    return this.withPaperScope((scope) => {
      const items: PaperPathItem[] = [];

      for (const operand of orderedOperands) {
        const geometry = this.createBooleanOperandGeometry(scope, operand);
        if (geometry.status === "failure") {
          return geometry;
        }
        items.push(geometry.value);
      }

      const result = this.applyBooleanOperation(operation, items);
      const subpaths = this.paperItemToSubpaths(scope, result);

      return {
        status: "success",
        value: {
          operation,
          subpaths,
          empty: subpaths.length === 0,
        },
      };
    });
  }

  /**
   * Resolves the derived paths of an authored Boolean layer from its retained
   * operands. The result is expressed in the Boolean layer's parent space,
   * matching the coordinate space used by computeBoolean and SVG rendering.
   */
  resolveBooleanGeometry(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
  ): VectorSubpath[];
  /** Resolves a Boolean operation over editable paths already in one space. */
  resolveBooleanGeometry(
    operation: BooleanGeometryOperation,
    operands: readonly VectorSubpath[][],
  ): VectorSubpath[];
  resolveBooleanGeometry(
    snapshotOrOperation: DesignCompositionSnapshot | BooleanGeometryOperation,
    layerIdOrOperands:
      | AuthoredDesignLayerIdentity
      | readonly VectorSubpath[][],
  ): VectorSubpath[] {
    if (typeof snapshotOrOperation === "string") {
      if (!Array.isArray(layerIdOrOperands)) {
        throw new TypeError("Boolean path operands must be supplied.");
      }
      return this.resolveBooleanPaths(
        snapshotOrOperation,
        layerIdOrOperands as readonly VectorSubpath[][],
      );
    }

    if (typeof layerIdOrOperands !== "string") {
      throw new TypeError("An authored Boolean layer identity is required.");
    }

    const layer = snapshotOrOperation.layers[layerIdOrOperands];
    if (layer === undefined || layer.kind !== "boolean") {
      throw new TypeError(
        `Layer ${layerIdOrOperands} is not an authored Boolean layer.`,
      );
    }

    const operands = layer.operandLayerIds.map((operandId) => {
      const operand = snapshotOrOperation.layers[operandId];
      if (operand === undefined) {
        throw new TypeError(`Boolean operand ${operandId} does not exist.`);
      }
      if (
        operand.pageId !== layer.pageId ||
        operand.parentLayerId !== layer.parentLayerId
      ) {
        throw new TypeError(
          "Boolean operands must share the authored Boolean layer's page and parent.",
        );
      }
      return operand;
    });
    const result = this.computeBoolean(layer.operation, operands);
    if (result.status === "failure") {
      throw new TypeError(result.reason);
    }

    return result.value.subpaths;
  }

  /**
   * Returns exact local path bounds for an editable vector or the derived
   * parent-space geometry of an authored Boolean layer.
   */
  getEditableLayerBounds(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
  ): DesignRect {
    const layer = snapshot.layers[layerId];
    if (layer === undefined) {
      throw new TypeError(`Layer ${layerId} does not exist.`);
    }

    if (layer.kind === "vector-path") {
      return this.subpathBounds(layer.subpaths);
    }
    if (layer.kind === "boolean") {
      return this.subpathBounds(this.resolveBooleanGeometry(snapshot, layerId));
    }

    throw new TypeError(
      `Layer ${layerId} does not contain editable path geometry.`,
    );
  }

  /**
   * Returns exact transformed bounds in the requested parent coordinate
   * space. Boolean results already include their operands' transforms, so
   * only the Boolean layer's parent-to-requested-space transform is applied.
   */
  getAuthoredLayerBounds(
    design: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    coordinateSpaceParentId: AuthoredDesignLayerIdentity | null,
  ): DesignRect {
    const layer = design.layers[layerId];
    if (layer === undefined) {
      throw new TypeError(`Layer ${layerId} does not exist.`);
    }

    let subpaths: VectorSubpath[];
    let sourceTransform: AffineTransform;
    if (layer.kind === "vector-path") {
      subpaths = layer.subpaths;
      sourceTransform = this.worldTransform(design, layerId);
    } else if (layer.kind === "boolean") {
      subpaths = this.resolveBooleanGeometry(design, layerId);
      sourceTransform = layer.parentLayerId === null
        ? IDENTITY_TRANSFORM
        : this.worldTransform(design, layer.parentLayerId);
    } else {
      throw new TypeError(
        `Layer ${layerId} does not contain editable path geometry.`,
      );
    }

    const parentTransform = coordinateSpaceParentId === null
      ? IDENTITY_TRANSFORM
      : this.worldTransform(design, coordinateSpaceParentId);
    const relativeTransform = multiplyTransforms(
      invertTransform(parentTransform),
      sourceTransform,
    );
    return this.subpathBounds(subpaths, relativeTransform);
  }

  /**
   * Converts computed Boolean geometry to editable compound-path data,
   * retaining the contour directions used to represent holes. The caller
   * decides whether an empty result is eligible for flattening. 
   */
  flattenBooleanResult(
    booleanGeometry: BooleanGeometryProposal,
  ): GeometryAdapterResult<VectorSubpath[]> {
    const validation = this.validateSubpaths(booleanGeometry.subpaths, true);
    if (validation !== null && booleanGeometry.subpaths.length > 0) {
      return { status: "failure", reason: validation };
    }

    if (booleanGeometry.subpaths.length === 0) {
      return { status: "success", value: [] };
    }

    return {
      status: "success",
      value: this.withPaperScope((scope) => {
        const item = this.paperItemFromSubpaths(
          scope,
          booleanGeometry.subpaths,
        );
        return this.paperItemToSubpaths(scope, item);
      }),
    };
  }

  private resolveBooleanPaths(
    operation: BooleanGeometryOperation,
    operands: readonly VectorSubpath[][],
  ): VectorSubpath[] {
    if (
      operands.length < MIN_BOOLEAN_OPERANDS ||
      operands.length > MAX_BOOLEAN_OPERANDS
    ) {
      throw new TypeError(
        "Boolean operations require between two and eight operands.",
      );
    }

    return this.withPaperScope((scope) => {
      const items = operands.map((subpaths) => {
        const validation = this.validateSubpaths([...subpaths], true);
        if (validation !== null) {
          throw new TypeError(validation);
        }
        return this.paperItemFromSubpaths(scope, [...subpaths]);
      });

      return this.paperItemToSubpaths(
        scope,
        this.applyBooleanOperation(operation, items),
      );
    });
  }

  private subpathBounds(
    subpaths: VectorSubpath[],
    transform: AffineTransform = IDENTITY_TRANSFORM,
  ): DesignRect {
    const validation = this.validateSubpaths(subpaths, false);
    if (validation !== null) {
      throw new TypeError(validation);
    }
    if (subpaths.every((subpath) => subpath.anchors.length === 0)) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }

    return this.withPaperScope((scope) => {
      const item = this.paperItemFromSubpaths(scope, subpaths);
      const rotationDegrees =
        (Math.atan2(transform.b, transform.a) * 180) / Math.PI;
      item.rotate(rotationDegrees, new scope.Point(0, 0));
      item.translate(new scope.Point(transform.e, transform.f));

      const bounds = item.bounds;
      const result = {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
      };
      if (
        !Number.isFinite(result.x) ||
        !Number.isFinite(result.y) ||
        !Number.isFinite(result.width) ||
        !Number.isFinite(result.height)
      ) {
        throw new TypeError("Editable path bounds are not finite.");
      }
      return result;
    });
  }

  private worldTransform(
    snapshot: DesignCompositionSnapshot,
    layerId: AuthoredDesignLayerIdentity,
    active = new Set<AuthoredDesignLayerIdentity>(),
  ): AffineTransform {
    if (active.has(layerId)) {
      throw new TypeError("The authored layer hierarchy contains a transform cycle.");
    }

    const layer = snapshot.layers[layerId];
    if (layer === undefined) {
      throw new TypeError(`Layer ${layerId} does not exist.`);
    }

    active.add(layerId);
    const parentTransform = layer.parentLayerId === null
      ? IDENTITY_TRANSFORM
      : this.worldTransform(snapshot, layer.parentLayerId, active);
    active.delete(layerId);

    const radians = (layer.transform.rotationDegrees * Math.PI) / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    return multiplyTransforms(parentTransform, {
      a: cosine,
      b: sine,
      c: -sine,
      d: cosine,
      e: layer.transform.x,
      f: layer.transform.y,
    });
  }

  private convertPrimitive(
    layer: AuthoredDesignLayerRecord,
  ): GeometryAdapterResult<AuthoredVectorPathLayer> {
    let subpaths: VectorSubpath[];
    let appearance: AuthoredVectorPathLayer["appearance"];

    switch (layer.kind) {
      case "rectangle": {
        const result = this.rectangleSubpath(layer);
        if (result.status === "failure") {
          return result;
        }
        subpaths = [result.value];
        appearance = layer.appearance;
        break;
      }
      case "ellipse": {
        const result = this.ellipseSubpath(layer);
        if (result.status === "failure") {
          return result;
        }
        subpaths = [result.value];
        appearance = layer.appearance;
        break;
      }
      case "polygon": {
        const result = this.polygonSubpath(layer);
        if (result.status === "failure") {
          return result;
        }
        subpaths = [result.value];
        appearance = layer.appearance;
        break;
      }
      case "line":
        subpaths = [
          {
            closed: false,
            anchors: [
              this.anchor(layer.start.x, layer.start.y),
              this.anchor(layer.end.x, layer.end.y),
            ],
          },
        ];
        appearance = {
          fill: null,
          stroke: layer.stroke,
          shadow: null,
        };
        break;
      default:
        return {
          status: "failure",
          reason: `Layer kind "${layer.kind}" cannot be converted to a vector path.`,
        };
    }

    const validation = this.validateSubpaths(subpaths, false);
    if (validation !== null) {
      return { status: "failure", reason: validation };
    }

    const pathLayer: AuthoredVectorPathLayer = {
      ...this.layerBase(layer),
      kind: "vector-path",
      subpaths: this.withPaperScope((scope) => {
        const item = this.paperItemFromSubpaths(scope, subpaths);
        return this.paperItemToSubpaths(scope, item);
      }),
      appearance,
    };

    return { status: "success", value: pathLayer };
  }

  private rectangleSubpath(
    layer: AuthoredRectangleLayer,
  ): GeometryAdapterResult<VectorSubpath> {
    const { width, height } = layer.size;
    if (!this.isPositiveFinite(width) || !this.isPositiveFinite(height)) {
      return {
        status: "failure",
        reason: "A rectangle must have finite positive dimensions.",
      };
    }

    const requestedRadius = layer.appearance.cornerRadius ?? 0;
    if (!Number.isFinite(requestedRadius)) {
      return {
        status: "failure",
        reason: "The rectangle corner radius must be finite.",
      };
    }

    const radius = Math.min(
      Math.max(0, requestedRadius),
      width / 2,
      height / 2,
    );

    if (radius === 0) {
      return {
        status: "success",
        value: {
          closed: true,
          anchors: [
            this.anchor(0, 0),
            this.anchor(width, 0),
            this.anchor(width, height),
            this.anchor(0, height),
          ],
        },
      };
    }

    const subdivisions = this.arcSubdivisions(radius);
    const corners = [
      { x: width - radius, y: radius, start: -Math.PI / 2 },
      { x: width - radius, y: height - radius, start: 0 },
      { x: radius, y: height - radius, start: Math.PI / 2 },
      { x: radius, y: radius, start: Math.PI },
    ];

    const anchors: AuthoredVectorPathLayer["subpaths"][number]["anchors"] = [];
    for (const corner of corners) {
      for (let index = 0; index <= subdivisions; index += 1) {
        const angle =
          corner.start + (Math.PI / 2) * (index / subdivisions);
        anchors.push(
          this.anchor(
            corner.x + radius * Math.cos(angle),
            corner.y + radius * Math.sin(angle),
          ),
        );
      }
    }

    return { status: "success", value: { closed: true, anchors } };
  }

  private ellipseSubpath(
    layer: AuthoredEllipseLayer,
  ): GeometryAdapterResult<VectorSubpath> {
    const { width, height } = layer.size;
    if (!this.isPositiveFinite(width) || !this.isPositiveFinite(height)) {
      return {
        status: "failure",
        reason: "An ellipse must have finite positive dimensions.",
      };
    }

    const radius = Math.max(width / 2, height / 2);
    const count = this.circleApproximationSegmentCount(radius);
    const anchors = Array.from({ length: count }, (_, index) => {
      const angle = (2 * Math.PI * index) / count;
      return this.anchor(
        width / 2 + (width / 2) * Math.cos(angle),
        height / 2 + (height / 2) * Math.sin(angle),
      );
    });

    return { status: "success", value: { closed: true, anchors } };
  }

  private polygonSubpath(
    layer: AuthoredPolygonLayer,
  ): GeometryAdapterResult<VectorSubpath> {
    const { width, height } = layer.size;
    if (!this.isPositiveFinite(width) || !this.isPositiveFinite(height)) {
      return {
        status: "failure",
        reason: "A polygon must have finite positive dimensions.",
      };
    }

    if (!Number.isInteger(layer.sides) || layer.sides < 3) {
      return {
        status: "failure",
        reason: "A polygon must have at least three integer sides.",
      };
    }

    const anchors = Array.from({ length: layer.sides }, (_, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / layer.sides;
      return this.anchor(
        width / 2 + (width / 2) * Math.cos(angle),
        height / 2 + (height / 2) * Math.sin(angle),
      );
    });

    return { status: "success", value: { closed: true, anchors } };
  }

  private createBooleanOperandGeometry(
    scope: PaperScopeInstance,
    layer: AuthoredDesignLayerRecord,
  ): GeometryAdapterResult<PaperPathItem> {
    let subpaths: VectorSubpath[];

    switch (layer.kind) {
      case "rectangle": {
        const result = this.rectangleSubpath(layer);
        if (result.status === "failure") {
          return result;
        }
        subpaths = [result.value];
        break;
      }
      case "ellipse": {
        const result = this.ellipseSubpath(layer);
        if (result.status === "failure") {
          return result;
        }
        subpaths = [result.value];
        break;
      }
      case "polygon": {
        const result = this.polygonSubpath(layer);
        if (result.status === "failure") {
          return result;
        }
        subpaths = [result.value];
        break;
      }
      case "vector-path": {
        const validation = this.validateSubpaths(layer.subpaths, true);
        if (validation !== null) {
          return { status: "failure", reason: validation };
        }
        subpaths = layer.subpaths;
        break;
      }
      default:
        return {
          status: "failure",
          reason: `Layer kind "${layer.kind}" is not a supported closed Boolean operand.`,
        };
    }

    const item = this.paperItemFromSubpaths(scope, subpaths);
    this.applyLayerTransform(scope, item, layer.transform);
    return { status: "success", value: item };
  }

  private applyBooleanOperation(
    operation: BooleanGeometryOperation,
    items: PaperPathItem[],
  ): PaperPathItem {
    switch (operation) {
      case "union": {
        let result = items[0];
        for (let index = 1; index < items.length; index += 1) {
          result = result.unite(items[index], { insert: false });
        }
        return result;
      }
      case "subtract": {
        let subtractor = items[1];
        for (let index = 2; index < items.length; index += 1) {
          subtractor = subtractor.unite(items[index], { insert: false });
        }
        return items[0].subtract(subtractor, { insert: false });
      }
      case "intersect": {
        let result = items[0];
        for (let index = 1; index < items.length; index += 1) {
          result = result.intersect(items[index], { insert: false });
        }
        return result;
      }
      case "exclude": {
        let result = items[0];
        for (let index = 1; index < items.length; index += 1) {
          result = result.exclude(items[index], { insert: false });
        }
        return result;
      }
    }
  }

  private validateSubpaths(
    subpaths: VectorSubpath[],
    requireClosed: boolean,
  ): string | null {
    for (const subpath of subpaths) {
      if (requireClosed && !subpath.closed) {
        return "Boolean geometry must contain only closed subpaths.";
      }

      const minimumAnchorCount = subpath.closed ? 3 : 2;
      if (subpath.anchors.length < minimumAnchorCount) {
        return subpath.closed
          ? "A closed subpath requires at least three anchors."
          : "An open subpath requires at least two anchors.";
      }

      for (const anchor of subpath.anchors) {
        if (
          !Number.isFinite(anchor.point.x) ||
          !Number.isFinite(anchor.point.y) ||
          (anchor.incomingHandle !== null &&
            (!Number.isFinite(anchor.incomingHandle.x) ||
              !Number.isFinite(anchor.incomingHandle.y))) ||
          (anchor.outgoingHandle !== null &&
            (!Number.isFinite(anchor.outgoingHandle.x) ||
              !Number.isFinite(anchor.outgoingHandle.y)))
        ) {
          return "Path anchors and handles must contain finite coordinates.";
        }
      }

      if (subpath.closed) {
        const distinctPoints = new Set(
          subpath.anchors.map(
            ({ point }) => `${point.x.toString()},${point.y.toString()}`,
          ),
        );
        if (distinctPoints.size < 3) {
          return "A closed subpath requires three distinct anchors.";
        }
      }
    }

    return null;
  }

  private resolveCurveAddress(
    subpaths: VectorSubpath[],
    segmentId: number,
  ): { subpathIndex: number; curveIndex: number } | null {
    let remaining = segmentId;

    for (
      let subpathIndex = 0;
      subpathIndex < subpaths.length;
      subpathIndex += 1
    ) {
      const subpath = subpaths[subpathIndex];
      const curveCount = subpath.closed
        ? subpath.anchors.length
        : subpath.anchors.length - 1;

      if (remaining < curveCount) {
        return { subpathIndex, curveIndex: remaining };
      }
      remaining -= curveCount;
    }

    return null;
  }

  private toLayerLocalPoint(
    point: DesignPoint,
    transform: ParentRelativeLayerTransform,
  ): DesignPoint {
    const radians = (transform.rotationDegrees * Math.PI) / 180;
    const translatedX = point.x - transform.x;
    const translatedY = point.y - transform.y;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);

    return {
      x: cosine * translatedX + sine * translatedY,
      y: -sine * translatedX + cosine * translatedY,
    };
  }

  private paperItemFromSubpaths(
    scope: PaperScopeInstance,
    subpaths: VectorSubpath[],
  ): PaperPathItem {
    const paths = subpaths.map((subpath) =>
      this.paperPathFromSubpath(scope, subpath),
    );
    return this.paperItemFromPaths(scope, paths);
  }

  private paperItemFromPaths(
    scope: PaperScopeInstance,
    paths: PaperPath[],
  ): PaperPathItem {
    if (paths.length === 0) {
      return new scope.Path();
    }
    if (paths.length === 1) {
      return paths[0];
    }

    const compound: PaperCompoundPath = new scope.CompoundPath("");
    for (const path of paths) {
      compound.addChild(path);
    }
    return compound;
  }

  private paperPathFromSubpath(
    scope: PaperScopeInstance,
    subpath: VectorSubpath,
  ): PaperPath {
    const path = new scope.Path();

    for (const anchor of subpath.anchors) {
      const incoming = anchor.incomingHandle;
      const outgoing = anchor.outgoingHandle;
      path.add(
        new scope.Segment(
          new scope.Point(anchor.point.x, anchor.point.y),
          new scope.Point(incoming?.x ?? 0, incoming?.y ?? 0),
          new scope.Point(outgoing?.x ?? 0, outgoing?.y ?? 0),
        ),
      );
    }

    path.closed = subpath.closed;
    return path;
  }

  private paperItemToSubpaths(
    scope: PaperScopeInstance,
    item: PaperPathItem,
  ): VectorSubpath[] {
    const paths: PaperPath[] = [];

    if (item instanceof scope.Path) {
      paths.push(item);
    } else if (item instanceof scope.CompoundPath) {
      for (const child of item.children) {
        if (!(child instanceof scope.Path)) {
          throw new TypeError("Paper.js returned a non-path compound child.");
        }
        paths.push(child);
      }
    } else {
      throw new TypeError("Paper.js returned an unsupported path item.");
    }

    return paths
      .filter((path) => path.segments.length > 0)
      .map((path) => ({
        closed: path.closed,
        anchors: path.segments.map((segment) => ({
          point: { x: segment.point.x, y: segment.point.y },
          incomingHandle: this.handlePoint(segment.handleIn),
          outgoingHandle: this.handlePoint(segment.handleOut),
          type: "corner" as const,
        })),
      }));
  }

  private handlePoint(point: PaperPoint): DesignPoint | null {
    if (point.x === 0 && point.y === 0) {
      return null;
    }
    return { x: point.x, y: point.y };
  }

  private applyLayerTransform(
    scope: PaperScopeInstance,
    item: PaperPathItem,
    transform: ParentRelativeLayerTransform,
  ): void {
    item.rotate(
      transform.rotationDegrees,
      new scope.Point(0, 0),
    );
    item.translate(new scope.Point(transform.x, transform.y));
  }

  private layerBase(layer: AuthoredLayerBase): AuthoredLayerBase;
  private layerBase(layer: AuthoredDesignLayerRecord): AuthoredLayerBase;
  private layerBase(
    layer: AuthoredLayerBase | AuthoredDesignLayerRecord,
  ): AuthoredLayerBase {
    const base: AuthoredLayerBase = {
      layerId: layer.layerId as AuthoredDesignLayerIdentity,
      pageId: layer.pageId as AuthoredDesignPageIdentity,
      parentLayerId: layer.parentLayerId,
      siblingOrder: layer.siblingOrder,
      name: layer.name,
      visible: layer.visible,
      locked: layer.locked,
      opacityPercent: layer.opacityPercent,
      transform: layer.transform,
    };

    if (layer.logicalDescendantId !== undefined) {
      base.logicalDescendantId = layer.logicalDescendantId;
    }
    if (layer.responsiveRules !== undefined) {
      base.responsiveRules = layer.responsiveRules;
    }

    return base;
  }

  private anchor(x: number, y: number): VectorSubpath["anchors"][number] {
    return {
      point: { x, y },
      incomingHandle: null,
      outgoingHandle: null,
      type: "corner",
    };
  }

  private arcSubdivisions(radius: number): number {
    const maximumAngle =
      4 *
      Math.asin(
        Math.sqrt(MAX_APPROXIMATION_ERROR / (2 * radius)),
      );
    return Math.max(1, Math.ceil((Math.PI / 2) / maximumAngle));
  }

  private circleApproximationSegmentCount(radius: number): number {
    if (radius <= MAX_APPROXIMATION_ERROR) {
      return 8;
    }

    const maximumAngle =
      4 *
      Math.asin(
        Math.sqrt(MAX_APPROXIMATION_ERROR / (2 * radius)),
      );
    return Math.max(8, Math.ceil((2 * Math.PI) / maximumAngle));
  }

  private isPositiveFinite(value: number): boolean {
    return Number.isFinite(value) && value > 0;
  }

  private withPaperScope<T>(
    work: (scope: PaperScopeInstance) => T,
  ): T {
    const scope = new PaperScope();
    scope.setup(new scope.Size(1, 1));

    try {
      return work(scope);
    } finally {
      scope.project.remove();
    }
  }
}

// 
