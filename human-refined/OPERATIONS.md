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

## Native Figma files

Native `.fig` import and local-copy export run in the API using the pinned OpenPencil packages installed by `npm ci`. After updating this integration, build the API and restart its existing process once before using Documents → Import file or the editor's Save local copy (.fig) control. The browser remains served by the existing Vite runtime. Format support, compatibility reports, endpoints and verification steps are documented in [documentation/figma-format.md](documentation/figma-format.md).


## Resource budgets for large documents

Configure positive integer values on the API process; byte budgets use bytes. The authenticated `GET /api/resource-budgets` response initializes the browser policy before the editor/library mounts. Restart the API after changing its environment. See [large-document behavior and measurements](documentation/large-documents.md).

| Environment variable | Default |
| --- | ---: |
| `DESIGNFLOW_MAX_DOCUMENT_LAYERS` | 50,000 |
| `DESIGNFLOW_MAX_DOCUMENT_PAGES` | 1,000 |
| `DESIGNFLOW_MAX_COMPONENT_DEFINITIONS` | 5,000 |
| `DESIGNFLOW_MAX_VARIANT_FAMILIES` | 1,000 |
| `DESIGNFLOW_MAX_VARIANTS_PER_FAMILY` | 1,000 |
| `DESIGNFLOW_MAX_COMPONENT_INSTANCES` | 20,000 |
| `DESIGNFLOW_MAX_RESOLVED_OCCURRENCES` | 500,000 |
| `DESIGNFLOW_MAX_DOCUMENT_JSON_BYTES` | 134,217,728 (128 MiB) |
| `DESIGNFLOW_MAX_ASSET_METADATA_BYTES` | 33,554,432 (32 MiB) |
| `DESIGNFLOW_MAX_DOCUMENT_SOURCE_BYTES` | 536,870,912 (512 MiB) |
| `DESIGNFLOW_MAX_ACCOUNT_STORAGE_BYTES` | 2,147,483,648 (2 GiB) |
| `DESIGNFLOW_MAX_IMPORT_MEMORY_BYTES` | 2,147,483,648 (2 GiB) |
| `DESIGNFLOW_MAX_IMAGE_SOURCE_BYTES` | 20,971,520 (20 MiB) |
| `DESIGNFLOW_MAX_DECODED_IMAGE_BYTES` | 67,108,864 (64 MiB) |
| `DESIGNFLOW_MAX_THUMBNAIL_CACHE_BYTES` | 33,554,432 (32 MiB) |

Archive expansion is bounded by the smaller of document source-plus-manifest bytes and half the import memory budget, reserving space for compressed/expanded buffers. Archive directory indexing consumes the metadata budget. The decoded image budget bounds admitted source pixels and the estimated canvas preview working set at four bytes per pixel. The editor reduces preview resolutions to fit that budget. Source dimensions remain capped at 4096 per axis. The thumbnail cache budget bounds the server’s shared cache of encoded thumbnails and canvas previews. Actual process memory also includes browser and codec allocations. Size the process/container memory for concurrent requests, codec objects and export workers as well. Account storage rechecks remain transactional; adjusting this budget does not remove existing images or rewrite saved revisions.


### Logical dimensions and raster export budgets

Logical frame/section dimensions have no fixed maximum. Configure raster sampling separately:

| Environment variable | Default | Applies to |
| --- | ---: | --- |
| `DESIGNFLOW_MAX_RASTER_EXPORT_DIMENSION` | 8192 | PNG output pixels on each axis, after scale |
| `DESIGNFLOW_MAX_RASTER_EXPORT_BYTES` | 268435456 (256 MiB) | PNG/effect estimated RGBA allocation |
| `DESIGNFLOW_MAX_RASTER_EFFECT_DIMENSION` | 4096 | Localized PDF shadow raster pixels on each axis |

SVG and PDF logical page/frame bounds do not inherit these PNG resolution limits. PNG fractional scale and Fit change output resolution while retaining the complete authored composition. Restart the API to publish changed budget settings to the client.
