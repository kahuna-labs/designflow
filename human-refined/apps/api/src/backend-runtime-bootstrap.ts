import { Worker } from "node:worker_threads";
import { resourceBudgets } from "../../../packages/design-core/resources/resource-budgets.js";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import Fastify, { type FastifyInstance } from "fastify";
import Database from "better-sqlite3";

import { AccountAuthenticationProducer } from "./auth/account-authentication-producer.js";
import { AccountOwnedResourceAuthorizationProducer } from "./auth/account-owned-resource-authorization-producer.js";
import { AccountRegistrationProcessor } from "./auth/account-registration-processor.js";
import { AccountSessionManagementProcessor } from "./auth/account-session-management-processor.js";
import { ApplicationServerToBrowserAuthenticatedPrincipalRelay } from "./auth/application-server-to-browser-authenticated-principal-relay.js";
import { FastifySessionAuthenticationGuard } from "./auth/fastify-session-authentication-guard.js";
import { FastifySessionCookieAdapter } from "./auth/fastify-session-cookie-adapter.js";
import { BackendRuntimeConfig } from "./config/backend-runtime-config.js";
import { SqliteConnectivityProvider } from "./db/sqlite-connectivity-provider.js";
import { SQLiteDatastore } from "./db/sqlite-datastore.js";
import { SqlitePersistenceCompositionHost } from "./db/sqlite-persistence-composition-host.js";
import { SqliteTransactionScope } from "./db/sqlite-transaction-scope.js";
import { DocumentLibraryRetrievalProcessor } from "./documents/document-library-retrieval-processor.js";
import { DesignDocumentOperationProcessor } from "./documents/design-document-operation-processor.js";
import { SavedRevisionRetrievalProcessor } from "./documents/saved-revision-retrieval-processor.js";
import { ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay } from "./exports/application-server-to-export-worker-owned-resource-authorization-relay.js";
import { ApplicationServerWorkerMessageRegistrationHost } from "./exports/application-server-worker-message-registration-host.js";
import { ExportJobCoordinator } from "./exports/export-job-coordinator.js";
import { ExportWorkerRenderResultHandler } from "./exports/export-worker-render-result-handler.js";
import { ApplicationServerWorkerMessageListener } from "./export-worker/application-server-worker-message-listener.js";
import { FastifyApiRouteHandlers } from "./http/fastify-api-route-handlers.js";
import { FastifyCsrfOriginGuard } from "./http/fastify-csrf-origin-guard.js";
import { FastifyErrorResponseMapper } from "./http/fastify-error-response-mapper.js";
import { FastifyRouteRegistrationHost } from "./http/fastify-route-registration-host.js";
import { ReadinessEndpoint } from "./http/readiness-endpoint.js";
import { ImageAssetProcessor } from "./media/image-asset-processor.js";
import { PackageExportProcessor } from "./packages/package-export-processor.js";
import { PackageImportProcessor } from "./packages/package-import-processor.js";
import { BackendSourceFileStorage } from "./storage/backend-source-file-storage.js";
import { PersonalTemplateProcessor } from "./templates/personal-template-processor.js";
import { TemplateCollectionRetrievalProcessor } from "./templates/template-collection-retrieval-processor.js";
import type { ExportWorkerReadyMessage } from "../../../packages/design-core/types/export-worker-contracts.js";

function isExportWorkerReadyMessage(
  message: unknown,
): message is ExportWorkerReadyMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === "worker_ready"
  );
}

function waitForExportWorkerReady(worker: Worker): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      worker.removeListener("message", onMessage);
      worker.removeListener("error", onError);
      worker.removeListener("exit", onExit);
    };

    const onMessage = (message: unknown): void => {
      cleanup();
      if (isExportWorkerReadyMessage(message)) {
        resolve();
      } else {
        reject(new Error("The export worker sent an invalid startup message."));
      }
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onExit = (exitCode: number): void => {
      cleanup();
      reject(
        new Error(
          `The export worker exited before startup completed (code ${exitCode}).`,
        ),
      );
    };

    worker.once("message", onMessage);
    worker.once("error", onError);
    worker.once("exit", onExit);
  });
}

export class BackendRuntimeBootstrap {
  private initializationSucceeded = false;
  private applicationReady = false;
  private databaseConnection: Database.Database | undefined;
  private exportWorker: Worker | undefined;
  private shutdownPromise: Promise<void> | undefined;
  private readonly application: FastifyInstance = Fastify({ bodyLimit: resourceBudgets.maxDocumentJsonBytes + 1024 * 1024 });

  public async initialize(): Promise<void> {
    this.initializationSucceeded = false;

    try {
      const databaseLocation = SqliteConnectivityProvider.validate_config(
        BackendRuntimeConfig.getBackendSqliteDatabaseLocation(),
      );
      BackendRuntimeConfig.getBackendSourceStorageLocation();

      const openedConnection: unknown =
        SqliteConnectivityProvider.open_connection(databaseLocation);
      if (!(openedConnection instanceof Database)) {
        throw new TypeError(
          "SqliteConnectivityProvider did not return a better-sqlite3 connection.",
        );
      }
      const liveConnection: Database.Database = openedConnection;
      this.databaseConnection = liveConnection;

      liveConnection.pragma("foreign_keys = ON");

      const accountTable = liveConnection
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'accounts'",
        )
        .get();

      const transactionScope = new SqliteTransactionScope(liveConnection);

      if (accountTable === undefined) {
        const schema = readFileSync(
          new URL("./persistence/schema.sql", import.meta.url),
          "utf8",
        );

        await transactionScope.runTransaction(async () => {
          liveConnection.exec(schema);
        });
      }

      const documentColumns = liveConnection
        .prepare("PRAGMA table_info(documents)")
        .all() as Array<{ name: string }>;
      const hasPreviewAvailability = documentColumns.some(
        (column) => column.name === "preview_available",
      );
      if (!hasPreviewAvailability) {
        const migration = readFileSync(
          new URL(
            "./db/migrations/001_add_document_preview_available.sql",
            import.meta.url,
          ),
          "utf8",
        );
        await transactionScope.runTransaction(async () => {
          liveConnection.exec(migration);
        });
      }

      const datastore = new SQLiteDatastore(liveConnection, transactionScope);

      SqlitePersistenceCompositionHost.register_sqlite_participants(
        liveConnection,
        datastore,
        transactionScope,
      );

      const authenticationProducer = new AccountAuthenticationProducer(datastore);
      const authorizationProducer =
        new AccountOwnedResourceAuthorizationProducer(
          datastore,
          authenticationProducer,
        );
      const sessionCookieAdapter = new FastifySessionCookieAdapter();
      const sessionAuthenticationGuard =
        new FastifySessionAuthenticationGuard(
          authenticationProducer,
          sessionCookieAdapter,
        );
      const authenticatedPrincipalRelay =
        new ApplicationServerToBrowserAuthenticatedPrincipalRelay(
          authenticationProducer,
        );

      const savedRevisionRetrievalProcessor =
        new SavedRevisionRetrievalProcessor(
          authorizationProducer,
          datastore,
        );
      const documentLibraryRetrievalProcessor =
        new DocumentLibraryRetrievalProcessor(
          authorizationProducer,
          datastore,
        );
      const designDocumentOperationProcessor =
        new DesignDocumentOperationProcessor(
          authorizationProducer,
          datastore,
          transactionScope,
        );

      const worker = new Worker(
        new URL("./export-worker/export-worker.js", import.meta.url),
      );
      this.exportWorker = worker;
      const workerReady = waitForExportWorkerReady(worker);
      const exportJobCoordinator = new ExportJobCoordinator(
        authorizationProducer,
        datastore,
        worker,
      );
      const exportWorkerRenderResultHandler =
        new ExportWorkerRenderResultHandler(exportJobCoordinator);
      const workerMessageListener = new ApplicationServerWorkerMessageListener(
        exportJobCoordinator,
        exportWorkerRenderResultHandler,
      );
      const authorizationRelay =
        new ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay(
          authorizationProducer,
        );
      new ApplicationServerWorkerMessageRegistrationHost().register_worker_message_participants(
        worker,
        workerMessageListener,
        authorizationRelay,
      );
      await Promise.all([once(worker, "online"), workerReady]);

      const apiRouteHandlers = new FastifyApiRouteHandlers(
        new AccountRegistrationProcessor(datastore, transactionScope),
        new AccountSessionManagementProcessor(
          authenticationProducer,
          datastore,
          transactionScope,
        ),
        authenticatedPrincipalRelay,
        sessionCookieAdapter,
        designDocumentOperationProcessor,
        documentLibraryRetrievalProcessor,
        savedRevisionRetrievalProcessor,
        exportJobCoordinator,
        new ImageAssetProcessor(
          authorizationProducer,
          datastore,
          transactionScope,
        ),
        new PackageExportProcessor(
          authorizationProducer,
          savedRevisionRetrievalProcessor,
          datastore,
        ),
        new PackageImportProcessor(
          authorizationProducer,
          datastore,
          transactionScope,
        ),
        new PersonalTemplateProcessor(
          authorizationProducer,
          BackendSourceFileStorage,
          savedRevisionRetrievalProcessor,
          datastore,
          transactionScope,
        ),
        new TemplateCollectionRetrievalProcessor(
          authorizationProducer,
          datastore,
        ),
      );

      const errorResponseMapper = new FastifyErrorResponseMapper();
      const csrfOriginGuard = new FastifyCsrfOriginGuard();
      const readinessEndpoint = new ReadinessEndpoint(this);
      new FastifyRouteRegistrationHost(this.application).register_fastify_participants(
        apiRouteHandlers,
        readinessEndpoint,
        sessionAuthenticationGuard,
        csrfOriginGuard,
        sessionCookieAdapter,
        errorResponseMapper,
      );

      await this.application.ready();
      if (worker.threadId === -1) {
        throw new Error("The export worker exited during server initialization.");
      }
      this.applicationReady = true;
      this.initializationSucceeded = true;
    } catch (error: unknown) {
      this.initializationSucceeded = false;
      await this.releaseOwnedResources().catch(() => undefined);
      throw error;
    }
  }

  public async shutdown(): Promise<void> {
    if (this.shutdownPromise !== undefined) {
      return await this.shutdownPromise;
    }

    this.initializationSucceeded = false;
    this.shutdownPromise = (async () => {
      let shutdownError: unknown;

      if (this.applicationReady) {
        this.applicationReady = false;
        try {
          await this.application.close();
        } catch (error: unknown) {
          shutdownError = error;
        }
      }

      try {
        await this.releaseOwnedResources();
      } catch (error: unknown) {
        shutdownError ??= error;
      }

      if (shutdownError !== undefined) {
        throw shutdownError;
      }
    })();

    return await this.shutdownPromise;
  }

  private async releaseOwnedResources(): Promise<void> {
    const worker = this.exportWorker;
    this.exportWorker = undefined;
    const connection = this.databaseConnection;
    this.databaseConnection = undefined;
    let releaseError: unknown;

    if (worker !== undefined) {
      try {
        await worker.terminate();
      } catch (error: unknown) {
        releaseError = error;
      }
    }

    if (connection?.open === true) {
      try {
        connection.close();
      } catch (error: unknown) {
        releaseError ??= error;
      }
    }

    if (releaseError !== undefined) {
      throw releaseError;
    }
  }

  public isReady(): boolean {
    return this.initializationSucceeded;
  }

  public getFastifyApplication(): FastifyInstance {
    if (!this.initializationSucceeded) {
      throw new Error("The backend runtime is not initialized.");
    }

    return this.application;
  }
}
