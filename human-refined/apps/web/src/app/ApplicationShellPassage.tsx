import { FeedbackAlert as Alert } from "../components/FeedbackAlert";
import { isCanvasScreen } from "../../../../packages/design-core/scene/canvas-sections";
import * as React from "react";
import {
  Box,
  Button,
  CssBaseline,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  ThemeProvider,
  Tooltip,
  Toolbar,
  Typography,
} from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";

import type { DocumentLibraryQueryResult } from "../contracts/document-transport";
import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
  ImageSourceIdentity,
} from "../models/design-primitives";
import type { PersonalTemplateIdentity } from "../models/design-domain";
import type {
  BrowserEditorContinuityProjection,
  OpenDesignDraftProjection,
} from "../models/runtime-projections";

import { AccountControlPresentationRuntime } from "./account-control-presentation-runtime";
import { DesignFlowMark } from "../components/DesignFlowMark";
import { StudioActionIcon } from "../components/StudioActionIcon";
import {
  FeedbackToastStack,
  type FeedbackToastNotice,
} from "../components/FeedbackToastStack";
import type { DesignFlowStateStoreAccess } from "../state/auth-session-projection";
import { CanvasEditingController } from "../editor/canvas/CanvasEditingController";
import { DesignDocumentDraft } from "../editor/design-document-draft";
import {
  DesignDocumentInterface,
  type DesignDocumentHostActions,
} from "../data/api/design-document-interface";
import { ImageAssetInterface } from "../data/api/image-asset-interface";
import { PersonalDocumentLibraryInterface } from "../data/queries/personal-document-library-interface";
import { DocumentLibrary } from "../library/DocumentLibrary";
import { EditorContinuity } from "../editor/editor-continuity";
import { ExportJobInterface } from "../editor/export/ExportJobInterface";
import { useEditorUiTheme, useEditorWorkspaceTheme } from "../theme/useEditorTheme";
import { PackageImportAndExportControls } from "../library/PackageImportAndExportControls";
import { WorkspaceFileMenu } from "../editor/export/WorkspaceFileMenu";
import { FigmaCompatibilityDialog } from "../library/FigmaCompatibilityDialog";
import type { FigmaCompatibilityReport } from "../../../../packages/design-core/types/figma-compatibility";
import { PersonalTemplateInterface } from "../data/api/personal-template-interface";
import { PrototypePresentationController } from "../prototype/prototype-presentation-controller";
import { TemplateProjection } from "../editor/templates/template-projection";
import { useDesignStore } from "../state/useDesignStore";
import { useEditorUiStore } from "../state/useEditorUiStore";

type WorkspaceId = "documents" | "editor";
type WorkspaceSelection = "Documents" | "Design editor" | "DocumentLibrary";

interface ApplicationShellPassageProps {
  ui_store: DesignFlowStateStoreAccess;
}

type ShellOperation =
  | { kind: "package" }
  | { kind: "export" }
  | {
      kind: "template";
      accountId: AccountIdentity;
      templateProjection: TemplateProjection;
      documentId: AuthoredDocumentIdentity;
      revisionId: OpenDesignDraftProjection["acknowledgedRevisionId"];
      documentName: string;
    }
  | {
      kind: "template-selection";
      accountId: AccountIdentity;
      templateProjection: TemplateProjection;
    }
  | {
      kind: "prototype-presentation";
      snapshot: OpenDesignDraftProjection["currentDesign"];
      launchContext: BrowserEditorContinuityProjection;
      imageSourceAssets: ReadonlyMap<
        ImageSourceIdentity,
        { href: string; width: number; height: number }
      >;
      imageAssetObjectUrls: string[];
    };

interface ShellRuntime {
  initialize(templateProjection: unknown): void;
  reassessComposition(): void;
  prepareAccountControl(): Promise<React.ReactElement>;
  setAccountControlView(view: React.ReactNode): void;
  selectGovernorComponent(componentId: string): void;
  selectWorkspace(workspace: WorkspaceSelection): void;
  completeImportedDocument(
    documentId: AuthoredDocumentIdentity,
    installImportedDocument?: () => void,
  ): Promise<void>;
  activateLocalOperation(operation: string): Promise<void>;
  teardown(): void;
}

let activeShellRuntime: ShellRuntime | null = null;

function requireShellRuntime(): ShellRuntime {
  if (activeShellRuntime === null) {
    throw new Error("The application shell is not mounted.");
  }

  return activeShellRuntime;
}

function failureMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  throw error;
}

function authenticatedAccountId(
  projection: ReturnType<DesignFlowStateStoreAccess["getSnapshot"]>,
): AccountIdentity | undefined {
  if (projection === null || projection.result.kind !== "authenticated") {
    return undefined;
  }

  return projection.result.accountId;
}

function makePresentationContext(
  draft: OpenDesignDraftProjection,
  continuity: EditorContinuity,
): BrowserEditorContinuityProjection {
  let current = useEditorUiStore.getState().continuity;

  if (current.activePageId === undefined) {
    continuity.initializeOpenedDocument(draft.currentDesign);
    current = useEditorUiStore.getState().continuity;
  }

  const activePageId = current.activePageId;
  const view = current.view;

  if (activePageId === undefined || view === undefined) {
    throw new Error("Presentation requires initialized editor page and view context.");
  }

  if (!draft.currentDesign.pages.some((page) => page.pageId === activePageId)) {
    throw new Error("The active editor page does not belong to the open design.");
  }

  const context: BrowserEditorContinuityProjection = {
    activePageId,
    selection: (current.selection?.length === 1 ? current.selection : []).filter((reference) => {
      if (reference.kind !== "authored-layer") {
        return false;
      }
      const selected = draft.currentDesign.layers[reference.layerId];
      return selected?.kind === "frame" && isCanvasScreen(draft.currentDesign, selected);
    }),
    activeTool: current.activeTool ?? "select",
    mode: current.mode ?? "design",
    view,
    panels: current.panels,
    expandedLayerIds: current.expandedLayerIds ?? [],
    grid: {
      visible: current.grid.visible ?? false,
      spacing: current.grid.spacing,
    },
    rulersVisible: current.rulersVisible ?? false,
    ...(current.selectedPrototypeInteractionId === undefined
      ? {}
      : {
          selectedPrototypeInteractionId:
            current.selectedPrototypeInteractionId,
        }),
    ...(current.selectedComponentAssetId === undefined
      ? {}
      : { selectedComponentAssetId: current.selectedComponentAssetId }),
  };

  return context;
}

async function resolvePresentationImageAssets(
  snapshot: OpenDesignDraftProjection["currentDesign"],
  imageAssetInterface: ImageAssetInterface,
): Promise<{
  imageSourceAssets: ReadonlyMap<
    ImageSourceIdentity,
    { href: string; width: number; height: number }
  >;
  objectUrls: string[];
}> {
  const imageSourceAssets = new Map<
    ImageSourceIdentity,
    { href: string; width: number; height: number }
  >();
  const objectUrls: string[] = [];

  try {
    for (const sourceId of snapshot.imageSourceIds) {
      const metadata = await imageAssetInterface.readSourceMetadata(sourceId);
      const content = await imageAssetInterface.readSourceBytes(sourceId);

      if (metadata.sourceId !== sourceId) {
        throw new Error("An authorized image metadata response changed identity.");
      }

      if (content.sourceId !== sourceId) {
        throw new Error("An authorized image content response changed identity.");
      }

      if (metadata.mediaType !== content.mediaType) {
        throw new Error("Image metadata and content media types do not match.");
      }

      const bytes = new Uint8Array(content.bytes.byteLength);
      bytes.set(content.bytes);
      const href = URL.createObjectURL(
        new Blob([bytes.buffer], { type: content.mediaType }),
      );
      objectUrls.push(href);
      imageSourceAssets.set(sourceId, {
        href,
        width: metadata.width,
        height: metadata.height,
      });
    }

    return { imageSourceAssets, objectUrls };
  } catch (error) {
    for (const href of objectUrls) {
      URL.revokeObjectURL(href);
    }
    throw error;
  }
}

export function ApplicationShellPassage({
  ui_store: authSessionProjection,
}: ApplicationShellPassageProps): React.ReactElement {
  const editorUiTheme = useEditorUiTheme();
  const editorWorkspaceTheme = useEditorWorkspaceTheme();
  const queryClient = useQueryClient();
  const [workspace, setWorkspace] = React.useState<WorkspaceId>("documents");
  const [activeOperation, setActiveOperation] =
    React.useState<ShellOperation | null>(null);
  const [packageSurfaceMounted, setPackageSurfaceMounted] =
    React.useState(false);
  const [exportSurfaceMounted, setExportSurfaceMounted] =
    React.useState(false);
  const [accountControlView, setAccountControlView] =
    React.useState<React.ReactNode>(null);
  const [shellFeedback, setShellFeedback] = React.useState<string | null>(null);
  const [figmaImportReport, setFigmaImportReport] = React.useState<FigmaCompatibilityReport | null>(null);
  const [figmaReportOpen, setFigmaReportOpen] = React.useState(false);
  const [figmaCopyFeedback, setFigmaCopyFeedback] = React.useState<{ message: string; severity: "success" | "error" } | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] =
    React.useState<PersonalTemplateIdentity | null>(null);

  const accountControlRuntime = React.useMemo(
    () => new AccountControlPresentationRuntime(authSessionProjection),
    [authSessionProjection],
  );
  const designDraft = React.useMemo(() => new DesignDocumentDraft(), []);
  const editorContinuity = React.useMemo(() => new EditorContinuity(), []);
  const personalDocumentLibraryInterface = React.useMemo(
    () => new PersonalDocumentLibraryInterface(queryClient),
    [queryClient],
  );
  const imageAssetInterface = React.useMemo(
    () => new ImageAssetInterface(),
    [],
  );
  const designDocumentHostActions = React.useMemo<DesignDocumentHostActions>(
    () => ({
      refreshDocumentCollection: async () => {
        const ownerAccountId = authenticatedAccountId(
          authSessionProjection.getSnapshot(),
        );

        if (ownerAccountId === undefined) {
          throw new Error(
            "An authenticated account is required to refresh the document collection.",
          );
        }

        return personalDocumentLibraryInterface.retrieveCandidates(
          ownerAccountId,
        );
      },
      selectWorkspace: (selectedWorkspace) =>
        ApplicationShellPassage.selectWorkspace(selectedWorkspace),
    }),
    [authSessionProjection, personalDocumentLibraryInterface],
  );
  const designDocumentInterface = React.useMemo(
    () => new DesignDocumentInterface(designDocumentHostActions),
    [designDocumentHostActions],
  );
  const designDocumentSnapshot = React.useSyncExternalStore(
    designDocumentInterface.subscribe,
    designDocumentInterface.getSnapshot,
    designDocumentInterface.getSnapshot,
  );

  const draftProjection = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );
  const sessionProjection = authSessionProjection.useSnapshot();
  const accountId = authenticatedAccountId(sessionProjection);

  const draftRef = React.useRef<OpenDesignDraftProjection | null>(null);
  const workspaceRef = React.useRef<WorkspaceId>(workspace);
  const initializedRef = React.useRef(false);
  const suppliedTemplateProjectionRef =
    React.useRef<TemplateProjection | null>(null);
  const presentationControllerRef =
    React.useRef<PrototypePresentationController | null>(null);
  const launchedPresentationRef = React.useRef<ShellOperation | null>(null);
  const templateInterfaceRef =
    React.useRef<PersonalTemplateInterface | null>(null);
  const localOperationSequenceRef = React.useRef(0);

  draftRef.current = draftProjection;
  workspaceRef.current = workspace;

  const runtime = React.useMemo<ShellRuntime>(() => {
    const requireDraft = (): OpenDesignDraftProjection => {
      const current = designDraft.getOpenDesignDraftProjection();

      if (current === null) {
        throw new Error("An open design document is required for this operation.");
      }

      return current;
    };

    const requireAccountId = (): AccountIdentity => {
      const current = authenticatedAccountId(authSessionProjection.getSnapshot());

      if (current === undefined) {
        throw new Error("An authenticated account is required for this operation.");
      }

      return current;
    };

    const requireEditorWorkspace = (): void => {
      if (workspaceRef.current !== "editor") {
        throw new Error("This operation is available from the Design editor workspace.");
      }
    };

    const templateProjectionFor = (
      ownerAccountId: AccountIdentity,
    ): TemplateProjection => {
      const current = suppliedTemplateProjectionRef.current;
      if (current?.getSnapshot().ownerAccountId === ownerAccountId) {
        return current;
      }

      const projection = new TemplateProjection(ownerAccountId);
      suppliedTemplateProjectionRef.current = projection;
      return projection;
    };

    const shellRuntime: ShellRuntime = {
      initialize(templateProjection: unknown): void {
        if (
          templateProjection !== null &&
          templateProjection !== undefined
        ) {
          if (!(templateProjection instanceof TemplateProjection)) {
            throw new TypeError(
              "The shell template projection must be a TemplateProjection.",
            );
          }

          suppliedTemplateProjectionRef.current = templateProjection;
        }

      },

      reassessComposition(): void {
        if (initializedRef.current) {
          return;
        }

        initializedRef.current = true;
        setWorkspace("documents");
        setActiveOperation(null);
        setShellFeedback(null);
        setSelectedTemplateId(null);
      },

      async prepareAccountControl(): Promise<React.ReactElement> {
        const element = await accountControlRuntime.preparePresentation();
        shellRuntime.setAccountControlView(element);
        return element;
      },

      setAccountControlView(view: React.ReactNode): void {
        setAccountControlView(view);
      },

      selectGovernorComponent(componentId: string): void {
        if (componentId === "DocumentLibrary") {
          shellRuntime.selectWorkspace("Documents");
          return;
        }

        if (componentId === "CanvasEditingController") {
          shellRuntime.selectWorkspace("Design editor");
          return;
        }

        throw new TypeError(`Unknown application workspace: ${componentId}.`);
      },

      selectWorkspace(selectedWorkspace: WorkspaceSelection): void {
        if (
          selectedWorkspace === "Documents" ||
          selectedWorkspace === "DocumentLibrary"
        ) {
          if (
            workspaceRef.current === "editor" &&
            designDraft.getOpenDesignDraftProjection()?.isDirty === true
          ) {
            designDocumentInterface.handleBackToDocuments();
            return;
          }

          localOperationSequenceRef.current += 1;
          setWorkspace("documents");
          setActiveOperation(null);
          setShellFeedback(null);
          return;
        }

        if (selectedWorkspace === "Design editor") {
          requireAccountId();
          requireDraft();
          localOperationSequenceRef.current += 1;
          setWorkspace("editor");
          setActiveOperation(null);
          setShellFeedback(null);
          return;
        }

        throw new TypeError(`Unknown application workspace: ${selectedWorkspace}.`);
      },

      async completeImportedDocument(
        documentId: AuthoredDocumentIdentity,
        installImportedDocument?: () => void,
      ): Promise<void> {
        const ownerAccountId = requireAccountId();
        const documents =
          await personalDocumentLibraryInterface.retrieveCandidates(
            ownerAccountId,
          );

        if (!documents.some((document) => document.documentId === documentId)) {
          throw new Error(
            "The imported document was not confirmed in the owner-scoped collection.",
          );
        }

        if (requireAccountId() !== ownerAccountId) {
          throw new Error(
            "The authenticated account changed while the imported document was being confirmed.",
          );
        }

        if (installImportedDocument === undefined) {
          if (requireDraft().documentId !== documentId) {
            throw new Error(
              "The imported document must be installed before completion.",
            );
          }
        } else {
          installImportedDocument();
        }
        if (requireDraft().documentId !== documentId) {
          throw new Error(
            "The imported document was not installed before editor selection.",
          );
        }

        shellRuntime.selectWorkspace("Design editor");
      },

      async activateLocalOperation(operation: string): Promise<void> {
        const operationSequence = ++localOperationSequenceRef.current;

        if (operation === "package") {
          requireAccountId();
          setPackageSurfaceMounted(true);
          setActiveOperation({ kind: "package" });
          setShellFeedback(null);
          return;
        }

        if (operation === "export") {
          requireAccountId();
          requireEditorWorkspace();
          requireDraft();
          setExportSurfaceMounted(true);
          setActiveOperation({ kind: "export" });
          setShellFeedback(null);
          return;
        }

        if (operation === "template") {
          const currentAccountId = requireAccountId();
          requireEditorWorkspace();
          const currentDraft = requireDraft();
          const rows = queryClient.getQueryData<DocumentLibraryQueryResult>([
            "document_library",
            currentAccountId,
          ]);

          if (rows === undefined) {
            throw new Error(
              "The authorized document collection is not available to resolve the source name.",
            );
          }

          const matchingRows = rows.filter(
            (row) => row.documentId === currentDraft.documentId,
          );

          if (matchingRows.length !== 1) {
            throw new Error(
              "The open document name is not available in the authorized document collection.",
            );
          }

          const sourceDocument = matchingRows[0];

          if (sourceDocument === undefined) {
            throw new Error("The open document name is unavailable.");
          }

          const templateProjection = templateProjectionFor(currentAccountId);
          setSelectedTemplateId(null);
          setActiveOperation({
            kind: "template",
            accountId: currentAccountId,
            templateProjection,
            documentId: currentDraft.documentId,
            revisionId: currentDraft.acknowledgedRevisionId,
            documentName: sourceDocument.name,
          });
          setShellFeedback(null);
          return;
        }

        if (operation === "template-selection") {
          const currentAccountId = requireAccountId();
          const templateProjection = templateProjectionFor(currentAccountId);
          setSelectedTemplateId(null);
          setActiveOperation({
            kind: "template-selection",
            accountId: currentAccountId,
            templateProjection,
          });
          setShellFeedback(null);
          return;
        }

        if (operation === "prototype-presentation" || operation === "prototype-presentation-start") {
          requireAccountId();
          requireEditorWorkspace();
          const currentDraft = requireDraft();
          const snapshot = structuredClone(currentDraft.currentDesign);
          const launchContext = makePresentationContext(
            currentDraft,
            editorContinuity,
          );
          if (operation === "prototype-presentation-start") {
            launchContext.selection = [];
          }
          const resolvedAssets = await resolvePresentationImageAssets(
            snapshot,
            imageAssetInterface,
          );

          if (operationSequence !== localOperationSequenceRef.current) {
            for (const href of resolvedAssets.objectUrls) {
              URL.revokeObjectURL(href);
            }
            return;
          }

          setActiveOperation({
            kind: "prototype-presentation",
            snapshot,
            launchContext,
            imageSourceAssets: resolvedAssets.imageSourceAssets,
            imageAssetObjectUrls: resolvedAssets.objectUrls,
          });
          setShellFeedback(null);
          return;
        }

        throw new TypeError(`Unknown local operation: ${operation}.`);
      },

      teardown(): void {
        localOperationSequenceRef.current += 1;
        if (activeShellRuntime === shellRuntime) {
          activeShellRuntime = null;
        }
      },
    };

    return shellRuntime;
  }, [
    accountControlRuntime,
    authSessionProjection,
    designDraft,
    designDocumentInterface,
    editorContinuity,
    imageAssetInterface,
    personalDocumentLibraryInterface,
    queryClient,
  ]);

  React.useLayoutEffect(() => {
    activeShellRuntime = runtime;
    const unregisterDesignDocumentHostActions =
      DesignDocumentInterface.registerHostActions(designDocumentHostActions);

    return () => {
      unregisterDesignDocumentHostActions();
      runtime.teardown();
    };
  }, [
    designDocumentHostActions,
    runtime,
  ]);

  React.useEffect(() => {
    const operation = activeOperation;

    if (operation?.kind !== "prototype-presentation") {
      launchedPresentationRef.current = null;
      return;
    }

    const controller = presentationControllerRef.current;

    if (controller === null || launchedPresentationRef.current === operation) {
      return;
    }

    launchedPresentationRef.current = operation;
    controller.launch(operation.snapshot, operation.launchContext);
  }, [activeOperation]);

  React.useEffect(() => {
    const operation = activeOperation;

    if (operation?.kind !== "prototype-presentation") {
      return;
    }

    return () => {
      for (const href of operation.imageAssetObjectUrls) {
        URL.revokeObjectURL(href);
      }
    };
  }, [activeOperation]);

  async function activateLocalOperation(operation: string): Promise<void> {
    try {
      await ApplicationShellPassage.activateLocalOperation(operation);
    } catch (error) {
      setShellFeedback(failureMessage(error));
    }
  }

  async function chooseWorkspaceNavigation(
    choice: "save" | "discard" | "cancel",
  ): Promise<void> {
    try {
      if (choice === "save") {
        await designDocumentInterface.handleUnsavedChoice("save");
      } else if (choice === "discard") {
        await designDocumentInterface.handleUnsavedChoice("discard");
      } else {
        await designDocumentInterface.handleUnsavedChoice("cancel");
      }
    } catch (error) {
      setShellFeedback(failureMessage(error));
    }
  }

  function closeLocalOperation(): void {
    localOperationSequenceRef.current += 1;
    setActiveOperation(null);
    setSelectedTemplateId(null);
  }

  const documentsSelected = workspace === "documents";
  const editorSelected = workspace === "editor";
  const fileMenu = (
    <WorkspaceFileMenu
      documentActionsAvailable={editorSelected && draftProjection !== null}
      onOpenPackages={() => void activateLocalOperation("package")}
      onExportDesign={() => void activateLocalOperation("export")}
      onFeedback={(message, severity) => setFigmaCopyFeedback({ message, severity })}
    />
  );
  const chooseTemplate = (
    <Tooltip title="Choose a template">
      <IconButton aria-label="Choose a template" size="small"
        onClick={() => void activateLocalOperation("template-selection")}>
        <StudioActionIcon name="template" />
      </IconButton>
    </Tooltip>
  );
  const saveTemplate = (
    <Tooltip title="Save as template">
      <span>
        <IconButton aria-label="Save as template" size="small" disabled={draftProjection === null}
          onClick={() => void activateLocalOperation("template")}>
          <StudioActionIcon name="template" />
        </IconButton>
      </span>
    </Tooltip>
  );
  const shellNotices: FeedbackToastNotice[] = [];
  if (figmaCopyFeedback !== null) shellNotices.push({ id: "figma-local-copy-feedback", ...figmaCopyFeedback, onClose: () => setFigmaCopyFeedback(null) });
  if (figmaImportReport !== null) shellNotices.push({ id: "figma-import-compatibility", severity: figmaImportReport.issues.some((issue) => issue.severity === "warning") ? "warning" : "success",
    message: "Figma document imported into editable DesignFlow layers.", action: <Button color="inherit" size="small" onClick={() => setFigmaReportOpen(true)}>Compatibility report</Button>, onClose: () => setFigmaImportReport(null) });

  if (shellFeedback !== null) {
    shellNotices.push({
      id: "shell-operation-feedback",
      severity: "error",
      message: shellFeedback,
      onClose: () => setShellFeedback(null),
    });
  }
  if (selectedTemplateId !== null && activeOperation?.kind === "template") {
    shellNotices.push({
      id: "template-selection-feedback",
      severity: "info",
      message: `Template selected: ${selectedTemplateId}`,
    });
  }

  return (
    <ThemeProvider theme={editorUiTheme}>
      <CssBaseline />
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100vh",
          minWidth: 0,
          minHeight: 0,
          overflow: "hidden",
          bgcolor: "background.default",
          color: "text.primary",
        }}
      >
        {!editorSelected || accountId === undefined || draftProjection === null ? (
        <Box
          component="header"
          sx={{
            display: "flex",
            flex: "0 0 auto",
            alignItems: "center",
            minHeight: { xs: 56, md: 60 },
            px: { xs: 1.5, sm: 2.5 },
            borderBottom: "1px solid",
            borderColor: "divider",
            bgcolor: "background.paper",
            boxShadow: "0 1px 0 rgba(32, 38, 50, 0.025)",
            zIndex: 1,
          }}
        >
          <Toolbar
            disableGutters
            sx={{
              display: "flex",
              width: "100%",
              minWidth: 0,
              minHeight: { xs: "56px !important", md: "60px !important" },
              flexWrap: { xs: "wrap", md: "nowrap" },
              columnGap: { xs: 1, md: 2 },
              rowGap: { xs: 0.75, md: 0 },
              py: { xs: 1, md: 0 },
            }}
          >
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                flex: "0 0 auto",
                gap: 1,
              }}
            >
              <DesignFlowMark size={32} />
              <Typography
                component="span"
                sx={{
                  color: "text.primary",
                  fontSize: "0.9375rem",
                  fontWeight: 700,
                  letterSpacing: "-0.025em",
                }}
              >
                DesignFlow
              </Typography>
            </Box>

            <Stack
              direction="row"
              spacing={0.25}
              role="navigation"
              aria-label="Workspaces"
              sx={{
                alignItems: "center",
                p: 0.5,
                border: "1px solid",
                borderColor: "divider",
                borderRadius: 2,
                bgcolor: "#f4f5f8",
              }}
            >
              <Button
                aria-current={documentsSelected ? "page" : undefined}
                onClick={() =>
                  ApplicationShellPassage.selectGovernorComponent(
                    "DocumentLibrary",
                  )
                }
                size="small"
                variant={documentsSelected ? "contained" : "text"}
                sx={{
                  minHeight: 32,
                  borderRadius: 1.5,
                  ...(documentsSelected
                    ? { boxShadow: "0 2px 5px rgba(32, 38, 50, 0.12)" }
                    : { color: "text.secondary" }),
                }}
              >
                Documents
              </Button>
              <Button
                aria-current={editorSelected ? "page" : undefined}
                disabled={accountId === undefined || draftProjection === null}
                onClick={() =>
                  ApplicationShellPassage.selectGovernorComponent(
                    "CanvasEditingController",
                  )
                }
                size="small"
                variant={editorSelected ? "contained" : "text"}
                sx={{
                  minHeight: 32,
                  borderRadius: 1.5,
                  ...(editorSelected
                    ? { boxShadow: "0 2px 5px rgba(32, 38, 50, 0.12)" }
                    : { color: "text.secondary" }),
                }}
              >
                Design editor
              </Button>
            </Stack>

            <Box sx={{ flex: 1, minWidth: { xs: 0, md: 16 } }} />

            {accountId !== undefined && (
              <Stack direction="row" alignItems="center" spacing={0.25} role="group" aria-label="Workspace actions">
                {/* {fileMenu}
                {chooseTemplate} */}
                {editorSelected && saveTemplate}
                {editorSelected && (
                  <Tooltip title="Present design">
                    <span>
                      <IconButton aria-label="Present design" size="small" disabled={draftProjection === null}
                        onClick={() => void activateLocalOperation("prototype-presentation")}>
                        <StudioActionIcon name="present" />
                      </IconButton>
                    </span>
                  </Tooltip>
                )}
              </Stack>
            )}

            <Box
              sx={{
                display: "flex",
                flex: "0 1 auto",
                alignItems: "center",
                justifyContent: "flex-end",
                minWidth: 0,
                maxWidth: { xs: "42%", sm: "32%", md: "40%" },
                pl: 1.5,
                ml: { xs: "auto", md: 0 },
                borderLeft: "1px solid",
                borderColor: "divider",
              }}
              aria-label="Account controls"
            >
              {accountControlView}
            </Box>
          </Toolbar>
        </Box>

        ) : null}

        <Dialog
          aria-labelledby="shell-unsaved-navigation-title"
          open={designDocumentSnapshot.navigationConfirmationOpen}
          onClose={() => void chooseWorkspaceNavigation("cancel")}
        >
          <DialogTitle id="shell-unsaved-navigation-title">
            Unsaved changes
          </DialogTitle>
          <DialogContent dividers>
            <Typography>
              Save your committed design edits before leaving, discard them, or stay in the editor.
            </Typography>
            {designDocumentSnapshot.feedback !== null && (
              <Alert severity="error" sx={{ mt: 1 }}>
                {designDocumentSnapshot.feedback}
              </Alert>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => void chooseWorkspaceNavigation("cancel")}>
              Cancel
            </Button>
            <Button onClick={() => void chooseWorkspaceNavigation("discard")}>
              Discard
            </Button>
            <Button
              variant="contained"
              onClick={() => void chooseWorkspaceNavigation("save")}
            >
              Save
            </Button>
          </DialogActions>
        </Dialog>

        <Box
          component="main"
          sx={{
            position: "relative",
            flex: "1 1 auto",
            minWidth: 0,
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          {documentsSelected ? (
            <DocumentLibrary
              key={accountId ?? "unauthenticated"}
              authenticatedAccountId={accountId}
              onImportFile={() => void activateLocalOperation("package")}
              onOpenEditor={() =>
                ApplicationShellPassage.selectWorkspace("Design editor")
              }
            />
          ) : accountId === undefined ? (
            <Box
              sx={{
                display: "grid",
                width: "100%",
                height: "100%",
                placeItems: "center",
                p: 3,
              }}
            >
              <Typography color="text.secondary" role="status">
                Resolve an authenticated account to open the design editor.
              </Typography>
            </Box>
          ) : (
            <CanvasEditingController
              onExportPage={() => void activateLocalOperation("export")}
              headerActions={<>
                {fileMenu}
                {chooseTemplate}
                {saveTemplate}
                <Box aria-label="Account controls" sx={{ display: "flex", alignItems: "center", minWidth: 0,
                  maxWidth: 240, pl: 1, ml: 0.5, borderLeft: "1px solid", borderColor: "divider" }}>
                  {accountControlView}
                </Box>
              </>}
              onPresent={(fromStart) => void activateLocalOperation(
                fromStart ? "prototype-presentation-start" : "prototype-presentation",
              )}
            />
          )}
        </Box>

        <FeedbackToastStack notices={shellNotices} />

        {packageSurfaceMounted && (
          <ThemeProvider theme={editorWorkspaceTheme}>
          <Dialog
            aria-labelledby="shell-package-dialog-title"
            fullWidth
            keepMounted
            maxWidth="sm"
            onClose={closeLocalOperation}
            open={activeOperation?.kind === "package"}
          >
            <DialogTitle id="shell-package-dialog-title">
              Import and export documents
            </DialogTitle>
            <DialogContent dividers>
              <PackageImportAndExportControls
                onFigmaImportReport={(report) => { setFigmaImportReport(report); setFigmaReportOpen(report.issues.length > 0); }}
                authenticatedAccountId={accountId}
                activeDocumentName={draftProjection?.documentName ?? null}
                completeImportedDocument={(
                  documentId,
                  installImportedDocument,
                ) =>
                  ApplicationShellPassage.completeImportedDocument(
                    documentId,
                    installImportedDocument,
                  )
                }
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={closeLocalOperation}>Close</Button>
            </DialogActions>
          </Dialog>
          </ThemeProvider>
        )}

        {exportSurfaceMounted && (
          <ThemeProvider theme={editorWorkspaceTheme}>
          <Dialog
            aria-labelledby="shell-export-dialog-title"
            fullWidth
            keepMounted
            maxWidth="sm"
            onClose={closeLocalOperation}
            open={activeOperation?.kind === "export"}
          >
            <DialogTitle id="shell-export-dialog-title">Export design</DialogTitle>
            <DialogContent dividers>
              <ExportJobInterface embedded open={activeOperation?.kind === "export"} onClose={closeLocalOperation} />
            </DialogContent>
          </Dialog>
          </ThemeProvider>
        )}
        <ThemeProvider theme={editorWorkspaceTheme}>
          <FigmaCompatibilityDialog report={figmaImportReport} open={figmaReportOpen} onClose={() => setFigmaReportOpen(false)} />
        </ThemeProvider>

        {(activeOperation?.kind === "template" ||
          activeOperation?.kind === "template-selection") && (
          <PersonalTemplateInterface
            key={`${activeOperation.accountId}:${activeOperation.kind}`}
            ref={templateInterfaceRef}
            authenticatedAccountId={activeOperation.accountId}
            designDocumentInterface={designDocumentInterface}
            templateProjection={activeOperation.templateProjection}
            sourceDocumentName={
              activeOperation.kind === "template"
                ? activeOperation.documentName
                : ""
            }
            initialContext={
              activeOperation.kind === "template"
                ? {
                    kind: "save-template",
                    documentId: activeOperation.documentId,
                    revisionId: activeOperation.revisionId,
                  }
                : { kind: "selection" }
            }
            onTemplateSelected={(templateId) => {
              setSelectedTemplateId(templateId);
              setShellFeedback(`Selected template ${templateId}.`);
            }}
            onClose={closeLocalOperation}
          />
        )}

        {activeOperation?.kind === "prototype-presentation" && (
          <>
            <PrototypePresentationController
              ref={presentationControllerRef}
              imageSourceAssets={activeOperation.imageSourceAssets}
              onClose={closeLocalOperation}
            />
            <Box
              sx={{
                position: "fixed",
                top: 8,
                right: 8,
                zIndex: (theme) => theme.zIndex.modal + 2,
              }}
            >
              <Button
                onClick={closeLocalOperation}
                size="small"
                variant="contained"
              >
                Exit presentation
              </Button>
            </Box>
          </>
        )}

        {/*  Workspace switching changes presentation without discarding the open draft or editor continuity. */}
        {/*  The library selects the editor only after its saved-document or creation success path completes. */}
        {/*  Current-session identity is resolved by the single shell-owned boundary and shared projection. */}
        {/*  Shell initialization, persistent account placement, workspace composition, and React-owned cleanup. */}
        {/*  Package controls are activated within the current library or editor workspace. */}
        {/*  The template surface is activated with the open document and acknowledged revision. */}
        {/*  Presentation captures the current committed design and editor launch context. */}
        {/*  Export is mounted as an editor-local operation surface. */}
      </Box>
    </ThemeProvider>
  );
}

// This facade keeps the shell's lifecycle methods distinct from component state.
// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace ApplicationShellPassage {
  export function initialize(templateProjection: unknown): void {
    requireShellRuntime().initialize(templateProjection);
  }

  export function reassessComposition(): void {
    requireShellRuntime().reassessComposition();
  }

  export function prepareAccountControl(): Promise<React.ReactElement> {
    return requireShellRuntime().prepareAccountControl();
  }

  export function setAccountControlView(view: React.ReactNode): void {
    requireShellRuntime().setAccountControlView(view);
  }

  export function selectGovernorComponent(componentId: string): void {
    requireShellRuntime().selectGovernorComponent(componentId);
  }

  export function selectWorkspace(workspace: WorkspaceSelection): void {
    requireShellRuntime().selectWorkspace(workspace);
  }

  export function completeImportedDocument(
    documentId: AuthoredDocumentIdentity,
    installImportedDocument?: () => void,
  ): Promise<void> {
    return requireShellRuntime().completeImportedDocument(
      documentId,
      installImportedDocument,
    );
  }

  export function activateLocalOperation(
    operation: string,
  ): Promise<void> {
    return requireShellRuntime().activateLocalOperation(operation);
  }

  export function teardown(): void {
    activeShellRuntime?.teardown();
  }
}

//*/
