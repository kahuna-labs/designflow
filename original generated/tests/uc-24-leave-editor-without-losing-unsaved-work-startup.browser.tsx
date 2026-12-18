import React from "react";
import { createRoot } from "react-dom/client";

import { App } from "../apps/web/src/App";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import type { AuthoredDocumentIdentity } from "../apps/web/src/models/design-primitives";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";

const report = document.querySelector<HTMLPreElement>("#uc24-result");
interface UC24BrowserFixture {
  documentId: AuthoredDocumentIdentity;
  documentName: string;
  baseRevisionId: string;
}

interface ObservedRequest {
  method: string;
  url: string;
  status?: number;
  responseBody?: string;
  failure?: string;
}

declare global {
  interface Window {
    __uc24Fixture: UC24BrowserFixture;
    __uc24SavedRevision: string | null;
    __uc24Requests: ObservedRequest[];
  }
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function waitFor(
  predicate: () => boolean,
  description: string,
): Promise<void> {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

function exactButton(label: string, root: ParentNode = document): HTMLButtonElement {
  const match = [...root.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  check(match instanceof HTMLButtonElement, `Missing button: ${label}`);
  return match;
}

function workspaceButton(label: string): HTMLButtonElement {
  const navigation = document.querySelector('[aria-label="Workspaces"]');
  check(navigation !== null, "The workspace navigation is missing.");
  return exactButton(label, navigation);
}

function backToDocumentsButton(): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find(
    (candidate) =>
      candidate.textContent?.trim() === "Documents" &&
      candidate.closest('[aria-label="Workspaces"]') === null,
  );
  check(match instanceof HTMLButtonElement, "The editor Documents control is missing.");
  return match;
}

function activeDialog(): HTMLElement {
  const dialog = visibleDialog();
  check(dialog instanceof HTMLElement, "The unsaved changes dialog is missing.");
  return dialog;
}

function visibleDialog(): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((candidate) => {
      let ancestor: HTMLElement | null = candidate;
      while (ancestor !== null) {
        const style = window.getComputedStyle(ancestor);
        if (
          ancestor.getAttribute("aria-hidden") === "true" ||
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0
        ) {
          return false;
        }
        ancestor = ancestor.parentElement;
      }
      const bounds = candidate.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    }) ?? null
  );
}

function setUnsavedPageName(name: string): void {
  const currentDesign = useDesignStore.getState().currentDesign;
  check(currentDesign !== null, "The fixture document is no longer open.");
  // This test-only local command creates the named dirty starting condition after normal saved-document open; leave/navigation itself runs through the UI.
  const nextDesign = structuredClone(currentDesign);
  const page = nextDesign.pages[0];
  check(page !== undefined, "The fixture page is missing.");
  page.name = name;
  useDesignStore.setState({ currentDesign: nextDesign });
}

function currentPageName(design: DesignCompositionSnapshot | null): string | undefined {
  return design?.pages[0]?.name;
}

function observeActualHttpRequests(): void {
  const browserFetch = window.fetch.bind(window);
  window.__uc24Requests = [];
  // Observe requests while delegating to the browser's real fetch and Vite-to-Fastify proxy unchanged.
  window.fetch = async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const request = {
      method: (init?.method ?? "GET").toUpperCase(),
      url,
    } satisfies ObservedRequest;
    try {
      const response = await browserFetch(input, init);
      window.__uc24Requests.push({
        ...request,
        status: response.status,
        ...(response.ok ? {} : { responseBody: await response.clone().text() }),
      });
      return response;
    } catch (error: unknown) {
      window.__uc24Requests.push({
        ...request,
        failure: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  };
}

async function runUC24(): Promise<void> {
  check(report !== null, "The UC-24 result marker is missing.");
  const fixture = window.__uc24Fixture;
  check(fixture !== undefined, "The UC-24 saved-document fixture is missing.");
  window.__uc24SavedRevision = null;
  observeActualHttpRequests();

  createRoot(document.querySelector("#root")!).render(React.createElement(App));

  await waitFor(
    () =>
      [...document.querySelectorAll("button")].some(
        (candidate) =>
          candidate.getAttribute("aria-label") === `Open ${fixture.documentName}`,
      ),
    "the authenticated owner-scoped document collection",
  );
  const openDocumentButton = [...document.querySelectorAll("button")].find(
    (candidate) =>
      candidate.getAttribute("aria-label") === `Open ${fixture.documentName}`,
  );
  check(openDocumentButton instanceof HTMLButtonElement, "The saved document is not available to open.");
  openDocumentButton.click();

  await waitFor(
    () => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Design editor",
    "the authorized saved document to open in CanvasEditor",
  );
  await waitFor(
    () => useDesignStore.getState().documentId === fixture.documentId,
    "the selected saved document to install in the draft",
  );
  const loadedDraft = useDesignStore.getState().getOpenDesignDraftProjection();
  check(loadedDraft?.acknowledgedRevisionId === fixture.baseRevisionId, "The saved revision fixture did not install.");
  check(currentPageName(loadedDraft?.currentDesign ?? null) === "Page 1", "The blank saved document fixture is unexpected.");

  const initialContinuity = structuredClone(
    useEditorUiStore.getState().continuity,
  );
  setUnsavedPageName("Unsaved page");
  const shellDocuments = workspaceButton("Documents");

  shellDocuments.click();
  await waitFor(
    () => visibleDialog()?.textContent?.includes("Save your committed design edits") === true,
    "the shell unsaved changes confirmation",
  );
  const shellDialog = activeDialog();
  check(shellDialog.textContent?.includes("Save") === true, "The shell dialog omits Save.");
  check(shellDialog.textContent?.includes("Discard") === true, "The shell dialog omits Discard.");
  check(shellDialog.textContent?.includes("Cancel") === true, "The shell dialog omits Cancel.");
  exactButton("Cancel", shellDialog).click();

  await waitFor(() => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Design editor", "Cancel to retain the editor workspace");
  check(useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty === true, "Cancel changed the unsaved design.");
  check(currentPageName(useDesignStore.getState().currentDesign) === "Unsaved page", "Cancel replaced the current design.");
  check(
    JSON.stringify(useEditorUiStore.getState().continuity) ===
      JSON.stringify(initialContinuity),
    "Cancel changed page, selection, or view context.",
  );

  workspaceButton("Documents").click();
  await waitFor(() => visibleDialog()?.textContent?.includes("Save your committed design edits") === true, "the shell dialog for Discard");
  exactButton("Discard", activeDialog()).click();
  await waitFor(
    () => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Documents",
    "Discard to return to Documents",
  );
  check(useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty === false, "Discard did not restore the acknowledged design.");
  check(currentPageName(useDesignStore.getState().currentDesign) === "Page 1", "Discard did not restore the saved page.");

  workspaceButton("Design editor").click();
  await waitFor(() => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Design editor", "the clean editor workspace");
  workspaceButton("Documents").click();
  await waitFor(
    () => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Documents",
    "direct clean navigation to Documents",
  );
  await waitFor(() => visibleDialog() === null, "the clean-navigation dialog to remain closed");

  workspaceButton("Design editor").click();
  await waitFor(() => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Design editor", "the editor before Save");
  setUnsavedPageName("Saved through UC-24");
  workspaceButton("Documents").click();
  await waitFor(() => visibleDialog()?.textContent?.includes("Save your committed design edits") === true, "the shell dialog for Save");
  exactButton("Save", activeDialog()).click();

  await waitFor(
    () => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Documents",
    "a successful save to return to Documents",
  );
  const savedDraft = useDesignStore.getState().getOpenDesignDraftProjection();
  check(savedDraft?.acknowledgedRevisionId !== fixture.baseRevisionId, "Save did not reconcile a newly returned revision.");
  check(savedDraft?.isDirty === false, "Save returned to Documents before the captured design was reconciled.");
  check(currentPageName(savedDraft.currentDesign) === "Saved through UC-24", "Save did not retain the captured design.");
  window.__uc24SavedRevision = savedDraft.acknowledgedRevisionId;

  workspaceButton("Design editor").click();
  await waitFor(() => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Design editor", "the editor before using its Documents control");
  setUnsavedPageName("Unsaved before canvas Back");
  const canvasContinuity = structuredClone(useEditorUiStore.getState().continuity);
  backToDocumentsButton().click();
  await waitFor(
    () => visibleDialog()?.textContent?.includes("The current design has unsaved edits") === true,
    "the Canvas Documents unsaved changes confirmation",
  );
  exactButton("Cancel", activeDialog()).click();
  await waitFor(() => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Design editor", "Cancel from the Canvas dialog");
  check(useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty === true, "Canvas Cancel changed the unsaved design.");
  check(
    JSON.stringify(useEditorUiStore.getState().continuity) ===
      JSON.stringify(canvasContinuity),
    "Canvas Cancel changed the editing context.",
  );

  backToDocumentsButton().click();
  await waitFor(() => visibleDialog()?.textContent?.includes("The current design has unsaved edits") === true, "the Canvas dialog for Discard");
  exactButton("Discard", activeDialog()).click();
  await waitFor(
    () => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Documents",
    "Canvas Discard to return to Documents",
  );
  check(useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty === false, "Canvas Discard did not restore the acknowledged design.");

  workspaceButton("Design editor").click();
  await waitFor(() => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Design editor", "the clean editor before direct Canvas navigation");
  backToDocumentsButton().click();
  await waitFor(
    () => document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')?.textContent?.trim() === "Documents",
    "direct clean navigation through the Canvas Documents control",
  );
  await waitFor(() => visibleDialog() === null, "the clean Canvas-navigation dialog to remain closed");

  report!.dataset.status = "passed";
  report!.textContent = "UC-24 save, discard, cancel, clean leave, and editor context checks passed.";
}

void runUC24().catch((error: unknown) => {
  if (report !== null) {
    const resources = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.includes("/api/"));
    report.dataset.status = "failed";
    report.textContent = `${error instanceof Error ? error.stack ?? error.message : String(error)}\nVisible app text: ${document.body.innerText.slice(-2500)}\nAPI resources: ${JSON.stringify(resources)}\nObserved HTTP: ${JSON.stringify(window.__uc24Requests)}`;
  }
});
