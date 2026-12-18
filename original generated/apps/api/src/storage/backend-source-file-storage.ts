import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  link,
  mkdir,
  open,
  readFile,
  rm,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { BackendRuntimeConfig } from "../config/backend-runtime-config.js";
import type {
  ExportOperationIdentity,
  ImageSourceIdentity,
} from "../domain/primitives.js";

function isErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === code
  );
}

async function writeNewFile(path: string, bytes: Uint8Array): Promise<void> {
  const file = await open(path, "wx", 0o600);

  try {
    await file.writeFile(bytes);
    await file.sync();
    await file.close();
  } catch (error) {
    await file.close().catch(() => undefined);
    await rm(path, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function writeImmutableFile(path: string, bytes: Uint8Array): Promise<void> {
  const temporaryPath = join(dirname(path), `.${randomUUID()}.tmp`);

  try {
    await writeNewFile(temporaryPath, bytes);
    // Linking a fully written temporary file makes the accepted name visible
    // atomically and refuses to replace an existing immutable object.
    await link(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

export class BackendSourceFileStorage {
  private static lifecycleQueue: Promise<void> = Promise.resolve();
  private static readonly lifecycleContext = new AsyncLocalStorage<boolean>();

  /**
   * Keeps source lookup/read and reference reclamation in one process-local
   * lifecycle. Nested storage calls reuse the active operation.
   */
  public static async withSourceLifecycleLock<T>(
    operation: () => T | Promise<T>,
  ): Promise<T> {
    if (this.lifecycleContext.getStore() === true) {
      return await operation();
    }

    const predecessor = this.lifecycleQueue;
    let release!: () => void;
    this.lifecycleQueue = new Promise<void>((resolveQueue) => {
      release = resolveQueue;
    });

    await predecessor;

    try {
      return await this.lifecycleContext.run(true, operation);
    } finally {
      release();
    }
  }

  private static getStorageRoot(): string {
    const location = BackendRuntimeConfig.getBackendSourceStorageLocation();
    if (location.length === 0) {
      throw new Error("Source storage requires a configured location.");
    }

    return resolve(location);
  }

  private static objectKey(identity: string): string {
    if (identity.length === 0 || identity.includes("\0")) {
      throw new Error("Source storage requires a valid object identity.");
    }

    // Encode the full identity as a single safe filesystem path component.
    return Buffer.from(identity, "utf8").toString("hex");
  }

  private static stagedSourcePath(sourceId: ImageSourceIdentity): string {
    return join(
      this.getStorageRoot(),
      ".staged-source-objects",
      this.objectKey(sourceId),
    );
  }

  private static acceptedSourcePath(sourceId: ImageSourceIdentity): string {
    return join(
      this.getStorageRoot(),
      "source-objects",
      this.objectKey(sourceId),
    );
  }

  private static exportArtifactPath(
    operationId: ExportOperationIdentity,
  ): string {
    return join(
      this.getStorageRoot(),
      "export-artifacts",
      this.objectKey(operationId),
    );
  }

  public static async stageSourceBytes(
    sourceId: ImageSourceIdentity,
    bytes: Uint8Array,
  ): Promise<void> {
    const stagedPath = this.stagedSourcePath(sourceId);

    if (bytes.byteLength === 0) {
      throw new Error("Source storage cannot stage an empty payload.");
    }

    await mkdir(dirname(stagedPath), { recursive: true, mode: 0o700 });
    await writeNewFile(stagedPath, bytes);
  }

  public static async promoteStagedSource(
    sourceId: ImageSourceIdentity,
  ): Promise<void> {
    const stagedPath = this.stagedSourcePath(sourceId);
    const acceptedPath = this.acceptedSourcePath(sourceId);

    await mkdir(dirname(acceptedPath), { recursive: true, mode: 0o700 });

    // Both paths are under the configured root, so linking promotes the
    // complete staged object without exposing a partially copied file.
    await link(stagedPath, acceptedPath);

    await rm(stagedPath, { force: true });
  }

  public static async readSourceBytes(
    sourceId: ImageSourceIdentity,
  ): Promise<Uint8Array> {
    return this.withSourceLifecycleLock(
      async () =>
        new Uint8Array(await readFile(this.acceptedSourcePath(sourceId))),
    );
  }

  public static async removeStagedSource(
    sourceId: ImageSourceIdentity,
  ): Promise<void> {
    await rm(this.stagedSourcePath(sourceId), { force: true });
  }

  public static async removeUnreferencedSource(
    sourceId: ImageSourceIdentity,
  ): Promise<void> {
    // Callers establish durable reference absence before requesting reclamation.
    await this.withSourceLifecycleLock(async () => {
      await rm(this.acceptedSourcePath(sourceId), { force: true });
    });
  }

  public static async storeExportArtifact(
    operationId: ExportOperationIdentity,
    bytes: Uint8Array,
  ): Promise<void> {
    await this.writeExportArtifact(operationId, bytes);
  }

  public static async writeExportArtifact(
    operationId: ExportOperationIdentity,
    bytes: Uint8Array,
  ): Promise<void> {
    const artifactPath = this.exportArtifactPath(operationId);
    await mkdir(dirname(artifactPath), { recursive: true, mode: 0o700 });
    await writeImmutableFile(artifactPath, bytes);
  }

  public static async readExportArtifact(
    operationId: ExportOperationIdentity,
  ): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.exportArtifactPath(operationId)));
    } catch (error) {
      if (isErrorCode(error, "ENOENT")) {
        return null;
      }

      throw error;
    }
  }
}
