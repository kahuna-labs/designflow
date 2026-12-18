import { installedFontFamilies } from "../../../../packages/design-core/typography/server-font-library.js";
import { importPluginMetadata, importExportPresets } from "./figma-layer-metadata.js";
import { normalizedFontFamily } from "../../../../packages/design-core/typography/font-catalog.js";
import { normalizeMaskHierarchy } from "../../../../packages/design-core/scene/normalize-mask-hierarchy.js";
import { validLogicalDimensions } from "../../../../packages/design-core/geometry/logical-dimensions.js";
import { isCanvasScreen } from "../../../../packages/design-core/scene/canvas-sections.js";
import type { FigParseResult } from "@open-pencil/fig";
import type { NodeChange, Paint } from "@open-pencil/kiwi/fig/codec";
import type { FigmaCompatibilityReport } from "../../../../packages/design-core/types/figma-compatibility.js";
import type { AuthoredDesignLayerRecord, AuthoredLayerBase, DesignCompositionSnapshot, DesignPoint, DesignSize, FrameLayoutConfiguration, LayerDropShadow, LayerFill, LayerStroke, ShapeAppearance, SrgbColor, TextLayerStyle } from "../domain/designModels.js";
import type { AuthoredDesignLayerIdentity, AuthoredDesignPageIdentity, ComponentDefinitionIdentity, ComponentVariantFamilyIdentity, ComponentVariantMemberIdentity, ImageSourceIdentity, LogicalComponentDescendantIdentity, PrototypeInteractionIdentity } from "../domain/primitives.js";
import { finite, guid, IDENTITY, importVector, inverse, layerMatrix, layerTransform, matrix, multiply, record, transform } from "./figma-geometry.js";

export interface FigmaImageSource { sourceId: ImageSourceIdentity; width: number; height: number }
type Warn = (node: NodeChange, property: string, message: string, severity?: "info" | "warning") => void;
export const FIGMA_LIMITATIONS = [
  "Imported layers use DesignFlow's ordinary editor, document model, and undo/redo.",
  "DesignFlow preserves opaque plugin metadata, per-layer export presets, authored corner radii, independent corners, and inside/center/outside strokes. Extra paints, effects, and blends are reported.",
  "Text preserves font families, weights and supported character formatting. Missing font families can be installed from Google Fonts or replaced.",
  "Auto layout supports horizontal/vertical flow, Fixed/Hug/Fill, independent padding, gap, alignment, and space-between. Wrapping, grid layout, absolute flow children, and min/max sizing are reported.",
  "Linked components preserve supported text, solid-fill, image-source, and visibility overrides. Nested main components are placed on an editable Components page; unsupported instance scaling and override fields are reported.",
  "Prototype support is click navigation, back, overlays, close-overlay, and variant changes, with DesignFlow's supported animations. Other triggers and actions are reported.",
  "Perspective, skew on sized shapes/text/images, image adjustments, crop zoom, and variable/style bindings are outside DesignFlow's model. Supported resolved values are imported and limitations are reported.",
];
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
export function imageHash(value: unknown): string {
  if (typeof value === "string") return value.replace(/^images\//, "");
  const values = value instanceof Uint8Array ? value : Object.values(record(value));
  return Array.from(values, (byte) => finite(byte).toString(16).padStart(2, "0")).join("");
}
function color(value: unknown, opacity = 1): SrgbColor {
  const raw = record(value);
  return { red: clamp(finite(raw.r), 0, 1), green: clamp(finite(raw.g), 0, 1), blue: clamp(finite(raw.b), 0, 1), alpha: clamp(finite(raw.a, 1) * opacity, 0, 1) };
}
function selectedPaint(paints: Paint[] | undefined): Paint | undefined { return paints?.find((paint) => paint.visible !== false) ?? paints?.[0]; }
function fill(node: NodeChange, size: DesignSize, warn: Warn): LayerFill | null {
  const paints = node.fillPaints ?? node.backgroundPaints;
  const paint = selectedPaint(paints);
  if (paint === undefined) return null;
  if ((paints?.length ?? 0) > 1) warn(node, "fillPaints", "Only the first visible fill is supported by this layer's DesignFlow appearance.");
  if (paint.type === "SOLID") return { kind: "solid", enabled: paint.visible !== false, color: color(paint.color, paint.opacity ?? 1) };
  if (paint.type === "GRADIENT_LINEAR") {
    let start: DesignPoint = { x: 0, y: size.height / 2 }; let end: DesignPoint = { x: size.width, y: size.height / 2 };
    try {
      const gradient = inverse(matrix(paint.transform));
      const a = transform(gradient, { x: 0, y: 0.5 }); const b = transform(gradient, { x: 1, y: 0.5 });
      start = { x: a.x * size.width, y: a.y * size.height }; end = { x: b.x * size.width, y: b.y * size.height };
    } catch { warn(node, "fillPaints.transform", "The singular gradient transform was replaced with a horizontal gradient."); }
    const stops = (paint.stops ?? []).map((stop) => ({ positionPercent: clamp(stop.position * 100, 0, 100), color: color(stop.color, paint.opacity ?? 1) })).sort((a, b) => a.positionPercent - b.positionPercent);
    if (stops.length < 2) { warn(node, "fillPaints.stops", "The gradient has fewer than two stops; its resolved color was used."); return { kind: "solid", enabled: paint.visible !== false, color: stops[0]?.color ?? color(paint.color) }; }
    return { kind: "linear-gradient", enabled: paint.visible !== false, start, end, angleDegrees: Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI, stops };
  }
  if (paint.type !== "IMAGE") warn(node, "fillPaints.type", `${paint.type} fills are unsupported; the first available color was retained.`);
  return paint.type === "IMAGE" ? null : { kind: "solid", enabled: paint.visible !== false, color: color(paint.stops?.[0]?.color ?? paint.color, paint.opacity ?? 1) };
}
function stroke(node: NodeChange, warn: Warn): LayerStroke | null {
  const paint = selectedPaint(node.strokePaints);
  if (paint === undefined) return null;
  if ((node.strokePaints?.length ?? 0) > 1) warn(node, "strokePaints", "Only the first visible stroke is supported.");
  if (paint.type !== "SOLID") warn(node, "strokePaints.type", "DesignFlow strokes use a solid color; the first available stroke color was retained.");
  if (node.strokeCap !== undefined && !["NONE", "ROUND", "SQUARE"].includes(node.strokeCap)) warn(node, "strokeCap", `${node.strokeCap} stroke caps are unsupported; a butt cap was retained.`);
  if ((node.dashPattern?.length ?? 0) > 2) warn(node, "dashPattern", "Only the first dash and gap pair is supported.");
  return { cap: node.strokeCap === "ROUND" ? "round" : node.strokeCap === "SQUARE" ? "square" : "butt",
    alignment: node.strokeAlign === "INSIDE" ? "inside" : node.strokeAlign === "OUTSIDE" ? "outside" : "center",
    enabled: paint.visible !== false, color: color(paint.color ?? paint.stops?.[0]?.color, paint.opacity ?? 1), width: Math.max(0, finite(node.strokeWeight, 1)),
    dash: node.dashPattern?.length ? { dashLength: Math.max(0, finite(node.dashPattern[0])), gapLength: Math.max(0, finite(node.dashPattern[1], node.dashPattern[0])) } : null };
}
function shadow(node: NodeChange, warn: Warn): LayerDropShadow | null {
  const supported = node.effects?.filter((effect) => effect.type === "DROP_SHADOW") ?? [];
  for (const effect of node.effects ?? []) if (effect.type !== "DROP_SHADOW") warn(node, `effects.${effect.type}`, `${effect.type} effects are unsupported.`);
  if (supported.length > 1) warn(node, "effects", "Only the first outer shadow is supported.");
  const effect = supported.find((entry) => entry.visible !== false) ?? supported[0];
  if (effect === undefined) return null;
  if (effect.spread) warn(node, "effects.spread", "Shadow spread is unsupported.");
  return { enabled: effect.visible !== false, offsetX: finite(effect.offset?.x), offsetY: finite(effect.offset?.y), blur: Math.max(0, finite(effect.radius)), color: color(effect.color) };
}
function corners(node: NodeChange) {
  const radius = finite(node.cornerRadius);
  const values = [node.rectangleTopLeftCornerRadius, node.rectangleTopRightCornerRadius, node.rectangleBottomRightCornerRadius, node.rectangleBottomLeftCornerRadius];
  const independent = node.rectangleCornerRadiiIndependent === true || node.rectangleCornerRadiiIndependent === undefined && values.some(value => value !== undefined && value !== radius);
  return { cornerRadius: radius, ...(independent ? { cornerRadii: {
    topLeft: finite(values[0], radius), topRight: finite(values[1], radius),
    bottomRight: finite(values[2], radius), bottomLeft: finite(values[3], radius),
  } } : {}) };
}
function layout(node: NodeChange, children: NodeChange[], warn: Warn): FrameLayoutConfiguration {
  if (node.stackMode === undefined || node.stackMode === "NONE") return { kind: "free" };
  const unsupported = node.stackMode !== "HORIZONTAL" && node.stackMode !== "VERTICAL" || node.stackWrap === "WRAP" || children.some((child) => child.stackPositioning === "ABSOLUTE");
  if (unsupported) { warn(node, "stackMode", "This layout uses grid, wrapping, or absolute flow children. Saved positions were retained in a free-positioned frame."); return { kind: "free" }; }
  const direction = node.stackMode === "HORIZONTAL" ? "horizontal" : "vertical";
  const primary = String(node.stackPrimaryAlignItems ?? node.stackJustify ?? "MIN");
  const cross = String(node.stackCounterAlignItems ?? node.stackCounterAlign ?? "MIN");
  if (!["MIN", "CENTER", "MAX", "SPACE_BETWEEN"].includes(primary) || !["MIN", "CENTER", "MAX"].includes(cross)) {
    warn(node, "stackAlignment", "Unsupported layout alignment was retained as saved free-positioned geometry."); return { kind: "free" };
  }
  const sizing = (value: unknown): "fixed" | "hug" => value === "RESIZE_TO_FIT" || value === "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE" ? "hug" : "fixed";
  const base = finite(node.stackPadding);
  return { kind: "auto", direction, padding: { top: Math.max(0, finite(node.stackVerticalPadding, base)), right: Math.max(0, finite(node.stackPaddingRight, finite(node.stackHorizontalPadding, base))),
    bottom: Math.max(0, finite(node.stackPaddingBottom, finite(node.stackVerticalPadding, base))), left: Math.max(0, finite(node.stackHorizontalPadding, base)) }, gap: Math.max(0, finite(node.stackSpacing)),
    mainAxisAlignment: primary === "CENTER" ? "center" : primary === "MAX" ? "end" : primary === "SPACE_BETWEEN" ? "space-between" : "start",
    crossAxisAlignment: cross === "CENTER" ? "center" : cross === "MAX" ? "end" : "start",
    widthSizing: sizing(node.stackWidth ?? (direction === "horizontal" ? node.stackPrimarySizing : node.stackCounterSizing)),
    heightSizing: sizing(node.stackHeight ?? (direction === "horizontal" ? node.stackCounterSizing : node.stackPrimarySizing)) };
}
function decodeFontAxis(tag: number): string {
  return String.fromCharCode((tag >>> 24) & 255, (tag >>> 16) & 255, (tag >>> 8) & 255, tag & 255);
}

function textStyle(node: NodeChange): TextLayerStyle {
  const fontFamily = node.fontName?.family ?? "Liberation Sans";
  const family = /mono|courier|code/i.test(fontFamily) ? "monospace" : /serif|times|georgia/i.test(fontFamily) && !/sans/i.test(fontFamily) ? "serif" : "sans-serif";
  const fontStyleName = node.fontName?.style;
  const fontPostScriptName = node.fontName?.postscript;
  const namedWeight = /thin/iu.test(fontStyleName ?? "") ? 100
    : /extra[ -]?light|ultra[ -]?light/iu.test(fontStyleName ?? "") ? 200
    : /light/iu.test(fontStyleName ?? "") ? 300
    : /medium/iu.test(fontStyleName ?? "") ? 500
    : /semi[ -]?bold|demi[ -]?bold/iu.test(fontStyleName ?? "") ? 600
    : /extra[ -]?bold|ultra[ -]?bold/iu.test(fontStyleName ?? "") ? 800
    : /black|heavy/iu.test(fontStyleName ?? "") ? 900
    : /bold/iu.test(fontStyleName ?? "") ? 700 : 400;
  const fontSize = Math.max(0.01, finite(node.fontSize, 16));
  const lineHeightValue = finite(node.lineHeight?.value, 120);
  const lineHeight: TextLayerStyle["lineHeight"] = lineHeightValue <= 0 || !node.lineHeight || ["AUTO", "RAW"].includes(node.lineHeight.units)
    ? { unit: "auto" } : { unit: node.lineHeight.units === "PIXELS" ? "px" : "percent", value: lineHeightValue };
  const letterSpacing = node.letterSpacing?.units === "PERCENT" ? node.letterSpacing.value / 100 * fontSize : finite(node.letterSpacing?.value);
  const fontAxes = Object.fromEntries((node.fontVariations ?? []).flatMap((axis) => {
    const tag = axis.axisTag === undefined ? axis.axisName : decodeFontAxis(axis.axisTag);
    return tag && /^[A-Za-z0-9 ]{4}$/u.test(tag) && typeof axis.value === "number" && Number.isFinite(axis.value) ? [[tag, axis.value]] : [];
  }));
  const fontFeatures = Object.fromEntries([
    ...(node.toggledOnOTFeatures ?? []).map((tag) => [tag, true] as const),
    ...(node.toggledOffOTFeatures ?? []).map((tag) => [tag, false] as const),
  ].filter(([tag]) => /^[A-Za-z0-9 ]{4}$/u.test(tag)));
  const fontWeight = fontAxes.wght ?? node.fontWeight ?? namedWeight;
  return { family, fontFamily, fontStyleName, fontPostScriptName, fontWeight, weight: fontWeight >= 600 ? "bold" : "regular",
    italic: /italic|oblique/i.test(node.fontName?.style ?? ""), fontSize, lineHeightPercent: 120, lineHeight, letterSpacing,
    ...(Object.keys(fontAxes).length ? { fontAxes } : {}), ...(Object.keys(fontFeatures).length ? { fontFeatures } : {}),
    paragraphSpacing: Math.max(0, finite(node.paragraphSpacing)),
    decoration: node.textDecoration === "UNDERLINE" ? "underline" : node.textDecoration === "STRIKETHROUGH" ? "line-through" : "none",
    verticalAlignment: node.textAlignVertical === "CENTER" ? "center" : node.textAlignVertical === "BOTTOM" ? "bottom" : "top",
    horizontalAlignment: node.textAlignHorizontal === "JUSTIFIED" ? "justify" : node.textAlignHorizontal === "CENTER" ? "center" : node.textAlignHorizontal === "RIGHT" ? "right" : "left", color: color(selectedPaint(node.fillPaints)?.color, selectedPaint(node.fillPaints)?.opacity ?? 1) };
}

const UNSUPPORTED_FIELDS = ["cornerSmoothing", "paragraphIndent", "listSpacing", "minSize", "maxSize", "layoutGrids", "variableConsumptionMap", "parameterConsumptionMap", "variableData", "styleIdForText", "styleIdForFill", "styleIdForStrokeFill", "styleIdForEffect", "arcData"];
function meaningful(value: unknown): boolean { return value !== undefined && value !== null && value !== false && value !== 0 && value !== "NONE" && value !== "TOP" && (Array.isArray(value) ? value.length > 0 : typeof value === "object" ? Object.keys(value).length > 0 : true); }

export function importFigmaModel(parsed: FigParseResult, images: ReadonlyMap<string, FigmaImageSource>): { design: DesignCompositionSnapshot; report: FigmaCompatibilityReport } {
  const report: FigmaCompatibilityReport = { format: "fig", issues: [], limitations: FIGMA_LIMITATIONS, missingFonts: [] };
  const availableFonts = new Set(["Liberation Sans", "Liberation Serif", "Liberation Mono", ...installedFontFamilies().map((font) => font.name)].map(normalizedFontFamily));
  const missingFonts = new Set<string>();
  const issueKeys = new Set<string>();
  const warn: Warn = (node, property, message, severity = "warning") => {
    const sourceLayerId = guid(node.guid) ?? "document"; const key = `${sourceLayerId}:${property}:${message}`;
    if (issueKeys.has(key)) return; issueKeys.add(key);
    report.issues.push({ sourceLayerId, layerName: node.name ?? node.type ?? sourceLayerId, property, message, severity });
  };
  const nodes = new Map<string, NodeChange>();
  for (const node of parsed.nodeChanges) {
    const id = guid(node.guid); if (id === null) continue;
    if (node.phase === "REMOVED") nodes.delete(id); else nodes.set(id, { ...nodes.get(id), ...node });
  }
  if (nodes.size > 100_000) throw new Error("This Figma document exceeds the supported layer limit.");
  const children = new Map<string, NodeChange[]>();
  for (const node of nodes.values()) {
    const parent = guid(node.parentIndex?.guid); if (parent === null) continue;
    const list = children.get(parent) ?? []; list.push(node); children.set(parent, list);
  }
  for (const list of children.values()) list.sort((a, b) => {
    const left = a.parentIndex?.position ?? ""; const right = b.parentIndex?.position ?? "";
    return left < right ? -1 : left > right ? 1 : 0;
  });
  const canvases = [...nodes.values()].filter((node) => node.type === "CANVAS").sort((a, b) => (a.parentIndex?.position ?? "") < (b.parentIndex?.position ?? "") ? -1 : 1);
  if (canvases.length === 0) throw new Error("The Figma document has no pages.");
  const design: DesignCompositionSnapshot = { pages: canvases.map((node) => ({ ...importPluginMetadata(node), pageId: guid(node.guid)! as AuthoredDesignPageIdentity, name: node.internalOnly ? "Components" : node.name ?? "Page", guides: (Array.isArray(node.guides) ? node.guides : []).flatMap((raw, i) => {
    const guide = record(raw); return (guide.axis === "X" || guide.axis === "Y") && typeof guide.offset === "number" ? [{ guideId: `guide:${guid(guide.guid) ?? i}`, orientation: guide.axis === "X" ? "vertical" as const : "horizontal" as const, coordinate: guide.offset }] : [];
  }) })), layers: {}, imageSourceIds: [...new Set([...images.values()].map((image) => image.sourceId))], componentDefinitions: {}, variantFamilies: {}, prototype: { startFrameId: null, interactions: {} } };
  const documentNode = [...nodes.values()].find(node => node.type === "DOCUMENT");
  if (documentNode !== undefined) Object.assign(design, importPluginMetadata(documentNode));
  for (const canvas of canvases) if (canvas.internalOnly) warn(canvas, "internalOnly", "Figma's internal resource canvas is available as an editable Components page in DesignFlow.", "info");
  let componentPage = canvases.find((node) => node.internalOnly)?.guid;
  const componentPageId = (): AuthoredDesignPageIdentity => {
    if (componentPage === undefined) { componentPage = { sessionID: 0, localID: 2147483647 }; design.pages.push({ pageId: guid(componentPage)! as AuthoredDesignPageIdentity, name: "Components", guides: [] }); }
    return guid(componentPage)! as AuthoredDesignPageIdentity;
  };
  const definitionIds = new Map<string, ComponentDefinitionIdentity>();
  const variantBySymbol = new Map<string, { familyId: ComponentVariantFamilyIdentity; memberId: ComponentVariantMemberIdentity }>();
  for (const [id, node] of nodes) if (node.type === "SYMBOL") {
    const definitionId = `definition:${id}` as ComponentDefinitionIdentity; definitionIds.set(id, definitionId);
    const parent = nodes.get(guid(node.parentIndex?.guid) ?? "");
    design.componentDefinitions[definitionId] = { definitionId, rootLayerId: (parent?.type === "CANVAS" ? id : `${id}:definition`) as AuthoredDesignLayerIdentity };
  }
  for (const [id, node] of nodes) if (node.isStateGroup) {
    const variants = (children.get(id) ?? []).filter((child) => child.type === "SYMBOL");
    if (variants.length === 0) continue;
    const parsedNames = variants.map((variant) => (variant.name ?? "Variant").split(",").map((part) => part.trim().split("=")));
    const propertyName = parsedNames[0][0].length === 2 ? parsedNames[0][0][0] : "Variant";
    const familyId = `family:${id}` as ComponentVariantFamilyIdentity;
    const memberValues: Record<string, string> = {}; const definitionIdsByMemberId: Record<string, ComponentDefinitionIdentity> = {};
    for (const [index, variant] of variants.entries()) {
      const symbolId = guid(variant.guid)!; const memberId = symbolId as ComponentVariantMemberIdentity;
      memberValues[memberId] = parsedNames[index].length === 1 && parsedNames[index][0].length === 2 ? parsedNames[index][0][1] : variant.name ?? `Variant ${index + 1}`;
      definitionIdsByMemberId[memberId] = definitionIds.get(symbolId)!; variantBySymbol.set(symbolId, { familyId, memberId });
    }
    if (parsedNames.some((parts) => parts.length > 1)) warn(node, "stateGroupPropertyValueOrders", "Multiple variant axes were represented by one Variant property using complete variant names.");
    design.variantFamilies[familyId] = { familyId, name: node.name ?? "Variants", propertyName, memberValues, definitionIdsByMemberId, defaultMemberId: guid(variants[0].guid)! as ComponentVariantMemberIdentity };
  }
  const overrides = (node: NodeChange, symbolId: string): Extract<AuthoredDesignLayerRecord, { kind: "component-instance" }>["overrides"] => {
    const result = new Map<string, Extract<AuthoredDesignLayerRecord, { kind: "component-instance" }>["overrides"][number]>();
    const symbol = record(node.symbolData); const claims = Array.isArray(symbol.symbolOverrides) ? symbol.symbolOverrides : [];
    for (const raw of claims) {
      const claim = record(raw); const path = record(claim.guidPath).guids;
      const target = Array.isArray(path) ? guid(path[path.length - 1]) : guid(claim.guid);
      if (target === null || target === symbolId) {
        for (const field of Object.keys(claim)) if (!["guidPath", "guid", "name", "visible", "size"].includes(field) &&
          !(claim.size !== undefined && ["stackPrimarySizing", "stackCounterSizing"].includes(field))) {
          warn(node, `symbolOverrides.${field}`, "This root-component override field is unsupported by DesignFlow.");
        }
        continue;
      }
      const descendantId = target as LogicalComponentDescendantIdentity;
      const put = (override: typeof result extends Map<string, infer V> ? V : never): void => { result.set(`${target}:${override.property}`, override); };
      const characters = record(claim.textData).characters;
      if (typeof characters === "string") put({ descendantId, property: "text", value: characters });
      if (typeof claim.visible === "boolean") put({ descendantId, property: "visibility", value: claim.visible });
      const paint = selectedPaint(Array.isArray(claim.fillPaints) ? claim.fillPaints as Paint[] : undefined);
      if (paint?.type === "SOLID") put({ descendantId, property: "solid-fill", value: color(paint.color, paint.opacity ?? 1) });
      else if (paint?.type === "IMAGE") {
        const image = images.get(imageHash(paint.image?.hash));
        if (image !== undefined) put({ descendantId, property: "image-source", value: image.sourceId });
      }
      for (const field of Object.keys(claim)) if (!["guidPath", "guid", "name", "textData", "visible", "fillPaints"].includes(field)) warn(node, `symbolOverrides.${field}`, "This component override field is unsupported by DesignFlow.");
    }
    return [...result.values()];
  };
  const visiting = new Set<string>(); const visited = new Set<string>();
  const visit = (node: NodeChange, parentLayerId: AuthoredDesignLayerIdentity | null, pageId: AuthoredDesignPageIdentity, parentResidual = IDENTITY): void => {
    const sourceId = guid(node.guid)!;
    if (visiting.has(sourceId)) throw new Error("The Figma hierarchy contains a cycle.");
    if (visited.has(sourceId)) return;
    visiting.add(sourceId); visited.add(sourceId);
    if (node.type === "VARIABLE" || node.type === "VARIABLE_SET" || node.styleType !== undefined) { warn(node, "resource", "This style or variable resource is unsupported; supported resolved layer values are retained."); visiting.delete(sourceId); return; }
    const effective = multiply(parentResidual, matrix(node.transform));
    const own = layerTransform(effective); const residual = multiply(inverse(layerMatrix(own)), effective);
    const width = Math.hypot(residual.m00, residual.m10) * (node.size?.x ?? 100);
    const height = Math.hypot(residual.m01, residual.m11) * (node.size?.y ?? 100);
    const size = { width, height };
    if (!validLogicalDimensions(size)) throw new Error(`Figma layer ${node.name ?? sourceId} has invalid logical dimensions.`);
    if (Math.abs(residual.m01) > 1e-5 || Math.abs(residual.m10) > 1e-5 || residual.m00 < 0 || residual.m11 < 0) warn(node, "transform", "Skew or reflection is baked into vector geometry where possible; sized shapes, images, and text use DesignFlow's rotation and size representation.");
    const presets = importExportPresets(node, (property, message) => warn(node, property, message));
    const base: AuthoredLayerBase = { ...importPluginMetadata(node), ...(presets === undefined ? {} : { exportPresets: presets }), layerId: sourceId as AuthoredDesignLayerIdentity, pageId, parentLayerId, siblingOrder: 0, name: node.name ?? node.type ?? "Layer", visible: node.visible !== false, locked: node.locked === true, opacityPercent: clamp(finite(node.opacity, 1) * 100, 0, 100), transform: own };
    let rootSizeClaim: Partial<DesignSize> | undefined;
    if (node.type === "INSTANCE") {
      const symbol = record(node.symbolData); const symbolId = guid(symbol.symbolID);
      for (const raw of Array.isArray(symbol.symbolOverrides) ? symbol.symbolOverrides : []) {
        const claim = record(raw); const path = record(claim.guidPath).guids;
        if (Array.isArray(path) && path.length === 1 && guid(path[0]) === symbolId) {
          if (typeof claim.name === "string") base.name = claim.name;
          if (typeof claim.visible === "boolean") base.visible = claim.visible;
          const claimedWidth = finite(record(claim.size).x);
          const claimedHeight = finite(record(claim.size).y);
          const vertical = symbolId !== null && nodes.get(symbolId)?.stackMode === "VERTICAL";
          const primary = claim.stackPrimarySizing === "FIXED", cross = claim.stackCounterSizing === "FIXED";
          const widthOverridden = claimedWidth >= 1 && ((!primary && !cross) || (vertical ? cross : primary));
          const heightOverridden = claimedHeight >= 1 && ((!primary && !cross) || (vertical ? primary : cross));
          if (widthOverridden || heightOverridden) rootSizeClaim = {
            ...(widthOverridden ? { width: claimedWidth } : {}),
            ...(heightOverridden ? { height: claimedHeight } : {}),
          };
        }
      }
    }
    if (node.blendMode !== undefined && node.blendMode !== "NORMAL" && node.blendMode !== "PASS_THROUGH") warn(node, "blendMode", `${node.blendMode} blending is represented with normal compositing.`);
    for (const field of UNSUPPORTED_FIELDS) if (meaningful(node[field])) warn(node, field, `${field} is outside DesignFlow's editable model; supported resolved values are retained.`);
    const rawChildren = children.get(sourceId) ?? [];
    const frameFields = { size, background: fill(node, size, warn), stroke: stroke(node, warn), shadow: shadow(node, warn), ...corners(node), clipContent: node.clipsContent ?? node.frameMaskDisabled !== true, layout: layout(node, rawChildren, warn) };
    let layer: AuthoredDesignLayerRecord;
    const paints = node.fillPaints ?? node.backgroundPaints;
    const imagePaint = selectedPaint(paints);
    const isPrimitive = ["RECTANGLE", "ROUNDED_RECTANGLE", "ELLIPSE", "REGULAR_POLYGON"].includes(node.type ?? "");
    if (imagePaint?.type === "IMAGE" && isPrimitive) {
      const image = images.get(imageHash(imagePaint.image?.hash));
      if (image === undefined) throw new Error(`Image source for ${base.name} (${sourceId}) is missing from the Figma file.`);
      const fitting = imagePaint.imageScaleMode === "FIT" ? "contain" : "cover";
      const cropSourceOffset = { x: 0, y: 0 };
      if (imagePaint.imageScaleMode === "STRETCH" && imagePaint.transform !== undefined) {
        const scale = Math.max(size.width / image.width, size.height / image.height); const m = imagePaint.transform;
        cropSourceOffset.x = m.m02 * image.width - (image.width - size.width / scale) / 2;
        cropSourceOffset.y = m.m12 * image.height - (image.height - size.height / scale) / 2;
        if (Math.abs(m.m00 - size.width / (scale * image.width)) > 1e-4 || Math.abs(m.m11 - size.height / (scale * image.height)) > 1e-4 || Math.abs(m.m01) > 1e-5 || Math.abs(m.m10) > 1e-5) warn(node, "fillPaints.transform", "Crop translation is supported, but additional image zoom, skew, or rotation is not.");
      }
      if (imagePaint.imageScaleMode === "TILE" || imagePaint.rotation || meaningful(imagePaint.paintFilter)) warn(node, "fillPaints.image", "Tiling, image rotation, and image adjustments are unsupported; the image is an editable Cover/Contain layer.");
      layer = { ...base, kind: "image", sourceId: image.sourceId, size, fitting, cropSourceOffset, stroke: frameFields.stroke, shadow: frameFields.shadow, opacityPercent: base.opacityPercent * (imagePaint.visible === false ? 0 : imagePaint.opacity ?? 1) };
      if (node.type !== "RECTANGLE" && node.type !== "ROUNDED_RECTANGLE" || frameFields.cornerRadius > 0 || frameFields.cornerRadii !== undefined) {
        const boundaryId = `${sourceId}:boundary` as AuthoredDesignLayerIdentity; const imageId = `${sourceId}:image` as AuthoredDesignLayerIdentity;
        const appearance: ShapeAppearance = { fill: null, stroke: null, shadow: null, cornerRadius: frameFields.cornerRadius, cornerRadii: frameFields.cornerRadii };
        const boundary = node.type === "ELLIPSE" ? { ...base, layerId: boundaryId, kind: "ellipse" as const, size, appearance } : node.type === "REGULAR_POLYGON" ? { ...base, layerId: boundaryId, kind: "polygon" as const, size, sides: clamp(Math.round(finite(node.count, 3)), 3, 12), appearance } : { ...base, layerId: boundaryId, kind: "rectangle" as const, size, appearance };
        design.layers[boundaryId] = { ...boundary, opacityPercent: 100, name: `${base.name} boundary` };
        design.layers[imageId] = { ...layer, layerId: imageId, opacityPercent: imagePaint.opacity === undefined ? 100 : imagePaint.opacity * 100, name: `${base.name} image` };
        layer = { ...base, transform: { x: 0, y: 0, rotationDegrees: 0 }, kind: "mask-group", boundaryLayerId: boundaryId, contentLayerIds: [imageId] };
      }
    } else if (node.type === "SYMBOL") {
      const definitionId = definitionIds.get(sourceId)!;
      const rootId = design.componentDefinitions[definitionId].rootLayerId;
      if (parentLayerId !== null) {
        const variant = variantBySymbol.get(sourceId);
        layer = { ...base, kind: "component-instance", component: variant ? { kind: "variant-member", ...variant } : { kind: "definition", definitionId }, overrides: [] };
        design.layers[rootId] = { ...base, layerId: rootId, pageId: componentPageId(), parentLayerId: null, transform: { x: 0, y: 0, rotationDegrees: 0 }, name: `${base.name} (main)`, kind: "component-definition", definitionId, ...frameFields };
        for (const child of rawChildren) visit(child, rootId, componentPageId(), residual);
        warn(node, "componentDefinitionPlacement", "The nested main component is editable on the Components page. A linked instance preserves its original position and hierarchy.", "info");
      } else layer = { ...base, kind: "component-definition", definitionId, ...frameFields };
    } else if (node.type === "INSTANCE" && rawChildren.length === 0) {
      const symbolId = guid(record(node.symbolData).symbolID);
      if (symbolId === null || !definitionIds.has(symbolId)) throw new Error(`The component for instance ${base.name} (${sourceId}) is missing from the Figma file.`);
      const variant = variantBySymbol.get(symbolId);
      layer = { ...base, kind: "component-instance", component: variant ? { kind: "variant-member", ...variant } : { kind: "definition", definitionId: definitionIds.get(symbolId)! }, overrides: overrides(node, symbolId) };
      const original = nodes.get(symbolId);
      const primary = original?.stackMode === "HORIZONTAL";
      const widthHug = String(original?.stackWidth ?? (primary ? original?.stackPrimarySizing : original?.stackCounterSizing)).startsWith("RESIZE_TO_FIT");
      const heightHug = String(original?.stackHeight ?? (primary ? original?.stackCounterSizing : original?.stackPrimarySizing)).startsWith("RESIZE_TO_FIT");
      const uniformScale = finite(record(node.symbolData).uniformScaleFactor, 1);
      if (rootSizeClaim !== undefined) layer.sizeOverride = rootSizeClaim;
      else if (uniformScale === 1 && original?.size !== undefined) {
        const widthChanged = !widthHug && node.horizontalConstraint === "SCALE" && size.width >= 1 && Math.abs(original.size.x - size.width) > 0.01;
        const heightChanged = !heightHug && node.verticalConstraint === "SCALE" && size.height >= 1 && Math.abs(original.size.y - size.height) > 0.01;
        if (widthChanged || heightChanged) layer.sizeOverride = {
          ...(widthChanged ? { width: size.width } : {}),
          ...(heightChanged ? { height: size.height } : {}),
        };
      }
      if (uniformScale !== 1 ||
          (!widthHug && layer.sizeOverride?.width === undefined && Math.abs(finite(original?.size?.x) - size.width) > 0.01) ||
          (!heightHug && layer.sizeOverride?.height === undefined && Math.abs(finite(original?.size?.y) - size.height) > 0.01)) {
        warn(node, "symbolData.uniformScaleFactor", "Some of this instance's independent dimensions or scale could not be retained.");
      }
    } else if (node.type === "GROUP" || node.type === "INSTANCE" || node.type === "FRAME" && node.resizeToFit && !paints?.length && !node.strokePaints?.length && (node.stackMode === undefined || node.stackMode === "NONE")) {
      layer = { ...base, kind: "group" };
      if (node.type === "INSTANCE") warn(node, "symbolData", "Independent instance children were retained as an editable group because DesignFlow instances use linked descendants.");
    } else if (node.type === "FRAME" || node.type === "SECTION") {
      layer = { ...base, kind: "frame", ...frameFields };
      if (imagePaint?.type === "IMAGE") warn(node, "backgroundPaints.image", "Image backgrounds on frames are unsupported by DesignFlow's frame appearance.");
      if (node.type === "SECTION") layer = { ...layer, containerRole: "section", clipContent: false, layout: { kind: "free" } };
    } else if (node.type === "TEXT") {
      const text = node.textData?.characters ?? "";
      if (Array.from(text).length > 2000) throw new Error(`Text on ${base.name} exceeds DesignFlow's 2,000-character limit.`);
      const style = textStyle(node);
      const reportFont = (fontFamily: string | undefined) => {
        if (fontFamily && !availableFonts.has(normalizedFontFamily(fontFamily))) {
          if (!missingFonts.has(fontFamily)) warn(node, "fontName", `${fontFamily} is missing. Its identity was retained for installation or replacement.`);
          missingFonts.add(fontFamily);
        }
      };
      reportFont(style.fontFamily);
      const characterStyles = node.textData?.characterStyleIDs ?? [];
      const overrideStyles = new Map((node.textData?.styleOverrideTable ?? []).map((entry, index) => [entry.styleID ?? index + 1, entry]));
      const textRuns: NonNullable<Extract<AuthoredDesignLayerRecord, { kind: "text" }>["textRuns"]> = [];
      let start = 0;
      while (start < Math.min(text.length, characterStyles.length)) {
        const styleId = characterStyles[start];
        let end = start + 1;
        while (end < Math.min(text.length, characterStyles.length) && characterStyles[end] === styleId) end++;
        const override = styleId === undefined || styleId === 0 ? undefined : overrideStyles.get(styleId);
        if (override) {
          const nativeTextStyle = nodes.get(guid(record(override).inheritTextStyleID as NodeChange["guid"]) ?? "");
          const nativeFillStyle = nodes.get(guid(record(override).inheritFillStyleID as NodeChange["guid"]) ?? "");
          const merged = textStyle({ ...node, ...nativeTextStyle, ...(nativeFillStyle?.fillPaints ? { fillPaints: nativeFillStyle.fillPaints } : {}), ...override });
          reportFont(merged.fontFamily);
          textRuns.push({ start, end, style: merged });
        }
        start = end;
      }
      const autoWidth = node.textAutoResize === "WIDTH_AND_HEIGHT";
      layer = { ...base, kind: "text", text, style, widthMode: autoWidth ? "auto" : "fixed", fixedWidth: autoWidth ? null : size.width,
        ...(!autoWidth && node.textAutoResize !== "HEIGHT" ? { fixedHeight: size.height } : {}), ...(textRuns.length === 0 ? {} : { textRuns }) };
    } else if (node.type === "LINE") layer = { ...base, kind: "line", start: { x: 0, y: 0 }, end: transform(residual, { x: finite(node.size?.x), y: finite(node.size?.y) }, true), stroke: frameFields.stroke ?? { enabled: false, color: color(undefined), width: 1, dash: null } };
    else if (node.type === "BOOLEAN_OPERATION") layer = { ...base, kind: "boolean", operation: node.booleanOperation === "SUBTRACT" ? "subtract" : node.booleanOperation === "INTERSECT" ? "intersect" : node.booleanOperation === "XOR" ? "exclude" : "union", operandLayerIds: rawChildren.map((child) => guid(child.guid)! as AuthoredDesignLayerIdentity), appearance: { fill: frameFields.background, stroke: frameFields.stroke, shadow: frameFields.shadow } };
    else if (node.type === "VECTOR") {
      layer = { ...base, kind: "vector-path", subpaths: importVector(node, parsed.blobs, residual), appearance: { fill: frameFields.background, stroke: frameFields.stroke, shadow: frameFields.shadow } };
      const styles = record(node.vectorData).styleOverrideTable;
      if (Array.isArray(styles) && styles.some((style) => record(style).fillPaints !== undefined)) warn(node, "vectorData.styleOverrideTable", "Per-region vector fills are unsupported; the layer's base appearance is retained.");
    }
    else if (node.type === "RECTANGLE" || node.type === "ROUNDED_RECTANGLE" || node.type === "ELLIPSE" || node.type === "REGULAR_POLYGON") {
      const appearance = { fill: frameFields.background, stroke: frameFields.stroke, shadow: frameFields.shadow, cornerRadius: frameFields.cornerRadius, cornerRadii: frameFields.cornerRadii };
      if (node.type === "REGULAR_POLYGON" && finite(node.count, 3) > 12 && node.fillGeometry?.length || node.type === "ELLIPSE" && meaningful(node.arcData) && node.fillGeometry?.length) {
        layer = { ...base, kind: "vector-path", subpaths: importVector(node, parsed.blobs, residual), appearance };
        warn(node, node.type === "ELLIPSE" ? "arcData" : "count", "This primitive is represented by its original editable vector outline.", "info");
      } else {
        layer = node.type === "ELLIPSE" ? { ...base, kind: "ellipse", size, appearance } : node.type === "REGULAR_POLYGON" ? { ...base, kind: "polygon", size, sides: clamp(Math.round(finite(node.count, 3)), 3, 12), appearance } : { ...base, kind: "rectangle", size, appearance };
        if (node.type === "REGULAR_POLYGON" && finite(node.count, 3) > 12) warn(node, "count", "Polygon side count was limited to DesignFlow's 12-side primitive limit.");
      }
    } else {
      if (rawChildren.length === 0 && (node.fillGeometry?.length || node.vectorData)) {
        layer = { ...base, kind: "vector-path", subpaths: importVector(node, parsed.blobs, residual), appearance: { fill: frameFields.background, stroke: frameFields.stroke, shadow: frameFields.shadow } };
        warn(node, "type", `${node.type ?? "Unknown"} is represented by its original editable vector outline. Its specialized controls are unsupported.`, "info");
      } else {
        layer = { ...base, kind: "frame", ...frameFields };
        warn(node, "type", `${node.type ?? "Unknown"} is unsupported; its editable bounds, supported appearance, and children are retained in an ordinary frame.`);
      }
    }
    const parent = parentLayerId === null ? undefined : design.layers[parentLayerId];
    if (parent?.kind === "frame" || parent?.kind === "component-definition") {
      const horizontal = node.horizontalConstraint ?? "MIN"; const vertical = node.verticalConstraint ?? "MIN";
      if (parent.layout.kind === "free" || horizontal === "SCALE" || vertical === "SCALE") layer.responsiveRules = {
        constraints: {
          horizontal: horizontal === "SCALE" ? "scale" : horizontal === "CENTER" ? "center" : horizontal === "MAX" || horizontal === "FIXED_MAX" ? "right" : horizontal === "STRETCH" ? "stretch" : "left",
          vertical: vertical === "SCALE" ? "scale" : vertical === "CENTER" ? "center" : vertical === "MAX" || vertical === "FIXED_MAX" ? "bottom" : vertical === "STRETCH" ? "stretch" : "top",
        },
      };
      if (parent.layout.kind === "auto" && ["frame", "component-definition", "rectangle", "ellipse", "polygon", "image", "text"].includes(layer.kind)) {
        const primaryFill = finite(node.stackChildPrimaryGrow) > 0; const crossFill = node.stackChildAlignSelf === "STRETCH";
        const widthMode = (layer.kind === "frame" || layer.kind === "component-definition") && layer.layout.kind === "auto" ? layer.layout.widthSizing : layer.kind === "text" && layer.widthMode === "auto" ? "hug" as const : "fixed" as const;
        const heightMode = (layer.kind === "frame" || layer.kind === "component-definition") && layer.layout.kind === "auto" ? layer.layout.heightSizing : layer.kind === "text" ? "hug" as const : "fixed" as const;
        const flow = { width: parent.layout.direction === "horizontal" ? primaryFill ? "fill" as const : widthMode : crossFill ? "fill" as const : widthMode,
          height: parent.layout.direction === "vertical" ? primaryFill ? "fill" as const : heightMode : crossFill ? "fill" as const : heightMode };
        layer.responsiveRules = { ...layer.responsiveRules, flowSizing: flow };
        if (layer.kind === "frame" || layer.kind === "component-definition") {
          if (layer.layout.kind === "auto") { if (flow.width === "fill") layer.layout.widthSizing = "fill"; if (flow.height === "fill") layer.layout.heightSizing = "fill"; }
        }
      }
    }
    design.layers[layer.layerId] = layer;
    if (!(node.type === "SYMBOL" && parentLayerId !== null) && layer.kind !== "component-instance") for (const child of rawChildren) visit(child, layer.layerId, pageId, residual);
    visiting.delete(sourceId);
  };
  for (const canvas of canvases) for (const child of children.get(guid(canvas.guid)!) ?? []) visit(child, null, guid(canvas.guid)! as AuthoredDesignPageIdentity);
  for (const [id, node] of nodes) if (!visited.has(id) && !["DOCUMENT", "CANVAS", "VARIABLE", "VARIABLE_SET"].includes(node.type ?? "") && node.styleType === undefined) throw new Error(`Figma layer ${node.name ?? id} (${id}) is unreachable from its page or has a missing parent.`);
  // Boolean and mask contours in DesignFlow use retained operand parent-space
  // geometry. Normalize their authored references without flattening the paths.
  for (const layer of Object.values(design.layers)) {
    const node = nodes.get(layer.layerId);
    if (layer.kind === "boolean") {
      for (const id of layer.operandLayerIds) {
        const operand = design.layers[id]; if (operand === undefined) throw new Error("The Boolean object has a missing operand.");
        if (!["rectangle", "ellipse", "polygon", "line", "vector-path", "boolean"].includes(operand.kind)) throw new Error(`Boolean ${layer.name} contains unsupported operand kind ${operand.kind} (${operand.name}).`);
        operand.transform = layerTransform(multiply(layerMatrix(layer.transform), layerMatrix(operand.transform))); operand.parentLayerId = layer.parentLayerId;
      }
      layer.transform = { x: 0, y: 0, rotationDegrees: 0 };
    } else if (node !== undefined && (layer.kind === "group" || layer.kind === "frame") && node.stackMode === undefined) {
      const direct = Object.values(design.layers).filter((child) => child.parentLayerId === layer.layerId);
      const boundary = direct.find((child) => nodes.get(child.layerId)?.mask);
      if (boundary !== undefined && ["rectangle", "ellipse", "polygon", "vector-path"].includes(boundary.kind)) {
        const content = direct.filter((child) => child.layerId !== boundary.layerId);
        for (const child of direct) { child.transform = layerTransform(multiply(layerMatrix(layer.transform), layerMatrix(child.transform))); child.parentLayerId = layer.parentLayerId; }
        design.layers[layer.layerId] = { ...layer, kind: "mask-group", transform: { x: 0, y: 0, rotationDegrees: 0 }, boundaryLayerId: boundary.layerId, contentLayerIds: content.map((child) => child.layerId) };
        if (direct.filter((child) => nodes.get(child.layerId)?.mask).length > 1) warn(node, "mask", "Only the first mask boundary is supported.");
      } else if (direct.some((child) => nodes.get(child.layerId)?.mask)) warn(node, "mask", "This image/alpha mask is unsupported; its ordinary editable children are retained.");
    }
  }
  const siblings = new Map<string, AuthoredDesignLayerRecord[]>();
  for (const layer of Object.values(design.layers)) { const key = `${layer.pageId}:${layer.parentLayerId}`; const list = siblings.get(key) ?? []; list.push(layer); siblings.set(key, list); }
  for (const list of siblings.values()) list.sort((a, b) => {
    const left = nodes.get(a.layerId)?.parentIndex?.position ?? "~"; const right = nodes.get(b.layerId)?.parentIndex?.position ?? "~";
    return left < right ? -1 : left > right ? 1 : 0;
  }).forEach((layer, i) => { layer.siblingOrder = i; });
  for (const definition of Object.values(design.componentDefinitions)) {
    if (design.layers[definition.rootLayerId] === undefined) throw new Error("A Figma component definition is unreachable from its pages.");
    const descendants = new Set<string>(); const walk = (id: string): void => { for (const layer of Object.values(design.layers)) if (layer.parentLayerId === id) { layer.logicalDescendantId = layer.layerId as unknown as LogicalComponentDescendantIdentity; descendants.add(layer.layerId); walk(layer.layerId); } }; walk(definition.rootLayerId);
    for (const instance of Object.values(design.layers)) if (instance.kind === "component-instance") {
      const id = instance.component.kind === "definition" ? instance.component.definitionId : design.variantFamilies[instance.component.familyId]?.definitionIdsByMemberId[instance.component.memberId];
      if (id === definition.definitionId) instance.overrides = instance.overrides.filter((override) => {
        if (descendants.has(override.descendantId)) return true;
        warn(nodes.get(instance.layerId) ?? {}, "symbolOverrides.guidPath", "An override target is outside this component's supported descendant hierarchy."); return false;
      });
    }
  }
  importPrototype(nodes, design, warn);
  report.missingFonts = [...missingFonts].sort();
  return { design: normalizeMaskHierarchy(design), report };
}

function importPrototype(nodes: ReadonlyMap<string, NodeChange>, design: DesignCompositionSnapshot, warn: Warn): void {
  for (const [id, node] of nodes) {
    const start = guid(node.prototypeStartNodeID) ?? (node.prototypeStartingPoint ? id : null);
    if (start !== null && design.prototype.startFrameId === null && design.layers[start]?.kind === "frame" && isCanvasScreen(design, design.layers[start])) design.prototype.startFrameId = start as AuthoredDesignLayerIdentity;
    const source = design.layers[id]; if (source === undefined) continue;
    let interactions: unknown[] = node.prototypeInteractions ?? [];
    if (interactions.length === 0 && (node.transitionNodeID || node.connectionType === "BACK" || node.connectionType === "CLOSE")) interactions = [{ event: { interactionType: node.interactionType ?? "ON_CLICK" }, actions: [node] }];
    for (const [index, raw] of interactions.entries()) {
      const interaction = record(raw); if (interaction.isDeleted) continue;
      if (record(interaction.event).interactionType !== "ON_CLICK" && record(interaction.event).interactionType !== undefined) { warn(node, "prototypeInteractions.event", "Only click prototype triggers are supported."); continue; }
      const actions = Array.isArray(interaction.actions) ? interaction.actions : [];
      if (actions.length > 1) warn(node, "prototypeInteractions.actions", "Only the first supported action on this interaction is retained.");
      for (const rawAction of actions) {
        const action = record(rawAction); const connection = action.connectionType ?? "INTERNAL_NODE";
        const destinationId = guid(action.transitionNodeID); const destination = destinationId === null ? undefined : design.layers[destinationId];
        const durationMs = clamp(finite(action.transitionDuration, 0.3) * 1000, 100, 1000);
        const easing = action.easingType === "LINEAR" ? "linear" as const : "ease-in-out" as const;
        const animation = action.transitionType === undefined || action.transitionType === "INSTANT_TRANSITION" ? { kind: "instant" as const } : { kind: action.transitionType === "SMART_ANIMATE" || action.transitionShouldSmartAnimate ? "smart-animate" as const : action.transitionType === "SLIDE_FROM_LEFT" ? "slide-left" as const : action.transitionType === "SLIDE_FROM_RIGHT" ? "slide-right" as const : "dissolve" as const, durationMs, easing };
        if (action.transitionType !== undefined && !["INSTANT_TRANSITION", "DISSOLVE", "SMART_ANIMATE", "SLIDE_FROM_LEFT", "SLIDE_FROM_RIGHT"].includes(String(action.transitionType))) warn(node, "prototypeInteractions.transitionType", "This transition was mapped to Dissolve.");
        const interactionId = (guid(interaction.id) ?? `interaction:${id}:${index}`) as PrototypeInteractionIdentity;
        let native: DesignCompositionSnapshot["prototype"]["interactions"][string]["action"] | undefined;
        if (connection === "BACK") native = { kind: "back", animation };
        else if (connection === "CLOSE") native = { kind: "close-overlay", animation: animation.kind === "instant" ? animation : { kind: "dissolve", durationMs, easing } };
        else if (connection === "INTERNAL_NODE" && action.navigationType === "SWAP_STATE" && source.kind === "component-instance" && source.component.kind === "variant-member" && destinationId !== null) {
          const family = design.variantFamilies[source.component.familyId];
          const memberId = Object.keys(family.memberValues).find((member) => family.definitionIdsByMemberId[member] === `definition:${destinationId}`);
          if (memberId !== undefined) native = { kind: "change-variant", memberId: memberId as ComponentVariantMemberIdentity };
        } else if (connection === "INTERNAL_NODE" && destination?.kind === "frame" && isCanvasScreen(design, destination)) {
          const destinationNode = nodes.get(destinationId!);
          if (action.navigationType === "OVERLAY" || destinationNode?.destinationIsOverlay) {
            const rawPosition = record(action.overlayRelativePosition); const background = record(destinationNode?.overlayBackgroundAppearance); const backgroundColor = record(background.backgroundColor);
            native = { kind: "open-overlay", destinationFrameId: destination.layerId, animation: animation.kind === "instant" ? animation : { kind: "dissolve", durationMs, easing },
              position: typeof rawPosition.x === "number" && typeof rawPosition.y === "number" ? { kind: "explicit", x: rawPosition.x, y: rawPosition.y } : { kind: "centered" },
              dimmingPercent: clamp(finite(backgroundColor.a, 0.25) * 100, 0, 75), closeOnOutsideClick: destinationNode?.overlayBackgroundInteraction === "CLOSE_ON_CLICK_OUTSIDE" };
          } else native = { kind: "navigate-to", destinationFrameId: destination.layerId, animation };
        }
        if (native !== undefined) { design.prototype.interactions[interactionId] = { interactionId, sourceLayerId: source.layerId, trigger: "click", action: native }; break; }
        warn(node, "prototypeInteractions.action", "This action or its destination is unsupported by DesignFlow's prototype model.");
      }
    }
  }
}
