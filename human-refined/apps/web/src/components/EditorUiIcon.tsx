import { type SVGProps } from "react";
import { editorDesignTokens } from "../theme/editor-design-tokens";

export function EditorUiIcon({ size = editorDesignTokens.size.icon, children, style, ...props }:
  SVGProps<SVGSVGElement> & { size?: number }) {
  return <svg aria-hidden="true" focusable="false" data-editor-icon="true"
    width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={editorDesignTokens.stroke} strokeLinecap="round" strokeLinejoin="round"
    {...props} style={{ display: "block", flexShrink: 0, ...style }}>{children}</svg>;
}

export function EditorDropdownIcon(props: SVGProps<SVGSVGElement>) {
  return <EditorUiIcon {...props} data-editor-icon="chevron" size={editorDesignTokens.size.chevron}><path d="m7 10 5 5 5-5" /></EditorUiIcon>;
}
