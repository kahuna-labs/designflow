import { createRequire } from "node:module";
import { PaperJsGeometryAdapter } from "./geometry/paper-js-geometry-adapter.js";
import { SharedTextLayoutRules_A } from "../design-core/text/export-shared-text-layout-rules.js";
import type {
  CapturedImmutableImageSourceBytes,
  ExportSettings,
} from "../design-core/types/export-worker-contracts.js";
import type { TextLayoutResult } from "../design-core/types/design-text-layout.js";
import type {
  ResolvedComponentOccurrence,
} from "../design-core/types/reusable-components.js";
import type { AuthoredDesignLayerRecord } from "../design-core/types/design-layers.js";
import type {
  ResolvedLayoutTransform,
} from "../design-core/layout/export-responsive-layout-processor.js";
import type {
  DesignPoint,
  DesignRect,
  LayerFill,
  LayerStroke,
  ShapeAppearance,
  VectorSubpath,
} from "../design-core/types/design-geometry.js";
import {
  exportLayerShadow,
  exportLayerStroke,
  getExportTargetPaintedBounds,
  getExportTargetsPaintedBounds,
} from "./export-target-geometry.js";
import type { ResolvedExportTarget } from "./export-target-geometry.js";
export type { ResolvedExportTarget } from "./export-target-geometry.js";

const require = createRequire(import.meta.url);

export interface RenderInput {
  targets: ResolvedExportTarget[];
  settings: ExportSettings;
  sources: CapturedImmutableImageSourceBytes[];
  textLayouts: Record<string, TextLayoutResult>;
  componentOccurrences: ResolvedComponentOccurrence[];
}

interface RenderContext {
  sources: Map<string, ImageRenderSource>;
  textLayouts: Record<string, TextLayoutResult>;
  geometry: PaperJsGeometryAdapter;
  definitions: string[];
  nextDefinitionId: number;
  fontCache: Map<string, FontFace>;
}

interface ImageRenderSource {
  sourceId: string;
  mediaType: CapturedImmutableImageSourceBytes["mediaType"];
  bytes: Uint8Array;
}

interface SharpImagePipeline {
  rotate(): SharpImagePipeline;
  toBuffer(): Promise<Buffer>;
}

type SharpFactory = (input: Buffer) => SharpImagePipeline;

interface FontGlyph {
  path: { toSVG(): string };
}

interface FontPosition {
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}

interface FontRun {
  glyphs: FontGlyph[];
  positions: FontPosition[];
  advanceWidth: number;
}

interface FontFace {
  unitsPerEm: number;
  layout(text: string): FontRun;
}

interface FontKitModule {
  create(bytes: Uint8Array): FontFace;
}

interface ResvgResult {
  asPng(): Uint8Array;
}

interface ResvgInstance {
  render(): ResvgResult;
}

interface ResvgConstructor {
  new (svg: string): ResvgInstance;
}

interface PdfDocument {
  on(event: "data", listener: (chunk: Uint8Array) => void): this;
  on(event: "end", listener: () => void): this;
  on(event: "error", listener: (error: Error) => void): this;
  addPage(options: { size: [number, number]; margin: number }): this;
  end(): void;
}

interface PdfDocumentConstructor {
  new (options: { autoFirstPage: false; compress: boolean }): PdfDocument;
}

type SvgToPdf = (
  document: PdfDocument,
  svg: string,
  x: number,
  y: number,
  options?: { assumePt?: boolean },
) => void;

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

function numberText(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error("Resolved export geometry contains a non-finite number.");
  }
  return String(Object.is(value, -0) ? 0 : value);
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function colorText(color: {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}): string {
  const channel = (value: number): number =>
    Math.round(Math.max(0, Math.min(1, value)) * 255);
  return `rgba(${channel(color.red)},${channel(color.green)},${channel(color.blue)},${numberText(Math.max(0, Math.min(1, color.alpha)))})`;
}

function nextDefinitionId(context: RenderContext, prefix: string): string {
  context.nextDefinitionId += 1;
  return `${prefix}-${context.nextDefinitionId}`;
}

function fillPaint(fill: LayerFill | null, context: RenderContext): string {
  if (fill === null || !fill.enabled) {
    return "none";
  }
  if (fill.kind === "solid") {
    return colorText(fill.color);
  }

  const id = nextDefinitionId(context, "gradient");
  const stops = fill.stops
    .map(
      (stop) =>
        `<stop offset="${numberText(stop.positionPercent)}%" stop-color="${colorText(stop.color)}"/>`,
    )
    .join("");
  context.definitions.push(
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${numberText(fill.start.x)}" y1="${numberText(fill.start.y)}" x2="${numberText(fill.end.x)}" y2="${numberText(fill.end.y)}">${stops}</linearGradient>`,
  );
  return `url(#${id})`;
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

function layerFill(layer: AuthoredDesignLayerRecord): LayerFill | null {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return layer.background;
    default:
      return shapeAppearance(layer)?.fill ?? null;
  }
}

function strokeAttributes(stroke: LayerStroke | null): string {
  if (stroke === null) {
    return 'stroke="none"';
  }
  const dash =
    stroke.dash === null
      ? ""
      : ` stroke-dasharray="${numberText(stroke.dash.dashLength)} ${numberText(stroke.dash.gapLength)}"`;
  return `stroke="${colorText(stroke.color)}" stroke-width="${numberText(stroke.width)}"${dash}`;
}

function pathData(subpaths: VectorSubpath[]): string {
  const commands: string[] = [];
  for (const subpath of subpaths) {
    const first = subpath.anchors[0];
    if (first === undefined) {
      continue;
    }
    commands.push(`M ${numberText(first.point.x)} ${numberText(first.point.y)}`);
    for (let index = 1; index <= subpath.anchors.length; index += 1) {
      if (index === subpath.anchors.length && !subpath.closed) {
        break;
      }
      const start = subpath.anchors[index - 1];
      const end = subpath.anchors[index % subpath.anchors.length];
      if (start === undefined || end === undefined) {
        continue;
      }
      const one = start.outgoingHandle;
      const two = end.incomingHandle;
      if (one === null && two === null) {
        commands.push(`L ${numberText(end.point.x)} ${numberText(end.point.y)}`);
      } else {
        const controlOne: DesignPoint =
          one === null
            ? start.point
            : { x: start.point.x + one.x, y: start.point.y + one.y };
        const controlTwo: DesignPoint =
          two === null
            ? end.point
            : { x: end.point.x + two.x, y: end.point.y + two.y };
        commands.push(
          `C ${numberText(controlOne.x)} ${numberText(controlOne.y)} ${numberText(controlTwo.x)} ${numberText(controlTwo.y)} ${numberText(end.point.x)} ${numberText(end.point.y)}`,
        );
      }
    }
    if (subpath.closed) {
      commands.push("Z");
    }
  }
  return commands.join(" ");
}

function polygonPoints(width: number, height: number, sides: number): string {
  if (!Number.isInteger(sides) || sides < 3) {
    throw new Error("A polygon export target must have at least three sides.");
  }
  return Array.from({ length: sides }, (_, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / sides;
    const x = width / 2 + (width / 2) * Math.cos(angle);
    const y = height / 2 + (height / 2) * Math.sin(angle);
    return `${numberText(x)},${numberText(y)}`;
  }).join(" ");
}

function matrixAttribute(transform: ResolvedLayoutTransform): string {
  return `matrix(${numberText(transform.a)} ${numberText(transform.b)} ${numberText(transform.c)} ${numberText(transform.d)} ${numberText(transform.e)} ${numberText(transform.f)})`;
}

function localGeometryTransform(
  target: ResolvedExportTarget,
): ResolvedLayoutTransform {
  const { localBounds, size } = target.geometry;
  const scaleX = localBounds.width === 0 ? 1 : size.width / localBounds.width;
  const scaleY = localBounds.height === 0 ? 1 : size.height / localBounds.height;
  return {
    a: scaleX,
    b: 0,
    c: 0,
    d: scaleY,
    e: localBounds.x * (1 - scaleX),
    f: localBounds.y * (1 - scaleY),
  };
}

function shapeFilter(
  layer: AuthoredDesignLayerRecord,
  context: RenderContext,
): string | null {
  const shadow = exportLayerShadow(layer);
  if (shadow === null || shadow === undefined) {
    return null;
  }

  const id = nextDefinitionId(context, "shadow");
  context.definitions.push(
    `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feDropShadow dx="${numberText(shadow.offsetX)}" dy="${numberText(shadow.offsetY)}" stdDeviation="${numberText(shadow.blur / 2)}" flood-color="${colorText(shadow.color)}"/></filter>`,
  );
  return `filter="url(#${id})"`;
}

function effectiveTextLayout(
  layer: Extract<AuthoredDesignLayerRecord, { kind: "text" }>,
  target: ResolvedExportTarget,
  context: RenderContext,
): TextLayoutResult {
  const existing = context.textLayouts[layer.layerId];
  if (existing !== undefined && existing.text === layer.text) {
    return existing;
  }
  return SharedTextLayoutRules_A.resolveTextLayout(
    layer.text,
    layer.style,
    target.geometry.size.width,
  );
}

function fontForText(
  style: Extract<AuthoredDesignLayerRecord, { kind: "text" }>['style'],
  context: RenderContext,
): FontFace {
  const key = `${style.family}:${style.weight}:${style.italic ? "italic" : "normal"}`;
  const cached = context.fontCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const asset = SharedTextLayoutRules_A.getBundledFontAsset(style);
  const fontkit = require("fontkit") as FontKitModule;
  const font = fontkit.create(Buffer.from(asset.bytes));
  context.fontCache.set(key, font);
  return font;
}

function textPaths(
  layer: Extract<AuthoredDesignLayerRecord, { kind: "text" }>,
  target: ResolvedExportTarget,
  context: RenderContext,
): string {
  const layout = effectiveTextLayout(layer, target, context);
  const font = fontForText(layer.style, context);
  const scale = layer.style.fontSize / font.unitsPerEm;
  const paint = colorText(layer.style.color);
  const paths: string[] = [];

  for (const line of layout.lines) {
    const run = font.layout(line.text);
    const glyphCount = run.glyphs.length;
    const naturalWidth = run.advanceWidth * scale;
    const extraSpacing =
      glyphCount > 1 ? (line.width - naturalWidth) / (glyphCount - 1) : 0;
    let cursor = 0;

    run.glyphs.forEach((glyph, index) => {
      const position = run.positions[index];
      if (position === undefined) {
        throw new Error("Bundled font shaping returned incomplete glyph positions.");
      }
      const glyphPath = glyph.path.toSVG();
      if (glyphPath.length > 0) {
        const x = line.x + cursor + position.xOffset * scale;
        const y = line.baseline - position.yOffset * scale;
        paths.push(
          `<path d="${escapeXml(glyphPath)}" transform="translate(${numberText(x)} ${numberText(y)}) scale(${numberText(scale)} ${numberText(-scale)})" fill="${paint}"/>`,
        );
      }
      cursor += position.xAdvance * scale;
      if (index < glyphCount - 1) {
        cursor += extraSpacing;
      }
    });
  }

  return paths.join("");
}

function imageSourceSize(source: ImageRenderSource): DesignPoint {
  const bytes = source.bytes;
  if (source.mediaType === "image/png") {
    if (bytes.byteLength < 24) {
      throw new Error(`PNG source ${source.sourceId} is truncated.`);
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width === 0 || height === 0) {
      throw new Error(`PNG source ${source.sourceId} has invalid dimensions.`);
    }
    return { x: width, y: height };
  }

  let cursor = 2;
  while (cursor + 4 <= bytes.byteLength) {
    if (bytes[cursor] !== 0xff) {
      cursor += 1;
      continue;
    }
    while (cursor < bytes.byteLength && bytes[cursor] === 0xff) {
      cursor += 1;
    }
    if (cursor >= bytes.byteLength) {
      break;
    }
    const marker = bytes[cursor] as number;
    cursor += 1;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (cursor + 2 > bytes.byteLength) {
      break;
    }
    const segmentLength = ((bytes[cursor] as number) << 8) | (bytes[cursor + 1] as number);
    if (segmentLength < 2 || cursor + segmentLength > bytes.byteLength) {
      break;
    }
    const isStartOfFrame =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isStartOfFrame && segmentLength >= 7) {
      const height = ((bytes[cursor + 3] as number) << 8) | (bytes[cursor + 4] as number);
      const width = ((bytes[cursor + 5] as number) << 8) | (bytes[cursor + 6] as number);
      if (width > 0 && height > 0) {
        return { x: width, y: height };
      }
      break;
    }
    cursor += segmentLength;
  }
  throw new Error(`JPEG source ${source.sourceId} has no readable dimensions.`);
}

function renderImage(
  layer: Extract<AuthoredDesignLayerRecord, { kind: "image" }>,
  target: ResolvedExportTarget,
  context: RenderContext,
): string {
  const source = context.sources.get(layer.sourceId);
  if (source === undefined) {
    throw new Error(`Captured image source ${layer.sourceId} is missing.`);
  }
  const natural = imageSourceSize(source);
  const width = target.geometry.size.width;
  const height = target.geometry.size.height;
  const scale =
    layer.fitting === "contain"
      ? Math.min(width / natural.x, height / natural.y)
      : Math.max(width / natural.x, height / natural.y);
  const renderedWidth = natural.x * scale;
  const renderedHeight = natural.y * scale;
  const offsetX =
    layer.fitting === "cover"
      ? (renderedWidth - width) / 2 + layer.cropSourceOffset.x * scale
      : (renderedWidth - width) / 2;
  const offsetY =
    layer.fitting === "cover"
      ? (renderedHeight - height) / 2 + layer.cropSourceOffset.y * scale
      : (renderedHeight - height) / 2;
  const imageData = Buffer.from(source.bytes).toString("base64");
  const border =
    layer.stroke === null
      ? ""
      : `<rect x="0" y="0" width="${numberText(width)}" height="${numberText(height)}" fill="none" ${strokeAttributes(layer.stroke)}/>`;

  return `<svg x="0" y="0" width="${numberText(width)}" height="${numberText(height)}" viewBox="0 0 ${numberText(width)} ${numberText(height)}" overflow="hidden"><image x="${numberText(-offsetX)}" y="${numberText(-offsetY)}" width="${numberText(renderedWidth)}" height="${numberText(renderedHeight)}" href="data:${source.mediaType};base64,${imageData}" preserveAspectRatio="none"/>${border}</svg>`;
}

function shapeMarkup(
  target: ResolvedExportTarget,
  context: RenderContext,
): string {
  const layer = target.layer;
  const width = target.geometry.size.width;
  const height = target.geometry.size.height;
  const fill = fillPaint(layerFill(layer), context);
  const stroke = strokeAttributes(exportLayerStroke(layer));
  const common = `fill="${fill}" ${stroke}`;

  switch (layer.kind) {
    case "frame":
    case "component-definition":
      return `<rect x="0" y="0" width="${numberText(width)}" height="${numberText(height)}" rx="${numberText(layer.cornerRadius)}" ${common}/>`;
    case "rectangle":
      return `<rect x="0" y="0" width="${numberText(width)}" height="${numberText(height)}" rx="${numberText(layer.appearance.cornerRadius ?? 0)}" ${common}/>`;
    case "ellipse":
      return `<ellipse cx="${numberText(width / 2)}" cy="${numberText(height / 2)}" rx="${numberText(width / 2)}" ry="${numberText(height / 2)}" ${common}/>`;
    case "polygon":
      return `<polygon points="${polygonPoints(width, height, layer.sides)}" ${common}/>`;
    case "line":
      return `<line x1="${numberText(layer.start.x)}" y1="${numberText(layer.start.y)}" x2="${numberText(layer.end.x)}" y2="${numberText(layer.end.y)}" transform="${matrixAttribute(localGeometryTransform(target))}" ${strokeAttributes(layer.stroke)} fill="none"/>`;
    case "vector-path":
      return `<path d="${escapeXml(pathData(layer.subpaths))}" transform="${matrixAttribute(localGeometryTransform(target))}" fill-rule="evenodd" ${common}/>`;
    case "text":
      return textPaths(layer, target, context);
    case "image":
      return renderImage(layer, target, context);
    case "boolean": {
      const result = context.geometry.computeBoolean(layer.operation, target.booleanOperands);
      if (result.status === "failure") {
        throw new Error(result.reason);
      }
      return `<path d="${escapeXml(pathData(result.value.subpaths))}" fill-rule="evenodd" ${common}/>`;
    }
    case "group":
    case "mask-group":
    case "component-instance":
      return "";
  }
}

function clipShape(
  target: ResolvedExportTarget,
  transform: ResolvedLayoutTransform,
): string {
  const layer = target.layer;
  const width = target.geometry.size.width;
  const height = target.geometry.size.height;
  const matrix = matrixAttribute(transform);
  switch (layer.kind) {
    case "rectangle":
      return `<rect x="0" y="0" width="${numberText(width)}" height="${numberText(height)}" rx="${numberText(layer.appearance.cornerRadius ?? 0)}" transform="${matrix}"/>`;
    case "ellipse":
      return `<ellipse cx="${numberText(width / 2)}" cy="${numberText(height / 2)}" rx="${numberText(width / 2)}" ry="${numberText(height / 2)}" transform="${matrix}"/>`;
    case "polygon":
      return `<polygon points="${polygonPoints(width, height, layer.sides)}" transform="${matrix}"/>`;
    case "vector-path":
      return `<path d="${escapeXml(pathData(layer.subpaths))}" transform="${matrixAttribute(multiplyTransforms(transform, localGeometryTransform(target)))}"/>`;
    default:
      throw new Error(`Layer ${layer.layerId} cannot be used as an export mask boundary.`);
  }
}

function renderNode(
  target: ResolvedExportTarget,
  context: RenderContext,
  parentSpace: ResolvedLayoutTransform = identityTransform,
): string {
  const layer = target.layer;
  if (!layer.visible) {
    return "";
  }

  const transform = multiplyTransforms(
    parentSpace,
    layer.kind === "boolean" ? target.parentTransform : target.geometry.transform,
  );
  const filter = shapeFilter(layer, context);
  let ownContent = "";

  if (layer.kind === "mask-group") {
    const boundary = target.children.find(
      (child) => child.layer.layerId === layer.boundaryLayerId,
    );
    if (boundary === undefined) {
      throw new Error(`Mask boundary ${layer.boundaryLayerId} is missing from the captured target.`);
    }
    const maskId = nextDefinitionId(context, "mask");
    context.definitions.push(
      `<clipPath id="${maskId}" clipPathUnits="userSpaceOnUse">${clipShape(boundary, multiplyTransforms(parentSpace, boundary.geometry.transform))}</clipPath>`,
    );
    const contentIds = new Set(layer.contentLayerIds);
    const contents = target.children
      .filter((child) => contentIds.has(child.layer.layerId))
      .map((child) => renderNode(child, context, parentSpace))
      .join("");
    if (contentIds.size !== target.children.filter((child) => contentIds.has(child.layer.layerId)).length) {
      throw new Error(`Mask ${layer.layerId} references missing captured content.`);
    }
    ownContent = `<g clip-path="url(#${maskId})">${contents}</g>`;
  } else if (layer.kind === "component-instance") {
    if (target.componentContent === undefined) {
      throw new Error(`Component instance ${layer.layerId} has no resolved render content.`);
    }
    const definitionRootTransform = target.componentContent.geometry.transform;
    const componentSpace = multiplyTransforms(
      transform,
      invertTransform(definitionRootTransform),
    );
    ownContent = renderNode(target.componentContent, context, componentSpace);
  } else {
    const content = shapeMarkup(target, context);
    if (content.length > 0) {
      ownContent = `<g transform="${matrixAttribute(transform)}"${filter === null ? "" : ` ${filter}`}>${content}</g>`;
    }

    if (target.children.length > 0) {
      const children = target.children
        .map((child) => renderNode(child, context, parentSpace))
        .join("");
      if (
        (layer.kind === "frame" || layer.kind === "component-definition") &&
        layer.clipContent
      ) {
        const clipId = nextDefinitionId(context, "frame-clip");
        context.definitions.push(
          `<clipPath id="${clipId}" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="${numberText(target.geometry.size.width)}" height="${numberText(target.geometry.size.height)}" rx="${numberText(layer.cornerRadius)}" transform="${matrixAttribute(transform)}"/></clipPath>`,
        );
        ownContent += `<g clip-path="url(#${clipId})">${children}</g>`;
      } else {
        ownContent += children;
      }
    }
  }

  if (ownContent.length === 0) {
    return "";
  }
  return `<g opacity="${numberText(Math.max(0, Math.min(1, layer.opacityPercent / 100)))}">${ownContent}</g>`;
}

function createSvg(
  targets: ResolvedExportTarget[],
  bounds: DesignRect,
  context: RenderContext,
  width: number,
  height: number,
  unit: "px" | "pt",
): string {
  const content = targets.map((target) => renderNode(target, context)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${numberText(width)}${unit}" height="${numberText(height)}${unit}" viewBox="${numberText(bounds.x)} ${numberText(bounds.y)} ${numberText(bounds.width)} ${numberText(bounds.height)}"><defs>${context.definitions.join("")}</defs>${content}</svg>`;
}

function collectReferencedImageSources(
  targets: ResolvedExportTarget[],
): Set<string> {
  const sourceIds = new Set<string>();
  const visit = (target: ResolvedExportTarget): void => {
    if (target.layer.kind === "image") {
      sourceIds.add(target.layer.sourceId);
    }
    target.children.forEach(visit);
    if (target.componentContent !== undefined) {
      visit(target.componentContent);
    }
  };
  targets.forEach(visit);
  return sourceIds;
}

async function makeContext(input: RenderInput): Promise<RenderContext> {
  const sources = new Map<string, ImageRenderSource>();
  for (const source of input.sources) {
    if (sources.has(source.sourceId)) {
      throw new Error(`Captured image source ${source.sourceId} was supplied more than once.`);
    }
    sources.set(source.sourceId, {
      sourceId: source.sourceId,
      mediaType: source.mediaType,
      bytes: source.bytes,
    });
  }

  const referencedSources = collectReferencedImageSources(input.targets);
  if (referencedSources.size > 0) {
    const sharp = require("sharp") as SharpFactory;
    for (const sourceId of referencedSources) {
      const source = sources.get(sourceId);
      if (source === undefined) {
        throw new Error(`Captured image source ${sourceId} is missing.`);
      }
      // Orient a request-local render copy to match the dimensions and crop coordinates accepted by the server.
      const orientedBytes = await sharp(Buffer.from(source.bytes))
        .rotate()
        .toBuffer();
      sources.set(sourceId, { ...source, bytes: orientedBytes });
    }
  }

  return {
    sources,
    textLayouts: input.textLayouts,
    geometry: new PaperJsGeometryAdapter(),
    definitions: [],
    nextDefinitionId: 0,
    fontCache: new Map(),
  };
}

function renderPng(svg: string): Uint8Array {
  const module = require("@resvg/resvg-js") as { Resvg: ResvgConstructor };
  return new module.Resvg(svg).render().asPng();
}

async function renderPdf(input: RenderInput): Promise<Uint8Array> {
  const pdfModule = require("pdfkit") as PdfDocumentConstructor | { default: PdfDocumentConstructor };
  const pdfConstructor = "default" in pdfModule ? pdfModule.default : pdfModule;
  const converterModule = require("svg-to-pdfkit") as SvgToPdf | { default: SvgToPdf };
  const svgToPdf = typeof converterModule === "function" ? converterModule : converterModule.default;
  const context = await makeContext(input);
  const document = new pdfConstructor({ autoFirstPage: false, compress: true });
  const chunks: Uint8Array[] = [];

  return new Promise<Uint8Array>((resolve, reject) => {
    document.on("data", (chunk) => chunks.push(new Uint8Array(chunk)));
    document.on("error", reject);
    document.on("end", () => {
      const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      resolve(bytes);
    });

    void (async () => {
      try {
        for (const target of input.targets) {
          const bounds = getExportTargetPaintedBounds(target) ?? {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
          };
          const pageWidth = Math.max(1, bounds.width);
          const pageHeight = Math.max(1, bounds.height);
          document.addPage({ size: [pageWidth, pageHeight], margin: 0 });
          context.definitions.length = 0;
          context.nextDefinitionId = 0;
          const svg = createSvg(
            [target],
            { ...bounds, width: pageWidth, height: pageHeight },
            context,
            pageWidth,
            pageHeight,
            "pt",
          );
          svgToPdf(document, svg, 0, 0, { assumePt: true });
        }
        document.end();
      } catch (error: unknown) {
        try {
          document.end();
        } catch {
          // Preserve the render failure that caused PDF generation to stop.
        }
        reject(error);
      }
    })();
  });
}

export class DesignExportRenderer {
  static async renderCapturedTargets(input: RenderInput): Promise<Uint8Array> {
    // Component occurrences and their attached render trees must describe the same capture.
    const occurrenceIds = new Set(input.componentOccurrences.map((item) => item.instance.layerId));
    for (const target of input.targets) {
      if (target.layer.kind === "component-instance" && !occurrenceIds.has(target.layer.layerId)) {
        throw new Error(`Component instance ${target.layer.layerId} has no resolved occurrence.`);
      }
    }

    const bounds = getExportTargetsPaintedBounds(input.targets);
    if (input.settings.format === "pdf") {
      return renderPdf(input);
    }

    const context = await makeContext(input);
    if (input.settings.format === "svg") {
      return new TextEncoder().encode(
        createSvg(input.targets, bounds, context, bounds.width, bounds.height, "px"),
      );
    }

    const width = Math.max(1, Math.round(bounds.width * input.settings.scale));
    const height = Math.max(1, Math.round(bounds.height * input.settings.scale));
    const svg = createSvg(input.targets, bounds, context, width, height, "px");
    return renderPng(svg);
  }

  static renderTargets(input: RenderInput): Promise<Uint8Array> {
    return DesignExportRenderer.renderCapturedTargets(input);
  }
}
