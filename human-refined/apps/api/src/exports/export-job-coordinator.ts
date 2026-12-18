import { randomUUID } from "node:crypto";
import type { Worker } from "node:worker_threads";
import type { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import { BackendSourceFileStorage } from "../storage/backend-source-file-storage.js";
import type { SQLiteDatastore } from "../db/sqlite-datastore.js";
import {
  EXPORT_OPERATION_TRANSITIONS,
  type AcceptedExportOperationRecord,
  type CapturedDesignExportRequest,
  type CapturedExportRenderRequest,
  type CapturedImmutableImageSourceBytes,
  type ExportOperationStatusProjection,
  type ExportStatusEvent,
  type ExportStatusSseEvent,
  type ExportWorkerRenderRequestMessage,
  type ExportWorkerResultMessage,
} from "../contracts/exportContracts.js";
import type { AcceptedExportTransportResponse } from "../contracts/transportSchemas.js";
import type {
  ExportOperationIdentity,
  ExportOperationStatus,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type { RuntimeIssue } from "../contracts/errorContracts.js";

class AsyncEventQueue<T> implements AsyncIterableIterator<T> {
  private readonly values: T[] = [];
  private readonly waiters: Array<
    (result: IteratorResult<T>) => void
  > = [];
  private ended = false;

  public [Symbol.asyncIterator](): AsyncIterableIterator<T> {
    return this;
  }

  public next(): Promise<IteratorResult<T>> {
    const value = this.values.shift();
    if (value !== undefined) {
      return Promise.resolve({ done: false, value });
    }

    if (this.ended) {
      return Promise.resolve({ done: true, value: undefined });
    }

    return new Promise((resolve) => {
      this.waiters.push(resolve);
    });
  }

  public return(): Promise<IteratorResult<T>> {
    this.close();
    return Promise.resolve({ done: true, value: undefined });
  }

  public push(value: T): void {
    const waiter = this.waiters.shift();
    if (waiter === undefined) {
      this.values.push(value);
      return;
    }

    waiter({ done: false, value });
  }

  public close(): void {
    this.ended = true;
    for (const waiter of this.waiters.splice(0)) {
      waiter({ done: true, value: undefined });
    }
  }
}

function isTerminalStatus(status: ExportOperationStatus): boolean {
  return status === "succeeded" || status === "failed";
}

function sequenceFromEventId(eventId: string): number {
  const sequence = Number(eventId);
  if (
    !Number.isSafeInteger(sequence) ||
    sequence < 0 ||
    String(sequence) !== eventId
  ) {
    throw new Error("The export event cursor is invalid.");
  }

  return sequence;
}

class ExportResourceUnavailableError extends Error {
  public readonly statusCode = 404;
  public readonly code = "RESOURCE_NOT_FOUND";

  public constructor() {
    super("The export operation is unavailable.");
    this.name = "ExportResourceUnavailableError";
  }
}

export class ExportJobCoordinator {
  private readonly operations = new Map<
    ExportOperationIdentity,
    AcceptedExportOperationRecord
  >();
  private readonly eventHistory = new Map<
    ExportOperationIdentity,
    ExportStatusEvent[]
  >();
  private readonly eventSubscribers = new Map<
    ExportOperationIdentity,
    Set<AsyncEventQueue<ExportStatusSseEvent>>
  >();
  private readonly storingArtifacts = new Set<ExportOperationIdentity>();

  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly dataStore: SQLiteDatastore,
    private readonly worker: Worker,
  ) {
    this.worker.on("error", () => {
      this.failAllActiveOperations(
        "EXPORT_WORKER_FAILED",
        "The export worker failed.",
      );
    });
    this.worker.on("exit", () => {
      this.failAllActiveOperations(
        "EXPORT_WORKER_TERMINATED",
        "The export worker terminated.",
      );
    });
  }

  public async submitExport(
    capturedRequest: CapturedDesignExportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<AcceptedExportTransportResponse> {
    return BackendSourceFileStorage.withSourceLifecycleLock(async () => {
      const request = structuredClone(capturedRequest);
      await this.assertDocumentExportAuthorization(
        authenticationEvidence,
        request.documentId,
      );

      const document = await this.dataStore.findDocument(request.documentId);
      if (document === null) {
        throw new Error("The requested export document is unavailable.");
      }

      const revision = await this.dataStore.findRevision(
        request.documentId,
        request.revisionId,
      );
      if (revision === null || revision.documentId !== document.documentId) {
        throw new Error("The requested saved revision is unavailable.");
      }

      const revisionSnapshot = structuredClone(revision.design);
      if (request.pageId !== undefined &&
        !revisionSnapshot.pages.some((page) => page.pageId === request.pageId)) {
        throw new ExportResourceUnavailableError();
      }
      for (const target of request.targets) {
        if (revisionSnapshot.layers[target.layerId] === undefined) {
          throw new Error("An export target is not present in the saved revision.");
        }
      }

      const sourceIds = revisionSnapshot.imageSourceIds;
      const sourceRecords = await this.dataStore.listImageSourcesByRevision(
        revision.revisionId,
      );
      const sourcesById = new Map(
        sourceRecords.map((source) => [source.sourceId, source] as const),
      );

      if (
        sourceRecords.length !== sourceIds.length ||
        sourcesById.size !== sourceRecords.length ||
        new Set(sourceIds).size !== sourceIds.length
      ) {
        throw new Error("The saved revision's image-source references are incomplete.");
      }

      const sources: CapturedImmutableImageSourceBytes[] = await Promise.all(
        sourceIds.map(async (sourceId) => {
          const source = sourcesById.get(sourceId);
          if (source === undefined) {
            throw new Error("A saved image source is unavailable.");
          }

          const bytes = await BackendSourceFileStorage.readSourceBytes(source.sourceId);
          return {
            sourceId: source.sourceId,
            mediaType: source.mediaType,
            byteSize: source.byteSize,
            sha256: source.sha256,
            bytes,
          };
        }),
      );

      const exportOperationId = randomUUID() as ExportOperationIdentity;
      const record: AcceptedExportOperationRecord = {
        exportOperationId,
        ownerAccountId: document.ownerAccountId,
        request,
        status: "accepted",
        sequence: 0,
      };

      // Export operations and their event history are process-lifetime state; they are not persisted.
      this.operations.set(exportOperationId, record);
      this.eventHistory.set(exportOperationId, []);
      this.publishProgressEvent(record);

      const renderRequest: CapturedExportRenderRequest = {
        exportOperationId,
        documentId: request.documentId,
        revisionId: request.revisionId,
        revisionSnapshot,
        sources,
        targets: structuredClone(request.targets),
        ...(request.pageId === undefined ? {} : { pageId: request.pageId }),
        settings: structuredClone(request.settings),
        filename: request.filename,
        mimeType: request.mimeType,
        authenticationEvidence,
      };

      try {
        await this.dispatchRenderRequest(renderRequest);
      } catch {
        this.failOperation(
          record,
          record.sequence + 1,
          this.issue(
            exportOperationId,
            "EXPORT_WORKER_DISPATCH_FAILED",
            "The export worker could not accept the render request.",
          ),
        );
      }

      return { exportOperationId };
    });
  }

  public async dispatchRenderRequest(
    request: CapturedExportRenderRequest,
  ): Promise<void> {
    //
    const message: ExportWorkerRenderRequestMessage = {
      ...structuredClone(request),
      type: "render_request",
    };
    this.worker.postMessage(message);
  }

  public async applyValidatedWorkerOutcome(
    outcome: ExportWorkerResultMessage,
  ): Promise<void> {
    //
    const record = this.operations.get(outcome.exportOperationId);
    if (
      record === undefined ||
      isTerminalStatus(record.status) ||
      this.storingArtifacts.has(outcome.exportOperationId) ||
      outcome.sequence <= record.sequence
    ) {
      return;
    }

    if (outcome.type === "progress") {
      this.transitionStatus(record, "running");
      record.sequence = outcome.sequence;
      record.progressPercent = outcome.progressPercent;
      this.publishProgressEvent(record);
      return;
    }

    if (outcome.type === "failure") {
      //
      this.failOperation(
        record,
        outcome.sequence,
        structuredClone(outcome.issue),
      );
      return;
    }

    this.storingArtifacts.add(record.exportOperationId);
    try {
      await BackendSourceFileStorage.storeExportArtifact(
        record.exportOperationId,
        outcome.artifactBytes,
      );
    } catch {
      this.failOperation(
        record,
        outcome.sequence,
        this.issue(
          record.exportOperationId,
          "EXPORT_ARTIFACT_STORAGE_FAILED",
          "The export artifact could not be stored.",
        ),
      );
      return;
    } finally {
      this.storingArtifacts.delete(record.exportOperationId);
    }

    // The worker may have terminated while the durable file write was pending.
    // A terminal failure already published for that operation remains final.
    if (isTerminalStatus(record.status) || outcome.sequence <= record.sequence) {
      return;
    }

    record.artifact = {
      filename: record.request.filename,
      mimeType: record.request.mimeType,
      byteSize: outcome.artifactBytes.byteLength,
      available: true,
    };
    this.transitionStatus(record, "succeeded");
    record.sequence = outcome.sequence;
    this.publishTerminalEvent(record.exportOperationId, {
      sequence: outcome.sequence,
      status: "succeeded",
      ...(record.progressPercent === undefined
        ? {}
        : { progressPercent: record.progressPercent }),
      artifactAvailable: true,
    });
  }

  public publishAndReplayEvents(
    operationId: ExportOperationIdentity,
    lastEventId: string | null,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): AsyncIterable<ExportStatusSseEvent> {
    //
    return this.eventStream(operationId, lastEventId, authenticationEvidence);
  }

  public publishTerminalEvent(
    operationId: ExportOperationIdentity,
    event: {
      sequence: number;
      status: "succeeded" | "failed";
      progressPercent?: number;
      issue?: RuntimeIssue;
      artifactAvailable?: boolean;
    },
  ): void {
    //
    const record = this.operations.get(operationId);
    if (
      record === undefined ||
      record.status !== event.status ||
      record.sequence !== event.sequence
    ) {
      throw new Error("The terminal event does not match the export operation.");
    }

    if (
      event.status === "succeeded" &&
      (record.artifact?.available !== true || event.artifactAvailable !== true)
    ) {
      throw new Error("A successful export requires a stored artifact.");
    }

    if (
      event.status === "failed" &&
      event.artifactAvailable === true
    ) {
      throw new Error("A failed export cannot expose an artifact.");
    }

    const history = this.eventHistory.get(operationId);
    if (history === undefined) {
      throw new Error("The export event history is unavailable.");
    }
    if (
      history.some(
        (statusEvent) =>
          statusEvent.status === "succeeded" ||
          statusEvent.status === "failed",
      )
    ) {
      throw new Error("The export operation already has a terminal event.");
    }

    const statusEvent: ExportStatusEvent = {
      exportOperationId: operationId,
      sequence: event.sequence,
      status: event.status,
      ...(event.progressPercent === undefined
        ? {}
        : { progressPercent: event.progressPercent }),
      ...(event.issue === undefined ? {} : { issue: structuredClone(event.issue) }),
      ...(event.artifactAvailable === undefined
        ? {}
        : { artifactAvailable: event.artifactAvailable }),
    };
    this.appendStatusEvent(statusEvent);
  }

  public async readAuthorizedArtifact(
    operationId: ExportOperationIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<{ bytes: Uint8Array; filename: string; mimeType: string } | null> {
    //
    const record = this.operations.get(operationId);
    if (record === undefined || record.status !== "succeeded") {
      return null;
    }

    await this.assertDocumentExportAuthorization(
      authenticationEvidence,
      record.request.documentId,
    );

    const document = await this.dataStore.findDocument(record.request.documentId);
    if (
      document === null ||
      document.ownerAccountId !== record.ownerAccountId ||
      record.status !== "succeeded"
    ) {
      return null;
    }

    const storedArtifact = record.artifact;
    if (storedArtifact?.available !== true) {
      throw new Error("The successful export has no stored artifact metadata.");
    }

    const bytes = await BackendSourceFileStorage.readExportArtifact(operationId);
    if (bytes === null) {
      return null;
    }

    return {
      bytes,
      filename: storedArtifact.filename,
      mimeType: storedArtifact.mimeType,
    };
  }

  public getOperationStatus(
    operationId: ExportOperationIdentity,
  ): ExportOperationStatusProjection | null {
    const record = this.operations.get(operationId);
    if (record === undefined) {
      return null;
    }

    return {
      exportOperationId: record.exportOperationId,
      request: structuredClone(record.request),
      status: record.status,
      sequence: record.sequence,
      ...(record.progressPercent === undefined
        ? {}
        : { progressPercent: record.progressPercent }),
      ...(record.terminalIssue === undefined
        ? {}
        : { terminalIssue: structuredClone(record.terminalIssue) }),
      artifactAvailable: record.artifact?.available === true,
    };
  }

  private async assertDocumentExportAuthorization(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    documentId: string,
  ): Promise<void> {
    const decision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        authenticationEvidence,
        documentId,
        "export_design",
      );
    if (decision !== "permitted") {
      throw new ExportResourceUnavailableError();
    }
  }

  private async *eventStream(
    operationId: ExportOperationIdentity,
    lastEventId: string | null,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): AsyncGenerator<ExportStatusSseEvent> {
    const record = this.operations.get(operationId);
    if (record === undefined) {
      throw new Error("The export operation is unavailable.");
    }

    const lastSequence =
      lastEventId === null ? null : sequenceFromEventId(lastEventId);

    await this.assertDocumentExportAuthorization(
      authenticationEvidence,
      record.request.documentId,
    );

    const document = await this.dataStore.findDocument(record.request.documentId);
    if (
      document === null ||
      document.ownerAccountId !== record.ownerAccountId
    ) {
      throw new Error("The export operation is unavailable.");
    }

    const history = this.eventHistory.get(operationId);
    if (history === undefined) {
      throw new Error("The export event history is unavailable.");
    }

    const queue = new AsyncEventQueue<ExportStatusSseEvent>();
    let subscribers = this.eventSubscribers.get(operationId);
    if (subscribers === undefined) {
      subscribers = new Set();
      this.eventSubscribers.set(operationId, subscribers);
    }
    subscribers.add(queue);

    const replayEvents: ExportStatusEvent[] =
      lastSequence === null
        ? [history[history.length - 1]].filter(
            (statusEvent): statusEvent is ExportStatusEvent =>
              statusEvent !== undefined,
          )
        : history.filter((statusEvent) => statusEvent.sequence > lastSequence);
    const terminalAtSubscription = isTerminalStatus(record.status);

    try {
      for (const statusEvent of replayEvents) {
        yield structuredClone(this.toSseEvent(statusEvent));
      }

      if (terminalAtSubscription) {
        return;
      }

      for await (const statusEvent of queue) {
        yield structuredClone(statusEvent);
      }
    } finally {
      queue.close();
      subscribers.delete(queue);
      if (subscribers.size === 0) {
        this.eventSubscribers.delete(operationId);
      }
    }
  }

  private publishProgressEvent(
    record: AcceptedExportOperationRecord,
  ): void {
    if (record.status !== "accepted" && record.status !== "running") {
      throw new Error("Progress events require a nonterminal export operation.");
    }

    const statusEvent: ExportStatusEvent = {
      exportOperationId: record.exportOperationId,
      sequence: record.sequence,
      status: record.status,
      ...(record.progressPercent === undefined
        ? {}
        : { progressPercent: record.progressPercent }),
    };
    this.appendStatusEvent(statusEvent);
  }

  private appendStatusEvent(statusEvent: ExportStatusEvent): void {
    const history = this.eventHistory.get(statusEvent.exportOperationId);
    if (history === undefined) {
      throw new Error("The export event history is unavailable.");
    }

    const capturedEvent = structuredClone(statusEvent);
    history.push(capturedEvent);

    const subscribers = this.eventSubscribers.get(
      statusEvent.exportOperationId,
    );
    if (subscribers === undefined) {
      return;
    }

    const sseEvent = this.toSseEvent(capturedEvent);
    for (const subscriber of subscribers) {
      subscriber.push(structuredClone(sseEvent));
      if (
        sseEvent.event === "terminal"
      ) {
        subscriber.close();
      }
    }
  }

  private toSseEvent(statusEvent: ExportStatusEvent): ExportStatusSseEvent {
    const id = String(statusEvent.sequence);
    if (statusEvent.status === "accepted" || statusEvent.status === "running") {
      return {
        event: "progress",
        id,
        data: {
          exportOperationId: statusEvent.exportOperationId,
          sequence: statusEvent.sequence,
          status: statusEvent.status,
          ...(statusEvent.progressPercent === undefined
            ? {}
            : { progressPercent: statusEvent.progressPercent }),
        },
      };
    }

    return {
      event: "terminal",
      id,
      data: {
        exportOperationId: statusEvent.exportOperationId,
        sequence: statusEvent.sequence,
        status: statusEvent.status,
        ...(statusEvent.progressPercent === undefined
          ? {}
          : { progressPercent: statusEvent.progressPercent }),
        ...(statusEvent.issue === undefined
          ? {}
          : { issue: structuredClone(statusEvent.issue) }),
        ...(statusEvent.artifactAvailable === undefined
          ? {}
          : { artifactAvailable: statusEvent.artifactAvailable }),
      },
    };
  }

  private transitionStatus(
    record: AcceptedExportOperationRecord,
    nextStatus: ExportOperationStatus,
  ): void {
    if (record.status === nextStatus) {
      return;
    }

    const permittedTransitions = EXPORT_OPERATION_TRANSITIONS[record.status];
    if (!permittedTransitions.some((status) => status === nextStatus)) {
      throw new Error("The export operation transition is not permitted.");
    }

    record.status = nextStatus;
  }

  private failOperation(
    record: AcceptedExportOperationRecord,
    sequence: number,
    issue: RuntimeIssue,
  ): void {
    if (isTerminalStatus(record.status)) {
      return;
    }
    if (sequence <= record.sequence) {
      return;
    }

    this.transitionStatus(record, "failed");
    record.sequence = sequence;
    record.terminalIssue = structuredClone(issue);
    this.publishTerminalEvent(record.exportOperationId, {
      sequence,
      status: "failed",
      ...(record.progressPercent === undefined
        ? {}
        : { progressPercent: record.progressPercent }),
      issue: record.terminalIssue,
      artifactAvailable: false,
    });
  }

  private failAllActiveOperations(code: string, message: string): void {
    for (const record of this.operations.values()) {
      if (isTerminalStatus(record.status)) {
        continue;
      }

      this.failOperation(
        record,
        record.sequence + 1,
        this.issue(record.exportOperationId, code, message),
      );
    }
  }

  private issue(
    exportOperationId: ExportOperationIdentity,
    code: string,
    message: string,
  ): RuntimeIssue {
    return {
      code,
      message,
      correlationId: exportOperationId,
    };
  }
}

//
