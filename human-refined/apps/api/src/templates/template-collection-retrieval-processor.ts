import type { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import type { TemplateCandidateTransportRow } from "../contracts/transportSchemas.js";
import type {
  OwnedResourceOperationDecision,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type { SQLiteDatastore } from "../db/sqlite-datastore.js";

export class TemplateCollectionRetrievalProcessor {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly dataStore: SQLiteDatastore,
  ) {}

  //
  public async retrieveCandidates(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<TemplateCandidateTransportRow[]> {
    const authorizationDecision: OwnedResourceOperationDecision =
      await this.authorizationProducer.AuthorizeAuthenticatedAccountOperation(
        authenticationEvidence,
        "read_template_collection",
      );

    if (authorizationDecision !== "permitted") {
      throw new Error("Template collection access is denied.");
    }

    const ownerAccountId =
      await this.authorizationProducer.resolveAuthenticatedAccountId(
        authenticationEvidence,
      );

    if (ownerAccountId === null) {
      throw new Error("Template collection access is denied.");
    }

    const templates = await this.dataStore.listTemplatesByOwner(
      ownerAccountId,
    );

    return templates.map((template) => ({
      templateId: template.templateId,
      name: template.name,
    }));
  }
}

//
