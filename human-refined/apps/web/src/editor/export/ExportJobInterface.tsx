import { rasterDimensionsWithinBudget, rasterExportBudgetMessage, fittedRasterExportScale, rasterPixelDimensions } from "../../../../../packages/design-core/resources/raster-export-budgets.js";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactElement, ReactNode } from "react";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import { useMutation } from "@tanstack/react-query";

import type { GetApiExportArtifact, PostApiExports } from "../../contracts/api-routes-exports";
import type {
  AcceptedExportTransportResponse,
  CapturedDesignExportRequest,
  ExportSettings,
} from "../../contracts/package-export-transport";
import type { ExportArtifactMediaType } from "../../contracts/http";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  DesignExportFormat,
  DesignRect,
  DesignSize,
  ExportOperationIdentity,
  SavedRevisionIdentity,
} from "../../models/design-primitives";
import type { AuthoredDesignLayerRecord } from "../../models/authored-design";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type {
  ExportOperationStatusLedger,
  ExportOperationStatusProjection,
  OpenDesignDraftProjection,
} from "../../models/runtime-projections";

import { FrontendRuntimeConfig } from "../../data/api/frontend-runtime-config";
import { HttpApiClient } from "../../data/api/http-api-client";
import { DesignDocumentInterface } from "../../data/api/design-document-interface";
import { ExportEventConsumer } from "../../data/queries/export-event-consumer";
import { ArtifactDownloadAdapter } from "./artifact-download-adapter";
import { ExportOperation } from "./export-operation";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import { ReusableComponentProcessor_A } from "../../../../../packages/design-core/components/export-reusable-component-processor";
import { ResponsiveLayoutProcessor_A } from "../../../../../packages/design-core/layout/export-responsive-layout-processor";
import { bundledTextFontsReady, SharedTextLayoutRules } from "../../../../../packages/design-core/text/shared-text-layout-rules";
import { CompactPropertyField } from "../components/CompactPropertyField";
import { FeedbackAlert as Alert } from "../../components/FeedbackAlert";
import type { ResolvedComponentOccurrence } from "../../../../../packages/design-core/types/reusable-components";
import {
  getExportPagePaintedBounds,
  getExportPageRootIds,
  getExportTargetPaintedBounds,
  resolveExportTarget,
} from "../../../../../packages/renderer/export-target-geometry";
import {
  dialogStyles,
  toolbarAndControlsStyles,
} from "../../theme/editor-ui";

const EXPORT_SUBMISSION_PATH: PostApiExports["path"] = "/api/exports";
const EXPORT_ARTIFACT_PATH: GetApiExportArtifact["path"] =
  "/api/exports/:export_operation_id/artifact";

const FORMAT_EXTENSIONS: Record<DesignExportFormat, string> = {
  png: "png",
  jpg: "jpg",
  svg: "svg",
  pdf: "pdf",
};

const FORMAT_MIME_TYPES: Record<DesignExportFormat, ExportArtifactMediaType> = {
  png: "image/png",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

interface ExportDialogContext {
  documentId: AuthoredDocumentIdentity;
  pageId: AuthoredDesignPageIdentity;
  selectedLayerIds: AuthoredDesignLayerIdentity[];
  acknowledgedRevisionId?: SavedRevisionIdentity;
}

interface ExportDialogState {
  context: ExportDialogContext;
  format: DesignExportFormat;
  preset?: import("../../../../../packages/design-core/types/layer-compatibility.js").LayerExportPreset;
  scale: number;
  targetIds: AuthoredDesignLayerIdentity[];
  pageTarget: boolean;
  filename: string;
  filenameEdited: boolean;
  dimensions: DesignSize[];
  unscaledDimensions: DesignSize[];
  dimensionsPending: boolean;
  dimensionIssue: string | null;
  feedback: string | null;
}

interface RetainedExportOperation {
  operation: ExportOperation;
  consumer: ExportEventConsumer;
  request: CapturedDesignExportRequest;
  exportOperationId: ExportOperationIdentity;
  visible: boolean;
  feedback: string | null;
  eventSource: EventSource | undefined;
  unsubscribeStatus: (() => void) | undefined;
}

const retainedOperations = new Map<
  ExportOperationIdentity,
  RetainedExportOperation
>();
const pendingCapturedSubmissions = new Map<
  string,
  Promise<AcceptedExportTransportResponse>
>();
const exportSubmissionClient = new HttpApiClient();
type ResolvedExportLayout = {
  geometry: Awaited<ReturnType<typeof ResponsiveLayoutProcessor_A.resolveCapturedLayout>>;
  occurrencesByInstanceId: Map<string, ResolvedComponentOccurrence>;
};
const exportLayoutByDesign = new WeakMap<
  DesignCompositionSnapshot,
  Promise<ResolvedExportLayout>
>();
const runtimeListeners = new Set<() => void>();
let runtimeVersion = 0;

function publishRuntimeChange(): void {
  runtimeVersion += 1;
  for (const listener of runtimeListeners) {
    listener();
  }
}

function subscribeToRuntime(listener: () => void): () => void {
  runtimeListeners.add(listener);
  return () => runtimeListeners.delete(listener);
}

function getRuntimeVersion(): number {
  return runtimeVersion;
}

function getRetainedOperations(): RetainedExportOperation[] {
  return [...retainedOperations.values()];
}

function requireRetainedOperation(
  exportOperationId: ExportOperationIdentity,
): RetainedExportOperation {
  const operation = retainedOperations.get(exportOperationId);
  if (operation === undefined) {
    throw new Error("The export operation is not retained in this browser runtime.");
  }
  return operation;
}

function observeExportStatus(
  exportOperationId: ExportOperationIdentity,
  request: CapturedDesignExportRequest,
): void {
  const entry = requireRetainedOperation(exportOperationId);
  if (entry.request !== request) {
    throw new Error("The status stream request does not match its accepted operation.");
  }
  if (entry.eventSource !== undefined) {
    return;
  }

  const unsubscribeStatus = entry.operation.subscribeStatus(
    publishRuntimeChange,
  );
  try {
    const apiBase = FrontendRuntimeConfig.getFrontendHttpApiBase();
    if (apiBase === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }
    entry.eventSource = entry.consumer.openEventSource(
      exportOperationId,
      apiBase,
    );
    entry.unsubscribeStatus = unsubscribeStatus;
  } catch (error) {
    unsubscribeStatus();
    throw error;
  }
  publishRuntimeChange();
}

function retainAcceptedExport(
  operation: ExportOperation,
  request: CapturedDesignExportRequest,
  accepted: AcceptedExportTransportResponse,
): void {
  operation.acceptOperation(accepted.exportOperationId);
  const entry: RetainedExportOperation = {
    operation,
    consumer: new ExportEventConsumer(operation),
    request,
    exportOperationId: accepted.exportOperationId,
    visible: true,
    feedback: null,
    eventSource: undefined,
    unsubscribeStatus: undefined,
  };

  insertRetainedOperation(entry);
  try {
    observeExportStatus(accepted.exportOperationId, request);
  } catch (error) {
    entry.feedback =
      error instanceof Error
        ? error.message
        : "The accepted export status stream could not be opened.";
    publishRuntimeChange();
  }
}

async function postCapturedExportRequest(
  request: CapturedDesignExportRequest,
): Promise<AcceptedExportTransportResponse> {
  if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
    throw new Error(
      "Frontend HTTP API configuration is missing or invalid; no export request was sent.",
    );
  }

  const response = await exportSubmissionClient.request<
    unknown,
    CapturedDesignExportRequest
  >({
    method: "POST",
    path: EXPORT_SUBMISSION_PATH,
    body: request,
  });

  if (response.status !== 202) {
    throw new Error(
      `Export submission returned HTTP ${response.status} instead of HTTP 202.`,
    );
  }

  return parseAcceptedResponse(response.body);
}

async function performCapturedExportSubmission(
  operation: ExportOperation,
  request: CapturedDesignExportRequest,
): Promise<AcceptedExportTransportResponse> {
  const accepted = await postCapturedExportRequest(request);
  retainAcceptedExport(operation, request, accepted);
  return accepted;
}

/**
 * Submits an immutable request already bound to a saved document revision,
 * retains the accepted operation, and starts status consumption immediately.
 */
export async function submitCapturedExport(
  request: CapturedDesignExportRequest,
): Promise<AcceptedExportTransportResponse> {
  const targetIds = request.targets.map((target) => target.layerId);
  if (request.pageId !== undefined && (targetIds.length > 0 || request.settings.format === "pdf")) {
    throw new Error("Entire-page export requires PNG or SVG and no layer targets.");
  }
  if (request.pageId === undefined && targetIds.length === 0) {
    throw new Error("At least one eligible export target is required.");
  }
  if (request.pageId === undefined && isRasterFormat(request.settings.format) && targetIds.length !== 1) {
    throw new Error("PNG export requires exactly one target.");
  }

  const operation = new ExportOperation();
  const capturedRequest = operation.captureRequest({
    documentId: request.documentId,
    revisionId: request.revisionId,
    targetIds,
    ...(request.pageId === undefined ? {} : { pageId: request.pageId }),
    settings: request.settings,
    filename: request.filename,
  });
  if (capturedRequest.mimeType !== request.mimeType) {
    throw new TypeError("The captured export MIME type does not match its format.");
  }

  const key = JSON.stringify(capturedRequest);
  const existing = pendingCapturedSubmissions.get(key);
  if (existing !== undefined) {
    return existing;
  }

  const pending = performCapturedExportSubmission(operation, capturedRequest);
  pendingCapturedSubmissions.set(key, pending);
  void pending.then(
    () => {
      if (pendingCapturedSubmissions.get(key) === pending) {
        pendingCapturedSubmissions.delete(key);
      }
    },
    () => {
      if (pendingCapturedSubmissions.get(key) === pending) {
        pendingCapturedSubmissions.delete(key);
      }
    },
  );
  return pending;
}

function createStatusLedger(): ExportOperationStatusLedger {
  const operations = Object.fromEntries(
    getRetainedOperations()
      .map((entry) => entry.operation.export_status)
      .filter(
        (
          projection,
        ): projection is ExportOperationStatusProjection =>
          projection !== undefined,
      )
      .map((projection) => [
        projection.exportOperationId,
        projection,
      ]),
  ) as ExportOperationStatusLedger["operations"];

  return { operations };
}

function isReopenableStatus(
  projection: ExportOperationStatusProjection,
): boolean {
  return (
    projection.status === "accepted" ||
    projection.status === "running" ||
    (projection.status === "succeeded" && projection.artifactAvailable)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseAcceptedResponse(
  value: unknown,
): AcceptedExportTransportResponse {
  if (!isRecord(value) || typeof value["exportOperationId"] !== "string") {
    throw new TypeError("The accepted export response has no operation identity.");
  }

  const exportOperationId =
    value["exportOperationId"] as ExportOperationIdentity;
  return { exportOperationId };
}

function isRasterFormat(format: DesignExportFormat): format is "png" | "jpg" { return format === "png" || format === "jpg"; }

function isDesignExportFormat(value: string): value is DesignExportFormat {
  return value === "png" || value === "jpg" || value === "svg" || value === "pdf";
}

function normalizeFilename(value: string): string {
  const normalized = value
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "_")
    .trim()
    .replace(/^\.+|\.+$/g, "");

  return normalized === "" ? "Design" : normalized;
}

function applyFormatExtension(
  filename: string,
  format: DesignExportFormat,
): string {
  const normalized = normalizeFilename(filename);
  const selectedExtension = FORMAT_EXTENSIONS[format];
  const knownExtension = /\.(png|jpg|jpeg|svg|pdf)$/i.exec(normalized);

  if (knownExtension === null) {
    return `${normalized}.${selectedExtension}`;
  }

  if (knownExtension[1].toLowerCase() === selectedExtension) {
    return normalized;
  }

  return `${normalized.slice(0, -knownExtension[0].length)}.${selectedExtension}`;
}

function equalValues(left: unknown, right: unknown): boolean {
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
      left.every((value, index) => equalValues(value, right[index]))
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
        equalValues(leftRecord[key], rightRecord[key]),
    )
  );
}

function requireOpenDraft(): OpenDesignDraftProjection {
  const projection =
    useDesignStore.getState().getOpenDesignDraftProjection();

  if (projection === null) {
    throw new Error("An open design is required to export.");
  }

  return projection;
}

function requireLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord {
  const layer = design.layers[layerId];
  if (layer === undefined) {
    throw new Error(`The export target ${layerId} is not in the current design.`);
  }
  return layer;
}

function isEffectivelyVisible(
  design: DesignCompositionSnapshot,
  layer: AuthoredDesignLayerRecord,
): boolean {
  if (!layer.visible) {
    return false;
  }

  const visited = new Set<AuthoredDesignLayerIdentity>([layer.layerId]);
  let parentLayerId = layer.parentLayerId;

  while (parentLayerId !== null) {
    if (visited.has(parentLayerId)) {
      throw new Error("The design hierarchy contains a cycle.");
    }
    visited.add(parentLayerId);

    const parent = design.layers[parentLayerId];
    if (parent === undefined) {
      throw new Error(`The parent layer ${parentLayerId} is missing.`);
    }
    if (parent.pageId !== layer.pageId) {
      throw new Error("A layer hierarchy crosses authored pages.");
    }
    if (!parent.visible) {
      return false;
    }

    parentLayerId = parent.parentLayerId;
  }

  return true;
}

function isEligibleTarget(
  design: DesignCompositionSnapshot,
  pageId: AuthoredDesignPageIdentity,
  layerId: AuthoredDesignLayerIdentity,
  format: DesignExportFormat,
): boolean {
  const layer = design.layers[layerId];
  if (layer === undefined) {
    return false;
  }

  if (format === "svg") {
    return isSvgExportTargetEligible(layer, design, pageId);
  }

  if (layer.pageId !== pageId || !isEffectivelyVisible(design, layer)) {
    return false;
  }

  if (isRasterFormat(format)) {
    return true;
  }

  if (format === "pdf") {
    return layer.kind === "frame" && layer.parentLayerId === null;
  }

  return false;
}

/**
 * SVG accepts any authored layer the export renderer can resolve, provided it
 * is effectively visible on the page captured by the export dialog. Multiple
 * accepted targets are rendered together into one standalone SVG viewport.
 */
export function isSvgExportTargetEligible(
  layer: AuthoredDesignLayerRecord,
  design: DesignCompositionSnapshot,
  activePageId: AuthoredDesignPageIdentity,
): boolean {
  const capturedLayer = design.layers[layer.layerId];
  if (
    capturedLayer === undefined ||
    capturedLayer.pageId !== activePageId ||
    !isEffectivelyVisible(design, capturedLayer)
  ) {
    return false;
  }

  switch (capturedLayer.kind) {
    case "frame":
    case "component-definition":
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "line":
    case "vector-path":
    case "boolean":
    case "text":
    case "image":
    case "group":
    case "mask-group":
    case "component-instance":
      return true;
  }
  return false;
}

function getFailureMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  throw error;
}

function getCurrentSelectionIds(): AuthoredDesignLayerIdentity[] {
  const continuity = useEditorUiStore.getState().continuity;
  return (continuity.selection ?? []).map((selection) =>
    selection.kind === "authored-layer"
      ? selection.layerId
      : selection.instanceId,
  );
}

function resolveExportLayout(
  design: DesignCompositionSnapshot,
): Promise<ResolvedExportLayout> {
  const cached = exportLayoutByDesign.get(design);
  if (cached !== undefined) {
    return cached;
  }

  const pending = bundledTextFontsReady.then(() => Promise.all([
    ResponsiveLayoutProcessor_A.resolveCapturedLayout(
      design,
      new SharedTextLayoutRules(),
    ),
    new ReusableComponentProcessor_A().resolveCapturedComponents(design, new SharedTextLayoutRules()),
  ])).then(([geometry, occurrences]) => ({
    geometry,
    occurrencesByInstanceId: new Map(
      occurrences.map((occurrence) => [occurrence.instance.layerId, occurrence]),
    ),
  }));

  exportLayoutByDesign.set(design, pending);
  void pending.catch(() => {
    if (exportLayoutByDesign.get(design) === pending) {
      exportLayoutByDesign.delete(design);
    }
  });
  return pending;
}

export async function measureAuthoredLayerPaintedBounds(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): Promise<DesignRect> {
  requireLayer(design, layerId);
  const resolved = await resolveExportLayout(design);
  const target = resolveExportTarget(
    layerId,
    design.layers,
    design.layers,
    resolved.geometry,
    resolved.occurrencesByInstanceId,
  );
  const bounds = getExportTargetPaintedBounds(target) ?? {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  };
  return {
    ...bounds,
    width: Math.max(1, bounds.width),
    height: Math.max(1, bounds.height),
  };
}

async function measurePageExport(design: DesignCompositionSnapshot, pageId: AuthoredDesignPageIdentity): Promise<DesignRect> {
  const resolved = await resolveExportLayout(design);
  const targets = getExportPageRootIds(design, pageId).map((layerId) => resolveExportTarget(
    layerId, design.layers, design.layers, resolved.geometry, resolved.occurrencesByInstanceId,
  ));
  const bounds = getExportPagePaintedBounds(targets);
  if (bounds === null) throw new Error("This page has no visible artwork to export.");
  return bounds;
}

function exportPageName(design: DesignCompositionSnapshot, pageId: AuthoredDesignPageIdentity): string {
  return design.pages.find((page) => page.pageId === pageId)?.name ?? "Page";
}

function insertRetainedOperation(
  entry: RetainedExportOperation,
): void {
  if (retainedOperations.has(entry.exportOperationId)) {
    throw new Error("The export operation identity is already retained.");
  }
  retainedOperations.set(entry.exportOperationId, entry);
  publishRuntimeChange();
}

function setOperationVisibility(
  exportOperationId: ExportOperationIdentity,
  visible: boolean,
): void {
  const entry = requireRetainedOperation(exportOperationId);
  if (entry.visible === visible) {
    return;
  }
  entry.visible = visible;
  publishRuntimeChange();
}

function setOperationFeedback(
  exportOperationId: ExportOperationIdentity,
  feedback: string | null,
): void {
  const entry = requireRetainedOperation(exportOperationId);
  if (entry.feedback === feedback) {
    return;
  }
  entry.feedback = feedback;
  publishRuntimeChange();
}

interface ExportJobInterfaceProps {
  embedded?: boolean;
  open?: boolean;
  onClose?: () => void;
}

function ExportSurface({ embedded, open, onClose, children }: {
  embedded: boolean;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}): ReactElement | null {
  if (embedded) {
    return open ? <Box>{children}</Box> : null;
  }
  return <Dialog open={open} onClose={onClose} PaperProps={{ sx: dialogStyles.paper }} fullWidth>
    {children}
  </Dialog>;
}

function ExportPropertyRow({ label, labelId, children }: {
  label: string;
  labelId: string;
  children: ReactNode;
}): ReactElement {
  return <Box sx={{ display: "grid", gridTemplateColumns: "100px minmax(0, 1fr)", alignItems: "center", gap: 1 }}>
    <InputLabel id={labelId} sx={{ position: "static", transform: "none", color: "#51565f", fontSize: 12 }}>{label}</InputLabel>
    <FormControl fullWidth variant="standard" size="small">{children}</FormControl>
  </Box>;
}

export function ExportJobInterface({ embedded = false, open, onClose }: ExportJobInterfaceProps = {}): ReactElement {
  const [dialogState, setDialogState] =
    useState<ExportDialogState | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const pendingRequests = useRef(
    new Map<string, Promise<AcceptedExportTransportResponse>>(),
  );
  const dimensionRequestId = useRef(0);

  const httpApiClient = useMemo(() => new HttpApiClient(), []);
  const designDocumentInterface = useMemo(
    () => new DesignDocumentInterface(),
    [],
  );
  const artifactDownloadAdapter = useMemo(
    () => new ArtifactDownloadAdapter(),
    [],
  );

  const submissionMutation = useMutation({
    mutationFn: async (
      request: CapturedDesignExportRequest,
    ): Promise<AcceptedExportTransportResponse> => {
      return submitCapturedExport(request);
    },
  });

  const runtimeRevision = useSyncExternalStore(
    subscribeToRuntime,
    getRuntimeVersion,
    getRuntimeVersion,
  );
  const statusLedger = createStatusLedger();

  function teardown(): void {
    for (const entry of getRetainedOperations()) {
      const eventSource = entry.eventSource;
      if (eventSource === undefined) {
        continue;
      }

      entry.unsubscribeStatus?.();
      entry.unsubscribeStatus = undefined;
      entry.consumer.closeEventSource(entry.exportOperationId);
      entry.eventSource = undefined;
    }
    publishRuntimeChange();
  }

  useEffect(() => {
    for (const entry of getRetainedOperations()) {
      if (entry.eventSource === undefined) {
        observeExportStatus(entry.exportOperationId, entry.request);
      }
    }

    return teardown;
  }, []);

  useEffect(() => {
    if (open === undefined) return;
    if (!open) {
      setDialogState(null);
      return;
    }
    try {
      reassessComposition();
    } catch (error) {
      setFeedback(getFailureMessage(error));
    }
  }, [open]);

  function closeExportDialog(): void {
    setDialogState(null);
    onClose?.();
  }

  function openExportDialog(context: ExportDialogContext): void {
    const draft = requireOpenDraft();
    if (draft.documentId !== context.documentId) {
      throw new Error("The export context does not match the open document.");
    }

    const intent = useEditorUiStore.getState().exportPresetIntent;
    useEditorUiStore.setState({ exportPresetIntent: null });
    const preset = intent !== null && context.selectedLayerIds.includes(intent.layerId) ? intent.preset : undefined;
    const initialFormat = preset?.format ?? "png";
    const initialScale = preset?.constraint.type === "scale" ? preset.constraint.value : 1;
    const selectedLayerIds = [...context.selectedLayerIds];
    const pageTarget = selectedLayerIds.length === 0;
    let targetIds: AuthoredDesignLayerIdentity[] = [];
    let initialFeedback: string | null = null;

    if (selectedLayerIds.length === 1) {
      const selectedLayerId = selectedLayerIds[0];
      if (
        selectedLayerId !== undefined &&
        isEligibleTarget(
          draft.currentDesign,
          context.pageId,
          selectedLayerId,
          initialFormat,
        )
      ) {
        targetIds = [selectedLayerId];
      } else {
        initialFeedback = "The current selection is not an eligible visible PNG target.";
      }
    } else if (selectedLayerIds.length > 1) {
      initialFeedback = "Select one eligible visible layer to preselect a PNG target.";
    }

    const initialFilename =
      pageTarget ? applyFormatExtension(exportPageName(draft.currentDesign, context.pageId), "png")
        : targetIds.length === 1
        ? applyFormatExtension(
            requireLayer(draft.currentDesign, targetIds[0]!).name,
            initialFormat,
          )
        : "";

    setDialogState({
      context: {
        ...context,
        selectedLayerIds,
      },
      format: initialFormat,
      preset,
      scale: initialScale,
      targetIds,
      pageTarget,
      filename: preset && targetIds.length === 1 ? applyFormatExtension(requireLayer(draft.currentDesign, targetIds[0]).name + preset.suffix, initialFormat) : initialFilename,
      filenameEdited: preset !== undefined,
      dimensions: [],
      unscaledDimensions: [],
      dimensionsPending: pageTarget || (isRasterFormat(initialFormat) && targetIds.length === 1),
      dimensionIssue: null,
      feedback: initialFeedback,
    });
    setFeedback(null);

    if (pageTarget || targetIds.length === 1) {
      scheduleDimensionCalculation(
        draft.currentDesign,
        targetIds,
        initialFormat,
        initialScale,
        context.documentId,
        pageTarget ? context.pageId : undefined,
      );
    }
  }

  function reassessComposition(
    documentId?: AuthoredDocumentIdentity,
    revisionId?: SavedRevisionIdentity,
    targetIds?: AuthoredDesignLayerIdentity[],
  ): void {
    if (dialogState !== null) {
      return;
    }

    const draft = requireOpenDraft();
    const continuity = useEditorUiStore.getState().continuity;
    const pageId = continuity.activePageId;

    if (pageId === undefined) {
      throw new Error("Export requires an initialized editor page.");
    }

    if (documentId !== undefined && documentId !== draft.documentId) {
      throw new Error("The requested export context is not the open document.");
    }

    const context: ExportDialogContext = {
      documentId: draft.documentId,
      pageId,
      selectedLayerIds: targetIds ?? getCurrentSelectionIds(),
      acknowledgedRevisionId: revisionId ?? draft.acknowledgedRevisionId,
    };
    openExportDialog(context);
  }

  function recomputeTargetEligibility(
    format: DesignExportFormat,
  ): AuthoredDesignLayerIdentity[] {
    if (dialogState === null) {
      return [];
    }

    const draft = requireOpenDraft();
    if (draft.documentId !== dialogState.context.documentId) {
      throw new Error("The export target context no longer matches the open document.");
    }

    if (isRasterFormat(format) && dialogState.targetIds.length !== 1) {
      return [];
    }

    const eligible = dialogState.targetIds.filter((layerId) =>
      isEligibleTarget(
        draft.currentDesign,
        dialogState.context.pageId,
        layerId,
        format,
      ),
    );

    if (format === "pdf") {
      eligible.sort(
        (leftId, rightId) =>
          requireLayer(draft.currentDesign, leftId).siblingOrder -
          requireLayer(draft.currentDesign, rightId).siblingOrder,
      );
    }

    return eligible;
  }

  async function measureOutputDimensions(
    design: DesignCompositionSnapshot,
    targetIds: AuthoredDesignLayerIdentity[],
    pageId?: AuthoredDesignPageIdentity,
  ): Promise<DesignSize[]> {
    if (pageId !== undefined) {
      return [await measurePageExport(design, pageId)];
    }
    return Promise.all(targetIds.map((layerId) => measureAuthoredLayerPaintedBounds(design, layerId)));
  }

  function validatePixelLimit(dimensions: DesignSize[]): boolean {
    return dimensions.every(rasterDimensionsWithinBudget);
  }

  async function getDimensionsForDialog(
    design: DesignCompositionSnapshot,
    targetIds: AuthoredDesignLayerIdentity[],
    format: DesignExportFormat,
    scale: number,
    pageId?: AuthoredDesignPageIdentity,
  ): Promise<{ dimensions: DesignSize[]; unscaledDimensions: DesignSize[]; issue: string | null }> {
    if (pageId === undefined && (!isRasterFormat(format) || targetIds.length === 0)) {
      return { dimensions: [], unscaledDimensions: [], issue: null };
    }

    try {
      const unscaledDimensions = await measureOutputDimensions(design, targetIds, pageId);
      return {
        unscaledDimensions,
        dimensions: isRasterFormat(format) ? unscaledDimensions.map((size) => rasterPixelDimensions(size, scale)) : unscaledDimensions,
        issue: null,
      };
    } catch (error) {
      return { dimensions: [], unscaledDimensions: [], issue: getFailureMessage(error) };
    }
  }

  function scheduleDimensionCalculation(
    design: DesignCompositionSnapshot,
    targetIds: AuthoredDesignLayerIdentity[],
    format: DesignExportFormat,
    scale: number,
    documentId: AuthoredDocumentIdentity,
    pageId?: AuthoredDesignPageIdentity,
  ): void {
    const requestId = ++dimensionRequestId.current;
    if (pageId === undefined && (!isRasterFormat(format) || targetIds.length === 0)) {
      return;
    }

    void getDimensionsForDialog(design, targetIds, format, scale, pageId).then(
      (result) => {
        if (dimensionRequestId.current !== requestId) {
          return;
        }
        setDialogState((current) => {
          if (
            current === null ||
            current.context.documentId !== documentId ||
            current.format !== format ||
            current.scale !== scale ||
            (current.pageTarget ? current.context.pageId : undefined) !== pageId ||
            !equalValues(current.targetIds, targetIds)
          ) {
            return current;
          }

          const presetScale = current.preset?.constraint.type === "width" ? current.preset.constraint.value / (result.unscaledDimensions[0]?.width || 1)
            : current.preset?.constraint.type === "height" ? current.preset.constraint.value / (result.unscaledDimensions[0]?.height || 1) : current.scale;
          return {
            ...current,
            scale: presetScale,
            dimensionsPending: false,
            dimensions: isRasterFormat(current.format) ? result.unscaledDimensions.map(size => rasterPixelDimensions(size, presetScale)) : result.dimensions,
            unscaledDimensions: result.unscaledDimensions,
            dimensionIssue: result.issue,
            feedback: result.issue ?? current.feedback,
          };
        });
      },
    );
  }

  function generatedFilename(
    format: DesignExportFormat,
    targetIds: AuthoredDesignLayerIdentity[],
    design: DesignCompositionSnapshot,
    documentName: string,
  ): { filename: string; issue: string | null } {
    if (targetIds.length === 1) {
      return {
        filename: applyFormatExtension(
          requireLayer(design, targetIds[0]!).name,
          format,
        ),
        issue: null,
      };
    }

    if (format === "pdf" && targetIds.length > 1) {
      return {
        filename: applyFormatExtension(documentName, format),
        issue: null,
      };
    }

    return { filename: "", issue: null };
  }

  function updateGeneratedFilename(
    format: DesignExportFormat,
    targetIds: AuthoredDesignLayerIdentity[],
    design: DesignCompositionSnapshot,
    current: ExportDialogState,
    pageTarget = false,
  ): { filename: string; issue: string | null } {
    if (current.filenameEdited) {
      return {
        filename: applyFormatExtension(current.filename, format),
        issue: null,
      };
    }

    const draft = requireOpenDraft();
    if (draft.documentId !== current.context.documentId) {
      throw new Error("The export filename context no longer matches the open document.");
    }
    return pageTarget
      ? { filename: applyFormatExtension(exportPageName(design, current.context.pageId), format), issue: null }
      : generatedFilename(format, targetIds, design, draft.documentName);
  }

  function reportTargetEligibility(
    invalidTargetIds: AuthoredDesignLayerIdentity[],
  ): void {
    setDialogState((current) => {
      if (current === null) {
        return current;
      }

      return {
        ...current,
        feedback:
          invalidTargetIds.length === 0
            ? null
            : "One or more selected targets are not eligible and visible for this format.",
      };
    });
  }

  function updateAcceptedTargetState(
    targetIds: AuthoredDesignLayerIdentity[],
    design: DesignCompositionSnapshot,
    pageTarget = false,
  ): void {
    const current = dialogState;
    if (current === null) {
      return;
    }

    const filename = updateGeneratedFilename(
      current.format,
      targetIds,
      design,
      current,
      pageTarget,
    );
    const dimensionsPending = pageTarget || (isRasterFormat(current.format) && targetIds.length > 0);
    setDialogState({
      ...current,
      targetIds: [...targetIds],
      pageTarget,
      dimensions: [],
      dimensionsPending,
      dimensionIssue: null,
      filename: filename.filename,
      feedback: filename.issue,
    });
    scheduleDimensionCalculation(
      design,
      targetIds,
      current.format,
      current.scale,
      current.context.documentId,
      pageTarget ? current.context.pageId : undefined,
    );
  }

  function handleTargetChange(
    proposedTargetIds: AuthoredDesignLayerIdentity[],
    pageTarget: boolean,
  ): void {
    if (dialogState === null) {
      return;
    }

    const draft = requireOpenDraft();
    if (draft.documentId !== dialogState.context.documentId) {
      throw new Error("The export target context no longer matches the open document.");
    }

    const eligibleTargetIds = proposedTargetIds.filter((layerId) =>
      isEligibleTarget(
        draft.currentDesign,
        dialogState.context.pageId,
        layerId,
        dialogState.format,
      ),
    );

    if (
      eligibleTargetIds.length !== proposedTargetIds.length ||
      (isRasterFormat(dialogState.format) && proposedTargetIds.length > 1)
    ) {
      reportTargetEligibility(
        proposedTargetIds.filter(
          (layerId) => !eligibleTargetIds.includes(layerId),
        ),
      );
      if (
        isRasterFormat(dialogState.format) &&
        proposedTargetIds.length > 1 &&
        eligibleTargetIds.length === proposedTargetIds.length
      ) {
        reportTargetEligibility(proposedTargetIds);
      }
      return;
    }

    const acceptedTargetIds = [...eligibleTargetIds];
    if (dialogState.format === "pdf") {
      acceptedTargetIds.sort(
        (leftId, rightId) =>
          requireLayer(draft.currentDesign, leftId).siblingOrder -
          requireLayer(draft.currentDesign, rightId).siblingOrder,
      );
    }

    updateAcceptedTargetState(acceptedTargetIds, draft.currentDesign, pageTarget);
  }

  function handleFormatChange(value: string): void {
    if (!isDesignExportFormat(value)) {
      throw new TypeError("The selected export format is not supported.");
    }
    if (dialogState === null) {
      return;
    }

    const format = value;
    const draft = requireOpenDraft();
    if (draft.documentId !== dialogState.context.documentId) {
      throw new Error("The export target context no longer matches the open document.");
    }

    const targetIds = recomputeTargetEligibility(format);
    const pageTarget = format !== "pdf" && (dialogState.pageTarget ||
      (dialogState.format === "pdf" && targetIds.length === 0 && dialogState.context.selectedLayerIds.length === 0));

    const invalidTargetIds = dialogState.targetIds.filter(
      (layerId) => !targetIds.includes(layerId),
    );
    const filename = updateGeneratedFilename(
      format,
      targetIds,
      draft.currentDesign,
      dialogState,
      pageTarget,
    );

    const dimensionsPending = pageTarget || (isRasterFormat(format) && targetIds.length > 0);
    setDialogState({
      ...dialogState,
      format,
      targetIds,
      pageTarget,
      dimensions: [],
      dimensionsPending,
      dimensionIssue: null,
      filename: filename.filename,
      feedback:
        filename.issue ??
        (invalidTargetIds.length > 0
          ? "Some targets are not eligible for the selected format."
          : null),
    });
    scheduleDimensionCalculation(
      draft.currentDesign,
      targetIds,
      format,
      dialogState.scale,
      dialogState.context.documentId,
      pageTarget ? dialogState.context.pageId : undefined,
    );

    if (invalidTargetIds.length > 0) {
      reportTargetEligibility(invalidTargetIds);
    }
  }

  function handleScaleChange(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0) {
      throw new TypeError("PNG export scale must be a finite positive number.");
    }
    if (dialogState === null) {
      return;
    }

    const draft = requireOpenDraft();
    if (draft.documentId !== dialogState.context.documentId) {
      throw new Error("The export target context no longer matches the open document.");
    }

    const dimensionsPending =
      isRasterFormat(dialogState.format) && (dialogState.pageTarget || dialogState.targetIds.length > 0);
    setDialogState({
      ...dialogState,
      scale,
      dimensions: [],
      dimensionsPending,
      dimensionIssue: null,
      feedback: null,
    });
    scheduleDimensionCalculation(
      draft.currentDesign,
      dialogState.targetIds,
      dialogState.format,
      scale,
      dialogState.context.documentId,
      dialogState.pageTarget ? dialogState.context.pageId : undefined,
    );
  }

  function handleFilenameChange(value: string): void {
    if (dialogState === null) {
      return;
    }

    setDialogState({
      ...dialogState,
      filename: normalizeFilename(value),
      filenameEdited: true,
      feedback: null,
    });
  }

  function renderTargetSummary(): ReactNode {
    if (dialogState?.pageTarget) {
      return <Typography>{exportPageName(requireOpenDraft().currentDesign, dialogState.context.pageId)} · Entire page</Typography>;
    }
    if (dialogState === null || dialogState.targetIds.length === 0) {
      return <Typography color="text.secondary">No export targets selected.</Typography>;
    }

    const draft = requireOpenDraft();
    const names = dialogState.targetIds.map(
      (layerId) => requireLayer(draft.currentDesign, layerId).name,
    );

    return (
      <Typography>
        {names.join(", ")}
        {dialogState.format === "pdf" && names.length > 1
          ? ` · ${names.length} pages`
          : ""}
      </Typography>
    );
  }

  function guardDuplicateSubmission(
    request: Omit<CapturedDesignExportRequest, "revisionId">,
  ): boolean {
    const key = JSON.stringify(request);
    return !pendingRequests.current.has(key);
  }

  function submitExport(
    request: Omit<CapturedDesignExportRequest, "revisionId">,
  ): Promise<AcceptedExportTransportResponse> {
    const key = JSON.stringify(request);
    const existing = pendingRequests.current.get(key);
    if (existing !== undefined) {
      return existing;
    }
    if (!guardDuplicateSubmission(request)) {
      throw new Error("This export capture is already being submitted.");
    }

    const pending = performExportSubmission(request);
    pendingRequests.current.set(key, pending);

    return pending.finally(() => {
      if (pendingRequests.current.get(key) === pending) {
        pendingRequests.current.delete(key);
      }
    });
  }

  async function performExportSubmission(
    request: Omit<CapturedDesignExportRequest, "revisionId">,
  ): Promise<AcceptedExportTransportResponse> {
    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no export request was sent.",
      );
    }

    const draft = requireOpenDraft();
    if (draft.documentId !== request.documentId) {
      throw new Error("The export request does not match the open document.");
    }
    if (dialogState === null || dialogState.context.documentId !== request.documentId) {
      throw new Error("The export dialog context is no longer active.");
    }

    const targetIds = request.targets.map((target) => target.layerId);
    const format = request.settings.format;
    if (request.pageId !== undefined &&
      (request.pageId !== dialogState.context.pageId || targetIds.length > 0 || format === "pdf")) {
      throw new Error("The requested page export is no longer available.");
    }
    if (request.pageId === undefined && targetIds.length === 0) {
      throw new Error("At least one eligible export target is required.");
    }

    const validTargets = targetIds.filter((layerId) =>
      isEligibleTarget(
        draft.currentDesign,
        dialogState.context.pageId,
        layerId,
        format,
      ),
    );
    if (validTargets.length !== targetIds.length) {
      throw new Error("The export request contains an ineligible or invisible target.");
    }
    if (request.pageId === undefined && isRasterFormat(format) && targetIds.length !== 1) {
      throw new Error("PNG export requires exactly one target.");
    }
    if (request.mimeType !== FORMAT_MIME_TYPES[format]) {
      throw new TypeError("The export MIME type does not match its selected format.");
    }
    if (isRasterFormat(request.settings.format)) {
      const unscaledDimensions = await measureOutputDimensions(draft.currentDesign, targetIds, request.pageId);
      const scale = "scale" in request.settings ? request.settings.scale : 1;
      const dimensions = unscaledDimensions.map((size) => rasterPixelDimensions(size, scale));
      if (!validatePixelLimit(dimensions)) {
        throw new RangeError(
          rasterExportBudgetMessage(),
        );
      }
    } else if (request.pageId !== undefined) {
      await measurePageExport(draft.currentDesign, request.pageId);
    }

    const capturedDesign = structuredClone(draft.currentDesign);
    const capturedDocumentId = draft.documentId;
    let revisionId = draft.acknowledgedRevisionId;

    if (draft.isDirty) {
      const savedRevisionId =
        await designDocumentInterface.saveDocument();
      if (savedRevisionId === null) {
        throw new Error("The design was not saved; export submission was stopped.");
      }
      revisionId = savedRevisionId;

      const reconciled = requireOpenDraft();
      if (
        reconciled.documentId !== capturedDocumentId ||
        reconciled.acknowledgedRevisionId !== savedRevisionId ||
        !equalValues(reconciled.acknowledgedDesign, capturedDesign)
      ) {
        throw new Error(
          "The saved revision was not reconciled to the captured export design.",
        );
      }
    }

    const capturedRequest: CapturedDesignExportRequest = {
      ...request,
      documentId: capturedDocumentId,
      revisionId,
    };

    const accepted = await submissionMutation.mutateAsync(capturedRequest);
    setDialogState(null);
    setFeedback(null);
    return accepted;
  }

  function selectReopenableExport(): ExportOperationStatusProjection | null {
    const candidate = getRetainedOperations()
      .reverse()
      .map((entry) => entry.operation.export_status)
      .find(
        (projection): projection is ExportOperationStatusProjection =>
          projection !== undefined && isReopenableStatus(projection),
      );

    return candidate ?? null;
  }

  function reopenExportStatus(
    operation: ExportOperationStatusProjection,
  ): void {
    const entry = requireRetainedOperation(operation.exportOperationId);
    if (entry.request !== operation.request) {
      throw new Error("The export status does not match its captured request.");
    }

    setOperationVisibility(operation.exportOperationId, true);
    observeExportStatus(operation.exportOperationId, entry.request);
  }

  function reopenAcceptedOperation(
    exportOperationId: ExportOperationIdentity,
  ): void {
    const entry = requireRetainedOperation(exportOperationId);
    setOperationVisibility(exportOperationId, true);
    observeExportStatus(exportOperationId, entry.request);
  }

  function dismissExportSurface(
    exportOperationId: ExportOperationIdentity,
  ): void {
    setOperationVisibility(exportOperationId, false);
  }

  async function reconcileArtifactResponse(
    exportOperationId: ExportOperationIdentity,
    response: Response,
  ): Promise<void> {
    if (response.status !== 200) {
      throw new Error(`Artifact download failed with HTTP ${response.status}.`);
    }

    const entry = requireRetainedOperation(exportOperationId);
    const projection = entry.operation.export_status;
    if (
      projection === undefined ||
      projection.exportOperationId !== exportOperationId ||
      projection.status !== "succeeded" ||
      !projection.artifactAvailable
    ) {
      throw new Error("The requested export has no matching successful artifact.");
    }

    if (
      response.headers.get("Content-Type") !== entry.request.mimeType ||
      response.headers.get("Content-Disposition") === null
    ) {
      throw new TypeError("The artifact response metadata does not match the captured export.");
    }

    await artifactDownloadAdapter.downloadSuccessfulResponse(
      response,
      entry.request.filename,
    );
  }

  async function downloadArtifact(
    exportOperationId: ExportOperationIdentity,
  ): Promise<void> {
    const entry = requireRetainedOperation(exportOperationId);
    const projection = entry.operation.export_status;

    if (
      projection === undefined ||
      projection.exportOperationId !== exportOperationId ||
      projection.status !== "succeeded" ||
      !projection.artifactAvailable
    ) {
      throw new Error("The export artifact is not available for download.");
    }
    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no artifact request was sent.",
      );
    }

    const response = await httpApiClient.request<Uint8Array>({
      method: "GET",
      path: EXPORT_ARTIFACT_PATH,
      pathParams: { export_operation_id: exportOperationId },
      binaryResponse: true,
    });

    if (response.status !== 200) {
      throw new Error(`Artifact download failed with HTTP ${response.status}.`);
    }
    if (!(response.body instanceof Uint8Array)) {
      throw new TypeError("The successful artifact response contains no binary data.");
    }

    const artifactBytes = new Uint8Array(response.body.byteLength);
    artifactBytes.set(response.body);
    const browserResponse = new Response(artifactBytes.buffer, {
      status: response.status,
      headers: response.headers,
    });
    await reconcileArtifactResponse(exportOperationId, browserResponse);
    setOperationFeedback(exportOperationId, null);
  }

  const reopenableStatus = getRetainedOperations()
    .reverse()
    .map((entry) => entry.operation.export_status)
    .find(
      (projection): projection is ExportOperationStatusProjection =>
        projection !== undefined && isReopenableStatus(projection),
    );

  const reopenableAcceptedEntries = getRetainedOperations().filter(
    (entry) =>
      !entry.visible &&
      entry.operation.export_status === undefined,
  );

  const eligibleTargetsForDialog =
    dialogState === null
      ? []
      : (() => {
          const draft = requireOpenDraft();
          return Object.values(draft.currentDesign.layers)
            .filter((layer) =>
              isEligibleTarget(
                draft.currentDesign,
                dialogState.context.pageId,
                layer.layerId,
                dialogState.format,
              ),
            )
            .sort((left, right) => left.siblingOrder - right.siblingOrder);
        })();

  const isConfirmEnabled =
    dialogState !== null &&
    !submissionMutation.isPending &&
    (dialogState.pageTarget || dialogState.targetIds.length > 0) &&
    dialogState.filename.trim() !== "" &&
    (!dialogState.pageTarget ||
      (!dialogState.dimensionsPending && dialogState.dimensionIssue === null && dialogState.dimensions.length === 1)) &&
    (!isRasterFormat(dialogState.format) ||
      ((dialogState.pageTarget || dialogState.targetIds.length === 1) &&
        !dialogState.dimensionsPending &&
        dialogState.dimensionIssue === null &&
        dialogState.dimensions.length === 1 &&
        validatePixelLimit(dialogState.dimensions)));

  void runtimeRevision;

  return (
    <>
      {!embedded && <Button
        onClick={() => {
          try {
            reassessComposition();
          } catch (error) {
            setFeedback(getFailureMessage(error));
          }
        }}
        sx={toolbarAndControlsStyles.controlButton}
      >
        Export
      </Button>}

      {reopenableStatus !== undefined && (
        <Button
          onClick={() => {
            try {
              const candidate = selectReopenableExport();
              if (candidate !== null) {
                reopenExportStatus(candidate);
              }
            } catch (error) {
              setFeedback(getFailureMessage(error));
            }
          }}
          sx={toolbarAndControlsStyles.controlButton}
        >
          Reopen export status
        </Button>
      )}

      {reopenableAcceptedEntries.map((entry) => (
        <Button
          key={entry.exportOperationId}
          onClick={() => reopenAcceptedOperation(entry.exportOperationId)}
          sx={toolbarAndControlsStyles.controlButton}
        >
          Reopen accepted export
        </Button>
      ))}

      {feedback !== null && <Alert severity="error">{feedback}</Alert>}

      {getRetainedOperations()
        .filter((entry) => entry.visible)
        .map((entry) => {
          const status =
            statusLedger.operations[entry.exportOperationId];

          return (
            <Paper
              key={entry.exportOperationId}
              variant="outlined"
              sx={{ p: 1.5, mb: 1, minWidth: 260 }}
            >
              <Stack spacing={1}>
                <Typography variant="subtitle2">
                  {entry.request.filename}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {status?.status ?? "accepted"}
                  {status?.progressPercent === undefined
                    ? ""
                    : ` · ${status.progressPercent}%`}
                </Typography>
                {status?.status === "running" && (
                  <LinearProgress
                    variant={
                      status.progressPercent === undefined
                        ? "indeterminate"
                        : "determinate"
                    }
                    value={status.progressPercent}
                  />
                )}
                {status?.status === "failed" && (
                  <Alert severity="error">
                    {status.terminalIssue?.message ?? "The export failed."}
                  </Alert>
                )}
                {entry.feedback !== null && (
                  <Alert severity="error">{entry.feedback}</Alert>
                )}
                {status?.status === "succeeded" &&
                  status.artifactAvailable && (
                    <Button
                      onClick={() => {
                        void downloadArtifact(entry.exportOperationId).catch(
                          (error: unknown) =>
                            setOperationFeedback(
                              entry.exportOperationId,
                              getFailureMessage(error),
                            ),
                        );
                      }}
                    >
                      Download
                    </Button>
                  )}
                <Button
                  onClick={() =>
                    dismissExportSurface(entry.exportOperationId)
                  }
                >
                  Dismiss
                </Button>
              </Stack>
            </Paper>
          );
        })}

      <ExportSurface
        embedded={embedded}
        open={dialogState !== null}
        onClose={closeExportDialog}
      >
        {!embedded && <DialogTitle sx={dialogStyles.title}>Export design</DialogTitle>}
        <DialogContent sx={{ ...dialogStyles.content, ...(embedded ? { px: 0, pt: 0 } : {}) }}>
          {dialogState !== null && (
            <Stack spacing={1.25}>
              {dialogState.feedback !== null && (
                <Alert severity="info">{dialogState.feedback}</Alert>
              )}
              <ExportPropertyRow label="Format" labelId="export-format-label">
                <Select
                  labelId="export-format-label"
                  variant="standard"
                  disableUnderline
                  value={dialogState.format}
                  onChange={(event) =>
                    handleFormatChange(String(event.target.value))
                  }
                >
                  <MenuItem value="png">PNG</MenuItem><MenuItem value="jpg">JPEG</MenuItem>
                  <MenuItem value="svg">SVG</MenuItem>
                  <MenuItem value="pdf">PDF</MenuItem>
                </Select>
              </ExportPropertyRow>

              <ExportPropertyRow label={isRasterFormat(dialogState.format) ? "Target" : "Targets"} labelId="export-targets-label">
                <Select<string | string[]>
                  labelId="export-targets-label"
                  variant="standard"
                  disableUnderline
                  displayEmpty
                  multiple={!isRasterFormat(dialogState.format)}
                  value={isRasterFormat(dialogState.format)
                    ? dialogState.pageTarget ? "page" : dialogState.targetIds.map((id) => `layer:${id}`)[0] ?? ""
                    : dialogState.pageTarget ? ["page"] : dialogState.targetIds.map((id) => `layer:${id}`)}
                  onChange={(event) => {
                    const values: unknown = typeof event.target.value === "string"
                      ? [event.target.value]
                      : event.target.value;
                    if (!Array.isArray(values)) {
                      throw new TypeError("Export target selection must be an array.");
                    }
                    const ids = values.flatMap((value: unknown) =>
                      typeof value === "string" && value.startsWith("layer:")
                        ? [value.slice("layer:".length) as AuthoredDesignLayerIdentity]
                        : [],
                    );
                    const choosePage = dialogState.format !== "pdf" &&
                      values.includes("page") && !dialogState.pageTarget;
                    handleTargetChange(choosePage ? [] : ids, choosePage);
                  }}
                  renderValue={() => dialogState.pageTarget ? "Entire page" : dialogState.targetIds.length === 0 ? "Choose an export target…" : dialogState.targetIds
                    .map((layerId) =>
                      requireLayer(
                        requireOpenDraft().currentDesign,
                        layerId,
                      ).name,
                    )
                    .join(", ")}
                >
                  {dialogState.format !== "pdf" && <MenuItem value="page">Entire page</MenuItem>}
                  {eligibleTargetsForDialog.map((layer) => (
                    <MenuItem key={layer.layerId} value={`layer:${layer.layerId}`}>
                      {layer.name}
                    </MenuItem>
                  ))}
                </Select>
              </ExportPropertyRow>

              <Box>{renderTargetSummary()}</Box>

              {isRasterFormat(dialogState.format) && (
                <>
                  <ExportPropertyRow label="Scale" labelId="export-scale-label">
                    <Select
                      labelId="export-scale-label"
                      variant="standard"
                      disableUnderline
                      value={dialogState.scale}
                      onChange={(event) =>
                        handleScaleChange(Number(event.target.value))
                      }
                    >
                      {[0.1, 0.25, 0.5].map(scale => <MenuItem key={scale} value={scale}>{scale}×</MenuItem>)}
                      {![0.1, 0.25, 0.5, 1, 2].includes(dialogState.scale) && <MenuItem value={dialogState.scale}>{Number(dialogState.scale.toPrecision(4))}×</MenuItem>}
                      <MenuItem value={1}>1×</MenuItem>
                      <MenuItem value={2}>2×</MenuItem>
                    </Select>
                    <Button size="small" disabled={dialogState.dimensionsPending || dialogState.dimensions.length === 0}
                      onClick={() => handleScaleChange(fittedRasterExportScale(dialogState.unscaledDimensions))}>Fit</Button>
                  </ExportPropertyRow>
                </>
              )}
              {dialogState.dimensionsPending && <LinearProgress />}
              {dialogState.dimensionIssue !== null && (
                <Alert severity="error">{dialogState.dimensionIssue}</Alert>
              )}
              {dialogState.dimensions.map((dimension, index) => (
                <Typography key={index} variant="body2">
                  {dimension.width} × {dimension.height} {isRasterFormat(dialogState.format) ? "px" : "design units"}
                  {isRasterFormat(dialogState.format) && !validatePixelLimit([dimension]) ? " · exceeds the raster export budget" : ""}
                </Typography>
              ))}

              <ExportPropertyRow label="Filename" labelId="export-filename-label">
              <CompactPropertyField
                inputProps={{ "aria-labelledby": "export-filename-label" }}
                sx={{ width: "100%" }}
                value={dialogState.filename}
                onChange={(event) =>
                  handleFilenameChange(event.target.value)
                }
              />
              </ExportPropertyRow>
              {!dialogState.pageTarget && dialogState.targetIds.length === 0 && <Typography color="text.secondary" variant="body2">
                Choose {isRasterFormat(dialogState.format) ? "one visible layer or frame" : dialogState.format === "pdf" ? "top-level frames" : "visible layers"} above to enable Export.
              </Typography>}
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ ...dialogStyles.actions, ...(embedded ? { px: 0, pb: 0 } : {}) }}>
          <Button
            onClick={closeExportDialog}
            disabled={submissionMutation.isPending}
          >
            Close
          </Button>
          <Button
            variant="contained"
            disabled={!isConfirmEnabled}
            onClick={() => {
              if (dialogState === null) {
                return;
              }

              const request: Omit<
                CapturedDesignExportRequest,
                "revisionId"
              > = {
                documentId: dialogState.context.documentId,
                targets: dialogState.targetIds.map((layerId) => ({
                  layerId,
                })),
                ...(dialogState.pageTarget ? { pageId: dialogState.context.pageId } : {}),
                settings: (
                  isRasterFormat(dialogState.format)
                    ? { format: dialogState.format, scale: dialogState.scale, ...(dialogState.preset ? { preset: dialogState.preset } : {}) }
                    : dialogState.format === "svg"
                      ? { format: "svg", ...(dialogState.preset ? { preset: dialogState.preset } : {}) }
                      : { format: "pdf", ...(dialogState.preset ? { preset: dialogState.preset } : {}) }
                ) satisfies ExportSettings,
                filename: applyFormatExtension(
                  dialogState.filename,
                  dialogState.format,
                ),
                mimeType: FORMAT_MIME_TYPES[dialogState.format],
              };

              void submitExport(request).catch((error: unknown) => {
                setFeedback(getFailureMessage(error));
                setDialogState((current) =>
                  current === null
                    ? current
                    : {
                        ...current,
                        feedback: getFailureMessage(error),
                      },
                );
              });
            }}
          >
            {submissionMutation.isPending ? "Submitting…" : "Export"}
          </Button>
        </DialogActions>
      </ExportSurface>
      {embedded && dialogState === null && <Box sx={{ display: "flex", justifyContent: "flex-end", pt: 1 }}>
        <Button onClick={closeExportDialog}>Close</Button>
      </Box>}

      {/*  Contextual activation captures the current document and editor selection without saving or changing editor context. */}
      {/*  Targets are checked for effective visibility and format-specific eligibility before acceptance. */}
      {/*  Format, MIME type, extension, and generated filename are reconciled locally. */}
      {/*  PNG dimensions and the per-axis pixel limit are evaluated before confirmation. */}
      {/*  Filenames remain literal request data and are normalized before capture. */}
      {/*  Existing save reconciliation supplies the revision before a fixed export request is submitted. */}
      {/*  Artifact access requires the matching successful terminal projection and stored-artifact availability. */}
      {/*  Dismissal hides only the contextual surface and retains operation state. */}
      {/*  Retained operation status can be reopened without reading later editor state. */}
      {/*  HTTP 202 is treated as acceptance; it does not mean rendering has completed. */}
      {/*  Only the operation-specific event consumer reconciles matching, increasing status events. */}
      {/*  The export surface retains the activation context rather than substituting subsequent editor selection. */}
      {/*  */}
    </>
  );
}
