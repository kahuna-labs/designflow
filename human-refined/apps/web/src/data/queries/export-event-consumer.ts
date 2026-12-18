import type { RuntimeIssue } from "../../contracts/http";
import type { ExportStatusSseEvent } from "../../contracts/package-export-transport";
import type { ExportOperationIdentity } from "../../models/design-primitives";
import { FrontendRuntimeConfig } from "../api/frontend-runtime-config";
import { ExportOperation } from "../../editor/export/export-operation";

type SseEventName = "progress" | "terminal";

function requireRecord(value: unknown, fieldName: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`Export event ${fieldName} must be an object.`);
  }

  return value as Record<string, unknown>;
}

function requireString(
  record: Record<string, unknown>,
  fieldName: string,
): string {
  const value = record[fieldName];

  if (typeof value !== "string") {
    throw new TypeError(`Export event ${fieldName} must be a string.`);
  }

  return value;
}

function requireFiniteNumber(
  record: Record<string, unknown>,
  fieldName: string,
): number {
  const value = record[fieldName];

  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`Export event ${fieldName} must be a finite number.`);
  }

  return value;
}

function optionalFiniteNumber(
  record: Record<string, unknown>,
  fieldName: string,
): number | undefined {
  if (!(fieldName in record)) {
    return undefined;
  }

  return requireFiniteNumber(record, fieldName);
}

function parseRuntimeIssue(value: unknown): RuntimeIssue {
  const issue = requireRecord(value, "issue");

  return {
    code: requireString(issue, "code"),
    message: requireString(issue, "message"),
    correlationId: requireString(issue, "correlationId"),
  };
}

function decodeSseMessage(
  eventName: SseEventName,
  event: Event,
): ExportStatusSseEvent {
  if (!(event instanceof MessageEvent)) {
    throw new TypeError("Export status events must be MessageEvent instances.");
  }

  const payload = requireRecord(JSON.parse(event.data) as unknown, "data");
  const operationIdValue = requireString(payload, "exportOperationId");
  const exportOperationId =
    operationIdValue as ExportOperationIdentity;
  const sequence = requireFiniteNumber(payload, "sequence");
  const progressPercent = optionalFiniteNumber(payload, "progressPercent");

  if (eventName === "progress") {
    const status = payload.status;

    if (status !== "accepted" && status !== "running") {
      throw new TypeError("Progress events must have a progress status.");
    }

    return {
      event: "progress",
      id: event.lastEventId,
      data: {
        exportOperationId,
        sequence,
        status,
        ...(progressPercent === undefined ? {} : { progressPercent }),
      },
    };
  }

  const status = payload.status;
  if (status !== "succeeded" && status !== "failed") {
    throw new TypeError("Terminal events must have a terminal status.");
  }

  let issue: RuntimeIssue | undefined;
  if ("issue" in payload) {
    issue = parseRuntimeIssue(payload.issue);
  }

  let artifactAvailable: boolean | undefined;
  if ("artifactAvailable" in payload) {
    const value = payload.artifactAvailable;
    if (typeof value !== "boolean") {
      throw new TypeError("Export event artifactAvailable must be a boolean.");
    }
    artifactAvailable = value;
  }

  return {
    event: "terminal",
    id: event.lastEventId,
    data: {
      exportOperationId,
      sequence,
      status,
      ...(progressPercent === undefined ? {} : { progressPercent }),
      ...(issue === undefined ? {} : { issue }),
      ...(artifactAvailable === undefined ? {} : { artifactAvailable }),
    },
  };
}

function isTerminalStatus(status: string): boolean {
  return status === "succeeded" || status === "failed";
}

export class ExportEventConsumer {
  private eventSource: EventSource | undefined;
  private activeOperationId: ExportOperationIdentity | undefined;
  private progressListener: EventListener | undefined;
  private terminalListener: EventListener | undefined;

  constructor(private readonly operation: ExportOperation) {}

  openEventSource(
    exportOperationId: ExportOperationIdentity,
    apiBase?: string,
  ): EventSource {
    // 
    const acceptedOperationId = this.operation.acceptedOperationId;
    if (acceptedOperationId === undefined) {
      throw new Error("An export must be accepted before its event stream opens.");
    }
    if (acceptedOperationId !== exportOperationId) {
      throw new Error("The event stream must match the accepted export operation.");
    }

    if (this.eventSource !== undefined) {
      if (this.activeOperationId !== exportOperationId) {
        throw new Error("This consumer already owns a different event stream.");
      }
      return this.eventSource;
    }

    const resolvedApiBase =
      apiBase ?? FrontendRuntimeConfig.getFrontendHttpApiBase();
    if (resolvedApiBase === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }

    let parsedApiBase: URL;
    try {
      parsedApiBase = new URL(resolvedApiBase);
    } catch {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }
    if (
      (parsedApiBase.protocol !== "http:" &&
        parsedApiBase.protocol !== "https:") ||
      parsedApiBase.username !== "" ||
      parsedApiBase.password !== "" ||
      parsedApiBase.search !== "" ||
      parsedApiBase.hash !== ""
    ) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; no request was sent.",
      );
    }

    // EventSource reconnects automatically and supplies Last-Event-ID on replay.
    // Append the endpoint to the configured base so deployments under a path prefix work.
    const apiBaseUrl = parsedApiBase.href.replace(/\/+$/, "");
    const source = new EventSource(
      `${apiBaseUrl}/api/exports/${encodeURIComponent(exportOperationId)}/events`,
      { withCredentials: true },
    );
    const progressListener: EventListener = (event) => {
      this.onEvent(decodeSseMessage("progress", event));
    };
    const terminalListener: EventListener = (event) => {
      this.onEvent(decodeSseMessage("terminal", event));
    };

    source.addEventListener("progress", progressListener);
    source.addEventListener("terminal", terminalListener);

    this.activeOperationId = exportOperationId;
    this.progressListener = progressListener;
    this.terminalListener = terminalListener;
    this.eventSource = source;

    return source;
  }

  onEvent(event: ExportStatusSseEvent): void {
    // 
    const acceptedOperationId = this.operation.acceptedOperationId;
    if (acceptedOperationId === undefined) {
      throw new Error("An export must be accepted before status can be reconciled.");
    }
    if (event.data.exportOperationId !== acceptedOperationId) {
      return;
    }

    const previous = this.operation.export_status;
    if (previous !== undefined) {
      if (isTerminalStatus(previous.status)) {
        return;
      }
      if (event.data.sequence <= previous.sequence) {
        return;
      }
    }

    this.operation.reconcileStatusEvent(event);
  }

  onExportEvent(event: ExportStatusSseEvent): void {
    // 
    this.onEvent(event);
  }

  onTerminal(
    event: Extract<ExportStatusSseEvent, { event: "terminal" }>,
  ): void {
    // 
    this.onEvent(event);
  }

  closeEventSource(exportOperationId: ExportOperationIdentity): void {
    // 
    if (
      this.eventSource === undefined ||
      this.activeOperationId !== exportOperationId
    ) {
      return;
    }

    const source = this.eventSource;
    const progressListener = this.progressListener;
    const terminalListener = this.terminalListener;

    if (progressListener === undefined || terminalListener === undefined) {
      throw new Error("The active export event stream is missing its listeners.");
    }

    source.removeEventListener("progress", progressListener);
    source.removeEventListener("terminal", terminalListener);
    source.close();

    this.eventSource = undefined;
    this.activeOperationId = undefined;
    this.progressListener = undefined;
    this.terminalListener = undefined;
  }
}
