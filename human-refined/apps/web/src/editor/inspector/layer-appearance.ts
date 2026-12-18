import type { CornerRadii } from "../../../../../packages/design-core/types/layer-compatibility.js";
import type { DesignPoint, GradientStop, LayerDropShadow, LayerFill, LayerStroke, SrgbColor } from "../../models/design-primitives";
import type { AuthoredComponentDefinitionLayer, AuthoredDesignLayerRecord, AuthoredFrameLayer, AuthoredRectangleLayer, AuthoredTextLayer } from "../../models/authored-design";
import { roundUpEditorNumber } from "../components/editor-number-format";

export type LinearGradientFill = Extract<LayerFill, { kind: "linear-gradient" }>;

export function orderedGradientStops(stops: GradientStop[]): GradientStop[] {
  return [...stops].sort((a, b) => a.positionPercent - b.positionPercent);
}

export function withGradientAxis(fill: LinearGradientFill, start: DesignPoint, end: DesignPoint): LinearGradientFill {
  if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-8) {
    throw new TypeError("Keep the two gradient endpoints separated.");
  }
  return { ...fill, start, end, angleDegrees: Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI };
}

export function moveGradientStop(stops: GradientStop[], index: number, position: number) {
  const stop = stops[index];
  if (stop === undefined || !Number.isFinite(position) || position < 0 || position > 100) {
    throw new TypeError("A gradient stop position must be between 0 and 100 percent.");
  }
  const moving = { ...stop, positionPercent: position };
  const ordered = orderedGradientStops(stops.map((entry, i) => i === index ? moving : entry));
  return { stops: ordered, index: ordered.indexOf(moving) };
}

export function gradientColorAt(stops: GradientStop[], position: number): SrgbColor {
  const rightIndex = stops.findIndex((stop) => stop.positionPercent >= position);
  const left = rightIndex > 0 ? stops[rightIndex - 1]! : stops[0]!;
  const right = rightIndex < 0 ? stops.at(-1)! : stops[rightIndex]!;
  if (rightIndex <= 0 || right.positionPercent === left.positionPercent) {
    return right.color;
  }
  const fraction = (position - left.positionPercent) / (right.positionPercent - left.positionPercent);
  const interpolate = (channel: keyof SrgbColor) => left.color[channel] + (right.color[channel] - left.color[channel]) * fraction;
  return { red: interpolate("red"), green: interpolate("green"), blue: interpolate("blue"), alpha: interpolate("alpha") };
}

export function colorToHex(color: SrgbColor): string {
  const channel = (value: number): string =>
    Math.round(Math.max(0, Math.min(1, value)) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${channel(color.red)}${channel(color.green)}${channel(color.blue)}`;
}

export function colorFromHex(value: string, alpha: number): SrgbColor | undefined {
  if (!/^#[0-9a-fA-F]{6}$/u.test(value)) {
    return undefined;
  }

  return {
    red: Number.parseInt(value.slice(1, 3), 16) / 255,
    green: Number.parseInt(value.slice(3, 5), 16) / 255,
    blue: Number.parseInt(value.slice(5, 7), 16) / 255,
    alpha,
  };
}

export function readLayerFill(
  layer: AuthoredDesignLayerRecord,
): LayerFill | null | undefined {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return layer.background;
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "boolean":
      return layer.appearance.fill;
    case "vector-path":
      return layer.subpaths.some((path) => path.closed) ? layer.appearance.fill : undefined;
    default:
      return undefined;
  }
}

function replaceLayerFill(
  layer: AuthoredDesignLayerRecord,
  fill: LayerFill | null,
): AuthoredDesignLayerRecord {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return { ...layer, background: fill };
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return {
        ...layer,
        appearance: { ...layer.appearance, fill },
      };
    default:
      throw new TypeError(
        `Layer kind ${layer.kind} does not support a fill property.`,
      );
  }
}

export function readLayerStroke(
  layer: AuthoredDesignLayerRecord,
): LayerStroke | null | undefined {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "line":
    case "image":
      return layer.stroke;
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return layer.appearance.stroke;
    default:
      return undefined;
  }
}

function replaceLayerStroke(
  layer: AuthoredDesignLayerRecord,
  stroke: LayerStroke | null,
): AuthoredDesignLayerRecord {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return { ...layer, stroke };
    case "line":
      if (stroke === null) {
        throw new TypeError("A line layer requires a stroke.");
      }
      return { ...layer, stroke };
    case "image":
      return { ...layer, stroke };
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return { ...layer, appearance: { ...layer.appearance, stroke } };
    default:
      throw new TypeError(`Layer kind ${layer.kind} does not support a stroke.`);
  }
}

export function readLayerShadow(
  layer: AuthoredDesignLayerRecord,
): LayerDropShadow | null | undefined {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "image":
      return layer.shadow;
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return layer.appearance.shadow;
    default:
      return undefined;
  }
}

function replaceLayerShadow(
  layer: AuthoredDesignLayerRecord,
  shadow: LayerDropShadow | null,
): AuthoredDesignLayerRecord {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "image":
      return { ...layer, shadow };
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "vector-path":
    case "boolean":
      return { ...layer, appearance: { ...layer.appearance, shadow } };
    default:
      throw new TypeError(`Layer kind ${layer.kind} does not support a shadow.`);
  }
}

export function supportsCornerRadius(
  layer: AuthoredDesignLayerRecord,
): layer is
  | AuthoredFrameLayer
  | AuthoredComponentDefinitionLayer
  | AuthoredRectangleLayer {
  return (
    layer.kind === "frame" ||
    layer.kind === "component-definition" ||
    layer.kind === "rectangle"
  );
}

function replaceLayerCornerRadius(
  layer: AuthoredDesignLayerRecord,
  cornerRadius: number,
): AuthoredDesignLayerRecord {
  if (supportsCornerRadius(layer)) {
    if (!Number.isFinite(cornerRadius) || cornerRadius < 0) {
      throw new TypeError("Corner radius must be a finite number of zero or greater.");
    }

  }
  if (layer.kind === "frame" || layer.kind === "component-definition") {
    return { ...layer, cornerRadius };
  }
  if (layer.kind === "rectangle") {
    return {
      ...layer,
      appearance: { ...layer.appearance, cornerRadius },
    };
  }
  throw new TypeError(`Layer kind ${layer.kind} does not support a corner radius.`);
}

export type AppearanceColorTarget =
  | { kind: "solid-fill" }
  | { kind: "gradient-stop"; index: number }
  | { kind: "stroke" }
  | { kind: "shadow" }
  | { kind: "text" };

export type LayerAppearancePatch = {
  fill?: LayerFill | null;
  stroke?: LayerStroke | null;
  shadow?: LayerDropShadow | null;
  cornerRadius?: number;
  cornerRadii?: CornerRadii | null;
};

export function applyLayerAppearancePatch(
  layer: AuthoredDesignLayerRecord,
  patch: LayerAppearancePatch,
): AuthoredDesignLayerRecord {
  let updated = layer;
  if ("fill" in patch) {
    updated = replaceLayerFill(updated, patch.fill ?? null);
  }
  if ("stroke" in patch) {
    updated = replaceLayerStroke(updated, patch.stroke ?? null);
  }
  if ("shadow" in patch) {
    updated = replaceLayerShadow(updated, patch.shadow ?? null);
  }
  if (patch.cornerRadius !== undefined) {
    updated = replaceLayerCornerRadius(updated, patch.cornerRadius);
  }
  if ("cornerRadii" in patch && supportsCornerRadius(updated)) {
    if (updated.kind === "frame" || updated.kind === "component-definition") {
      const next = { ...updated }; if (patch.cornerRadii == null) delete next.cornerRadii; else next.cornerRadii = patch.cornerRadii; updated = next;
    } else if (updated.kind === "rectangle") {
      const appearance = { ...updated.appearance }; if (patch.cornerRadii == null) delete appearance.cornerRadii; else appearance.cornerRadii = patch.cornerRadii;
      updated = { ...updated, appearance };
    }
  }
  return updated;
}

export type AuthoredTextStyleEdit =
  | { property: "italic"; value: boolean }
  | { property: "horizontalAlignment"; value: AuthoredTextLayer["style"]["horizontalAlignment"] };

export function applyAuthoredTextStyleEdit(
  layer: AuthoredTextLayer,
  edit: AuthoredTextStyleEdit,
): AuthoredTextLayer {
  return {
    ...layer,
    style: { ...layer.style, [edit.property]: edit.value },
  };
}

export function applyAppearanceColorEdit(
  layer: AuthoredDesignLayerRecord,
  target: AppearanceColorTarget,
  color: SrgbColor,
): AuthoredDesignLayerRecord {
  if (target.kind === "text") {
    if (layer.kind !== "text") {
      throw new TypeError("Text color requires a text layer.");
    }
    return { ...layer, style: { ...layer.style, color } };
  }

  if (target.kind === "solid-fill") {
    const fill = readLayerFill(layer);
    if (fill?.kind !== "solid") {
      throw new TypeError("Solid fill color requires a solid fill.");
    }
    return replaceLayerFill(layer, { ...fill, color });
  }

  if (target.kind === "gradient-stop") {
    const fill = readLayerFill(layer);
    if (fill?.kind !== "linear-gradient" || fill.stops[target.index] === undefined) {
      throw new TypeError("Gradient color requires an existing gradient stop.");
    }
    const stops = fill.stops.map((stop, index) =>
      index === target.index ? { ...stop, color } : stop,
    );
    return replaceLayerFill(layer, { ...fill, stops });
  }

  if (target.kind === "stroke") {
    const stroke = readLayerStroke(layer);
    if (stroke === undefined || stroke === null) {
      throw new TypeError("Stroke color requires an enabled stroke.");
    }
    return replaceLayerStroke(layer, { ...stroke, color });
  }

  const shadow = readLayerShadow(layer);
  if (shadow === undefined || shadow === null) {
    throw new TypeError("Shadow color requires an enabled shadow.");
  }
  return replaceLayerShadow(layer, { ...shadow, color });
}

export function applyAppearanceNumericEdit(
  layer: AuthoredDesignLayerRecord,
  fieldId: string,
  value: number,
): AuthoredDesignLayerRecord {
  if (!Number.isFinite(value)) {
    throw new TypeError("Appearance values must be finite numbers.");
  }

  if (fieldId === "appearance.fill.angle") {
    const fill = readLayerFill(layer);
    if (fill?.kind !== "linear-gradient") {
      throw new TypeError("Gradient angle requires a linear gradient.");
    }
    const length = Math.hypot(fill.end.x - fill.start.x, fill.end.y - fill.start.y);
    const center = { x: (fill.start.x + fill.end.x) / 2, y: (fill.start.y + fill.end.y) / 2 };
    const radians = (value % 360) * Math.PI / 180;
    const dx = Math.cos(radians) * (length > 1e-8 ? length : 1) / 2;
    const dy = Math.sin(radians) * (length > 1e-8 ? length : 1) / 2;
    return replaceLayerFill(layer, withGradientAxis(fill, { x: center.x - dx, y: center.y - dy }, { x: center.x + dx, y: center.y + dy }));
  }

  const endpoint = /^appearance\.fill\.(start|end)\.(x|y)$/u.exec(fieldId);
  if (endpoint !== null) {
    const fill = readLayerFill(layer);
    if (fill?.kind !== "linear-gradient") {
      throw new TypeError("Gradient endpoints require a linear gradient.");
    }
    const pointName = endpoint[1] as "start" | "end";
    const coordinate = endpoint[2] as "x" | "y";
    const start = {
      ...fill.start,
      ...(pointName === "start" ? { [coordinate]: value } : {}),
    };
    const end = {
      ...fill.end,
      ...(pointName === "end" ? { [coordinate]: value } : {}),
    };
    return replaceLayerFill(layer, withGradientAxis(fill, start, end));
  }

  const stopPosition = /^appearance\.fill\.stop\.(\d+)\.position$/u.exec(fieldId);
  if (stopPosition !== null) {
    const fill = readLayerFill(layer);
    const index = Number(stopPosition[1]);
    if (fill?.kind !== "linear-gradient" || fill.stops[index] === undefined) {
      throw new TypeError("Gradient stop position requires an existing stop.");
    }
    return replaceLayerFill(layer, { ...fill, stops: moveGradientStop(fill.stops, index, value).stops });
  }

  if (fieldId === "appearance.cornerRadius") {
    return replaceLayerCornerRadius(layer, value);
  }

  if (fieldId === "appearance.stroke.width") {
    const stroke = readLayerStroke(layer);
    if (stroke === undefined || stroke === null || value < 0 || value > 32) {
      throw new TypeError("Stroke width must be between 0 and 32.");
    }
    return replaceLayerStroke(layer, { ...stroke, width: value });
  }

  if (
    fieldId === "appearance.stroke.dashLength" ||
    fieldId === "appearance.stroke.gapLength"
  ) {
    const stroke = readLayerStroke(layer);
    if (stroke === undefined || stroke === null || stroke.dash === null || value < 1 || value > 64) {
      throw new TypeError("Dash length and gap must be between 1 and 64.");
    }
    const dash =
      fieldId === "appearance.stroke.dashLength"
        ? { ...stroke.dash, dashLength: value }
        : { ...stroke.dash, gapLength: value };
    return replaceLayerStroke(layer, { ...stroke, dash });
  }

  if (fieldId.startsWith("appearance.shadow.")) {
    const shadow = readLayerShadow(layer);
    if (shadow === undefined || shadow === null) {
      throw new TypeError("Shadow values require an enabled shadow.");
    }
    if (fieldId === "appearance.shadow.blur" && (value < 0 || value > 32)) {
      throw new TypeError("Shadow blur must be between 0 and 32.");
    }
    if (fieldId !== "appearance.shadow.blur" && (value < -64 || value > 64)) {
      throw new TypeError("Shadow offsets must be between -64 and 64.");
    }
    const property = fieldId.slice("appearance.shadow.".length);
    if (property !== "offsetX" && property !== "offsetY" && property !== "blur") {
      throw new TypeError(`Unsupported shadow field ${fieldId}.`);
    }
    return replaceLayerShadow(layer, { ...shadow, [property]: value });
  }

  throw new TypeError(`Unsupported appearance field ${fieldId}.`);
}

