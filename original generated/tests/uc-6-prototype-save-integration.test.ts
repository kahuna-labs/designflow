import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import Database from "better-sqlite3";

import { AccountAuthenticationProducer } from "../apps/api/src/auth/account-authentication-producer.ts";
import { AccountOwnedResourceAuthorizationProducer } from "../apps/api/src/auth/account-owned-resource-authorization-producer.ts";
import { AccountRegistrationProcessor } from "../apps/api/src/auth/account-registration-processor.ts";
import { AccountSessionManagementProcessor } from "../apps/api/src/auth/account-session-management-processor.ts";
import { SQLiteDatastore } from "../apps/api/src/db/sqlite-datastore.ts";
import { SqliteTransactionScope } from "../apps/api/src/db/sqlite-transaction-scope.ts";
import { DesignDocumentOperationProcessor } from "../apps/api/src/documents/design-document-operation-processor.ts";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  PrototypeInteractionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../apps/api/src/domain/primitives.ts";

const sourceFrameId = "frame-uc-6-source" as AuthoredDesignLayerIdentity;
const targetFrameId = "frame-uc-6-target" as AuthoredDesignLayerIdentity;
const hotspotId = "hotspot-uc-6" as AuthoredDesignLayerIdentity;
const interactionId = "interaction-uc-6" as PrototypeInteractionIdentity;

// The account, session, document, and file-backed SQLite database below exist only
// to exercise UC-22's real save operation; the test removes them when it finishes.
test("UC-6 prototype relationships persist in an owned saved revision", async () => {
  const tempDirectory = await mkdtemp(join(tmpdir(), "uc-6-save-integration-"));
  const databasePath = join(tempDirectory, "application.sqlite");
  const schemaPath = resolve(
    fileURLToPath(new URL("../apps/api/src/persistence/schema.sql", import.meta.url)),
  );
  const database = new Database(databasePath);

  try {
    database.pragma("foreign_keys = ON");
    database.exec(await readFile(schemaPath, "utf8"));

    const transactionScope = new SqliteTransactionScope(database);
    const datastore = new SQLiteDatastore(database, transactionScope);
    await new AccountRegistrationProcessor(datastore, transactionScope).registerAccount(
      "uc-6-owner@example.test",
      "uc-6-test-password",
    );

    const authenticationProducer = new AccountAuthenticationProducer(datastore);
    const sessionManagement = new AccountSessionManagementProcessor(
      authenticationProducer,
      datastore,
      transactionScope,
    );
    const { sessionToken } = await sessionManagement.signIn({
      email: "uc-6-owner@example.test",
      password: "uc-6-test-password",
    });
    const principal = await authenticationProducer.ResolveAuthenticatedPrincipalForProjection(
      sessionToken,
    );
    assert.equal(principal.kind, "authenticated");
    if (principal.kind !== "authenticated") {
      throw new Error("The registered test owner could not authenticate.");
    }

    const saveProcessor = new DesignDocumentOperationProcessor(
      new AccountOwnedResourceAuthorizationProducer(datastore, authenticationProducer),
      datastore,
      transactionScope,
    );
    const initial = await saveProcessor.createDocument(
      { kind: "blank", name: "Prototype save fixture" },
      principal.accountId,
      sessionToken as ServerValidatedAuthenticationEvidence,
    );
    const design = structuredClone(initial.design);
    const sourcePageId = design.pages[0].pageId;
    const targetPageId = "page-uc-6-target" as typeof sourcePageId;
    design.pages.push({ pageId: targetPageId, name: "Target page", guides: [] });

    const color = { red: 0.2, green: 0.35, blue: 0.8, alpha: 1 };
    const frame = (
      layerId: AuthoredDesignLayerIdentity,
      pageId: typeof sourcePageId,
      siblingOrder: number,
    ) => ({
      layerId,
      pageId,
      kind: "frame" as const,
      parentLayerId: null,
      siblingOrder,
      name: layerId,
      visible: true,
      locked: false,
      opacityPercent: 100,
      transform: { x: 0, y: 0, rotationDegrees: 0 },
      size: { width: 320, height: 240 },
      background: { kind: "solid" as const, enabled: true, color: { red: 1, green: 1, blue: 1, alpha: 1 } },
      stroke: null,
      shadow: null,
      cornerRadius: 0,
      clipContent: false,
      layout: { kind: "free" as const },
    });
    design.layers = {
      [sourceFrameId]: frame(sourceFrameId, sourcePageId, 0),
      [targetFrameId]: frame(targetFrameId, targetPageId, 0),
      [hotspotId]: {
        layerId: hotspotId,
        pageId: sourcePageId,
        kind: "rectangle",
        parentLayerId: sourceFrameId,
        siblingOrder: 0,
        name: "Hotspot",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 24, y: 24, rotationDegrees: 0 },
        size: { width: 80, height: 40 },
        appearance: {
          fill: { kind: "solid", enabled: true, color },
          stroke: null,
          shadow: null,
          cornerRadius: 0,
        },
      },
    };
    design.prototype = {
      startFrameId: sourceFrameId,
      interactions: {
        [interactionId]: {
          interactionId,
          sourceLayerId: hotspotId,
          trigger: "click",
          action: {
            kind: "open-overlay",
            destinationFrameId: targetFrameId,
            position: { kind: "explicit", x: 32, y: 48 },
            dimmingPercent: 35,
            closeOnOutsideClick: true,
            animation: { kind: "dissolve", durationMs: 450, easing: "ease-in-out" },
          },
        },
      },
    };

    const saved = await saveProcessor.saveDesign(
      initial.documentId,
      { baseRevisionId: initial.revisionId, design },
      sessionToken as ServerValidatedAuthenticationEvidence,
    );

    assert.notEqual(saved.revisionId, initial.revisionId);
    const current = await datastore.findCurrentRevision(
      initial.documentId as AuthoredDocumentIdentity,
    );
    assert.ok(current);
    assert.equal(current.revisionId, saved.revisionId);
    assert.deepEqual(current.design.prototype, design.prototype);

    database.close();
    const reopened = new Database(databasePath, { readonly: true });
    try {
      const stored = reopened
        .prepare("SELECT design_json FROM document_revisions WHERE document_id = ? AND revision_id = ?")
        .get(initial.documentId, saved.revisionId) as { design_json: string } | undefined;
      assert.ok(stored);
      const persistedDesign = JSON.parse(stored.design_json) as typeof design;
      assert.deepEqual(persistedDesign.prototype, design.prototype);
    } finally {
      reopened.close();
    }
  } finally {
    if (database.open) {
      database.close();
    }
    await rm(tempDirectory, { recursive: true, force: true });
  }
});
