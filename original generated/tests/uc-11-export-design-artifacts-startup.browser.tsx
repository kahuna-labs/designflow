import React from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { ExportJobInterface } from "../apps/web/src/editor/export/ExportJobInterface";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../apps/web/src/models/design-primitives";

interface BrowserFixture {
  documentId: AuthoredDocumentIdentity;
  documentName: string;
  revisionId: SavedRevisionIdentity;
  design: DesignCompositionSnapshot;
  pageId: AuthoredDesignPageIdentity;
  frameA: AuthoredDesignLayerIdentity;
  frameB: AuthoredDesignLayerIdentity;
}

interface ObservedRequest {
  method: string;
  path: string;
  status?: number;
  body?: unknown;
  responseBody?: unknown;
  failure?: string;
}

interface CapturedArtifact {
  path: string;
  contentType: string;
  byteLength: number;
  base64: string;
}

declare global {
  interface Window {
    __uc11Fixture: BrowserFixture;
    __uc11Requests: ObservedRequest[];
    __uc11Artifacts: CapturedArtifact[];
    __uc11Downloads: Array<{ filename: string; mimeType: string; byteLength: number }>;
  }
}

const report = document.querySelector<HTMLPreElement>("#uc11-result");

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function waitFor(
  predicate: () => boolean,
  description: string,
  timeoutMs = 12_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && window.getComputedStyle(element).visibility !== "hidden";
}

function observeActualRequests(): void {
  const actualFetch = window.fetch.bind(window);
  const downloadsByObjectUrl = new Map<string, Blob>();
  window.__uc11Requests = [];
  window.__uc11Artifacts = [];
  window.__uc11Downloads = [];

  window.fetch = async (input, init) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const request = new Request(rawUrl, init);
    const path = new URL(rawUrl, window.location.href).pathname;
    const entry: ObservedRequest = {
      method: request.method.toUpperCase(),
      path,
    };
    const requestBody = await request.clone().text();
    if (requestBody.length > 0) {
      try {
        entry.body = JSON.parse(requestBody) as unknown;
      } catch {
        entry.body = requestBody;
      }
    }

    try {
      const response = await actualFetch(input, init);
      entry.status = response.status;
      if (path.endsWith("/artifact") && request.method === "GET" && response.ok) {
        const bytes = new Uint8Array(await response.clone().arrayBuffer());
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        window.__uc11Artifacts.push({
          path,
          contentType: response.headers.get("Content-Type") ?? "",
          byteLength: bytes.byteLength,
          base64: btoa(binary),
        });
      } else if (request.method !== "GET" && response.status < 400) {
        const body = await response.clone().text();
        try {
          entry.responseBody = body.length === 0 ? undefined : JSON.parse(body) as unknown;
        } catch {
          entry.responseBody = body;
        }
      }
      window.__uc11Requests.push(entry);
      return response;
    } catch (error: unknown) {
      entry.failure = error instanceof Error ? error.message : String(error);
      window.__uc11Requests.push(entry);
      throw error;
    }
  };

  const createObjectURL = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (object: Blob | MediaSource) => {
    const url = createObjectURL(object);
    if (object instanceof Blob) downloadsByObjectUrl.set(url, object);
    return url;
  };
  // Test-only boundary: capture the exact production download adapter activation without writing a file to disk.
  HTMLAnchorElement.prototype.click = function click(): void {
    if (!this.download) return;
    const blob = downloadsByObjectUrl.get(this.href);
    window.__uc11Downloads.push({
      filename: this.download,
      mimeType: blob?.type ?? "",
      byteLength: blob?.size ?? 0,
    });
  };
}

function currentDialog(): HTMLDivElement {
  const dialogs = [...document.querySelectorAll<HTMLDivElement>('[role="dialog"]')]
    .filter(visible);
  const dialog = dialogs.at(-1);
  check(dialog !== undefined, "The export configuration dialog is not open.");
  return dialog;
}

function clickButton(root: ParentNode, label: string): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>("button")]
    .find((candidate) => candidate.textContent?.trim() === label && visible(candidate));
  check(button !== undefined, `The ${label} button is missing.`);
  button.click();
  return button;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  check(setter !== undefined, "The native input value setter is unavailable.");
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function selectOption(combo: HTMLElement, label: string): Promise<void> {
  combo.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
  try {
    await waitFor(() =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')]
        .some((option) => option.textContent?.trim() === label && visible(option)),
      `${label} export option`,
    );
  } catch (error) {
    const dialogText = currentDialog().textContent ?? "";
    const visibleMenus = [...document.querySelectorAll<HTMLElement>("[role]")]
      .filter(visible)
      .map((element) => `${element.getAttribute("role")}:${element.textContent?.trim()}`)
      .slice(-20);
    throw new Error(`${error instanceof Error ? error.message : String(error)} Dialog: ${dialogText}; visible roles: ${JSON.stringify(visibleMenus)}`);
  }
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
    .find((candidate) => candidate.textContent?.trim() === label && visible(candidate));
  check(option !== undefined, `The ${label} export option is missing.`);
  option.click();
}

async function selectTargets(labels: string[]): Promise<void> {
  const targetCombo = currentDialog().querySelectorAll<HTMLElement>('[role="combobox"]')[1];
  check(targetCombo !== undefined, "The export target selector is missing.");
  targetCombo.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
  for (const label of labels) {
    await waitFor(() =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')]
        .some((option) => option.textContent?.trim() === label && visible(option)),
      `${label} target option`,
    );
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((candidate) => candidate.textContent?.trim() === label && visible(candidate));
    check(option !== undefined, `The ${label} target option is missing.`);
    option.click();
  }
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function setFilename(value: string): void {
  const label = [...currentDialog().querySelectorAll<HTMLLabelElement>("label")]
    .find((candidate) => candidate.textContent?.trim() === "Filename");
  check(label !== undefined, "The export filename field is missing.");
  const input = document.getElementById(label.htmlFor);
  check(input instanceof HTMLInputElement, "The export filename input is unavailable.");
  setInputValue(input, value);
}

async function waitForSuccessfulOperation(filename: string): Promise<HTMLElement> {
  let matchingPaper: HTMLElement | undefined;
  await waitFor(() => {
    matchingPaper = [...document.querySelectorAll<HTMLElement>(".MuiPaper-root")]
      .find((paper) =>
        paper.textContent?.includes(filename) === true &&
        paper.textContent.includes("succeeded"),
      );
    return matchingPaper !== undefined;
  }, `${filename} export completion`);
  check(matchingPaper !== undefined, `${filename} export status disappeared.`);
  return matchingPaper;
}

async function configureAndSubmit(
  format: "png" | "svg" | "pdf",
  targets: string[],
  filename: string,
  scale?: 1 | 2,
): Promise<void> {
  const exportButton = [...document.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent?.trim() === "Export" && visible(button));
  check(exportButton !== undefined, "The editor export control is missing.");
  exportButton.click();
  await waitFor(
    () => [...document.querySelectorAll<HTMLDivElement>('[role="dialog"]')].some(visible),
    "the export configuration dialog",
  );

  const dialog = currentDialog();
  const combos = dialog.querySelectorAll<HTMLElement>('[role="combobox"]');
  check(combos.length >= 2 && combos[0] !== undefined, "The export format selector is missing.");
  await selectOption(combos[0], format.toUpperCase());
  await selectTargets(targets);
  if (scale !== undefined) {
    const scaleCombo = currentDialog().querySelectorAll<HTMLElement>('[role="combobox"]')[2];
    check(scaleCombo !== undefined, "The PNG scale selector is missing.");
    await selectOption(scaleCombo, `${scale}×`);
  }
  if (filename !== "") setFilename(filename);
  if (format === "pdf") {
    check(currentDialog().textContent?.includes("2 pages") === true, "The PDF dialog did not report both selected frames as pages.");
  }
  await waitFor(() => {
    const candidate = [...currentDialog().querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Export");
    return candidate !== undefined && !candidate.disabled;
  }, "valid export settings");

  if (format === "png" && scale === 2) {
    check(currentDialog().textContent?.includes("192 × 128 px") === true, "The PNG dialog did not report the scaled output dimensions.");
  }

  const confirm = [...currentDialog().querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent?.trim() === "Export");
  check(confirm !== undefined, "The export confirmation button is missing.");
  confirm.click();
  if (format === "png") {
    await waitFor(() =>
      [...document.querySelectorAll<HTMLElement>(".MuiPaper-root")].some((paper) =>
        paper.textContent?.includes("Frame A.png") === true &&
        (paper.textContent.includes("running · 90%") || paper.textContent.includes("succeeded")),
    ), "the real worker's progress or completed operation");
    const progressPaper = [...document.querySelectorAll<HTMLElement>(".MuiPaper-root")]
      .find((paper) => paper.textContent?.includes("Frame A.png") === true && paper.textContent.includes("running · 90%"));
    if (progressPaper !== undefined) {
      const rectangleTool = [...document.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "rectangle" && visible(button));
      check(rectangleTool !== undefined, "The editor toolbar is unavailable after export confirmation.");
      rectangleTool.click();
      check(
        useEditorUiStore.getState().continuity.activeTool === "rectangle",
        "The editor could not change tools while the worker was rendering the export.",
      );
    }
  }
}

async function runUC11(): Promise<void> {
  check(report !== null, "The UC-11 browser result marker is missing.");
  const fixture = window.__uc11Fixture;
  check(fixture !== undefined, "The UC-11 saved-document fixture is missing.");
  observeActualRequests();

  useDesignStore.getState().hydrateSavedDocument({
    documentId: fixture.documentId,
    name: fixture.documentName,
    revisionId: fixture.revisionId,
    design: fixture.design,
  });
  check(
    useEditorUiStore.getState().setEditorContext(
      {
        activePageId: fixture.pageId,
        selection: [],
        view: { center: { x: 0, y: 0 }, zoomPercent: 100 },
      },
      fixture.design,
    ),
    "The active page and selection context could not be installed.",
  );

  // Test-only store action creates the required committed-but-unsaved starting state.
  // ExportDialog confirmation, save reconciliation, POST, status handling, and downloads use production UI code.
  useDesignStore.getState().applyPrototypeStartFrame(fixture.frameB);
  check(
    useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty === true,
    "The unsaved export fixture was not dirty before the user opened Export.",
  );

  const queryClient = new QueryClient();
  const editorRouter = createMemoryRouter([
    {
      path: "/",
      element: (
        <div style={{ width: 1440, height: 900 }}>
          <CanvasEditingController onPresent={() => undefined} />
        </div>
      ),
    },
  ]);
  createRoot(document.querySelector("#root")!).render(
    <QueryClientProvider client={queryClient}>
      <>
        <RouterProvider router={editorRouter} />
        <ExportJobInterface />
      </>
    </QueryClientProvider>,
  );
  await waitFor(
    () => [...document.querySelectorAll<HTMLButtonElement>("button")]
      .some((button) => button.textContent?.trim() === "Export" && visible(button)),
    "the mounted ExportJobInterface control",
  );
  await waitFor(
    () => document.querySelector('[data-canvas-controller-root="true"]') !== null,
    "the editor canvas controller",
  );

  await configureAndSubmit("png", ["Frame A"], "Frame A.svg", 2);
  await waitFor(
    () => window.__uc11Requests.some((request) => request.method === "POST" && request.path === "/api/exports"),
    "the captured PNG export request",
  );
  const saveRequest = window.__uc11Requests.find(
    (request) => request.method === "PATCH" && request.path === `/api/documents/${fixture.documentId}/design`,
  );
  check(saveRequest?.status === 200, "The unsaved design was not saved before export.");
  const saveResponse = saveRequest.responseBody as { revisionId?: string } | undefined;
  check(typeof saveResponse?.revisionId === "string", "Save reconciliation did not return the saved revision.");
  const pngRequest = window.__uc11Requests.find(
    (request) => request.method === "POST" && request.path === "/api/exports",
  );
  check(pngRequest?.status === 202, "The PNG export was not accepted.");
  const pngCapture = pngRequest.body as {
    revisionId?: string;
    targets?: Array<{ layerId: string }>;
    settings?: { format?: string; scale?: number };
    filename?: string;
  } | undefined;
  check(pngCapture?.revisionId === saveResponse.revisionId, "Export did not use the revision returned by the prerequisite save.");
  check(
    window.__uc11Requests.indexOf(saveRequest) < window.__uc11Requests.indexOf(pngRequest),
    "The export submission was sent before its prerequisite save completed.",
  );
  check(pngCapture?.targets?.length === 1 && pngCapture.targets[0]?.layerId === fixture.frameA, "The captured PNG target changed from the dialog choice.");
  check(pngCapture.settings?.format === "png" && pngCapture.settings.scale === 2, "The selected PNG scale or format was not captured.");
  check(pngCapture.filename === "Frame A.png", "The export filename extension was not normalized to PNG.");
  check(
    useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty === false,
    "The browser save settlement did not reconcile the exported revision.",
  );

  const pngPaper = await waitForSuccessfulOperation("Frame A.png");
  clickButton(pngPaper, "Download");
  await waitFor(() => window.__uc11Artifacts.length >= 1, "the successful PNG artifact response");

  await configureAndSubmit("svg", ["Frame A", "Frame B"], "Two frames.png");
  await waitFor(() => window.__uc11Requests.filter((request) => request.method === "POST" && request.path === "/api/exports").length >= 2, "the captured SVG export request");
  const svgRequest = window.__uc11Requests.filter((request) => request.method === "POST" && request.path === "/api/exports")[1];
  check(svgRequest?.status === 202, "The SVG export was not accepted.");
  const svgCapture = svgRequest.body as {
    revisionId?: string;
    targets?: Array<{ layerId: string }>;
    settings?: { format?: string };
    filename?: string;
  } | undefined;
  check(svgCapture?.targets?.map((target) => target.layerId).join(",") === `${fixture.frameA},${fixture.frameB}`, "The dialog did not capture both SVG targets in selection order.");
  check(svgCapture.settings?.format === "svg" && svgCapture.filename === "Two frames.svg", "The SVG format or normalized filename was not captured.");
  check(svgCapture.revisionId === saveResponse.revisionId, "The SVG export did not retain its saved revision.");
  const svgPaper = await waitForSuccessfulOperation("Two frames.svg");
  clickButton(svgPaper, "Download");
  await waitFor(() => window.__uc11Artifacts.length >= 2, "the successful SVG artifact response");

  await configureAndSubmit("pdf", ["Frame A", "Frame B"], "");
  await waitFor(() => window.__uc11Requests.filter((request) => request.method === "POST" && request.path === "/api/exports").length >= 3, "the captured PDF export request");
  const pdfRequest = window.__uc11Requests.filter((request) => request.method === "POST" && request.path === "/api/exports")[2];
  check(pdfRequest?.status === 202, "The PDF export was not accepted.");
  const pdfCapture = pdfRequest.body as {
    revisionId?: string;
    targets?: Array<{ layerId: string }>;
    settings?: { format?: string };
    filename?: string;
  } | undefined;
  check(pdfCapture?.targets?.map((target) => target.layerId).join(",") === `${fixture.frameA},${fixture.frameB}`, "PDF targets were not captured in page order.");
  check(pdfCapture.settings?.format === "pdf" && pdfCapture.filename === `${fixture.documentName}.pdf`, "The PDF format, page filename, or extension was not captured.");
  check(pdfCapture.revisionId === saveResponse.revisionId, "The PDF export did not retain its saved revision.");
  const pdfPaper = await waitForSuccessfulOperation(`${fixture.documentName}.pdf`);
  clickButton(pdfPaper, "Download");
  await waitFor(() => window.__uc11Artifacts.length >= 3, "the successful PDF artifact response");

  check(window.__uc11Downloads.length === 3, "Not every successful artifact response reached the browser download adapter.");
  check(window.__uc11Artifacts.every((artifact) => artifact.byteLength > 0), "A downloaded export contained no bytes.");
  check(window.__uc11Artifacts.map((artifact) => artifact.contentType).join(",") === "image/png,image/svg+xml,application/pdf", "The browser received unexpected artifact media types.");
  check(
    window.__uc11Downloads.map(({ filename, mimeType }) => `${filename}:${mimeType}`).join(",") ===
      `Frame A.png:image/png,Two frames.svg:image/svg+xml,${fixture.documentName}.pdf:application/pdf`,
    "The browser download adapter did not preserve each captured filename and media type.",
  );

  report.dataset.status = "passed";
  report.textContent = JSON.stringify({
    requests: window.__uc11Requests,
    artifacts: window.__uc11Artifacts,
    downloads: window.__uc11Downloads,
  });
}

void runUC11().catch((error: unknown) => {
  if (report !== null) {
    report.dataset.status = "failed";
    report.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  }
});
