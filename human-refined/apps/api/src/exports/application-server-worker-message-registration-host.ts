import { Worker } from "node:worker_threads";
import { ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay } from "./application-server-to-export-worker-owned-resource-authorization-relay.js";
import { ApplicationServerWorkerMessageListener } from "../export-worker/application-server-worker-message-listener.js";
import type { ExportWorkerAuthorizationRequest, ExportWorkerResultMessage } from "../contracts/exportContracts.js";
import type { RuntimeIssue } from "../contracts/errorContracts.js";
import type {
  AuthoredDocumentIdentity,
  ExportOperationIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";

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

export class ApplicationServerWorkerMessageRegistrationHost {
  private registrationFrozen = false;

  public register_worker_message_participants(
    worker: Worker,
    worker_message_listener: ApplicationServerWorkerMessageListener,
    authorization_relay: ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay,
  ): void {
    if (this.registrationFrozen) {
      throw new Error("Worker message participant registration is already frozen");
    }
    if (!(worker instanceof Worker)) {
      throw new TypeError("A worker_threads.Worker instance is required");
    }
    if (!(worker_message_listener instanceof ApplicationServerWorkerMessageListener)) {
      throw new TypeError("An ApplicationServerWorkerMessageListener instance is required");
    }
    if (!(authorization_relay instanceof ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay)) {
      throw new TypeError("An ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay instance is required");
    }

    //  Bind both application-server participants before export dispatch.
    const dispatchWorkerMessage = (message: unknown): void => {
      if (isRecord(message) && message.type === "authorization_request") {
        if (
          typeof message.exportOperationId !== "string" ||
          typeof message.authenticationEvidence !== "string" ||
          typeof message.resourceId !== "string" ||
          message.operationIdentifier !== "export_design"
        ) {
          throw new TypeError("Invalid worker authorization request");
        }

        const request: ExportWorkerAuthorizationRequest = {
          type: "authorization_request",
          exportOperationId: message.exportOperationId as ExportOperationIdentity,
          authenticationEvidence:
            message.authenticationEvidence as ServerValidatedAuthenticationEvidence,
          resourceId: message.resourceId as AuthoredDocumentIdentity,
          operationIdentifier: "export_design",
        };

        void authorization_relay
          .AuthorizeOwnedResourceOperation(request)
          .then((decision) => worker.postMessage(decision))
          .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            try {
              worker.postMessage({
                type: "authorization_error",
                exportOperationId: request.exportOperationId,
                message,
              });
            } catch {
              // Worker termination already fails active operations through the coordinator.
            }
          });
        return;
      }

      //  Delegate validated worker-result messages to the existing listener.
      if (isExportWorkerResultMessage(message)) {
        void worker_message_listener.onWorkerMessage(message);
      }
    };

    worker.on("message", dispatchWorkerMessage);
    this.registrationFrozen = true;
  }
}

// 
