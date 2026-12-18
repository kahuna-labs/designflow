import type { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import type { ExportWorkerAuthorizationDecision, ExportWorkerAuthorizationRequest } from "../contracts/exportContracts.js";
import type { OwnedResourceOperationDecision } from "../domain/primitives.js";

export class ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
  ) {}

  public async AuthorizeOwnedResourceOperation(
    request: ExportWorkerAuthorizationRequest,
  ): Promise<ExportWorkerAuthorizationDecision> {
    // 
    const decision: OwnedResourceOperationDecision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        request.authenticationEvidence,
        request.resourceId,
        request.operationIdentifier,
      );

    return {
      type: "authorization_decision",
      exportOperationId: request.exportOperationId,
      decision,
    };
  }
}

// 
