import { FeedbackAlert as Alert } from "../../components/FeedbackAlert";
import React from "react";
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  TextField,
  Typography,
} from "@mui/material";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import type {
  CreateTemplateTransportRequest,
  PersonalTemplateCandidatesQueryResult,
  RenameTemplateTransportRequest,
  TemplateCandidateTransportRow,
} from "../../contracts/template-transport";
import type { RuntimeIssue } from "../../contracts/http";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
  AccountIdentity,
} from "../../models/design-primitives";
import type { PersonalTemplateIdentity } from "../../models/design-domain";
import type { OpenDesignDraftProjection, OwnerScopedTemplateCandidateProjection } from "../../models/runtime-projections";
import { FrontendRuntimeConfig } from "./frontend-runtime-config";
import { HttpApiClient } from "./http-api-client";
import type { DesignDocumentInterface } from "./design-document-interface";
import { DesignDocumentDraft } from "../../editor/design-document-draft";
import {
  TemplateOperation,
  type TemplateOperationContext,
} from "../../editor/templates/template-operation";
import { TemplateProjection } from "../../editor/templates/template-projection";

const TEMPLATE_QUERY_NAME = "personal_templates";

const TEMPLATE_COLLECTION_PATH = "/api/templates";
const TEMPLATE_CREATE_PATH = "/api/templates";
const TEMPLATE_RENAME_PATH = "/api/templates/:template_id";
const TEMPLATE_DELETE_PATH = "/api/templates/:template_id";

export type PersonalTemplateInterfaceContext =
  | {
      kind: "selection";
      selectedTemplateId?: PersonalTemplateIdentity;
    }
  | {
      kind: "save-template";
      documentId?: AuthoredDocumentIdentity;
      revisionId?: SavedRevisionIdentity;
    };

export interface PersonalTemplateInterfaceProps {
  authenticatedAccountId: AccountIdentity;
  designDocumentInterface: DesignDocumentInterface;
  templateProjection: TemplateProjection;
  sourceDocumentName: string;
  onTemplateSelected(
    templateId: PersonalTemplateIdentity,
  ): void;
  initialContext?: PersonalTemplateInterfaceContext | null;
  onClose?(): void;
}

interface TemplateOperationCommand {
  kind: "create";
  request: CreateTemplateTransportRequest;
}

interface TemplateRenameCommand {
  kind: "rename";
  templateId: PersonalTemplateIdentity;
  request: RenameTemplateTransportRequest;
}

interface TemplateDeleteCommand {
  kind: "delete";
  templateId: PersonalTemplateIdentity;
}

type PersonalTemplateCommand =
  | TemplateOperationCommand
  | TemplateRenameCommand
  | TemplateDeleteCommand;

interface TemplateQueryState {
  data?: PersonalTemplateCandidatesQueryResult;
  error: unknown;
  isFetching: boolean;
  isLoading: boolean;
  isSuccess: boolean;
  isError: boolean;
}

interface TemplateFeedback {
  kind: "success" | "error";
  message: string;
}

interface PersonalTemplateInterfaceState {
  context: PersonalTemplateInterfaceContext | null;
  operationContext: TemplateOperationContext | null;
  templateNameDraft: string;
  renameTarget: PersonalTemplateIdentity | null;
  renameNameDraft: string;
  pendingOperationKey: string | null;
  pendingWorkflow: "saving" | "creating" | null;
  feedback: TemplateFeedback | null;
  queryFeedback: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRuntimeIssue(value: unknown): RuntimeIssue | null {
  if (!isRecord(value)) {
    return null;
  }

  const candidate = isRecord(value["body"]) ? value["body"] : value;

  if (
    typeof candidate["code"] !== "string" ||
    typeof candidate["message"] !== "string" ||
    typeof candidate["correlationId"] !== "string"
  ) {
    return null;
  }

  return {
    code: candidate["code"],
    message: candidate["message"],
    correlationId: candidate["correlationId"],
  };
}

function errorMessage(value: unknown): string {
  const issue = readRuntimeIssue(value);

  if (issue !== null) {
    return issue.message;
  }

  if (value instanceof Error) {
    return value.message;
  }

  if (typeof value === "string") {
    return value;
  }

  throw value;
}

function parseTemplateCandidates(value: unknown): PersonalTemplateCandidatesQueryResult {
  if (!Array.isArray(value)) {
    throw new TypeError("The template collection response must be an array.");
  }

  return value.map((candidate: unknown): TemplateCandidateTransportRow => {
    if (
      !isRecord(candidate) ||
      typeof candidate["templateId"] !== "string" ||
      typeof candidate["name"] !== "string"
    ) {
      throw new TypeError(
        "A template candidate must contain a template identity and name.",
      );
    }

    return {
      templateId: candidate["templateId"] as PersonalTemplateIdentity,
      name: candidate["name"],
    };
  });
}

function getConfiguredApiBase(): string {
  const apiBase = FrontendRuntimeConfig.getFrontendHttpApiBase();

  if (apiBase === null) {
    throw new Error(
      "Frontend HTTP API configuration is missing or invalid; no request was sent.",
    );
  }

  return apiBase;
}

export async function retrievePersonalTemplateCandidates(
  httpApiClient: HttpApiClient = new HttpApiClient(),
): Promise<PersonalTemplateCandidatesQueryResult> {
  getConfiguredApiBase();

  const response = await httpApiClient.request<unknown>({
    method: "GET",
    path: TEMPLATE_COLLECTION_PATH,
  });

  if (response.status !== 200) {
    throw new Error(`Template retrieval returned HTTP ${response.status}.`);
  }

  return parseTemplateCandidates(response.body);
}

export function sortTemplateCandidates(
  candidates: TemplateCandidateTransportRow[],
): TemplateCandidateTransportRow[] {
  return [...candidates].sort(compareCandidates);
}

function compareCandidates(
  left: TemplateCandidateTransportRow,
  right: TemplateCandidateTransportRow,
): number {
  const leftName = left.name.toLowerCase();
  const rightName = right.name.toLowerCase();

  if (leftName < rightName) {
    return -1;
  }

  if (leftName > rightName) {
    return 1;
  }

  if (left.templateId < right.templateId) {
    return -1;
  }

  if (left.templateId > right.templateId) {
    return 1;
  }

  return 0;
}

function hasCandidate(
  candidates: TemplateCandidateTransportRow[],
  templateId: PersonalTemplateIdentity,
): boolean {
  return candidates.some((candidate) => candidate.templateId === templateId);
}

function selectAvailableTemplate(
  selectedTemplateId: PersonalTemplateIdentity | null,
  candidates: TemplateCandidateTransportRow[],
): PersonalTemplateIdentity | null {
  if (
    selectedTemplateId !== null &&
    hasCandidate(candidates, selectedTemplateId)
  ) {
    return selectedTemplateId;
  }

  return null;
}

function sameValue(left: unknown, right: unknown): boolean {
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
      left.every((value, index) => sameValue(value, right[index]))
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
        sameValue(leftRecord[key], rightRecord[key]),
    )
  );
}

function initialTemplateProjection(
  ownerAccountId: AccountIdentity,
): OwnerScopedTemplateCandidateProjection {
  return {
    ownerAccountId,
    state: "loading",
    stale: false,
    selectedTemplateId: null,
    templates: [],
  };
}

function assertProjectionOwner(
  projection: TemplateProjection,
  ownerAccountId: AccountIdentity,
): void {
  if (projection.getSnapshot().ownerAccountId !== ownerAccountId) {
    throw new TypeError(
      "The template projection must belong to the authenticated account.",
    );
  }
}

interface TemplateQueryRuntimeProps {
  ownerAccountId: AccountIdentity;
  enabled: boolean;
  projection: TemplateProjection;
  retrieveCandidates(): Promise<PersonalTemplateCandidatesQueryResult>;
  onQueryClient(client: QueryClient): void;
  onProjection(projection: OwnerScopedTemplateCandidateProjection): void;
  onQueryStateChange(
    query: TemplateQueryState,
    projection: OwnerScopedTemplateCandidateProjection,
  ): void;
  renderSurface(
    projection: OwnerScopedTemplateCandidateProjection,
    query: TemplateQueryState,
    retry: () => void,
  ): React.ReactNode;
}

export function usePersonalTemplateCandidatesQuery(
  ownerAccountId: AccountIdentity | undefined,
  enabled: boolean,
  retrieveCandidates: () => Promise<PersonalTemplateCandidatesQueryResult> =
    retrievePersonalTemplateCandidates,
) {
  return useQuery<PersonalTemplateCandidatesQueryResult, unknown>({
    queryKey: [TEMPLATE_QUERY_NAME, ownerAccountId],
    queryFn: () => {
      if (ownerAccountId === undefined) {
        throw new Error(
          "An authenticated account is required to retrieve personal templates; no request was sent.",
        );
      }

      return retrieveCandidates();
    },
    enabled: enabled && ownerAccountId !== undefined,
    retry: false,
  });
}

function TemplateQueryRuntime(
  props: TemplateQueryRuntimeProps,
): React.ReactElement {
  const queryClient = useQueryClient();
  const projection = props.projection.useProjection();
  const query = usePersonalTemplateCandidatesQuery(
    props.ownerAccountId,
    props.enabled,
    props.retrieveCandidates,
  );

  React.useEffect(() => {
    props.onQueryClient(queryClient);
  }, [props.onQueryClient, queryClient]);

  React.useEffect(() => {
    props.onQueryStateChange(
      {
        data: query.data,
        error: query.error,
        isFetching: query.isFetching,
        isLoading: query.isLoading,
        isSuccess: query.isSuccess,
        isError: query.isError,
      },
      projection,
    );
  }, [
    props,
    projection,
    query.data,
    query.error,
    query.isFetching,
    query.isLoading,
    query.isSuccess,
    query.isError,
  ]);

  props.onProjection(projection);

  const visibleProjection =
    query.isError &&
    projection.state === "available" &&
    !projection.stale
      ? { ...projection, stale: true }
      : projection;

  return (
    <>
      {props.renderSurface(
        visibleProjection,
        {
          data: query.data,
          error: query.error,
          isFetching: query.isFetching,
          isLoading: query.isLoading,
          isSuccess: query.isSuccess,
          isError: query.isError,
        },
        () => {
          void query.refetch();
        },
      )}
    </>
  );
}

export class PersonalTemplateInterface extends React.Component<
  PersonalTemplateInterfaceProps,
  PersonalTemplateInterfaceState
> {
  private readonly draft = new DesignDocumentDraft();
  private readonly httpApiClient = new HttpApiClient();
  private readonly templateOperationRef = React.createRef<TemplateOperation>();
  private templateProjection: TemplateProjection;
  private currentProjection: OwnerScopedTemplateCandidateProjection;
  private requestedSelectionId: PersonalTemplateIdentity | null = null;
  private queryClient: QueryClient | null = null;
  private pendingOperationKey: string | null = null;
  private pendingOperationPromise: Promise<void> | null = null;
  private creationPromise: Promise<void> | null = null;
  private unregisterTemplateCreationHandler: (() => void) | null = null;

  constructor(props: PersonalTemplateInterfaceProps) {
    super(props);

    assertProjectionOwner(
      props.templateProjection,
      props.authenticatedAccountId,
    );
    this.templateProjection = props.templateProjection;
    this.currentProjection = initialTemplateProjection(
      props.authenticatedAccountId,
    );
    const initialContext = props.initialContext ?? null;
    this.state = {
      context: initialContext,
      operationContext: null,
      templateNameDraft:
        initialContext?.kind === "save-template"
          ? props.sourceDocumentName
          : "",
      renameTarget: null,
      renameNameDraft: "",
      pendingOperationKey: null,
      pendingWorkflow: null,
      feedback: null,
      queryFeedback: null,
    };
  }

  componentDidMount(): void {
    this.registerTemplateCreationHandler();

    if (this.state.context?.kind === "selection") {
      this.synchronizeSelectionOperation(this.state.context);
    }
  }

  componentDidUpdate(
    previousProps: PersonalTemplateInterfaceProps,
  ): void {
    if (
      previousProps.designDocumentInterface !==
      this.props.designDocumentInterface
    ) {
      this.registerTemplateCreationHandler();
    }

    assertProjectionOwner(
      this.props.templateProjection,
      this.props.authenticatedAccountId,
    );

    if (
      previousProps.authenticatedAccountId !==
      this.props.authenticatedAccountId
    ) {
      this.templateProjection = this.props.templateProjection;
      this.currentProjection = initialTemplateProjection(
        this.props.authenticatedAccountId,
      );
      this.requestedSelectionId = null;
      this.queryClient = null;
      this.setState({
        context: null,
        operationContext: null,
        templateNameDraft: "",
        renameTarget: null,
        renameNameDraft: "",
        pendingOperationKey: null,
        pendingWorkflow: null,
        feedback: null,
        queryFeedback: null,
      });
      return;
    }

    if (previousProps.templateProjection !== this.props.templateProjection) {
      this.templateProjection = this.props.templateProjection;
      this.currentProjection = initialTemplateProjection(
        this.props.authenticatedAccountId,
      );
      this.requestedSelectionId = null;
    }

    if (
      previousProps.sourceDocumentName !== this.props.sourceDocumentName &&
      this.state.context?.kind === "save-template" &&
      this.state.templateNameDraft === previousProps.sourceDocumentName
    ) {
      this.setState({ templateNameDraft: this.props.sourceDocumentName });
    }
  }

  componentWillUnmount(): void {
    this.unregisterTemplateCreationHandler?.();
    this.unregisterTemplateCreationHandler = null;
  }

  private registerTemplateCreationHandler(): void {
    this.unregisterTemplateCreationHandler?.();
    this.unregisterTemplateCreationHandler =
      this.props.designDocumentInterface.registerPersonalTemplateCreationHandler(
        (request) => this.createTemplateFromCapturedRevision(request),
      );
  }

  private synchronizeSelectionOperation(
    context: Extract<PersonalTemplateInterfaceContext, { kind: "selection" }>,
  ): void {
    const operation = this.requireTemplateOperation();
    operation.beginTemplateSelection();

    if (
      context.selectedTemplateId !== undefined &&
      hasCandidate(this.currentProjection.templates, context.selectedTemplateId)
    ) {
      operation.selectTemplate(context.selectedTemplateId);
    }
  }

  private readonly handleTemplateOperationContextChange = (
    context: TemplateOperationContext | null,
  ): void => {
    this.setState({ operationContext: context });

    if (context === null || context.kind !== "select") {
      return;
    }

    if (context.templateId === null) {
      if (this.state.context?.kind !== "selection") {
        this.setState({ context: { kind: "selection" }, feedback: null });
      }
      return;
    }

    if (!hasCandidate(this.currentProjection.templates, context.templateId)) {
      return;
    }

    this.templateProjection.selectTemplate(context.templateId);
    this.requestedSelectionId = context.templateId;
    this.setState({
      context: { kind: "selection", selectedTemplateId: context.templateId },
      feedback: null,
    });
    this.props.onTemplateSelected(context.templateId);
  }

  private readonly queryKey = (): readonly [
    string,
    AccountIdentity,
  ] => [TEMPLATE_QUERY_NAME, this.props.authenticatedAccountId];

  private readonly setQueryClient = (client: QueryClient): void => {
    this.queryClient = client;
  };

  private readonly setCurrentProjection = (
    projection: OwnerScopedTemplateCandidateProjection,
  ): void => {
    this.currentProjection = projection;
  };

  private setFeedback(
    kind: TemplateFeedback["kind"],
    message: string,
  ): void {
    if (
      this.state.feedback?.kind === kind &&
      this.state.feedback.message === message
    ) {
      return;
    }

    this.setState({ feedback: { kind, message } });
  }

  private setQueryFeedback(message: string | null): void {
    if (this.state.queryFeedback === message) {
      return;
    }

    this.setState({ queryFeedback: message });
  }

  private configuredApiBase(): string {
    return getConfiguredApiBase();
  }

  // Both template surfaces use this owner-scoped operation; the server remains authoritative for candidate membership.
  readonly retrieveCandidates = (): Promise<PersonalTemplateCandidatesQueryResult> =>
    retrievePersonalTemplateCandidates(this.httpApiClient);

  // Project query results without treating selection or cache membership as authorization.
  reconcileTemplateCandidates(
    query: {
      data?: PersonalTemplateCandidatesQueryResult;
      error?: RuntimeIssue;
      isFetching: boolean;
      isLoading: boolean;
    },
    current: OwnerScopedTemplateCandidateProjection,
    ownerAccountId: AccountIdentity,
  ): OwnerScopedTemplateCandidateProjection {
    const previousBelongsToOwner =
      current.ownerAccountId === ownerAccountId;
    const hasPreviousCandidates =
      previousBelongsToOwner && current.state === "available";

    if (query.error !== undefined) {
      if (!hasPreviousCandidates) {
        return {
          ownerAccountId,
          state: "unavailable",
          stale: false,
          selectedTemplateId: null,
          templates: [],
          issue: query.error,
        };
      }

      const templates = current.templates;
      return {
        ownerAccountId,
        state: "available",
        stale: true,
        selectedTemplateId: selectAvailableTemplate(
          current.selectedTemplateId,
          templates,
        ),
        templates,
        issue: query.error,
      };
    }

    if (query.data !== undefined) {
      const templates = sortTemplateCandidates(
        query.data.map((candidate) => ({
          templateId: candidate.templateId,
          name: candidate.name,
        })),
      );

      return {
        ownerAccountId,
        state: "available",
        stale: false,
        selectedTemplateId: selectAvailableTemplate(
          current.selectedTemplateId,
          templates,
        ),
        templates,
      };
    }

    if (query.isLoading || query.isFetching) {
      if (hasPreviousCandidates) {
        return {
          ownerAccountId,
          state: "available",
          stale: current.stale,
          selectedTemplateId: selectAvailableTemplate(
            current.selectedTemplateId,
            current.templates,
          ),
          templates: current.templates,
          ...(current.issue === undefined ? {} : { issue: current.issue }),
        };
      }

      return {
        ownerAccountId,
        state: "loading",
        stale: false,
        selectedTemplateId: null,
        templates: [],
      };
    }

    if (hasPreviousCandidates) {
      return {
        ownerAccountId,
        state: "available",
        stale: current.stale,
        selectedTemplateId: selectAvailableTemplate(
          current.selectedTemplateId,
          current.templates,
        ),
        templates: current.templates,
        ...(current.issue === undefined ? {} : { issue: current.issue }),
      };
    }

    return {
      ownerAccountId,
      state: "unavailable",
      stale: false,
      selectedTemplateId: null,
      templates: [],
    };
  }

  // The same projection rules serve the From-template surface and its retry state.
  projectTemplateQueryState(
    query: {
      data?: PersonalTemplateCandidatesQueryResult;
      error?: RuntimeIssue;
      isFetching: boolean;
      isLoading: boolean;
    },
    previous: OwnerScopedTemplateCandidateProjection,
    ownerAccountId: AccountIdentity,
  ): OwnerScopedTemplateCandidateProjection {
    return this.reconcileTemplateCandidates(
      query,
      previous,
      ownerAccountId,
    );
  }

  private readonly reconcileQueryState = (
    query: TemplateQueryState,
    current: OwnerScopedTemplateCandidateProjection,
  ): void => {
    const issue = readRuntimeIssue(query.error);
    const queryErrorMessage = query.isError
      ? errorMessage(query.error)
      : null;

    this.setQueryFeedback(queryErrorMessage);

    if (query.isError) {
      this.templateProjection.reconcileCandidates({
        data: undefined,
        error: issue,
        isFetching: query.isFetching,
        isSuccess: false,
      });
      return;
    }

    const projected = this.projectTemplateQueryState(
      {
        ...(query.data === undefined ? {} : { data: query.data }),
        isFetching: query.isFetching,
        isLoading: query.isLoading,
      },
      current,
      this.props.authenticatedAccountId,
    );

    this.templateProjection.reconcileCandidates({
      data: query.data === undefined ? undefined : projected.templates,
      error: null,
      isFetching: query.isFetching,
      isSuccess: query.isSuccess && query.data !== undefined,
    });

    if (query.isSuccess && query.data !== undefined) {
      const requestedSelectionId = this.requestedSelectionId;

      if (requestedSelectionId !== null) {
        if (hasCandidate(projected.templates, requestedSelectionId)) {
          this.templateProjection.selectTemplate(requestedSelectionId);
        } else {
          this.templateProjection.selectTemplate(null);
          this.requestedSelectionId = null;
        }
      }
    }
  };

  // Selection eligibility is independent of save-template eligibility and does not require a preselected candidate.
  reassessComposition(context: {
    kind: "selection";
    selectedTemplateId?: PersonalTemplateIdentity;
  }): void;
  reassessComposition(context: {
    kind: "save-template";
    documentId?: AuthoredDocumentIdentity;
    revisionId?: SavedRevisionIdentity;
  }): void;
  reassessComposition(
    context: PersonalTemplateInterfaceContext,
  ): void {
    if (context.kind === "selection") {
      if (context.selectedTemplateId !== undefined) {
        this.requestedSelectionId = context.selectedTemplateId;
      }

      this.setState({
        context:
          context.selectedTemplateId === undefined
            ? { kind: "selection" }
            : {
                kind: "selection",
                selectedTemplateId: context.selectedTemplateId,
              },
        feedback: null,
      });
      this.synchronizeSelectionOperation(context);
      return;
    }

    const current = this.requireOpenDraft();

    if (
      context.documentId !== undefined &&
      context.documentId !== current.documentId
    ) {
      throw new Error(
        "Template creation requires the currently open source document.",
      );
    }

    this.setState({
      context: {
        kind: "save-template",
        documentId: context.documentId ?? current.documentId,
        revisionId:
          context.revisionId ?? current.acknowledgedRevisionId,
      },
      templateNameDraft: this.props.sourceDocumentName,
      renameTarget: null,
      renameNameDraft: "",
      feedback: null,
    });
    this.requireTemplateOperation().clearOperation();
  }

  // Only an explicit choice of a currently returned candidate changes selection.
  selectTemplate(templateId: PersonalTemplateIdentity): void {
    if (!hasCandidate(this.currentProjection.templates, templateId)) {
      return;
    }

    const operation = this.requireTemplateOperation();
    operation.beginTemplateSelection();
    operation.selectTemplate(templateId);
  }

  // Capture the name and source design, then use the acknowledged revision only.
  createTemplateFromSavedRevision(): Promise<void> {
    if (this.creationPromise !== null) {
      return this.creationPromise;
    }

    const operation = this.performTemplateCreation();
    this.creationPromise = operation;

    void operation.then(
      () => {
        if (this.creationPromise === operation) {
          this.creationPromise = null;
        }
      },
      () => {
        if (this.creationPromise === operation) {
          this.creationPromise = null;
        }
      },
    );

    return operation;
  }

  createTemplateFromCapturedRevision(
    request: CreateTemplateTransportRequest,
  ): Promise<void> {
    const capturedRequest = { ...request };

    if (capturedRequest.name.trim() === "") {
      const error = new Error("A template name is required.");
      this.setFeedback("error", error.message);
      return Promise.reject(error);
    }

    this.requireTemplateOperation().beginTemplateCreation(
      capturedRequest.sourceDocumentId,
      capturedRequest.revisionId,
      capturedRequest.name,
    );

    return this.templateOperation({
      kind: "create",
      request: capturedRequest,
    });
  }

  private async performTemplateCreation(): Promise<void> {
    const context = this.state.context;

    if (context === null || context.kind !== "save-template") {
      throw new Error(
        "Template creation requires an open Save template dialog.",
      );
    }

    if (this.state.pendingWorkflow !== null) {
      throw new Error("A template creation is already pending.");
    }

    const captured = this.requireOpenDraft();

    if (
      context.documentId !== undefined &&
      captured.documentId !== context.documentId
    ) {
      throw new Error(
        "Template creation requires the currently open source document.",
      );
    }

    const name = this.state.templateNameDraft;

    if (name.trim() === "") {
      this.setFeedback("error", "A template name is required.");
      return;
    }

    const submittedSnapshot = structuredClone(captured.currentDesign);
    const documentId = captured.documentId;
    const needsSave = captured.isDirty;

    this.setState({
      pendingWorkflow: needsSave ? "saving" : "creating",
      feedback: null,
    });

    try {
      let revisionId = captured.acknowledgedRevisionId;

      if (needsSave) {
        const savedRevisionId =
          await this.props.designDocumentInterface.saveDocument();

        if (savedRevisionId === null) {
          throw new Error(
            "The source document must be saved successfully before creating a template.",
          );
        }

        const reconciled = this.requireOpenDraft();

        if (
          reconciled.documentId !== documentId ||
          reconciled.acknowledgedRevisionId !== savedRevisionId ||
          !sameValue(reconciled.acknowledgedDesign, submittedSnapshot)
        ) {
          throw new Error(
            "The source document was not reconciled to the captured design revision.",
          );
        }

        revisionId = savedRevisionId;
      }

      const request: CreateTemplateTransportRequest = {
        sourceDocumentId: documentId,
        revisionId,
        name,
      };

      this.setState({ pendingWorkflow: "creating" });
      await this.createTemplateFromCapturedRevision(request);
    } catch (error) {
      this.setFeedback("error", errorMessage(error));
      throw error;
    } finally {
      this.setState({ pendingWorkflow: null });
    }
  }

  // Opening the dialog proposes the source document name without saving or creating.
  openSaveTemplateDialog(): void {
    const current = this.requireOpenDraft();

    this.reassessComposition({
      kind: "save-template",
      documentId: current.documentId,
      revisionId: current.acknowledgedRevisionId,
    });
  }

  // Update only the local Save-template name draft.
  updateTemplateNameDraft(value: string): void {
    this.setState({ templateNameDraft: value });
  }

  // Cancel closes the dialog and discards only its local name draft.
  closeSaveTemplateDialog(): void {
    if (
      this.state.context === null ||
      this.state.context.kind !== "save-template"
    ) {
      return;
    }

    this.setState({
      context: null,
      templateNameDraft: "",
      feedback: null,
    });
    this.requireTemplateOperation().clearOperation();
    this.props.onClose?.();
  }

  // Rename begins in the selected candidate context without changing the saved name.
  beginTemplateRename(templateId: PersonalTemplateIdentity): void {
    const candidate = this.currentProjection.templates.find(
      (template) => template.templateId === templateId,
    );

    if (candidate === undefined) {
      return;
    }

    this.requireTemplateOperation().beginTemplateRename(
      templateId,
      candidate.name,
    );

    this.setState({
      renameTarget: templateId,
      renameNameDraft: candidate.name,
      feedback: null,
    });
  }

  // Replacement-name edits remain local until confirmed.
  updateTemplateRenameDraft(value: string): void {
    this.setState({ renameNameDraft: value });
  }

  // The request body contains only the declared replacement name.
  renameTemplate(
    templateId: PersonalTemplateIdentity,
    name: string,
  ): Promise<void> {
    const request: RenameTemplateTransportRequest = { name };
    return this.templateOperation({
      kind: "rename",
      templateId,
      request,
    });
  }

  // Deletion is submitted directly and never removes a candidate optimistically.
  deleteTemplate(templateId: PersonalTemplateIdentity): Promise<void> {
    return this.templateOperation({
      kind: "delete",
      templateId,
    });
  }

  // Internal command kinds route to the declared HTTP contracts and are not serialized.
  templateOperation(
    command: {
      kind: "create";
      request: CreateTemplateTransportRequest;
    },
  ): Promise<void>;
  templateOperation(
    command: {
      kind: "rename";
      templateId: PersonalTemplateIdentity;
      request: RenameTemplateTransportRequest;
    },
  ): Promise<void>;
  templateOperation(
    command: {
      kind: "delete";
      templateId: PersonalTemplateIdentity;
    },
  ): Promise<void>;
  templateOperation(command: PersonalTemplateCommand): Promise<void> {
    const capturedCommand = this.captureCommand(command);
    const key = JSON.stringify(capturedCommand);

    if (this.pendingOperationPromise !== null) {
      if (this.pendingOperationKey === key) {
        return this.pendingOperationPromise;
      }

      return Promise.reject(
        new Error("A template operation is already pending."),
      );
    }

    this.pendingOperationKey = key;
    this.setState({
      pendingOperationKey: key,
      feedback: null,
    });

    const operation = this.performTemplateOperation(
      capturedCommand,
      key,
    );
    this.pendingOperationPromise = operation;
    return operation;
  }

  private captureCommand(
    command: PersonalTemplateCommand,
  ): PersonalTemplateCommand {
    switch (command.kind) {
      case "create":
        return {
          kind: "create",
          request: { ...command.request },
        };
      case "rename":
        return {
          kind: "rename",
          templateId: command.templateId,
          request: { ...command.request },
        };
      case "delete":
        return {
          kind: "delete",
          templateId: command.templateId,
        };
    }
  }

  private async performTemplateOperation(
    command: PersonalTemplateCommand,
    key: string,
  ): Promise<void> {
    try {
      this.configuredApiBase();

      switch (command.kind) {
        case "create": {
          const response =
            await this.httpApiClient.request<void, CreateTemplateTransportRequest>(
              {
                method: "POST",
                path: TEMPLATE_CREATE_PATH,
                body: command.request,
              },
            );

          await this.handleTemplateOperationResponse(
            command,
            response.body,
          );
          break;
        }

        case "rename": {
          const response =
            await this.httpApiClient.request<void, RenameTemplateTransportRequest>(
              {
                method: "PATCH",
                path: TEMPLATE_RENAME_PATH,
                pathParams: { template_id: command.templateId },
                body: command.request,
              },
            );

          await this.handleTemplateOperationResponse(
            command,
            response.body,
          );
          break;
        }

        case "delete": {
          const response = await this.httpApiClient.request<void>({
            method: "DELETE",
            path: TEMPLATE_DELETE_PATH,
            pathParams: { template_id: command.templateId },
          });

          await this.handleTemplateOperationResponse(
            command,
            response.body,
          );
          break;
        }
      }
    } catch (error) {
      const issue = readRuntimeIssue(error);

      if (issue !== null) {
        this.handleTemplateOperationError(command, issue);
      } else {
        this.setFeedback("error", errorMessage(error));
      }

      throw error;
    } finally {
      if (this.pendingOperationKey === key) {
        this.pendingOperationKey = null;
        this.pendingOperationPromise = null;
        this.setState({ pendingOperationKey: null });
      }
    }
  }

  // A successful void response is associated with its captured command; only its owner query is refreshed.
  handleTemplateOperationResponse(
    command: {
      kind: "create";
      request: CreateTemplateTransportRequest;
    },
    response: void,
  ): Promise<void>;
  handleTemplateOperationResponse(
    command: {
      kind: "rename";
      templateId: PersonalTemplateIdentity;
      request: RenameTemplateTransportRequest;
    },
    response: void,
  ): Promise<void>;
  handleTemplateOperationResponse(
    command: {
      kind: "delete";
      templateId: PersonalTemplateIdentity;
    },
    response: void,
  ): Promise<void>;
  async handleTemplateOperationResponse(
    command: PersonalTemplateCommand,
    response: void,
  ): Promise<void> {
    if (response !== undefined) {
      throw new TypeError("Template operations must return an empty response.");
    }

    const successMessage =
      command.kind === "create"
        ? "Template created."
        : command.kind === "rename"
          ? "Template renamed."
          : "Template deleted.";

    if (command.kind === "create") {
      this.setState({
        context: null,
        templateNameDraft: "",
        feedback: { kind: "success", message: successMessage },
      });
    } else if (command.kind === "rename") {
      this.setState({
        renameTarget: null,
        renameNameDraft: "",
        feedback: { kind: "success", message: successMessage },
      });
    } else {
      this.setFeedback("success", successMessage);
    }

    if (command.kind === "create") {
      this.requireTemplateOperation().clearOperation();
    } else if (command.kind === "rename") {
      this.synchronizeSelectionOperation({
        kind: "selection",
        selectedTemplateId: command.templateId,
      });
    }

    try {
      await this.refreshTemplateCandidates();
    } catch (error) {
      this.setFeedback(
        "error",
        `${successMessage} Candidate refresh failed: ${errorMessage(error)}`,
      );
    }
  }

  // Failures keep the current authorized candidates and submitted form values.
  handleTemplateOperationError(
    command: {
      kind: "create";
      request: CreateTemplateTransportRequest;
    },
    error: RuntimeIssue,
  ): void;
  handleTemplateOperationError(
    command: {
      kind: "rename";
      templateId: PersonalTemplateIdentity;
      request: RenameTemplateTransportRequest;
    },
    error: RuntimeIssue,
  ): void;
  handleTemplateOperationError(
    command: {
      kind: "delete";
      templateId: PersonalTemplateIdentity;
    },
    error: RuntimeIssue,
  ): void;
  handleTemplateOperationError(
    command: PersonalTemplateCommand,
    error: RuntimeIssue,
  ): void;
  handleTemplateOperationError(
    _command: PersonalTemplateCommand,
    error: RuntimeIssue,
  ): void {
    this.setFeedback("error", error.message);
  }

  private async refreshTemplateCandidates(): Promise<void> {
    if (this.queryClient === null) {
      throw new Error(
        "The template query client is unavailable outside its configured React provider.",
      );
    }

    await this.queryClient.fetchQuery({
      queryKey: this.queryKey(),
      queryFn: () => this.retrieveCandidates(),
      staleTime: 0,
    });
  }

  private requireOpenDraft(): OpenDesignDraftProjection {
    const projection = this.draft.getOpenDesignDraftProjection();

    if (projection === null) {
      throw new Error("There is no open source document for this template.");
    }

    return projection;
  }

  private requireTemplateOperation(): TemplateOperation {
    const operation = this.templateOperationRef.current;

    if (operation === null) {
      throw new Error(
        "The template-selection operation is not mounted.",
      );
    }

    return operation;
  }

  private readonly runFromUi = (operation: Promise<void>): void => {
    void operation.catch((error: unknown) => {
      this.setFeedback("error", errorMessage(error));
    });
  };

  private cancelTemplateRename = (): void => {
    this.setState({
      renameTarget: null,
      renameNameDraft: "",
    });
    this.synchronizeSelectionOperation(
      this.state.context?.kind === "selection"
        ? this.state.context
        : { kind: "selection" },
    );
  };

  private closeSelectionSurface = (): void => {
    this.setState({
      context: null,
      feedback: null,
    });
    this.requireTemplateOperation().clearOperation();
    this.props.onClose?.();
  };

  private renderSurface(
    projection: OwnerScopedTemplateCandidateProjection,
    query: TemplateQueryState,
    retry: () => void,
  ): React.ReactNode {
    const context = this.state.context;

    if (context === null) {
      return this.state.feedback === null ? null : (
        <Alert severity={this.state.feedback.kind}>
          {this.state.feedback.message}
        </Alert>
      );
    }

    if (context.kind === "save-template") {
      const pending =
        this.state.pendingWorkflow !== null ||
        this.state.pendingOperationKey !== null;

      return (
        <Dialog
          open
          fullWidth
          maxWidth="xs"
          onClose={pending ? undefined : this.closeSaveTemplateDialog}
          aria-labelledby="save-template-dialog-title"
        >
          <DialogTitle id="save-template-dialog-title">
            Save template
          </DialogTitle>
          <DialogContent>
            <TextField
              autoFocus
              fullWidth
              required
              label="Template name"
              value={this.state.templateNameDraft}
              onChange={(event) =>
                this.updateTemplateNameDraft(event.currentTarget.value)
              }
              inputProps={{ "aria-label": "Template name" }}
              sx={{ mt: 1 }}
            />
            {this.state.feedback !== null && (
              <Alert
                severity={this.state.feedback.kind}
                sx={{ mt: 2 }}
              >
                {this.state.feedback.message}
              </Alert>
            )}
          </DialogContent>
          <DialogActions>
            <Button
              onClick={this.closeSaveTemplateDialog}
              disabled={pending}
              aria-label="Cancel saving template"
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={() =>
                this.runFromUi(this.createTemplateFromSavedRevision())
              }
              disabled={
                pending || this.state.templateNameDraft.trim() === ""
              }
              aria-label="Save template"
            >
              {pending ? (
                <CircularProgress size={16} aria-label="Saving template" />
              ) : (
                "Save"
              )}
            </Button>
          </DialogActions>
        </Dialog>
      );
    }

    const queryMessage = query.isError
      ? errorMessage(query.error)
      : this.state.queryFeedback;

    return (
      <Dialog
        open
        fullWidth
        maxWidth="sm"
        onClose={this.closeSelectionSurface}
        aria-labelledby="template-selection-dialog-title"
      >
        <DialogTitle id="template-selection-dialog-title">
          Choose a template
        </DialogTitle>
        <DialogContent>
          {queryMessage !== null && queryMessage !== undefined && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {projection.stale
                ? `Showing the last available templates. ${queryMessage}`
                : queryMessage}
            </Alert>
          )}
          {projection.state === "loading" && (
            <Box
              sx={{
                display: "flex",
                justifyContent: "center",
                py: 3,
              }}
            >
              <CircularProgress aria-label="Loading templates" />
            </Box>
          )}
          {projection.state === "unavailable" && (
            <Typography role="status">
              Templates are unavailable.
            </Typography>
          )}
          {projection.state === "available" &&
            projection.templates.length === 0 && (
              <Typography role="status">
                No templates are available.
              </Typography>
            )}
          {projection.state === "available" &&
            projection.templates.length > 0 && (
              <List>
                {projection.templates.map((candidate) => {
                  const isRenaming =
                    this.state.renameTarget === candidate.templateId;
                  const pending =
                    this.state.pendingOperationKey !== null;

                  return (
                    <ListItem
                      key={candidate.templateId}
                      disableGutters
                      secondaryAction={
                        <Box sx={{ display: "flex", gap: 1 }}>
                          {isRenaming ? (
                            <>
                              <Button
                                onClick={() =>
                                  this.runFromUi(
                                    this.renameTemplate(
                                      candidate.templateId,
                                      this.state.renameNameDraft,
                                    ),
                                  )
                                }
                                disabled={
                                  pending ||
                                  this.state.renameNameDraft.trim() === ""
                                }
                                aria-label={`Confirm rename for ${candidate.name}`}
                              >
                                Save
                              </Button>
                              <Button
                                onClick={this.cancelTemplateRename}
                                disabled={pending}
                                aria-label={`Cancel rename for ${candidate.name}`}
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                onClick={() =>
                                  this.selectTemplate(candidate.templateId)
                                }
                                aria-pressed={
                                  projection.selectedTemplateId ===
                                  candidate.templateId
                                }
                                aria-label={`Select ${candidate.name}`}
                              >
                                {projection.selectedTemplateId ===
                                candidate.templateId
                                  ? "Selected"
                                  : "Select"}
                              </Button>
                              <Button
                                onClick={() =>
                                  this.beginTemplateRename(
                                    candidate.templateId,
                                  )
                                }
                                disabled={pending}
                                aria-label={`Rename ${candidate.name}`}
                              >
                                Rename
                              </Button>
                              <Button
                                color="error"
                                onClick={() =>
                                  this.runFromUi(
                                    this.deleteTemplate(
                                      candidate.templateId,
                                    ),
                                  )
                                }
                                disabled={pending}
                                aria-label={`Delete ${candidate.name}`}
                              >
                                Delete
                              </Button>
                            </>
                          )}
                        </Box>
                      }
                    >
                      {isRenaming ? (
                        <TextField
                          fullWidth
                          size="small"
                          label="Replacement template name"
                          value={this.state.renameNameDraft}
                          onChange={(event) =>
                            this.updateTemplateRenameDraft(
                              event.currentTarget.value,
                            )
                          }
                          inputProps={{
                            "aria-label": `Replacement name for ${candidate.name}`,
                          }}
                        />
                      ) : (
                        <ListItemText primary={candidate.name} />
                      )}
                    </ListItem>
                  );
                })}
              </List>
            )}
          {this.state.feedback !== null && (
            <Alert severity={this.state.feedback.kind} sx={{ mt: 2 }}>
              {this.state.feedback.message}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={retry}
            disabled={query.isFetching}
            aria-label="Retry loading templates"
          >
            {query.isFetching ? "Loading…" : "Retry"}
          </Button>
          <Button
            onClick={this.closeSelectionSurface}
            aria-label="Close template selection"
          >
            Close
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  render(): React.ReactNode {
    const selectionActive =
      this.state.context?.kind === "selection" &&
      (this.state.operationContext?.kind === "select" ||
        this.state.operationContext?.kind === "rename");

    return (
      <>
        <TemplateOperation
          ref={this.templateOperationRef}
          onContextChange={this.handleTemplateOperationContextChange}
        />
        <TemplateQueryRuntime
          key={this.props.authenticatedAccountId}
          ownerAccountId={this.props.authenticatedAccountId}
          enabled={selectionActive}
          projection={this.templateProjection}
          retrieveCandidates={this.retrieveCandidates}
          onQueryClient={this.setQueryClient}
          onProjection={this.setCurrentProjection}
          onQueryStateChange={this.reconcileQueryState}
          renderSurface={(projection, query, retry) =>
            this.renderSurface(projection, query, retry)
          }
        />
      </>
    );
  }
}

// 
// : TemplateProjection requires RuntimeIssue for query errors; unstructured transport failures remain represented by the query's local error state and do not fabricate issue fields.
