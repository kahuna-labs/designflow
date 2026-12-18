import { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import type { DocumentLibraryTransportRow } from "../contracts/transportSchemas.js";
import type {
  AccountIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import { SQLiteDatastore } from "../db/sqlite-datastore.js";

class DocumentLibraryAccessDeniedError extends Error {
  public readonly statusCode = 403;
  public readonly code = "FORBIDDEN";

  public constructor() {
    super("The request is not permitted.");
    this.name = "DocumentLibraryAccessDeniedError";
  }
}

export class DocumentLibraryRetrievalProcessor {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly dataStore: SQLiteDatastore,
  ) {}

  public async retrieveCandidates(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    authenticatedAccountId: AccountIdentity,
  ): Promise<DocumentLibraryTransportRow[]> {
    const decision =
      await this.authorizationProducer.AuthorizeAuthenticatedAccountOperation(
        authenticationEvidence,
        "read_document_collection",
      );

    if (decision !== "permitted") {
      throw new DocumentLibraryAccessDeniedError();
    }

    const candidates =
      await this.dataStore.listDocumentsByOwner(authenticatedAccountId);
    const ownedCandidates = candidates.filter(
      (candidate) =>
        candidate.document.ownerAccountId === authenticatedAccountId,
    );

    return ownedCandidates.map((candidate) => ({
      documentId: candidate.document.documentId,
      name: candidate.document.name,
      modifiedAt: candidate.document.modifiedAt,
      pageCount: candidate.currentRevision.design.pages.length,
      previewAvailable: candidate.previewAvailable,
    }));
  }
}

// 
