import { Divider, ListItemIcon, ListItemText, Menu, MenuItem, Typography } from "@mui/material";
import { EditorCommandIcon, type EditorCommandIconName } from "./EditorCommandButton";
import { editorControlStyles } from "../../theme/editor-control-styles";

export interface EditorContextMenuItem {
  label: string;
  icon: EditorCommandIconName;
  shortcut?: string;
  disabled?: boolean;
  separator?: boolean;
  run(): void;
}

export function EditorObjectContextMenu({ anchor, items, onClose, onShortcut }: {
  anchor: { left: number; top: number } | null;
  items: EditorContextMenuItem[];
  onClose(): void;
  onShortcut(event: KeyboardEvent): void;
}) {
  return <Menu open={anchor !== null} onClose={onClose} anchorReference="anchorPosition"
    anchorPosition={anchor ?? undefined} MenuListProps={{ "aria-label": "Object actions" }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); return; }
      onShortcut(event.nativeEvent);
      if (event.nativeEvent.defaultPrevented) { event.preventDefault(); event.stopPropagation(); onClose(); }
    }} slotProps={{ paper: { sx: { minWidth: 232 } } }}>
    {items.flatMap((item) => [
      ...(item.separator ? [<Divider key={`${item.label}:separator`} />] : []),
      <MenuItem key={item.label} disabled={item.disabled} onClick={() => { item.run(); onClose(); }} sx={editorControlStyles.menuItem}>
        <ListItemIcon><EditorCommandIcon name={item.icon} /></ListItemIcon>
        <ListItemText primary={item.label} />
        {item.shortcut ? <Typography variant="caption" sx={editorControlStyles.menuShortcut}>{item.shortcut}</Typography> : null}
      </MenuItem>,
    ])}
  </Menu>;
}
