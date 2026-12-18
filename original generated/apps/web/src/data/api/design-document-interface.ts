import type { BlockerFunction } from "react-router-dom";

type RouterBlockerTransition = Parameters<BlockerFunction>[0];

import type { PostApiDocuments } from "../../contracts/api-routes";
import type {
  DocumentSaveOperationState,
  DeferredSaveDependentActionState,
  SaveDependentActionIntent,
} from "../../contracts/operation-state";
import type {
  CreateDocumentTransportRequest,
  ImportedDocumentTransportResponse,
} from "../../contracts/document-transport";
import type {
  CreatedDocumentTransportResponse,
  DocumentLibraryTransportRow,
  SaveDesignTransportResponse,
} from "../../contracts/document-transport";
import type { CreateTemplateTransportRequest } from "../../contracts/template-transport";
import type { RuntimeIssue } from "../../contracts/http";
import type { IDocumentMutationControl } from "../../contracts/concurrency";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../../models/design-primitives";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { OpenDesignDraftProjection } from "../../models/runtime-projections";

import { DocumentMutationControl } from "../mutations/document-mutation-control";
import { PersonalDocumentLibraryInterface } from "../queries/personal-document-library-interface";
import { FrontendRuntimeConfig } from "./frontend-runtime-config";
import { HttpApiClient } from "./http-api-client";
import { PortablePackageInterface } from "./portable-package-interface";
import { SavedDesignRevisionInterface } from "./saved-design-revision-interface";
import type { OpenDocumentIntent } from "./saved-design-revision-interface";
import type { SavedRevisionReloadIntent } from "./saved-design-revision-interface";
import { submitCapturedExport } from "../../editor/export/ExportJobInterface";
import { DesignDocumentDraft } from "../../editor/design-document-draft";
import { EditorContinuity } from "../../editor/editor-continuity";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";

const CREATE_DOCUMENT_PATH: PostApiDocuments["path"] = "/api/documents";

interface DesignDocumentInterfaceSnapshot {
  saveOperation: DocumentSaveOperationState;
  deferredAction: DeferredSaveDependentActionState | null;
  feedback: string | null;
  isCreating: boolean;
  navigationConfirmationOpen: boolean;
  reloadConfirmationOpen: boolean;
}

export interface DesignDocumentHostActions {
  refreshDocumentCollection(): Promise<DocumentLibraryTransportRow[]>;
  selectWorkspace(workspace: "Documents" | "Design editor"): void;
}

export interface NavigationBlockerActions {
  proceed(): void;
  reset(): void;
}

interface StructuredHttpFailure {
  status: number;
  issue: RuntimeIssue;
}

type NavigationTarget = "library" | "router-transition" | null;

let registeredHostActions: DesignDocumentHostActions | null = null;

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

function readStructuredHttpFailure(value: unknown): StructuredHttpFailure | null {
  if (!isRecord(value)) {
    return null;
  }

  const status = value["status"];
  const body = value["body"];

  if (
    typeof status !== "number" ||
    !Number.isInteger(status) ||
    !isRuntimeIssue(body)
  ) {
    return null;
  }

  return { status, issue: body };
}

function failureMessage(value: unknown): string {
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

function normalizePackageFilename(filename: string): string {
  return filename.toLowerCase().endsWith(".dfpkg")
    ? filename
    : `${filename}.dfpkg`;
}

export class DesignDocumentInterface {
  private readonly draft = new DesignDocumentDraft();
  private readonly editorContinuity = new EditorContinuity();
  private readonly saveCoordinator: IDocumentMutationControl;
  private readonly httpApiClient = new HttpApiClient();
  private readonly portablePackageInterface = new PortablePackageInterface();
  private readonly savedRevisionInterface = new SavedDesignRevisionInterface();
  private readonly listeners = new Set<() => void>();
  private readonly creationRequests = new Map<
    string,
    Promise<CreatedDocumentTransportResponse>
  >();

  private activeCreationKey: string | null = null;
  private pendingNavigationTarget: NavigationTarget = null;
  private navigationBlockerActions: NavigationBlockerActions | null = null;
  private navigationAuthorized = false;
  private pendingReloadIntent: SavedRevisionReloadIntent | null = null;
  private readonly openedCreatedDocuments = new Set<AuthoredDocumentIdentity>();
  private templateCreationHandler:
    | ((request: CreateTemplateTransportRequest) => Promise<void>)
    | null = null;
  private personalDocumentLibraryInterface:
    | PersonalDocumentLibraryInterface
    | null = null;

  constructor(private readonly hostActions?: DesignDocumentHostActions) {
    this.saveCoordinator = new DocumentMutationControl((state) =>
      this.publishSaveOperationState(state),
    );
  }

  static registerHostActions(
    hostActions: DesignDocumentHostActions,
  ): () => void {
    registeredHostActions = hostActions;

    return () => {
      if (registeredHostActions === hostActions) {
        registeredHostActions = null;
      }
    };
  }

  private snapshot: DesignDocumentInterfaceSnapshot = {
    saveOperation: { state: "idle" },
    deferredAction: null,
    feedback: null,
    isCreating: false,
    navigationConfirmationOpen: false,
    reloadConfirmationOpen: false,
  };

  readonly getSnapshot = (): DesignDocumentInterfaceSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  registerPersonalTemplateCreationHandler(
    handler: (request: CreateTemplateTransportRequest) => Promise<void>,
  ): () => void {
    this.templateCreationHandler = handler;

    return () => {
      if (this.templateCreationHandler === handler) {
        this.templateCreationHandler = null;
      }
    };
  }

  setPersonalDocumentLibraryInterface(
    instance: PersonalDocumentLibraryInterface,
  ): void {
    this.personalDocumentLibraryInterface = instance;
  }

  private publish(
    patch: Partial<DesignDocumentInterfaceSnapshot>,
  ): void {
    const entries = Object.entries(patch) as Array<
      [
        keyof DesignDocumentInterfaceSnapshot,
        DesignDocumentInterfaceSnapshot[keyof DesignDocumentInterfaceSnapshot],
      ]
    >;

    if (entries.every(([key, value]) => Object.is(this.snapshot[key], value))) {
      return;
    }

    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private setFeedback(message: string | null): void {
    this.publish({ feedback: message });
  }

  publishSaveOperationState(state: DocumentSaveOperationState): void {
    this.publish({ saveOperation: state });
  }

  private resolveConfiguredApiBase(): string | null {
    const apiBase = FrontendRuntimeConfig.getFrontendHttpApiBase();

    if (apiBase === null) {
      this.setFeedback(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }

    return apiBase;
  }

  private requireOpenDraft(): OpenDesignDraftProjection {
    const projection = this.draft.getOpenDesignDraftProjection();

    if (projection === null) {
      throw new Error("There is no open design document.");
    }

    return projection;
  }

  private captureCurrentDesign(): DesignCompositionSnapshot {
    return structuredClone(this.requireOpenDraft().currentDesign);
  }

  private validateCreatedDocument(
    value: unknown,
  ): CreatedDocumentTransportResponse {
    if (
      !isRecord(value) ||
      typeof value["documentId"] !== "string" ||
      typeof value["name"] !== "string" ||
      typeof value["revisionId"] !== "string" ||
      !isRecord(value["design"]) ||
      !Array.isArray(value["design"]["pages"]) ||
      !isRecord(value["design"]["layers"]) ||
      !Array.isArray(value["design"]["imageSourceIds"]) ||
      !isRecord(value["design"]["componentDefinitions"]) ||
      !isRecord(value["design"]["variantFamilies"]) ||
      !isRecord(value["design"]["prototype"]) ||
      !isRecord(value["design"]["prototype"]["interactions"])
    ) {
      throw new TypeError(
        "The document creation response does not contain a complete document.",
      );
    }

    const documentId =
      value["documentId"] as AuthoredDocumentIdentity;
    const name = value["name"] as string;
    const revisionId = value["revisionId"] as SavedRevisionIdentity;
    const candidate = {
      documentId,
      name,
      revisionId,
      design: value["design"] as unknown as DesignCompositionSnapshot,
    };
    const intent: OpenDocumentIntent = {
      kind: "open",
      documentId,
      attemptId: globalThis.crypto.randomUUID(),
    };

    const validated =
      this.savedRevisionInterface.validateLoadResult(candidate, intent);

    return {
      documentId: validated.documentId,
      name: validated.name,
      revisionId: validated.revisionId,
      design: validated.design,
    };
  }

  private async performCreateDocument(
    request: CreateDocumentTransportRequest,
  ): Promise<CreatedDocumentTransportResponse> {
    if (this.resolveConfiguredApiBase() === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }

    const response = await this.httpApiClient.request<
      unknown,
      CreateDocumentTransportRequest
    >({
      method: "POST",
      path: CREATE_DOCUMENT_PATH,
      body: request,
    });

    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `Document creation returned HTTP ${response.status}.`,
      );
    }

    return this.validateCreatedDocument(response.body);
  }

  private async refreshCreatedDocumentCollection(): Promise<
    DocumentLibraryTransportRow[]
  > {
    if (this.personalDocumentLibraryInterface !== null) {
      return this.personalDocumentLibraryInterface.refreshDocumentCollection();
    }

    return this.requireHostActions().refreshDocumentCollection();
  }

  private requestEditorWorkspaceSelection(): void {
    this.requireHostActions().selectWorkspace("Design editor");
  }

  private requireHostActions(): DesignDocumentHostActions {
    const hostActions = this.hostActions ?? registeredHostActions;

    if (hostActions === null || hostActions === undefined) {
      throw new Error("The application shell host actions are not available.");
    }

    return hostActions;
  }

  handleBackToDocuments(): void {
    const projection = this.draft.getOpenDesignDraftProjection();

    if (projection === null || !projection.isDirty) {
      this.requestLibraryNavigation();
      return;
    }

    this.pendingNavigationTarget = "library";
    this.navigationAuthorized = false;
    this.publish({ navigationConfirmationOpen: true, feedback: null });
    // 
  }

  setNavigationBlockerActions(
    actions: NavigationBlockerActions | null,
  ): void {
    this.navigationBlockerActions = actions;
  }

  handleUnsavedChoice(choice: "save"): Promise<void>;
  handleUnsavedChoice(choice: "discard"): Promise<void>;
  handleUnsavedChoice(choice: "cancel"): Promise<void>;
  handleUnsavedChoice(
    choice: "save" | "discard" | "cancel",
  ): Promise<void>;
  async handleUnsavedChoice(
    choice: "save" | "discard" | "cancel",
  ): Promise<void> {
    if (choice === "cancel") {
      this.cancelNavigationConfirmation();
      return;
    }

    if (choice === "discard") {
      if (this.pendingNavigationTarget === "library") {
        await this.discardAndNavigateToLibrary();
        return;
      }

      const current = this.draft.getOpenDesignDraftProjection();
      if (current !== null && current.isDirty) {
        useDesignStore.setState({
          currentDesign: structuredClone(current.acknowledgedDesign),
        });
        useDesignStore.temporal.getState().clear();
      }

      this.navigationAuthorized = true;
      await this.continuePendingNavigation();
      return;
    }

    const revisionId = await this.saveDocument();

    if (revisionId === null) {
      return;
    }

    const current = this.draft.getOpenDesignDraftProjection();

    if (current === null || current.isDirty) {
      return;
    }

    this.navigationAuthorized = true;
    await this.continuePendingNavigation();
  }

  discardUnsavedChanges(): void {
    const current = this.draft.getOpenDesignDraftProjection();

    if (current === null || !current.isDirty) {
      return;
    }

    useDesignStore.setState({
      currentDesign: structuredClone(current.acknowledgedDesign),
    });
    useDesignStore.temporal.getState().clear();
  }

  requestLibraryNavigation(): void {
    const projection = this.draft.getOpenDesignDraftProjection();

    if (projection !== null && projection.isDirty) {
      throw new Error(
        "Library navigation is blocked while the open design has unsaved edits.",
      );
    }

    const hostActions = this.requireHostActions();
    if (this.pendingNavigationTarget === "library") {
      this.pendingNavigationTarget = null;
      this.navigationAuthorized = false;
      this.publish({
        navigationConfirmationOpen: false,
        deferredAction: null,
        feedback: null,
      });
    }
    hostActions.selectWorkspace("Documents");
  }

  async saveDocument(options?: {
    navigationIntent?: SaveDependentActionIntent;
  }): Promise<SavedRevisionIdentity | null> {
    let projection = this.draft.getOpenDesignDraftProjection();

    if (projection === null) {
      this.setFeedback("There is no open design document to save.");
      return null;
    }

    const documentId = projection.documentId;
    const baseRevisionId = projection.acknowledgedRevisionId;
    const snapshot = structuredClone(projection.currentDesign);
    const navigationIntent = options?.navigationIntent;

    if (navigationIntent !== undefined) {
      this.publish({
        deferredAction: {
          intent: navigationIntent,
          state: "waiting-for-save",
        },
      });
    }

    if (!projection.isDirty) {
      if (navigationIntent !== undefined) {
        await this.resolveSaveDependentOperation(
          navigationIntent,
          baseRevisionId,
        );
      }
      return baseRevisionId;
    }

    if (this.resolveConfiguredApiBase() === null) {
      return null;
    }

    this.publish({
      saveOperation: {
        state: "pending",
        documentId,
        baseRevisionId,
        snapshot,
      },
      feedback: null,
    });

    let response: SaveDesignTransportResponse;

    try {
      response = await this.saveCoordinator.joinOrSubmitSave(
        documentId,
        baseRevisionId,
        snapshot,
      );
    } catch (error) {
      const failure = readStructuredHttpFailure(error);

      if (failure !== null) {
        const context = { documentId, baseRevisionId, snapshot };
        if (failure.status === 409) {
          this.onSettled(context, {
            kind: "conflict",
            httpStatus: failure.status,
            issue: failure.issue,
          });
        } else {
          this.onSettled(context, {
            kind: "failure",
            httpStatus: failure.status,
            issue: failure.issue,
          });
        }
      } else {
        this.publish({
          saveOperation: { state: "idle" },
          feedback: failureMessage(error),
        });
      }

      if (navigationIntent === undefined) {
        this.publish({ deferredAction: null });
      }

      return null;
    }

    projection = this.draft.getOpenDesignDraftProjection();

    if (
      projection === null ||
      projection.documentId !== documentId ||
      projection.acknowledgedRevisionId !== response.revisionId ||
      !valuesEqual(projection.acknowledgedDesign, snapshot)
    ) {
      throw new Error(
        "The save response was not reconciled with its submitted document and snapshot.",
      );
    }

    this.onSettled(
      { documentId, baseRevisionId, snapshot },
      { kind: "success", httpStatus: 200, response },
    );

    if (navigationIntent !== undefined) {
      await this.reconcileSaveOutcome(
        { documentId, baseRevisionId, snapshot },
        { kind: "success", revisionId: response.revisionId },
      );
    }

    return response.revisionId;
    // 
  }

  onSettled(
    context: {
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    },
    outcome: {
      kind: "success";
      httpStatus: 200;
      response: SaveDesignTransportResponse;
    },
  ): void;
  onSettled(
    context: {
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    },
    outcome: {
      kind: "failure";
      httpStatus: number;
      issue: RuntimeIssue;
    },
  ): void;
  onSettled(
    context: {
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    },
    outcome: {
      kind: "conflict";
      httpStatus: number;
      issue: RuntimeIssue;
    },
  ): void;
  onSettled(
    context: {
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    },
    outcome:
      | {
          kind: "success";
          httpStatus: 200;
          response: SaveDesignTransportResponse;
        }
      | {
          kind: "failure" | "conflict";
          httpStatus: number;
          issue: RuntimeIssue;
        },
  ): void {
    const activeSave = this.snapshot.saveOperation;
    if (
      activeSave.state === "pending" &&
      (activeSave.documentId !== context.documentId ||
        activeSave.baseRevisionId !== context.baseRevisionId ||
        !valuesEqual(activeSave.snapshot, context.snapshot))
    ) {
      return;
    }

    if (outcome.kind !== "success") {
      this.publish({
        saveOperation:
          outcome.kind === "conflict"
            ? {
                state: "conflicted",
                documentId: context.documentId,
                baseRevisionId: context.baseRevisionId,
                issue: outcome.issue,
              }
            : {
                state: "failed",
                documentId: context.documentId,
                issue: outcome.issue,
              },
        feedback: outcome.issue.message,
      });
      return;
    }

    const current = this.draft.getOpenDesignDraftProjection();

    if (
      current === null ||
      current.documentId !== context.documentId ||
      current.acknowledgedRevisionId !== outcome.response.revisionId ||
      !valuesEqual(current.acknowledgedDesign, context.snapshot)
    ) {
      this.publish({
        saveOperation: { state: "idle" },
        feedback: "The save result no longer matches the open design.",
      });
      return;
    }

    this.publish({
      saveOperation: { state: "idle" },
      feedback: valuesEqual(current.currentDesign, context.snapshot)
        ? null
        : "The captured design was saved; later edits remain unsaved.",
    });
  }

  async reconcileSaveOutcome(
    context: {
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    },
    outcome: { kind: "success"; revisionId: SavedRevisionIdentity },
  ): Promise<void>;
  async reconcileSaveOutcome(
    context: {
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    },
    outcome: { kind: "failure"; issue: RuntimeIssue },
  ): Promise<void>;
  async reconcileSaveOutcome(
    context: {
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    },
    outcome:
      | { kind: "success"; revisionId: SavedRevisionIdentity }
      | { kind: "failure"; issue: RuntimeIssue },
  ): Promise<void> {
    if (outcome.kind === "failure") {
      this.publish({
        feedback: outcome.issue.message,
        deferredAction: null,
      });
      return;
    }

    const current = this.draft.getOpenDesignDraftProjection();
    const deferred = this.snapshot.deferredAction;
    const continuesCapturedTemplate =
      deferred?.intent.kind === "create-template";

    if (
      current === null ||
      current.documentId !== context.documentId ||
      current.acknowledgedRevisionId !== outcome.revisionId ||
      !valuesEqual(current.acknowledgedDesign, context.snapshot) ||
      (current.isDirty && !continuesCapturedTemplate)
    ) {
      this.publish({
        feedback:
          "The save prerequisite is not reconciled to the current design.",
        deferredAction: null,
      });
      return;
    }

    if (deferred === null) {
      return;
    }

    if (deferred.intent.kind === "navigate-to-library") {
      this.navigationAuthorized = true;
      return;
    }

    await this.resolveSaveDependentOperation(
      deferred.intent,
      outcome.revisionId,
    );
  }

  async resolveSaveDependentOperation(
    intent: SaveDependentActionIntent,
    revisionId?: SavedRevisionIdentity,
  ): Promise<void> {
    if (intent.kind === "navigate-to-library") {
      await this.continuePendingNavigation();
      return;
    }

    if (revisionId === undefined) {
      throw new Error(
        "A saved revision is required before resolving this action.",
      );
    }

    if (this.resolveConfiguredApiBase() === null) {
      if (intent.kind === "export") {
        this.publish({ deferredAction: null });
      }
      return;
    }

    switch (intent.kind) {
      case "package-export": {
        const response = await this.portablePackageInterface.exportPackage(
          intent.documentId,
          revisionId,
          normalizePackageFilename(intent.filename),
        );

        if (response.status !== 200) {
          throw new Error(
            `Package export returned HTTP ${response.status}.`,
          );
        }

        if (
          response.headers["Content-Type"] !== "application/zip" ||
          !(response.body instanceof Uint8Array)
        ) {
          throw new TypeError(
            "The package export response does not contain an application/zip artifact.",
          );
        }

        const bytes = new Uint8Array(response.body.byteLength);
        bytes.set(response.body);
        const blob = new Blob([bytes.buffer], {
          type: response.headers["Content-Type"],
        });
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = normalizePackageFilename(intent.filename);
        anchor.click();
        URL.revokeObjectURL(objectUrl);
        this.publish({ deferredAction: null, feedback: null });
        return;
      }

      case "export": {
        if (intent.request.documentId !== this.requireOpenDraft().documentId) {
          throw new Error(
            "The captured export belongs to a different open document.",
          );
        }

        try {
          await submitCapturedExport({ ...intent.request, revisionId });
        } catch (error) {
          this.publish({
            deferredAction: null,
            feedback: failureMessage(error),
          });
          throw error;
        }

        this.publish({ deferredAction: null, feedback: null });
        return;
      }

      case "create-template": {
        const createTemplate = this.templateCreationHandler;

        if (createTemplate === null) {
          throw new Error(
            "The personal-template interface is unavailable for the captured template request.",
          );
        }

        try {
          await createTemplate({
            sourceDocumentId: intent.documentId,
            revisionId,
            name: intent.name,
          });
        } catch (error) {
          this.publish({
            deferredAction: null,
            feedback: failureMessage(error),
          });
          throw error;
        }

        this.publish({ deferredAction: null, feedback: null });
        return;
      }

      case "reload-revision": {
        if (
          intent.documentId !== this.requireOpenDraft().documentId
        ) {
          throw new Error(
            "The requested revision belongs to a different open document.",
          );
        }

        const reloadIntent =
          this.pendingReloadIntent ??
          this.savedRevisionInterface.retainReloadIntent(
            intent.documentId,
            intent.revisionId,
          );
        this.pendingReloadIntent = reloadIntent;
        await this.readSavedRevision(reloadIntent);
        this.publish({ deferredAction: null });
        return;
      }
    }
  }

  async handleUnsavedChangesSave(): Promise<SavedRevisionIdentity | null> {
    const revisionId = await this.saveDocument();

    if (revisionId === null) {
      return null;
    }

    const current = this.draft.getOpenDesignDraftProjection();

    if (current === null || current.isDirty) {
      return null;
    }

    this.navigationAuthorized = true;
    await this.continuePendingNavigation();
    // 
    return revisionId;
  }

  async continuePendingNavigation(): Promise<void> {
    const current = this.draft.getOpenDesignDraftProjection();

    if (current !== null && current.isDirty) {
      return;
    }

    if (!this.navigationAuthorized) {
      return;
    }

    if (this.pendingNavigationTarget === "library") {
      this.requestLibraryNavigation();
      return;
    }

    if (this.pendingNavigationTarget === "router-transition") {
      const actions = this.navigationBlockerActions;
      if (actions === null) {
        throw new Error(
          "The active router blocker actions are not available to continue navigation.",
        );
      }

      this.pendingNavigationTarget = null;
      this.navigationAuthorized = false;
      this.publish({
        navigationConfirmationOpen: false,
        deferredAction: null,
        feedback: null,
      });
      actions.proceed();
    }
  }

  async createDocument(
    request: CreateDocumentTransportRequest,
  ): Promise<CreatedDocumentTransportResponse> {
    if (request.name.trim() === "") {
      throw new TypeError("A document name is required.");
    }

    let capturedRequest: CreateDocumentTransportRequest;

    switch (request.kind) {
      case "blank":
        capturedRequest = { kind: "blank", name: request.name };
        break;
      case "from-template":
        if (request.templateId.length === 0) {
          throw new TypeError("A template identity is required.");
        }
        capturedRequest = {
          kind: "from-template",
          name: request.name,
          templateId: request.templateId,
        };
        break;
      case "save-as-new":
        capturedRequest = {
          kind: "save-as-new",
          name: request.name,
          design: structuredClone(request.design),
        };
        break;
    }

    const key = JSON.stringify(capturedRequest);
    const existing = this.creationRequests.get(key);

    if (existing !== undefined) {
      return existing;
    }

    if (this.activeCreationKey !== null) {
      throw new Error("A document creation request is already pending.");
    }

    if (this.resolveConfiguredApiBase() === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }

    this.activeCreationKey = key;
    this.publish({ isCreating: true, feedback: null });

    const pending = this.performCreateDocument(capturedRequest);
    this.creationRequests.set(key, pending);

    try {
      return await pending;
    } catch (error) {
      this.setFeedback(failureMessage(error));
      throw error;
    } finally {
      if (this.creationRequests.get(key) === pending) {
        this.creationRequests.delete(key);
      }
      this.activeCreationKey = null;
      this.publish({ isCreating: false });
    }
    // 
  }

  async handleCreateDocumentResult(
    result: CreatedDocumentTransportResponse,
  ): Promise<void> {
    const validated = this.validateCreatedDocument(result);
    this.installCreatedDocument(validated);

    try {
      const verifiedCandidates =
        await this.refreshCreatedDocumentCollection();
      this.openCreatedDocument(validated.documentId, verifiedCandidates);
    } catch (error) {
      this.setFeedback(failureMessage(error));
      throw error;
    }
    // 
  }

  handleCreateDocumentError(issue: RuntimeIssue): void {
    this.publish({
      isCreating: false,
      feedback: issue.message,
    });
    // 
  }

  installCreatedDocument(
    result: CreatedDocumentTransportResponse,
  ): void {
    const validated = this.validateCreatedDocument(result);
    this.draft.installCreatedDocument(validated);

    if (
      useEditorUiStore.getState().continuity.activePageId === undefined
    ) {
      this.editorContinuity.initializeOpenedDocument(validated.design);
    }

    this.publish({
      saveOperation: { state: "idle" },
      deferredAction: null,
      feedback: null,
    });
    // 
  }

  openCreatedDocument(
    documentId: AuthoredDocumentIdentity,
    verifiedCandidates: DocumentLibraryTransportRow[],
  ): void {
    if (
      !verifiedCandidates.some(
        (candidate) => candidate.documentId === documentId,
      )
    ) {
      this.setFeedback(
        "The created document was not confirmed in the authorized document collection.",
      );
      return;
    }

    if (this.openedCreatedDocuments.has(documentId)) {
      return;
    }

    this.requestEditorWorkspaceSelection();
    this.openedCreatedDocuments.add(documentId);
    // 
  }

  async ensureSavedRevisionForTemplateCreation(
    documentId: AuthoredDocumentIdentity,
  ): Promise<SavedRevisionIdentity> {
    const captured = this.requireOpenDraft();

    if (captured.documentId !== documentId) {
      throw new Error(
        "Template creation requires the currently open source document.",
      );
    }

    const snapshot = structuredClone(captured.currentDesign);
    const baseRevisionId = captured.acknowledgedRevisionId;
    const revisionId = captured.isDirty
      ? await this.saveDocument()
      : captured.acknowledgedRevisionId;

    if (revisionId === null) {
      throw new Error(
        "The source document has no successfully acknowledged saved revision.",
      );
    }

    const reconciled = this.draft.getOpenDesignDraftProjection();

    if (
      reconciled === null ||
      reconciled.documentId !== documentId ||
      reconciled.acknowledgedRevisionId !== revisionId ||
      !valuesEqual(reconciled.acknowledgedDesign, snapshot) ||
      reconciled.isDirty
    ) {
      throw new Error(
        `The source document was not saved from base revision ${baseRevisionId}.`,
      );
    }

    return revisionId;
    // 
  }

  async reloadNewerRevision(
    documentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
  ): Promise<void> {
    const intent = this.savedRevisionInterface.retainReloadIntent(
      documentId,
      revisionId,
    );
    this.pendingReloadIntent = intent;

    const current = this.draft.getOpenDesignDraftProjection();

    if (current === null || current.documentId !== documentId) {
      this.setFeedback(
        "The requested revision does not belong to the open document.",
      );
      throw new Error(
        "The requested revision does not belong to the open document.",
      );
    }

    if (current.isDirty) {
      this.publish({
        reloadConfirmationOpen: true,
        feedback: null,
      });
      return;
    }

    await this.readSavedRevision(intent);
    // 
  }

  async prepareConflictReload(): Promise<void> {
    const conflict = this.snapshot.saveOperation;
    const current = this.draft.getOpenDesignDraftProjection();

    if (
      conflict.state !== "conflicted" ||
      current === null ||
      current.documentId !== conflict.documentId ||
      current.acknowledgedRevisionId !== conflict.baseRevisionId
    ) {
      this.setFeedback("There is no current save conflict to reload.");
      return;
    }

    if (this.resolveConfiguredApiBase() === null) {
      return;
    }

    try {
      const latest =
        await this.savedRevisionInterface.readCurrentSavedDocument(
          conflict.documentId,
        );
      const currentAfterRead = this.draft.getOpenDesignDraftProjection();
      const conflictAfterRead = this.snapshot.saveOperation;

      if (
        currentAfterRead === null ||
        currentAfterRead.documentId !== conflict.documentId ||
        currentAfterRead.acknowledgedRevisionId !== conflict.baseRevisionId ||
        conflictAfterRead.state !== "conflicted" ||
        conflictAfterRead.documentId !== conflict.documentId ||
        conflictAfterRead.baseRevisionId !== conflict.baseRevisionId
      ) {
        return;
      }

      if (latest.revisionId === conflict.baseRevisionId) {
        throw new Error("The document has no newer saved revision to reload.");
      }

      this.pendingReloadIntent =
        this.savedRevisionInterface.retainReloadIntent(
          conflict.documentId,
          latest.revisionId,
        );
      this.publish({ reloadConfirmationOpen: true, feedback: null });
    } catch (error) {
      this.setFeedback(failureMessage(error));
    }
  }

  async confirmConflictReload(): Promise<void> {
    const intent = this.pendingReloadIntent;
    const conflict = this.snapshot.saveOperation;

    if (
      intent === null ||
      conflict.state !== "conflicted" ||
      intent.documentId !== conflict.documentId ||
      intent.revisionId === conflict.baseRevisionId
    ) {
      this.setFeedback("The newer saved revision is no longer available to reload.");
      return;
    }

    try {
      await this.readSavedRevision(intent);
      const reloaded = this.draft.getOpenDesignDraftProjection();

      if (
        reloaded === null ||
        reloaded.documentId !== intent.documentId ||
        reloaded.acknowledgedRevisionId !== intent.revisionId ||
        reloaded.isDirty
      ) {
        this.setFeedback(
          "The newer saved revision was not installed; the current design remains open.",
        );
        return;
      }

      this.publish({ saveOperation: { state: "idle" }, feedback: null });
    } catch (error) {
      this.setFeedback(failureMessage(error));
    }
  }

  async saveBeforeReload(
    reloadIntent: SavedRevisionReloadIntent,
  ): Promise<void> {
    if (this.pendingReloadIntent !== reloadIntent) {
      throw new Error("The reload intent is no longer active.");
    }

    const current = this.requireOpenDraft();

    if (current.documentId !== reloadIntent.documentId) {
      throw new Error("The reload intent targets a different document.");
    }

    const snapshot = structuredClone(current.currentDesign);
    const revisionId = await this.saveDocument();

    if (revisionId === null) {
      return;
    }

    const reconciled = this.draft.getOpenDesignDraftProjection();

    if (
      reconciled === null ||
      reconciled.documentId !== reloadIntent.documentId ||
      reconciled.acknowledgedRevisionId !== revisionId ||
      !valuesEqual(reconciled.acknowledgedDesign, snapshot) ||
      reconciled.isDirty
    ) {
      this.setFeedback(
        "The requested revision was not loaded because newer local edits remain unsaved.",
      );
      return;
    }

    await this.readSavedRevision(reloadIntent);
    // 
  }

  cancelReloadIntent(): void {
    const intent = this.pendingReloadIntent;

    if (intent !== null) {
      this.savedRevisionInterface.cancelReloadIntent(intent);
    }

    this.pendingReloadIntent = null;
    this.publish({
      reloadConfirmationOpen: false,
      feedback: null,
    });
    // 
  }

  guardDocumentSwitch(_transition: RouterBlockerTransition): boolean {
    void _transition;
    const current = this.draft.getOpenDesignDraftProjection();

    if (current === null || !current.isDirty) {
      this.pendingNavigationTarget = null;
      this.navigationAuthorized = false;
      this.publish({ navigationConfirmationOpen: false });
      return false;
    }

    this.pendingNavigationTarget = "router-transition";
    this.navigationAuthorized = false;
    this.publish({
      navigationConfirmationOpen: true,
      feedback: null,
    });
    return true;
    // 
  }

  async discardAndNavigateToLibrary(): Promise<void> {
    const hostActions = this.requireHostActions();
    const current = this.draft.getOpenDesignDraftProjection();

    if (current?.isDirty === true) {
      useDesignStore.setState({
        currentDesign: structuredClone(current.acknowledgedDesign),
      });
      useDesignStore.temporal.getState().clear();
    }

    this.pendingNavigationTarget = null;
    this.navigationAuthorized = false;
    this.publish({
      navigationConfirmationOpen: false,
      deferredAction: null,
      feedback: null,
    });
    hostActions.selectWorkspace("Documents");
  }

  cancelNavigationConfirmation(): void {
    if (this.pendingNavigationTarget === "router-transition") {
      const actions = this.navigationBlockerActions;
      if (actions === null) {
        throw new Error(
          "The active router blocker actions are not available to cancel navigation.",
        );
      }

      this.pendingNavigationTarget = null;
      this.navigationAuthorized = false;
      this.publish({
        navigationConfirmationOpen: false,
        deferredAction: null,
        feedback: null,
      });
      actions.reset();
      return;
    }

    this.pendingNavigationTarget = null;
    this.navigationAuthorized = false;
    this.publish({
      navigationConfirmationOpen: false,
      deferredAction: null,
      feedback: null,
    });
    // 
  }

  private async readSavedRevision(
    intent: SavedRevisionReloadIntent,
  ): Promise<void> {
    if (this.resolveConfiguredApiBase() === null) {
      return;
    }

    try {
      await this.savedRevisionInterface.readSavedRevision(
        intent.documentId,
        intent.revisionId,
        intent,
      );
      this.pendingReloadIntent = null;
      this.publish({
        reloadConfirmationOpen: false,
        feedback: null,
      });
    } catch (error) {
      this.setFeedback(failureMessage(error));
      throw error;
    }
    // 
  }

  private async downloadPackage(
    bytes: Uint8Array,
    filename: string,
  ): Promise<void> {
    const copiedBytes = new Uint8Array(bytes.byteLength);
    copiedBytes.set(bytes);

    const blob = new Blob([copiedBytes.buffer], {
      type: "application/zip",
    });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(objectUrl);
  }

  async installImportedDocument(
    response: ImportedDocumentTransportResponse,
  ): Promise<void> {
    this.draft.installImportedDocument(response);
    this.publish({
      saveOperation: { state: "idle" },
      feedback: null,
    });
  }
}

// 
// 
