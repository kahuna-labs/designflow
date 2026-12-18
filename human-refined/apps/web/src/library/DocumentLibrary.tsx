import { FeedbackAlert as Alert } from "../components/FeedbackAlert";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  ChangeEvent,
  FormEvent,
  MouseEvent,
  ReactElement,
  ReactNode,
} from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Menu,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import {
  useIsFetching,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";

import type { CreatedDocumentTransportResponse, DocumentLibraryTransportRow } from "../contracts/document-transport";
import type { CreateDocumentTransportRequest } from "../contracts/document-transport";
import type { RuntimeIssue } from "../contracts/http";
import type { OpenDocumentIntent } from "../data/api/saved-design-revision-interface";
import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
} from "../models/design-primitives";
import type { OwnerScopedDocumentLibraryProjection } from "../models/runtime-projections";

import { DesignDocumentInterface } from "../data/api/design-document-interface";
import { PersonalDocumentLibraryInterface } from "../data/queries/personal-document-library-interface";
import {
  sortTemplateCandidates,
  usePersonalTemplateCandidatesQuery,
} from "../data/api/personal-template-interface";
import { SavedDesignRevisionInterface } from "../data/api/saved-design-revision-interface";
import { DocumentLibraryProjection } from "./document-library-projection";
import { useDesignStore } from "../state/useDesignStore";
import type { PersonalTemplateIdentity } from "../models/design-domain";
import { DesignFlowMark } from "../components/DesignFlowMark";
import { StudioActionIcon } from "../components/StudioActionIcon";
import {
  FeedbackToastStack,
  type FeedbackToastNotice,
} from "../components/FeedbackToastStack";
import {
  dialogStyles,
  libraryStyles,
  toolbarAndControlsStyles,
} from "../theme/editor-ui";

type LibraryView = "grid" | "list";
type SortOrder = "modified-desc" | "modified-asc";
type CreationChoice = "blank" | "from-template";
type ItemAction = "rename" | "duplicate" | "delete";

type LocalFeedback = {
  severity: "error" | "info" | "success";
  message: string;
} | null;

const visuallyHiddenControlLabel = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
} as const;

type OpenDocumentAttempt = {
  documentId: AuthoredDocumentIdentity;
  intent: OpenDocumentIntent;
  sourceDocumentId: AuthoredDocumentIdentity | null;
  state: "awaiting-choice" | "loading" | "failed" | "loaded";
};

type DocumentLibraryProps = {
  authenticatedAccountId?: AccountIdentity;
  onOpenEditor?: () => void;
  onImportFile?: () => void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRuntimeIssue(value: unknown): value is RuntimeIssue {
  return (
    isRecord(value) &&
    typeof value["code"] === "string" &&
    typeof value["message"] === "string" &&
    typeof value["correlationId"] === "string"
  );
}

function readFailureMessage(value: unknown): string {
  if (isRuntimeIssue(value)) {
    return value.message;
  }

  if (isRecord(value) && isRuntimeIssue(value["body"])) {
    return value["body"].message;
  }

  if (value instanceof Error) {
    return value.message;
  }

  throw value;
}

function sameOperation(
  left: { documentId: AuthoredDocumentIdentity; operation: string },
  documentId: AuthoredDocumentIdentity,
  operation: string,
): boolean {
  return left.documentId === documentId && left.operation === operation;
}

export function DocumentLibrary({
  authenticatedAccountId,
  onOpenEditor,
  onImportFile,
}: DocumentLibraryProps = {}): ReactElement {
  const queryClient = useQueryClient();
  const personalDocumentLibraryInterface = useMemo(
    () => new PersonalDocumentLibraryInterface(queryClient),
    [queryClient],
  );
  const designDocumentInterface = useMemo(
    () => {
      const instance = new DesignDocumentInterface();
      instance.setPersonalDocumentLibraryInterface(
        personalDocumentLibraryInterface,
      );
      return instance;
    },
    [personalDocumentLibraryInterface],
  );
  const savedDesignRevisionInterface = useMemo(
    () => new SavedDesignRevisionInterface(),
    [],
  );

  const openDraft = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );

  const [projectionRuntime, setProjectionRuntime] = useState<{
    accountId: AccountIdentity;
    projection: DocumentLibraryProjection;
  } | null>(null);

  useEffect(() => {
    if (authenticatedAccountId === undefined) {
      setProjectionRuntime(null);
      return;
    }

    const projection = new DocumentLibraryProjection(
      queryClient,
      personalDocumentLibraryInterface,
      authenticatedAccountId,
    );
    setProjectionRuntime({ accountId: authenticatedAccountId, projection });
  }, [
    authenticatedAccountId,
    personalDocumentLibraryInterface,
    queryClient,
  ]);

  const projection =
    authenticatedAccountId !== undefined &&
    projectionRuntime?.accountId === authenticatedAccountId
      ? projectionRuntime.projection
      : null;

  const subscribeProjection = useCallback(
    (onStoreChange: () => void) =>
      projection === null
        ? () => {}
        : projection.subscribe(onStoreChange),
    [projection],
  );
  const getProjectionSnapshot = useCallback(
    (): OwnerScopedDocumentLibraryProjection | null =>
      projection === null ? null : projection.getSnapshot(),
    [projection],
  );
  const libraryProjection = useSyncExternalStore(
    subscribeProjection,
    getProjectionSnapshot,
    getProjectionSnapshot,
  );

  const collectionQueryKey = ["document_library", authenticatedAccountId] as const;
  const collectionFetchingCount = useIsFetching({
    queryKey: collectionQueryKey,
  });

  const operationSnapshot = useSyncExternalStore(
    personalDocumentLibraryInterface.subscribe,
    personalDocumentLibraryInterface.getSnapshot,
    personalDocumentLibraryInterface.getSnapshot,
  );

  const [searchTerm, setSearchTerm] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("modified-desc");
  const [libraryView, setLibraryView] = useState<LibraryView>("grid");
  const [retryPending, setRetryPending] = useState(false);
  const [localFeedback, setLocalFeedback] = useState<LocalFeedback>(null);

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuTarget, setMenuTarget] =
    useState<DocumentLibraryTransportRow | null>(null);
  const [renameTarget, setRenameTarget] =
    useState<DocumentLibraryTransportRow | null>(null);
  const [renameName, setRenameName] = useState("");
  const [deleteTarget, setDeleteTarget] =
    useState<DocumentLibraryTransportRow | null>(null);

  const [creationDialogOpen, setCreationDialogOpen] = useState(false);
  const [creationName, setCreationName] = useState("");
  const [creationChoice, setCreationChoice] =
    useState<CreationChoice>("blank");
  const [selectedTemplateId, setSelectedTemplateId] =
    useState<PersonalTemplateIdentity | null>(null);
  const [creationPending, setCreationPending] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  const [createdDocumentResult, setCreatedDocumentResult] =
    useState<CreatedDocumentTransportResponse | null>(null);
  const [createdDocumentVerified, setCreatedDocumentVerified] =
    useState(false);

  const [openAttempt, setOpenAttempt] =
    useState<OpenDocumentAttempt | null>(null);
  const openAttemptRef = useRef<OpenDocumentAttempt | null>(null);
  const [saveBeforeOpenPending, setSaveBeforeOpenPending] = useState(false);

  const createDocumentMutation = useMutation({
    mutationFn: (request: CreateDocumentTransportRequest) =>
      designDocumentInterface.createDocument(request),
    onSuccess: (result) => {
      setCreatedDocumentResult(result);
      designDocumentInterface.installCreatedDocument(result);
    },
    onError: (error: unknown) => {
      setCreationError(readFailureMessage(error));
    },
  });
  const creationOperationPending =
    creationPending || createDocumentMutation.isPending;

  const templateCandidatesQuery = usePersonalTemplateCandidatesQuery(
    authenticatedAccountId,
    creationDialogOpen && creationChoice === "from-template",
  );
  const templateCandidates = useMemo(
    () => sortTemplateCandidates(templateCandidatesQuery.data ?? []),
    [templateCandidatesQuery.data],
  );
  const currentSelectedTemplateId =
    selectedTemplateId !== null &&
    templateCandidates.some(
      (candidate) => candidate.templateId === selectedTemplateId,
    )
      ? selectedTemplateId
      : null;

  useEffect(() => {
    if (
      templateCandidatesQuery.isSuccess &&
      templateCandidatesQuery.data !== undefined &&
      selectedTemplateId !== null &&
      !templateCandidatesQuery.data.some(
        (candidate) => candidate.templateId === selectedTemplateId,
      )
    ) {
      setSelectedTemplateId(null);
    }
  }, [
    selectedTemplateId,
    templateCandidatesQuery.data,
    templateCandidatesQuery.isSuccess,
  ]);

  function updateOpenAttempt(next: OpenDocumentAttempt | null): void {
    openAttemptRef.current = next;
    setOpenAttempt(next);
  }

  function isOperationPending(
    documentId: AuthoredDocumentIdentity,
    operation: string,
  ): boolean {
    return operationSnapshot.pendingOperations.some((pending) =>
      sameOperation(pending, documentId, operation),
    );
  }

  function handleSearchTermChange(
    event: ChangeEvent<HTMLInputElement>,
  ): void {
    setSearchTerm(event.currentTarget.value.trim());
  }

  function handleSortOrderChange(value: string): void {
    if (value !== "modified-desc" && value !== "modified-asc") {
      throw new TypeError(`Unknown document sort order: ${value}.`);
    }

    setSortOrder(value);
  }

  function handleLibraryViewChange(view: string): void {
    if (view !== "grid" && view !== "list") {
      throw new TypeError(`Unknown document library view: ${view}.`);
    }

    setLibraryView(view);
  }

  async function onRetryClick(
    event: MouseEvent<HTMLButtonElement>,
  ): Promise<void> {
    event.preventDefault();
    event.stopPropagation();

    if (
      authenticatedAccountId === undefined ||
      retryPending ||
      collectionFetchingCount > 0
    ) {
      return;
    }

    setRetryPending(true);
    setLocalFeedback(null);

    try {
      await personalDocumentLibraryInterface.refreshDocumentCollection();
    } catch (error) {
      setLocalFeedback({
        severity: "error",
        message: readFailureMessage(error),
      });
    } finally {
      setRetryPending(false);
    }
  }

  function beginOpenAttempt(documentId: AuthoredDocumentIdentity): void {
    const intent: OpenDocumentIntent = {
      kind: "open",
      documentId,
      attemptId: globalThis.crypto.randomUUID(),
    };
    const attempt: OpenDocumentAttempt = {
      documentId,
      intent,
      sourceDocumentId: openDraft?.documentId ?? null,
      state: openDraft?.isDirty === true ? "awaiting-choice" : "loading",
    };

    updateOpenAttempt(attempt);
    setLocalFeedback(null);

    if (attempt.state === "loading") {
      void performOpenRequest(attempt);
    }
  }

  async function performOpenRequest(
    attempt: OpenDocumentAttempt,
  ): Promise<void> {
    if (openAttemptRef.current?.intent !== attempt.intent) {
      return;
    }

    updateOpenAttempt({ ...attempt, state: "loading" });

    try {
      await savedDesignRevisionInterface.readSelectedDocument(
        attempt.documentId,
        attempt.intent,
      );
    } catch (error) {
      if (openAttemptRef.current?.intent === attempt.intent) {
        updateOpenAttempt({ ...attempt, state: "failed" });
        setLocalFeedback({
          severity: "error",
          message: readFailureMessage(error),
        });
      }
      return;
    }

    if (openAttemptRef.current?.intent !== attempt.intent) {
      return;
    }

    updateOpenAttempt({ ...attempt, state: "loaded" });

    if (onOpenEditor === undefined) {
      // TODO: related to component flow id(s) (45,83,87): ApplicationShellPassage renders DocumentLibrary without a callable editor-workspace selection binding.
      setLocalFeedback({
        severity: "info",
        message:
          "The authorized document is loaded. Select Design editor in the application header to view it.",
      });
      return;
    }

    onOpenEditor();
  }

  function openSelectedDocument(
    documentId: AuthoredDocumentIdentity,
  ): void {
    beginOpenAttempt(documentId);
  }

  function handleOpenRetry(
    documentId: AuthoredDocumentIdentity,
  ): void {
    const currentAttempt = openAttemptRef.current;

    if (
      currentAttempt === null ||
      currentAttempt.documentId !== documentId ||
      currentAttempt.state !== "failed"
    ) {
      throw new TypeError(
        "An open retry requires the currently failed document intent.",
      );
    }

    beginOpenAttempt(documentId);
  }

  async function handleSaveBeforeOpen(): Promise<void> {
    const attempt = openAttemptRef.current;

    if (attempt === null || attempt.state !== "awaiting-choice") {
      return;
    }

    if (attempt.sourceDocumentId === null) {
      throw new TypeError(
        "An unsaved document open choice requires an open source document.",
      );
    }

    setSaveBeforeOpenPending(true);
    setLocalFeedback(null);

    try {
      const savedRevisionId =
        await designDocumentInterface.saveDocument();

      if (savedRevisionId === null) {
        return;
      }

      const reconciledDraft =
        useDesignStore.getState().getOpenDesignDraftProjection();

      if (
        reconciledDraft === null ||
        reconciledDraft.documentId !== attempt.sourceDocumentId ||
        reconciledDraft.acknowledgedRevisionId !== savedRevisionId ||
        reconciledDraft.isDirty
      ) {
        setLocalFeedback({
          severity: "error",
          message:
            "The current design was not fully reconciled to the saved revision. The requested document was not opened.",
        });
        return;
      }

      const nextAttempt: OpenDocumentAttempt = {
        ...attempt,
        state: "loading",
      };
      updateOpenAttempt(nextAttempt);
      await performOpenRequest(nextAttempt);
    } catch (error) {
      setLocalFeedback({
        severity: "error",
        message: readFailureMessage(error),
      });
    } finally {
      setSaveBeforeOpenPending(false);
    }
  }

  function handleDiscardBeforeOpen(): void {
    const attempt = openAttemptRef.current;

    if (attempt === null || attempt.state !== "awaiting-choice") {
      return;
    }

    try {
      designDocumentInterface.discardUnsavedChanges();
      const current = useDesignStore.getState().getOpenDesignDraftProjection();

      if (
        current === null ||
        current.documentId !== attempt.sourceDocumentId ||
        current.isDirty
      ) {
        throw new Error(
          "The current design could not be restored to its acknowledged revision. The requested document was not opened.",
        );
      }

      const nextAttempt: OpenDocumentAttempt = {
        ...attempt,
        state: "loading",
      };
      updateOpenAttempt(nextAttempt);
      setLocalFeedback(null);
      void performOpenRequest(nextAttempt);
    } catch (error) {
      setLocalFeedback({
        severity: "error",
        message: readFailureMessage(error),
      });
    }
  }

  function handleCancelOpenChoice(
    event: MouseEvent<HTMLButtonElement>,
  ): void {
    event.preventDefault();
    updateOpenAttempt(null);
    setLocalFeedback(null);
  }

  function openDocumentCreationDialog(): void {
    if (createdDocumentResult === null) {
      setCreationName("");
      setCreationChoice("blank");
      setSelectedTemplateId(null);
      setCreationError(null);
    }

    setCreationDialogOpen(true);
    setLocalFeedback(null);
  }

  function handleCreationNameChange(
    event: ChangeEvent<HTMLInputElement>,
  ): void {
    setCreationName(event.currentTarget.value);
  }

  function selectBlankCreationChoice(): void {
    setCreationChoice("blank");
    setCreationError(null);
  }

  function handleCreationChoiceChange(value: string): void {
    if (value === "blank") {
      selectBlankCreationChoice();
      return;
    }

    if (value === "from-template") {
      setCreationChoice("from-template");
      setCreationError(null);
    }
  }

  function cancelDocumentCreation(
    event: MouseEvent<HTMLButtonElement>,
  ): void {
    event.preventDefault();
    setCreationDialogOpen(false);
    setSelectedTemplateId(null);
    setCreationError(null);
  }

  async function finishCreatedDocument(
    result: CreatedDocumentTransportResponse,
  ): Promise<void> {
    if (!createdDocumentVerified) {
      const verifiedCandidates =
        await personalDocumentLibraryInterface.refreshDocumentCollection();

      if (
        !verifiedCandidates.some(
          (candidate) => candidate.documentId === result.documentId,
        )
      ) {
        setCreationError(
          "The created document was not confirmed in the authorized document collection. Retry verification before opening it.",
        );
        return;
      }

      setCreatedDocumentVerified(true);
    }

    if (onOpenEditor === undefined) {
      setCreationDialogOpen(false);
      setLocalFeedback({
        severity: "info",
        message:
          "The created document is installed and confirmed in the library. Select Design editor in the application header to view it.",
      });
      return;
    }

    onOpenEditor();
    setCreatedDocumentResult(null);
    setCreatedDocumentVerified(false);
    setCreationDialogOpen(false);
    setCreationName("");
    setCreationChoice("blank");
    setSelectedTemplateId(null);
    setCreationError(null);
    setLocalFeedback({
      severity: "success",
      message: "The created document is ready in the editor.",
    });
  }

  async function handleCreateSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();

    if (
      authenticatedAccountId === undefined ||
      creationOperationPending
    ) {
      return;
    }

    if (createdDocumentResult !== null) {
      setCreationPending(true);
      setCreationError(null);

      try {
        await finishCreatedDocument(createdDocumentResult);
      } catch (error) {
        setCreationError(readFailureMessage(error));
      } finally {
        setCreationPending(false);
      }
      return;
    }

    if (creationName.trim() === "") {
      setCreationError("A document name is required.");
      return;
    }

    let request: CreateDocumentTransportRequest;
    if (creationChoice === "from-template") {
      if (currentSelectedTemplateId === null) {
        setCreationError("Choose an available template before creating the document.");
        return;
      }

      request = {
        kind: "from-template",
        name: creationName,
        templateId: currentSelectedTemplateId,
      };
    } else {
      request = {
        kind: "blank",
        name: creationName,
      };
    }

    setCreationPending(true);
    setCreationError(null);
    setLocalFeedback(null);

    try {
      const result = await createDocumentMutation.mutateAsync(request);
      await finishCreatedDocument(result);
    } catch (error) {
      setCreationError(readFailureMessage(error));
    } finally {
      setCreationPending(false);
    }
  }

  async function handleOpenCreatedDocument(): Promise<void> {
    if (
      createdDocumentResult === null ||
      !createdDocumentVerified
    ) {
      throw new TypeError(
        "Opening a created document requires a verified creation result.",
      );
    }

    if (onOpenEditor === undefined) {
      setLocalFeedback({
        severity: "info",
        message:
          "The document is installed and confirmed. Select Design editor in the application header to view it.",
      });
      return;
    }

    onOpenEditor();
    setCreatedDocumentResult(null);
    setCreatedDocumentVerified(false);
    setLocalFeedback({
      severity: "success",
      message: "The created document is ready in the editor.",
    });
  }

  function closeItemMenu(): void {
    setMenuAnchor(null);
    setMenuTarget(null);
  }

  function handleItemActionSelection(
    documentId: AuthoredDocumentIdentity,
    action: ItemAction,
  ): void {
    const target = menuTarget;

    if (target === null || target.documentId !== documentId) {
      throw new TypeError(
        "A document action must match the active item menu target.",
      );
    }

    closeItemMenu();
    setLocalFeedback(null);

    if (action === "rename") {
      setRenameTarget(target);
      setRenameName(target.name);
      return;
    }

    if (action === "delete") {
      setDeleteTarget(target);
      return;
    }

    if (isOperationPending(documentId, "duplicate_document")) {
      return;
    }

    void submitDuplicate(target);
  }

  async function submitDuplicate(
    target: DocumentLibraryTransportRow,
  ): Promise<void> {
    try {
      await personalDocumentLibraryInterface.documentOperation({
        documentId: target.documentId,
        operation: "duplicate_document",
      });
      setLocalFeedback({
        severity: "success",
        message: `A copy of “${target.name}” is listed after collection refresh.`,
      });
    } catch (error) {
      setLocalFeedback({
        severity: "error",
        message: readFailureMessage(error),
      });
    }
  }

  async function handleRenameSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();

    const target = renameTarget;

    if (target === null) {
      throw new TypeError("A rename submission requires a selected document.");
    }

    if (isOperationPending(target.documentId, "rename_document")) {
      return;
    }

    try {
      await personalDocumentLibraryInterface.documentOperation({
        documentId: target.documentId,
        operation: "rename_document",
        name: renameName,
      });
      setRenameTarget(null);
      setLocalFeedback({
        severity: "success",
        message: "The document name was updated from the authorized collection.",
      });
    } catch (error) {
      setLocalFeedback({
        severity: "error",
        message: readFailureMessage(error),
      });
    }
  }

  async function handleDeleteConfirmation(): Promise<void> {
    const target = deleteTarget;

    if (target === null) {
      throw new TypeError(
        "A delete confirmation requires an identified document.",
      );
    }

    if (isOperationPending(target.documentId, "delete_document")) {
      return;
    }

    try {
      await personalDocumentLibraryInterface.documentOperation({
        documentId: target.documentId,
        operation: "delete_document",
      });
      setDeleteTarget(null);
      setLocalFeedback({
        severity: "success",
        message: "The document was removed from the authorized collection.",
      });
    } catch (error) {
      setLocalFeedback({
        severity: "error",
        message: readFailureMessage(error),
      });
    }
  }

  function handleCancelDeleteConfirmation(
    event: MouseEvent<HTMLButtonElement>,
  ): void {
    event.preventDefault();
    event.stopPropagation();
    setDeleteTarget(null);
  }

  const visibleDocuments = useMemo(() => {
    if (libraryProjection === null) {
      return [];
    }

    const normalizedSearchTerm = searchTerm.toLocaleLowerCase();
    const matchingDocuments = libraryProjection.documents.filter((document) =>
      document.name.toLocaleLowerCase().includes(normalizedSearchTerm),
    );

    return [...matchingDocuments].sort((left, right) => {
      const leftModifiedAt = Date.parse(left.modifiedAt);
      const rightModifiedAt = Date.parse(right.modifiedAt);

      if (
        !Number.isFinite(leftModifiedAt) ||
        !Number.isFinite(rightModifiedAt)
      ) {
        throw new TypeError(
          "Document modification timestamps must be valid date strings.",
        );
      }

      const modificationDifference =
        sortOrder === "modified-desc"
          ? rightModifiedAt - leftModifiedAt
          : leftModifiedAt - rightModifiedAt;

      if (modificationDifference !== 0) {
        return modificationDifference;
      }

      const nameDifference = left.name.localeCompare(right.name);
      if (nameDifference !== 0) {
        return nameDifference;
      }

      return left.documentId.localeCompare(right.documentId);
    });
  }, [libraryProjection, searchTerm, sortOrder]);

  function renderCollectionState(
    currentProjection: OwnerScopedDocumentLibraryProjection | null,
  ): ReactNode {
    if (authenticatedAccountId === undefined) {
      return (
        <Alert severity="error">
          The authenticated owner context was not supplied by the application
          shell. No document query or document action was started.
        </Alert>
      );
    }

    if (currentProjection === null || currentProjection.state === "loading") {
      return (
        <Stack
          alignItems="center"
          justifyContent="center"
          spacing={1}
          sx={libraryStyles.emptyState}
        >
          <CircularProgress size={20} aria-label="Loading documents" />
          <Typography color="text.secondary" variant="body2">
            Loading your documents…
          </Typography>
        </Stack>
      );
    }

    if (currentProjection.state === "unavailable") {
      if (currentProjection.issue === undefined) {
        throw new TypeError(
          "An unavailable document collection must include its retrieval issue.",
        );
      }

      return (
        <Stack spacing={1.5} sx={libraryStyles.emptyState}>
          <Alert severity="error">{currentProjection.issue.message}</Alert>
          <Button
            disabled={retryPending || collectionFetchingCount > 0}
            onClick={onRetryClick}
            size="small"
            sx={toolbarAndControlsStyles.controlButton}
            variant="outlined"
          >
            Retry
          </Button>
        </Stack>
      );
    }

    return (
      <Stack spacing={1.5}>
        {collectionFetchingCount > 0 && (
          <LinearProgress aria-label="Refreshing document collection" />
        )}

        {currentProjection.documents.length === 0 ? (
          <Box sx={libraryStyles.emptyState}>
            <Box sx={{ mb: 0.5 }}>
              <DesignFlowMark size={54} />
            </Box>
            <Typography component="h2" variant="h6">
              Your library is empty
            </Typography>
            <Typography color="text.secondary" variant="body2" sx={{ maxWidth: 320 }}>
              Create a document to begin a design.
            </Typography>
            <Button
              disabled={authenticatedAccountId === undefined || creationOperationPending}
              onClick={openDocumentCreationDialog}
              size="small"
              variant="contained"
              sx={{ mt: 0.75 }}
            >
              Create a document
            </Button>
          </Box>
        ) : visibleDocuments.length === 0 ? (
          <Box sx={libraryStyles.emptyState}>
            <Typography variant="subtitle1">
              No documents match “{searchTerm}”
            </Typography>
            <Typography color="text.secondary" variant="body2">
              Adjust the search term to see documents in your library.
            </Typography>
          </Box>
        ) : (
          <Box
            sx={
              libraryView === "grid"
                ? libraryStyles.collectionGrid
                : libraryStyles.collectionList
            }
          >
            {libraryView === "list" && (
              <Box aria-hidden="true" sx={libraryStyles.listHeader}>
                <Typography component="span">Document</Typography>
                <Typography component="span">Pages</Typography>
                <Typography component="span">Last edited</Typography>
                <Typography component="span">Actions</Typography>
              </Box>
            )}
            {visibleDocuments.map((document) => {
              const renamePending = isOperationPending(
                document.documentId,
                "rename_document",
              );
              const duplicatePending = isOperationPending(
                document.documentId,
                "duplicate_document",
              );
              const deletePending = isOperationPending(
                document.documentId,
                "delete_document",
              );

              return (
                <Card
                  component="article"
                  key={document.documentId}
                  sx={
                    libraryView === "grid"
                      ? libraryStyles.documentCard
                      : libraryStyles.documentRow
                  }
                  variant="outlined"
                >
                  <CardContent
                    sx={{
                      display: libraryView === "list" ? "grid" : "flex",
                      gridTemplateColumns:
                        "minmax(0, 1fr) 88px minmax(140px, 190px) 80px",
                      alignItems: libraryView === "list" ? "center" : "flex-start",
                      justifyContent: "space-between",
                      columnGap: 1.5,
                      minWidth: 0,
                      p: libraryView === "list" ? "10px 14px" : 2,
                      "&:last-child": {
                        pb: libraryView === "list" ? "10px" : 2,
                      },
                      ...(libraryView === "list"
                        ? {
                            "& > .MuiBox-root": { display: "contents" },
                            "& > .MuiBox-root > .MuiButton-root": {
                              gridColumn: 1,
                              gridRow: 1,
                            },
                            "& > .MuiBox-root > .MuiTypography-root": {
                              gridColumn: 3,
                              gridRow: 1,
                            },
                            "& > .MuiBox-root > .MuiChip-root": {
                              gridColumn: 2,
                              gridRow: 1,
                              justifySelf: "start",
                              mt: 0,
                            },
                            "& > .MuiStack-root": {
                              gridColumn: 4,
                              gridRow: 1,
                              justifySelf: "end",
                            },
                            "@media (max-width: 600px)": {
                              gridTemplateColumns: "minmax(0, 1fr) auto",
                              columnGap: 1,
                              rowGap: 0.25,
                              "& > .MuiBox-root > .MuiButton-root": {
                                gridColumn: 1,
                                gridRow: 1,
                              },
                              "& > .MuiBox-root > .MuiTypography-root": {
                                gridColumn: 1,
                                gridRow: 2,
                              },
                              "& > .MuiBox-root > .MuiChip-root": {
                                gridColumn: 2,
                                gridRow: 2,
                              },
                              "& > .MuiStack-root": {
                                gridColumn: 2,
                                gridRow: 1,
                              },
                            },
                          }
                        : {}),
                    }}
                  >
                    <Box sx={libraryStyles.documentText}>
                      <Button
                        aria-label={`Open ${document.name}`}
                        disabled={authenticatedAccountId === undefined}
                        onClick={() => openSelectedDocument(document.documentId)}
                        sx={{
                          justifyContent: "flex-start",
                          maxWidth: "100%",
                          overflow: "hidden",
                          px: 0,
                          color: "text.primary",
                          fontSize: "0.9375rem",
                          fontWeight: 650,
                          letterSpacing: "-0.01em",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          "&:hover": { color: "primary.main", bgcolor: "transparent" },
                        }}
                      >
                        {document.name}
                      </Button>
                      <Typography
                        color="text.secondary"
                        sx={libraryStyles.documentMetadata}
                        variant="body2"
                      >
                        Modified {new Date(document.modifiedAt).toLocaleString()}
                      </Typography>
                      <Chip
                        aria-label={`${document.pageCount} ${document.pageCount === 1 ? "page" : "pages"}`}
                        label={`${document.pageCount} ${document.pageCount === 1 ? "page" : "pages"}`}
                        size="small"
                        variant="outlined"
                        sx={{ alignSelf: "flex-start", mt: 0.5 }}
                      />
                    </Box>

                    <Stack
                      alignItems="flex-end"
                      direction="row"
                      spacing={0.5}
                      sx={libraryStyles.documentActions}
                    >
                      <Tooltip title="Open document">
                        <span>
                          <IconButton
                            aria-label={`Launch ${document.name} in editor`}
                            disabled={authenticatedAccountId === undefined}
                            onClick={() => openSelectedDocument(document.documentId)}
                            size="small"
                            sx={{
                              border: "1px solid",
                              borderColor: "divider",
                              bgcolor: "background.paper",
                              "&:hover": {
                                borderColor: "primary.main",
                                bgcolor: "action.hover",
                              },
                            }}
                          >
                            <StudioActionIcon name="open" size={17} />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title="Actions">
                        <span>
                          <IconButton
                        aria-label={`Actions for ${document.name}`}
                        aria-haspopup="menu"
                        disabled={
                          authenticatedAccountId === undefined ||
                          renamePending ||
                          duplicatePending ||
                          deletePending
                        }
                        onClick={(event) => {
                          setMenuAnchor(event.currentTarget);
                          setMenuTarget(document);
                        }}
                        size="small"
                        sx={{
                          color: "text.secondary",
                          border: "1px solid transparent",
                          "&:hover": {
                            borderColor: "divider",
                            bgcolor: "action.hover",
                          },
                        }}
                          >
                            <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20">
                              <circle cx="5" cy="12" r="1.7" fill="currentColor" />
                              <circle cx="12" cy="12" r="1.7" fill="currentColor" />
                              <circle cx="19" cy="12" r="1.7" fill="currentColor" />
                            </svg>
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Box>
        )}
      </Stack>
    );
  }

  function renderWorkspace(): ReactElement {
    const openAttemptIsCurrent =
      openAttempt !== null &&
      openAttemptRef.current?.intent === openAttempt.intent;
    const notices: FeedbackToastNotice[] = [];

    if (localFeedback !== null) {
      notices.push({
        id: "library-local-feedback",
        severity: localFeedback.severity,
        message: localFeedback.message,
        onClose: () => setLocalFeedback(null),
      });
    }
    if (operationSnapshot.feedback !== null) {
      notices.push({
        id: "library-operation-feedback",
        severity: operationSnapshot.feedback.severity,
        message: operationSnapshot.feedback.message,
      });
    }
    if (libraryProjection?.stale === true) {
      notices.push({
        id: "library-stale-collection",
        severity: "warning",
        message: (
          <>
            Showing the last successful document collection.
            {libraryProjection.issue !== undefined
              ? ` ${libraryProjection.issue.message}`
              : ""}
          </>
        ),
        action: (
          <Button
            disabled={retryPending || collectionFetchingCount > 0}
            onClick={onRetryClick}
            size="small"
          >
            Retry
          </Button>
        ),
      });
    }
    if (createdDocumentResult !== null && createdDocumentVerified) {
      notices.push({
        id: "library-created-document",
        severity: "info",
        message:
          "The created document is installed and confirmed in the authorized library.",
        action: (
          <Button
            disabled={onOpenEditor === undefined}
            onClick={() => void handleOpenCreatedDocument()}
            size="small"
          >
            Open in editor
          </Button>
        ),
      });
    }
    if (openAttemptIsCurrent && openAttempt?.state === "loading") {
      notices.push({
        id: "library-open-loading",
        severity: "info",
        icon: <CircularProgress size={16} />,
        message:
          "Loading the selected document. The library remains available.",
      });
    }
    if (openAttemptIsCurrent && openAttempt?.state === "failed") {
      notices.push({
        id: "library-open-error",
        severity: "error",
        message: "The selected document could not be opened.",
        action: (
          <Button
            onClick={() => handleOpenRetry(openAttempt.documentId)}
            size="small"
          >
            Retry open
          </Button>
        ),
      });
    }
    if (
      openAttemptIsCurrent &&
      openAttempt?.state === "loaded" &&
      onOpenEditor === undefined
    ) {
      notices.push({
        id: "library-open-loaded",
        severity: "info",
        message:
          "The authorized document is loaded. Select Design editor in the application header to view it.",
        action: (
          <Button disabled size="small">
            Open in editor
          </Button>
        ),
      });
    }

    return (
      <Box
        component="section"
        sx={libraryStyles.workspace}
      >
        <Box sx={libraryStyles.header}>
          <Box>
            <Typography
              color="primary.main"
              sx={{ mb: 0.5, fontSize: "0.6875rem", fontWeight: 700, letterSpacing: "0.08em" }}
              variant="overline"
            >
              DESIGN STUDIO / LIBRARY
            </Typography>
            <Typography component="h1" sx={libraryStyles.headerTitle}>
              Your documents
            </Typography>
            <Typography color="text.secondary" variant="body2">
              Your personal design library
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
          {onImportFile !== undefined && <Button size="small" variant="outlined" disabled={authenticatedAccountId === undefined}
            onClick={onImportFile} startIcon={<StudioActionIcon name="package" size={17} />}>Import file</Button>}
          <Button
            disabled={
              authenticatedAccountId === undefined ||
              creationOperationPending
            }
            onClick={openDocumentCreationDialog}
            size="small"
            sx={toolbarAndControlsStyles.controlButton}
            startIcon={
              <StudioActionIcon name="create" size={17} />
            }
            variant="contained"
          >
            New document
          </Button>
          </Stack>
        </Box>

        <Box sx={libraryStyles.collectionToolbar}>
          <TextField
            aria-label="Search documents"
            onChange={handleSearchTermChange}
            placeholder="Search documents"
            size="small"
            sx={libraryStyles.searchField}
            value={searchTerm}
          />

          <TextField
            aria-label="Sort documents"
            onChange={(event) => handleSortOrderChange(event.target.value)}
            select
            SelectProps={{
              native: true,
              inputProps: { "aria-label": "Sort documents" },
            }}
            size="small"
            sx={{ minWidth: { xs: "100%", sm: 210 } }}
            value={sortOrder}
          >
            <option value="modified-desc">Last modified, newest</option>
            <option value="modified-asc">Last modified, oldest</option>
          </TextField>

          <ToggleButtonGroup
            aria-label="Document library view"
            exclusive
            onChange={(_event, view: string | null) => {
              if (view !== null) {
                handleLibraryViewChange(view);
              }
            }}
            size="small"
            value={libraryView}
          >
            <ToggleButton aria-label="Grid view" value="grid">
              <Tooltip title="Grid view">
                <Box component="span" sx={{ display: "inline-flex", alignItems: "center" }}>
                  <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" width="17" height="17" fill="none">
                    <rect x="2.5" y="2.5" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
                    <rect x="11.5" y="2.5" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
                    <rect x="2.5" y="11.5" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
                    <rect x="11.5" y="11.5" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                  <Box component="span" aria-hidden="true" sx={visuallyHiddenControlLabel}>
                    Grid
                  </Box>
                </Box>
              </Tooltip>
            </ToggleButton>
            <ToggleButton aria-label="List view" value="list">
              <Tooltip title="List view">
                <Box component="span" sx={{ display: "inline-flex", alignItems: "center" }}>
                  <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" width="17" height="17" fill="none">
                    <path d="M3 4.5h2m3 0h9M3 10h2m3 0h9M3 15.5h2m3 0h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  <Box component="span" aria-hidden="true" sx={visuallyHiddenControlLabel}>
                    List
                  </Box>
                </Box>
              </Tooltip>
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>

        <Box sx={libraryStyles.collection}>
          {renderCollectionState(libraryProjection)}
        </Box>

        <Menu
          anchorEl={menuAnchor}
          onClose={closeItemMenu}
          open={menuAnchor !== null}
        >
          <MenuItem
            onClick={() => {
              if (menuTarget === null) {
                throw new TypeError("The item menu has no selected document.");
              }
              handleItemActionSelection(menuTarget.documentId, "rename");
            }}
          >
            Rename
          </MenuItem>
          <MenuItem
            disabled={
              menuTarget !== null &&
              isOperationPending(menuTarget.documentId, "duplicate_document")
            }
            onClick={() => {
              if (menuTarget === null) {
                throw new TypeError("The item menu has no selected document.");
              }
              handleItemActionSelection(menuTarget.documentId, "duplicate");
            }}
          >
            Duplicate
          </MenuItem>
          <MenuItem
            onClick={() => {
              if (menuTarget === null) {
                throw new TypeError("The item menu has no selected document.");
              }
              handleItemActionSelection(menuTarget.documentId, "delete");
            }}
          >
            Delete
          </MenuItem>
        </Menu>

        <Dialog
          fullWidth
          maxWidth="xs"
          onClose={() => setRenameTarget(null)}
          open={renameTarget !== null}
          PaperProps={{ sx: dialogStyles.paper }}
        >
          <Box component="form" onSubmit={handleRenameSubmit}>
            <DialogTitle sx={dialogStyles.title}>Rename document</DialogTitle>
            <DialogContent sx={dialogStyles.content}>
              <TextField
                autoFocus
                fullWidth
                label="Document name"
                onChange={(event) => setRenameName(event.currentTarget.value)}
                value={renameName}
              />
              {renameTarget !== null &&
                isOperationPending(
                  renameTarget.documentId,
                  "rename_document",
                ) && <LinearProgress aria-label="Rename pending" />}
            </DialogContent>
            <DialogActions sx={dialogStyles.actions}>
              <Button
                onClick={() => setRenameTarget(null)}
                size="small"
                sx={toolbarAndControlsStyles.controlButton}
              >
                Cancel
              </Button>
              <Button
                disabled={
                  renameTarget === null ||
                  isOperationPending(
                    renameTarget.documentId,
                    "rename_document",
                  )
                }
                size="small"
                sx={toolbarAndControlsStyles.controlButton}
                type="submit"
                variant="contained"
              >
                Rename
              </Button>
            </DialogActions>
          </Box>
        </Dialog>

        <Dialog
          fullWidth
          maxWidth="xs"
          onClose={() => setDeleteTarget(null)}
          open={deleteTarget !== null}
          PaperProps={{ sx: dialogStyles.paper }}
        >
          <DialogTitle sx={dialogStyles.title}>Delete document?</DialogTitle>
          <DialogContent sx={dialogStyles.content}>
            <Typography>
              {deleteTarget === null
                ? ""
                : `Delete “${deleteTarget.name}”? This action cannot be undone.`}
            </Typography>
            {deleteTarget !== null &&
              isOperationPending(
                deleteTarget.documentId,
                "delete_document",
              ) && <LinearProgress aria-label="Delete pending" />}
          </DialogContent>
          <DialogActions sx={dialogStyles.actions}>
            <Button
              onClick={handleCancelDeleteConfirmation}
              size="small"
              sx={toolbarAndControlsStyles.controlButton}
            >
              Cancel
            </Button>
            <Button
              color="error"
              disabled={
                deleteTarget === null ||
                isOperationPending(deleteTarget.documentId, "delete_document")
              }
              onClick={() => void handleDeleteConfirmation()}
              size="small"
              sx={toolbarAndControlsStyles.controlButton}
              variant="contained"
            >
              Delete
            </Button>
          </DialogActions>
        </Dialog>

        <Dialog
          fullWidth
          maxWidth="sm"
          onClose={() => {
            setCreationDialogOpen(false);
            setSelectedTemplateId(null);
          }}
          open={creationDialogOpen}
          PaperProps={{ sx: dialogStyles.paper }}
        >
          <Box component="form" onSubmit={handleCreateSubmit}>
            <DialogTitle sx={dialogStyles.title}>Create a document</DialogTitle>
            <DialogContent sx={dialogStyles.content}>
              {createdDocumentResult !== null ? (
                <Stack spacing={1}>
                  <Typography>
                    {createdDocumentVerified
                      ? "The created document is confirmed in your library."
                      : "The document was created. Verify it in the authorized library before opening it."}
                  </Typography>
                  {creationError !== null && (
                    <Alert severity="error">{creationError}</Alert>
                  )}
                </Stack>
              ) : (
                <>
                  <TextField
                    autoFocus
                    fullWidth
                    label="Document name"
                    onChange={handleCreationNameChange}
                    required
                    value={creationName}
                    sx={{ mt: '10px' }}
                  />
                  <RadioGroup
                    aria-label="Document starting point"
                    onChange={(_event, value) =>
                      handleCreationChoiceChange(value)
                    }
                    value={creationChoice}
                  >
                    <FormControlLabel
                      control={<Radio />}
                      label="Blank"
                      value="blank"
                    />
                    <FormControlLabel
                      control={<Radio />}
                      label="From template"
                      value="from-template"
                    />
                  </RadioGroup>
                  {creationChoice === "from-template" && (
                    <Stack spacing={1.25} sx={{ mt: 1 }}>
                      {templateCandidatesQuery.isLoading && (
                        <LinearProgress aria-label="Loading templates" />
                      )}
                      {templateCandidatesQuery.isError && (
                        <Alert severity="error">
                          {templateCandidatesQuery.data !== undefined
                            ? `Showing the last available templates. ${readFailureMessage(templateCandidatesQuery.error)}`
                            : readFailureMessage(templateCandidatesQuery.error)}
                        </Alert>
                      )}
                      {templateCandidatesQuery.isSuccess &&
                        templateCandidates.length === 0 && (
                          <Typography role="status">
                            No templates are available. Blank remains available.
                          </Typography>
                        )}
                      {templateCandidates.length > 0 && (
                        <RadioGroup
                          aria-label="Template candidate"
                          onChange={(_event, value) => {
                            const selected = templateCandidates.find(
                              (candidate) => candidate.templateId === value,
                            );
                            setSelectedTemplateId(
                              selected?.templateId ?? null,
                            );
                          }}
                          value={currentSelectedTemplateId ?? ""}
                        >
                          {templateCandidates.map((candidate) => (
                            <FormControlLabel
                              key={candidate.templateId}
                              control={<Radio />}
                              label={candidate.name}
                              value={candidate.templateId}
                            />
                          ))}
                        </RadioGroup>
                      )}
                      {!templateCandidatesQuery.isLoading &&
                        !templateCandidatesQuery.isError &&
                        !templateCandidatesQuery.isSuccess &&
                        authenticatedAccountId === undefined && (
                          <Typography role="status">
                            Resolve an authenticated account to load templates.
                          </Typography>
                        )}
                      <Button
                        disabled={
                          templateCandidatesQuery.isFetching ||
                          authenticatedAccountId === undefined
                        }
                        onClick={() =>
                          void templateCandidatesQuery.refetch()
                        }
                        size="small"
                        type="button"
                        aria-label="Retry loading templates"
                      >
                        {templateCandidatesQuery.isFetching
                          ? "Loading templates…"
                          : "Retry"}
                      </Button>
                    </Stack>
                  )}
                  {creationError !== null && (
                    <Alert severity="error">{creationError}</Alert>
                  )}
                  {creationOperationPending && (
                    <LinearProgress aria-label="Document creation pending" />
                  )}
                </>
              )}
            </DialogContent>
            <DialogActions sx={dialogStyles.actions}>
              <Button
                onClick={cancelDocumentCreation}
                size="small"
                sx={toolbarAndControlsStyles.controlButton}
              >
                Cancel
              </Button>
              <Button
                disabled={
                  creationOperationPending ||
                  authenticatedAccountId === undefined ||
                  (createdDocumentResult === null &&
                    (creationName.trim() === "" ||
                      (creationChoice === "from-template" &&
                        currentSelectedTemplateId === null)))
                }
                size="small"
                sx={toolbarAndControlsStyles.controlButton}
                type="submit"
                variant="contained"
              >
                {creationOperationPending
                  ? "Working…"
                  : createdDocumentResult === null
                    ? "Create document"
                    : createdDocumentVerified
                      ? "Open created document"
                      : "Verify created document"}
              </Button>
            </DialogActions>
          </Box>
        </Dialog>

        <Dialog
          fullWidth
          maxWidth="xs"
          onClose={() => updateOpenAttempt(null)}
          open={openAttemptIsCurrent && openAttempt?.state === "awaiting-choice"}
          PaperProps={{ sx: dialogStyles.paper }}
        >
          <DialogTitle sx={dialogStyles.title}>
            Unsaved design changes
          </DialogTitle>
          <DialogContent sx={dialogStyles.content}>
            <Typography>
              Save the current design before opening another document?
            </Typography>
            <Typography color="text.secondary" variant="body2">
              Discard the unsaved local edits and open the selected document.
            </Typography>
            {saveBeforeOpenPending && (
              <LinearProgress aria-label="Saving before document open" />
            )}
          </DialogContent>
          <DialogActions sx={dialogStyles.actions}>
            <Button
              onClick={handleCancelOpenChoice}
              size="small"
              sx={toolbarAndControlsStyles.controlButton}
            >
              Cancel
            </Button>
            <Button
              disabled={saveBeforeOpenPending}
              onClick={handleDiscardBeforeOpen}
              size="small"
              sx={toolbarAndControlsStyles.controlButton}
            >
              Discard
            </Button>
            <Button
              disabled={saveBeforeOpenPending}
              onClick={() => void handleSaveBeforeOpen()}
              size="small"
              sx={toolbarAndControlsStyles.controlButton}
              variant="contained"
            >
              Save and open
            </Button>
          </DialogActions>
        </Dialog>
        <FeedbackToastStack notices={notices} />
      </Box>
    );
  }

  // : The existing shell must provide its authenticated account identity before this owner-scoped query can be enabled.
  // : Retry uses the existing owner-scoped collection interface and does not add client-side candidates.
  // : Query observer updates are projected locally; no optimistic document membership is introduced.
  //   : Search, sorting, and view selection operate only on the returned collection.
  //    : Item actions submit through PersonalDocumentLibraryInterface; deletion requires confirmation.
  //  : Open attempts retain intent identity and retry only through SavedDesignRevisionInterface.
  //     : Creation input remains local until explicit submission; Blank is the initial choice.
  // : Save-before-open continues only after DesignDocumentInterface returns a reconciled revision.
  // : DocumentLibraryTransportRow exposes only previewAvailable, not a preview artifact that can be rendered.
  //  */

  return renderWorkspace();
}
