import { QueryClient } from "@tanstack/react-query";

import type {
  DeleteApiDocument,
  GetApiDocuments,
  PatchApiDocumentRename,
  PostApiDocumentDuplicate,
} from "../../contracts/api-routes";
import type {
  HttpErrorTransportBody,
  HttpJsonMediaType,
  RuntimeIssue,
} from "../../contracts/http";
import type {
  DocumentLibraryTransportRow,
} from "../../contracts/document-transport";
import type { RenameDocumentTransportRequest } from "../../contracts/document-transport";
import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
} from "../../models/design-primitives";

import { FrontendRuntimeConfig } from "../api/frontend-runtime-config";
import { HttpApiClient } from "../api/http-api-client";
import { useDesignStore } from "../../state/useDesignStore";

const DOCUMENT_LIBRARY_QUERY_NAME = "document_library";
const DOCUMENT_LIBRARY_PATH: GetApiDocuments["path"] = "/api/documents";
const DOCUMENT_RENAME_PATH: PatchApiDocumentRename["path"] =
  "/api/documents/{ document_id }";
const DOCUMENT_DUPLICATE_PATH: PostApiDocumentDuplicate["path"] =
  "/api/documents/{ document_id }/duplicate";
const DOCUMENT_DELETE_PATH: DeleteApiDocument["path"] =
  "/api/documents/{document_id}";
const JSON_MEDIA_TYPE: HttpJsonMediaType = "application/json";

type DocumentOperationRequest =
  | {
      documentId: AuthoredDocumentIdentity;
      operation: "rename_document";
      name: string;
    }
  | {
      documentId: AuthoredDocumentIdentity;
      operation: "duplicate_document";
    }
  | {
      documentId: AuthoredDocumentIdentity;
      operation: "delete_document";
    };

type PendingDocumentOperation = {
  documentId: AuthoredDocumentIdentity;
  operation: DocumentOperationRequest["operation"];
};

export interface PersonalDocumentLibraryInterfaceSnapshot {
  pendingOperations: PendingDocumentOperation[];
  feedback: {
    severity: "error" | "info" | "success";
    message: string;
  } | null;
}

function documentLibraryQueryKey(accountId: AccountIdentity) {
  return [DOCUMENT_LIBRARY_QUERY_NAME, accountId] as const;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpErrorTransportBody(
  value: unknown,
): value is HttpErrorTransportBody {
  return (
    isRecord(value) &&
    typeof value["code"] === "string" &&
    typeof value["message"] === "string" &&
    typeof value["correlationId"] === "string"
  );
}

function readHttpErrorBody(value: unknown): HttpErrorTransportBody | null {
  if (!isRecord(value) || !("body" in value)) {
    return null;
  }

  const body: unknown = value["body"];
  if (!isHttpErrorTransportBody(body)) {
    throw new TypeError(
      "The HTTP error response does not match HttpErrorTransportBody.",
    );
  }

  return body;
}

function failureMessage(value: unknown): string {
  const issue = readHttpErrorBody(value);

  if (issue !== null) {
    return `${issue.message} (${issue.code}; correlation ID ${issue.correlationId})`;
  }

  if (value instanceof Error) {
    return value.message;
  }

  throw value;
}

function isDocumentLibraryTransportRow(
  value: unknown,
): value is DocumentLibraryTransportRow {
  return (
    isRecord(value) &&
    typeof value["documentId"] === "string" &&
    typeof value["name"] === "string" &&
    typeof value["modifiedAt"] === "string" &&
    typeof value["pageCount"] === "number" &&
    typeof value["previewAvailable"] === "boolean"
  );
}

function readDocumentLibraryRows(value: unknown): DocumentLibraryTransportRow[] {
  if (!Array.isArray(value)) {
    throw new TypeError(
      "The document-library response does not contain a document collection.",
    );
  }

  return value.map((candidate: unknown, index: number) => {
    if (!isDocumentLibraryTransportRow(candidate)) {
      throw new TypeError(
        `Document-library row ${index} does not match DocumentLibraryTransportRow.`,
      );
    }

    return candidate;
  });
}

function isSuccessfulContentType(headers: Headers): boolean {
  const contentType = headers.get("Content-Type");
  return (
    contentType !== null &&
    contentType.split(";", 1)[0]?.trim().toLowerCase() === JSON_MEDIA_TYPE
  );
}

function operationLabel(
  operation: DocumentOperationRequest["operation"],
): string {
  switch (operation) {
    case "rename_document":
      return "Rename";
    case "duplicate_document":
      return "Duplicate";
    case "delete_document":
      return "Delete";
  }
}

function samePendingOperations(
  left: PendingDocumentOperation[],
  right: PendingDocumentOperation[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (operation, index) =>
        operation.documentId === right[index]?.documentId &&
        operation.operation === right[index]?.operation,
    )
  );
}

export class PersonalDocumentLibraryInterface {
  private readonly httpApiClient = new HttpApiClient();
  private readonly listeners = new Set<() => void>();
  private readonly pendingOperations = new Map<
    string,
    PendingDocumentOperation
  >();

  private activeAccountId: AccountIdentity | null = null;

  private snapshot: PersonalDocumentLibraryInterfaceSnapshot = {
    pendingOperations: [],
    feedback: null,
  };

  constructor(private readonly queryClient: QueryClient) {}

  readonly getSnapshot = (): PersonalDocumentLibraryInterfaceSnapshot =>
    this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  enableDocumentCollectionQuery(authenticatedAccountId: AccountIdentity): void {
    this.activeAccountId = authenticatedAccountId;

    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      this.setFeedback(
        "error",
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    } else {
      this.setFeedback(null, null);
    }

    // 
    // Prefetching records configuration and request failures on this exact owner-scoped query.
    void this.queryClient.prefetchQuery({
      queryKey: documentLibraryQueryKey(authenticatedAccountId),
      queryFn: () => this.retrieveCandidates(authenticatedAccountId),
      retry: false,
      staleTime: 0,
    });
  }

  async retrieveCandidates(
    authenticatedAccountId?: AccountIdentity,
  ): Promise<DocumentLibraryTransportRow[]> {
    const accountId =
      authenticatedAccountId ?? this.requireActiveAccountId();

    try {
      this.requireConfiguredApiBase();

      const response = await this.httpApiClient.request<unknown>({
        method: "GET",
        path: DOCUMENT_LIBRARY_PATH,
      });

      if (response.status < 200 || response.status >= 300) {
        throw new Error(
          `Document collection retrieval returned HTTP ${response.status}.`,
        );
      }

      if (!isSuccessfulContentType(response.headers)) {
        throw new TypeError(
          "The document-library response does not use application/json.",
        );
      }

      const rows = readDocumentLibraryRows(response.body);

      // 
      // The existing projection observes this query entry; only a validated server result updates it.
      this.queryClient.setQueryData(
        documentLibraryQueryKey(accountId),
        rows,
      );

      return rows;
    } catch (error) {
      this.recordFailure(error);
      throw error;
    }
  }

  async refreshDocumentCollection(): Promise<DocumentLibraryTransportRow[]> {
    const accountId = this.requireActiveAccountId();
    const queryKey = documentLibraryQueryKey(accountId);

    try {
      this.requireConfiguredApiBase();

      // 
      // Invalidate only the active owner's collection, then reconcile from its successful response.
      await this.queryClient.invalidateQueries({
        queryKey,
        exact: true,
        refetchType: "none",
      });

      return await this.queryClient.fetchQuery({
        queryKey,
        queryFn: () => this.retrieveCandidates(accountId),
        retry: false,
        staleTime: 0,
      });
    } catch (error) {
      this.recordFailure(error);
      throw error;
    }
  }

  documentOperation(request: {
    documentId: AuthoredDocumentIdentity;
    operation: "rename_document";
    name: string;
  }): Promise<void>;
  documentOperation(request: {
    documentId: AuthoredDocumentIdentity;
    operation: "duplicate_document";
  }): Promise<void>;
  documentOperation(request: {
    documentId: AuthoredDocumentIdentity;
    operation: "delete_document";
  }): Promise<void>;
  async documentOperation(request: DocumentOperationRequest): Promise<void> {
    this.requireActiveAccountId();

    const operationKey = JSON.stringify([
      request.documentId,
      request.operation,
    ]);

    if (this.pendingOperations.has(operationKey)) {
      return;
    }

    this.pendingOperations.set(operationKey, {
      documentId: request.documentId,
      operation: request.operation,
    });
    this.publishPendingOperations();
    this.setFeedback(
      "info",
      `${operationLabel(request.operation)} is in progress.`,
    );

    let mutationSucceeded = false;

    try {
      this.requireConfiguredApiBase();
      await this.submitDocumentOperation(request);
      mutationSucceeded = true;

      const reconciledRows = await this.handleDocumentOperationResponse(
        request.operation,
        undefined,
      );
      if (request.operation === "rename_document") {
        const renamedDocument = reconciledRows.find(
          (row) => row.documentId === request.documentId,
        );
        if (renamedDocument !== undefined) {
          useDesignStore
            .getState()
            .setOpenDocumentName(request.documentId, renamedDocument.name);
        }
      }

      this.setFeedback(
        "success",
        `${operationLabel(request.operation)} completed.`,
      );
    } catch (error) {
      const message = failureMessage(error);

      if (mutationSucceeded) {
        this.setFeedback(
          "error",
          `${operationLabel(request.operation)} completed, but the document collection could not be refreshed: ${message}`,
        );
      } else {
        const issue = readHttpErrorBody(error);
        if (issue !== null) {
          this.handleDocumentOperationError(issue);
        } else {
          this.setFeedback("error", message);
        }
      }

      throw error;
    } finally {
      this.pendingOperations.delete(operationKey);
      this.publishPendingOperations();
    }

    // 
  }

  handleDocumentOperationResponse(
    operation: "rename_document",
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  handleDocumentOperationResponse(
    operation: "duplicate_document",
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  handleDocumentOperationResponse(
    operation: "delete_document",
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  handleDocumentOperationResponse(
    operation: DocumentOperationRequest["operation"],
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  handleDocumentOperationResponse(
    operation: DocumentOperationRequest["operation"],
    response: void,
  ): Promise<DocumentLibraryTransportRow[]> {
    if (response !== undefined) {
      throw new TypeError("Document operations must return an empty response.");
    }

    return this.reconcileDocumentOperationResult(operation, undefined);
  }

  reconcileDocumentOperationResult(
    operation: "rename_document",
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  reconcileDocumentOperationResult(
    operation: "duplicate_document",
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  reconcileDocumentOperationResult(
    operation: "delete_document",
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  reconcileDocumentOperationResult(
    operation: DocumentOperationRequest["operation"],
    response: void,
  ): Promise<DocumentLibraryTransportRow[]>;
  async reconcileDocumentOperationResult(
    operation: DocumentOperationRequest["operation"],
    response: void,
  ): Promise<DocumentLibraryTransportRow[]> {
    if (response !== undefined) {
      throw new TypeError("Document operations must return an empty response.");
    }

    // 
    // A void mutation response cannot establish item data or collection membership.
    const rows = await this.refreshDocumentCollection();
    this.setFeedback(
      "success",
      `${operationLabel(operation)} completed and the document collection was refreshed.`,
    );
    return rows;
  }

  handleDocumentOperationError(issue: RuntimeIssue): void {
    this.setFeedback(
      "error",
      `${issue.message} (${issue.code}; correlation ID ${issue.correlationId})`,
    );
  }

  private async submitDocumentOperation(
    request: DocumentOperationRequest,
  ): Promise<void> {
    switch (request.operation) {
      case "rename_document": {
        const body: RenameDocumentTransportRequest = {
          name: request.name,
        };
        const response = await this.httpApiClient.request<
          void,
          RenameDocumentTransportRequest
        >({
          method: "PATCH",
          path: DOCUMENT_RENAME_PATH,
          pathParams: { document_id: request.documentId },
          body,
        });

        this.assertVoidSuccess(response.status, response.body);
        return;
      }

      case "duplicate_document": {
        const response = await this.httpApiClient.request<
          void,
          Record<string, never>
        >({
          method: "POST",
          path: DOCUMENT_DUPLICATE_PATH,
          pathParams: { document_id: request.documentId },
          body: {},
        });

        this.assertVoidSuccess(response.status, response.body);
        return;
      }

      case "delete_document": {
        const response = await this.httpApiClient.request<void>({
          method: "DELETE",
          path: DOCUMENT_DELETE_PATH,
          pathParams: { document_id: request.documentId },
        });

        this.assertVoidSuccess(response.status, response.body);
        return;
      }
    }
  }

  private assertVoidSuccess(status: number, body: void): void {
    if (status < 200 || status >= 300) {
      throw new Error(`Document operation returned HTTP ${status}.`);
    }

    if (body !== undefined) {
      throw new TypeError(
        "The document operation success response must have a void body.",
      );
    }
  }

  private requireConfiguredApiBase(): void {
    if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }
  }

  private requireActiveAccountId(): AccountIdentity {
    if (this.activeAccountId === null) {
      throw new Error(
        "The owner-scoped document collection query has not been enabled.",
      );
    }

    return this.activeAccountId;
  }

  private recordFailure(error: unknown): void {
    const issue = readHttpErrorBody(error);

    if (issue !== null) {
      this.handleDocumentOperationError(issue);
      return;
    }

    this.setFeedback("error", failureMessage(error));
  }

  private setFeedback(
    severity: "error" | "info" | "success" | null,
    message: string | null,
  ): void {
    const feedback =
      severity === null || message === null
        ? null
        : { severity, message };

    if (
      this.snapshot.feedback?.severity === feedback?.severity &&
      this.snapshot.feedback?.message === feedback?.message
    ) {
      return;
    }

    this.publish({ ...this.snapshot, feedback });
  }

  private publishPendingOperations(): void {
    const pendingOperations = [...this.pendingOperations.values()];

    if (
      samePendingOperations(
        this.snapshot.pendingOperations,
        pendingOperations,
      )
    ) {
      return;
    }

    this.publish({ ...this.snapshot, pendingOperations });
  }

  private publish(
    next: PersonalDocumentLibraryInterfaceSnapshot,
  ): void {
    if (
      this.snapshot.feedback?.severity === next.feedback?.severity &&
      this.snapshot.feedback?.message === next.feedback?.message &&
      samePendingOperations(
        this.snapshot.pendingOperations,
        next.pendingOperations,
      )
    ) {
      return;
    }

    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

// TODO: related to component flow id(s) (ABReqId252): DesignDocumentInterface.refreshCreatedDocumentCollection currently throws because that component has no binding to the active PersonalDocumentLibraryInterface instance.
// TODO: related to component flow id(s) (ABReqId268): PackageImportAndExportControls.handlePackageImportResult currently throws before refreshing the owner-scoped collection; its import flow does not reach this interface's refresh operation.
// 
