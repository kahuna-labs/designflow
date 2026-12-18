# Large documents and canvas sections

The large-document extension supersedes the original 300-layer, five-variant-member, five-page and 40-image-source caps. Defaults now allow 50,000 authored layers, 1,000 pages, 5,000 component definitions, 1,000 variant families, 1,000 members per family, 20,000 instances and 500,000 resolved component occurrences. Installation budgets are published to the authenticated client before editing starts. Native commands, revision saves, Figma import and portable-package operations share these budgets.

Image collections have no fixed per-document count limit. Their source bytes, descriptor metadata, decoded image allocations, account storage and archive expansion consume configurable budgets. Sources remain immutable and owner-authorized. Asset rows are virtualized and fetch 96 × 96 pixel PNG thumbnails near the viewport. The canvas requests WebP previews sized to the visible placements, zoom and device pixel ratio. Layers and component instances that use the same source share one preview. The canvas lowers preview resolutions as needed to fit the configured decoded memory budget and releases previews when their sources leave the viewport. Four canvas requests can run concurrently. The server generates at most two thumbnails or previews at a time and caches the encoded results in a shared, byte-bounded LRU. Export and package operations read the immutable originals.

## Processing and rendering

Immutable snapshots share unchanged layer records in commands and undo history. Scene indexes cache identities, parent/child relationships, masks and Boolean operands. Selection retains the existing document reference. Independent geometry/appearance edits validate affected layers and ancestors; edits involving auto layout, component relationships or hierarchy use the existing complete resolver. Gesture staleness checks use reference identity before the structural fallback.

Snapping indexes sorted geometric axis features and queries the same existing five-screen-pixel tolerance, priorities and stable identities. Authored SVG rendering is memoized separately from selection/hover overlays. Conservative transformed bounds cull offscreen subtrees, including overflowing content and paint margins. Bounds are cached per immutable snapshot and independent edits invalidate affected subtrees and ancestors. Culling never removes authored layers or changes hit/selection rules. The layer tree renders a window of 28px rows with overscan, retains the dragged row, and preserves native renaming, visibility, locking, component occurrences and drop handlers. Image and component asset lists are also virtualized. Import compatibility reports paginate affected layers so large warning collections do not create an unbounded table.

## Search and sections

Pages remain permanently accessible. Search layers appears above the Layers hierarchy; its filter menu selects type, visibility and locking. Matches retain their ancestor chain and search collapsed descendants without changing the authored document or stored tree expansion.

Choose **Section** in the Frame tool dropdown, or press **Shift+S**, then drag its bounds. Eligible fully enclosed siblings are reparented while retaining their world geometry. Rename the section inline in Layers. Dragging a selected section moves its contents together; resizing its bounds preserves contained objects' world geometry and does not scale them. Frame and section bounds have no fixed maximum logical dimension; finite geometry and valid layout remain required. These operations use ordinary selection and undo/redo. Sections are native frames marked `containerRole: "section"` with free positioning, rather than a new foreign object type. The canvas displays their name and neutral boundary; the boundary is editor feedback and does not appear in exports. Figma SECTION nodes translate in both directions, and `.dfpkg` preserves the role and hierarchy without a format-version change. Frames directly within sections remain eligible prototype screens; sections themselves are organizational containers.

## Measured verification

The following local Node 22 results use real Fastify handlers, isolated SQLite/storage, the production browser stores, the native OpenPencil codec and authored SVG rendering. They use synthetic editable rectangles within a section; selection and drag proposal p95 values use 60 samples. Import/save measurements include HTTP client parsing and validation. Zoom measures the SVG projection after cached initial bounds; it does not measure Chromium painting or frame rate. Each viewport rendered 41 layers out of the full document. These values are measurements, not responsiveness guarantees for every scene.

| Layers | .dfpkg import | .fig import | Selection p95 | Drag proposal p95 | Search | Zoom projection | Save |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1000 | 88.20 ms | 104.36 ms | 0.13 ms | 3.06 ms | 0.81 ms | 2.13 ms | 99.79 ms |
| 5000 | 325.21 ms | 472.38 ms | 0.03 ms | 6.46 ms | 3.18 ms | 4.74 ms | 397.67 ms |
| 10000 | 651.22 ms | 834.41 ms | 0.03 ms | 11.35 ms | 7.21 ms | 3.44 ms | 712.56 ms |

The separate 10,000-layer pointer test exercises the production pointer down/move/release bindings, snapping, selection, preview isolation and undo/redo; measured move p95 was about 32 ms in this run. Tests also cover drawing a section around existing objects, moving its children, resizing bounds, `.fig`/`.dfpkg` round trips, a 14-member variant family, 64 image sources and authorized thumbnail access. The actual Figma-generated `structure.fig` fixture continues to pass the existing editable import/export tests. External reopening in Figma and Chromium visual/performance verification remain manual.

Run `npm run test:large-documents` for the focused checks, or `npm run test:figma` for the full native-format suite. Machine-readable benchmark results are written to `/tmp/designflow-large-document-benchmark.json`.

## Manual browser verification

1. Import your 1,000-, 5,000- and 10,000-layer documents. Record import completion, select layers near the top and bottom of the tree, extend selection, drag, zoom and save. Verify undo/redo and reload preserve edits.
2. Scroll Layers and Assets through the full collections. Search a collapsed descendant; filter by section/image/text, hidden/visible and locked/unlocked. Confirm ancestor rows, renaming, visibility, locking, selection synchronization and drag/drop still work.
3. Use Shift+S to draw a named section around existing layers. Rename it; drag it through a child; resize its left/top and right/bottom edges. Confirm objects move with the section but keep their canvas position when only its bounds resize. Undo/redo each change.
4. Export and reimport both formats. Confirm section names, bounds, hierarchy, image sources, layout and prototype links. Reopen the `.fig` export in Figma separately.
5. Load a collection with more than 40 images. Confirm thumbnails populate as you scroll and distant images load as you pan to them. Check the Network panel for small `/thumbnail` responses rather than eager full-source preview downloads.


## Step 9: large logical frames

The former 4096-unit rectangular dimension check and the later one-million-unit section cap are removed. Free frames, auto layout, parent-assigned Fill sizes, independent property edits, canvas resize handles and component definitions all use finite logical geometry without a raster-derived maximum. The inspector accepts those dimensions through the same layout commands. Native saves and portable/Figma validation use nonnegative finite sizes; the importer preserves supplied geometry instead of raising small/zero sizes to an artificial floor. Interactive/layout rectangular operations retain their one-unit minimum and existing invalid-geometry rules.

The Themesberg document's Mobile frame imports at **12705 × 6858.41845703125** logical units, with horizontal Auto layout and Hug sizing on both axes. Its 29 child screens and 80-unit gap remain intact. The full resolver and inspector resize path now accept its existing bounds rather than rejecting any dimension over 4096. Explicit resizing retains the existing applicable sizing-mode transition and child constraints; imported dimensions are never clamped to export resolution.

PNG budgets apply to resulting pixels, after export scale: by default 8192 pixels per axis and 256 MiB of RGBA pixels. Both page and layer/frame exports enforce the same budget in the client and worker. PNG supports positive fractional scales and an explicit Fit action that changes output sampling without changing document geometry. Mobile can use 0.5× output (6353 × 3429 pixels). SVG and vector PDF retain their logical bounds; localized PDF shadow rasters have a separate 4096-pixel default effect limit and memory budget.

The numerical audit found no active ±20000 coordinate restriction or eight-level hierarchy restriction in the current editing validators. Layer/page/component counts use the configurable production budgets established earlier. Source-image dimensions remain a separate raster-source constraint (4096 pixels per axis, with source-byte and decoded-memory budgets). Zoom (0.01–800%), text/appearance property domains and existing Boolean-operation operand constraints remain unchanged; none limits frame dimensions. Browser interaction verification remains manual; no test files or test runs were added for Step 9.
