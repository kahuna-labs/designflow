import { cp, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(apiRoot, "../..");
const outputRoot = resolve(repositoryRoot, ".build/api");

await mkdir(resolve(outputRoot, "apps/api/src/persistence"), { recursive: true });
await mkdir(resolve(outputRoot, "apps/api/src/db/migrations"), { recursive: true });
await cp(
  resolve(apiRoot, "src/persistence/schema.sql"),
  resolve(outputRoot, "apps/api/src/persistence/schema.sql"),
);
await cp(
  resolve(apiRoot, "src/db/migrations/001_add_document_preview_available.sql"),
  resolve(outputRoot, "apps/api/src/db/migrations/001_add_document_preview_available.sql"),
);
await cp(
  resolve(repositoryRoot, "packages/fonts"),
  resolve(outputRoot, "packages/fonts"),
  { recursive: true },
);
await writeFile(
  resolve(outputRoot, "package.json"),
  '{"type":"module"}\n',
  "utf8",
);
