import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { BackendRuntimeBootstrap } from "../apps/api/src/backend-runtime-bootstrap.js";
import { SESSION_COOKIE_NAME } from "../apps/api/src/auth/fastify-session-cookie-adapter.js";

interface SessionRow {
  account_id: string;
  token_verifier: Uint8Array;
  state: string;
}

interface AccountCredentialRow {
  normalized_email: string;
  password_scheme: string;
  password_salt: Uint8Array;
  password_memory_kib: number;
  password_passes: number;
}

const SAME_ORIGIN_HEADERS = {
  origin: "http://localhost:5173",
  host: "localhost:5173",
};

function readSessions(databasePath: string): SessionRow[] {
  const database = new Database(databasePath, { readonly: true });

  try {
    return database
      .prepare(
        "SELECT account_id, token_verifier, state FROM account_sessions",
      )
      .all() as SessionRow[];
  } finally {
    database.close();
  }
}

function readAccountCredentials(databasePath: string): AccountCredentialRow[] {
  const database = new Database(databasePath, { readonly: true });

  try {
    return database
      .prepare(
        `SELECT normalized_email, password_scheme, password_salt,
                password_memory_kib, password_passes
         FROM accounts`,
      )
      .all() as AccountCredentialRow[];
  } finally {
    database.close();
  }
}

async function runAccountSignInFlow(): Promise<void> {
  // The temporary database and source directory only establish the UC's
  // existing-account prerequisite; no test data is written to application data.
  const testDirectory = await mkdtemp(join(tmpdir(), "designflow-uc2-"));
  const databasePath = join(testDirectory, "account-sign-in.sqlite");
  process.env.BACKEND_SQLITE_DATABASE_LOCATION = databasePath;
  process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(
    testDirectory,
    "sources",
  );

  const runtime = new BackendRuntimeBootstrap();
  let application: FastifyInstance | undefined;

  try {
    await runtime.initialize();
    application = runtime.getFastifyApplication();

    // Account registration is fixture setup for this sign-in use case. Its
    // success must not itself establish the authenticated principal or session.
    const registration = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: "  SignIn.User@Example.Test  ",
        password: "correct horse battery staple",
      },
    });
    assert.equal(registration.statusCode, 201);
    assert.equal(registration.body, "");
    assert.equal(registration.headers["set-cookie"], undefined);
    assert.deepEqual(readSessions(databasePath), []);

    const malformedRegistration = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: SAME_ORIGIN_HEADERS,
      payload: { password: "malformed request" },
    });
    assert.equal(malformedRegistration.statusCode, 400);

    const invalidRegistration = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: SAME_ORIGIN_HEADERS,
      payload: { email: "   ", password: "invalid registration" },
    });
    assert.equal(invalidRegistration.statusCode, 422);

    const duplicateRegistration = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: " signin.user@EXAMPLE.TEST ",
        password: "duplicate registration",
      },
    });
    assert.equal(duplicateRegistration.statusCode, 409);
    const accountsAfterRegistrationFailures = readAccountCredentials(databasePath);
    assert.equal(accountsAfterRegistrationFailures.length, 1);
    assert.equal(accountsAfterRegistrationFailures[0].normalized_email, "signin.user@example.test");
    assert.equal(accountsAfterRegistrationFailures[0].password_scheme, "argon2id");
    assert.ok(accountsAfterRegistrationFailures[0].password_salt.byteLength >= 16);
    assert.ok(accountsAfterRegistrationFailures[0].password_memory_kib >= 19456);
    assert.ok(accountsAfterRegistrationFailures[0].password_passes >= 2);

    const registrationWithoutOrigin = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: {
        host: "localhost:5173",
        referer: "http://localhost:5173/register",
      },
      payload: { email: "   ", password: "referer fallback" },
    });
    assert.equal(registrationWithoutOrigin.statusCode, 422);

    const registrationWithOriginPrecedence = await application.inject({
      method: "POST",
      url: "/api/accounts",
      headers: {
        ...SAME_ORIGIN_HEADERS,
        referer: "http://attacker.example/register",
      },
      payload: { email: "   ", password: "origin takes precedence" },
    });
    assert.equal(registrationWithOriginPrecedence.statusCode, 422);

    for (const headers of [
      {
        ...SAME_ORIGIN_HEADERS,
        origin: "http://attacker.example",
        referer: "http://localhost:5173/register",
      },
      { host: "localhost:5173", referer: "http://attacker.example/" },
      { ...SAME_ORIGIN_HEADERS, origin: "http://[invalid" },
      { ...SAME_ORIGIN_HEADERS, origin: "null" },
      { host: "localhost:5173" },
    ]) {
      const rejectedOrigin: { statusCode: number } = await application.inject({
        method: "POST",
        url: "/api/accounts",
        headers,
        payload: { email: "not-created@example.test", password: "origin rejected" },
      });
      assert.equal(rejectedOrigin.statusCode, 403);
    }
    assert.equal(readAccountCredentials(databasePath).length, 1);

    const initialSession = await application.inject({
      method: "GET",
      url: "/api/auth/session",
    });
    assert.equal(initialSession.statusCode, 200);
    assert.deepEqual(initialSession.json(), {
      kind: "no_authenticated_principal",
    });

    const anonymousLibrary = await application.inject({
      method: "GET",
      url: "/api/documents",
    });
    assert.equal(anonymousLibrary.statusCode, 401);

    const rejectedSignIn = await application.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: "signin.user@example.test",
        password: "incorrect password",
      },
    });
    assert.equal(rejectedSignIn.statusCode, 401);
    assert.equal(rejectedSignIn.headers["set-cookie"], undefined);
    assert.deepEqual(readSessions(databasePath), []);

    const stillAnonymous = await application.inject({
      method: "GET",
      url: "/api/auth/session",
    });
    assert.deepEqual(stillAnonymous.json(), {
      kind: "no_authenticated_principal",
    });
    const invalidCookieSession = await application.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: `${SESSION_COOKIE_NAME}=invalid-token` },
    });
    assert.equal(invalidCookieSession.statusCode, 200);
    assert.deepEqual(invalidCookieSession.json(), {
      kind: "no_authenticated_principal",
    });

    const acceptedSignIn = await application.inject({
      method: "POST",
      url: "/api/auth/sign-in",
      headers: SAME_ORIGIN_HEADERS,
      payload: {
        email: "  SIGNIN.USER@EXAMPLE.TEST  ",
        password: "correct horse battery staple",
      },
    });
    assert.equal(acceptedSignIn.statusCode, 204);
    assert.equal(acceptedSignIn.body, "");

    const setCookie = acceptedSignIn.headers["set-cookie"];
    assert.equal(typeof setCookie, "string");
    assert.match(setCookie as string, /; Path=\//i);
    assert.match(setCookie as string, /; HttpOnly/i);
    assert.match(setCookie as string, /; Secure/i);

    const sessionToken = (setCookie as string).match(
      new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`),
    )?.[1];
    assert.ok(sessionToken);
    assert.equal(Buffer.from(sessionToken, "base64url").byteLength, 32);

    const sessions = readSessions(databasePath);
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].state, "active");
    assert.equal(
      Buffer.from(sessions[0].token_verifier).equals(
        createHash("sha256").update(sessionToken, "utf8").digest(),
      ),
      true,
    );

    const currentSession = await application.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    });
    assert.equal(currentSession.statusCode, 200);
    assert.deepEqual(currentSession.json(), {
      kind: "authenticated",
      accountId: sessions[0].account_id,
    });

    // The authenticated shell opens Documents by default and requests its
    // owner-scoped collection through this same protected route.
    const personalLibrary = await application.inject({
      method: "GET",
      url: "/api/documents",
      headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    });
    assert.equal(personalLibrary.statusCode, 200);
    assert.deepEqual(personalLibrary.json(), []);
  } finally {
    await application?.close();
    await rm(testDirectory, { recursive: true, force: true });
  }
}

// BackendRuntimeBootstrap starts its owned worker thread and has no shutdown
// method yet. This isolated verification process exits after the temporary
// fixture cleanup so it cannot leave that test-owned worker or SQLite handle
// running in the shared environment.
const testKeepAlive = setInterval(() => undefined, 1000);
void runAccountSignInFlow().then(
  () => {
    clearInterval(testKeepAlive);
    writeSync(1, "PASS UC-2 account sign-in integration\n");
    process.exit(0);
  },
  (error: unknown) => {
    clearInterval(testKeepAlive);
    writeSync(
      2,
      `${error instanceof Error ? error.stack : String(error)}\n`,
    );
    process.exit(1);
  },
);
