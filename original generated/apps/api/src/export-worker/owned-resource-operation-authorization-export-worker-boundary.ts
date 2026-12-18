import { parentPort } from "node:worker_threads";
import type {
  ExportOperationIdentity,
  OwnedResourceOperationDecision,
} from "../../../../packages/design-core/types/domain-identities.js";
import type {
  ExportWorkerAuthorizationDecision,
  ExportWorkerAuthorizationError,
  ExportWorkerAuthorizationRequest,
} from "../../../../packages/design-core/types/export-worker-contracts.js";

export class OwnedResourceOperationAuthorizationExportWorkerBoundary {
  private static readonly pendingExchanges = new Map<
    ExportOperationIdentity,
    {
      resolve: (decision: OwnedResourceOperationDecision) => void;
      reject: (error: Error) => void;
    }
  >();

  // 
  static AuthorizeOwnedResourceOperation(
    request: ExportWorkerAuthorizationRequest,
  ): Promise<OwnedResourceOperationDecision> {
    return OwnedResourceOperationAuthorizationExportWorkerBoundary.requestAuthorization(
      request,
    );
  }

  // 
  static async requestAuthorization(
    request: ExportWorkerAuthorizationRequest,
  ): Promise<OwnedResourceOperationDecision> {
    const channel = parentPort;
    if (channel === null) {
      throw new Error(
        "Export worker authorization requires a worker parent port.",
      );
    }

    if (
      OwnedResourceOperationAuthorizationExportWorkerBoundary.pendingExchanges.has(
        request.exportOperationId,
      )
    ) {
      throw new Error(
        `An authorization exchange is already pending for export operation ${request.exportOperationId}.`,
      );
    }

    return new Promise<OwnedResourceOperationDecision>((resolve, reject) => {
      OwnedResourceOperationAuthorizationExportWorkerBoundary.pendingExchanges.set(
        request.exportOperationId,
        { resolve, reject },
      );

      try {
        //  Send the canonical discriminator-bearing authorization message unchanged.
        channel.postMessage(request);
      } catch (error: unknown) {
        OwnedResourceOperationAuthorizationExportWorkerBoundary.pendingExchanges.delete(
          request.exportOperationId,
        );
        reject(error);
      }
    });
  }

  // 
  static receiveAuthorizationDecision(
    message: ExportWorkerAuthorizationDecision,
  ): void {
    const exchange =
      OwnedResourceOperationAuthorizationExportWorkerBoundary.pendingExchanges.get(
        message.exportOperationId,
      );

    if (exchange === undefined) return;

    OwnedResourceOperationAuthorizationExportWorkerBoundary.pendingExchanges.delete(
      message.exportOperationId,
    );
    exchange.resolve(message.decision);
  }

  static receiveAuthorizationError(
    message: ExportWorkerAuthorizationError,
  ): void {
    const exchange =
      OwnedResourceOperationAuthorizationExportWorkerBoundary.pendingExchanges.get(
        message.exportOperationId,
      );
    if (exchange === undefined) return;

    OwnedResourceOperationAuthorizationExportWorkerBoundary.pendingExchanges.delete(
      message.exportOperationId,
    );
    exchange.reject(new Error(message.message));
  }
}
