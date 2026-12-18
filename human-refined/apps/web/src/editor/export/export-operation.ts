import { freeze } from "immer";
import type {
  CapturedDesignExportRequest,
  ExportSettings,
  ExportStatusSseEvent,
  ExportTargetReference,
} from "../../contracts/package-export-transport";
import type { RuntimeIssue } from "../../contracts/http";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  ExportOperationIdentity,
  ExportOperationStatus,
  SavedRevisionIdentity,
} from "../../models/design-primitives";
import type {
  ExportOperationStatusLedger,
  ExportOperationStatusProjection,
} from "../../models/runtime-projections";

const filenameExtensions: Record<ExportSettings["format"], string> = {
  png: "png",
  jpg: "jpg",
  svg: "svg",
  pdf: "pdf",
};

const mimeTypes: Record<ExportSettings["format"], string> = {
  png: "image/png",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

function normalizeFilename(
  filename: string,
  format: ExportSettings["format"],
): string {
  const selectedExtension = filenameExtensions[format];
  const knownExtension = /\.(png|jpg|jpeg|svg|pdf)$/i.exec(filename);

  if (knownExtension === null) {
    return `${filename}.${selectedExtension}`;
  }

  const existingExtension = knownExtension[0];
  if (existingExtension.slice(1).toLowerCase() === selectedExtension) {
    return filename;
  }

  return `${filename.slice(0, -existingExtension.length)}.${selectedExtension}`;
}

function freezeIssue(issue: RuntimeIssue): RuntimeIssue {
  const snapshot: RuntimeIssue = {
    code: issue.code,
    message: issue.message,
    correlationId: issue.correlationId,
  };
  Object.freeze(snapshot);
  return snapshot;
}

function freezeProjection(
  projection: ExportOperationStatusProjection,
): ExportOperationStatusProjection {
  Object.freeze(projection);
  return projection;
}

function freezeLedger(
  operations: Record<string, ExportOperationStatusProjection>,
): ExportOperationStatusLedger {
  Object.freeze(operations);
  const ledger: ExportOperationStatusLedger = { operations };
  Object.freeze(ledger);
  return ledger;
}

function isTerminalStatus(status: ExportOperationStatus): boolean {
  return status === "succeeded" || status === "failed";
}

export class ExportOperation {
  private capturedRequestValue: CapturedDesignExportRequest | undefined;
  private acceptedOperationIdValue: ExportOperationIdentity | undefined;
  private statusLedgerValue: ExportOperationStatusLedger = freezeLedger({});
  private readonly statusListeners = new Set<() => void>();

  get document_id(): AuthoredDocumentIdentity | undefined {
    return this.capturedRequestValue?.documentId;
  }

  get revision_id(): SavedRevisionIdentity | undefined {
    return this.capturedRequestValue?.revisionId;
  }

  get target_ids(): AuthoredDesignLayerIdentity[] | undefined {
    return this.capturedRequestValue?.targets.map((target) => target.layerId);
  }

  get acceptedOperationId(): ExportOperationIdentity | undefined {
    return this.acceptedOperationIdValue;
  }

  get export_status(): ExportOperationStatusProjection | undefined {
    const operationId = this.acceptedOperationIdValue;
    if (operationId === undefined) {
      return undefined;
    }

    return this.statusLedgerValue.operations[operationId];
  }

  get exportStatusLedger(): ExportOperationStatusLedger {
    return this.statusLedgerValue;
  }

  subscribeStatus(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /**
   * 
   * Captures one immutable request for this operation. A new export uses a new
   * ExportOperation so subsequent editor or dialog changes cannot alter it.
   */
  captureRequest(input: {
    documentId: AuthoredDocumentIdentity;
    revisionId: SavedRevisionIdentity;
    targetIds: AuthoredDesignLayerIdentity[];
    pageId?: AuthoredDesignPageIdentity;
    settings: ExportSettings;
    filename: string;
  }): CapturedDesignExportRequest {
    if (this.capturedRequestValue !== undefined) {
      throw new Error("An export operation can capture only one request.");
    }

    const settings: ExportSettings = freeze(structuredClone(input.settings), true);
    Object.freeze(settings);

    const targets: ExportTargetReference[] = input.targetIds.map((layerId) => ({
      layerId,
    }));
    for (const target of targets) {
      Object.freeze(target);
    }
    Object.freeze(targets);

    const request: CapturedDesignExportRequest = {
      documentId: input.documentId,
      revisionId: input.revisionId,
      targets,
      ...(input.pageId === undefined ? {} : { pageId: input.pageId }),
      settings,
      filename: normalizeFilename(input.filename, settings.format),
      mimeType: mimeTypes[settings.format],
    };
    Object.freeze(request);

    this.capturedRequestValue = request;
    return request;
  }

  /**
   * Associates the accepted server operation with this captured request.
   * Acceptance does not create a sequenced status projection; that projection
   * is populated from the operation's first validated status event.
   */
  acceptOperation(operationId: ExportOperationIdentity): void {
    if (this.capturedRequestValue === undefined) {
      throw new Error("An export request must be captured before acceptance.");
    }
    if (this.acceptedOperationIdValue !== undefined) {
      throw new Error("An export operation can be accepted only once.");
    }

    this.acceptedOperationIdValue = operationId;
  }

  /**
   * 
   * Reconciles only increasing-sequence events for this accepted operation.
   * Event delivery alone never makes an artifact available for download.
   */
  reconcileStatusEvent(event: ExportStatusSseEvent): void {
    const operationId = this.acceptedOperationIdValue;
    const request = this.capturedRequestValue;

    if (operationId === undefined || request === undefined) {
      return;
    }
    if (event.data.exportOperationId !== operationId) {
      return;
    }

    const previous = this.statusLedgerValue.operations[operationId];
    if (previous !== undefined && isTerminalStatus(previous.status)) {
      return;
    }
    if (
      previous !== undefined &&
      !(event.data.sequence > previous.sequence)
    ) {
      return;
    }

    const progressPercent =
      event.data.progressPercent ?? previous?.progressPercent;
    let terminalIssue = previous?.terminalIssue;
    let artifactAvailable = previous?.artifactAvailable ?? false;

    if (event.event === "terminal") {
      if (event.data.issue !== undefined) {
        terminalIssue = freezeIssue(event.data.issue);
      }
      artifactAvailable =
        event.data.status === "succeeded" &&
        event.data.artifactAvailable === true;
    }

    const projection: ExportOperationStatusProjection = {
      exportOperationId: operationId,
      request,
      status: event.data.status,
      sequence: event.data.sequence,
      artifactAvailable,
      ...(progressPercent === undefined ? {} : { progressPercent }),
      ...(terminalIssue === undefined ? {} : { terminalIssue }),
    };
    freezeProjection(projection);

    const operations: Record<string, ExportOperationStatusProjection> = {
      ...this.statusLedgerValue.operations,
      [operationId]: projection,
    };
    this.statusLedgerValue = freezeLedger(operations);

    for (const listener of [...this.statusListeners]) {
      listener();
    }
  }
}

// 
