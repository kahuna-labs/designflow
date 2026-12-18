import { useEditorThemeMode } from "../state/useThemePreferenceStore";
import { editorUiThemes } from "./editor-ui";
import { editorWorkspaceThemes } from "./editor-workspace-theme";

export function useEditorUiTheme() {
  return editorUiThemes[useEditorThemeMode()];
}
export function useEditorWorkspaceTheme() {
  return editorWorkspaceThemes[useEditorThemeMode()];
}
