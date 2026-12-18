import type { AuthoredDesignLayerRecord } from "../../models/authored-design";
import { EditorUiIcon } from "../../components/EditorUiIcon";

const paths: Record<AuthoredDesignLayerRecord["kind"], string> = {
  frame: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8v8H8Z",
  group: "M3 3h18v18H3V3Zm4 4h5v5H7V7Zm5 5h5v5h-5v-5",
  rectangle: "M4 5h16v14H4V5Z",
  ellipse: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z",
  polygon: "m12 3 9 7-3 11H6L3 10l9-7Z",
  line: "M4 20 20 4",
  "vector-path": "M4 17 9 5l6 14 5-12M2 15h4v4H2v-4Zm5-12h4v4H7V3Zm6 14h4v4h-4v-4Zm5-12h4v4h-4V5Z",
  text: "M4 5h16M12 5v15M8 20h8",
  image: "M3 4h18v16H3V4Zm0 13 6-6 4 4 3-3 5 5M7 8h.01",
  boolean: "M3 4h11v6h7v11H10v-6H3V4Z",
  "mask-group": "M4 4h16v16H4V4Zm4 8a4 4 0 1 0 8 0 4 4 0 0 0-8 0Z",
  "component-definition": "m12 3 9 9-9 9-9-9 9-9Z",
  "component-instance": "m12 3 9 9-9 9-9-9 9-9Zm0 5 4 4-4 4-4-4 4-4Z",
};

export function LayerTypeIcon({ kind, section = false }: { kind: AuthoredDesignLayerRecord["kind"]; section?: boolean }): React.JSX.Element {
  return <EditorUiIcon data-layer-type-icon={section ? "section" : kind} style={{ color: "var(--df-muted)" }}>
    <path d={section ? "M4 8V4h7l2 3h7v13H4V8Z" : paths[kind]} />
  </EditorUiIcon>;
}
