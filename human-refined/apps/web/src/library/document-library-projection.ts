import { useSyncExternalStore } from "react";
import { QueryObserver } from "@tanstack/react-query";
import type {
  QueryClient,
  QueryObserverResult,
} from "@tanstack/react-query";

import type {
  DocumentLibraryQueryResult,
  DocumentLibraryTransportRow,
} from "../contracts/document-transport";
import type {
  HttpErrorTransportBody,
  RuntimeIssue,
} from "../contracts/http";
import type { AccountIdentity } from "../models/design-primitives";
import type { OwnerScopedDocumentLibraryProjection } from "../models/runtime-projections";
import { PersonalDocumentLibraryInterface } from "../data/queries/personal-document-library-interface";

const DOCUMENT_LIBRARY_QUERY_KEY = "document_library";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isHttpErrorTransportBody(
  value: unknown,
): value is HttpErrorTransportBody {
  return (
    isRecord(value) &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    typeof value.correlationId === "string"
  );
}

function toRuntimeIssue(failure: unknown): RuntimeIssue {
  if (isHttpErrorTransportBody(failure)) {
    return failure;
  }

  if (isRecord(failure) && "body" in failure) {
    const body: unknown = failure.body;
    if (!isHttpErrorTransportBody(body)) {
      throw new TypeError(
        "The document-library response error does not match HttpErrorTransportBody.",
      );
    }
    return body;
  }

  if (failure instanceof Error) {
    return {
      code: "document_library_request_failed",
      message: failure.message,
      correlationId: crypto.randomUUID(),
    };
  }

  return {
    code: "document_library_request_failed",
    message: "The document-library request failed.",
    correlationId: crypto.randomUUID(),
  };
}

function projectRows(
  rows: DocumentLibraryQueryResult,
): OwnerScopedDocumentLibraryProjection["documents"] {
  return rows.map(
    (row: DocumentLibraryTransportRow): OwnerScopedDocumentLibraryProjection["documents"][number] => ({
      documentId: row.documentId,
      name: row.name,
      modifiedAt: row.modifiedAt,
      pageCount: row.pageCount,
      previewAvailable: row.previewAvailable,
    }),
  );
}

function sameDocuments(
  left: OwnerScopedDocumentLibraryProjection["documents"],
  right: OwnerScopedDocumentLibraryProjection["documents"],
): boolean {
  return (
    left.length === right.length &&
    left.every((row, index) => {
      const other = right[index];
      return (
        other !== undefined &&
        row.documentId === other.documentId &&
        row.name === other.name &&
        row.modifiedAt === other.modifiedAt &&
        row.pageCount === other.pageCount &&
        row.previewAvailable === other.previewAvailable
      );
    })
  );
}

function sameIssue(
  left: RuntimeIssue | undefined,
  right: RuntimeIssue | undefined,
): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }

  return (
    left.code === right.code &&
    left.message === right.message &&
    left.correlationId === right.correlationId
  );
}

function sameProjection(
  left: OwnerScopedDocumentLibraryProjection,
  right: OwnerScopedDocumentLibraryProjection,
): boolean {
  return (
    left.ownerAccountId === right.ownerAccountId &&
    left.state === right.state &&
    left.stale === right.stale &&
    sameDocuments(left.documents, right.documents) &&
    sameIssue(left.issue, right.issue)
  );
}

export class DocumentLibraryProjection {
  private currentProjection: OwnerScopedDocumentLibraryProjection;
  private hasSuccessfulCollection = false;
  private readonly listeners = new Set<() => void>();
  private unsubscribeQueryObserver: (() => void) | undefined;

  private readonly queryObserver: QueryObserver<
    DocumentLibraryQueryResult,
    unknown
  >;

  constructor(
    queryClient: QueryClient,
    private readonly personalDocumentLibraryInterface: PersonalDocumentLibraryInterface,
    authenticatedAccountId: AccountIdentity,
  ) {
    this.currentProjection = {
      ownerAccountId: authenticatedAccountId,
      state: "loading",
      stale: false,
      documents: [],
    };

    // The existing interface enables and starts the owner-scoped collection query.
    this.personalDocumentLibraryInterface.enableDocumentCollectionQuery(
      authenticatedAccountId,
    );

    // Observe the same owner-scoped TanStack Query cache used by the interface.
    this.queryObserver = new QueryObserver<
      DocumentLibraryQueryResult,
      unknown
    >(queryClient, {
      queryKey: [DOCUMENT_LIBRARY_QUERY_KEY, authenticatedAccountId],
      queryFn: () =>
        this.personalDocumentLibraryInterface.retrieveCandidates(),
      retry: false,
      staleTime: 0,
      enabled: false,
    });
  }

  readonly getSnapshot = (): OwnerScopedDocumentLibraryProjection =>
    this.currentProjection;

  readonly subscribe = (listener: () => void): (() => void) => {
    const isFirstListener = this.listeners.size === 0;
    this.listeners.add(listener);

    if (isFirstListener) {
      this.unsubscribeQueryObserver = this.queryObserver.subscribe(
        this.reconcileQueryResult,
      );
    }

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        const unsubscribe = this.unsubscribeQueryObserver;
        this.unsubscribeQueryObserver = undefined;
        unsubscribe?.();
      }
    };
  };

  // Reconcile only after the caller's successful operation, using the authorized refetch.
  async refreshAfterMutation(): Promise<DocumentLibraryQueryResult> {
    try {
      const rows =
        await this.personalDocumentLibraryInterface.refreshDocumentCollection();
      this.acceptRows(rows);
      return rows;
    } catch (failure: unknown) {
      this.recordFailure(failure);
      throw failure;
    }
  }

  private readonly reconcileQueryResult = (
    result: QueryObserverResult<DocumentLibraryQueryResult, unknown>,
  ): void => {
    if (result.status === "success") {
      this.acceptRows(result.data, result.isStale);
      return;
    }

    if (result.status === "error") {
      this.recordFailure(result.error, result.data);
      return;
    }

    this.publish({
      ownerAccountId: this.currentProjection.ownerAccountId,
      state: this.hasSuccessfulCollection ? "available" : "loading",
      stale: this.hasSuccessfulCollection ? result.isStale : false,
      documents: this.currentProjection.documents,
      issue: this.currentProjection.issue,
    });
  };

  private acceptRows(
    rows: DocumentLibraryQueryResult,
    stale = false,
  ): void {
    this.hasSuccessfulCollection = true;
    this.publish({
      ownerAccountId: this.currentProjection.ownerAccountId,
      state: "available",
      stale,
      documents: projectRows(rows),
    });
  }

  private recordFailure(
    failure: unknown,
    cachedRows?: DocumentLibraryQueryResult,
  ): void {
    const issue = toRuntimeIssue(failure);

    if (this.hasSuccessfulCollection) {
      this.publish({
        ownerAccountId: this.currentProjection.ownerAccountId,
        state: "available",
        stale: true,
        documents: this.currentProjection.documents,
        issue,
      });
      return;
    }

    if (cachedRows !== undefined) {
      this.hasSuccessfulCollection = true;
      this.publish({
        ownerAccountId: this.currentProjection.ownerAccountId,
        state: "available",
        stale: true,
        documents: projectRows(cachedRows),
        issue,
      });
      return;
    }

    this.publish({
      ownerAccountId: this.currentProjection.ownerAccountId,
      state: "unavailable",
      stale: false,
      documents: this.currentProjection.documents,
      issue,
    });
  }

  private publish(
    next: OwnerScopedDocumentLibraryProjection,
  ): void {
    if (sameProjection(this.currentProjection, next)) {
      return;
    }

    this.currentProjection = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export function useDocumentLibraryProjection(
  projection: DocumentLibraryProjection,
): OwnerScopedDocumentLibraryProjection {
  return useSyncExternalStore(
    projection.subscribe,
    projection.getSnapshot,
    projection.getSnapshot,
  );
}

// 
