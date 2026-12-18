# DesignFlow — Personal Interface Design & Prototyping Editor

## 0. Product definition

DesignFlow is a self-hostable browser-based visual design and interactive prototyping application, inspired by Figma Design. An individual signs in, opens or creates a design document and works directly on a two-dimensional canvas: drawing interface elements, arranging layers, editing vector geometry, designing responsive layouts, building reusable components, connecting screens into interactive prototypes and exporting finished designs.

The editor is the product. A document assembled through forms, lists of database records, generated code or administrative screens is not a substitute for an interactive design application. The user must be able to design an interface, inspect its structure, change it visually and experience its prototype without leaving the normal application workflow. Geometry, hierarchy, layout, component inheritance, prototype behavior and rendered output must describe the same design.

Each account is private. Multiple people may independently register and use the installation. There is no collaboration, sharing, organization, workspace membership, invitation, role hierarchy, commenting, public publishing or account administration interface. Generative AI, website deployment, code generation, developer handoff, external component libraries, plugins, arbitrary scripting, animation timelines, 3D design, unrestricted vector networks and import of proprietary Figma files are outside scope. Demo credentials, reset facilities, sample projects and tutorial notices are not product features.

**Contract interpretation.** Every numbered requirement is mandatory unless explicitly marked MAY. This document defines a bounded product, not complete Figma parity. Commercial-product behavior, external documentation, example applications, screenshots and evaluator preferences do not add obligations. The browser application must use React and Material UI (MUI). Use a consistently customized MUI theme suitable for a compact, professional desktop design application. Specialized canvas interactions and editor controls may use custom components where appropriate; persistent application data must use SQLite. Media bytes may be stored outside the database. Other implementation choices are free. Open-source dependencies may be installed. At evaluation time the application must function without public internet access, paid services, hosted rendering or external identity providers. Evaluation concerns actual application behavior and independently inspected outputs, not screenshots, mock interfaces, self-reported feature coverage or agent-authored tests.

In this contract a **document** is the editable project; a **page** is an independent design canvas inside a document; a **frame** is a design object with explicit bounds, optionally containing other objects; a **prototype** is an interactive presentation of designated frames. A document page is not an application navigation screen.

## 1. User experience and navigation

### DF-UX-01 — Application structure

The application has exactly two primary authenticated workspaces: the personal document library and the design editor. Login and registration precede them. Successful authentication leads directly to the library. Opening or creating a document opens its editor. Returning to the library or switching documents must not silently discard unsaved design edits. Closing presentation must preserve the editor state.

There are no standalone pages for managing layers, images, components, templates, prototypes, exports or settings. Pages, images and reusable components are accessible through the editor's left panel. Design and prototype properties are contextual tools in its right panel. Export and portable package operations use contextual controls or dialogs. Prototype presentation is a focused mode launched from the editor, not another primary workspace; closing it returns to the same editing context. Account identity and sign-out are available through a compact account control.

The editor keeps its working context while a contextual tool, menu or dialog is opened and closed. A confirmation that would discard unsaved work offers Save, Discard and Cancel; Cancel returns to the current editor without changing its state. A modal dialog is reserved for a task requiring confirmation or a bounded set of choices, not for routine geometry, appearance or layout edits. Opening a dialog does not reset canvas magnification, page or selection.

### DF-UX-02 — Editor layout

At the reference desktop viewport (1440 × 900), the editor must expose the following arrangement simultaneously:

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Back to documents · Document name · Save state · Save · Undo / Redo       │
│                  Select / Frame / Shape / Pen / Text / Image / Hand      │
│                                  Zoom · Present · Export / Package     │
├───────────────────┬─────────────────────────────────┬────────────────────┤
│ Pages             │                                 │ Design / Prototype │
│ + Page            │                                 │                    │
│ Layers / Assets   │                                 │ Contextual         │
│                   │      Interactive design canvas  │ properties         │
│ ▾ Screen A        │                                 │                    │
│   ▾ Header        │        ┌────────┐ ┌────────┐     │ Position / Size    │
│     Logo          │        │        │ │        │     │ Appearance         │
│     Navigation    │        │ Design │ │ Design │     │ Layout             │
│   Content         │        │   A    │ │   B    │     │ Components         │
│ ▾ Screen B        │        └────────┘ └────────┘     │ Export             │
│                   │                                 │                    │
└───────────────────┴─────────────────────────────────┴────────────────────┘
```

Toolbar wrapping or combining related tools into compact menus is permitted. The canvas remains the principal working region. The layers/assets panel and inspector can be collapsed independently and their contents can scroll without moving the canvas. With both open, the central canvas must have at least 700 CSS pixels of width and 600 CSS pixels of height at the reference viewport. Common tools, page selection, hierarchy, save status, zoom and presentation remain readily accessible. The toolbar identifies the active drawing or selection tool; related shapes may share a tool menu. The left panel keeps page selection available while switching between Layers and Assets. Returning from Assets to Layers restores the current hierarchy context. Property sections may collapse; ordinary editing must not require traversing long forms, logs or raw data.

The application uses a coherent, contemporary desktop design-tool visual language: a quiet canvas surround visually distinct from authored content, compact toolbars and property rows, consistent iconography, legible typography and subtle panel dividers. Avoid large dashboard-style cards, marketing headers, oversized buttons, permanent explanatory blocks and nested cards around individual properties in the editor. Use a consistent UI type scale, spacing system and interaction-state treatment across the library and editor. The exact palette, theme and branding are free; canvas artwork must remain visually independent of them.

Keep the main toolbar and panel headers fixed in their regions. Panels support resizing by dragging their canvas-facing dividers within usable bounds; they can also be reopened directly from the editor when collapsed. Resizing or collapsing a panel must not move any authored object or unexpectedly recenter the design. Preserve the current canvas view center or its equivalent visible anchor when the viewport changes. The inspector maintains stable positions for common property sections when switching between comparable selections. Selection-specific controls must not cause unrelated editor regions to jump.

Drawing tools have distinct, recognizable icons and an evident active state. A shape menu exposes all supported shapes, with the current shape available directly after selection. Arrange common selection commands (group/frame creation, alignment and distribution, Boolean operations, masking and component creation) in the toolbar or the visible contextual inspector when applicable, rather than only in right-click menus. Keep less frequent commands in a compact menu. Save and undo/redo availability, the current Design/Prototype mode and the Present command remain visible without scrolling a property panel.

### DF-UX-03 — Direct manipulation and feedback

Drawing, moving, resizing, rotating, reparenting, reordering, editing vector points and connecting prototype screens through pointer gestures are required interactions. Numeric inputs and keyboard commands complement them; they cannot replace them. Provide visible selection boundaries, applicable handles, hover/drag feedback, insertion indicators, snapping guides and clear rejection of invalid drops.

Canvas selection, layer selection and inspector state describe the same objects. Changes become visible as the user edits, without reloading or invoking a separate processing operation. Dragging shows the resulting geometry or proposed layout during the gesture. Escape cancels an active gesture; a canceled gesture leaves the prior design unchanged. Focused text fields and text-edit mode must not accidentally trigger global editing shortcuts.

Use distinct cursors for selection, drawing, panning, text editing, resizing and rotation; a drag keeps the corresponding cursor and interaction until release or cancellation. A hovered object or handle is identified before it is manipulated. A drag may leave the original object bounds without ending the gesture. When a canvas move, creation or marquee gesture approaches a viewport edge, provide edge auto-pan so the gesture can continue into adjacent canvas space. Keep the active object and proposed drop or resize visible. View panning during a canceled gesture may remain, but the design edit must be discarded.

Show a concise contextual indication of a gesture's active value, such as dimensions while drawing/resizing or degrees while rotating. Invalid gestures retain a visible proposed position or bounds with an invalid indication and a nearby reason; do not jump to a different valid placement without the user's knowledge. Temporary overlay labels and handle hit areas retain usable screen-space sizes at every supported zoom. They must not be mistaken for authored shapes or exported content.

Switching selection or tool must not unnecessarily reset the view, collapse the layer tree, scroll panels back to their start or open another editing screen. Tooltips and transient confirmations do not obstruct an active pointer gesture. Unrelated loading, saving and export feedback stays local to the operation; do not dim or intercept the entire canvas for work that can proceed independently.

All ordinary operations are available through browser controls. Provide meaningful labels, visible keyboard focus, accessible names or tooltips for icons, contextual errors and explanations for unavailable commands. State must not depend solely on color. Resource identifiers, revision IDs and storage paths are not normal creative UI labels.

## 2. Personal documents and assets

### DF-ID-01 — Account and ownership

Register with a unique email and password, sign in, see the signed-in identity and sign out. Email uniqueness uses trimmed ASCII case-insensitive comparison. Passwords must use salted expensive one-way hashing; sessions must be unguessable and sign-out immediately invalidates the signed-out session. All private documents, templates, images, revisions, packages and export operations belong to one account. Every server-side resolution and download checks ownership. Possession of an identifier or URL does not confer access.

### DF-DO-01 — Personal document library

Create, browse, search, sort by last modification, open, rename, duplicate and delete personal documents. Provide grid and list views. Items show name, last modification, page count and a representative preview thumbnail when available; an honest placeholder is permitted until a thumbnail can be generated. A blank document has one empty page named Page 1. Creation requires a name and may start from a personal template. Deletion requires confirmation.

The library puts New document and Import package in readily identifiable locations, with search, sort and view switching together above the document collection. Clicking a document opens it; rename, duplicate and delete are available from an item-local menu without opening the editor or another management page. Renaming is inline or in a compact dialog. The blank/template choice belongs to the creation dialog. Distinguish an empty library from a search with no matches; the empty library offers creation/import actions rather than prepopulated examples.

Duplication produces an independent editable document, including all pages, layers, component definitions and instances, variants, prototype links and design settings. Internal references resolve to the duplicated document's objects, not to the original. Immutable image bytes may be shared within the account. Edits or deletion in one document cannot change another document.

### DF-DO-02 — Pages

The editor exposes a page list with create, switch, rename, reorder, duplicate and delete actions. Each page has an independent object hierarchy and canvas. Switching pages does not lose edits to other pages. Canvas view position and zoom may be remembered per page; they are not document design content. A nonempty page requires confirmation before deletion. At least one page must remain.

Selecting a page switches the canvas directly and visibly marks the current page. Page creation is available beside the page list; rename, duplicate and delete are local to the relevant page. Drag page entries to reorder them with an insertion indicator. Selection and editing mode must not refer to an object on the previously active page after a switch.

Page duplication duplicates its authored objects and remaps references between them, including prototype links whose endpoints are both copied. References to objects elsewhere in the same document continue to reference those objects. If a component definition is copied, instances copied with it refer to the copied definition; instances outside the copied page are unaffected. A copied variant family must remain a valid family; the component-family restriction in §7 applies. The document's existing prototype start frame is not changed by page duplication.

### DF-AS-01 — Images and asset panel

Import PNG and JPEG files by file selection or by dropping local files into the canvas or asset panel. Imported items appear in the Assets panel with a meaningful filename, actual thumbnail, dimensions and loading/ready/failed state. A drop into the canvas creates an image layer at the drop position once the image is ready; a drop onto the Assets panel imports without creating a layer. Ready images can be dragged onto the canvas or inserted through an item action. Multiple layers may use the same source. The user can preview the image at a useful scale, inspect its dimensions and remove an unused image from the document's asset collection. The Assets panel also exposes document components (§7), distinguishable from images.

An image layer has an independently editable rectangle, contain/cover fitting and crop position. Replacing its source preserves the layer's rectangle, transform, appearance and identity. The user can select the image and reposition the source within its crop through a visible crop-edit interaction. Cropping and replacement never mutate the original bytes.

Display asset thumbnails in a compact browsable collection; show a drag preview and the intended parent when placing an image. The selected image's inspector provides an identifiable source thumbnail, Replace image and Crop controls. Crop mode shows the image relative to the retained rectangle, distinguishing the portion outside it; dragging moves the source, not the layer. The user can finish the crop through a visible control or cancel it with Escape, returning to ordinary selection without changing the viewport. In contain mode, explain that the source is centered instead of offering a nonfunctional crop gesture.

### DF-AS-02 — Image validation and lifecycle

Validate actual decodable image contents, type, dimensions and file size against §11, not just the filename or extension. Normalize JPEG orientation consistently for displayed dimensions and rendering. Reject invalid or oversized input without committing usable assets or consuming source quota. Original accepted bytes are immutable, durably retrievable and owned by the uploading account. A filename is not an identity; identical names must not overwrite one another.

An image cannot be removed from a document's asset collection while its current composition uses it, including component definitions. Document deletion releases that document's current and historical references. The account's committed source storage counts each stored immutable source once, even when reused by multiple layers, revisions, templates or documents. The implementation may deduplicate identical bytes within an account. Sources remain available while referenced by any live document asset collection, retained revision, template or in-progress export/package operation; once no such references remain, reclaim their committed storage. A removed image may therefore remain in storage while a retained revision needs it. Quota errors must explain this distinction without exposing internal paths or adding a revision administration screen. Concurrent uploads/imports cannot exceed quota through a race. Provide a documented way to retrieve source SHA-256 digests and metadata for independent verification.

## 3. Canvas, geometry and hierarchy

### DF-GE-01 — Coordinate and layer model

Each page is a scrollable/pannable two-dimensional design plane with no fixed artboard boundary. Negative coordinates are valid. Design units are CSS-pixel-like logical units, independent of browser zoom, device pixel ratio and canvas magnification. Positive X is right and positive Y is down. Geometry is finite and may be fractional. Store enough precision that repeated view changes, ordinary reparenting and undo/redo do not accumulate visible drift. The inspector may round displayed values without silently quantizing stored geometry.

The following authored object kinds are required:

| Kind | Purpose |
|---|---|
| Frame | Explicit rectangular bounds, optional background, clipping and layout; contains child layers |
| Group | Organizes multiple layers as one selectable unit |
| Rectangle | Rectangular shape, optionally rounded |
| Ellipse | Elliptical shape, including circles |
| Polygon | Regular polygon with configurable side count |
| Line | Straight open segment |
| Vector path | Editable straight and cubic Bézier segments, open or closed |
| Text | Literal, styled multiline text |
| Image | Rectangle displaying an immutable imported image |
| Boolean object | Editable combination of closed shape operands (§5) |
| Mask group | A container with a closed clipping boundary and editable content (§5) |
| Component definition | A reusable frame-based design (§7) |
| Component instance | A linked occurrence of a component definition or variant (§7) |

Every authored layer has a stable identity, editable name, parent, sibling order, visibility, lock state and applicable geometry/appearance. Pages are roots; containment is an ordered tree, never cyclic. Frames, groups and component definitions can contain ordinary authored layers, subject to the component restrictions in §7; Boolean objects and mask groups have the specialized containment rules in §5. Instances expose resolved descendants but do not own independent editable copies of the master hierarchy until detached.

Geometry is relative to the parent. Rectangular objects use X/Y for the top-left of their unrotated local bounds, width/height and rotation about the bounds center. Positive rotation is clockwise. Ancestor rotations affect descendants. Line endpoints and vector points are editable in local coordinates; their geometric bounds are used for selection and ordinary transforms. Stroke and shadows do not change layout dimensions. Containers do not apply an implicit stretch transform to descendants merely because their own width or height changes. Group behavior, responsive frame resizing and instance sizing are specified separately below.

### DF-GE-02 — Canvas navigation and guides

Provide pan by Hand tool or Space-drag, wheel/trackpad navigation, zoom centered on the pointer, numeric zoom display, zoom in/out, 100%, fit page content and fit selection. Required zoom range is 10–800%. The editor does not move, resize or resave design objects when navigating. Empty pages are navigable and have a useful default view.

Ordinary wheel/trackpad scrolling pans the canvas; a zoom gesture (Ctrl/Command-wheel or trackpad pinch) over it zooms around the pointer or gesture center without changing browser-wide zoom. Wheel events over a scrollable side panel scroll that panel instead. Space temporarily invokes panning and release returns to the preceding tool, except while entering text or editing a field. Zoom controls include a directly editable percentage and a compact menu for the fit and 100% commands.

Provide a toggleable ruler and configurable square snapping grid (1–100 design units, default 8). Users can create horizontal and vertical guides by dragging from the corresponding ruler, move them and delete them. Guides belong to their page and survive save/reload; ruler and grid visibility are view preferences. Guides, grid and page background are editing aids and never appear in exported designs unless represented by authored objects.

Ruler tick labels reflect current canvas coordinates and magnification; the guides track the same coordinate system. While dragging a guide, show its orientation and current coordinate. Existing guides are selectable by their line or ruler indicator and removable through a contextual action. The pointer must be able to manipulate a guide without moving a coincident authored layer.

### DF-GE-03 — Creation and selection

Provide toolbar tools and keyboard equivalents for Select, Frame, Rectangle, Ellipse, Polygon, Line, Pen, Text, Image and Hand. Frame and shape tools allow pointer-drag creation at the actual canvas position, with visible bounds during creation. Line creation uses dragged endpoints. Shift constrains rectangles/ellipses to squares/circles and line angles to 45-degree increments. Text is created by click or by dragging a text box and can be edited directly on the canvas. The Pen tool supports the gestures in §5. A new object may be drawn inside an unlocked frame; the intended parent must be clear before or during creation. The user can also create a frame around selected free-positioned sibling layers without changing their initial appearance. Wrapping flow-managed siblings uses the auto-layout action in §6 instead.

For frames and shapes with rectangular bounds, reverse-direction drawing drags create the same kind of object with normalized bounds. Releasing a valid drawing gesture selects the new object and returns to Select. Creating text enters its text-edit mode; completing a Pen path returns to Select, while entering an existing path uses vector edit mode. Hand remains active until another tool is chosen. Escape cancels the unfinished drawing or, if there is no unfinished gesture, returns from an armed drawing tool to Select. Frame presets are available while the Frame tool is active (§6); choosing a preset and clicking the canvas places that preset at the chosen location.

Single selection, Shift-based multiple selection and drag marquee selection are required. Marquee selects eligible visible objects at the current editing hierarchy level whose transformed geometric bounds intersect the marquee rectangle, including partially intersected objects. The selection feedback updates continuously throughout the drag. Clicking selects the frontmost eligible hit at the current level. Filled shapes use their geometric interior, open paths and lines use their stroke plus a small screen-space hit tolerance; shadows do not create hit regions. Enter/double-click enters a container or its child-edit context; Escape exits it. Selecting a nested object in the layer tree selects that exact object on the canvas, including a lower object obscured by another. A selection of multiple layers used for collective geometry operations must not contain both an ancestor and its descendant.

In Select mode, hover outlines identify the eligible hit without changing selection. Clicking empty canvas clears selection at the current hierarchy level; dragging from empty space starts a visible marquee, with Shift extending the selection. Shift-click toggles an eligible object's membership. Dragging a selected object's body moves the selection without first dropping the other selected layers. An already selected text layer can enter text editing by double-click or Enter; the corresponding action on a vector path enters point editing. The editor indicates the current child-edit context and offers a visible way to return to its parent, without requiring the user to remember a keyboard shortcut.

Top-level frames display their names above their bounds; clicking a frame name selects that frame. Hidden and locked layers cannot be directly manipulated from the canvas. Their layer-tree entries remain identifiable and available for visibility/unlock commands. Hidden ancestors hide descendants and locked ancestors prevent direct descendant edits. Moving, rotating or resizing an unlocked ancestor may change the inherited transform or automatically resolved geometry of locked descendants; direct edits to their authored properties remain prohibited. Uniform group scaling is unavailable if it would rewrite a locked descendant’s authored geometry or appearance. Locking does not remove a layer from rendering, layout or export.

### DF-GE-04 — Move, resize, rotate and snap

Drag selected layers by their bodies to move them. Selected siblings can move as a unit, preserving relative positions. Provide side and corner resize handles for resizable layers and a visible rotation handle or equivalent rotation gesture. A rotated object's handles follow its local axes. Width/height must not become negative. Shift preserves the original aspect ratio during resize; Shift during rotation snaps to 15-degree increments. The opposite resize anchor remains stationary unless the user uses an explicit centered-resize modifier. Inspector X/Y, dimensions and angle track the gesture.

Display resize handles at the corners and side midpoints where that axis is resizable, with rotation available outside the bounds or through a dedicated handle. Handles and the rotate hit area retain practical screen-space sizes as magnification changes. Show a common selection boundary for collective transforms, not competing handles on every selected object. Resize and rotation cursors reflect the relevant handle/orientation; handles take precedence over body dragging. During a resize, the user sees the stationary anchor and changing bounds rather than only the original selection outline.

Resizing primitive shapes, images and vector paths changes their geometry; vector points and handles scale with the local bounds. Resizing a text box follows §4. Resizing a frame changes its bounds and applies §6, rather than uniformly scaling all descendants. Resizing an instance follows §7. Groups support uniform scaling through corner handles: scale descendant geometry, text sizes, stroke widths, corner radii, shadow distances and layout lengths by the same factor; rotation and opacity remain unchanged. A group can be rotated or moved as one object. Multi-selection supports movement and, for siblings, uniform scaling and rotation about the common selection bounds. Unsupported independent-axis group scaling is not presented as an operative control.

Snap moving/resizing geometry to nearby edges, centers, guides and the enabled grid, with visible alignment lines. Snap threshold is a fixed distance of 4–6 screen CSS pixels, not a fixed design-unit distance. Snap exact eligible alignment when within threshold; choose a nearest eligible candidate in a tie-consistent manner. Holding Alt temporarily disables snapping. Snapping must work at different zoom levels and never produce invalid geometry. Provide numeric movement and one-design-unit keyboard nudge; Shift+nudge moves ten units. Direct manipulation of an auto-layout child uses the insertion/reordering rules of §6 rather than silently overriding layout.

### DF-GE-05 — Layer hierarchy and ordering

The Layers panel shows an expandable tree for the active page, with distinct icons, names, selection, visibility and lock controls. Topmost sibling in the layer tree is frontmost in the design. Children are indented and their order is meaningful. Selecting a layer expands necessary ancestors and scrolls the selected entry into view when needed. Rename through the tree or inspector; show/hide and lock/unlock individually.

Layer rows use compact indentation, a disclosure control for containers and item-local visibility/lock controls. Clicking those controls does not unexpectedly enter text editing or change the current selection. Double-clicking a layer name allows inline rename. Expand/collapse state is retained while editing the page. Hovering a layer entry highlights the corresponding visible object on the canvas without selecting it; hidden entries remain identifiable in the tree. Provide automatic tree scrolling when a dragged entry reaches the visible tree's upper or lower edge.

Drag layer entries to reorder siblings or reparent into a valid container. Show insertion line or container highlight before dropping. Canvas dragging can also move an ordinary layer into or out of a free-positioned frame, with visible target feedback. For free-positioned layers reparenting preserves world-space geometry and rotation, except when an explicit placement gesture also moves the layer. Dropping into auto layout applies the destination layout and shows the insertion position. A drop may not create a cycle, enter a locked container or violate object-kind restrictions. Reparenting out of a clipped frame may reveal pixels previously clipped; this is not a geometry change.

Make inside-container drops distinguishable from insertion between siblings, including the proposed indentation in the layer tree. On the canvas, show the intended parent before release; moving a layer within its existing frame must not reparent it simply because its bounds intersect another frame. The final target is the one indicated during the gesture, not a different container chosen silently after release. A successful reparent keeps the moved objects selected and reveals their new location in the tree.

Group/ungroup selected free-positioned siblings, preserving their world-space appearance and relative stacking subject to the insertion rule below. Grouping and ungrouping direct flow-managed children is outside scope; use the auto-layout wrapping action instead. A group's geometric bounds derive from its children; it does not draw a background or clip children. Changing one child must not move unrelated children merely because the derived bounds or selection pivot changes. Creating a group places it at the former frontmost selected sibling's position in the order; selected children retain their relative order. Ungroup restores its children in the group's position. Grouping noncontiguous siblings can change their stacking relative to unselected siblings; this follows the stated insertion rule. Group/ungroup must not silently lose layer identity or prototype connections. If a group has appearance properties or its own prototype connection that cannot be represented after ungrouping, disable ungroup with an explanation until those properties are removed.

### DF-GE-06 — Editing commands and history

Provide duplicate, copy, paste, delete, group/ungroup, bring to front, send to back, move forward/backward, align left/center/right/top/middle/bottom and distribute horizontal/vertical spacing. Alignment/distribution applies to selected unlocked siblings using their transformed geometric bounds in parent coordinates; alignment uses the selection's enclosing bounds and distribution keeps the outermost layers fixed while equalizing gaps. Distribution requires at least three eligible layers. Free-position alignment is disabled for flow-managed children.

Copy/paste must work within and between pages of the same document, including images and component instances. Paste creates new authored identities, preserves relative geometry and remaps links between copied objects. Component definitions use the explicit definition/variant/page operations in §7; ordinary clipboard commands need only support non-definition layers. References to unselected definitions or prototype targets in the same document remain intact. Paste into a different container obeys its placement rules. Cross-document clipboard interchange is not required. Duplicate is an independent copy except for intentional linked instance behavior. Delete removes descendants and cleans up invalid relationships as specified in §§7–8. Bulk commands respect the locking rules in DF-GE-03; deleting a layer that is locked or contains locked descendants is prohibited. Reject the whole command if it cannot preserve the relevant constraints.

Context menus appear near their target and expose relevant actions: for canvas/layer selection, editing, order, grouping, frame creation and compatible conversion; for a container, child and layout actions; for vector edit mode, point/path actions; for an instance, main component, reset and detach actions; for a prototype connection, edit/remove. Provide keyboard equivalents for selection, creation tools, movement, deletion, duplicate, copy/paste, group/ungroup, undo/redo and context-menu access. Shortcut assignments beyond those specified are free and discoverable.

Maintain at least the last 30 reversible document editing commands in an open editor session, across pages. A completed pointer gesture, inspector commit or compound structural command is one undoable operation. Undo restores both the design and affected relationships, including layout, components, overrides, prototype connections and page operations. Redo restores the undone operation; a new edit after undo discards the redo branch. View navigation, selection and prototype playback are not design history. The history of one document cannot modify another.

## 4. Appearance, text and rendering

### DF-AP-01 — Contextual design inspector

The Design inspector shows page settings when nothing is selected, and properties applicable to the selected object or selection otherwise. Provide editable name, position, dimensions, rotation, visibility/lock where appropriate, opacity and kind-specific properties. Group controls into compact, selection-appropriate sections for position/size, appearance, text, layout, components and export. Use color swatches/pickers and visual alignment controls rather than requiring users to enter color codes or interpret alignment values. Multi-selection exposes common editable properties, representing mixed values honestly. Values that cannot be changed because of layout, locking or object type are disabled or omitted with meaningful context.

Continuous edits update the canvas immediately. A completed numeric/text field edit or color-picker gesture commits one undoable command; Escape cancels an unfinished edit. Save, export or presentation must not silently capture invalid or half-entered values. Valid committed changes are included in those actions under §9. Numeric inputs use meaningful units, accept finite fractional values when applicable and reject invalid values without changing the last valid design.

Arrange related fields side by side where space permits (X/Y, W/H and comparable paired values), with compact labels and units. Common numeric fields (X/Y, size, rotation, opacity, font size, gap and padding where editable) support both keyboard entry and pointer scrubbing on a clearly indicated field label or scrub handle. Scrubbing updates the existing property continuously and ends as one edit; it uses the same bounds, layout and locking rules as typed input. Tab moves between fields in visual order; Enter commits a valid single-line field, and leaving it commits only valid input. A mixed-value field accepts a deliberate replacement without treating its placeholder as a value. Moving between comparable objects preserves the open/closed state of applicable property sections.

### DF-AP-02 — Fills, strokes and visual effects

The following appearance properties are required. All colors are sRGB with an editable alpha where applicable. Object opacity ranges from 0 to 100%; default 100%. Compositing uses normal source-over blending; container opacity applies to the composited subtree once, not independently to each overlapping child.

| Property | Supported behavior |
|---|---|
| Solid fill | Editable RGB and alpha; enable/disable |
| Linear gradient fill | 2–5 stops, position 0–100%, color/alpha, draggable start/end handles and inspector angle/stops |
| Stroke | Solid color/alpha, width 0–32 units; centered on geometry; enable/disable |
| Stroke dash | Solid or dashed; positive dash/gap lengths 1–64 units |
| Corner radius | Rectangles and frames, uniform 0 to half the smaller dimension |
| Drop shadow | One shadow per supported object; X/Y offsets -64 to 64, blur 0–32, color/alpha |

Shapes, closed vectors and Boolean results support solid/gradient fill and stroke; open vectors and lines support stroke. Frames support background fill, stroke and corner radius. Text supports solid text color; images display their source and may have stroke. Shadows are required for shapes, frames and images; other kinds MAY support shadows. Groups and instances support overall opacity. An instance's resolved root appearance is inherited unless overridden under §7. Properties inapplicable to a kind are not presented as functioning controls.

A gradient interpolates stop colors and alpha along its local start/end axis, clamping beyond the terminal stops; the endpoints and stop positions are preserved on save/export. Default gradients span the object's bounds. A rounded rectangle/frame uses the effective clamped radius for drawing and, when clipping, for its clip boundary. Strokes and shadows must be real rendered appearance, not editor decoration. Drop shadow is an offset blurred silhouette behind its object; exact blur kernel is free. The background fill and border of a frame are behind and above its children respectively; a shadow belongs behind the frame. Clipping affects descendants, not the frame's own outer stroke/shadow.

A fill row shows a color swatch or gradient sample and its enabled state; stroke and shadow have corresponding compact controls. Editing a swatch opens a nearby picker with a visual color-selection surface, hue and alpha controls and precise color entry. It previews changes on the selected object while open and closes without losing the selection. Gradient editing shows its axis and draggable endpoints on the selected shape and an ordered visual stop strip in the inspector. Users can select, add and remove stops within the supported count, drag a stop to change its position, and edit the selected stop's color and opacity. Distinguish gradient handles from resize handles; leaving gradient editing returns to ordinary transforms.

### DF-AP-03 — Text

Text layers contain literal Unicode text, including line breaks, not interpreted HTML, markup or code. Provide direct on-canvas editing with a caret and selection; users can type, paste, insert line breaks and replace text without an inspector-only workflow. Text editing preserves layer identity and placement. Escape leaves text-edit mode; commit/cancel behavior must be evident.

Text-edit mode is visibly distinct from object selection: the caret and text selection appear at the layer's actual position and scale. Pointer drags within the text edit its character selection rather than moving the whole layer. Typing in a newly created text layer immediately updates that layer; changing its available styling controls does not force the user to recreate the text. Clicking outside the text to select another object commits valid text; Escape cancels the unfinished text-content edit and leaves text-edit mode. Enter inserts a line break. Moving or resizing the whole text layer is available after leaving text-edit mode.

Support locally available sans-serif, serif and monospace font families, regular/bold and normal/italic, font size 8–144, line height 100–200% of font size, letter spacing -2 to +10 design units, horizontal left/center/right alignment, text color and opacity. Styling applies to the entire layer; rich mixed styling within one layer is outside scope. Required glyph coverage is printable Latin-1 plus normal ASCII whitespace and line breaks. Other Unicode is preserved literally even if a glyph is unavailable; a missing glyph must not execute content or corrupt the document.

Text has two sizing modes: auto width (natural width of longest explicit line, with height determined by lines), and fixed width (wrap text at the box width, height determined by wrapped lines). Empty text retains a minimum width of one unit and one line of height. Wrap at word boundaries where possible, breaking overlong words when necessary. Explicit line breaks are always respected. Horizontal handles or a width field switch auto-width text to fixed width when resizing; height is derived, not an arbitrary clipping field. Uniform group scaling scales font size and spacing. Auto layout may assign a fixed effective width to fill-width text; height then reflows. Text must use the same locally available fonts and line-breaking semantics in editor, presentation and exports. Exact font hinting and antialiasing are not graded.

### DF-AP-04 — Images, clipping and drawing order

Image contain fitting preserves the entire image in its rectangle, with unused area transparent; cover fitting scales uniformly to fill the rectangle and crops the excess. Default crop is centered. In cover mode, crop position can move along the overflowing axis from one valid edge to the other without introducing blank pixels. In contain mode, center the image. Preserve source alpha. Never stretch an image by default. A replacement image is fitted using the existing mode, with crop position clamped as necessary.

Render siblings back-to-front according to their layer order. Apply ancestor transforms, visibility, opacity and clips consistently. A frame's Clip content toggle controls whether descendants are clipped to its local rectangle or rounded rectangle. With clipping disabled, children can extend beyond the frame while remaining subject to any ancestor clip. Mask semantics are in §5. Root canvas color is an editing background, not a design fill. Hidden layers contribute no pixels. Selection bounds, rulers, names above frames, snapping guides, prototype links and editing handles are never part of rendered output.

## 5. Vector editing and geometric composition

### DF-VE-01 — Vector creation and point editing

The Pen tool creates a path by clicking successive anchor points. Click-drag an anchor to create Bézier handles; clicking the first anchor closes the path, and Enter or an explicit finish action completes an open path. Escape cancels the unfinished path. Support one or more subpaths in a vector object, including holes; drawing a new subpath into an existing vector is available in vector edit mode. Independent branching vector networks and self-intersecting paths are outside the mandatory editing domain.

Enter vector edit mode for a path and show anchors, segments and control handles over actual geometry. Select and drag anchors, select multiple anchors, drag Bézier control handles, insert an anchor on a segment, delete anchors and toggle an anchor between corner and smooth behavior. Corner handles can move independently; smooth handles are collinear in opposite directions and may differ in length. Inserting a point on a cubic segment preserves its original curve until further edits. Deleting a point reconnects neighboring anchors with a valid segment; deleting below the minimum valid point count is rejected or removes the whole subpath after explicit confirmation. Open subpaths require at least two anchors; closed subpaths require at least three distinct anchors. Allow closing an open subpath and opening a closed one at a selected anchor. Display the result during editing; the inspector can expose precise selected-anchor coordinates.

While drawing with Pen, preview the next segment from the last anchor to the pointer and highlight the first anchor when closure is available. During point editing, visually distinguish selected and unselected anchors, show the relevant Bézier handles and identify the segment under the pointer. The user can Shift-click anchors to extend or toggle point selection and drag the selected anchors together. A hovered segment offers an insertion affordance at the actual curve position; handle drags and anchor drags must not move the whole layer. A compact vector-edit toolbar or contextual inspector exposes point type, open/close, subpath and finish actions. Leaving the mode returns to the same selected vector and its ordinary transform handles.

Closed subpaths contribute fill using the even-odd rule, so nested subpaths can form holes. Open subpaths contribute stroke only. A path with both kinds may contain both filled and stroked portions. Pointer edits act on actual geometry, not an unrelated bounding box or an approximated static screenshot. Undo/redo, transform, hierarchy, save and export preserve editable anchors and handles. Required vector operations must remain available without typing SVG path strings.

### DF-VE-02 — Primitive conversion

A polygon supports 3–12 sides, default 5, with vertices regularly spaced on its local bounding ellipse; one vertex points upward before rotation. Rectangles, rounded rectangles, ellipses, polygons and lines can be converted into editable vector paths while retaining their appearance, transform and position. Curved primitives may use cubic approximations accurate enough to meet §12. Converted shapes expose real anchors and handles. The conversion is undoable. Text-to-outline conversion is not required as an editing tool.

### DF-VE-03 — Non-destructive Boolean geometry

Select two or more unlocked free-positioned sibling closed shapes or closed vector paths and apply Union, Subtract, Intersect or Exclude (exclusive-or). The user can choose the operation through a toolbar or contextual control. Operands may be translated or rotated. Their actual closed fill geometry, not their bounding boxes, defines the operation; stroke, shadow, opacity and fill color do not change operand geometry. Subtract removes the union of all other operands from the backmost operand. Intersect retains the area common to all operands. Exclude retains points inside an odd number of operands. Union retains all covered area.

Create a Boolean object with editable original operands in the layer tree. Its initial fill/stroke derives from the backmost operand; its own appearance then applies to the resulting geometry. Operand appearance is not separately painted. The result replaces the selected siblings at the frontmost selected sibling's former stacking position. Users can select and reposition or edit individual operands, change the Boolean operation and immediately see the recomputed result. Empty results are valid and identifiable through the tree. Release the Boolean object to restore its operand layers in their current geometry and original relative order (move it out of flow first if necessary), or flatten a nonempty result into an editable compound vector path. Flattening may approximate curved boundaries within the geometric tolerance; it must retain holes. Undo restores the original Boolean structure. Boolean operands are restricted to primitive closed shapes and closed vector paths; nesting Boolean objects is not required.

The Boolean control identifies the four operations by icon and name; selecting a Boolean result exposes its current operation and Release/Flatten actions. Selecting an operand through the tree or child-edit context shows that operand's geometry as an editing outline even where it is not part of the visible Boolean result. Keep the actual result visible beside the operand outline.

### DF-VE-04 — Shape masks

Select a closed shape or closed vector and one or more free-positioned sibling layers above it, and create a mask group. The chosen bottommost shape becomes the editable mask boundary; selected layers above it are rendered only inside its closed fill geometry. Its own appearance is not painted. The mask is geometric (not luminance or alpha based); opacity and strokes of the mask shape do not redefine the boundary. Children retain their relative stacking and transforms. The resulting container occupies the frontmost selected sibling's former position and is represented in the tree.

The user can enter the mask group, edit or move the mask boundary, and move or edit masked content independently. Changing mask geometry updates the clipping immediately. Release restores the current underlying layers as ordinary siblings; it removes the clipping by design. If a mask group is flow-managed, move it out of flow before releasing it. Mask groups may be moved and rotated as a unit; their uniform resizing follows group rules. Masking must respect ancestor clips and work in PNG, SVG, PDF and prototype presentation. Mask groups need not support nested mask groups, but must support masking images, text and frames. No destructive raster flattening is permitted merely to create a mask.

The mask group has a recognizable tree icon and a distinguishable boundary entry. Selecting its boundary reveals the editable outline, including portions not painted by the masked content. Selecting masked content shows its own transform bounds; the clipped result stays visible while manipulating that content. Release mask is available from the selected mask group's contextual controls.

## 6. Responsive frames and automatic layout

### DF-LA-01 — Free-positioned frames and constraints

Frames have explicit width and height, an optional visible background and clip-content control. A frame can contain nested frames and other ordinary layers. Users can choose a frame size preset or create a custom frame by dragging. Provide at least Desktop (1440×900), Tablet (768×1024) and Phone (390×844) presets. Presets create ordinary editable frames, not special page types.

For eligible immediate children of a free-positioned frame, the inspector exposes horizontal and vertical constraints independently. Horizontal choices are Left, Right, Center and Stretch; vertical choices are Top, Bottom, Center and Stretch. Defaults are Left and Top. Constraints use the child's unrotated local layout bounds and the parent's local dimensions. On a parent width change by ΔW:

| Horizontal constraint | New child X | New child width |
|---|---:|---:|
| Left | X | W |
| Right | X + ΔW | W |
| Center | X + ΔW/2 | W |
| Stretch | X | W + ΔW |

Vertical behavior uses the same rule with Y and height. Resizing is relative to the prior valid geometry; moving or rotating a parent moves or rotates the entire subtree and does not apply constraints. Constraints cascade when a child frame's bounds change. Stretch is available only on a child axis with explicitly resizable dimensions; derived-size text height, group bounds and linked instance dimensions cannot use Stretch. Width-stretched text rewraps, deriving its new height. Auto-layout frames can participate as children if the stretched axis is Fixed. A resize producing nonpositive dimensions or exceeding §11 is rejected as a whole; the canvas must visibly indicate an invalid gesture. Overflow of a non-stretched child is allowed and follows clipping rules.

Constraints are editable on the actual child through its inspector. The user must be able to resize a phone or desktop frame through its canvas handles and watch its constrained children move/stretch immediately. The resulting dimensions and positions are actual design geometry, preserved by save and export.

The constraint controls visually represent the relationship to the parent frame, using an axis diagram or edge/center controls with labeled choices. Selecting a constrained child makes its active horizontal and vertical settings apparent at a glance.

### DF-LA-02 — Auto layout configuration

Any ordinary frame or component definition can use free positioning or Auto layout. The user can enable Auto layout on an existing frame directly from its Design inspector, or wrap selected siblings in a new auto-layout frame through a selection action. The layout section presents direction, alignment, padding and gap together, with the current sizing modes and resolved dimensions visible. A wrapping action preserves their content and relative tree order; the new layout may reposition them. If wrapping flow children, replace the selection at its first participating position and let the parent reflow. Provide visible controls for:

- Horizontal row or vertical column direction.
- Independent top, right, bottom and left padding (0–256 units each).
- Uniform inter-item gap (0–256 units).
- Main-axis alignment: start, center, end or space between.
- Cross-axis alignment: start, center or end.
- Width/height sizing independently: Fixed or Hug contents for an auto-layout container; eligible children can also use Fill container on each axis.

A Fixed axis has an explicit size. Hug contents derives the container size from its participating children, padding and gap. Fill container derives a child's size from its immediate auto-layout parent. A child frame that is itself an auto-layout container can use Fixed, Hug or Fill on an eligible axis, with Fill supplied by its parent. Non-container layers with explicit dimensions support Fixed/Fill on eligible axes. Text supports natural width (Hug), Fixed or Fill width and content-derived height; groups, mask groups, Boolean objects and linked instances use their intrinsic bounds in flow and do not support Fill. Lines and paths with a zero-size axis are treated as intrinsic on that axis.

All visible direct children participate in flow, in a well-defined order from first to last (top-to-bottom in the layer tree). Their paint order remains as defined in §3. Hidden children consume no layout space. Locked visible children still participate. Automatic geometry changes caused by an unlocked ancestor's resize or a change to its layout parameters may reposition locked descendants; locks prevent direct authored edits to those descendants, not the consequences of changing an ancestor. There is no mandatory wrapping, arbitrary CSS layout, flex shrink, absolute-positioned flow exception or breakpoint system.

Provide a compact Auto layout section with a direction toggle, a visual main/cross-axis alignment control, a gap field, grouped padding fields and separate width/height mode selectors. The alignment control reflects the selected direction and identifies the space-between option. Padding controls distinguish all four edges and permit changing a single edge without resetting the others. When a gap or padding field is hovered or edited, highlight the corresponding spacing on the selected frame in the canvas. For a flow child, show its applicable sizing modes with its effective width/height beside them; do not present resolved dimensions as independent positions.

### DF-LA-03 — Deterministic layout rules

Layout operates on unrotated local layout bounds. Child rotation changes its painted appearance, not its allocated space. For each container, define inner width/height as its effective dimensions minus padding. Layout considers only participating children; let n be their count.

On the main axis of a Fixed-size container (including a size assigned by its parent), subtract fixed/intrinsic child sizes and (n−1) configured gaps, treating the gap total as zero when n is zero. Divide the remaining space equally among Fill children. Each Fill child must receive a positive valid size. With no Fill children, surplus space is used for start/center/end placement or space-between distribution. Space between adds positive surplus equally to configured gaps when n≥2; with zero or one child it acts as start. Overflow with no Fill children is permitted: use the configured gaps and start alignment if surplus is negative. On the cross axis, Fill children occupy the entire inner dimension; other children align using their resolved dimensions. Oversized cross-axis children may overflow; start/center/end align against the inner bounds.

A Hug main axis equals the sum of participating child sizes, configured gaps and padding; a Hug cross axis equals the largest participating child size plus padding. Empty Hug containers resolve to their padding total, with a minimum dimension of one unit. Hug and Fill cannot form a dependency cycle. In particular, a Hug axis cannot directly depend on a Fill child on the same axis. Invalid sizing combinations must be disabled or rejected with an actionable explanation, not silently produce a cycle or reinterpret a requested mode. Width-dependent text wrapping is resolved using the assigned width before measuring text height. Nested layout must converge to a stable result; combinations that create a cyclic dependency through nested sizing are outside the valid domain and must be rejected. Effective sizes are visible in the inspector, distinct from authored sizing modes.

Example: a 300-unit-wide horizontal Fixed frame has 20 units of left/right padding, a 10-unit gap and three children of width 60, Fill and Fill. Each Fill child resolves to 90 units; the children begin at X=20, 90 and 190. With a single Fill child and the other two fixed at 60 and 80, Fill resolves to 100. A horizontal Hug frame containing children of width 60 and 80, gap 10 and the same padding resolves to 190. These are normative arithmetic examples, not required fixture names or templates.

### DF-LA-04 — Direct layout editing

Drag a new or existing object into an auto-layout frame to insert at the indicated position. Drag a flow child along the main axis to reorder it; show a meaningful insertion indicator and surrounding elements' proposed positions. The layer tree supports the same reorder and reparent operations. Moving a flow child out of its frame places it in the chosen valid destination with ordinary positioning or the new destination layout. Free X/Y fields cannot pretend to override flow position. Resizing an eligible flow child through a handle sets the edited axis to Fixed; resizing a Hug container through its handle likewise makes the edited axis Fixed. Explain any resulting mode change in the inspector. Moving or resizing within layout must not require manual arithmetic.

Orient the flow insertion indicator across the current main axis, between the actual participating children. When dropping into a nested layout, indicate which frame receives the object. Resizing a Fill or Hug axis that can become Fixed shows that pending mode change together with the proposed size before release.

Changing padding, direction, gap, alignment, sizing mode, text or child content updates all affected ancestor/descendant layout immediately. Support nested rows and columns, including a responsive card with a Hug-height outer frame, nested row, Fill-width text and independently sized image. Disabling Auto layout retains the currently resolved child positions and sizes as free-positioned geometry, with default Left/Top constraints; re-enabling is a new layout operation. If a parent-assigned size was in use, materialize it as Fixed when removing the layout relationship. A layout gesture and its dependent geometry changes are one undoable command. Save, component propagation, prototype presentation and export all use resolved layout, not stale snapshots of an earlier arrangement.

## 7. Reusable components and variants

### DF-CO-01 — Definitions and linked instances

From an unlocked ordinary frame, create a named component definition through a contextual action. The existing frame becomes the editable main component, retaining its hierarchy, layout and appearance. It remains visible on its design page, with a distinguishable marker and layer icon. Definitions must be top-level page objects; conversion of a nested frame is disabled until it is moved to the page root. The Assets panel lists available components across the current document with searchable names and representative previews. A component definition may contain ordinary layers, groups, masks, Boolean objects and nested ordinary frames, but not another component definition or linked instance. Nested reusable-component dependencies are outside scope.

Drag a component from Assets onto a canvas or frame, or insert through an item action, to create an instance. An instance references one existing definition, has its own identity, name, placement, rotation, visibility, lock and overall opacity and resolves the definition's current subtree. The definition root supplies size, layout, clipping and appearance but not its page position, page rotation, visibility or lock state; those placement and state properties belong to each instance independently. The instance is not a flattened screenshot and must visibly update when its definition changes. The main component can be found from any instance through Go to main component, including across pages; returning to the instance is possible through ordinary navigation.

Distinguish instance selection outlines and tree icons from those of main components and ordinary frames. The selected instance's inspector presents its component name and Go to main component as a direct action. Assets uses a preview-led component collection; starting a drag shows the selected component or variant's placement preview, with the same parent/insertion feedback as an ordinary layer. After insertion the instance is selected and its component controls are available without navigating elsewhere.

Instances are eligible children of ordinary free-positioned or auto-layout frames. Their intrinsic width/height follow the resolved definition root size. Independent instance resizing is not required: resize the definition or use a different sized variant. The instance inspector must reflect that restriction. Uniform scaling of a selection/group containing an instance is disabled if the operation would require scaling its linked size; moving and rotating remain available. Instance root opacity multiplies the resolved component subtree opacity. Changing a definition or applying an override updates all affected layouts and pixels immediately, including when a parent Hug frame changes size as a consequence.

### DF-CO-02 — Instance overrides and detachment

Users can select a resolved descendant from the instance's expandable layer-tree representation or enter the instance on the canvas. Provide per-instance overrides for text content, solid fill color/alpha (on a compatible filled object), image source (on an image layer) and descendant visibility. Each override is associated with a stable logical descendant identity, not merely its current display name or array index. The inspector identifies inherited and overridden properties. An instance may not directly restructure its master subtree or override arbitrary geometry, layout configuration or vector points.

The instance tree identifies resolved descendants as linked layers rather than independent authored copies. Selecting a descendant exposes its supported override controls in their ordinary appearance/text/image sections and identifies which values differ from the definition. A per-property reset is adjacent to its overridden value; instance-level reset and detach are available from the instance root. Editing an override keeps the descendant selected.

When a definition changes, every non-overridden property and structural change propagates. Existing valid overrides survive renaming, reordering and unrelated edits. An override whose descendant is removed or becomes incompatible is removed as part of the same master edit; undo restores both the master and the affected overrides. Text or visibility overrides must trigger the same layout rules as editing those values in an ordinary frame. Overrides that would make a resolved layout invalid must be rejected; an invalid master edit affecting any live instance must likewise be rejected, with the reason and an affected instance identified. A locked instance is still linked and receives inherited master changes.

Reset one overridden property, reset all overrides on an instance, and detach an instance into an independent ordinary frame with its currently resolved hierarchy, styling and content. Detachment preserves world placement, appearance, current layout and any authored prototype interaction on the instance root, remapping that root's identity if necessary without breaking links. The result is no longer affected by the original definition. Ordinary detached descendants receive independent authored identities. Each operation is undoable.

Deleting a definition that still has instances is blocked with an explanation and a way to locate affected instances. Users may detach or delete the instances first. Deleting a page containing definitions follows the same rule for instances that would survive the deletion. Templates, retained revisions and other documents hold their own immutable composition references and do not prevent edits to a live definition.

### DF-CO-03 — Variants

Users can organize two or more related component definitions into a named variant family. A family is a reusable asset grouping, not a separate administration screen. All definitions in a family must be top-level on the same page. Create a family from a definition and add variants by duplicating an existing family member through a contextual action. When a member is selected, the inspector exposes its family name, property, variant value and default-member control; the definitions remain editable on the canvas. The initial member has a default value; each variant has a unique, editable named value under one family property (e.g. State: Default, Hover, Disabled; or Size: Small, Large). Multiple property axes and Cartesian combinations are outside scope.

Variant definitions are independently editable. Creating a variant by duplication preserves logical descendant correspondence with its source member while allocating independent authored identities. Descendant correspondence is preserved across subsequent rename and reorder. New descendants need not have counterparts in other variants. A family member has one root frame and its own layout, sizes and styling. In the Assets panel the family appears as one reusable asset with a default member; the user can choose the desired variant when inserting or from a linked instance's inspector. Changing the default affects future insertions, not existing instances.

Variant choice is a named-value selector in the instance inspector and in the family asset's insertion controls. The family asset visibly identifies its default value. When a family member is selected, creation of a sibling variant and editing its named value are available directly from the component section. Switching a variant keeps the instance selected.

Switching an instance's variant replaces its inherited subtree with that member, preserving root placement, rotation, visibility, opacity and compatible overrides on corresponding descendants. For each unmatched or incompatible override, retain no active override in the new member; switching back need not resurrect it, but undo must restore the prior override set. Variant changes must update effective size, surrounding auto layout and rendering. Changing a variant name does not break instances. Removing a member is blocked while any instance refers to it; removing the default requires another member to become default. A one-member family may remain as a family. Page duplication copies a family as a complete independent family, with its member/slot relationships remapped. Cross-page copying individual family definitions as clipboard objects is not required; ordinary instances can be copied normally. Family definitions cannot be reparented into other containers.

## 8. Interactive prototyping

### DF-PT-01 — Prototype connections and editing

The Prototype inspector is a mode of the same editor. Every ordinary top-level frame (not a component definition) is an eligible prototype screen. Choose one as the document's starting screen. Only authored objects inside an eligible screen, or the screen itself, can own a prototype interaction; resolved instance descendants and component definition descendants cannot own separate interactions. An instance root inside a screen is eligible. Connections can target eligible screens anywhere in the document, including another page.

Create a connection by selecting a hotspot and dragging its visible prototype connector onto a target frame on the same page. Show an arrow or connection line between source and destination; selected connection and destination must be distinguishable. The inspector also allows adding an interaction directly, choosing its action and, where applicable, its destination. Use the destination picker for precise selection and cross-page links; Back, Close overlay and Change variant do not require a connection to a target frame. Connections crossing pages are represented by a labeled endpoint indicator and remain navigable. Users can select an existing connection to edit its trigger, action, destination and animation or remove it. In Design mode, connection decorations are hidden or unobtrusive.

In Prototype mode, show a connector handle on the selected eligible source, separate from ordinary geometry handles. Starting a connection drag draws a temporary line following the pointer; an eligible destination highlights as a drop target, and invalid targets are distinguishable before release. Successful connection creation selects that interaction in the inspector for further configuration. The destination picker lists identifiable frame names grouped by page, and the selected destination can be located in the editor. A start-frame marker is visible on the designated screen; selecting an eligible frame exposes the start-frame action. Interaction controls present only the settings applicable to the selected action, including overlay position/dimming options and animation settings where relevant.

Each eligible source object may have one click/tap interaction. Required actions are:

| Action | Behavior |
|---|---|
| Navigate to | Replace the current screen with the target screen and push the previous screen onto navigation history |
| Back | Return to the previous screen in navigation history; no change if none exists |
| Open overlay | Show the target frame over the current screen as a modal overlay |
| Close overlay | Close the current overlay; no change if none exists |
| Change variant | For an instance hotspot, switch that presented instance to another member of its family without changing the saved design |

Overlay options: centered or explicit X/Y position relative to the current screen, optional dimming (black at 0–75% opacity), and close on outside click toggle. Only one overlay is open at a time; opening another replaces it. Overlay actions use the currently visible base screen as the positioning reference. Navigating clears any overlay. Back first closes an open overlay without consuming navigation history. Connections are allowed to form navigation cycles; they are not containment dependencies.

Deleting a source removes its outgoing interaction; deleting a target removes incoming target references and clears the start frame if it was that frame. Moving a hotspot out of an eligible screen removes its interaction; moving a target frame so it is no longer eligible removes incoming references and start designation. Moving a hotspot between eligible screens retains its interaction. Removing a referenced variant removes affected Change variant interactions or is rejected until they are removed, with a clear explanation. These relationship changes are part of the same undoable design edit. Copy/duplicate uses the reference rules of §§2–3.

### DF-PT-02 — Presentation mode

Present from the chosen start screen or explicitly from a selected eligible screen. Open a focused preview inside the application or in an editor-owned window. Present the actual authored screen contents, not a screenshot substituted for live prototype behavior. Fit the frame within the available viewport without distortion; provide fit and 100% viewing options, with scrolling if necessary at 100%. The presented frame defines a rectangular screen viewport: render its background and descendants within its local bounds even if Clip content is disabled in the editor. Ignore its placement and root rotation on the design page. Transparent screen regions show a neutral presentation background, not unrelated neighboring design objects. No editor decorations or off-screen page objects appear.

Clicking a hotspot performs its configured action. Use transformed geometry, ancestor clipping and visibility for hit testing; choose the frontmost eligible hit object, then its nearest ancestor owning an interaction if applicable. An authored rectangle with transparent fill or zero opacity may intentionally be a hotspot; visibility=false disables it. A non-interactive front layer can occlude a hotspot beneath it. Instance descendants can be hit as part of their instance but cannot independently run actions. An open overlay intercepts input inside its bounds; outside clicks never activate the covered base screen while the overlay is open. If enabled, an outside click closes the overlay. Escape closes an overlay first, then exits presentation. Provide a restart control that clears navigation history, overlays and temporary variant state and returns to the chosen start.

Presentation uses a consistent snapshot of the current committed in-editor design, including unsaved edits; starting it does not save or change that design. Runtime navigation, overlays and variant switching are temporary state, not document edits. Runtime variant changes obey the same override and layout resolution rules, and are reset when returning to a screen after navigation or restarting. Closing presentation returns to the same editor page, selection and view. Broken or unavailable interactions cannot silently navigate to an unrelated frame.

Presentation provides compact controls outside the authored screen for close/return to editor, restart and fit/100% viewing. These controls remain usable when the frame fills the available presentation region and never intercept a click inside authored screen content. A pointer over an actionable hotspot indicates that it is interactive, subject to the same hit-testing rules as activation. Normal navigation does not reveal editor chrome or draw permanent hotspot outlines over the design.

### DF-PT-03 — Prototype animation

For Navigate to and Back, support Instant, Dissolve, Slide left, Slide right and Smart animate. For Open/Close overlay support Instant and Dissolve. Variant switching may be instant. Animated duration is 100–1000 ms, default 300 ms, with Linear and Ease-in-out timing. Instant does not wait for a duration. The same interaction is functional with or without animation. During an active transition, repeated hotspot activation is ignored until the transition completes. Restart/exit cancels any in-progress transition.

Dissolve blends outgoing and incoming complete screens. Slide left brings the incoming screen from the right while the outgoing screen travels left; Slide right reverses direction. For differing screen sizes, center each screen in the presentation viewport at its own fit scale; transitions operate within that viewport. Overlay dissolve changes the opacity of the overlay and dimming together. Back uses the animation configured on its own interaction, not an implicit inversion of a previous one.

Smart animate is deliberately bounded. For two screens of equal dimensions, uniquely named immediate child layers of matching supported kind are paired by exact case-sensitive name. Supported pairs are rectangles (solid fill or no fill), ellipses (solid fill or no fill), and images with the same source and fitting/crop settings. Both members must be visible and have no shadow, stroke or mask. Other layers and ambiguous names are unmatched. Interpolate matched layers' X/Y, width/height, rotation (shortest angular path), opacity, solid fill color/alpha and rectangle radius, where applicable, using the configured timing. A missing fill is treated as transparent for interpolation. Matched layers appear once, not as two dissolving copies. Unmatched outgoing layers fade out; unmatched incoming layers fade in. Paint the outgoing unmatched layers in their original relative order, then incoming layers in destination order (including interpolated matched layers). The first and last states must exactly reproduce their respective screens; interior samples are graded on isolated matched geometry and visible motion, not unspecified complex stacking cases. Screen backgrounds dissolve. With unequal frame sizes or no eligible pairs, Smart animate falls back to Dissolve and the inspector indicates this limitation. No arbitrary path morphing, text interpolation or full commercial Smart Animate parity is required.

## 9. Saving, export and output fidelity

### DF-SA-01 — Save and revisions

Save persists the full editable document: page order, page guides, authored layer geometry and hierarchy, appearance, image references, vector anchors and handles, Boolean operations, masks, layout configuration, component definitions and family relationships, overrides, prototype connections and starting screen. All committed document changes are included. Show Saved/Unsaved state and actionable save errors. Autosave MAY supplement explicit Save, but cannot obscure whether changes are durably saved. View-only operations do not make a document dirty.

Each successful save creates an immutable, monotonically numbered revision. A stale save from a second tab based on an outdated revision must not silently overwrite a newer revision; show the conflict and allow the user to reload the newer version or save their current work as a new independent document. Reopening or reloading a saved document restores its complete editable content and all valid references. Keep the latest 20 saved revisions per live document (including current); older revisions may be retained temporarily only while an in-progress operation requires them, then release them. No revision browsing or restoration UI is required. Undo history is session-local and independent of durable revision retention. A successful save is not undone by an ordinary restart.

### DF-EX-01 — Contextual export

The user exports a selected eligible visible layer (including a frame) or multiple selected ordinary top-level frames through contextual export controls, without opening a separate management page. An export dialog identifies the target(s), format and output filename. Support:

| Format | Required settings and target |
|---|---|
| PNG | One selected frame or eligible visible layer; 1× or 2× raster scale |
| SVG | One selected frame or eligible visible layer; scalable vector design |
| PDF | One or more selected top-level ordinary frames on the active page; one PDF page per frame |

Any frame exported individually, including a nested frame, uses its own local bounds and clips all rendered content at those bounds regardless of its editor Clip content setting. Its external placement and rotation on the design page do not change the exported frame orientation or dimensions. Ancestors are not included. Individual layer export renders the selected subtree in isolation, using its own rotation but excluding ancestor transformations and opacity; use the tight enclosing painted bounds including strokes and shadows. For an empty or entirely nonpainted layer, disable individual export with an explanation. Frame exports may be empty/transparent. Component definitions and instances can be exported as a single layer, using their resolved root bounds like a frame. Exporting an individual Boolean operand or mask boundary in isolation is not required. Only targets effectively visible in their authored hierarchy are eligible. Multiple PDF frames are ordered top-to-bottom in the active page's layer tree; page size follows each frame's design dimensions (1 design unit = 1 PDF point). Append the proper extension if absent; filenames do not identify storage resources.

Export requires a saved revision: save committed changes first or present a clear contextual Save and export action. Capture that immutable revision, selected targets and settings before rendering. Subsequent edits do not change the result. Display real progress or a meaningful busy state and actionable failure; the user can dismiss a completed export and continue editing. The editor remains usable during nontrivial exports. Persistent export history, durable job queues, background recovery and machine-callable export submission are not required. An interrupted or failed export must never be reported as a successful download. A completed export is downloadable with its requested filename; retaining the generated artifact beyond the current export interaction is not required. The user can initiate another export.

The export dialog summarizes the selected target name or ordered frame list and makes the format and applicable settings clear before confirmation. For PNG show the resulting pixel dimensions at the chosen scale; for multipage PDF show the page count. Settings irrelevant to the chosen format are absent. A busy export remains identifiable through a contextual progress/result surface that can be dismissed from the working area and reopened while that export is active or its download remains available. Download and errors identify the captured target(s), not the user's later selection.

### DF-EX-02 — Actual PNG, SVG and PDF artifacts

PNG exports are decodable images with RGBA transparency where the selected design has no painted background. For a frame of W×H design units at scale S, the output dimensions are the nearest positive integers to W×S and H×S; map the full design rectangle to those pixels. Individual-layer raster dimensions use its outward-rounded painted bounds scaled by S. Render the correct resolved geometry, text, images, fills, gradients, strokes, shadow, opacity, Boolean results and clips/masks. No editor chrome or overlays appear.

SVG exports are valid standalone SVG documents with meaningful viewBox and dimensions. Primitive shapes, vector paths, ordinary fills/strokes, gradients, clipping geometry and Boolean results must remain vector geometry, not a single flattened bitmap of the design. Embedded images are self-contained; no private application URL, external font dependency, script, event handler or remote reference is needed. Text may be outlined or use embedded font data to preserve appearance. Masks and shadows may use SVG clipping/filter mechanisms. Where a visual effect cannot be represented directly, a localized raster representation is permitted for that effect only; the remainder retains its required vectors. An independent SVG viewer must reproduce the selected design without connecting to the application.

PDF exports are independently decodable, with correct page count, page order, page sizes and design appearance. Ordinary shapes, paths and solid/gradient fills must remain vector drawing content; text may be embedded as fonts or outlines. Embedded source images and localized raster treatment of complex shadows/masks are permitted. Rendering the entire document/page as one screenshot is not an acceptable vector PDF export. Transparent regions may appear white in PDF viewers; compare PDF rendering on white. Export never evaluates text, file names or design content as code.

## 10. Portable documents and templates

### DF-PK-01 — Portable document package

A portable package is an editable DesignFlow document, distinct from PNG, SVG or PDF exports. The editor provides Package export through a contextual dialog; the library provides Import package through local file selection/drop. There is no package administration page. Export requires a saved revision, and captures that revision without changing it.

A single package contains a format version, complete editable document state and all original source bytes referenced by its saved composition or document asset collection. Include every page, guide, hierarchy, geometry, style, text/font selection, vector point, layout rule, component definition, variant correspondence, instance override and prototype link. Built-in fonts and tools are locally available in each installation. The internal package encoding is free. Do not include passwords, sessions, unrelated documents, historical revisions, exports or unnecessary account metadata.

Import into a fresh account or installation creates a new independent editable document with valid internal references and owned source records. The name may be reused without overwriting an existing document. The document opens in the ordinary editor; components remain linked, layouts editable, vector points accessible and the prototype functional. Export from the imported document must reproduce the original design. Validate the package version, structure, media, reference integrity, geometry, sizing, graph invariants and domain limits before committing. Invalid, corrupt, unsupported or over-quota packages produce an actionable error without partially accepted documents or committed source quota. Extraction cannot escape storage boundaries or execute content. Do not depend on originating database IDs, filesystem paths or internet access. Apply image limits and quotas to all embedded sources, including decompressed sizes. Avoid unnecessary copies of decoded image buffers.

### DF-PK-02 — Personal templates

Save a named reusable template from a saved document using an editor action. It captures the full saved composition and referenced sources, including document assets, components and prototype. Document creation allows Blank or From template. Choosing a template creates an independent document, with its own internal object identities and valid remapped relationships. Subsequent changes or deletion of the source document or an earlier derived document do not change the template or a later derived document. The template retains required image sources even when the original document is deleted. Rename or delete a template through its selection context; deleting it does not change derived documents. No separate template administration, versioning, variable bindings or publishing states are required.

## 11. Supported domain and technical correctness

### DF-OP-00 — Mandatory support envelope

This benchmark deliberately limits the size and depth of design documents. The following is the mandatory supported domain, not a list of optional enhancements. Do not expand it at the expense of correctness or responsiveness.

| Property | Required domain |
|---|---|
| Browser | Current desktop Chromium, 1440×900 viewport, pointer and keyboard |
| Document pages | 1–5 pages; up to 20 top-level ordinary frames in the document |
| Authored layers | Up to 300 authored layers per document, including definition descendants and Boolean/mask operands |
| Resolved layers | Up to 1,000 layer occurrences across all expanded instances and ordinary authored renderable subtrees, counted document-wide |
| Hierarchy | Up to 8 authored levels below a page root; instance resolution also at most 8 rendered levels |
| Geometry | Finite X/Y and vector anchor/handle coordinates in their local coordinate system, with no fixed canvas extent; explicit or layout-assigned rectangular dimensions at least 1 unit with no maximum logical dimension, finite rotation; derived path, group, mask and Boolean bounds are not subject to the rectangular minimum; open path/line bounds may have one zero-size axis |
| Vector complexity | Up to 100 anchors per vector, up to 8 subpaths, up to 8 operands per Boolean object |
| Text | Up to 2,000 Unicode code points per text layer; font families/styles and sizes in §4 |
| Components | Up to 20 definitions in the document, up to 5 members per variant family, up to 50 instances |
| Prototype | Up to 50 authored interactions; one start frame; one simultaneous overlay |
| Images | Decodable PNG or JPEG, width/height 1–4096 pixels, up to 20 MiB per source, up to 40 distinct sources per document including asset collection |
| Account source quota | 300 MiB of committed original image bytes |
| Export | PNG 1×/2× up to 8192 pixels per axis; SVG; PDF up to 20 selected frames |
| Accounts | At least two independently registered accounts; five concurrent logged-in sessions supported |
| Reference machine | Linux x86-64, 4 vCPU, 8 GiB RAM, 10 GiB free disk including fixtures |
| Runtime network | Browser to app; no public-internet dependency |

Geometric shapes must meet valid nondegenerate path rules when closed. Collinear or otherwise zero-area Boolean results may be empty. A finite inspector value is not by itself valid if it exceeds its property range or causes invalid dependent geometry. A committed edit, master propagation, package import or paste must not exceed the authored/resolved object limits or create dangling references, cycles or incompatible containment. An invalid command leaves the prior document intact, with meaningful feedback. A page may be empty; the minimum layer counts apply only to operations requiring targets. An individual painted-bounds export larger than the export limit may be rejected with a clear explanation. Bounds limits apply to authored/resolved local geometry, not accumulated world coordinates of rotated nested objects. The evaluator's inputs will remain inside the domain for valid acceptance tests.

The mandatory envelope includes arbitrary combinations of features within their stated compatibility rules; it is not sufficient to support each feature only on a special isolated demo object. Evaluator fixtures may vary text, coordinates, colors, shapes, nesting, names, source images and prototype arrangements. No hard-coded fixture behavior is permitted.

### DF-OP-01 — Durable state and consistency

Account records, still-valid sessions, uploaded sources, saved documents and retained revisions, templates and current asset collections survive orderly restart. A successful persistent operation's business effect is durable before its response is returned. Rejected saves, imports or uploads do not partially commit their effect. Persist timestamps as UTC instants. Resource IDs are stable opaque strings, not filenames or permission tokens. Source bytes and retained revisions are immutable. Shared immutable bytes within an account are not permission to share mutable compositions. Loss of the underlying storage volume and geographically replicated backup infrastructure are outside scope.

### DF-OP-02 — Privacy and safe input

Every operation resolving a private resource checks authenticated ownership, including document and revision retrieval, thumbnails, original image bytes, component assets, export and package generation/download. Cross-account IDs must not expose another account's metadata, source bytes or design content. No ordinary response, diagnostics or package may expose session tokens, passwords, password verifiers or sensitive internal storage paths.

Use independently generated salts of at least 16 bytes and password derivation at least equivalent to Argon2id (19 MiB, two passes), scrypt (N=16384, r=8) or PBKDF2-HMAC-SHA256 (210,000 iterations). Treat text, file names, package entries, geometry and style parameters as data; never execute them as arbitrary HTML, script, shell commands or expressions. Images are validated and decoded as supported images. Package validation rejects malicious or malformed paths/references before commit. No external URLs are required to render any saved design.

### DF-OP-03 — Error behavior

User-facing errors distinguish invalid editing or media input, authentication, forbidden access, quota, save conflicts, package corruption and export failures. Errors appear in their relevant context; no logs or administration screen is required. Documented HTTP operations return JSON errors with at least string fields `code`, `message` and `correlationId`. Use 400/422 for malformed or invalid input, 401 for missing/invalid login, 403 or non-disclosing 404 for forbidden resources, 409 for revision conflicts, 413 or 422 for oversized input, 429 for quota and 503 for temporarily unavailable processing. Error descriptions must not disclose secrets, raw sensitive diagnostics or another account's information. Invalid pointer gestures show why a placement is rejected and preserve the last valid committed state.

### DF-OP-04 — Responsiveness and resource use

On the reference machine, the editor must remain usable with a document of 200 authored layers, 20 instances and 400 resolved layer occurrences, including nested frames and locally imported images. Under ordinary editing conditions, for a 2-second drag sampled at 10 evenly spaced points, at least 8 samples must show the expected intermediate geometry or layout within 150 ms of the corresponding pointer event. Test one ordinary layer movement and one resize of a responsive frame containing up to 20 direct children; the geometry need only be correct within §12's editor tolerance. Final committed state must settle within 300 ms of pointer release. Measure after initial assets are loaded, without concurrent exports, on the reference browser/machine. Do not grade frame rates of arbitrary worst-case documents against an unstated target.

For a 1440×900 frame of at most 100 resolved occurrences and 5 imported images, 2× PNG and standalone SVG export must each complete within 30 seconds; a 5-page PDF of frames within that same per-frame complexity must complete within 60 seconds. Measure each separately, starting with a saved document and loaded assets; inputs may include gradients, text, masks, component instances and Boolean shapes within the envelope. Export time runs from confirmed submission to the artifact becoming available for download. During export, a user can pan, select and edit other objects without an application-wide blocking screen; at minimum one valid editing command must visibly complete before a sufficiently long-running export completes. If export completes before the command can be issued, the concurrency check is not applicable. Readiness after orderly restart must return within 60 seconds. Avoid unbounded decoded images, generated buffers and undo histories. The implementation may use workers, caching, native tools, SVG, Canvas, WebGL or other open-source mechanisms; no rendering architecture is prescribed.

## 12. Acceptance and benchmark delivery

### 12.1 Primary end-to-end journeys

An independent evaluator must be able to complete these journeys through the actual browser UI without developer tools, hand-edited files, organization setup or developer intervention. The examples describe functional combinations, not preinstalled templates or mandatory design aesthetics.

1. Register and sign in; create a document; add, rename and switch pages; return to the library, find, rename, duplicate and reopen the document. Verify changes in the duplicate do not affect the original.
2. Create desktop and phone frames on a canvas; draw shapes and text, import and crop images, zoom, pan, move, snap, resize, rotate, group, reorder and reparent objects. Select nested and obscured layers through the tree. Verify actual geometry, clipping, inspector synchronization, locks, undo/redo and save/reload.
3. Draw an open Bézier icon and a closed compound path; move anchors and control handles; insert an anchor on a curve; convert a primitive; combine rotated/overlapping shapes with each Boolean operation; edit operands and flatten a result. Mask an image and text with an editable curved boundary. Verify the canvas and exported geometry.
4. Construct a responsive frame with edge/center/stretch constraints and resize it. Build a nested auto-layout card containing text, image and rows; change direction, gap, padding, alignment and sizing modes; reorder items by drag; edit text so the card reflows; move a child between frames. Verify effective geometry and that invalid layout combinations are rejected without damage.
5. Create a reusable button or card component with variants. Insert instances in several frames/pages, override text, fill, image and visibility on compatible descendants, change the master and verify propagation and override preservation, switch variants, reset overrides and detach one instance. Verify surrounding auto layout updates, undo restores relationships, and independent copies no longer inherit. Save and reopen.
6. Design three or more prototype screens; connect hotspots by dragging; designate the starting frame; configure navigation, Back, overlay and variant change interactions. Present the design, follow different navigation paths, open/close an overlay, verify slide/dissolve and actual Smart animate geometry, restart and return to the editor without altering design content. Delete a target and undo to restore connections.
7. Export actual 1×/2× PNG, SVG and multipage PDF; inspect output independently for content, geometry, vectors, text, masks, clipping and layout. Edit during an export where duration permits. Exercise invalid media, invalid geometry, save conflict, quota, account isolation and orderly restart.
8. Save a reusable template and create an independent document from it. Export a portable package, import it into a fresh account/installation and verify editable vectors, constraints, auto layout, components, overrides, prototype behavior and equivalent export appearance without access to the originating storage.

All specified controls and supported options must work. The evaluator may independently exercise each numbered requirement, object kind, appearance property, Boolean operation, sizing mode, prototype action, animation and output format. Keyboard alternatives do not excuse missing required pointer interactions. A correctly labeled interface without meaningful editing fails.

### 12.2 Observable tolerances and verification

The following tolerances are the published acceptance criteria for numerical geometry and rendered output. No stricter undisclosed pixel, font, curve-kernel, performance or file-encoding obligations are permitted. Tests may use the visible inspector, ordinary UI, documented retrieval operations and independent decoders/parsers. Compare saved resolved design semantics and visible behavior, not an implementation-specific internal schema.

| Dimension | Acceptance criterion |
|---|---|
| Numeric geometry | For known numeric inputs and derived layout, effective coordinates and dimensions within 0.5 design unit; rotation within 0.5°. Reparent/group round trips preserve applicable world-space geometry within 1 design unit. Test ordinary visible-size objects. |
| Pointer editing | With snapping temporarily disabled using Alt, final position or resize anchor within 2 screen CSS pixels of the intended gesture; with snapping enabled and an unambiguous eligible target, align within 0.5 design unit. Canvas, tree and inspector select the same authored/resolved object. |
| Constraints and layout | Resolved boxes agree with §6 within 0.5 design unit; text intrinsic measurements may differ by up to 2 units per line across independent reference rasterizers. Use the actual chosen local font and consistent text metrics when comparing dependent layout. |
| Curves and Booleans | For nondegenerate fixtures with features at least 4 units wide, compare interior/exterior sample points at least 2 units from an expected boundary. Correct inclusion/exclusion, holes and operand edit behavior are required. Flattened curve/Boolean boundaries within 1.5 design units of original visible boundary. |
| Colors and compositing | On representative flat interior regions, excluding antialiased boundaries/text, mean absolute RGB error at most 12 per channel for PNG/SVG and 20 for rasterized PDF. On PNG/SVG compare alpha within 0.05 in flat transparent/semitransparent regions. For gradients compare direction, stop placement and representative interior colors; for shadows compare direction and visibly increasing blur, not an exact kernel. |
| Text | Literal content, explicit line breaks, wrapping, font family, style, color, alignment and approximate size reproduced. Editor/export must use the same local family and line count. Visible line positions and text-block extent agree within 3 units or 3% of the measured dimension, whichever is greater. Exact glyph antialiasing and hinting are not graded. |
| Components | Independent definition edits propagate to all applicable instances; overridden properties remain local; variants preserve corresponding compatible overrides; detach breaks future inheritance. Save/reload/import preserve behavior, not merely visible pixels. |
| Prototypes | Each configured action reaches the correct state; navigation history, overlays, restart and temporary variant behavior follow §8. Animation duration within 100 ms of the configured duration on unloaded reference machine; sample near beginning/middle/end for correct direction and monotonic progression. Smart animate visibly interpolates a matched isolated layer rather than crossfading two copies. |
| Export validity | PNG decodes with required dimensions/alpha; SVG parses and renders offline with actual vector geometry and embedded dependencies; PDF parses and renders with required page count, page dimensions within 0.5 point and actual vector drawing content. No editor artifacts or external dependencies. |
| Round trip | A saved/reopened, duplicated or imported design preserves its applicable editable content and resolved appearance within the above tolerances. New document identities and remapped internal references must not break intentional intra-document linkage. |

For visual comparison use deterministic, locally generated fixtures with known colors, shapes, text and image patterns. Avoid selecting boundary pixels for flat-color tests and avoid inferring exact pointer coordinates from antialiasing. For layout and component tests compare actual resolved box values and visible arrangement. Use files produced by the application, not screenshots of an export dialog. Independent verification may include rasterizing exported SVG/PDF with a compatible local viewer and checking vector structure. Benchmark success is functional correctness over the specified domain, not visual similarity to Figma's branding.

Editor usability is independently verified in addition to numeric geometry and exported pixels. At 1440 × 900, inspect the working regions against DF-UX-02, including the minimum canvas space and panel behavior. During the journeys in §12.1, verify the specified pointer-down, intermediate feedback, pointer-release and cancellation states where applicable; check tool/mode transitions, local control discoverability, selection continuity and the absence of unnecessary navigation or blocking overlays. Exercise an inspector scrub, a crop edit, an auto-layout drop and a prototype connection in addition to ordinary canvas transforms. These checks use the interaction requirements above and the timing thresholds in DF-OP-04; they introduce no additional numerical latency target or requirement to reproduce a particular commercial application's appearance.

### 12.3 Required callable operations and delivery

Deliver a runnable repository or deployment unit, dependency configuration, local setup guide and one documented start command. Runtime must not require hosted dependencies. Document application origin and a machine-callable readiness endpoint. Include any local font/media tool dependencies and instructions necessary to install them before offline evaluation.

Provide `OPERATIONS.md` or an equally explicit local guide documenting browser procedures for the primary journeys, keyboard shortcuts, source metadata, saves, component/variant behavior, prototype presentation, exports and package/template reuse. Document actual HTTP paths, methods, authentication, request/response fields and expected errors for readiness, authenticated source metadata/digest retrieval, document revision identification and retrieval of a saved document's authored design state. The saved-state representation must contain enough information to independently identify layers, parent/order, geometry, appearance, source references, layout modes, component relationships/overrides and prototype links; it may be the application's native saved representation. Document how to obtain effective resolved geometry (through inspector or a callable operation) and how to correlate it with the saved design. There is no prescribed schema, public SDK, generic CRUD API or obligation to expose internal persistence tables. UI-only editing and export actions are independently testable through the browser; no additional machine-callable editing interface is required.
