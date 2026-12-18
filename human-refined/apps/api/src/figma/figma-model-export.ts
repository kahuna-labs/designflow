import { exportPluginMetadata, exportPresets } from "./figma-layer-metadata.js";
import { autoLayoutChildSizing, participatesInAutoLayout } from "../../../../packages/design-core/layout/auto-layout-sizing.js";
import { textFontWeight } from "../../../../packages/design-core/typography/text-style.js";
import type { NodeChange, Paint } from "@open-pencil/kiwi/fig/codec";
import type { GUID } from "@open-pencil/kiwi/fig";
import type { AuthoredDesignLayerRecord, DesignCompositionSnapshot, DesignPoint, DesignSize, LayerFill, LayerStroke, ShapeAppearance, SrgbColor } from "../domain/designModels.js";
import { SharedTextLayoutRules_A } from "../../../../packages/design-core/text/export-shared-text-layout-rules.js";
import { exportVector, IDENTITY, inverse, layerMatrix, multiply, type FigmaMatrix } from "./figma-geometry.js";
import { exportTextGeometry } from "./figma-text-export.js";
import { resolveFigmaExportLayout } from "./figma-layout-export.js";

export interface FigmaExportImage { hash: string; width: number; height: number }
const color = (value: SrgbColor): { r: number; g: number; b: number; a: number } => ({ r: value.red, g: value.green, b: value.blue, a: value.alpha });
const position = (order: number): string => `!${order.toString(36).padStart(8, "0")}`;
function fills(fill: LayerFill | null, size: DesignSize, offset: DesignPoint = { x: 0, y: 0 }, scale: DesignPoint = { x: 1, y: 1 }): Paint[] {
  if (fill === null) return [];
  if (fill.kind === "solid") return [{ type: "SOLID", color: color(fill.color), opacity: 1, visible: fill.enabled, blendMode: "NORMAL" }];
  const sx = (fill.start.x - offset.x) * scale.x / (size.width || 1); const sy = (fill.start.y - offset.y) * scale.y / (size.height || 1);
  const ex = (fill.end.x - offset.x) * scale.x / (size.width || 1); const ey = (fill.end.y - offset.y) * scale.y / (size.height || 1);
  const dx = ex - sx; const dy = ey - sy; const length = dx * dx + dy * dy || 1;
  const m00 = dx / length; const m01 = dy / length; const m10 = -dy / length; const m11 = dx / length;
  return [{ type: "GRADIENT_LINEAR", opacity: 1, visible: fill.enabled, blendMode: "NORMAL",
    stops: fill.stops.map((stop) => ({ color: color(stop.color), position: stop.positionPercent / 100 })),
    transform: { m00, m01, m02: -m00 * sx - m01 * sy, m10, m11, m12: 0.5 - m10 * sx - m11 * sy } }];
}
function writeStroke(node: NodeChange, stroke: LayerStroke | null): void {
  node.strokePaints = stroke === null ? [] : [{ type: "SOLID", color: color(stroke.color), opacity: 1, visible: stroke.enabled !== false, blendMode: "NORMAL" }];
  node.strokeAlign = stroke?.alignment === "inside" ? "INSIDE" : stroke?.alignment === "outside" ? "OUTSIDE" : "CENTER"; node.strokeWeight = stroke?.width ?? 0;
  node.strokeCap = stroke?.cap === "round" ? "ROUND" : stroke?.cap === "square" ? "SQUARE" : "NONE";
  node.dashPattern = stroke?.dash == null ? [] : [stroke.dash.dashLength, stroke.dash.gapLength];
}
function writeAppearance(node: NodeChange, appearance: ShapeAppearance, size: DesignSize, offset?: DesignPoint, scale?: DesignPoint): void {
  node.fillPaints = fills(appearance.fill, size, offset, scale);
  writeStroke(node, appearance.stroke);
  node.effects = appearance.shadow === null ? [] : [{ type: "DROP_SHADOW", visible: appearance.shadow.enabled !== false,
    offset: { x: appearance.shadow.offsetX, y: appearance.shadow.offsetY }, radius: appearance.shadow.blur, color: color(appearance.shadow.color), spread: 0, blendMode: "NORMAL" }];
  node.cornerRadius = appearance.cornerRadius ?? 0;
  node.rectangleCornerRadiiIndependent = appearance.cornerRadii !== undefined;
  if (appearance.cornerRadii) {
    node.rectangleTopLeftCornerRadius = appearance.cornerRadii.topLeft;
    node.rectangleTopRightCornerRadius = appearance.cornerRadii.topRight;
    node.rectangleBottomRightCornerRadius = appearance.cornerRadii.bottomRight;
    node.rectangleBottomLeftCornerRadius = appearance.cornerRadii.bottomLeft;
  }
}

/** Encode the resolved saved composition as native Figma records, not rendered images. */
export async function exportFigmaModel(design: DesignCompositionSnapshot, images: ReadonlyMap<string, FigmaExportImage>): Promise<{ nodeChanges: NodeChange[]; blobs: Uint8Array[] }> {
  SharedTextLayoutRules_A.initializeBundledFonts();
  const { geometry, occurrences, scopes, world } = await resolveFigmaExportLayout(design);
  let nextId = 1;
  const allocate = (): GUID => ({ sessionID: 1, localID: nextId++ });
  const layerGuids = new Map(Object.values(design.layers).map((layer) => [layer.layerId, allocate()]));
  const pageGuids = new Map(design.pages.map((page) => [page.pageId, allocate()]));
  const familyGuids = new Map(Object.values(design.variantFamilies).map((family) => [family.familyId, allocate()]));
  const documentGuid: GUID = { sessionID: 0, localID: 0 };
  const parentOverrides = new Map<string, string>();
  const familyForDefinition = new Map<string, { id: string; memberId: string; value: string; property: string; pageId: string }>();
  for (const family of Object.values(design.variantFamilies)) {
    const firstDefinition = design.componentDefinitions[family.definitionIdsByMemberId[family.defaultMemberId]];
    const pageId = design.layers[firstDefinition.rootLayerId].pageId;
    for (const memberId of Object.keys(family.memberValues)) {
      const definitionId = family.definitionIdsByMemberId[memberId]; const definition = design.componentDefinitions[definitionId];
      familyForDefinition.set(definitionId, { id: family.familyId, memberId, value: family.memberValues[memberId], property: family.propertyName, pageId });
      parentOverrides.set(definition.rootLayerId, family.familyId);
    }
  }
  for (const layer of Object.values(design.layers)) {
    if (layer.kind === "boolean") for (const operandId of layer.operandLayerIds) parentOverrides.set(operandId, layer.layerId);
    if (layer.kind === "mask-group") { parentOverrides.set(layer.boundaryLayerId, layer.layerId); for (const contentId of layer.contentLayerIds) parentOverrides.set(contentId, layer.layerId); }
  }
  const exportedWorld = new Map<string, FigmaMatrix>();
  for (const layer of Object.values(design.layers)) {
    const bounds = geometry[layer.layerId].localBounds;
    const ownWorld = layer.kind === "boolean" || layer.kind === "mask-group" ? layer.parentLayerId === null ? IDENTITY : world(layer.parentLayerId) : world(layer.layerId);
    exportedWorld.set(layer.layerId, ["vector-path", "group", "boolean", "mask-group"].includes(layer.kind)
      ? multiply(ownWorld, { ...IDENTITY, m02: bounds.x, m12: bounds.y }) : ownWorld);
  }
  const familySizes = new Map<string, DesignSize>();
  for (const family of Object.values(design.variantFamilies)) {
    const corners = Object.values(family.definitionIdsByMemberId).flatMap((id) => {
      const rootId = design.componentDefinitions[id].rootLayerId; const own = world(rootId); const size = geometry[rootId].size;
      return [[0, 0], [size.width, 0], [size.width, size.height], [0, size.height]].map(([x, y]) => ({ x: own.m00 * x + own.m01 * y + own.m02, y: own.m10 * x + own.m11 * y + own.m12 }));
    });
    const x = Math.min(...corners.map((point) => point.x)); const y = Math.min(...corners.map((point) => point.y));
    exportedWorld.set(family.familyId, { ...IDENTITY, m02: x, m12: y });
    familySizes.set(family.familyId, { width: Math.max(...corners.map((point) => point.x)) - x, height: Math.max(...corners.map((point) => point.y)) - y });
  }
  const nodeChanges: NodeChange[] = [{ guid: documentGuid, phase: "CREATED", type: "DOCUMENT", name: "Document", visible: true }];
  exportPluginMetadata(nodeChanges[0], design);
  const blobs: Uint8Array[] = [];
  const glyphBlobs = new Map<string, number>();
  for (const [index, page] of design.pages.entries()) {
    const node: NodeChange = { guid: pageGuids.get(page.pageId), phase: "CREATED", type: "CANVAS", name: page.name, visible: true,
      parentIndex: { guid: documentGuid, position: position(index) }, guides: page.guides.map((guide) => ({ guid: allocate(), axis: guide.orientation === "vertical" ? "X" : "Y", offset: guide.coordinate })) };
    if (design.prototype.startFrameId !== null && design.layers[design.prototype.startFrameId].pageId === page.pageId) node.prototypeStartNodeID = layerGuids.get(design.prototype.startFrameId);
    exportPluginMetadata(node, page);
    nodeChanges.push(node);
  }
  for (const family of Object.values(design.variantFamilies)) {
    const variant = familyForDefinition.get(family.definitionIdsByMemberId[family.defaultMemberId])!;
    const size = familySizes.get(family.familyId)!;
    nodeChanges.push({ guid: familyGuids.get(family.familyId), phase: "CREATED", type: "FRAME", name: family.name,
      isStateGroup: true, visible: true, opacity: 1, transform: exportedWorld.get(family.familyId), size: { x: size.width, y: size.height },
      parentIndex: { guid: pageGuids.get(variant.pageId as typeof design.pages[number]["pageId"])!, position: position(1_000_000 + nodeChanges.length) },
      frameMaskDisabled: true, fillPaints: [], strokePaints: [], stateGroupPropertyValueOrders: [{ property: family.propertyName, values: Object.values(family.memberValues) }] });
  }
  const definitionForInstance = (layer: Extract<AuthoredDesignLayerRecord, { kind: "component-instance" }>): string => layer.component.kind === "definition"
    ? layer.component.definitionId : design.variantFamilies[layer.component.familyId].definitionIdsByMemberId[layer.component.memberId];
  const nodesByLayerId = new Map<string, NodeChange>();
  for (const layer of Object.values(design.layers)) {
    const resolved = geometry[layer.layerId]; const bounds = resolved.localBounds;
    const size = { width: resolved.size.width, height: resolved.size.height };
    const parentId = parentOverrides.get(layer.layerId) ?? layer.parentLayerId;
    const parentWorld = parentId === null ? IDENTITY : exportedWorld.get(parentId)!;
    const ownWorld = exportedWorld.get(layer.layerId)!;
    const node: NodeChange = { guid: layerGuids.get(layer.layerId), phase: "CREATED", name: layer.name, visible: layer.visible, locked: layer.locked,
      opacity: layer.opacityPercent / 100, blendMode: "NORMAL", transform: multiply(inverse(parentWorld), ownWorld),
      size: { x: size.width, y: size.height }, parentIndex: { guid: parentId === null ? pageGuids.get(layer.pageId)! : layerGuids.get(parentId as typeof layer.layerId) ?? familyGuids.get(parentId as typeof design.variantFamilies[string]["familyId"])!, position: position(layer.siblingOrder) } };
    exportPluginMetadata(node, layer);
    if (layer.exportPresets !== undefined) node.exportSettings = exportPresets(layer.exportPresets);
    const owner = parentId === null ? undefined : design.layers[parentId];
    if (owner?.kind === "boolean") node.parentIndex!.position = position(owner.operandLayerIds.indexOf(layer.layerId));
    else if (owner?.kind === "mask-group") {
      node.parentIndex!.position = position(layer.layerId === owner.boundaryLayerId ? 0 : owner.contentLayerIds.indexOf(layer.layerId) + 1);
      if (layer.layerId === owner.boundaryLayerId) node.mask = true;
    }
    if (layer.kind === "frame" || layer.kind === "component-definition") {
      node.type = layer.kind === "frame" ? layer.containerRole === "section" ? "SECTION" : "FRAME" : "SYMBOL";
      writeAppearance(node, { fill: layer.background, stroke: layer.stroke, shadow: layer.shadow, cornerRadius: layer.cornerRadius, cornerRadii: layer.cornerRadii }, size);
      node.clipsContent = layer.clipContent; node.frameMaskDisabled = !layer.clipContent;
      node.resizeToFit = false; node.containerSupportsFillStrokeAndCorners = true;
      if (layer.kind === "component-definition") {
        const variant = familyForDefinition.get(layer.definitionId);
        if (variant !== undefined) { node.name = `${variant.property}=${variant.value}`; node.parentIndex!.position = position(Object.keys(design.variantFamilies[variant.id].memberValues).indexOf(variant.memberId)); }
      }
      if (layer.layout.kind === "auto") {
        const layout = layer.layout; const horizontal = layout.direction === "horizontal";
        const sizing = (value: string): "FIXED" | "RESIZE_TO_FIT" => value === "hug" ? "RESIZE_TO_FIT" : "FIXED";
        node.stackMode = horizontal ? "HORIZONTAL" : "VERTICAL"; node.stackSpacing = layout.gap;
        node.stackVerticalPadding = layout.padding.top; node.stackHorizontalPadding = layout.padding.left;
        node.stackPaddingRight = layout.padding.right; node.stackPaddingBottom = layout.padding.bottom;
        const inFlow = participatesInAutoLayout(layer.parentLayerId === null ? undefined : design.layers[layer.parentLayerId]);
        const widthSizing = inFlow ? autoLayoutChildSizing(layer, "width") : layout.widthSizing;
        const heightSizing = inFlow ? autoLayoutChildSizing(layer, "height") : layout.heightSizing;
        node.stackPrimarySizing = sizing(horizontal ? widthSizing : heightSizing);
        node.stackCounterSizing = sizing(horizontal ? heightSizing : widthSizing);
        node.stackWidth = sizing(widthSizing); node.stackHeight = sizing(heightSizing);
        node.stackPrimaryAlignItems = layout.mainAxisAlignment === "space-between" ? "SPACE_BETWEEN" : layout.mainAxisAlignment === "center" ? "CENTER" : layout.mainAxisAlignment === "end" ? "MAX" : "MIN";
        node.stackCounterAlignItems = layout.crossAxisAlignment === "center" ? "CENTER" : layout.crossAxisAlignment === "end" ? "MAX" : "MIN";
        node.stackWrap = "NO_WRAP"; node.stackPositioning = "AUTO";
      } else node.stackMode = "NONE";
    } else if (layer.kind === "rectangle" || layer.kind === "ellipse" || layer.kind === "polygon") {
      node.type = layer.kind === "rectangle" ? "RECTANGLE" : layer.kind === "ellipse" ? "ELLIPSE" : "REGULAR_POLYGON";
      writeAppearance(node, layer.appearance, size); if (layer.kind === "polygon") node.count = layer.sides;
    } else if (layer.kind === "vector-path") {
      const scale = { x: bounds.width === 0 ? 1 : size.width / bounds.width, y: bounds.height === 0 ? 1 : size.height / bounds.height };
      const subpaths = layer.subpaths.map((subpath) => ({ ...subpath, anchors: subpath.anchors.map((entry) => ({ ...entry,
        point: { x: (entry.point.x - bounds.x) * scale.x, y: (entry.point.y - bounds.y) * scale.y },
        incomingHandle: entry.incomingHandle === null ? null : { x: entry.incomingHandle.x * scale.x, y: entry.incomingHandle.y * scale.y },
        outgoingHandle: entry.outgoingHandle === null ? null : { x: entry.outgoingHandle.x * scale.x, y: entry.outgoingHandle.y * scale.y } })) }));
      node.type = "VECTOR"; Object.assign(node, exportVector(subpaths, blobs));
      node.vectorData = { ...node.vectorData as object, normalizedSize: { x: size.width, y: size.height } };
      writeAppearance(node, layer.appearance, size, { x: bounds.x, y: bounds.y }, scale);
    } else if (layer.kind === "line") {
      node.type = "LINE"; const dx = layer.end.x - layer.start.x; const dy = layer.end.y - layer.start.y;
      const radians = Math.atan2(dy, dx); const own = multiply(world(layer.layerId), multiply({ ...IDENTITY, m02: layer.start.x, m12: layer.start.y }, layerMatrix({ x: 0, y: 0, rotationDegrees: radians * 180 / Math.PI })));
      node.transform = multiply(inverse(parentWorld), own); node.size = { x: Math.hypot(dx, dy), y: 0 }; node.fillPaints = []; writeStroke(node, layer.stroke);
    } else if (layer.kind === "image") {
      const source = images.get(layer.sourceId); if (source === undefined) throw new Error(`The source for image ${layer.name} is missing.`);
      const imagePaint: Paint = { type: "IMAGE", opacity: 1, visible: true, blendMode: "NORMAL", image: { hash: Uint8Array.from(source.hash.match(/../g)!.map((hex) => parseInt(hex, 16))) }, imageScaleMode: layer.fitting === "contain" ? "FIT" : "FILL" };
      if (layer.fitting === "cover" && (layer.cropSourceOffset.x !== 0 || layer.cropSourceOffset.y !== 0)) {
        const scale = Math.max(size.width / source.width, size.height / source.height);
        imagePaint.imageScaleMode = "STRETCH";
        imagePaint.transform = { m00: size.width / (source.width * scale), m01: 0, m10: 0, m11: size.height / (source.height * scale),
          m02: ((source.width - size.width / scale) / 2 + layer.cropSourceOffset.x) / source.width,
          m12: ((source.height - size.height / scale) / 2 + layer.cropSourceOffset.y) / source.height };
      }
      node.type = "RECTANGLE"; writeAppearance(node, { fill: null, stroke: layer.stroke, shadow: layer.shadow }, size); node.fillPaints = [imagePaint];
    } else if (layer.kind === "text") {
      node.type = "TEXT";
      const applyTypography = (node: NodeChange, style: typeof layer.style) => {
        const fontFamily = style.fontFamily ?? (style.family === "sans-serif" ? "Liberation Sans" : style.family === "serif" ? "Liberation Serif" : "Liberation Mono");
        const weight = textFontWeight(style);
        const weightNames = ["Thin", "Extra Light", "Light", "Regular", "Medium", "Semi Bold", "Bold", "Extra Bold", "Black"];
        const weightName = weightNames[Math.round(weight / 100) - 1] ?? "Regular";
        node.fontName = { family: fontFamily,
          style: style.fontStyleName || (style.italic ? weightName === "Regular" ? "Italic" : `${weightName} Italic` : weightName),
          postscript: style.fontPostScriptName ?? "" };
        node.fontSize = style.fontSize;
        const height = style.lineHeight;
        node.lineHeight = height?.unit === "auto" ? { units: "RAW", value: 0 }
          : { units: height?.unit === "px" ? "PIXELS" : "PERCENT", value: height?.value ?? style.lineHeightPercent };
        node.paragraphSpacing = style.paragraphSpacing ?? 0;
        node.textDecoration = style.decoration === "underline" ? "UNDERLINE" : style.decoration === "line-through" ? "STRIKETHROUGH" : "NONE";
        const axes = weight % 100 === 0 ? style.fontAxes : { wght: weight, ...style.fontAxes };
        node.fontVariations = Object.entries(axes ?? {}).map(([axisName, value]) => ({
          axisName, axisTag: [...axisName].reduce((tag, char) => ((tag << 8) | char.charCodeAt(0)) >>> 0, 0), value,
        }));
        node.toggledOnOTFeatures = Object.keys(style.fontFeatures ?? {}).filter((tag) => style.fontFeatures?.[tag]);
        node.toggledOffOTFeatures = Object.keys(style.fontFeatures ?? {}).filter((tag) => !style.fontFeatures?.[tag]);
        node.letterSpacing = { units: "PIXELS", value: style.letterSpacing };
        node.textAlignHorizontal = style.horizontalAlignment === "justify" ? "JUSTIFIED" : style.horizontalAlignment.toUpperCase();
        node.textAlignVertical = (style.verticalAlignment ?? "top").toUpperCase();
        node.fillPaints = [{ type: "SOLID", color: color(style.color), opacity: 1, visible: true, blendMode: "NORMAL" }];
      };
      applyTypography(node, layer.style);
      node.textData = { characters: layer.text };
      if (layer.textRuns?.length) {
        const characterStyleIDs = Array.from({ length: layer.text.length }, () => 0);
        const styleOverrideTable = layer.textRuns.map((range, index) => {
          const styleID = index + 1;
          characterStyleIDs.fill(styleID, range.start, range.end);
          const override: NodeChange = { styleID };
          const style = { ...layer.style, ...range.style };
          if (style.fontFamily !== layer.style.fontFamily || style.italic !== layer.style.italic ||
            textFontWeight(style) !== textFontWeight(layer.style)) {
            style.fontStyleName = range.style.fontStyleName;
            style.fontPostScriptName = range.style.fontPostScriptName;
          }
          applyTypography(override, style);
          return override;
        });
        node.textData.characterStyleIDs = characterStyleIDs;
        node.textData.styleOverrideTable = styleOverrideTable;
      }
      node.textAutoResize = layer.fixedHeight !== undefined ? "NONE" : layer.widthMode === "auto" ? "WIDTH_AND_HEIGHT" : "HEIGHT";
      node.textUserLayoutVersion = 4; node.textExplicitLayoutVersion = 1; node.textBidiVersion = 1;
      node.derivedTextData = exportTextGeometry(layer, size.width, blobs, glyphBlobs);
      node.fillPaints = [{ type: "SOLID", color: color(layer.style.color), opacity: 1, visible: true, blendMode: "NORMAL" }]; node.strokePaints = [];
    } else if (layer.kind === "boolean") {
      node.type = "BOOLEAN_OPERATION"; node.booleanOperation = layer.operation === "exclude" ? "XOR" : layer.operation.toUpperCase() as NonNullable<NodeChange["booleanOperation"]>;
      writeAppearance(node, layer.appearance, size, { x: bounds.x, y: bounds.y });
    } else if (layer.kind === "mask-group" || layer.kind === "group") {
      node.type = "GROUP"; node.blendMode = "PASS_THROUGH"; node.fillPaints = []; node.strokePaints = [];
    } else if (layer.kind === "component-instance") {
      const definition = design.componentDefinitions[definitionForInstance(layer)];
      const descendants = new Map<string, AuthoredDesignLayerRecord>();
      const collect = (id: string): void => { for (const child of Object.values(design.layers)) if (child.parentLayerId === id) { if (child.logicalDescendantId !== undefined) descendants.set(child.logicalDescendantId, child); collect(child.layerId); } }; collect(definition.rootLayerId);
      const symbolOverrides: NodeChange[] = layer.overrides.map((override) => {
        const target = descendants.get(override.descendantId); if (target === undefined) throw new Error("A component override has no matching main-component descendant.");
        const targetGuid = layerGuids.get(target.layerId)!;
        const claim: NodeChange = { guidPath: { guids: [targetGuid] } };
        if (override.property === "text") claim.textData = { characters: override.value };
        else if (override.property === "visibility") claim.visible = override.value;
        else if (override.property === "solid-fill") claim.fillPaints = [{ type: "SOLID", color: color(override.value), opacity: 1, visible: true, blendMode: "NORMAL" }];
        else { const image = images.get(override.value); if (image === undefined) throw new Error("A component image override has no source."); claim.fillPaints = [{ type: "IMAGE", visible: true, opacity: 1, image: { hash: Uint8Array.from(image.hash.match(/../g)!.map((hex) => parseInt(hex, 16))) }, imageScaleMode: "FILL" }]; }
        return claim;
      });
      const master = design.layers[definition.rootLayerId];
      const vertical = master?.kind === "component-definition" && master.layout.kind === "auto" && master.layout.direction === "vertical";
      const widthOverridden = layer.sizeOverride?.width !== undefined;
      const heightOverridden = layer.sizeOverride?.height !== undefined;
      symbolOverrides.push({
        guidPath: { guids: [layerGuids.get(definition.rootLayerId)!] },
        name: layer.name,
        ...(layer.sizeOverride === undefined ? {} : { size: { x: size.width, y: size.height } }),
        ...((vertical ? heightOverridden : widthOverridden) ? { stackPrimarySizing: "FIXED" as const } : {}),
        ...((vertical ? widthOverridden : heightOverridden) ? { stackCounterSizing: "FIXED" as const } : {}),
      });
      node.type = "INSTANCE"; node.symbolData = { symbolID: layerGuids.get(definition.rootLayerId)!, symbolOverrides, uniformScaleFactor: 1 } as NodeChange["symbolData"];
    }
    const parent = layer.parentLayerId === null ? undefined : design.layers[layer.parentLayerId];
    if ((parent?.kind === "frame" || parent?.kind === "component-definition") && parent.layout.kind === "auto") {
      const horizontal = parent.layout.direction === "horizontal";
      const widthMode = autoLayoutChildSizing(layer, "width"), heightMode = autoLayoutChildSizing(layer, "height");
      node.stackChildPrimaryGrow = (horizontal ? widthMode : heightMode) === "fill" ? 1 : 0;
      node.stackChildAlignSelf = (horizontal ? heightMode : widthMode) === "fill" ? "STRETCH" : "AUTO";
      node.stackPositioning = "AUTO";
    }
    if (layer.responsiveRules?.constraints !== undefined) {
      const constraints = layer.responsiveRules.constraints;
      node.horizontalConstraint = constraints.horizontal === "scale" ? "SCALE" : constraints.horizontal === "center" ? "CENTER" : constraints.horizontal === "right" ? "MAX" : constraints.horizontal === "stretch" ? "STRETCH" : "MIN";
      node.verticalConstraint = constraints.vertical === "scale" ? "SCALE" : constraints.vertical === "center" ? "CENTER" : constraints.vertical === "bottom" ? "MAX" : constraints.vertical === "stretch" ? "STRETCH" : "MIN";
    }
    nodeChanges.push(node); nodesByLayerId.set(layer.layerId, node);
  }
  // Cache the supported edited component content as Figma's own derived
  // instance records, while keeping SYMBOL/INSTANCE links and editable claims.
  for (const occurrence of occurrences) {
    const node = nodesByLayerId.get(occurrence.instance.layerId);
    if (node === undefined) continue;
    const definitionId = definitionForInstance(occurrence.instance);
    const definition = design.componentDefinitions[definitionId];
    const scope = scopes.get(occurrence.instance.layerId)!;
    const effectiveRoot = geometry[scope.layerIds.get(definition.rootLayerId)!];
    const derived: NodeChange[] = [{ guidPath: { guids: [layerGuids.get(definition.rootLayerId)!] }, size: { x: effectiveRoot.size.width, y: effectiveRoot.size.height } }];
    for (const child of occurrence.definitionLayers) {
      if (child.layerId === definition.rootLayerId) continue;
      const original = nodesByLayerId.get(child.layerId); if (original === undefined) continue;
      const effective = geometry[scope.layerIds.get(child.layerId)!];
      const normalize = (id: string): FigmaMatrix => {
        const layer = occurrence.definitionLayers.find((entry) => entry.layerId === id)!;
        const scopedId = scope.layerIds.get(layer.layerId)!; const bounds = geometry[scopedId].localBounds;
        return ["vector-path", "group", "boolean", "mask-group"].includes(layer.kind) ? multiply(world(scopedId), { ...IDENTITY, m02: bounds.x, m12: bounds.y }) : world(scopedId);
      };
      const effectiveWorld = normalize(child.layerId);
      const effectiveParent = normalize(child.parentLayerId!);
      const cached: NodeChange = { guidPath: { guids: [layerGuids.get(child.layerId)!] }, size: { x: effective.size.width, y: effective.size.height }, transform: multiply(inverse(effectiveParent), effectiveWorld), visible: child.visible,
        fillGeometry: original.fillGeometry, strokeGeometry: original.strokeGeometry, fillPaints: original.fillPaints, strokePaints: original.strokePaints };
      if (child.kind === "text") { cached.textData = { characters: child.text }; cached.derivedTextData = exportTextGeometry(child, effective.size.width, blobs, glyphBlobs); }
      else if ("appearance" in child) cached.fillPaints = fills(child.appearance.fill, effective.size);
      else if (child.kind === "image") { const image = images.get(child.sourceId); if (image !== undefined) cached.fillPaints = [{ type: "IMAGE", image: { hash: Uint8Array.from(image.hash.match(/../g)!.map((hex) => parseInt(hex, 16))) }, visible: true, opacity: 1, imageScaleMode: child.fitting === "contain" ? "FIT" : "FILL" }]; }
      derived.push(cached);
    }
    node.derivedSymbolData = derived;
  }
  for (const interaction of Object.values(design.prototype.interactions)) {
    const node = nodesByLayerId.get(interaction.sourceLayerId)!; const action = interaction.action;
    const raw: Record<string, unknown> = {};
    if (action.kind === "navigate-to" || action.kind === "open-overlay") {
      raw.connectionType = "INTERNAL_NODE"; raw.transitionNodeID = layerGuids.get(action.destinationFrameId);
      raw.navigationType = action.kind === "open-overlay" ? "OVERLAY" : "NAVIGATE";
      if (action.kind === "open-overlay") {
        if (action.position.kind === "explicit") raw.overlayRelativePosition = { x: action.position.x, y: action.position.y };
        const destination = nodesByLayerId.get(action.destinationFrameId)!;
        destination.destinationIsOverlay = true; destination.overlayPositionType = action.position.kind === "centered" ? "CENTER" : "MANUAL";
        destination.overlayBackgroundInteraction = action.closeOnOutsideClick ? "CLOSE_ON_CLICK_OUTSIDE" : "NONE";
        destination.overlayBackgroundAppearance = { backgroundType: "SOLID_COLOR", backgroundColor: { r: 0, g: 0, b: 0, a: action.dimmingPercent / 100 } };
      }
    } else if (action.kind === "back") raw.connectionType = "BACK";
    else if (action.kind === "close-overlay") raw.connectionType = "CLOSE";
    else {
      const source = design.layers[interaction.sourceLayerId];
      if (source.kind !== "component-instance" || source.component.kind !== "variant-member") throw new Error("A variant action requires a variant instance.");
      const definitionId = design.variantFamilies[source.component.familyId].definitionIdsByMemberId[action.memberId];
      raw.connectionType = "INTERNAL_NODE"; raw.navigationType = "SWAP_STATE"; raw.transitionNodeID = layerGuids.get(design.componentDefinitions[definitionId].rootLayerId);
    }
    if ("animation" in action) {
      const animation = action.animation;
      raw.transitionType = animation.kind === "instant" ? "INSTANT_TRANSITION" : animation.kind === "smart-animate" ? "SMART_ANIMATE" : animation.kind === "slide-left" ? "SLIDE_FROM_LEFT" : animation.kind === "slide-right" ? "SLIDE_FROM_RIGHT" : "DISSOLVE";
      if (animation.kind !== "instant") { raw.transitionDuration = (animation.durationMs ?? 300) / 1000; raw.easingType = animation.easing === "linear" ? "LINEAR" : "INOUT_CUBIC"; }
    }
    node.prototypeInteractions ??= [];
    node.prototypeInteractions.push({ id: allocate(), event: { interactionType: "ON_CLICK" }, actions: [raw], isDeleted: false });
  }
  return { nodeChanges, blobs };
}
