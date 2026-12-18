import { fontFamilyCss } from "../../../../../packages/design-core/text/shared-text-layout-rules";
import type { TextLayoutResult } from "../../../../../packages/design-core/types/design-text-layout";
import { fontSettings, textFontWeight } from "../../../../../packages/design-core/typography/text-style";
import type { TextLayerStyle } from "../../models/design-primitives";

export function CanvasTextLines({ style, layout, fill }: {
  style: TextLayerStyle;
  layout: TextLayoutResult;
  fill?: string;
}): React.JSX.Element {
  return <text data-canvas-text="true" xmlSpace="preserve">
    {layout.lines.map((line, index) => <tspan key={index} data-text-row={index}>
      {(line.runs ?? [{ ...line, style }]).map((run, runIndex) => {
        const { red, green, blue, alpha } = run.style.color;
        return <tspan key={runIndex} x={run.x} y={run.baseline} wordSpacing={run.wordSpacing}
          fill={line.runs ? `rgb(${red * 100}% ${green * 100}% ${blue * 100}% / ${alpha})` : fill ?? `rgb(${red * 100}% ${green * 100}% ${blue * 100}% / ${alpha})`}
          fontFamily={fontFamilyCss(run.style)} fontSize={run.style.fontSize} fontWeight={textFontWeight(run.style)}
          fontStyle={run.style.italic ? "italic" : "normal"} letterSpacing={run.style.letterSpacing}
          textDecoration={run.style.decoration} style={{ fontOpticalSizing: "none", fontVariationSettings: fontSettings(run.style.fontAxes), fontFeatureSettings: fontSettings(run.style.fontFeatures) }}>
          {run.text}
        </tspan>;
      })}
    </tspan>)}
  </text>;
}
