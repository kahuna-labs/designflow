import { textFontWeight } from "../../../../packages/design-core/typography/text-style.js";
import type { NodeChange } from "@open-pencil/kiwi/fig/codec";
import { encodePathCommandsBlob } from "@open-pencil/fig/node-change";
import type { AuthoredTextLayer } from "../domain/designModels.js";
import { SharedTextLayoutRules_A } from "../../../../packages/design-core/text/export-shared-text-layout-rules.js";

/** Saved glyphs use the same bundled font shaping and line placement as exports. */
export function exportTextGeometry(layer: AuthoredTextLayer, width: number, blobs: Uint8Array[], glyphBlobs: Map<string, number>): NonNullable<NodeChange["derivedTextData"]> {
  const layout = SharedTextLayoutRules_A.resolveTextLayout(layer.text, layer.style, width, layer.fixedHeight, layer.textRuns);
  const glyphs: NonNullable<NonNullable<NodeChange["derivedTextData"]>["glyphs"]> = [];
  const baselines: NonNullable<NonNullable<NodeChange["derivedTextData"]>["baselines"]> = [];
  const offsets = Array.from({ length: layer.text.length }, () => 0);
  const fonts = new Map<string, NonNullable<NonNullable<NodeChange["derivedTextData"]>["fontMetaData"]>[number]>();
  let searchOffset = 0;
  for (const line of layout.lines) {
    const lineStart = Math.max(searchOffset, layer.text.indexOf(line.text, searchOffset));
    searchOffset = lineStart + line.text.length;
    for (const styled of line.runs ?? [{ ...line, start: lineStart, style: layer.style }]) {
    const font = SharedTextLayoutRules_A.getFontFace(styled.style);
    const key = JSON.stringify([font.postscriptName, styled.style.fontWeight ?? styled.style.weight, styled.style.fontAxes, styled.style.fontSize]);
    const scale = styled.style.fontSize / font.unitsPerEm;
    fonts.set(font.postscriptName, { key: { family: styled.style.fontFamily ?? font.familyName, style: font.subfamilyName, postscript: font.postscriptName },
      fontLineHeight: layout.lineHeight / styled.style.fontSize, fontStyle: styled.style.italic ? "ITALIC" : "NORMAL", fontWeight: textFontWeight(styled.style) });
    const run = font.layout(styled.text, styled.style.fontFeatures);
    const extra = run.glyphs.length > 1 ? (styled.width - run.advanceWidth * scale) / (run.glyphs.length - 1) : 0;
    let cursor = 0; let character = styled.start;
    for (const [index, glyph] of run.glyphs.entries()) {
      const placement = run.positions[index]; const blobKey = `${key}:${glyph.id}`;
      let commandsBlob = glyphBlobs.get(blobKey);
      if (commandsBlob === undefined) {
        const commands: Parameters<typeof encodePathCommandsBlob>[0] = [];
        for (const command of glyph.path.commands) {
          const args = command.args;
          if (command.command === "moveTo" || command.command === "lineTo") commands.push({ type: command.command === "moveTo" ? "M" : "L", x: args[0] * scale, y: -args[1] * scale });
          else if (command.command === "quadraticCurveTo") commands.push({ type: "Q", x1: args[0] * scale, y1: -args[1] * scale, x: args[2] * scale, y: -args[3] * scale });
          else if (command.command === "bezierCurveTo") commands.push({ type: "C", x1: args[0] * scale, y1: -args[1] * scale, x2: args[2] * scale, y2: -args[3] * scale, x: args[4] * scale, y: -args[5] * scale });
          else if (command.command === "closePath") commands.push({ type: "Z" });
        }
        commandsBlob = blobs.length;
        blobs.push(encodePathCommandsBlob(commands.length ? commands : [{ type: "Z" }], styled.style.fontSize));
        glyphBlobs.set(blobKey, commandsBlob);
      }
      const advance = placement.xAdvance * scale + (index + 1 < run.glyphs.length ? extra : 0) + (glyph.codePoints.includes(32) ? styled.wordSpacing ?? 0 : 0);
      glyphs.push({ commandsBlob, position: { x: styled.x + cursor + placement.xOffset * scale, y: styled.baseline - placement.yOffset * scale }, fontSize: styled.style.fontSize, firstCharacter: character, advance: advance / styled.style.fontSize, rotation: 0 });
      const count = Math.max(1, String.fromCodePoint(...glyph.codePoints).length);
      for (let i = 0; i < count && character + i < offsets.length; i++) offsets[character + i] = cursor;
      character += count; cursor += advance;
    }
    }
    baselines.push({ firstCharacter: lineStart, endCharacter: lineStart + line.text.length, position: { x: line.x, y: line.baseline }, width: line.width, lineY: line.baseline - layout.fontMetrics.ascent, lineHeight: layout.lineHeight, lineAscent: layout.fontMetrics.ascent });
  }
  return { layoutSize: { x: layout.size.width, y: layout.size.height }, glyphs, baselines, logicalIndexToCharacterOffsetMap: offsets,
    fontMetaData: [...fonts.values()] };
}
