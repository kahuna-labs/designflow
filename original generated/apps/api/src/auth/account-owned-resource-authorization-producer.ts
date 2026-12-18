import type { SQLiteDatastore } from "../db/sqlite-datastore.js";
import type { AccountAuthenticationProducer } from "./account-authentication-producer.js";
import type {
  AccountIdentity,
  AuthoredDocumentIdentity,
  ImageSourceIdentity,
  OwnedResourceOperationDecision,
  PersonalTemplateIdentity,
  ServerValidatedAuthenticationEvidence,
  SavedRevisionIdentity,
} from "../domain/primitives.js";

type OwnedResourceKind =
  | "document"
  | "image-source"
  | "personal-template"
  | "saved-revision";

export class AccountOwnedResourceAuthorizationProducer {
  public constructor(
    private readonly dataStore: SQLiteDatastore,
    private readonly authenticationProducer: AccountAuthenticationProducer,
  ) {}

  // 
  public async AuthorizeOwnedResourceOperation(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    resourceId: string,
    operationIdentifier: string,
  ): Promise<OwnedResourceOperationDecision> {
    const resourceKind = this.resourceKindFor(operationIdentifier);

    if (resourceKind === null) {
      return "denied";
    }

    const authenticatedAccountId =
      await this.resolveAuthenticatedAccountId(authenticationEvidence);

    if (authenticatedAccountId === null) {
      return "denied";
    }

    const resourceOwnerAccountId = await this.readResourceOwner(
      resourceKind,
      resourceId,
    );

    return resourceOwnerAccountId === authenticatedAccountId
      ? "permitted"
      : "denied";
  }

  // 
  public async AuthorizeAuthenticatedAccountOperation(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    operationIdentifier: string,
  ): Promise<OwnedResourceOperationDecision> {
    // This entry point is for account-scoped operations; no role or per-operation
    // capability policy is declared.
    void operationIdentifier;

    const authenticatedAccountId =
      await this.resolveAuthenticatedAccountId(authenticationEvidence);

    return authenticatedAccountId === null ? "denied" : "permitted";
  }

  private resourceKindFor(
    operationIdentifier: string,
  ): OwnedResourceKind | null {
    switch (operationIdentifier) {
      case "read_document":
      case "save_document":
      case "rename_document":
      case "duplicate_document":
      case "delete_document":
      case "export_design":
      case "EXPORT_PACKAGE":
      case "create_template_from_document":
      case "add_image_source_to_document":
        return "document";

      case "create_document_from_template":
      case "rename_template":
      case "delete_template":
        return "personal-template";

      case "read_source_metadata":
      case "read_image_source_bytes":
      case "remove_image_source":
        return "image-source";

      case "read_saved_revision":
        return "saved-revision";

      default:
        return null;
    }
  }

  private async readResourceOwner(
    resourceKind: OwnedResourceKind,
    resourceId: string,
  ): Promise<AccountIdentity | null> {
    switch (resourceKind) {
      case "document":
        return this.dataStore.findDocumentOwner(
          resourceId as AuthoredDocumentIdentity,
        );

      case "image-source":
        return this.dataStore.findImageSourceOwner(
          resourceId as ImageSourceIdentity,
        );

      case "personal-template":
        return this.dataStore.findTemplateOwner(
          resourceId as PersonalTemplateIdentity,
        );

      case "saved-revision":
        return this.dataStore.findRevisionOwner(
          resourceId as SavedRevisionIdentity,
        );
    }
  }

  // Owner-filtered account collection reads need the authenticated identity after the access decision.
  public async resolveAuthenticatedAccountId(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<AccountIdentity | null> {
    return this.authenticationProducer.resolveAuthenticatedAccountId(
      authenticationEvidence,
    );
  }
}

//
