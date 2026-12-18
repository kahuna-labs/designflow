import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import Fastify from "fastify";
import Database from "better-sqlite3";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = path.join(repoRoot, "apps/web");
const webRequire = createRequire(path.join(webRoot, "package.json"));
const { createServer } = await import(pathToFileURL(webRequire.resolve("vite")).href);
const paperInteropPath = path.join(repoRoot, "tests/fixtures/paper-interop.mjs");
const routerInteropPath = path.join(
  repoRoot,
  "tests/fixtures/react-router-dom-interop.mjs",
);

let vite;
let CanvasEditingController;
let validateDesignCompositionSnapshot;
let useDesignStore;
let useEditorUiStore;
let originalGlobals;
const React = webRequire("react");
const { renderToStaticMarkup } = webRequire("react-dom/server");
const { QueryClient, QueryClientProvider } = await import(
  "@tanstack/react-query"
);
const { CacheProvider } = await import("@emotion/react");
const { default: createEmotionCache } = await import("@emotion/cache");
const { createMemoryRouter, RouterProvider } = webRequire("react-router-dom");

before(async () => {
  // Test-only browser API shims let Vite load the real browser modules under
  // Node. Paper.js, CanvasEditingController, Zustand, and their geometry and
  // validation code remain the application implementations.
  originalGlobals = {
    FontFace: Object.getOwnPropertyDescriptor(globalThis, "FontFace"),
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    requestAnimationFrame: Object.getOwnPropertyDescriptor(
      globalThis,
      "requestAnimationFrame",
    ),
    cancelAnimationFrame: Object.getOwnPropertyDescriptor(
      globalThis,
      "cancelAnimationFrame",
    ),
    Element: Object.getOwnPropertyDescriptor(globalThis, "Element"),
  };

  globalThis.FontFace ??= class {
    constructor(family, source, descriptors) {
      Object.assign(this, { family, source, descriptors });
    }

    async load() {
      return this;
    }
  };
  globalThis.document ??= {
    fonts: { add() {} },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return { setAttribute() {} }; },
  };
  let nextFrameId = 1;
  globalThis.requestAnimationFrame ??= (callback) => {
    callback(0);
    return nextFrameId++;
  };
  globalThis.cancelAnimationFrame ??= () => {};

  vite = await createServer({
    configFile: path.join(webRoot, "vite.config.ts"),
    appType: "custom",
    logLevel: "error",
    resolve: {
      alias: [
        { find: "paper", replacement: paperInteropPath },
        { find: "react-router-dom", replacement: routerInteropPath },
      ],
    },
    server: { middlewareMode: true, ws: false },
    ssr: { noExternal: ["paper"] },
  });

  ({ CanvasEditingController } = await vite.ssrLoadModule(
    "/src/editor/canvas/CanvasEditingController.tsx",
  ));
  ({ validateDesignCompositionSnapshot } = await vite.ssrLoadModule(
    "/@fs" +
      path.join(
        repoRoot,
        "apps/api/src/documents/design-document-operation-processor.ts",
      ),
  ));
  ({ useDesignStore } = await vite.ssrLoadModule("/src/state/useDesignStore.ts"));
  ({ useEditorUiStore } = await vite.ssrLoadModule("/src/state/useEditorUiStore.ts"));
});

after(async () => {
  resetStores();
  await vite?.close();
  for (const [name, descriptor] of Object.entries(originalGlobals ?? {})) {
    if (descriptor === undefined) {
      delete globalThis[name];
    } else {
      Object.defineProperty(globalThis, name, descriptor);
    }
  }
});

function base(layerId, siblingOrder, x, y) {
  return {
    layerId,
    pageId: "page-10",
    parentLayerId: null,
    siblingOrder,
    name: layerId,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x, y, rotationDegrees: 0 },
  };
}

function rectangle(layerId, siblingOrder, x, y, width = 20, height = 20) {
  return {
    ...base(layerId, siblingOrder, x, y),
    kind: "rectangle",
    size: { width, height },
    appearance: { fill: null, stroke: null, shadow: null, cornerRadius: 0 },
  };
}

function curveVector() {
  return {
    ...base("editable-vector", 0, 0, 0),
    kind: "vector-path",
    subpaths: [
      {
        closed: true,
        anchors: [
          {
            point: { x: 0, y: 0 },
            incomingHandle: null,
            outgoingHandle: { x: 5, y: 0 },
            type: "smooth",
          },
          {
            point: { x: 20, y: 0 },
            incomingHandle: { x: -5, y: 0 },
            outgoingHandle: null,
            type: "smooth",
          },
          {
            point: { x: 20, y: 20 },
            incomingHandle: null,
            outgoingHandle: null,
            type: "corner",
          },
          {
            point: { x: 0, y: 20 },
            incomingHandle: null,
            outgoingHandle: null,
            type: "corner",
          },
        ],
      },
      {
        closed: false,
        anchors: [
          { point: { x: 30, y: 0 }, incomingHandle: null, outgoingHandle: null, type: "corner" },
          { point: { x: 40, y: 0 }, incomingHandle: null, outgoingHandle: null, type: "corner" },
          { point: { x: 45, y: 10 }, incomingHandle: null, outgoingHandle: null, type: "corner" },
        ],
      },
    ],
    appearance: { fill: null, stroke: null, shadow: null },
  };
}

function designFixture() {
  // Test-only authored records provide editable paths, eligible Boolean
  // siblings, a primitive, and a mask boundary with non-boundary line content.
  // The application does not require or retain these fixture records.
  return {
    pages: [{ pageId: "page-10", name: "Page 1", guides: [] }],
    layers: {
      "editable-vector": curveVector(),
      "boolean-a": rectangle("boolean-a", 1, 50, 50, 30, 30),
      "boolean-b": rectangle("boolean-b", 2, 65, 60, 30, 30),
      "convert-me": rectangle("convert-me", 3, 105, 10),
      boundary: rectangle("boundary", 4, 150, 10, 40, 40),
      content: {
        ...base("content", 5, 155, 15),
        kind: "line",
        start: { x: 0, y: 0 },
        end: { x: 20, y: 20 },
        stroke: {
          color: { red: 0, green: 0, blue: 0, alpha: 1 },
          width: 1,
          dash: null,
        },
      },
    },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  };
}

function installDesign(design = designFixture(), selectedLayerId = "editable-vector") {
  useDesignStore.getState().hydrateSavedDocument({
    documentId: "document-uc10",
    revisionId: "revision-uc10",
    name: "UC-10 geometry fixture",
    design,
  });
  useDesignStore.temporal.getState().clear();

  const currentUi = useEditorUiStore.getState();
  useEditorUiStore.setState({
    vectorEditTarget: null,
    selectedVectorAnchor: null,
    selectedBooleanOperandId: null,
    hoveredVectorSegment: null,
    gesturePreviewProposal: null,
    continuity: {
      ...currentUi.continuity,
      activePageId: "page-10",
      selection: [{ kind: "authored-layer", layerId: selectedLayerId }],
      mode: "design",
      activeTool: "select",
      view: { center: { x: 0, y: 0 }, zoomPercent: 100 },
    },
  });
  return design;
}

function resetStores() {
  useDesignStore?.temporal.getState().clear();
  useDesignStore?.setState({
    documentId: null,
    documentName: null,
    acknowledgedRevisionId: null,
    acknowledgedDesign: null,
    currentDesign: null,
  });
  if (useEditorUiStore !== undefined) {
    const currentUi = useEditorUiStore.getState();
    useEditorUiStore.setState({
      vectorEditTarget: null,
      selectedVectorAnchor: null,
      hoveredVectorSegment: null,
      gesturePreviewProposal: null,
      continuity: {
        ...currentUi.continuity,
        selection: [],
      },
    });
  }
}

function renderControllerMarkup() {
  // Test-only providers supply the contexts the real editor consumes; this
  // render checks the user-facing controls while controller operations below
  // exercise the corresponding live state transitions.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const emotionCache = createEmotionCache({ key: "uc10" });
  const router = createMemoryRouter([
    {
      path: "/",
      element: React.createElement(CanvasEditingController, {
        onPresent() {},
      }),
    },
  ]);
  try {
    return renderToStaticMarkup(
      React.createElement(
        CacheProvider,
        { value: emotionCache },
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(RouterProvider, { router }),
        ),
      ),
    );
  } finally {
    queryClient.clear();
    router.dispose();
  }
}

class TestElement {
  constructor(attributes = {}, canvas = null) {
    this.attributes = attributes;
    this.canvas = canvas;
  }

  closest(selector) {
    if (selector === "[data-designflow-canvas]") {
      return this.canvas ?? this;
    }
    if (
      selector === "[data-vector-edit-anchor]" &&
      this.attributes["data-vector-edit-anchor"] === "true"
    ) {
      return this;
    }
    if (
      selector === "[data-layer-id]" &&
      this.attributes["data-layer-id"] !== undefined
    ) {
      return this;
    }
    return null;
  }

  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
}

function pointerTarget(part, layerId = "editable-vector", anchorIndex = 0) {
  // Test-only DOM targets exercise the controller's real Pointer Event entry
  // points without launching a browser process.
  const bounds = {
    left: 0,
    top: 0,
    width: 1000,
    height: 700,
    right: 1000,
    bottom: 700,
  };
  const captured = new Set();
  const canvas = new TestElement();
  canvas.getBoundingClientRect = () => bounds;
  canvas.setPointerCapture = (pointerId) => captured.add(pointerId);
  canvas.hasPointerCapture = (pointerId) => captured.has(pointerId);
  canvas.releasePointerCapture = (pointerId) => captured.delete(pointerId);
  const isVectorAnchor =
    part === "point" ||
    part === "incomingHandle" ||
    part === "outgoingHandle";
  const target = new TestElement(
    {
      ...(isVectorAnchor
        ? {
            "data-vector-edit-anchor": "true",
            "data-vector-edit-layer-id": layerId,
            "data-vector-edit-subpath-index": "0",
            "data-vector-edit-anchor-index": String(anchorIndex),
            "data-vector-edit-part": part,
          }
        : {}),
      "data-layer-id": layerId,
    },
    canvas,
  );
  return { canvas, target };
}

function pointerEvent(canvas, target, pointerId, clientX, clientY) {
  return {
    currentTarget: canvas,
    target,
    pointerId,
    clientX,
    clientY,
    button: 0,
    altKey: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault() {},
  };
}

async function saveCompositionThroughUc22(design) {
  // Test-only infrastructure: a disposable in-memory SQLite database and a
  // local Fastify listener provide an owned revision target. Registration,
  // authenticated document creation, DesignDocumentInterface.saveDocument,
  // API validation, and persisted revision reads remain real application code.
  const connection = new Database(":memory:");
  connection.pragma("foreign_keys = ON");
  connection.exec(
    await readFile(path.join(repoRoot, "apps/api/src/persistence/schema.sql"), "utf8"),
  );
  const apiModules = (source) =>
    vite.ssrLoadModule(
      "/@fs" + path.join(repoRoot, "apps/api/src", source),
    );
  const [
    { SqliteTransactionScope },
    { SQLiteDatastore },
    { AccountAuthenticationProducer },
    { AccountOwnedResourceAuthorizationProducer },
    { AccountRegistrationProcessor },
    { AccountSessionManagementProcessor },
    { FastifySessionCookieAdapter },
    { ApplicationServerToBrowserAuthenticatedPrincipalRelay },
    { SavedRevisionRetrievalProcessor },
    { DesignDocumentOperationProcessor },
    { DocumentLibraryRetrievalProcessor },
    { FastifyApiRouteHandlers },
    { FastifyRouteRegistrationHost },
    { FastifySessionAuthenticationGuard },
    { FastifyCsrfOriginGuard },
    { FastifyErrorResponseMapper },
    { ReadinessEndpoint },
  ] = await Promise.all([
    apiModules("db/sqlite-transaction-scope.ts"),
    apiModules("db/sqlite-datastore.ts"),
    apiModules("auth/account-authentication-producer.ts"),
    apiModules("auth/account-owned-resource-authorization-producer.ts"),
    apiModules("auth/account-registration-processor.ts"),
    apiModules("auth/account-session-management-processor.ts"),
    apiModules("auth/fastify-session-cookie-adapter.ts"),
    apiModules("auth/application-server-to-browser-authenticated-principal-relay.ts"),
    apiModules("documents/saved-revision-retrieval-processor.ts"),
    apiModules("documents/design-document-operation-processor.ts"),
    apiModules("documents/document-library-retrieval-processor.ts"),
    apiModules("http/fastify-api-route-handlers.ts"),
    apiModules("http/fastify-route-registration-host.ts"),
    apiModules("auth/fastify-session-authentication-guard.ts"),
    apiModules("http/fastify-csrf-origin-guard.ts"),
    apiModules("http/fastify-error-response-mapper.ts"),
    apiModules("http/readiness-endpoint.ts"),
  ]);
  const transactionScope = new SqliteTransactionScope(connection);
  const datastore = new SQLiteDatastore(connection, transactionScope);
  const authentication = new AccountAuthenticationProducer(datastore);
  const authorization = new AccountOwnedResourceAuthorizationProducer(
    datastore,
    authentication,
  );
  const registration = new AccountRegistrationProcessor(
    datastore,
    transactionScope,
  );
  const sessions = new AccountSessionManagementProcessor(
    authentication,
    datastore,
    transactionScope,
  );
  const cookieAdapter = new FastifySessionCookieAdapter();
  const app = Fastify();
  const handlers = new FastifyApiRouteHandlers(
    registration,
    sessions,
    new ApplicationServerToBrowserAuthenticatedPrincipalRelay(authentication),
    cookieAdapter,
    new DesignDocumentOperationProcessor(
      authorization,
      datastore,
      transactionScope,
    ),
    new DocumentLibraryRetrievalProcessor(authorization, datastore),
    new SavedRevisionRetrievalProcessor(authorization, datastore),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  );
  new FastifyRouteRegistrationHost(app).register_fastify_participants(
    handlers,
    new ReadinessEndpoint({ isReady: () => true }),
    new FastifySessionAuthenticationGuard(authentication, cookieAdapter),
    new FastifyCsrfOriginGuard(),
    cookieAdapter,
    new FastifyErrorResponseMapper(),
  );

  const originalFetch = globalThis.fetch;
  let restoreApiBase;
  try {
    const apiOrigin = await app.listen({ host: "127.0.0.1", port: 0 });
    const sendJson = async (method, url, body, cookie = "") => {
      const headers = new Headers({
        origin: apiOrigin,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(cookie === "" ? {} : { cookie }),
      });
      const response = await originalFetch(new URL(url, apiOrigin), {
        method,
        headers,
        signal: AbortSignal.timeout(8_000),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.text(), headers: response.headers };
    };

    const registrationResponse = await sendJson("POST", "/api/accounts", {
      email: "owner-uc10@example.test",
      password: "owner-password",
    });
    assert.equal(registrationResponse.status, 201, registrationResponse.body);
    const signIn = await sendJson("POST", "/api/auth/sign-in", {
      email: "owner-uc10@example.test",
      password: "owner-password",
    });
    assert.equal(signIn.status, 204, signIn.body);
    const cookie = signIn.headers.get("set-cookie")?.split(";", 1)[0];
    assert.ok(cookie);
    const createdResponse = await sendJson(
      "POST",
      "/api/documents",
      { kind: "blank", name: "UC-10 geometry save fixture" },
      cookie,
    );
    assert.equal(createdResponse.status, 201, createdResponse.body);

    globalThis.fetch = async (input, init) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const headers = new Headers(
        input instanceof Request ? input.headers : undefined,
      );
      new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
      headers.set("origin", apiOrigin);
      headers.set("cookie", cookie);
      return originalFetch(requestUrl, { ...init, headers });
    };
    const { FrontendRuntimeConfig } = await vite.ssrLoadModule(
      "/src/data/api/frontend-runtime-config.ts",
    );
    const originalApiBase = FrontendRuntimeConfig.getFrontendHttpApiBase;
    FrontendRuntimeConfig.getFrontendHttpApiBase = () => apiOrigin;
    restoreApiBase = () => {
      FrontendRuntimeConfig.getFrontendHttpApiBase = originalApiBase;
    };
    const [{ DesignDocumentInterface }, { DesignDocumentDraft }] =
      await Promise.all([
        vite.ssrLoadModule("/src/data/api/design-document-interface.ts"),
        vite.ssrLoadModule("/src/editor/design-document-draft.ts"),
      ]);
    const created = JSON.parse(createdResponse.body);
    const designDocument = new DesignDocumentInterface();
    designDocument.installCreatedDocument(created);
    new DesignDocumentDraft().commitValidatedCommand(design);
    assert.equal(
      useDesignStore.getState().getOpenDesignDraftProjection().isDirty,
      true,
      "installing the UC-10 composition creates a pending save in the real draft",
    );

    const revisionId = await designDocument.saveDocument();
    assert.ok(revisionId, "the UC-10 composition reaches a saved revision");
    const persistedResponse = await sendJson(
      "GET",
      `/api/documents/${created.documentId}`,
      undefined,
      cookie,
    );
    assert.equal(persistedResponse.status, 200, persistedResponse.body);
    const persisted = JSON.parse(persistedResponse.body);
    assert.equal(persisted.revisionId, revisionId);
    assert.deepEqual(
      persisted.design,
      design,
      "the owned saved revision preserves its vectors, Boolean operands, and mask hierarchy",
    );
    assert.equal(
      useDesignStore.getState().getOpenDesignDraftProjection().isDirty,
      false,
      "the save acknowledgement reconciles the local composition",
    );
    return revisionId;
  } finally {
    restoreApiBase?.();
    globalThis.fetch = originalFetch;
    await app.close();
    connection.close();
  }
}

test("UC-10 vector edit, Boolean, mask, and saved composition contracts work together", async () => {
  const originalElement = Object.getOwnPropertyDescriptor(globalThis, "Element");
  globalThis.Element = TestElement;

  try {
    const original = installDesign();
    const originalVector = structuredClone(original.layers["editable-vector"]);

    CanvasEditingController.enterVectorEditMode("editable-vector");
    assert.equal(
      useEditorUiStore.getState().vectorEditTarget,
      "editable-vector",
      "entering vector edit mode changes transient editor state",
    );
    assert.deepEqual(
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign,
      original,
      "entering edit mode leaves authored data unchanged",
    );
    const canvasMarkup = renderControllerMarkup();
    for (const operation of ["Union", "Subtract", "Intersect", "Exclude"]) {
      assert.match(
        canvasMarkup,
        new RegExp(">" + operation + "</"),
        "the rendered canvas exposes " + operation + " as a Boolean action",
      );
    }
    const { canvas, target } = pointerTarget("outgoingHandle");
    const handleClick = pointerEvent(canvas, target, 10, 505, 350);
    CanvasEditingController.onPointerDown(handleClick);
    assert.deepEqual(useEditorUiStore.getState().selectedVectorAnchor, {
      vectorId: "editable-vector",
      subpathIndex: 0,
      anchorIndex: 0,
    });
    CanvasEditingController.commitValidatedGesture(handleClick);
    assert.deepEqual(
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ],
      originalVector,
      "a click selects the anchor without creating an authored history entry",
    );

    const drag = pointerEvent(canvas, target, 11, 505, 350);
    CanvasEditingController.onPointerDown(drag);
    CanvasEditingController.onPointerMove({
      ...drag,
      clientX: 515,
      clientY: 350,
    });
    CanvasEditingController.commitValidatedGesture({
      ...drag,
      clientX: 515,
      clientY: 350,
    });
    const movedVector =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ];
    assert.deepEqual(
      movedVector.subpaths[0].anchors[0].outgoingHandle,
      { x: 15, y: 0 },
      "pointer movement edits the authored Bézier handle",
    );

    const pointTarget = pointerTarget("point", "editable-vector", 1);
    const anchorDrag = pointerEvent(
      pointTarget.canvas,
      pointTarget.target,
      12,
      520,
      350,
    );
    CanvasEditingController.onPointerDown(anchorDrag);
    CanvasEditingController.onPointerMove({
      ...anchorDrag,
      clientX: 530,
      clientY: 355,
      altKey: true,
    });
    CanvasEditingController.commitValidatedGesture({
      ...anchorDrag,
      clientX: 530,
      clientY: 355,
      altKey: true,
    });
    const movedAnchorVector =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ];
    assert.deepEqual(
      movedAnchorVector.subpaths[0].anchors[1].point,
      { x: 30, y: 5 },
      "pointer movement edits the selected anchor point",
    );

    CanvasEditingController.handleDeleteAnchorClick("editable-vector", "0:3");
    let editedVector =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ];
    assert.equal(editedVector.subpaths[0].anchors.length, 3);
    const afterValidDelete = structuredClone(editedVector);
    CanvasEditingController.handleDeleteAnchorClick("editable-vector", "0:0");
    editedVector =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ];
    assert.deepEqual(
      editedVector,
      afterValidDelete,
      "deleting below the closed-path minimum leaves authored geometry intact",
    );

    CanvasEditingController.handleCloseSubpathClick("editable-vector", "1");
    editedVector =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ];
    assert.equal(editedVector.subpaths[1].closed, true);
    const openingAnchor = structuredClone(editedVector.subpaths[1].anchors[1]);
    CanvasEditingController.selectVectorAnchor("editable-vector", 1, 1);
    CanvasEditingController.handleOpenSubpathClick(
      "editable-vector",
      "1",
      "1",
    );
    editedVector =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ];
    assert.equal(editedVector.subpaths[1].closed, false);
    assert.deepEqual(editedVector.subpaths[1].anchors[0], openingAnchor);

    useEditorUiStore.getState().setHoveredVectorSegment({
      vectorId: "editable-vector",
      segmentId: "0",
      pointerPosition: { x: 10, y: -3 },
      canvasPosition: { x: 10, y: -3 },
    });
    const beforeInsert = editedVector.subpaths[0].anchors.length;
    CanvasEditingController.insertAnchorOnHoveredSegment("editable-vector", "0");
    editedVector =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "editable-vector"
      ];
    assert.equal(editedVector.subpaths[0].anchors.length, beforeInsert + 1);

    installDesign();
    CanvasEditingController.convertSelectionToVector(["convert-me"]);
    assert.equal(
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers[
        "convert-me"
      ].kind,
      "vector-path",
      "eligible primitives convert to editable vector paths in place",
    );

    for (const operation of ["union", "subtract", "intersect", "exclude"]) {
      installDesign();
      CanvasEditingController.createBooleanObject(
        ["boolean-a", "boolean-b"],
        operation,
      );
      const current =
        useDesignStore.getState().getOpenDesignDraftProjection().currentDesign;
      const booleanLayer = Object.values(current.layers).find(
        (layer) => layer.kind === "boolean",
      );
      assert.ok(booleanLayer, operation + " creates a Boolean composition object");
      assert.equal(booleanLayer.operation, operation);
      assert.deepEqual(booleanLayer.operandLayerIds, ["boolean-a", "boolean-b"]);
      assert.equal(current.layers["boolean-a"].kind, "rectangle");
      assert.equal(current.layers["boolean-b"].kind, "rectangle");
      assert.doesNotThrow(
        () => validateDesignCompositionSnapshot(current),
        operation + " produces a sibling hierarchy accepted by the save validator",
      );

      if (operation === "union") {
        CanvasEditingController.changeBooleanOperation(booleanLayer.layerId, "exclude");
        assert.equal(
          useDesignStore.getState().getOpenDesignDraftProjection().currentDesign
            .layers[booleanLayer.layerId].operation,
          "exclude",
          "changing an operation recomputes from retained operands",
        );

        CanvasEditingController.selectBooleanOperand("boolean-a");
        const operandTarget = pointerTarget("shape", "boolean-a");
        const operandDrag = pointerEvent(
          operandTarget.canvas,
          operandTarget.target,
          13,
          500,
          300,
        );
        CanvasEditingController.onPointerDown(operandDrag);
        CanvasEditingController.onPointerMove({
          ...operandDrag,
          clientX: 510,
          clientY: 305,
          altKey: true,
        });
        CanvasEditingController.commitValidatedGesture({
          ...operandDrag,
          clientX: 510,
          clientY: 305,
          altKey: true,
        });
        const editedOperandDesign =
          useDesignStore.getState().getOpenDesignDraftProjection().currentDesign;
        assert.equal(
          editedOperandDesign.layers["boolean-a"].transform.x,
          60,
          "a retained Boolean operand remains editable through canvas movement",
        );
        assert.ok(
          editedOperandDesign.layers[booleanLayer.layerId],
          "editing an operand retains the non-destructive Boolean object",
        );

        CanvasEditingController.releaseBooleanObject(booleanLayer.layerId);
        const released =
          useDesignStore.getState().getOpenDesignDraftProjection().currentDesign;
        assert.equal(released.layers[booleanLayer.layerId], undefined);
        assert.ok(released.layers["boolean-a"]);
        assert.ok(released.layers["boolean-b"]);

        CanvasEditingController.createBooleanObject(
          ["boolean-a", "boolean-b"],
          "union",
        );
        const flattenTarget = Object.values(
          useDesignStore.getState().getOpenDesignDraftProjection().currentDesign.layers,
        ).find((layer) => layer.kind === "boolean");
        CanvasEditingController.flattenBoolean(flattenTarget.layerId);
        const flattened =
          useDesignStore.getState().getOpenDesignDraftProjection().currentDesign;
        assert.equal(flattened.layers[flattenTarget.layerId].kind, "vector-path");
        assert.ok(flattened.layers[flattenTarget.layerId].subpaths.length > 0);
        assert.equal(flattened.layers["boolean-a"], undefined);
        assert.equal(flattened.layers["boolean-b"], undefined);
      }
    }

    installDesign();
    CanvasEditingController.convertSelectionToVector(["convert-me"]);
    CanvasEditingController.createBooleanObject(
      ["boolean-a", "boolean-b"],
      "exclude",
    );
    CanvasEditingController.createMask(["boundary", "content"]);
    const masked =
      useDesignStore.getState().getOpenDesignDraftProjection().currentDesign;
    const mask = Object.values(masked.layers).find(
      (layer) => layer.kind === "mask-group",
    );
    assert.ok(mask, "eligible boundary and content create a mask group");
    assert.equal(mask.boundaryLayerId, "boundary");
    assert.deepEqual(mask.contentLayerIds, ["content"]);
    assert.ok(masked.layers.boundary);
    assert.ok(masked.layers.content);
    assert.doesNotThrow(
      () => validateDesignCompositionSnapshot(masked),
      "UC-22's real server design validator accepts the editable vector, Boolean, and mask composition",
    );
    assert.equal(
      useDesignStore.getState().getOpenDesignDraftProjection().isDirty,
      true,
      "the resulting editable composition is held in the document draft for UC-22 saving",
    );
    assert.ok(await saveCompositionThroughUc22(masked));

  } finally {
    resetStores();
    if (originalElement === undefined) {
      delete globalThis.Element;
    } else {
      Object.defineProperty(globalThis, "Element", originalElement);
    }
  }
});
