import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { strToU8, zipSync } from "fflate";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { BackendRuntimeBootstrap } from "../apps/api/src/backend-runtime-bootstrap.js";
import type { DesignCompositionSnapshot } from "../apps/api/src/domain/designModels.js";
import type { ImageSourceIdentity } from "../apps/api/src/domain/primitives.js";
import {
  encodePortablePackage,
  PORTABLE_PACKAGE_FORMAT,
  PORTABLE_PACKAGE_VERSION,
  portablePackageAssetId,
  type PortablePackageManifest,
} from "../apps/api/src/packages/portable-package-format.js";
import { PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES } from "../apps/api/src/validation/boundaryRules.js";
import { SESSION_COOKIE_NAME } from "../apps/api/src/auth/fastify-session-cookie-adapter.js";

const SAME_ORIGIN_HEADERS = {
  origin: "http://localhost:5173",
  host: "localhost:5173",
};

interface ImportedDocumentResponse {
  documentId: string;
  name: string;
  revisionId: string;
  design: DesignCompositionSnapshot;
}

interface SourceRow {
  source_id: string;
  byte_size: number;
}

interface RevisionRow {
  document_id: string;
  revision_id: string;
  revision_number: number;
  design_json: string;
}

function readOwnerSources(databasePath: string, ownerId: string): SourceRow[] {
  const database = new Database(databasePath, { readonly: true });

  try {
    return database
      .prepare(
        "SELECT source_id, byte_size FROM image_sources WHERE owner_account_id = ?",
      )
      .all(ownerId) as SourceRow[];
  } finally {
    database.close();
  }
}

function readPersistedRevision(
  databasePath: string,
  documentId: string,
  revisionId: string,
): RevisionRow | undefined {
  const database = new Database(databasePath, { readonly: true });

  try {
    return database
      .prepare(
        `SELECT document_id, revision_id, revision_number, design_json
         FROM document_revisions
         WHERE document_id = ? AND revision_id = ?`,
      )
      .get(documentId, revisionId) as RevisionRow | undefined;
  } finally {
    database.close();
  }
}

function seedQuotaFixture(
  databasePath: string,
  ownerId: string,
  baseDesign: DesignCompositionSnapshot,
  additionalUsage: number,
): { documentId: string; sourceIds: string[] } {
  const database = new Database(databasePath);
  const documentId = randomUUID();
  const revisionId = randomUUID();
  const createdAt = new Date().toISOString();
  const sourceIds: string[] = [];
  let remainingBytes = PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES - additionalUsage;

  while (remainingBytes > 0) {
    const byteSize = Math.min(20_971_520, remainingBytes);
    remainingBytes -= byteSize;
    sourceIds.push(randomUUID());
  }

  const design = structuredClone(baseDesign);
  design.imageSourceIds = sourceIds as ImageSourceIdentity[];

  try {
    database.exec("BEGIN");
    database
      .prepare(
        `INSERT INTO documents (
           document_id, owner_account_id, name, current_revision_id, created_at, modified_at
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(documentId, ownerId, "Test quota fixture", revisionId, createdAt, createdAt);
    database
      .prepare(
        `INSERT INTO document_revisions (
           revision_id, document_id, revision_number, design_json, created_at
         ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(revisionId, documentId, 1, JSON.stringify(design), createdAt);

    const insertSource = database.prepare(
      `INSERT INTO image_sources (
         source_id, owner_account_id, filename, media_type,
         byte_size, width, height, sha256
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertDocumentReference = database.prepare(
      "INSERT INTO document_image_sources (document_id, source_id) VALUES (?, ?)",
    );
    const insertRevisionReference = database.prepare(
      "INSERT INTO revision_image_sources (revision_id, source_id) VALUES (?, ?)",
    );

    let sourceIndex = 0;
    for (const sourceId of sourceIds) {
      const byteSize = Math.min(
        20_971_520,
        PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES - additionalUsage -
          sourceIndex * 20_971_520,
      );
      insertSource.run(
        sourceId,
        ownerId,
        `quota-fixture-${sourceIndex}.png`,
        "image/png",
        byteSize,
        1,
        1,
        "0".repeat(64),
      );
      insertDocumentReference.run(documentId, sourceId);
      insertRevisionReference.run(revisionId, sourceId);
      sourceIndex += 1;
    }

    database.exec("COMMIT");
    return { documentId, sourceIds };
  } catch (error) {
    if (database.inTransaction) {
      database.exec("ROLLBACK");
    }
    throw error;
  } finally {
    database.close();
  }
}

function multipartUpload(fileBytes: Uint8Array): {
  headers: Record<string, string>;
  payload: Buffer;
} {
  const boundary = `uc13-${randomUUID()}`;
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\n` +
        'Content-Disposition: form-data; name="file"; filename="design.dfpkg"\r\n' +
        "Content-Type: application/zip\r\n\r\n",
    ),
    Buffer.from(fileBytes),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);

  return {
    headers: {
      ...SAME_ORIGIN_HEADERS,
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  };
}

function packageWithImage(
  documentName: string,
  baseDesign: DesignCompositionSnapshot,
  imageBytes: Uint8Array,
  declaredMediaType: "image/png" | "image/jpeg" = "image/png",
): Uint8Array {
  const assetId = portablePackageAssetId(0);
  const design = structuredClone(baseDesign);
  design.imageSourceIds = [assetId as ImageSourceIdentity];
  const manifest: PortablePackageManifest = {
    format: PORTABLE_PACKAGE_FORMAT,
    version: PORTABLE_PACKAGE_VERSION,
    documentName,
    design,
    sources: [
      {
        assetId,
        filename: "fixture.png",
    mediaType: declaredMediaType,
        byteSize: imageBytes.byteLength,
        width: 1,
        height: 1,
        sha256: createHash("sha256").update(imageBytes).digest("hex"),
      },
    ],
  };

  return encodePortablePackage(
    manifest,
    new Map([[assetId, imageBytes]]),
  );
}

async function runPortablePackageImportFlow(): Promise<void> {
  // This temporary account, its records/files, and quota fixture establish
  // deterministic UC-13 preconditions only; they are not application behavior.
  const testDirectory = await mkdtemp(join(tmpdir(), "designflow-uc13-"));
  const databasePath = join(testDirectory, "portable-package-import.sqlite");
  const sourceStoragePath = join(testDirectory, "sources");
  process.env.BACKEND_SQLITE_DATABASE_LOCATION = databasePath;
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = sourceStoragePath;

  const runtime = new BackendRuntimeBootstrap();
  let application: FastifyInstance | undefined;

  try {
    await runtime.initialize();
    application = runtime.getFastifyApplication();

    // An anonymous multipart submission is denied before package processing.
    const anonymousImport = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      ...multipartUpload(Buffer.from("not a package")),
    });
    assert.equal(anonymousImport.statusCode, 401);

    // Account registration and sign-in are fixture setup for an authenticated
    // personal import; registration itself does not establish a session.
    const registration = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: "package.import@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(registration.statusCode, 201);

    const signIn = await application.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: "package.import@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(signIn.statusCode, 204);
    const setCookie = signIn.headers["set-cookie"];
    assert.equal(typeof setCookie, "string");
    const sessionToken = (setCookie as string).match(
      new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`),
    )?.[1];
    assert.ok(sessionToken);
    const cookie = `${SESSION_COOKIE_NAME}=${sessionToken}`;
    const authenticatedHeaders = { ...SAME_ORIGIN_HEADERS, cookie };

    const session = await application.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie },
    });
    assert.equal(session.statusCode, 200);
    const ownerId = session.json().accountId as string;

    // A normal blank-document operation provides an application-valid design
    // snapshot to package; it does not bypass the import endpoint under test.
    const sourceDocumentResponse = await application.inject({
      method: "POST",
      url: "/api/documents",
      headers: authenticatedHeaders,
      payload: { kind: "blank", name: "Package source fixture" },
    });
    assert.equal(sourceDocumentResponse.statusCode, 201);
    const sourceDocument = sourceDocumentResponse.json() as ImportedDocumentResponse;

    const imageBytes = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 4,
        background: { r: 32, g: 64, b: 96, alpha: 1 },
      },
    }).png().toBuffer();
    const packageBytes = packageWithImage(
      "Imported package fixture",
      sourceDocument.design,
      imageBytes,
    );

    const importedUpload = multipartUpload(packageBytes);
    const importedResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...importedUpload.headers, ...authenticatedHeaders },
      payload: importedUpload.payload,
    });
    assert.equal(importedResponse.statusCode, 201, importedResponse.body);
    const imported = importedResponse.json() as ImportedDocumentResponse;
    assert.equal(imported.name, "Imported package fixture");
    assert.notEqual(imported.documentId, sourceDocument.documentId);
    assert.notEqual(imported.revisionId, sourceDocument.revisionId);
    assert.notEqual(
      imported.design.pages[0]?.pageId,
      sourceDocument.design.pages[0]?.pageId,
    );
    assert.equal(imported.design.imageSourceIds.length, 1);
    assert.notEqual(imported.design.imageSourceIds[0], portablePackageAssetId(0));

    const ownerDocuments = await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    });
    assert.equal(ownerDocuments.statusCode, 200);
    assert.equal(ownerDocuments.json().length, 2);
    assert.ok(
      ownerDocuments.json().some(
        (document: { documentId: string }) => document.documentId === imported.documentId,
      ),
    );

    // A later library open reads the committed imported snapshot through the
    // normal saved-document boundary before the editor can install it again.
    const reopenedDocument = await application.inject({
      method: "GET",
      url: `/api/documents/${imported.documentId}`,
      headers: { cookie },
    });
    assert.equal(reopenedDocument.statusCode, 200, reopenedDocument.body);
    assert.equal(reopenedDocument.json().revisionId, imported.revisionId);
    assert.deepEqual(reopenedDocument.json().design, imported.design);

    const reopenedRevision = await application.inject({
      method: "GET",
      url: `/api/documents/${imported.documentId}/revisions/${imported.revisionId}`,
      headers: { cookie },
    });
    assert.equal(reopenedRevision.statusCode, 200, reopenedRevision.body);
    assert.deepEqual(reopenedRevision.json().design, imported.design);

    const persistedRevision = readPersistedRevision(
      databasePath,
      imported.documentId,
      imported.revisionId,
    );
    assert.ok(persistedRevision);
    assert.equal(persistedRevision.revision_number, 1);
    assert.deepEqual(JSON.parse(persistedRevision.design_json), imported.design);

    let sourceRows = readOwnerSources(databasePath, ownerId);
    assert.equal(sourceRows.length, 1);
    assert.equal(sourceRows[0]?.byte_size, imageBytes.byteLength);
    assert.equal((await readdir(join(sourceStoragePath, "source-objects"))).length, 1);
    assert.equal((await readdir(join(sourceStoragePath, ".staged-source-objects"))).length, 0);

    // Force a failure after the package source has been staged and promotion
    // begins. The import must roll back every relational effect and remove the
    // promoted and staged bytes before reporting the temporary persistence
    // failure.
    const importFailureName = "Persistence failure package fixture";
    const failureTriggerDatabase = new Database(databasePath);
    try {
      failureTriggerDatabase.exec(`
        CREATE TRIGGER fail_package_import_document
        BEFORE INSERT ON documents
        WHEN NEW.name = '${importFailureName}'
        BEGIN
          SELECT RAISE(ABORT, 'forced package persistence failure');
        END;
      `);
    } finally {
      failureTriggerDatabase.close();
    }

    const failingPackageUpload = multipartUpload(packageWithImage(
      importFailureName,
      sourceDocument.design,
      imageBytes,
    ));
    const failingPackageResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...failingPackageUpload.headers, ...authenticatedHeaders },
      payload: failingPackageUpload.payload,
    });
    assert.equal(failingPackageResponse.statusCode, 503);
    assert.equal((await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    })).json().length, 2);
    assert.equal(readOwnerSources(databasePath, ownerId).length, 1);
    assert.equal((await readdir(join(sourceStoragePath, "source-objects"))).length, 1);
    assert.equal((await readdir(join(sourceStoragePath, ".staged-source-objects"))).length, 0);

    const removeFailureTriggerDatabase = new Database(databasePath);
    try {
      removeFailureTriggerDatabase.exec("DROP TRIGGER fail_package_import_document");
    } finally {
      removeFailureTriggerDatabase.close();
    }

    // Corrupt archive rejection gives an actionable issue and no durable effects.
    const invalidUpload = multipartUpload(Buffer.from("not a ZIP archive"));
    const invalidResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...invalidUpload.headers, ...authenticatedHeaders },
      payload: invalidUpload.payload,
    });
    assert.equal(invalidResponse.statusCode, 422);
    assert.equal(invalidResponse.json().code, "INVALID_PACKAGE");
    assert.equal(invalidResponse.json().message, "The package is invalid or unsupported.");
    assert.equal((await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    })).json().length, 2);
    assert.equal(readOwnerSources(databasePath, ownerId).length, 1);

    // A ZIP with an unsupported manifest version is rejected before commit.
    const unsupportedVersionPackage = zipSync({
      "manifest.json": strToU8(JSON.stringify({
        format: PORTABLE_PACKAGE_FORMAT,
        version: PORTABLE_PACKAGE_VERSION + 1,
        documentName: "Unsupported package fixture",
        design: sourceDocument.design,
        sources: [],
      })),
    });
    const unsupportedUpload = multipartUpload(unsupportedVersionPackage);
    const unsupportedResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...unsupportedUpload.headers, ...authenticatedHeaders },
      payload: unsupportedUpload.payload,
    });
    assert.equal(unsupportedResponse.statusCode, 422);
    assert.equal(unsupportedResponse.json().code, "INVALID_PACKAGE");
    assert.equal((await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    })).json().length, 2);
    assert.equal(readOwnerSources(databasePath, ownerId).length, 1);

    // Structurally invalid authored state is rejected without mutation.
    const invalidDesign = structuredClone(sourceDocument.design);
    Object.assign(invalidDesign.pages[0], { pageId: "" });
    const invalidDesignPackage = zipSync({
      "manifest.json": strToU8(JSON.stringify({
        format: PORTABLE_PACKAGE_FORMAT,
        version: PORTABLE_PACKAGE_VERSION,
        documentName: "Invalid design package fixture",
        design: invalidDesign,
        sources: [],
      })),
    });
    const invalidDesignUpload = multipartUpload(invalidDesignPackage);
    const invalidDesignResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...invalidDesignUpload.headers, ...authenticatedHeaders },
      payload: invalidDesignUpload.payload,
    });
    assert.equal(invalidDesignResponse.statusCode, 422);
    assert.equal(invalidDesignResponse.json().code, "INVALID_PACKAGE");
    assert.equal((await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    })).json().length, 2);
    assert.equal(readOwnerSources(databasePath, ownerId).length, 1);

    // A correctly formed archive whose decoded PNG conflicts with its declared
    // media type is rejected by real image decoding before source staging.
    const invalidMediaUpload = multipartUpload(packageWithImage(
      "Invalid media package fixture",
      sourceDocument.design,
      imageBytes,
      "image/jpeg",
    ));
    const invalidMediaResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...invalidMediaUpload.headers, ...authenticatedHeaders },
      payload: invalidMediaUpload.payload,
    });
    assert.equal(invalidMediaResponse.statusCode, 422);
    assert.equal(invalidMediaResponse.json().code, "INVALID_PACKAGE");
    assert.equal((await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    })).json().length, 2);
    assert.equal(readOwnerSources(databasePath, ownerId).length, 1);

    // ZIP entry path traversal is rejected; extraction does not write archive
    // entries into the filesystem.
    const unsafePathPackage = zipSync({
      "manifest.json": strToU8(JSON.stringify({
        format: PORTABLE_PACKAGE_FORMAT,
        version: PORTABLE_PACKAGE_VERSION,
        documentName: "Unsafe path package fixture",
        design: sourceDocument.design,
        sources: [],
      })),
      "../outside.txt": strToU8("must not be extracted"),
    });
    const unsafePathUpload = multipartUpload(unsafePathPackage);
    const unsafePathResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...unsafePathUpload.headers, ...authenticatedHeaders },
      payload: unsafePathUpload.payload,
    });
    assert.equal(unsafePathResponse.statusCode, 422);
    assert.equal(unsafePathResponse.json().code, "INVALID_PACKAGE");
    assert.equal((await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    })).json().length, 2);
    assert.equal(readOwnerSources(databasePath, ownerId).length, 1);

    // Test-only database fixture rows establish the exact existing quota usage
    // required for this case. They have normal document, revision, ownership,
    // and source-reference records. Fixture source metadata has no corresponding
    // source files because the quota assertion depends on committed accounting;
    // the imported package still stages and commits actual image bytes. No
    // application data or immutable metadata is changed by this setup.
    seedQuotaFixture(
      databasePath,
      ownerId,
      sourceDocument.design,
      imageBytes.byteLength,
    );
    sourceRows = readOwnerSources(databasePath, ownerId);
    assert.equal(
      sourceRows.reduce((total, source) => total + source.byte_size, 0),
      PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES,
    );

    const quotaUpload = multipartUpload(packageWithImage(
      "Over quota package fixture",
      sourceDocument.design,
      imageBytes,
    ));
    const quotaResponse = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...quotaUpload.headers, ...authenticatedHeaders },
      payload: quotaUpload.payload,
    });
    assert.equal(quotaResponse.statusCode, 429);
    assert.equal(quotaResponse.json().code, "QUOTA_EXCEEDED");
    assert.match(quotaResponse.json().message, /quota or limit/i);
    assert.equal((await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie },
    })).json().length, 3);
    sourceRows = readOwnerSources(databasePath, ownerId);
    assert.equal(sourceRows.length, 16);
    assert.equal(
      sourceRows.reduce((total, source) => total + source.byte_size, 0),
      PACKAGE_IMPORT_MAX_SOURCE_TOTAL_BYTES,
    );
    assert.equal((await readdir(join(sourceStoragePath, "source-objects"))).length, 1);
    assert.equal((await readdir(join(sourceStoragePath, ".staged-source-objects"))).length, 0);

    const otherRegistration = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: "portable.package.importer@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(otherRegistration.statusCode, 201);
    const otherSignIn = await application.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: "portable.package.importer@example.test",
        password: "correct horse battery staple",
      },
    });
    assert.equal(otherSignIn.statusCode, 204);
    const otherSetCookie = otherSignIn.headers["set-cookie"];
    assert.equal(typeof otherSetCookie, "string");
    const otherCookie = (otherSetCookie as string).split(";", 1)[0];
    const otherSession = await application.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: otherCookie },
    });
    assert.equal(otherSession.statusCode, 200);
    const otherOwnerId = otherSession.json().accountId as string;
    assert.notEqual(otherOwnerId, ownerId);

    const portableUploadForOtherOwner = multipartUpload(packageBytes);
    const otherImport = await application.inject({
      method: "POST",
      url: "/api/packages/import",
      headers: { ...portableUploadForOtherOwner.headers, cookie: otherCookie },
      payload: portableUploadForOtherOwner.payload,
    });
    assert.equal(otherImport.statusCode, 201, otherImport.body);
    const importedForOtherOwner = otherImport.json() as ImportedDocumentResponse;
    assert.notEqual(importedForOtherOwner.documentId, imported.documentId);
    assert.notEqual(importedForOtherOwner.revisionId, imported.revisionId);
    assert.notEqual(
      importedForOtherOwner.design.imageSourceIds[0],
      imported.design.imageSourceIds[0],
    );
    const ownershipDatabase = new Database(databasePath, { readonly: true });
    try {
      const importedDocumentOwner = ownershipDatabase
        .prepare("SELECT owner_account_id FROM documents WHERE document_id = ?")
        .get(importedForOtherOwner.documentId) as
        | { owner_account_id: string }
        | undefined;
      const importedSourceOwner = ownershipDatabase
        .prepare("SELECT owner_account_id FROM image_sources WHERE source_id = ?")
        .get(importedForOtherOwner.design.imageSourceIds[0]) as
        | { owner_account_id: string }
        | undefined;
      assert.ok(importedDocumentOwner);
      assert.ok(importedSourceOwner);
      assert.equal(
        importedDocumentOwner.owner_account_id,
        otherOwnerId,
      );
      assert.equal(
        importedSourceOwner.owner_account_id,
        otherOwnerId,
      );
    } finally {
      ownershipDatabase.close();
    }
    const otherSourceBytes = await application.inject({
      method: "GET",
      url: `/api/image-sources/${importedForOtherOwner.design.imageSourceIds[0]}/content`,
      headers: { cookie: otherCookie },
    });
    assert.equal(otherSourceBytes.statusCode, 200);
    assert.deepEqual(otherSourceBytes.rawPayload, imageBytes);
    assert.equal(readOwnerSources(databasePath, ownerId).length, 16);
    assert.equal(readOwnerSources(databasePath, otherOwnerId).length, 1);
  } finally {
    await runtime.shutdown();
    await rm(testDirectory, { recursive: true, force: true });
  }
}

void runPortablePackageImportFlow().then(
  () => writeSync(1, "PASS UC-13 portable package import integration\n"),
  (error: unknown) => {
    writeSync(2, `${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  },
);
