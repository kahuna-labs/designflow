import { randomUUID } from "node:crypto";
import { BackendSourceFileStorage } from "../storage/backend-source-file-storage.js";
import type { AccountOwnedResourceAuthorizationProducer } from "../auth/account-owned-resource-authorization-producer.js";
import type { SqliteTransactionScope } from "../db/sqlite-transaction-scope.js";
import type { SQLiteDatastore } from "../db/sqlite-datastore.js";
import type { SavedRevisionRetrievalProcessor } from "../documents/saved-revision-retrieval-processor.js";
import type {
  DesignCompositionSnapshot,
  SavedCompositionPersonalTemplateRecord,
} from "../domain/designModels.js";
import type {
  AccountIdentity,
  PersonalTemplateIdentity,
  SavedRevisionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type {
  CreateTemplateTransportRequest,
  RenameTemplateTransportRequest,
} from "../contracts/transportSchemas.js";

type TemplateOperationCommand =
  | {
      operation: "CREATE_TEMPLATE_FROM_DOCUMENT";
      input: CreateTemplateTransportRequest;
    }
  | {
      operation: "RENAME_TEMPLATE";
      templateId: PersonalTemplateIdentity;
      input: RenameTemplateTransportRequest;
    }
  | {
      operation: "DELETE_TEMPLATE";
      templateId: PersonalTemplateIdentity;
    };

type TemplateAuthorizationOperation =
  | "create_template_from_document"
  | "rename_template"
  | "delete_template";

function unreachable(value: never): never {
  throw new Error(`Unsupported template operation: ${String(value)}`);
}

export class PersonalTemplateProcessor {
  public constructor(
    private readonly authorizationProducer: AccountOwnedResourceAuthorizationProducer,
    private readonly sourceFileStorage: typeof BackendSourceFileStorage,
    private readonly savedRevisionRetrievalProcessor: SavedRevisionRetrievalProcessor,
    private readonly dataStore: SQLiteDatastore,
    private readonly transactionScope: SqliteTransactionScope,
  ) {}

  public async handleTemplateOperation(
    command: TemplateOperationCommand,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    // 
    switch (command.operation) {
      case "CREATE_TEMPLATE_FROM_DOCUMENT":
        return this.createTemplateFromSavedRevision(
          command.input,
          authenticationEvidence,
        );
      case "RENAME_TEMPLATE":
        return this.renameTemplate(
          command.templateId,
          command.input,
          authenticationEvidence,
        );
      case "DELETE_TEMPLATE":
        return this.deleteTemplate(command.templateId, authenticationEvidence);
      default:
        return unreachable(command);
    }
  }

  public async createTemplateFromSavedRevision(
    input: CreateTemplateTransportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    return this.sourceFileStorage.withSourceLifecycleLock(async () => {
      await this.requireOwnedResource(
        authenticationEvidence,
        input.sourceDocumentId,
        "create_template_from_document",
      );

      const name = this.validateTemplateName(input.name);

      const savedRevision =
        await this.savedRevisionRetrievalProcessor.readSavedRevision(
          input.sourceDocumentId,
          input.revisionId,
          authenticationEvidence,
        );

      if (
        savedRevision.documentId !== input.sourceDocumentId ||
        savedRevision.revisionId !== input.revisionId
      ) {
        throw this.unavailableTemplateError();
      }

      const sourceDocument = await this.dataStore.findDocument(
        input.sourceDocumentId,
      );
      if (sourceDocument === null) {
        throw this.unavailableTemplateError();
      }

      const storedRevision = await this.dataStore.findRevision(
        input.sourceDocumentId,
        input.revisionId,
      );
      if (
        storedRevision === null ||
        storedRevision.documentId !== input.sourceDocumentId ||
        storedRevision.revisionId !== input.revisionId
      ) {
        throw this.unavailableTemplateError();
      }

      await this.verifyRevisionSources(
        input.revisionId,
        savedRevision.design,
        sourceDocument.ownerAccountId,
      );

      const createdAt = new Date().toISOString();
      const template: SavedCompositionPersonalTemplateRecord = {
        templateId: randomUUID() as PersonalTemplateIdentity,
        ownerAccountId: sourceDocument.ownerAccountId,
        name,
        design: savedRevision.design,
        createdAt,
        modifiedAt: createdAt,
      };

      await this.transactionScope.runTransaction(async () => {
        await this.dataStore.insertTemplate(template);
      });
    });
  }

  public async renameTemplate(
    templateId: PersonalTemplateIdentity,
    input: RenameTemplateTransportRequest,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    // 
    await this.requireOwnedResource(
      authenticationEvidence,
      templateId,
      "rename_template",
    );

    const name = this.validateTemplateName(input.name);

    await this.transactionScope.runTransaction(async () => {
      const template = await this.dataStore.findTemplate(templateId);
      if (template === null) {
        throw this.unavailableTemplateError();
      }

      await this.dataStore.updateTemplateName(
        templateId,
        name,
        new Date().toISOString(),
      );
    });
  }

  public async deleteTemplate(
    templateId: PersonalTemplateIdentity,
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<void> {
    return this.sourceFileStorage.withSourceLifecycleLock(async () => {
      await this.requireOwnedResource(
        authenticationEvidence,
        templateId,
        "delete_template",
      );

      const sourceIdsToReclaim = await this.transactionScope.runTransaction(
        async () => {
          const template = await this.dataStore.findTemplate(templateId);
          if (template === null) {
            throw this.unavailableTemplateError();
          }

          const sources =
            await this.dataStore.listImageSourcesByTemplate(templateId);

          await this.dataStore.deleteTemplate(templateId);

          const unreferencedSourceIds = [];
          for (const source of sources) {
            const retained =
              await this.dataStore.hasRetainedImageSourceReferences(
                source.sourceId,
              );
            if (!retained) {
              unreferencedSourceIds.push(source.sourceId);
            }
          }

          return unreferencedSourceIds;
        },
      );

      for (const sourceId of sourceIdsToReclaim) {
        await this.sourceFileStorage.removeUnreferencedSource(sourceId);
      }
    });
  }

  private async requireOwnedResource(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
    resourceId: string,
    operationIdentifier: TemplateAuthorizationOperation,
  ): Promise<void> {
    const decision =
      await this.authorizationProducer.AuthorizeOwnedResourceOperation(
        authenticationEvidence,
        resourceId,
        operationIdentifier,
      );

    if (decision !== "permitted") {
      throw this.unavailableTemplateError();
    }
  }

  private async verifyRevisionSources(
    revisionId: SavedRevisionIdentity,
    design: DesignCompositionSnapshot,
    ownerAccountId: AccountIdentity,
  ): Promise<void> {
    const sources = await this.dataStore.listImageSourcesByRevision(revisionId);
    const expectedSourceIds = [...design.imageSourceIds].sort();
    const actualSourceIds = sources.map((source) => source.sourceId).sort();

    if (
      JSON.stringify(expectedSourceIds) !== JSON.stringify(actualSourceIds) ||
      sources.some((source) => source.ownerAccountId !== ownerAccountId)
    ) {
      throw this.unavailableTemplateError();
    }
  }

  private validateTemplateName(name: string): string {
    const normalizedName = name.trim();
    if (normalizedName.length === 0) {
      throw new Error("Template name must not be empty.");
    }

    return normalizedName;
  }

  private unavailableTemplateError(): Error {
    return new Error("The requested template operation is unavailable.");
  }
}

// 
