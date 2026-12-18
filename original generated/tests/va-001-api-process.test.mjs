import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const apiEntrypoint = resolve(
  repositoryRoot,
  ".build/api/apps/api/src/server.js",
);
const Database = createRequire(import.meta.url)("better-sqlite3");

async function availablePort() {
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

async function waitUntilReady(child, origin, output) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`API exited during startup: ${output.stderr}`);
    }
    try {
      const response = await fetch(`${origin}/ready`, {
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) {
        return;
      }
    } catch {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
    }
  }
  throw new Error(`API did not become ready: ${output.stderr}`);
}

async function stopProcess(child, output, signal) {
  child.kill(signal);
  const exit = await new Promise((resolveExit, reject) => {
    const timeout = setTimeout(() => reject(new Error("API process did not stop.")), 10_000);
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolveExit({ code, signal });
    });
  });
  assert.equal(exit.code, signal === "SIGINT" ? 130 : 0, output.stderr);
  assert.equal(exit.signal, null);
}

function assertDatabaseReopens(databasePath) {
  const database = new Database(databasePath);
  try {
    const accountTable = database
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'")
      .get();
    assert.ok(accountTable);
  } finally {
    database.close();
  }
}

test("VA-001 API process shuts down its listener, worker, and SQLite handle and can restart", async () => {
  if (process.env.VA001_SKIP_BUILD !== "1") {
    execFileSync("npm", ["run", "build:api"], {
      cwd: repositoryRoot,
      stdio: "pipe",
      timeout: 120_000,
    });
  }

  const temporaryDirectory = await mkdtemp(join(tmpdir(), "designflow-va001-"));
  const databasePath = join(temporaryDirectory, "designflow.sqlite");
  const sourceStoragePath = join(temporaryDirectory, "sources");
  const port = await availablePort();
  const origin = `http://127.0.0.1:${port}`;
  const environmentFile = join(temporaryDirectory, "api.env");
  await writeFile(
    environmentFile,
    [
      `BACKEND_SQLITE_DATABASE_LOCATION=${databasePath}`,
      `BACKEND_SOURCE_STORAGE_LOCATION=${sourceStoragePath}`,
      "",
    ].join("\n"),
  );

  let child;
  let output;
  try {
    for (let startNumber = 0; startNumber < 2; startNumber += 1) {
      output = { stdout: "", stderr: "" };
      child = spawn(
        process.execPath,
        [`--env-file=${environmentFile}`, apiEntrypoint, "--host", "127.0.0.1", "--port", String(port)],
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
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => { output.stdout += chunk; });
      child.stderr.on("data", (chunk) => { output.stderr += chunk; });

      await waitUntilReady(child, origin, output);
      assert.ok(output.stdout.includes(`API listening at ${origin}`), output.stdout);
      await stopProcess(child, output, startNumber === 0 ? "SIGINT" : "SIGTERM");
      child = undefined;

      await assert.rejects(
        fetch(`${origin}/ready`, { signal: AbortSignal.timeout(500) }),
      );
      assertDatabaseReopens(databasePath);
    }
  } finally {
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolveExit) => child.once("exit", resolveExit));
    }
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});
