import { CanvasTextLines } from "./CanvasTextLines";
import { fontSettings, textFontWeight } from "../../../../../packages/design-core/typography/text-style";
import { useLayoutEffect, useRef } from "react";
import type { AuthoredTextLayer } from "../../models/authored-design";
import {
  fontFamilyCss,
  type TextLayoutResult,
} from "../../../../../packages/design-core/text/shared-text-layout-rules";

interface CanvasTextEditorProps {
  layer: AuthoredTextLayer;
  value: string;
  initialCaret: number;
  layout: TextLayoutResult;
  onInput(value: string): void;
  onCancel(): void;
  onSelect?(start: number, end: number): void;
}

/** Binds native text input to the controller's transient draft in layer coordinates. */
export function CanvasTextEditor({
  layer,
  value,
  initialCaret,
  layout,
  onInput,
  onCancel,
  onSelect,
}: CanvasTextEditorProps): React.JSX.Element {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const initialSelection = useRef(initialCaret);
  const { style } = layer;
  const { red, green, blue, alpha } = style.color;
  const autoWidth = layer.widthMode === "auto";
  const width = Math.max(1, layout.size.width) + (autoWidth ? 2 : 0);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input !== null) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(initialSelection.current, initialSelection.current);
    }
  }, []);

  const mixed = Boolean(layer.textRuns?.length);
  return (
    <>
    {mixed && <g pointerEvents="none"><CanvasTextLines style={style} layout={layout} /></g>}
    <foreignObject
      data-text-edit-region="true"
      width={width}
      height={layout.size.height}
      style={{ overflow: "visible", pointerEvents: "all" }}
    >
      <textarea
        ref={inputRef}
        aria-label="Edit text on canvas"
        aria-keyshortcuts="Escape"
        value={value}
        wrap={autoWidth ? "off" : "soft"}
        rows={Math.max(1, layout.lines.length)}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        onChange={(event) => onInput(event.currentTarget.value)}
        onSelect={(event) => onSelect?.(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)}
        onBlur={(event) => onSelect?.(event.currentTarget.selectionStart, event.currentTarget.selectionEnd)}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
            event.currentTarget.closest<SVGSVGElement>("[data-designflow-canvas]")?.focus({ preventScroll: true });
          }
        }}
        style={{
          display: "block",
          boxSizing: "border-box",
          width: "100%",
          height: "100%",
          minWidth: 0,
          margin: 0,
          padding: 0,
          border: 0,
          outline: "1px solid var(--df-accent, #4f46c4)",
          background: "transparent",
          resize: "none",
          scrollbarWidth: "none",
          fontFamily: fontFamilyCss(style),
          fontSize: style.fontSize,
          fontWeight: textFontWeight(style),
          fontOpticalSizing: "none",
          fontVariationSettings: fontSettings(style.fontAxes),
          fontFeatureSettings: fontSettings(style.fontFeatures),
          textDecoration: style.decoration,
          fontStyle: style.italic ? "italic" : "normal",
          lineHeight: `${layout.lineHeight}px`,
          letterSpacing: style.letterSpacing,
          textAlign: style.horizontalAlignment,
          color: mixed ? "transparent" : `rgba(${red * 255}, ${green * 255}, ${blue * 255}, ${alpha})`,
          caretColor: "var(--df-accent, #4f46c4)",
          userSelect: "text",
          touchAction: "auto",
        }}
      />
    </foreignObject>
    </>
  );
}
