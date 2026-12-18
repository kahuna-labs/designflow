import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, ReactElement } from "react";
import {
  Box,
  Button,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material";

import type { PostApiPackagesExport } from "../contracts/api-routes";
import type { ImportedDocumentTransportResponse } from "../contracts/document-transport";
import type { PackageExportTransportRequest } from "../contracts/package-export-transport";
import type { RuntimeIssue } from "../contracts/http";
import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";

import { DesignDocumentInterface } from "../data/api/design-document-interface";
import { FrontendRuntimeConfig } from "../data/api/frontend-runtime-config";
import { PortablePackageInterface } from "../data/api/portable-package-interface";
import { FigmaFileInterface } from "../data/api/figma-file-interface";
import type { FigmaCompatibilityReport } from "../../../../packages/design-core/types/figma-compatibility";
import {
  SavedDesignRevisionInterface,
  type OpenDocumentIntent,
} from "../data/api/saved-design-revision-interface";
import { useDesignStore } from "../state/useDesignStore";
import { CompactPropertyField } from "../editor/components/CompactPropertyField";
import { FeedbackAlert as Alert } from "../components/FeedbackAlert";
import { libraryStyles, toolbarAndControlsStyles } from "../theme/editor-ui";

type PackageExportResponse = {
  status: number;
  headers: PostApiPackagesExport["responseHeaders"];
  body: PostApiPackagesExport["responseBody"];
};

type PendingCommittedPackageImport = {
  candidate: File;
  response: ImportedDocumentTransportResponse & { compatibilityReport?: FigmaCompatibilityReport };
};

export interface PackageImportHostContext {
  onFigmaImportReport?(report: FigmaCompatibilityReport): void;
  activeDocumentName: string | null;
  completeImportedDocument(
    documentId: AuthoredDocumentIdentity,
    installImportedDocument?: () => void,
  ): Promise<void>;
}

type PackageImportAndExportControlsProps = PackageImportHostContext & {
  authenticatedAccountId: AccountIdentity | undefined;
};

const PACKAGE_MEDIA_TYPE = "application/zip" as const;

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

function readIssueMessage(value: unknown): string | null {
  if (isRuntimeIssue(value)) {
    return value.message;
  }

  if (isRecord(value) && isRuntimeIssue(value["body"])) {
    return value["body"].message;
  }

  return null;
}

function packageFailureMessage(value: unknown): string {
  const issueMessage = readIssueMessage(value);

  if (issueMessage !== null) {
    return issueMessage;
  }

  if (value instanceof Error) {
    return value.message;
  }

  if (typeof value === "string") {
    return value;
  }

  return "The package operation could not be completed.";
}

function normalizePackageFilename(filename: string): string {
  const sanitized = filename
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-");

  if (sanitized === "") {
    throw new TypeError("A package filename is required.");
  }

  return sanitized.toLowerCase().endsWith(".dfpkg")
    ? sanitized
    : `${sanitized}.dfpkg`;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (
    typeof left !== "object" ||
    left === null ||
    typeof right !== "object" ||
    right === null
  ) {
    return false;
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) {
      return false;
    }

    return (
      left.length === right.length &&
      left.every((value, index) => valuesEqual(value, right[index]))
    );
  }

  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);

  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(rightRecord, key) &&
        valuesEqual(leftRecord[key], rightRecord[key]),
    )
  );
}

function packageExportIntentKey(
  documentId: AuthoredDocumentIdentity,
  revisionId: SavedRevisionIdentity,
): string {
  return JSON.stringify([documentId, revisionId]);
}

export function PackageImportAndExportControls({
  authenticatedAccountId,
  activeDocumentName,
  completeImportedDocument,
  onFigmaImportReport,
}: PackageImportAndExportControlsProps): ReactElement {
  const openDraft = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );

  const designDocumentInterface = useMemo(
    () => new DesignDocumentInterface(),
    [],
  );
  const portablePackageInterface = useMemo(
    () => new PortablePackageInterface(),
    [],
  );
  const figmaFileInterface = useMemo(() => new FigmaFileInterface(), []);
  const savedRevisionInterface = useMemo(
    () => new SavedDesignRevisionInterface(),
    [],
  );
  const [packageCandidate, setPackageCandidate] = useState<File | null>(null);
  const packageCandidateRef = useRef<File | null>(null);
  const pendingCommittedImportRef =
    useRef<PendingCommittedPackageImport | null>(null);
  const importInFlightRef = useRef(false);
  const [isImportPending, setIsImportPending] = useState(false);
  const [filenameDraft, setFilenameDraft] = useState(activeDocumentName ?? "");
  const filenameEditedRef = useRef(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackSeverity, setFeedbackSeverity] = useState<
    "error" | "info" | "success"
  >("info");
  const inFlightExportKeysRef = useRef(new Set<string>());
  const [inFlightExportKeys, setInFlightExportKeys] = useState<string[]>([]);

  useEffect(() => {
    if (!filenameEditedRef.current) {
      setFilenameDraft(activeDocumentName ?? "");
    }
  }, [activeDocumentName]);

  function setOperationFeedback(
    message: string | null,
    severity: "error" | "info" | "success" = "info",
  ): void {
    setFeedback(message);
    setFeedbackSeverity(severity);
  }

  function reassessComposition(
    intent: "import" | "export",
    context: {
      documentId?: AuthoredDocumentIdentity;
      revisionId?: SavedRevisionIdentity;
    },
  ): boolean {
    if (intent === "import") {
      return true;
    }

    return (
      context.documentId !== undefined &&
      context.revisionId !== undefined
    );
  }

  const exportContext =
    openDraft === null
      ? {}
      : {
          documentId: openDraft.documentId,
          revisionId: openDraft.acknowledgedRevisionId,
        };
  const importAvailable = reassessComposition("import", {});
  const exportAvailable = reassessComposition("export", exportContext);
  const currentExportKey =
    openDraft === null
      ? null
      : packageExportIntentKey(
          openDraft.documentId,
          openDraft.acknowledgedRevisionId,
        );
  const isCurrentExportPending =
    currentExportKey !== null &&
    inFlightExportKeys.includes(currentExportKey);

  function guardDuplicateExport(
    documentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
  ): boolean {
    const key = packageExportIntentKey(documentId, revisionId);

    if (inFlightExportKeysRef.current.has(key)) {
      return false;
    }

    inFlightExportKeysRef.current.add(key);
    setInFlightExportKeys([...inFlightExportKeysRef.current]);
    return true;
  }

  function capturePackageFile(file: File): void {
    if (importInFlightRef.current) {
      setOperationFeedback(
        "Wait for the current package import to finish before selecting another file.",
        "info",
      );
      return;
    }

    pendingCommittedImportRef.current = null;
    packageCandidateRef.current = file;
    setPackageCandidate(file);
    setOperationFeedback(null);
  }

  function handlePackageFileChange(
    event: ChangeEvent<HTMLInputElement>,
  ): void {
    const file = event.currentTarget.files?.item(0) ?? null;
    event.currentTarget.value = "";

    if (file === null) {
      return;
    }

    capturePackageFile(file);
  }

  function handlePackageDrop(event: DragEvent<HTMLElement>): void {
    event.preventDefault();
    const file = event.dataTransfer.files.item(0);

    if (file === null) {
      return;
    }

    capturePackageFile(file);
  }

  async function handlePackageImportResult(
    response: ImportedDocumentTransportResponse & { compatibilityReport?: FigmaCompatibilityReport },
    candidate: File,
  ): Promise<boolean> {
    if (authenticatedAccountId === undefined) {
      throw new Error(
        "An authenticated account is required to import a package.",
      );
    }

    const intent: OpenDocumentIntent = {
      kind: "open",
      documentId: response.documentId,
      attemptId: globalThis.crypto.randomUUID(),
    };
    const validated =
      savedRevisionInterface.validateLoadResult(response, intent);
    const importedDocument: ImportedDocumentTransportResponse = {
      documentId: validated.documentId,
      name: validated.name,
      revisionId: validated.revisionId,
      design: validated.design,
    };
    pendingCommittedImportRef.current = { candidate, response };

    try {
      await completeImportedDocument(validated.documentId, () => {
        useDesignStore.getState().hydrateImportedDocument(importedDocument);
      });
    } catch (error) {
      handlePackageImportError(
        new Error(
          `The package was imported, but the application could not confirm and open the document. ` +
            `Select Import package to retry confirmation without submitting the package again. ${
              packageFailureMessage(error)
            }`,
        ),
      );
      return false;
    }
    if (packageCandidateRef.current === candidate) {
      pendingCommittedImportRef.current = null;
      packageCandidateRef.current = null;
      setPackageCandidate(null);
    }
    if (response.compatibilityReport !== undefined) onFigmaImportReport?.(response.compatibilityReport);
    return true;
  }

  function handlePackageImportError(error: unknown): void {
    setOperationFeedback(packageFailureMessage(error), "error");
  }

  async function submitPackageImport(): Promise<void> {
    const candidate = packageCandidate;

    if (candidate === null) {
      setOperationFeedback("Select a package file before importing.", "error");
      return;
    }

    if (authenticatedAccountId === undefined) {
      setOperationFeedback(
        "An authenticated account is required to import a package.",
        "error",
      );
      return;
    }

    if (importInFlightRef.current) {
      return;
    }

    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      setOperationFeedback(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
        "error",
      );
      return;
    }

    importInFlightRef.current = true;
    setIsImportPending(true);
    setOperationFeedback("Importing the selected package…", "info");

    try {
      let response: ImportedDocumentTransportResponse & { compatibilityReport?: FigmaCompatibilityReport };
      const pendingCommittedImport = pendingCommittedImportRef.current;
      if (pendingCommittedImport?.candidate === candidate) {
        response = pendingCommittedImport.response;
      } else {
        response = /\.fig$/i.test(candidate.name) ? await figmaFileInterface.importFile(candidate) : await portablePackageInterface.importPackage(candidate);
      }
      const opened = await handlePackageImportResult(response, candidate);
      if (opened) {
        setOperationFeedback(/\.fig$/i.test(candidate.name) ? "Figma document imported." : "Package imported.", "success");
      }
    } catch (error) {
      handlePackageImportError(error);
    } finally {
      importInFlightRef.current = false;
      setIsImportPending(false);
    }
  }

  function handlePackageExportResult(
    response: PackageExportResponse,
    capturedFilename: string,
  ): void {
    if (response.status < 200 || response.status >= 300) {
      setOperationFeedback(
        readIssueMessage(response.body) ??
          `Package export returned HTTP ${response.status}.`,
        "error",
      );
      return;
    }

    if (!(response.body instanceof Uint8Array)) {
      throw new TypeError(
        "The successful package export response did not contain binary bytes.",
      );
    }

    if (response.headers["Content-Type"] !== PACKAGE_MEDIA_TYPE) {
      throw new TypeError(
        "The package export response did not contain application/zip bytes.",
      );
    }

    const copiedBytes = new Uint8Array(response.body.byteLength);
    copiedBytes.set(response.body);
    const blob = new Blob([copiedBytes.buffer], {
      type: PACKAGE_MEDIA_TYPE,
    });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = capturedFilename;

    try {
      document.body.appendChild(anchor);
      anchor.click();
      setOperationFeedback("Package download started.", "success");
    } finally {
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    }
  }

  async function exportPackage(): Promise<void> {
    const capturedDraft = openDraft;

    if (capturedDraft === null) {
      setOperationFeedback(
        "Open a design document before exporting a package.",
        "error",
      );
      return;
    }

    let capturedFilename: string;

    try {
      capturedFilename = normalizePackageFilename(filenameDraft);
    } catch (error) {
      setOperationFeedback(packageFailureMessage(error), "error");
      return;
    }

    const documentId = capturedDraft.documentId;
    const baseRevisionId = capturedDraft.acknowledgedRevisionId;
    const submittedSnapshot = structuredClone(capturedDraft.currentDesign);
    const intentKey = packageExportIntentKey(documentId, baseRevisionId);

    // : Reserve the captured document/revision through save reconciliation and package submission.
    if (!guardDuplicateExport(documentId, baseRevisionId)) {
      setOperationFeedback(
        "A package export for this saved revision is already in progress.",
        "info",
      );
      return;
    }

    const reservedKeys = [intentKey];

    try {
      if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
        setOperationFeedback(
          "Frontend HTTP API configuration is missing or invalid; no request was sent.",
          "error",
        );
        return;
      }

      let revisionId = baseRevisionId;

      if (capturedDraft.isDirty) {
        setOperationFeedback("Saving the design before export…", "info");
        const savedRevisionId =
          await designDocumentInterface.saveDocument();

        if (savedRevisionId === null) {
          setOperationFeedback(
            "The design was not saved; package export was not submitted.",
            "error",
          );
          return;
        }

        const reconciledDraft =
          useDesignStore.getState().getOpenDesignDraftProjection();

        if (
          reconciledDraft === null ||
          reconciledDraft.documentId !== documentId ||
          reconciledDraft.acknowledgedRevisionId !== savedRevisionId ||
          !valuesEqual(
            reconciledDraft.acknowledgedDesign,
            submittedSnapshot,
          )
        ) {
          setOperationFeedback(
            "The saved revision could not be reconciled with the captured design; package export was not submitted.",
            "error",
          );
          return;
        }

        // : Continue only after the shared save flow acknowledges this exact submitted snapshot.
        revisionId = savedRevisionId;
      }

      const savedRevisionKey = packageExportIntentKey(
        documentId,
        revisionId,
      );

      if (!reservedKeys.includes(savedRevisionKey)) {
        if (inFlightExportKeysRef.current.has(savedRevisionKey)) {
          setOperationFeedback(
            "A package export for this saved revision is already in progress.",
            "info",
          );
          return;
        }

        inFlightExportKeysRef.current.add(savedRevisionKey);
        reservedKeys.push(savedRevisionKey);
        setInFlightExportKeys([...inFlightExportKeysRef.current]);
      }

      const request: PackageExportTransportRequest = {
        documentId,
        revisionId,
        filename: capturedFilename,
      };

      setOperationFeedback("Exporting the saved revision…", "info");
      const response = await portablePackageInterface.exportPackage(
        request.documentId,
        request.revisionId,
        request.filename,
      );

      // : Download only the successful direct package artifact response.
      handlePackageExportResult(response, capturedFilename);
    } catch (error) {
      setOperationFeedback(packageFailureMessage(error), "error");
    } finally {
      for (const key of reservedKeys) {
        inFlightExportKeysRef.current.delete(key);
      }
      setInFlightExportKeys([...inFlightExportKeysRef.current]);
    }
  }

  return (
    <Paper
      component="section"
      variant="outlined"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
        minWidth: 0,
        p: 1.25,
        bgcolor: "background.paper",
      }}
    >
      <Box>
        <Typography color="text.secondary" variant="body2">
          Import Figma (.fig) or a native DesignFlow package (.dfpkg). Export packages keep the complete DesignFlow document.
        </Typography>
      </Box>

      {feedback !== null && (
        <Alert severity={feedbackSeverity} role="status">
          {feedback}
        </Alert>
      )}

      {isImportPending && <LinearProgress aria-label="Package import pending" />}

      <Box
        onDragOver={(event) => event.preventDefault()}
        onDrop={handlePackageDrop}
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: 1,
          p: 1.5,
          border: "1px dashed",
          borderColor: "divider",
          borderRadius: 1,
          bgcolor: "background.default",
        }}
      >
        <Typography variant="subtitle2">Import document</Typography>
        <Typography color="text.secondary" variant="body2">
          Choose or drop a .fig or .dfpkg file, then select Import.
        </Typography>

        <Stack
          alignItems="center"
          direction="row"
          flexWrap="wrap"
          gap={1}
        >
          <Button
            component="label"
            size="small"
            sx={toolbarAndControlsStyles.controlButton}
            variant="outlined"
          >
            Choose file
            <input
              accept=".fig,.dfpkg,.zip,application/zip,application/octet-stream"
              hidden
              onChange={handlePackageFileChange}
              type="file"
            />
          </Button>

          <Typography color="text.secondary" variant="body2">
            {packageCandidate?.name ?? "No file selected"}
          </Typography>

          <Button
            disabled={!importAvailable || packageCandidate === null || isImportPending}
            onClick={() => void submitPackageImport()}
            size="small"
            sx={toolbarAndControlsStyles.controlButton}
            variant="contained"
          >
            {isImportPending ? "Importing…" : packageCandidate !== null && /\.fig$/i.test(packageCandidate.name) ? "Import Figma (.fig)" : "Import package"}
          </Button>
        </Stack>
      </Box>

      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: 1,
        }}
      >
        <Typography variant="subtitle2">Export package</Typography>
        <Typography color="text.secondary" variant="body2">
          Export uses the latest acknowledged saved revision, never unsaved
          browser state.
        </Typography>

        <Stack
          alignItems="flex-start"
          direction={{ xs: "column", sm: "row" }}
          gap={1}
        >
          <CompactPropertyField
            fullWidth
            label="Package filename"
            onChange={(event) => {
              filenameEditedRef.current = true;
              setFilenameDraft(event.currentTarget.value);
            }}
            placeholder="Enter a filename"
            size="small"
            value={filenameDraft}
          />
          <Button
            disabled={
              !exportAvailable ||
              isCurrentExportPending ||
              filenameDraft.trim() === ""
            }
            onClick={() => void exportPackage()}
            size="small"
            sx={{
              ...libraryStyles.statusMessage,
              ...toolbarAndControlsStyles.controlButton,
              whiteSpace: "nowrap",
            }}
            variant="contained"
          >
            {isCurrentExportPending ? "Exporting…" : "Export package"}
          </Button>
        </Stack>

        {openDraft?.isDirty === true && (
          <Typography color="text.secondary" variant="caption">
            Unsaved edits will be saved before the package is created.
          </Typography>
        )}
      </Box>
    </Paper>
  );
}

// : File selection captures a local candidate without submitting it.
// : Dropping a file captures a local candidate without submitting it.
// : Explicit import submission and response handling use the package transport boundary.
// : Import remains available in the library; export requires an open document and acknowledged revision.
// 
