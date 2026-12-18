# Source-byte file persistence authority

`BackendSourceFileStorage` is authoritative for original image-source bytes. `SQLiteDatastore` is authoritative for image-source metadata and persisted references.

## Configured root

The storage root is supplied by `BACKEND_SOURCE_STORAGE_LOCATION`. No default location is selected. Storage paths are internal and must not be exposed through application responses.

## Accepted source objects

Each accepted source object is keyed by its `ImageSourceIdentity` and stored as a
single immutable file below the configured root. The UTF-8 identity bytes are
hex-encoded for the filesystem path component, so an identity cannot select a
path outside the configured root:

- **Accepted relative path:** `source-objects/<hex(UTF8(sourceId))>`
- **Staged relative path:** `.staged-source-objects/<hex(UTF8(sourceId))>`
- **Key:** `<sourceId>`
- **Value:** Original accepted PNG or JPEG image bytes

Promotion creates the accepted path as a hard link to the completely written
staged file, then removes the staged name. Both directories reside below the
configured root, so promotion does not expose partially copied bytes or
overwrite an existing accepted object. A staged file is written exclusively
and synchronized before promotion.

Accepted bytes are immutable and retrievable by `ImageSourceIdentity`. Staged bytes are not usable as accepted sources until their corresponding source records and references are durably committed. Failed staging or database commits require removal of staged bytes.

Accepted bytes may be removed only after durable reference accounting establishes that no qualifying persisted references remain. Qualifying references include live document collections, retained revisions, and personal templates.

## Export artifacts

Completed export bytes are stored separately from source objects and keyed by
their `ExportOperationIdentity`:

- **Relative path:** `export-artifacts/<hex(UTF8(exportOperationId))>`
- **Value:** Complete rendered PNG, standalone SVG, or PDF bytes

The file is first written and synchronized under a temporary name, then linked
to its operation-keyed path. The operation-keyed path is never overwritten.
`BackendSourceFileStorage.readExportArtifact` returns `null` when no artifact
exists. Export operation status remains process-lifetime state owned by
`ExportJobCoordinator`; only its successful terminal state authorizes returning
stored bytes. Export artifacts are not source objects and are not subject to
image-source reference accounting.
