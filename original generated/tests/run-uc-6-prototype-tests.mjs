import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const temporaryDirectory = await mkdtemp(
  resolve(repositoryRoot, ".uc-6-prototype-tests-"),
);
const bundledTests = [
  resolve(temporaryDirectory, "uc-6-prototype-interactions.test.mjs"),
  resolve(temporaryDirectory, "uc-6-prototype-save-integration.test.mjs"),
];

try {
  await build({
    entryPoints: [
      resolve(repositoryRoot, "tests/uc-6-prototype-interactions.test.ts"),
      resolve(repositoryRoot, "tests/uc-6-prototype-save-integration.test.ts"),
    ],
    outdir: temporaryDirectory,
    outExtension: { ".js": ".mjs" },
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    target: "node20",
  });

  const result = spawnSync(process.execPath, ["--test", ...bundledTests], {
    cwd: repositoryRoot,
    stdio: "inherit",
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  process.exitCode = result.status ?? 1;
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
