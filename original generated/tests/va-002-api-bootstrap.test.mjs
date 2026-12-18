import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const buildRoot = resolve(repositoryRoot, ".build/api");
const apiEntrypoint = resolve(buildRoot, "apps/api/src/server.js");
const Database = createRequire(import.meta.url)("better-sqlite3");
const REQUIRED_SETTINGS = [
  "BACKEND_SQLITE_DATABASE_LOCATION",
  "BACKEND_SOURCE_STORAGE_LOCATION",
];

function saveAndClearSettings() {
  const previous = new Map(
    REQUIRED_SETTINGS.map((name) => [name, process.env[name]]),
  );
  for (const name of REQUIRED_SETTINGS) {
    delete process.env[name];
  }
  return () => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

function assertNotReady(runtime) {
  assert.equal(runtime.isReady(), false);
  assert.throws(() => runtime.getFastifyApplication(), /not initialized/i);
}

async function allocatePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  await new Promise((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
  return port;
}

async function runEntrypointExpectingStartupFailure({
  runtimeDirectory,
  temporaryDirectory,
  expectedMessage,
}) {
  const fixtureName = expectedMessage.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const safeDatabasePath = join(temporaryDirectory, `${fixtureName}.sqlite`);
  const sourcePath = join(temporaryDirectory, `${fixtureName}-sources`);
  const environmentFile = join(temporaryDirectory, `${fixtureName}.env`);
  const port = await allocatePort();
  await writeFile(
    environmentFile,
    `BACKEND_SQLITE_DATABASE_LOCATION=${safeDatabasePath}\nBACKEND_SOURCE_STORAGE_LOCATION=${sourcePath}\n`,
  );

  const child = spawn(
    process.execPath,
    [
      `--env-file=${environmentFile}`,
      resolve(runtimeDirectory, "apps/api/src/server.js"),
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      cwd: repositoryRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        BACKEND_SQLITE_DATABASE_LOCATION: undefined,
        BACKEND_SOURCE_STORAGE_LOCATION: undefined,
      },
    },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });

  const exit = await new Promise((resolveExit, reject) => {
    const timeout = setTimeout(
      () => {
        child.kill("SIGTERM");
        reject(new Error(`API startup failure did not exit: ${stderr}`));
      },
      10_000,
    );
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolveExit({ code, signal });
    });
  });

  assert.equal(exit.code, 1, stderr);
  assert.equal(exit.signal, null);
  assert.match(stderr, /API startup failed/);
  assert.match(stderr, new RegExp(expectedMessage));
  assert.doesNotMatch(stdout, /API listening at/);
  await assert.rejects(
    fetch(`http://127.0.0.1:${port}/ready`, {
      signal: AbortSignal.timeout(300),
    }),
  );

  const database = new Database(safeDatabasePath);
  try {
    const accountsTable = database
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'")
      .get();
    assert.ok(accountsTable);
  } finally {
    database.close();
  }
}

test("VA-002 holds readiness until persistence, routes, and export worker initialization complete", async () => {
  if (process.env.VA002_SKIP_BUILD !== "1") {
    execFileSync("npm", ["run", "build:api"], {
      cwd: repositoryRoot,
      stdio: "pipe",
      timeout: 120_000,
    });
  }

  execFileSync(
    process.execPath,
    [
      resolve(repositoryRoot, "tests/fixtures/va-002-registration-hosts.mjs"),
      buildRoot,
    ],
    { cwd: repositoryRoot, stdio: "pipe", timeout: 15_000 },
  );

  const restoreSettings = saveAndClearSettings();
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "designflow-va002-"));

  try {
    const { BackendRuntimeBootstrap } = await import(
      pathToFileURL(resolve(buildRoot, "apps/api/src/backend-runtime-bootstrap.js"))
        .href
    );

    // Each required location is checked before any application can be retrieved.
    process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(temporaryDirectory, "sources");
    const missingDatabase = new BackendRuntimeBootstrap();
    assertNotReady(missingDatabase);
    await assert.rejects(missingDatabase.initialize(), /BACKEND_SQLITE_DATABASE_LOCATION/);
    assertNotReady(missingDatabase);
    await missingDatabase.shutdown();

    process.env.BACKEND_SQLITE_DATABASE_LOCATION = "   ";
    const emptyDatabase = new BackendRuntimeBootstrap();
    assertNotReady(emptyDatabase);
    await assert.rejects(emptyDatabase.initialize(), /BACKEND_SQLITE_DATABASE_LOCATION/);
    assertNotReady(emptyDatabase);
    await emptyDatabase.shutdown();

    process.env.BACKEND_SQLITE_DATABASE_LOCATION = join(temporaryDirectory, "missing-source.sqlite");
    delete process.env.BACKEND_SOURCE_STORAGE_LOCATION;
    const missingSource = new BackendRuntimeBootstrap();
    assertNotReady(missingSource);
    await assert.rejects(missingSource.initialize(), /BACKEND_SOURCE_STORAGE_LOCATION/);
    assertNotReady(missingSource);
    await missingSource.shutdown();

    process.env.BACKEND_SOURCE_STORAGE_LOCATION = "";
    const emptySource = new BackendRuntimeBootstrap();
    assertNotReady(emptySource);
    await assert.rejects(emptySource.initialize(), /BACKEND_SOURCE_STORAGE_LOCATION/);
    assertNotReady(emptySource);
    await emptySource.shutdown();

    process.env.BACKEND_SOURCE_STORAGE_LOCATION = join(temporaryDirectory, "sources");
    process.env.BACKEND_SQLITE_DATABASE_LOCATION = join(
      temporaryDirectory,
      "missing-parent",
      "database.sqlite",
    );
    const invalidDatabase = new BackendRuntimeBootstrap();
    assertNotReady(invalidDatabase);
    await assert.rejects(invalidDatabase.initialize());
    assertNotReady(invalidDatabase);
    await invalidDatabase.shutdown();

    // An accounts table without documents forces migration 001 to fail.
    const corruptDatabasePath = join(temporaryDirectory, "migration-failure.sqlite");
    const corruptDatabase = new Database(corruptDatabasePath);
    corruptDatabase.exec("CREATE TABLE accounts (id TEXT PRIMARY KEY)");
    corruptDatabase.close();
    process.env.BACKEND_SQLITE_DATABASE_LOCATION = corruptDatabasePath;
    const migrationFailure = new BackendRuntimeBootstrap();
    assertNotReady(migrationFailure);
    await assert.rejects(migrationFailure.initialize());
    assertNotReady(migrationFailure);
    await migrationFailure.shutdown();
    const reopenedAfterMigrationFailure = new Database(corruptDatabasePath);
    reopenedAfterMigrationFailure.close();

    const validDatabasePath = join(temporaryDirectory, "valid.sqlite");
    process.env.BACKEND_SQLITE_DATABASE_LOCATION = validDatabasePath;
    const runtime = new BackendRuntimeBootstrap();
    assertNotReady(runtime);
    await runtime.initialize();
    assert.equal(runtime.isReady(), true);
    const application = runtime.getFastifyApplication();

    assert.equal((await application.inject({ method: "GET", url: "/ready" })).statusCode, 200);
    assert.equal((await application.inject({ method: "GET", url: "/api/auth/session" })).statusCode, 200);
    assert.equal((await application.inject({ method: "GET", url: "/api/documents" })).statusCode, 401);
    assert.equal(
      application.printRoutes({ commonPrefix: false }).trim(),
      [
        "├── /api/accounts (POST)",
        "├── /api/auth/sign-in (POST)",
        "├── /api/auth/sign-out (POST)",
        "├── /api/auth/session (GET, HEAD)",
        "├── /api/documents (GET, HEAD, POST)",
        "│   └── /:document_id (GET, HEAD, PATCH, DELETE)",
        "│       ├── /revisions/:revision_id (GET, HEAD)",
        "│       ├── /design (PATCH)",
        "│       ├── /duplicate (POST)",
        "│       └── /assets/images (POST, GET, HEAD)",
        "│           └── /:source_id (DELETE)",
        "├── /api/image-sources/:source_id/metadata (GET, HEAD)",
        "├── /api/image-sources/:source_id/content (GET, HEAD)",
        "├── /api/templates (GET, HEAD, POST)",
        "│   └── /:template_id (PATCH, DELETE)",
        "├── /api/packages/export (POST)",
        "├── /api/packages/import (POST)",
        "├── /api/exports (POST)",
        "│   ├── /:export_operation_id/events (GET, HEAD)",
        "│   └── /:export_operation_id/artifact (GET, HEAD)",
        "└── /ready (GET, HEAD)",
      ].join("\n"),
    );
    await runtime.shutdown();

    const failureRuntime = join(temporaryDirectory, "worker-failure-runtime");
    await cp(buildRoot, failureRuntime, { recursive: true });
    await symlink(resolve(repositoryRoot, "node_modules"), join(failureRuntime, "node_modules"), "dir");
    await rm(join(failureRuntime, "packages/fonts/LiberationSans-Regular.ttf"));
    await runEntrypointExpectingStartupFailure({
      runtimeDirectory: failureRuntime,
      temporaryDirectory,
      expectedMessage: "no such file or directory",
    });

    const routeFailureRuntime = join(temporaryDirectory, "route-failure-runtime");
    await cp(buildRoot, routeFailureRuntime, { recursive: true });
    await symlink(resolve(repositoryRoot, "node_modules"), join(routeFailureRuntime, "node_modules"), "dir");
    await writeFile(
      join(routeFailureRuntime, "apps/api/src/http/fastify-route-registration-host.js"),
      'export class FastifyRouteRegistrationHost { constructor() {} register_fastify_participants() { throw new Error("route registration failure fixture"); } }\n',
    );
    await runEntrypointExpectingStartupFailure({
      runtimeDirectory: routeFailureRuntime,
      temporaryDirectory,
      expectedMessage: "route registration failure fixture",
    });
  } finally {
    restoreSettings();
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});
