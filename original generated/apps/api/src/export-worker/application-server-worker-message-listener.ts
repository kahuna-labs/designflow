import type { ExportWorkerResultMessage } from "../contracts/exportContracts.js";
import type { RuntimeIssue } from "../contracts/errorContracts.js";
import type { ExportJobCoordinator } from "../exports/export-job-coordinator.js";
import type { ExportWorkerRenderResultHandler } from "../exports/export-worker-render-result-handler.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRuntimeIssue(value: unknown): value is RuntimeIssue {
  return (
    isRecord(value) &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    typeof value.correlationId === "string"
  );
}

function isExportWorkerResultMessage(
  value: unknown,
): value is ExportWorkerResultMessage {
  if (
    !isRecord(value) ||
    typeof value.exportOperationId !== "string" ||
    typeof value.sequence !== "number" ||
    !Number.isSafeInteger(value.sequence)
  ) {
    return false;
  }

  switch (value.type) {
    case "progress":
      return (
        typeof value.progressPercent === "number" &&
        Number.isFinite(value.progressPercent)
      );
    case "completion":
      return value.artifactBytes instanceof Uint8Array;
    case "failure":
      return isRuntimeIssue(value.issue);
    default:
      return false;
  }
}

export class ApplicationServerWorkerMessageListener {
  public constructor(
    private readonly coordinator: ExportJobCoordinator,
    private readonly resultHandler: ExportWorkerRenderResultHandler,
  ) {}

  public async onWorkerMessage(
    message: ExportWorkerResultMessage,
  ): Promise<void> {
    const untrustedMessage: unknown = message;

    //  Validate structured-clone worker results before consulting operation state.
    if (!isExportWorkerResultMessage(untrustedMessage)) {
      return;
    }
    const outcome = untrustedMessage;

    const operation = this.coordinator.getOperationStatus(
      outcome.exportOperationId,
    );
    if (
      operation === null ||
      operation.status === "succeeded" ||
      operation.status === "failed" ||
      outcome.sequence <= operation.sequence
    ) {
      return;
    }

    //  Delegate accepted outcomes; coordinator state and event publication remain coordinator-owned.
    await this.resultHandler.handleValidatedOutcome(outcome);
  }
}

// 
