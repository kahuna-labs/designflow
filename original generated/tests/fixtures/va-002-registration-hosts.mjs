import assert from "node:assert/strict";
import Database from "better-sqlite3";
import Fastify from "fastify";
import { Worker } from "node:worker_threads";
import { pathToFileURL } from "node:url";

const buildRoot = process.argv[2];
assert.ok(buildRoot);
const load = async (path) => import(pathToFileURL(`${buildRoot}/${path}`).href);

const [
  { SQLiteDatastore },
  { SqlitePersistenceCompositionHost },
  { SqliteTransactionScope },
  { ApplicationServerWorkerMessageRegistrationHost },
  { ApplicationServerWorkerMessageListener },
  { ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay },
  { FastifyApiRouteHandlers },
  { FastifyRouteRegistrationHost },
  { FastifySessionAuthenticationGuard },
  { FastifySessionCookieAdapter },
  { FastifyCsrfOriginGuard },
  { FastifyErrorResponseMapper },
  { ReadinessEndpoint },
] = await Promise.all([
  load("apps/api/src/db/sqlite-datastore.js"),
  load("apps/api/src/db/sqlite-persistence-composition-host.js"),
  load("apps/api/src/db/sqlite-transaction-scope.js"),
  load("apps/api/src/exports/application-server-worker-message-registration-host.js"),
  load("apps/api/src/export-worker/application-server-worker-message-listener.js"),
  load("apps/api/src/exports/application-server-to-export-worker-owned-resource-authorization-relay.js"),
  load("apps/api/src/http/fastify-api-route-handlers.js"),
  load("apps/api/src/http/fastify-route-registration-host.js"),
  load("apps/api/src/auth/fastify-session-authentication-guard.js"),
  load("apps/api/src/auth/fastify-session-cookie-adapter.js"),
  load("apps/api/src/http/fastify-csrf-origin-guard.js"),
  load("apps/api/src/http/fastify-error-response-mapper.js"),
  load("apps/api/src/http/readiness-endpoint.js"),
]);

const connection = new Database(":memory:");
try {
  const scope = new SqliteTransactionScope(connection);
  const datastore = new SQLiteDatastore(connection, scope);
  assert.throws(
    () => SqlitePersistenceCompositionHost.register_sqlite_participants(undefined, datastore, scope),
    /connection|required/i,
  );
  assert.throws(
    () => SqlitePersistenceCompositionHost.register_sqlite_participants(connection, {}, scope),
    /SQLiteDatastore|required/i,
  );
  SqlitePersistenceCompositionHost.register_sqlite_participants(connection, datastore, scope);
  assert.throws(
    () => SqlitePersistenceCompositionHost.register_sqlite_participants(connection, datastore, scope),
    /already been frozen/i,
  );
  assert.throws(
    () => SqlitePersistenceCompositionHost.register_sqlite_participants(connection, datastore, scope),
    /already been frozen/i,
  );
} finally {
  connection.close();
}

const worker = new Worker("setInterval(() => {}, 1000)", { eval: true });
try {
  const messageHost = new ApplicationServerWorkerMessageRegistrationHost();
  const messageListener = new ApplicationServerWorkerMessageListener({}, {});
  const authorizationRelay = new ApplicationServerToExportWorkerOwnedResourceAuthorizationRelay({});
  assert.throws(
    () => messageHost.register_worker_message_participants(null, messageListener, authorizationRelay),
    /Worker instance|required/i,
  );
  assert.throws(
    () => messageHost.register_worker_message_participants(worker, {}, authorizationRelay),
    /listener instance|required/i,
  );
  messageHost.register_worker_message_participants(worker, messageListener, authorizationRelay);
  assert.throws(
    () => messageHost.register_worker_message_participants(worker, messageListener, authorizationRelay),
    /already frozen/i,
  );
  assert.throws(
    () => messageHost.register_worker_message_participants(worker, messageListener, authorizationRelay),
    /already frozen/i,
  );
} finally {
  await worker.terminate();
}

const createFastifyParticipants = () => {
  const cookieAdapter = new FastifySessionCookieAdapter();
  const apiHandlers = new FastifyApiRouteHandlers(...Array.from({ length: 13 }, () => ({})));
  const readiness = new ReadinessEndpoint({ isReady: () => true });
  const guard = new FastifySessionAuthenticationGuard({}, cookieAdapter);
  const csrf = new FastifyCsrfOriginGuard();
  const errors = new FastifyErrorResponseMapper();
  return [apiHandlers, readiness, guard, csrf, cookieAdapter, errors];
};

const participants = createFastifyParticipants();
const application = Fastify();
const routeHost = new FastifyRouteRegistrationHost(application);
assert.throws(
  () => routeHost.register_fastify_participants(undefined, ...participants.slice(1)),
  /incomplete|required/i,
);
assert.throws(
  () => routeHost.register_fastify_participants({}, ...participants.slice(1)),
  /incomplete|required/i,
);
routeHost.register_fastify_participants(...participants);
await application.ready();
assert.throws(
  () => routeHost.register_fastify_participants(...participants),
  /already frozen/i,
);
await application.close();

const lateApplication = Fastify();
const lateHost = new FastifyRouteRegistrationHost(lateApplication);
await lateApplication.listen({ host: "127.0.0.1", port: 0 });
try {
  assert.throws(
    () => lateHost.register_fastify_participants(...createFastifyParticipants()),
    /after the server starts listening/i,
  );
} finally {
  await lateApplication.close();
}

process.stdout.write("registration-host checks passed\n");
