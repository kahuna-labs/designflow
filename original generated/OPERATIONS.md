# Local runtime operations

Run the browser and API from the repository root with Node.js 22.13.1 and npm 10.9.2. The API and browser read their existing `.env` files; neither selects a fallback API origin, database path, source-storage path, listener host, or listener port.

## Configure this checkout

Set `VITE_FRONTEND_HTTP_API_BASE` in `apps/web/.env` to the actual local API origin. Set `BACKEND_SQLITE_DATABASE_LOCATION` and `BACKEND_SOURCE_STORAGE_LOCATION` in `apps/api/.env` to this installation's SQLite file and source-storage directory. These values are installation-specific and must be supplied before starting the application.

The API listener host and port are explicit process arguments. Choose the local host and port for this installation and use the same origin in `VITE_FRONTEND_HTTP_API_BASE`.

## Start

Working directory for all commands: repository root.

Build the API process output and its required schema, migration, and local-font assets:

```sh
npm run build:api
```

Start the API with the configured persistence locations and the installation's explicit listener values:

```sh
node --env-file=apps/api/.env .build/api/apps/api/src/server.js --host <configured-local-host> --port <configured-local-port>
```

The equivalent root npm command is `npm run start:api -- --host <configured-local-host> --port <configured-local-port>`.

The process prints the origin after the API has initialized and started listening. Check readiness at `<printed-origin>/ready`.

In a second terminal, start the browser runtime:

```sh
npm exec --workspace @designflow/web -- vite --config vite.config.ts
```

Vite serves `apps/web/index.html` and exposes `VITE_FRONTEND_HTTP_API_BASE` to the browser. Open the local URL printed by Vite.

## Stop and restart

Press Ctrl+C in each foreground runtime terminal. The API handles SIGINT and SIGTERM by closing its Fastify listener, terminating its export worker, and closing its SQLite connection before exiting. Vite stops when its terminal receives Ctrl+C.

The API may be started again with the same configured database and source-storage locations after shutdown. `npm run test:va-001` independently exercises API initialization, readiness, graceful stop, database reopen, and a second start using disposable paths.
