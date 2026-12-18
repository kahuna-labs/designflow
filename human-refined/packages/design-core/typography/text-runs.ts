import type { TextLayerStyle } from "../types/design-geometry.js";
import type { TextLayoutResult, TextLayoutRun } from "../types/design-text-layout.js";
import { textLineHeight } from "./text-style.js";

/** Ranges use the UTF-16 offsets reported by the editor and native Figma files. */
export interface TextStyleRange {
  start: number;
  end: number;
  style: Partial<TextLayerStyle>;
}

export function applyTextRangeStyle(ranges: readonly TextStyleRange[], start: number, end: number, style: Partial<TextLayerStyle>): TextStyleRange[] {
  const boundaries = [...new Set([start, end, ...ranges.flatMap((range) => [range.start, range.end])])].sort((a, b) => a - b);
  return boundaries.slice(0, -1).flatMap((a, i) => {
    const b = boundaries[i + 1]!;
    const old = ranges.find((range) => range.start <= a && range.end > a);
    if (a >= start && b <= end) return [{ start: a, end: b, style: { ...old?.style, ...style } }];
    return old === undefined ? [] : [{ ...old, start: a, end: b }];
  });
}

export function rebaseTextRanges(ranges: readonly TextStyleRange[], before: string, after: string): TextStyleRange[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) { oldEnd--; newEnd--; }
  const map = (offset: number) => offset <= start ? offset : offset >= oldEnd ? offset + newEnd - oldEnd : newEnd;
  return ranges.flatMap((range) => {
    const begin = map(range.start);
    const end = map(range.end);
    return begin < end ? [{ ...range, start: begin, end }] : [];
  });
}

type Metrics = { width: number; ascent: number; descent: number; lineGap?: number };
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function layoutStyledText(
  text: string,
  base: TextLayerStyle,
  ranges: readonly TextStyleRange[],
  fixedWidth: number | null,
  fixedHeight: number | undefined,
  measure: (text: string, style: TextLayerStyle) => Metrics,
): TextLayoutResult {
  const runMetrics = (start: number, end: number) => {
    const boundaries = [start, ...ranges.flatMap((range) => [Math.max(start, range.start), Math.min(end, range.end)]).filter((value) => value > start && value < end), end];
    const sorted = [...new Set(boundaries)].sort((a,b) => a-b);
    if (sorted.length === 1) sorted.push(end);
    return sorted.slice(0,-1).map((a,i) => {
      const style = { ...base, ...ranges.find((range) => a >= range.start && a < range.end)?.style };
      const value = text.slice(a, sorted[i + 1]);
      return { text: value, style, start: a, ...measure(value, style) };
    });
  };
  const widthBetween = (start: number, end: number) => runMetrics(start, end).reduce((sum, item) => sum + item.width, 0);
  let paragraphStart = 0;
  const paragraphs = text.split(/\r\n|[\r\n\u2028\u2029]/u).map((paragraph) => {
    const end = paragraphStart + paragraph.length;
    const lines: ReturnType<typeof runMetrics>[] = [];
    let lineStart = paragraphStart;
    let cursor = paragraphStart;
    if (fixedWidth !== null) {
      for (const token of paragraph.matchAll(/\s+|\S+/gu)) {
        const tokenEnd = cursor + token[0].length;
        if (widthBetween(lineStart, tokenEnd) > fixedWidth) {
          if (cursor > lineStart) { lines.push(runMetrics(lineStart, cursor)); lineStart = cursor; }
          for (const { segment } of graphemes.segment(token[0])) {
            if (cursor > lineStart && widthBetween(lineStart, cursor + segment.length) > fixedWidth) {
              lines.push(runMetrics(lineStart, cursor)); lineStart = cursor;
            }
            cursor += segment.length;
          }
        } else cursor = tokenEnd;
      }
    }
    lines.push(runMetrics(lineStart, end));
    paragraphStart = end + (text.startsWith("\r\n", end) ? 2 : 1);
    return lines;
  });
  const metrics = paragraphs.map((paragraph) => paragraph.map((runs) => ({
    runs, width: runs.reduce((sum, run) => sum + run.width, 0),
    ascent: Math.max(...runs.map((run) => run.ascent)),
    descent: Math.max(...runs.map((run) => run.descent)),
    height: Math.max(...runs.map((run) => textLineHeight(run.style, run.ascent + run.descent + (run.lineGap ?? 0)))),
  })));
  const paragraphSpacing = base.paragraphSpacing ?? 0;
  const lineMetrics = metrics.flat();
  const width = fixedWidth ?? Math.max(1, ...lineMetrics.map((row) => row.width));
  const contentHeight = lineMetrics.reduce((sum, row) => sum + row.height, 0) + (paragraphs.length - 1) * paragraphSpacing;
  const height = fixedHeight ?? contentHeight;
  const free = Math.max(0, height - contentHeight);
  let top = base.verticalAlignment === "center" ? free / 2 : base.verticalAlignment === "bottom" ? free : 0;
  const lines = metrics.flatMap((paragraph) => {
    const result = paragraph.map((row, index) => {
      const value = row.runs.map((run) => run.text).join("");
      const spaces = (value.match(/ /gu) ?? []).length;
      const wordSpacing = base.horizontalAlignment === "justify" && index < paragraph.length - 1 && spaces
        ? Math.max(0, width - row.width) / spaces : 0;
      const x = base.horizontalAlignment === "center" ? (width - row.width) / 2 : base.horizontalAlignment === "right" ? width - row.width : 0;
      const baseline = top + (row.height - row.ascent - row.descent) / 2 + row.ascent;
      let cursor = x;
      const runs: TextLayoutRun[] = row.runs.map((run) => {
        const placed = { ...run, x: cursor, baseline, wordSpacing };
        cursor += run.width + wordSpacing * (run.text.match(/ /gu) ?? []).length;
        return placed;
      });
      top += row.height;
      return { text: value, x, baseline, width: row.width, wordSpacing, runs };
    });
    top += paragraphSpacing;
    return result;
  });
  const first = lineMetrics[0]!;
  return { text, lines, size: { width, height }, bounds: { x: 0, y: 0, width, height }, lineHeight: first.height,
    fontMetrics: { ascent: first.ascent, descent: first.descent } };
}
