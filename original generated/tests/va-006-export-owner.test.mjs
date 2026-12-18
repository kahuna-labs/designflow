import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

const repositoryRoot = resolve(new URL("..", import.meta.url).pathname);

test("VA-006 denies non-owner export before worker dispatch", async () => {
  if (process.env.VA006_SKIP_BUILD !== "1") {
    execFileSync("npm", ["run", "build:api"], {
      cwd: repositoryRoot,
      stdio: "pipe",
      timeout: 120_000,
    });
  }

  const temporaryRoot = await mkdtemp(join(tmpdir(), "designflow-va006-export-"));
  const originalDatabaseLocation = process.env.BACKEND_SQLITE_DATABASE_LOCATION;
  const originalSourceLocation = process.env.BACKEND_SOURCE_STORAGE_LOCATION;
  process.env.BACKEND_SQLITE_DATABASE_LOCATION = join(temporaryRoot, "database.sqlite");
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(temporaryRoot, "sources");

  const runtimeModule = await import(
    pathToFileURL(
      resolve(repositoryRoot, ".build/api/apps/api/src/backend-runtime-bootstrap.js"),
    ).href
  );
  const runtime = new runtimeModule.BackendRuntimeBootstrap();
  const sameOriginHeaders = {
    origin: "http://localhost:5173",
    host: "localhost:5173",
  };

  try {
    await runtime.initialize();
    const application = runtime.getFastifyApplication();

    async function request(method, url, payload, cookie) {
      return application.inject({
        method,
        url,
        headers: {
          ...sameOriginHeaders,
          ...(cookie === undefined ? {} : { cookie }),
        },
        ...(payload === undefined ? {} : { payload }),
      });
    }

    async function registerAndSignIn(email, password) {
      const registration = await request("POST", "/api/accounts", { email, password });
      assert.equal(registration.statusCode, 201, registration.body);
      const signIn = await request("POST", "/api/auth/sign-in", { email, password });
      assert.equal(signIn.statusCode, 204, signIn.body);
      return signIn.headers["set-cookie"].split(";", 1)[0];
    }

    const ownerCookie = await registerAndSignIn(
      "owner-a-va006@example.test",
      "owner-a-va006-test-password",
    );
    const otherCookie = await registerAndSignIn(
      "owner-b-va006@example.test",
      "owner-b-va006-test-password",
    );
    const createdDocument = await request(
      "POST",
      "/api/documents",
      { kind: "blank", name: "Owner A export fixture" },
      ownerCookie,
    );
    assert.equal(createdDocument.statusCode, 201, createdDocument.body);
    const document = createdDocument.json();
    const worker = runtime.exportWorker;
    assert.ok(worker);
    const workerMessages = [];
    worker.on("message", (message) => workerMessages.push(message));

    const response = await request(
      "POST",
      "/api/exports",
      {
        documentId: document.documentId,
        revisionId: document.revisionId,
        targets: [{ layerId: "unused-after-denial" }],
        settings: { format: "png", scale: 1 },
        filename: "Denied.png",
        mimeType: "image/png",
      },
      otherCookie,
    );

    assert.equal(response.statusCode, 404, response.body);
    assert.equal(response.body.includes(document.documentId), false);
    assert.equal(response.body.includes(document.revisionId), false);
    assert.equal(response.json().exportOperationId, undefined);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    assert.deepEqual(workerMessages, [], "The denied export reached the worker.");

    const connection = runtime.databaseConnection;
    assert.ok(connection);
    assert.equal(
      connection.prepare("SELECT owner_account_id FROM documents WHERE document_id = ?")
        .get(document.documentId).owner_account_id,
      connection.prepare("SELECT account_id FROM accounts WHERE normalized_email = ?")
        .get("owner-a-va006@example.test").account_id,
    );
  } finally {
    await runtime.shutdown();
    if (originalDatabaseLocation === undefined) {
      delete process.env.BACKEND_SQLITE_DATABASE_LOCATION;
    } else {
      process.env.BACKEND_SQLITE_DATABASE_LOCATION = originalDatabaseLocation;
    }
    if (originalSourceLocation === undefined) {
      delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    } else {
      process.env.BACKEND_SOURCE_STORAGE_LOCATION = originalSourceLocation;
    }
    await rm(temporaryRoot, { recursive: true, force: true });
  }
});
