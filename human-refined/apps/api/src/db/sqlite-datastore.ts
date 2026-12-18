import { normalizeMaskHierarchy } from "../../../../packages/design-core/scene/normalize-mask-hierarchy.js";
import { Buffer } from "node:buffer";
import { resourceBudgets } from "../../../../packages/design-core/resources/resource-budgets.js";
import type Database from "better-sqlite3";
import type {
  AccountSessionRecord,
  AccountOwnedImmutableImageSourceRecord,
  OwnedAccountCredentialRecord,
} from "../domain/accountModels.js";
import type {
  ImmutableSavedDesignRevisionRecord,
  PersonalDocumentRevisionAggregate,
  PersonalEditableDesignDocumentAggregate,
  SavedCompositionPersonalTemplateRecord,
} from "../domain/designModels.js";
import type { ImportedDocumentTransportResponse } from "../contracts/transportSchemas.js";
import type {
  AccountIdentity,
  AccountSessionIdentity,
  AccountSessionLifecycleState,
  AuthoredDocumentIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
  PersonalTemplateIdentity,
  SavedRevisionIdentity,
} from "../domain/primitives.js";
import { SqliteTransactionScope } from "./sqlite-transaction-scope.js";

interface AccountRow {
  account_id: string;
  email: string;
  normalized_email: string;
  password_scheme: "argon2id";
  password_salt: Uint8Array;
  password_digest: Uint8Array;
  password_memory_kib: number;
  password_passes: number;
}

interface SessionRow {
  session_id: string;
  account_id: string;
  token_verifier: Uint8Array;
  state: AccountSessionLifecycleState;
}

interface DocumentRow {
  document_id: string;
  owner_account_id: string;
  name: string;
  current_revision_id: string;
  created_at: string;
  modified_at: string;
}

interface RevisionRow {
  revision_id: string;
  document_id: string;
  revision_number: number;
  design_json: string;
  created_at: string;
}

interface CurrentRevisionRow {
  current_revision_id: string;
  revision_number: number;
}

interface DocumentLibraryRow extends DocumentRow {
  preview_available: number;
  revision_id: string;
  revision_document_id: string;
  revision_number: number;
  design_json: string;
  revision_created_at: string;
}

interface ImageSourceRow {
  source_id: string;
  owner_account_id: string;
  filename: string;
  media_type: ImageSourceMediaType;
  byte_size: number;
  width: number;
  height: number;
  sha256: string;
}

interface TemplateRow {
  template_id: string;
  owner_account_id: string;
  name: string;
  design_json: string;
  created_at: string;
  modified_at: string;
}

interface SourceUsageRow {
  committed_bytes: number;
}

interface RetainedReferenceRow {
  retained: number;
}

interface PackageImportPersistenceInput {
  document: PersonalEditableDesignDocumentAggregate;
  revision: ImmutableSavedDesignRevisionRecord;
  sources: AccountOwnedImmutableImageSourceRecord[];
}

const maxCommittedDistinctSourceBytesPerAccount = resourceBudgets.maxAccountStorageBytes;

export class AccountImageSourceQuotaExceededError extends Error {
  public constructor() {
    super("The account has reached its image-source storage quota.");
    this.name = "AccountImageSourceQuotaExceededError";
  }
}

export class SQLiteDatastore {
  private readonly connection: Database.Database;
  private readonly transactionScope: SqliteTransactionScope;

  public constructor(
    connection: Database.Database,
    transactionScope: SqliteTransactionScope,
  ) {
    this.connection = connection;
    this.transactionScope = transactionScope;
  }

  public async findAccountByNormalizedEmail(
    normalizedEmail: string,
  ): Promise<OwnedAccountCredentialRecord | null> {
    const row = this.connection
      .prepare(
        `SELECT account_id, email, normalized_email, password_scheme,
                password_salt, password_digest, password_memory_kib, password_passes
         FROM accounts
         WHERE normalized_email = ?`,
      )
      .get(normalizedEmail) as AccountRow | undefined;

    return row === undefined ? null : this.accountFromRow(row);
  }

  public async findAccountById(
    accountId: AccountIdentity,
  ): Promise<OwnedAccountCredentialRecord | null> {
    const row = this.connection
      .prepare(
        `SELECT account_id, email, normalized_email, password_scheme,
                password_salt, password_digest, password_memory_kib, password_passes
         FROM accounts
         WHERE account_id = ?`,
      )
      .get(accountId) as AccountRow | undefined;

    return row === undefined ? null : this.accountFromRow(row);
  }

  // 
  public createAccountRecord(
    accountRecord: OwnedAccountCredentialRecord,
  ): Promise<void> {
    return this.withTransaction(() => {
      const verifier = accountRecord.passwordVerifier;
      this.connection
        .prepare(
          `INSERT INTO accounts (
             account_id, email, normalized_email, password_scheme,
             password_salt, password_digest, password_memory_kib, password_passes
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          accountRecord.accountId,
          accountRecord.email,
          accountRecord.normalizedEmail,
          verifier.scheme,
          Buffer.from(verifier.salt),
          Buffer.from(verifier.digest),
          verifier.memoryKiB,
          verifier.passes,
        );
    });
  }

  public async findActiveSessionByTokenVerifier(
    tokenVerifier: Uint8Array,
  ): Promise<AccountSessionRecord | null> {
    const row = this.connection
      .prepare(
        `SELECT session_id, account_id, token_verifier, state
         FROM account_sessions
         WHERE token_verifier = ? AND state = 'active'`,
      )
      .get(Buffer.from(tokenVerifier)) as SessionRow | undefined;

    return row === undefined ? null : this.sessionFromRow(row);
  }

  public insertSession(session: AccountSessionRecord): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `INSERT INTO account_sessions (session_id, account_id, token_verifier, state)
           VALUES (?, ?, ?, ?)`,
        )
        .run(
          session.sessionId,
          session.accountId,
          Buffer.from(session.tokenVerifier),
          session.state,
        );
    });
  }

  // 
  public revokeSession(sessionId: AccountSessionIdentity): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `UPDATE account_sessions
           SET state = 'revoked'
           WHERE session_id = ? AND state = 'active'`,
        )
        .run(sessionId);
    });
  }

  public async findDocumentOwner(
    documentId: AuthoredDocumentIdentity,
  ): Promise<AccountIdentity | null> {
    const row = this.connection
      .prepare(`SELECT owner_account_id FROM documents WHERE document_id = ?`)
      .get(documentId) as { owner_account_id: string } | undefined;

    return row === undefined ? null : (row.owner_account_id as AccountIdentity);
  }

  public async findImageSourceOwner(
    sourceId: ImageSourceIdentity,
  ): Promise<AccountIdentity | null> {
    const row = this.connection
      .prepare(`SELECT owner_account_id FROM image_sources WHERE source_id = ?`)
      .get(sourceId) as { owner_account_id: string } | undefined;

    return row === undefined ? null : (row.owner_account_id as AccountIdentity);
  }

  public async findTemplateOwner(
    templateId: PersonalTemplateIdentity,
  ): Promise<AccountIdentity | null> {
    const row = this.connection
      .prepare(`SELECT owner_account_id FROM personal_templates WHERE template_id = ?`)
      .get(templateId) as { owner_account_id: string } | undefined;

    return row === undefined ? null : (row.owner_account_id as AccountIdentity);
  }

  public async listDocumentsByOwner(
    ownerAccountId: AccountIdentity,
  ): Promise<
    Array<PersonalDocumentRevisionAggregate & { previewAvailable: boolean }>
  > {
    const rows = this.connection
      .prepare(
        `SELECT d.document_id, d.owner_account_id, d.name, d.current_revision_id,
                d.created_at, d.modified_at, d.preview_available,
                r.revision_id, r.document_id AS revision_document_id,
                r.revision_number, r.design_json, r.created_at AS revision_created_at
         FROM documents AS d
         JOIN document_revisions AS r
           ON r.document_id = d.document_id
          AND r.revision_id = d.current_revision_id
         WHERE d.owner_account_id = ?`,
      )
      .all(ownerAccountId) as DocumentLibraryRow[];

    return rows.map((row) => ({
      document: this.documentFromRow(row),
      currentRevision: this.revisionFromRow({
        revision_id: row.revision_id,
        document_id: row.revision_document_id,
        revision_number: row.revision_number,
        design_json: row.design_json,
        created_at: row.revision_created_at,
      }),
      previewAvailable: row.preview_available === 1,
    }));
  }

  public async findDocument(
    documentId: AuthoredDocumentIdentity,
  ): Promise<PersonalEditableDesignDocumentAggregate | null> {
    const row = this.connection
      .prepare(
        `SELECT document_id, owner_account_id, name, current_revision_id,
                created_at, modified_at
         FROM documents
         WHERE document_id = ?`,
      )
      .get(documentId) as DocumentRow | undefined;

    return row === undefined ? null : this.documentFromRow(row);
  }

  public async findCurrentRevision(
    documentId: AuthoredDocumentIdentity,
  ): Promise<ImmutableSavedDesignRevisionRecord | null> {
    const row = this.connection
      .prepare(
        `SELECT r.revision_id, r.document_id, r.revision_number,
                r.design_json, r.created_at
         FROM documents AS d
         JOIN document_revisions AS r
           ON r.document_id = d.document_id
          AND r.revision_id = d.current_revision_id
         WHERE d.document_id = ?`,
      )
      .get(documentId) as RevisionRow | undefined;

    return row === undefined ? null : this.revisionFromRow(row);
  }

  public async findRevision(
    documentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
  ): Promise<ImmutableSavedDesignRevisionRecord | null> {
    const row = this.connection
      .prepare(
        `SELECT revision_id, document_id, revision_number, design_json, created_at
         FROM document_revisions
         WHERE document_id = ? AND revision_id = ?`,
      )
      .get(documentId, revisionId) as RevisionRow | undefined;

    return row === undefined ? null : this.revisionFromRow(row);
  }

  public async findRevisionOwner(
    revisionId: SavedRevisionIdentity,
  ): Promise<AccountIdentity | null> {
    const row = this.connection
      .prepare(
        `SELECT d.owner_account_id
         FROM document_revisions AS r
         JOIN documents AS d ON d.document_id = r.document_id
         WHERE r.revision_id = ?`,
      )
      .get(revisionId) as { owner_account_id: string } | undefined;

    return row === undefined ? null : (row.owner_account_id as AccountIdentity);
  }

  public insertDocumentWithInitialRevision(
    document: PersonalEditableDesignDocumentAggregate,
    revision: ImmutableSavedDesignRevisionRecord,
  ): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `INSERT INTO documents (
             document_id, owner_account_id, name, current_revision_id, created_at, modified_at
           ) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          document.documentId,
          document.ownerAccountId,
          document.name,
          document.currentRevisionId,
          document.createdAt,
          document.modifiedAt,
        );

      this.connection
        .prepare(
          `INSERT INTO document_revisions (
             revision_id, document_id, revision_number, design_json, created_at
           ) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          revision.revisionId,
          revision.documentId,
          revision.revisionNumber,
          JSON.stringify(revision.design),
          revision.createdAt,
        );

      this.insertImageReferences(
        "document_image_sources",
        "document_id",
        document.documentId,
        revision.design.imageSourceIds,
      );
      this.insertImageReferences(
        "revision_image_sources",
        "revision_id",
        revision.revisionId,
        revision.design.imageSourceIds,
      );
    });
  }

  // 
  public insertRevisionIfCurrent(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    revision: ImmutableSavedDesignRevisionRecord,
  ): Promise<SavedRevisionIdentity | null> {
    return this.withTransaction(() => {
      if (revision.documentId !== documentId) {
        throw new Error("The revision document identity does not match the requested document.");
      }

      const current = this.connection
        .prepare(
          `SELECT d.current_revision_id, r.revision_number
           FROM documents AS d
           JOIN document_revisions AS r
             ON r.document_id = d.document_id
            AND r.revision_id = d.current_revision_id
           WHERE d.document_id = ?`,
        )
        .get(documentId) as CurrentRevisionRow | undefined;

      if (current === undefined || current.current_revision_id !== baseRevisionId) {
        return null;
      }

      if (revision.revisionNumber !== current.revision_number + 1) {
        throw new Error("The revision number must immediately follow the current revision.");
      }

      this.connection
        .prepare(
          `INSERT INTO document_revisions (
             revision_id, document_id, revision_number, design_json, created_at
           ) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          revision.revisionId,
          documentId,
          revision.revisionNumber,
          JSON.stringify(revision.design),
          revision.createdAt,
        );

      const update = this.connection
        .prepare(
          `UPDATE documents
           SET current_revision_id = ?, modified_at = ?
           WHERE document_id = ? AND current_revision_id = ?`,
        )
        .run(revision.revisionId, revision.createdAt, documentId, baseRevisionId);

      if (update.changes !== 1) {
        throw new Error("The document revision changed while the save was being committed.");
      }

      // document_image_sources is the owner's current asset collection. Saving
      // a revision changes design references, but only an authorized explicit
      // image-source removal changes that collection.
      this.insertImageReferences(
        "revision_image_sources",
        "revision_id",
        revision.revisionId,
        revision.design.imageSourceIds,
      );

      this.connection
        .prepare(
          `DELETE FROM document_revisions
           WHERE document_id = ?
             AND revision_id NOT IN (
               SELECT revision_id
               FROM document_revisions
               WHERE document_id = ?
               ORDER BY revision_number DESC
               LIMIT 20
             )`,
        )
        .run(documentId, documentId);

      return revision.revisionId;
    });
  }

  public updateDocumentName(
    documentId: AuthoredDocumentIdentity,
    name: string,
    modifiedAt: string,
  ): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `UPDATE documents
           SET name = ?, modified_at = ?
           WHERE document_id = ?`,
        )
        .run(name, modifiedAt, documentId);
    });
  }

  public deleteDocument(documentId: AuthoredDocumentIdentity): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(`DELETE FROM documents WHERE document_id = ?`)
        .run(documentId);
    });
  }

  public async listImageSourcesByDocument(
    documentId: AuthoredDocumentIdentity,
  ): Promise<AccountOwnedImmutableImageSourceRecord[]> {
    return this.listImageSources(
      `SELECT s.source_id, s.owner_account_id, s.filename, s.media_type,
              s.byte_size, s.width, s.height, s.sha256
       FROM document_image_sources AS ref
       JOIN image_sources AS s ON s.source_id = ref.source_id
       WHERE ref.document_id = ?`,
      documentId,
    );
  }

  public async listImageSourcesByDocumentHistory(
    documentId: AuthoredDocumentIdentity,
  ): Promise<AccountOwnedImmutableImageSourceRecord[]> {
    const rows = this.connection
      .prepare(
        `SELECT s.source_id, s.owner_account_id, s.filename, s.media_type,
                s.byte_size, s.width, s.height, s.sha256
         FROM document_image_sources AS ref
         JOIN image_sources AS s ON s.source_id = ref.source_id
         WHERE ref.document_id = ?
         UNION
         SELECT s.source_id, s.owner_account_id, s.filename, s.media_type,
                s.byte_size, s.width, s.height, s.sha256
         FROM revision_image_sources AS ref
         JOIN document_revisions AS r ON r.revision_id = ref.revision_id
         JOIN image_sources AS s ON s.source_id = ref.source_id
         WHERE r.document_id = ?`,
      )
      .all(documentId, documentId) as ImageSourceRow[];

    return rows.map((row) => this.imageSourceFromRow(row));
  }

  public async listImageSourcesByRevision(
    revisionId: SavedRevisionIdentity,
  ): Promise<AccountOwnedImmutableImageSourceRecord[]> {
    return this.listImageSources(
      `SELECT s.source_id, s.owner_account_id, s.filename, s.media_type,
              s.byte_size, s.width, s.height, s.sha256
       FROM revision_image_sources AS ref
       JOIN image_sources AS s ON s.source_id = ref.source_id
       WHERE ref.revision_id = ?`,
      revisionId,
    );
  }

  public async listImageSourcesByTemplate(
    templateId: PersonalTemplateIdentity,
  ): Promise<AccountOwnedImmutableImageSourceRecord[]> {
    return this.listImageSources(
      `SELECT s.source_id, s.owner_account_id, s.filename, s.media_type,
              s.byte_size, s.width, s.height, s.sha256
       FROM template_image_sources AS ref
       JOIN image_sources AS s ON s.source_id = ref.source_id
       WHERE ref.template_id = ?`,
      templateId,
    );
  }

  public async findImageSource(
    sourceId: ImageSourceIdentity,
  ): Promise<AccountOwnedImmutableImageSourceRecord | null> {
    const row = this.connection
      .prepare(
        `SELECT source_id, owner_account_id, filename, media_type,
                byte_size, width, height, sha256
         FROM image_sources
         WHERE source_id = ?`,
      )
      .get(sourceId) as ImageSourceRow | undefined;

    return row === undefined ? null : this.imageSourceFromRow(row);
  }

  public async committedDistinctSourceBytesByOwner(
    ownerAccountId: AccountIdentity,
  ): Promise<number> {
    const row = this.connection
      .prepare(
        `SELECT COALESCE(SUM(s.byte_size), 0) AS committed_bytes
         FROM image_sources AS s
         WHERE s.owner_account_id = ?
           AND (
             EXISTS (
               SELECT 1 FROM document_image_sources AS d
               WHERE d.source_id = s.source_id
             )
             OR EXISTS (
               SELECT 1 FROM revision_image_sources AS r
               WHERE r.source_id = s.source_id
             )
             OR EXISTS (
               SELECT 1 FROM template_image_sources AS t
               WHERE t.source_id = s.source_id
             )
           )`,
      )
      .get(ownerAccountId) as SourceUsageRow;

    return row.committed_bytes;
  }

  public insertImageSourceAndDocumentReference(
    source: AccountOwnedImmutableImageSourceRecord,
    documentId: AuthoredDocumentIdentity,
  ): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `INSERT INTO image_sources (
             source_id, owner_account_id, filename, media_type,
             byte_size, width, height, sha256
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          source.sourceId,
          source.ownerAccountId,
          source.filename,
          source.mediaType,
          source.byteSize,
          source.width,
          source.height,
          source.sha256,
        );

      this.connection
        .prepare(
          `INSERT INTO document_image_sources (document_id, source_id)
           VALUES (?, ?)`,
        )
        .run(documentId, source.sourceId);
    });
  }

  // 
  public removeDocumentAssetReference(
    documentId: AuthoredDocumentIdentity,
    sourceId: ImageSourceIdentity,
  ): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `DELETE FROM document_image_sources
           WHERE document_id = ? AND source_id = ?`,
        )
        .run(documentId, sourceId);
    });
  }

  public async hasRetainedImageSourceReferences(
    sourceId: ImageSourceIdentity,
  ): Promise<boolean> {
    const row = this.connection
      .prepare(
        `SELECT EXISTS (
           SELECT 1 FROM document_image_sources WHERE source_id = ?
           UNION ALL
           SELECT 1 FROM revision_image_sources WHERE source_id = ?
           UNION ALL
           SELECT 1 FROM template_image_sources WHERE source_id = ?
         ) AS retained`,
      )
      .get(sourceId, sourceId, sourceId) as RetainedReferenceRow;

    return row.retained === 1;
  }

  public async listTemplatesByOwner(
    ownerAccountId: AccountIdentity,
  ): Promise<SavedCompositionPersonalTemplateRecord[]> {
    const rows = this.connection
      .prepare(
        `SELECT template_id, owner_account_id, name, design_json, created_at, modified_at
         FROM personal_templates
         WHERE owner_account_id = ?`,
      )
      .all(ownerAccountId) as TemplateRow[];

    return rows.map((row) => this.templateFromRow(row));
  }

  public async findTemplate(
    templateId: PersonalTemplateIdentity,
  ): Promise<SavedCompositionPersonalTemplateRecord | null> {
    const row = this.connection
      .prepare(
        `SELECT template_id, owner_account_id, name, design_json, created_at, modified_at
         FROM personal_templates
         WHERE template_id = ?`,
      )
      .get(templateId) as TemplateRow | undefined;

    return row === undefined ? null : this.templateFromRow(row);
  }

  // 
  public insertTemplate(
    template: SavedCompositionPersonalTemplateRecord,
  ): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `INSERT INTO personal_templates (
             template_id, owner_account_id, name, design_json, created_at, modified_at
           ) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          template.templateId,
          template.ownerAccountId,
          template.name,
          JSON.stringify(template.design),
          template.createdAt,
          template.modifiedAt,
        );

      this.insertImageReferences(
        "template_image_sources",
        "template_id",
        template.templateId,
        template.design.imageSourceIds,
      );
    });
  }

  // 
  public updateTemplateName(
    templateId: PersonalTemplateIdentity,
    name: string,
    modifiedAt: string,
  ): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(
          `UPDATE personal_templates
           SET name = ?, modified_at = ?
           WHERE template_id = ?`,
        )
        .run(name, modifiedAt, templateId);
    });
  }

  // 
  public deleteTemplate(templateId: PersonalTemplateIdentity): Promise<void> {
    return this.withTransaction(() => {
      this.connection
        .prepare(`DELETE FROM personal_templates WHERE template_id = ?`)
        .run(templateId);
    });
  }

  // 
  public commitPackageImport(
    validatedImport: PackageImportPersistenceInput,
    stagedSources: readonly { sourceId: ImageSourceIdentity }[],
  ): Promise<ImportedDocumentTransportResponse> {
    const { document, revision, sources } = validatedImport;
    const sourceIds = new Set(sources.map((source) => source.sourceId));
    const stagedSourceIds = new Set(
      stagedSources.map((source) => source.sourceId),
    );
    const designSourceIds = revision.design.imageSourceIds;

    if (
      document.currentRevisionId !== revision.revisionId ||
      revision.documentId !== document.documentId ||
      revision.revisionNumber !== 1
    ) {
      throw new Error("The package import document and initial revision do not match.");
    }

    if (
      sourceIds.size !== sources.length ||
      stagedSources.length !== sources.length ||
      stagedSourceIds.size !== stagedSources.length ||
      sources.some(
        (source) =>
          source.ownerAccountId !== document.ownerAccountId ||
          !stagedSourceIds.has(source.sourceId),
      )
    ) {
      throw new Error("The package import source and staged-source sets do not match.");
    }

    if (
      designSourceIds.length !== sourceIds.size ||
      new Set(designSourceIds).size !== designSourceIds.length ||
      designSourceIds.some((sourceId) => !sourceIds.has(sourceId))
    ) {
      throw new Error("The package import design and source records do not match.");
    }

    return this.withTransaction(async () => {
      const committedBytes =
        await this.committedDistinctSourceBytesByOwner(document.ownerAccountId);
      const importedBytes = sources.reduce(
        (total, source) => total + source.byteSize,
        0,
      );

      if (
        committedBytes + importedBytes >
        maxCommittedDistinctSourceBytesPerAccount
      ) {
        throw new AccountImageSourceQuotaExceededError();
      }

      const insertSource = this.connection.prepare(
        `INSERT INTO image_sources (
           source_id, owner_account_id, filename, media_type,
           byte_size, width, height, sha256
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const source of sources) {
        insertSource.run(
          source.sourceId,
          source.ownerAccountId,
          source.filename,
          source.mediaType,
          source.byteSize,
          source.width,
          source.height,
          source.sha256,
        );
      }

      await this.insertDocumentWithInitialRevision(document, revision);

      return {
        documentId: document.documentId,
        name: document.name,
        revisionId: revision.revisionId,
        design: revision.design,
      };
    });
  }

  private async withTransaction<T>(
    operation: () => T | Promise<T>,
  ): Promise<T> {
    return this.transactionScope.runTransaction(async () => operation());
  }

  private insertImageReferences(
    table:
      | "document_image_sources"
      | "revision_image_sources"
      | "template_image_sources",
    keyColumn: "document_id" | "revision_id" | "template_id",
    key: string,
    sourceIds: ImageSourceIdentity[],
  ): void {
    const insert = this.connection.prepare(
      `INSERT INTO ${table} (${keyColumn}, source_id) VALUES (?, ?)`,
    );

    for (const sourceId of sourceIds) {
      insert.run(key, sourceId);
    }
  }

  private async listImageSources(
    query: string,
    key: AuthoredDocumentIdentity | SavedRevisionIdentity | PersonalTemplateIdentity,
  ): Promise<AccountOwnedImmutableImageSourceRecord[]> {
    const rows = this.connection.prepare(query).all(key) as ImageSourceRow[];
    return rows.map((row) => this.imageSourceFromRow(row));
  }

  private accountFromRow(row: AccountRow): OwnedAccountCredentialRecord {
    return {
      accountId: row.account_id as AccountIdentity,
      email: row.email,
      normalizedEmail: row.normalized_email,
      passwordVerifier: {
        scheme: row.password_scheme,
        salt: row.password_salt,
        digest: row.password_digest,
        memoryKiB: row.password_memory_kib,
        passes: row.password_passes,
      },
    };
  }

  private sessionFromRow(row: SessionRow): AccountSessionRecord {
    return {
      sessionId: row.session_id as AccountSessionIdentity,
      accountId: row.account_id as AccountIdentity,
      tokenVerifier: row.token_verifier,
      state: row.state,
    };
  }

  private documentFromRow(row: DocumentRow): PersonalEditableDesignDocumentAggregate {
    return {
      documentId: row.document_id as AuthoredDocumentIdentity,
      ownerAccountId: row.owner_account_id as AccountIdentity,
      name: row.name,
      currentRevisionId: row.current_revision_id as SavedRevisionIdentity,
      createdAt: row.created_at,
      modifiedAt: row.modified_at,
    };
  }

  private revisionFromRow(row: RevisionRow): ImmutableSavedDesignRevisionRecord {
    return {
      revisionId: row.revision_id as SavedRevisionIdentity,
      documentId: row.document_id as AuthoredDocumentIdentity,
      revisionNumber: row.revision_number,
      design: normalizeMaskHierarchy(JSON.parse(row.design_json) as import("../domain/designModels.js").DesignCompositionSnapshot),
      createdAt: row.created_at,
    };
  }

  private imageSourceFromRow(
    row: ImageSourceRow,
  ): AccountOwnedImmutableImageSourceRecord {
    return {
      sourceId: row.source_id as ImageSourceIdentity,
      ownerAccountId: row.owner_account_id as AccountIdentity,
      filename: row.filename,
      mediaType: row.media_type,
      byteSize: row.byte_size,
      width: row.width,
      height: row.height,
      sha256: row.sha256,
    };
  }

  private templateFromRow(
    row: TemplateRow,
  ): SavedCompositionPersonalTemplateRecord {
    return {
      templateId: row.template_id as PersonalTemplateIdentity,
      ownerAccountId: row.owner_account_id as AccountIdentity,
      name: row.name,
      design: normalizeMaskHierarchy(JSON.parse(row.design_json) as import("../domain/designModels.js").DesignCompositionSnapshot),
      createdAt: row.created_at,
      modifiedAt: row.modified_at,
    };
  }
}
