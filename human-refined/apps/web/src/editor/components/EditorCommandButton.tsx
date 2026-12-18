import { Button, Tooltip, type ButtonProps } from "@mui/material";
import { Children, type ReactNode } from "react";
import { EditorUiIcon } from "../../components/EditorUiIcon";
import { editorControlStyles } from "../../theme/editor-control-styles";

const paths = {
  search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 6 6",
  filter: "M4 6h16M7 12h10M10 18h4",
  cut: "m9 9 11 11M9 15 20 4M5 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  paste: "M8 5H5v16h14V5h-3M8 3h8v5H8V3Zm0 10h8M8 17h6",
  save: "M5 4h12l3 3v13H4V4h1Zm3 0v6h8V4M8 20v-7h8v7",
  undo: "M9 5 4 10l5 5M4 10h9a6 6 0 0 1 6 6",
  redo: "m15 5 5 5-5 5M20 10h-9a6 6 0 0 0-6 6",
  back: "m10 5-7 7 7 7M3 12h18",
  play: "m8 4 12 8-12 8V4Z",
  fit: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8v8H8Z",
  ruler: "m3 15 12-12 6 6-12 12-6-6Zm4-4 3 3m1-7 3 3m1-7 3 3",
  grid: "M4 4h16v16H4V4Zm0 8h16M12 4v16",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7",
  add: "M12 4v16M4 12h16",
  minus: "M4 12h16",
  close: "m5 5 14 14M19 5 5 19",
  copy: "M8 8h12v12H8V8Zm8-4H4v12",
  reset: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  link: "m9 15 6-6M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 10a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1",
  unlink: "m3 3 18 18M8 16l-1 1a4 4 0 0 1-6-6l3-3m12 0 1-1a4 4 0 0 1 6 6l-3 3M10 14l4-4",
  crop: "M7 3v14h14M3 7h14v14",
  check: "m4 12 5 5L20 6",
  frame: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8v8H8Z",
  gradientAxis: "M6 17 18 7m-12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-10a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  group: "M3 3h18v18H3V3Zm4 4h5v5H7V7Zm5 5h5v5h-5v-5",
  ungroup: "M3 3h8v8H3V3Zm10 10h8v8h-8v-8M15 3h6v6M3 15v6h6",
  mask: "M4 4h16v16H4V4Zm4 8a4 4 0 1 0 8 0 4 4 0 0 0-8 0Z",
  vector: "M4 17 9 5l6 14 5-12M2 15h4v4H2v-4Zm5-12h4v4H7V3Zm6 14h4v4h-4v-4Zm5-12h4v4h-4V5Z",
  left: "M4 3v18M7 7h12v4H7V7Zm0 7h8v4H7v-4",
  right: "M20 3v18M5 7h12v4H5V7Zm4 7h8v4H9v-4",
  top: "M3 4h18M7 7h4v12H7V7Zm7 0h4v8h-4V7",
  bottom: "M3 20h18M7 5h4v12H7V5Zm7 4h4v8h-4V9",
  horizontal: "M12 3v18M4 7h16v4H4V7Zm3 7h10v4H7v-4",
  vertical: "M3 12h18M7 4h4v16H7V4Zm7 3h4v10h-4V7",
  distribute: "M3 4v16M21 4v16M6 7h4v10H6V7Zm8 0h4v10h-4V7",
  distributeVertical: "M4 3h16M4 21h16M7 6h10v4H7V6Zm0 8h10v4H7v-4",
  front: "M8 4h12v12H8V4Zm-4 4v12h12",
  behind: "M4 8h12v12H4V8Zm4-4h12v12",
  locate: "M13 4h7v7M20 4 9 15M17 14v6H4V7h6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z",
  eyeOff: "m3 3 18 18M9 5a11 11 0 0 1 3 0c6 0 10 7 10 7a19 19 0 0 1-4 4M6 6a19 19 0 0 0-4 6s4 7 10 7a11 11 0 0 0 4-1",
  lock: "M6 10h12v11H6V10Zm3 0V6a3 3 0 0 1 6 0v4M12 14v3",
  unlock: "M6 10h12v11H6V10Zm3 0V6a3 3 0 0 1 6 0M12 14v3",
  more: "M5 11h2v2H5v-2Zm6 0h2v2h-2v-2Zm6 0h2v2h-2v-2",
  union: "M3 4h11v6h7v11H10v-6H3V4Z",
  subtract: "M3 4h11v6h-4v5H3V4Zm7 6h11v11H10V10Z",
  intersect: "M3 4h11v11H3V4Zm7 6h11v11H10V10Zm0 0h4v5h-4v-5",
  exclude: "M3 4h11v11H3V4Zm7 6h11v11H10V10M10 10l4 5m0-5-4 5",
  page: "M6 3h9l4 4v14H6V3Zm9 0v5h4M9 12h7M9 16h7",
} as const;

export type EditorCommandIconName = keyof typeof paths;
export function EditorCommandIcon({ name }: { name: EditorCommandIconName }): React.JSX.Element {
  return <EditorUiIcon>
    <path d={paths[name]} />
  </EditorUiIcon>;
}

const commandIcons: Record<string, EditorCommandIconName> = {
  "back to documents": "back", save: "save", undo: "undo", redo: "redo",
  "save as new": "copy", "creating copy…": "copy", "reload newer version": "reset",
  present: "play", "present from start": "play", "fit page": "fit", "fit selection": "fit",
  "100%": "fit", rulers: "ruler", grid: "grid", view: "eye", actions: "more",
  "delete guide": "trash", "delete anchor": "trash", delete: "trash", remove: "trash",
  page: "page", "+": "add", create: "add", "create component": "add", "add subpath": "add",
  "add interaction": "add", "create interaction": "add", "create variant family": "add",
  cancel: "close", "cancel draft": "close", discard: "trash", hide: "close",
  "reset fill": "reset", "reset all overrides": "reset", "detach instance": "unlink",
  crop: "crop", "finish crop": "check", "replace image": "reset", "replacing…": "reset",
  replace: "reset", "locate destination": "locate", "go to main component": "locate",
  "remove interaction": "trash", "set start frame": "play", "set default": "check",
  "duplicate variant member": "copy", "release boolean": "unlink", "flatten to vector": "vector",
  release: "unlink", flatten: "vector", frame: "frame", group: "group", ungroup: "ungroup",
  mask: "mask", "edit mask": "crop", "release mask": "unlink", "wrap in auto layout": "frame",
  vectorize: "vector", "edit vector": "vector", "finish editing vector": "check", "finish path": "check",
  "back to mask": "back", left: "left", right: "right", top: "top", bottom: "bottom",
  "h center": "horizontal", "v center": "vertical", "distribute h": "distribute", "distribute v": "distributeVertical",
  front: "front", back: "behind", forward: "front", backward: "behind",
  union: "union", subtract: "subtract", intersect: "intersect", exclude: "exclude",
  insert: "add", "import image": "add", "use for selected image": "reset",
  "insert variant": "add", "insert component": "add", inspector: "more",
};

function textLabel(children: ReactNode): string {
  return Children.toArray(children).map((child) =>
    typeof child === "string" || typeof child === "number" ? String(child) : "",
  ).join(" ").replace(/\s+/g, " ").trim();
}

/** Retains Button's event, disabled, focus, color and selection behavior. */
export function EditorCommandButton({ children, ...props }: ButtonProps): React.JSX.Element {
  const label = props["aria-label"] ?? textLabel(children);
  const key = label.toLowerCase();
  const icon = commandIcons[key] ?? commandIcons[textLabel(children).toLowerCase()] ??
    (/^reset /.test(key) ? "reset" : /^open subpath /.test(key) ? "unlink" :
      /^close subpath /.test(key) ? "link" : undefined);
  if (icon === undefined) return <Button {...props}>{children}</Button>;

  return (
    <Tooltip title={label}>
      <span style={{ display: "inline-flex", flexShrink: 0 }}>
        <Button {...props} aria-label={label} sx={[
          editorControlStyles.command,
          ...(Array.isArray(props.sx) ? props.sx : props.sx ? [props.sx] : []),
        ]}>
          <EditorCommandIcon name={icon} />
        </Button>
      </span>
    </Tooltip>
  );
}
