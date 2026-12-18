import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const temporaryDirectory = await mkdtemp(
  resolve(repositoryRoot, ".uc-20-presentation-tests-"),
);
const bundledTest = resolve(
  temporaryDirectory,
  "uc-20-present-interactive-prototype.test.mjs",
);

try {
  await build({
    entryPoints: [
      resolve(repositoryRoot, "tests/uc-20-present-interactive-prototype.test.ts"),
    ],
    outfile: bundledTest,
    bundle: true,
    packages: "external",
    alias: {
      paper: resolve(repositoryRoot, "tests/fixtures/paper-node-interop.mjs"),
    },
    platform: "node",
    format: "esm",
    target: "node22",
  });

  const fontRuntime = resolve(
    repositoryRoot,
    "tests/fixtures/uc-20-browser-font-startup.mjs",
  );
  const result = spawnSync(
    process.execPath,
    ["--import", fontRuntime, "--test", bundledTest],
    {
    cwd: repositoryRoot,
    stdio: "inherit",
    },
  );
  if (result.error !== undefined) {
    throw result.error;
  }
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
