import type {
  DocumentSaveOperationState,
} from "../../contracts/operation-state";
import type {
  HttpErrorTransportBody,
  RuntimeIssue,
} from "../../contracts/http";
import type { SaveDesignTransportResponse } from "../../contracts/document-transport";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../../models/design-primitives";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { OpenDesignDraftProjection } from "../../models/runtime-projections";
import { DesignDocumentDraft } from "../../editor/design-document-draft";
import { useDesignStore } from "../../state/useDesignStore";

export interface SaveSettlementResult {
  documentId: AuthoredDocumentIdentity;
  baseRevisionId: SavedRevisionIdentity;
  /** The immutable design snapshot submitted by this save request. */
  snapshot: DesignCompositionSnapshot;
  outcome:
    | {
        kind: "success";
        httpStatus: 200;
        response: SaveDesignTransportResponse;
      }
    | {
        kind: "conflict";
        httpStatus: number;
        error: HttpErrorTransportBody;
      }
    | {
        kind: "failure";
        httpStatus: number | null;
        error: HttpErrorTransportBody;
      };
}

export type SaveSettlementReconciliationResult =
  | {
      kind: "succeeded";
      httpStatus: 200;
      revisionId: SavedRevisionIdentity;
      currentDesignIsClean: boolean;
    }
  | {
      kind: "conflicted";
      httpStatus: number;
      operationState: Extract<
        DocumentSaveOperationState,
        { state: "conflicted" }
      >;
    }
  | {
      kind: "failed";
      httpStatus: number | null;
      operationState: Extract<DocumentSaveOperationState, { state: "failed" }>;
    }
  | { kind: "stale" };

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

  if (leftKeys.length !== rightKeys.length) {
    return false;
  }

  return leftKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(rightRecord, key) &&
      valuesEqual(leftRecord[key], rightRecord[key]),
  );
}

function matchesSaveIdentity(
  projection: OpenDesignDraftProjection | null,
  result: SaveSettlementResult,
): projection is OpenDesignDraftProjection {
  return (
    projection !== null &&
    projection.documentId === result.documentId &&
    projection.acknowledgedRevisionId === result.baseRevisionId
  );
}

export class DesignDocumentSaveMutation {
  private readonly draft = new DesignDocumentDraft();

  // 
  onSettled(
    result: SaveSettlementResult,
  ): SaveSettlementReconciliationResult {
    const currentProjection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (!matchesSaveIdentity(currentProjection, result)) {
      return { kind: "stale" };
    }

    if (result.outcome.kind === "conflict") {
      const issue: RuntimeIssue = result.outcome.error;
      return {
        kind: "conflicted",
        httpStatus: result.outcome.httpStatus,
        operationState: {
          state: "conflicted",
          documentId: result.documentId,
          baseRevisionId: result.baseRevisionId,
          issue,
        },
      };
    }

    if (result.outcome.kind === "failure") {
      const issue: RuntimeIssue = result.outcome.error;
      return {
        kind: "failed",
        httpStatus: result.outcome.httpStatus,
        operationState: {
          state: "failed",
          documentId: result.documentId,
          issue,
        },
      };
    }

    const revisionId = result.outcome.response.revisionId;
    this.draft.acknowledgeSavedRevision(
      result.documentId,
      result.baseRevisionId,
      result.snapshot,
      revisionId,
    );

    const reconciledProjection =
      useDesignStore.getState().getOpenDesignDraftProjection();

    if (
      reconciledProjection === null ||
      reconciledProjection.documentId !== result.documentId ||
      reconciledProjection.acknowledgedRevisionId !== revisionId ||
      !valuesEqual(reconciledProjection.acknowledgedDesign, result.snapshot)
    ) {
      return { kind: "stale" };
    }

    return {
      kind: "succeeded",
      httpStatus: result.outcome.httpStatus,
      revisionId,
      currentDesignIsClean: valuesEqual(
        reconciledProjection.currentDesign,
        result.snapshot,
      ),
    };
  }
}

// 
