import { Box, Typography } from "@mui/material";
import { useRef, useState, type DragEvent } from "react";
import { CompactPropertyField } from "../components/CompactPropertyField";

export function InlinePageName({ name, active, onActivate, onCommit, onDragStart, onCancelDrag }: {
  name: string;
  active: boolean;
  onActivate(): void;
  onCommit(name: string): void;
  onDragStart(event: DragEvent<HTMLElement>): void;
  onCancelDrag(): void;
}): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const editingRef = useRef(false);
  const beginRename = (): void => {
    editingRef.current = true;
    setDraft(name);
    setEditing(true);
  };
  const finishRename = (commit: boolean): void => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (commit && draft !== name) onCommit(draft);
  };

  return (
    <Box role="button" tabIndex={editing ? -1 : 0} aria-label={`Open page ${name}`}
      aria-current={active ? "page" : undefined} draggable={!editing}
      onDragStart={onDragStart} onClick={() => { if (!editing) onActivate(); }}
      onDoubleClick={(event) => {
        if (!editing) { event.stopPropagation(); beginRename(); }
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "F2") { event.preventDefault(); beginRename(); }
        else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onActivate(); }
        else if (event.key === "Escape") onCancelDrag();
      }} sx={{
        minWidth: 0, flex: 1, cursor: "pointer", px: 0.5,
        "&:focus-visible": { outline: "1px solid var(--df-focus)", outlineOffset: -1 },
      }}>
      {editing ? (
        <CompactPropertyField autoFocus fullWidth size="small" value={draft}
          inputProps={{ "aria-label": "Page name" }}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={() => finishRename(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); finishRename(true); }
            else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finishRename(false); }
          }} />
      ) : <Typography variant="body2" noWrap title={`${name} — double-click or press F2 to rename`}>{name}</Typography>}
    </Box>
  );
}
