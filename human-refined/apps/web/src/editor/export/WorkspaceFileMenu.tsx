import { useId, useMemo, useRef, useState } from "react";
import { Button, CircularProgress, Divider, ListItemIcon, ListSubheader, Menu, MenuItem } from "@mui/material";
import { EditorDropdownIcon } from "../../components/EditorUiIcon";
import { StudioActionIcon } from "../../components/StudioActionIcon";
import { DesignDocumentInterface } from "../../data/api/design-document-interface";
import { FigmaFileInterface } from "../../data/api/figma-file-interface";
import { useDesignStore } from "../../state/useDesignStore";
import { editorControlStyles } from "../../theme/editor-control-styles";

export function WorkspaceFileMenu({
  documentActionsAvailable, onOpenPackages, onExportDesign, onFeedback,
}: {
  documentActionsAvailable: boolean;
  onOpenPackages(): void;
  onExportDesign(): void;
  onFeedback(message: string, severity: "success" | "error"): void;
}): React.JSX.Element {
  const menuId = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const files = useMemo(() => new FigmaFileInterface(), []);
  const documents = useMemo(() => new DesignDocumentInterface(), []);
  const pendingRef = useRef(false); const [pending, setPending] = useState(false);
  const saveCopy = async (): Promise<void> => {
    const draft = useDesignStore.getState().getOpenDesignDraftProjection();
    if (draft === null || pendingRef.current) return;
    pendingRef.current = true; setPending(true);
    const snapshot = structuredClone(draft.currentDesign);
    const filename = `${draft.documentName.replace(/[\\/\u0000-\u001f\u007f]/g, "_").replace(/\.fig$/i, "").trim() || "Design"}.fig`;
    try {
      let revisionId = draft.acknowledgedRevisionId;
      if (draft.isDirty) {
        const savedRevision = await documents.saveDocument();
        if (savedRevision === null) throw new Error("Save the document successfully before creating a Figma local copy.");
        const reconciled = useDesignStore.getState().getOpenDesignDraftProjection();
        if (reconciled?.documentId !== draft.documentId || reconciled.acknowledgedRevisionId !== savedRevision || JSON.stringify(reconciled.acknowledgedDesign) !== JSON.stringify(snapshot)) throw new Error("The saved revision does not match the captured local copy. Try saving again.");
        revisionId = savedRevision;
      }
      const result = await files.exportFile({ documentId: draft.documentId, revisionId, filename });
      const copied = new Uint8Array(result.bytes.byteLength); copied.set(result.bytes);
      const url = URL.createObjectURL(new Blob([copied.buffer], { type: result.mimeType }));
      const link = window.document.createElement("a"); link.href = url; link.download = filename;
      try { window.document.body.appendChild(link); link.click(); } finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 60_000); }
      onFeedback(`Saved local copy: ${filename}`, "success");
    } catch (error) { onFeedback(error instanceof Error ? error.message : "The Figma local copy could not be saved.", "error"); }
    finally { pendingRef.current = false; setPending(false); }
  };
  return <>
    <Button id={`${menuId}-button`} size="small" endIcon={<EditorDropdownIcon />}
      aria-haspopup="menu" aria-expanded={anchor !== null} aria-controls={anchor === null ? undefined : menuId}
      onClick={(event) => setAnchor(event.currentTarget)}>
      File
    </Button>
    <Menu open={anchor !== null} anchorEl={anchor} onClose={() => setAnchor(null)}
      slotProps={{ list: {
        id: menuId,
        "aria-labelledby": `${menuId}-button`,
        sx: {
          "& .MuiListSubheader-root": { typography: "caption", lineHeight: "24px" },
          "& .MuiDivider-root": { my: 0.5 },
        },
      } }}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      transformOrigin={{ vertical: "top", horizontal: "right" }}>
      {documentActionsAvailable && <ListSubheader disableSticky>Figma</ListSubheader>}
      {documentActionsAvailable && <MenuItem disabled={pending} sx={editorControlStyles.menuItem}
        onClick={() => { setAnchor(null); void saveCopy(); }}>
        <ListItemIcon>{pending ? <CircularProgress size={17} /> : <StudioActionIcon name="download" />}</ListItemIcon>
        {pending ? "Saving Figma local copy…" : "Save local copy (.fig)"}
      </MenuItem>}
      {documentActionsAvailable && <Divider component="li" />}
      <ListSubheader disableSticky>Portable packages</ListSubheader>
      <MenuItem sx={editorControlStyles.menuItem} onClick={() => { setAnchor(null); onOpenPackages(); }}>
        <ListItemIcon><StudioActionIcon name="package" /></ListItemIcon>
        Import or export packages
      </MenuItem>
      {documentActionsAvailable && <Divider component="li" />}
      {documentActionsAvailable && <ListSubheader disableSticky>Export</ListSubheader>}
      {documentActionsAvailable && <MenuItem sx={editorControlStyles.menuItem}
        onClick={() => { setAnchor(null); onExportDesign(); }}>
        <ListItemIcon><StudioActionIcon name="export" /></ListItemIcon>
        Export design
      </MenuItem>}
    </Menu>
  </>;
}
