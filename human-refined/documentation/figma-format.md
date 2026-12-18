# Native Figma files

The Documents workspace accepts `.fig` through **Import file**, alongside the existing `.dfpkg` picker and drop target. The editor header exposes **Save local copy (.fig)** through its download icon. An unsaved document is saved before the local copy is captured; later edits do not change that captured revision. `.dfpkg` remains DesignFlow's native portable format for complete preservation of its own model.

Imported records become ordinary `DesignCompositionSnapshot` layers and use the existing canvas, inspector, hierarchy, selection, commands, undo/redo and saved-revision lifecycle. No OpenPencil scene graph or source-specific editor is retained in the document. Unsupported properties produce a compatibility report identifying the Figma layer name, original GUID, property and resulting behavior. The import success toast opens that report again.

## Published dependencies

The API pins `@open-pencil/fig` and `@open-pencil/kiwi` to the installed published **0.18.0** artifacts from [OpenPencil](https://github.com/open-pencil/open-pencil). Their package manifests, exported declaration files and implementation were checked directly; integration uses public package entry points:

| Entry point | Interfaces used |
| --- | --- |
| `@open-pencil/fig` | `parseFigBuffer`, `readZipDirectory`, `writeFigArchive`, `figArchiveMetaJSON` |
| `@open-pencil/fig/node-change` | `resolveVectorNetwork`, `encodeVectorNetworkBlob`, `encodePathCommandsBlob` |
| `@open-pencil/kiwi/fig/codec` | `initCodec`, `getSchemaBytes`, `createNodeChangesMessage`, `encodeMessage`, `NodeChange`, `Paint` |
| `@open-pencil/kiwi/fig/container` | `figFileKind`, `loadFigDataCompressor` |
| `@open-pencil/kiwi/fig` | `GUID` type |

Kiwi does **not** publish a root entry point. `parseFigBuffer` is synchronous after codec initialization and returns native records, decoded blobs and image entries. `writeFigArchive` expects image names prefixed with `images/`. The exporter writes the published schema and native Kiwi records, with Zstandard document compression including a declared content size. Font-name structs include the required `postscript` member. Editable text also includes saved glyph data; it is never replaced by paths.

OpenPencil is MIT licensed, copyright 2026 Danila Poyarkov and OpenPencil contributors. Its Kiwi runtime incorporates Evan Wallace's MIT implementation, copyright 2016–2023. The published notices are retained in [licenses/open-pencil-MIT.txt](licenses/open-pencil-MIT.txt) and [licenses/kiwi-NOTICE.txt](licenses/kiwi-NOTICE.txt); installed packages also retain their own notices.

## Supported translation

| Feature | Editable translation and limits |
| --- | --- |
| Pages and hierarchy | All design canvases, names, sibling order, visibility, locks, translations and rotations. Internal component canvases become accessible Components pages. Sized-shape skew/reflection is reported; vector transforms are baked into editable points. |
| Geometry | Frames, groups, rectangles, ellipses, polygons, lines and Bézier vector networks, including compound holes. Supported Boolean operations retain every editable operand. Geometric masks retain boundary and content layers. Specialized primitives with saved paths can become ordinary editable vectors. |
| Appearance | Solid or linear-gradient fill, centered solid/dashed stroke, outer shadow, opacity and uniform corner radius. Extra paints, blend modes, effects and independent corners are reported. |
| Text | Editable content, bundled sans/serif/mono family, Regular/Bold, italic, size, line height, tracking, horizontal alignment and wrapping. Font substitutions, mixed character styles, unsupported decorations and model-range limits are reported. Export uses metric-compatible Arial, Times New Roman or Courier New. |
| Images | Embedded original PNG/JPEG sources, Cover/Contain and translated crops. Other decodable formats are converted to PNG and reported. Primitive image boundaries become ordinary image and geometric-mask layers where necessary. Image adjustments, tiling, extra zoom and rotation are reported. |
| Components | Linked main definitions, instances, supported text/fill/image/visibility overrides and the model's single-property variant families. Nested main definitions remain editable on the Components page with linked instances at their original positions. Independent instance scaling and unsupported claims are reported. |
| Layout | Horizontal/vertical auto layout, Fixed/Hug/Fill where applicable, gap, four padding values, alignment and space-between. Free-positioned frame children retain horizontal and vertical Scale constraints. Export resolves instance text/visibility overrides independently for Hug dimensions. Grid, wrapping, absolute flow children and unsupported alignment fall back to saved free-positioned geometry with a report. |
| Prototype | Click navigation, back, overlays, close-overlay, variant changes, start frames and supported transitions. Other triggers/actions are reported. |

Unmodeled resources such as variables, style bindings, plugin data, video and advanced prototype behavior are not native DesignFlow features. Supported resolved values are retained; the report explains affected properties. Figma FigJam and Slides documents are rejected. This is an interoperability format, not a guarantee of lossless transport for every Figma property.

## Server and persistence

`POST /api/figma/import` accepts multipart `file` and returns HTTP 201 with the normal imported-document response plus `compatibilityReport`. Invalid or unsupported input returns `INVALID_FIGMA_FILE` / HTTP 422 before any document is committed. Import checks archive paths, resource and expanded-size bounds, native canvas chunk bounds, image decoding and model references. Zstandard chunks require a declared content size. Image and package limits are the existing limits: 40 images, 20 MiB per image, 4096 pixels per dimension, and the existing total/archive/account quotas.

The format adapter translates into a temporary native package and delegates to `PackageImportProcessor`, reusing ownership checks, identity remapping, source validation, staging, quota checks and atomic document/revision/source commit. No additional document store is introduced.

`POST /api/figma/export` accepts `{documentId, revisionId, filename}` and returns a binary attachment. It captures the owned immutable saved revision and original source bytes through `PackageExportProcessor`, then translates into native Figma records. Measurement-only scoped component definitions account for instance overrides without changing the authored design or emitted component links. The existing design engine is unchanged.

## Verification

Run `npm run test:figma`. The tests compile the API, use disposable SQLite/storage and exercise the production Fastify routes and browser HTTP/store interfaces without restarting the user's application.

The real Figma-generated fixture [structure.fig](structure.fig), container version 48, imports with two pages, eight editable vector layers, three image sources, a rotated hierarchy and linked component text/fill overrides. Tests edit native geometry/crops, undo/redo, save/reload, export and reimport. A second fixture covers gradients, strokes, shadows, radii, compound holes, Boolean operands, masks, variants, auto layout, independent Hug instance overrides and prototype relationships. Authentication, atomic malformed/oversized rejection and the existing `.dfpkg` export are also checked.

The tests write `structure-designflow.fig`, `all-features.fig` and the source compatibility report to `/tmp/designflow-figma-verification/`. **Reopening the exported files in Figma remains a required manual check.** A successful codec round trip does not prove Figma's own interpretation.

For that check, import `structure-designflow.fig` into Figma Drafts and confirm both pages open, the rotated groups and eight logo vectors remain editable, all images appear, Component 2 displays XYZ, and Component 3 retains its red fill override. In `all-features.fig`, check auto layout, the two differently sized Hug instances, the vector hole, editable Boolean operands and prototype links. In DesignFlow, refresh after one API restart, use Documents → Import file, and try the same fixture followed by Save local copy (.fig).


Canvas sections now translate between native `containerRole: "section"` frame records and Figma SECTION nodes, retaining names, bounds and ordinary editable contained layers. Frames inside sections remain prototype screens. Resource limits use the installation budgets described in [large-documents.md](large-documents.md), with no fixed 40-image cap.
