import type { IDocumentMutationControl } from "../../contracts/concurrency";
import type { DocumentSaveOperationState } from "../../contracts/operation-state";
import type { HttpErrorTransportBody } from "../../contracts/http";
import type { PatchApiDocumentDesign } from "../../contracts/api-routes";
import type { SaveDesignTransportResponse } from "../../contracts/document-transport";
import type { SaveDesignTransportRequest } from "../../contracts/document-transport";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../../models/design-primitives";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type { OpenDesignDraftProjection } from "../../models/runtime-projections";
import { DesignDocumentDraft } from "../../editor/design-document-draft";
import {
  DesignDocumentSaveMutation,
  type SaveSettlementResult,
} from "./design-document-save-mutation";
import { HttpApiClient } from "../api/http-api-client";

const SAVE_DESIGN_PATH: PatchApiDocumentDesign["path"] =
  "/api/documents/{document_id}/design";

interface PendingSave {
  readonly baseRevisionId: SavedRevisionIdentity;
  readonly snapshot: DesignCompositionSnapshot;
  readonly promise: Promise<SaveDesignTransportResponse>;
}

interface StructuredHttpFailure {
  readonly status: number;
  readonly body: HttpErrorTransportBody;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function readStructuredHttpFailure(error: unknown): StructuredHttpFailure | null {
  if (!isRecord(error)) {
    return null;
  }

  const status = error["status"];
  const body = error["body"];

  if (
    typeof status !== "number" ||
    !Number.isInteger(status) ||
    !isRecord(body) ||
    typeof body["code"] !== "string" ||
    typeof body["message"] !== "string" ||
    typeof body["correlationId"] !== "string"
  ) {
    return null;
  }

  return {
    status,
    body: {
      code: body["code"],
      message: body["message"],
      correlationId: body["correlationId"],
    },
  };
}

function readSaveResponse(value: unknown): SaveDesignTransportResponse {
  if (!isRecord(value) || typeof value["revisionId"] !== "string") {
    throw new TypeError("The save response does not contain a revision identity.");
  }

  const revisionId = value["revisionId"] as SavedRevisionIdentity;
  return { revisionId };
}

function matchesPendingSave(
  pending: PendingSave,
  baseRevisionId: SavedRevisionIdentity,
  snapshot: DesignCompositionSnapshot,
): boolean {
  return (
    pending.baseRevisionId === baseRevisionId &&
    valuesEqual(pending.snapshot, snapshot)
  );
}

export class DocumentMutationControl implements IDocumentMutationControl {
  private readonly draft = new DesignDocumentDraft();
  private readonly saveMutation = new DesignDocumentSaveMutation();
  private readonly httpApiClient = new HttpApiClient();
  private readonly pendingByDocument = new Map<
    AuthoredDocumentIdentity,
    PendingSave[]
  >();

  constructor(
    private readonly publishSaveOperationState?: (
      state: DocumentSaveOperationState,
    ) => void,
  ) {}

  joinOrSubmitSave(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    snapshot: DesignCompositionSnapshot,
  ): Promise<SaveDesignTransportResponse> {
    const capturedSnapshot = structuredClone(snapshot);
    return this.coordinateSave(documentId, baseRevisionId, capturedSnapshot);
  }

  private async coordinateSave(
    documentId: AuthoredDocumentIdentity,
    requestedBaseRevisionId: SavedRevisionIdentity,
    snapshot: DesignCompositionSnapshot,
  ): Promise<SaveDesignTransportResponse> {
    let waitedForEarlierSave = false;

    while (true) {
      const pending = this.pendingByDocument.get(documentId) ?? [];
      const matchingSave = pending.find((candidate) =>
        matchesPendingSave(candidate, requestedBaseRevisionId, snapshot),
      );

      if (matchingSave !== undefined) {
        return matchingSave.promise;
      }

      const earlierSave = pending[0];

      if (earlierSave !== undefined) {
        // A different save waits for settlement, then makes its own decision from the current draft.
        // TODO: related to component flow id(s) (ABReqId2, ABReqId61, ABReqId84, ABReqId193, ABReqId197, ABReqId214, ABReqId227, ABReqId232): DesignDocumentInterface clears its pending save projection when the earlier save settles and exposes no operation for this queued save to republish pending state.
        await earlierSave.promise.then(
          () => undefined,
          () => undefined,
        );
        waitedForEarlierSave = true;
        continue;
      }

      const projection = this.requireOpenDraft(documentId);

      if (valuesEqual(snapshot, projection.acknowledgedDesign)) {
        return { revisionId: projection.acknowledgedRevisionId };
      }

      if (!projection.isDirty) {
        throw new Error(
          "The submitted snapshot is not the acknowledged design and the open draft is clean.",
        );
      }

      if (
        !waitedForEarlierSave &&
        projection.acknowledgedRevisionId !== requestedBaseRevisionId
      ) {
        throw new Error(
          "The submitted save base revision no longer matches the open draft.",
        );
      }

      const submissionBaseRevisionId = projection.acknowledgedRevisionId;
      if (waitedForEarlierSave) {
        this.publishSaveOperationState?.({
          state: "pending",
          documentId,
          baseRevisionId: submissionBaseRevisionId,
          snapshot,
        });
      }

      return this.startSave(
        documentId,
        submissionBaseRevisionId,
        snapshot,
      );
    }
  }

  private requireOpenDraft(
    documentId: AuthoredDocumentIdentity,
  ): OpenDesignDraftProjection {
    const projection = this.draft.getOpenDesignDraftProjection();

    if (projection === null || projection.documentId !== documentId) {
      throw new Error("The requested document is not the open design draft.");
    }

    return projection;
  }

  private startSave(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    snapshot: DesignCompositionSnapshot,
  ): Promise<SaveDesignTransportResponse> {
    const promise = this.submitAndReconcile(
      documentId,
      baseRevisionId,
      snapshot,
    ).finally(() => this.removePendingSave(documentId, pendingSave));

    const pendingSave: PendingSave = {
      baseRevisionId,
      snapshot,
      promise,
    };
    const pending = this.pendingByDocument.get(documentId) ?? [];
    pending.push(pendingSave);
    this.pendingByDocument.set(documentId, pending);

    return promise;
  }

  private removePendingSave(
    documentId: AuthoredDocumentIdentity,
    settledSave: PendingSave,
  ): void {
    const pending = this.pendingByDocument.get(documentId);

    if (pending === undefined) {
      return;
    }

    const remaining = pending.filter((candidate) => candidate !== settledSave);

    if (remaining.length === 0) {
      this.pendingByDocument.delete(documentId);
      return;
    }

    this.pendingByDocument.set(documentId, remaining);
  }

  private async submitAndReconcile(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    snapshot: DesignCompositionSnapshot,
  ): Promise<SaveDesignTransportResponse> {
    const requestBody: SaveDesignTransportRequest = {
      baseRevisionId,
      design: snapshot,
    };

    try {
      const response = await this.httpApiClient.request<
        unknown,
        SaveDesignTransportRequest
      >({
        method: "PATCH",
        path: SAVE_DESIGN_PATH,
        pathParams: { document_id: documentId },
        body: requestBody,
      });

      if (response.status !== 200) {
        throw new Error(`Document save returned HTTP ${response.status}.`);
      }

      const saveResponse = readSaveResponse(response.body);
      const settlement: SaveSettlementResult = {
        documentId,
        baseRevisionId,
        snapshot,
        outcome: {
          kind: "success",
          httpStatus: 200,
          response: saveResponse,
        },
      };
      const reconciliation = this.saveMutation.onSettled(settlement);

      if (
        reconciliation.kind !== "succeeded" ||
        reconciliation.revisionId !== saveResponse.revisionId
      ) {
        throw new Error(
          "The save result was not reconciled with its submitted document and snapshot.",
        );
      }

      return saveResponse;
    } catch (error) {
      const failure = readStructuredHttpFailure(error);

      if (failure !== null) {
        const settlement: SaveSettlementResult = {
          documentId,
          baseRevisionId,
          snapshot,
          outcome:
            failure.status === 409
              ? {
                  kind: "conflict",
                  httpStatus: failure.status,
                  error: failure.body,
                }
              : {
                  kind: "failure",
                  httpStatus: failure.status,
                  error: failure.body,
                },
        };

        this.saveMutation.onSettled(settlement);
      }

      throw error;
    }
  }
}

// 
// 
