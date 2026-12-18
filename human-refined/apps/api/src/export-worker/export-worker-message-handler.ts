import { ExportRenderingProcessor } from "./export-rendering-processor.js";
import { OwnedResourceOperationAuthorizationExportWorkerBoundary } from "./owned-resource-operation-authorization-export-worker-boundary.js";
import type {
  ExportWorkerAuthorizationDecision,
  ExportWorkerAuthorizationError,
  ExportWorkerRenderRequestMessage,
} from "../../../../packages/design-core/types/export-worker-contracts.js";

export class ExportWorkerMessageHandler {
  static dispatchMessage(
    message:
      | ExportWorkerRenderRequestMessage
      | ExportWorkerAuthorizationDecision
      | ExportWorkerAuthorizationError,
  ): void {
    if (message.type === "render_request") {
      //  Forward the captured render request unchanged to the rendering processor.
      void ExportRenderingProcessor.renderRequested(message);
      return;
    }

    if (message.type === "authorization_decision") {
      //  Deliver the correlated authorization decision unchanged to its boundary.
      OwnedResourceOperationAuthorizationExportWorkerBoundary.receiveAuthorizationDecision(message);
      return;
    }

    if (message.type === "authorization_error") {
      OwnedResourceOperationAuthorizationExportWorkerBoundary.receiveAuthorizationError(message);
    }
  }
}

// 
