import React from "react";
import { createRoot } from "react-dom/client";

import { App } from "../apps/web/src/App";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import type { AuthoredDocumentIdentity } from "../apps/web/src/models/design-primitives";

const report = document.querySelector<HTMLPreElement>("#uc4-result");

interface UC4BrowserFixture {
  oldestDocumentId: AuthoredDocumentIdentity;
  oldestDocumentName: string;
  newestDocumentId: AuthoredDocumentIdentity;
  newestDocumentName: string;
  newestModifiedAt: string;
}

interface ObservedRequest {
  method: string;
  path: string;
  status?: number;
  failure?: string;
}

declare global {
  interface Window {
    __uc4Fixture: UC4BrowserFixture;
    __uc4Requests: ObservedRequest[];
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
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

function visibleOpenNames(): string[] {
  return [...document.querySelectorAll<HTMLButtonElement>('button[aria-label^="Open "]')]
    .map((button) => button.getAttribute("aria-label")?.slice("Open ".length) ?? "");
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  check(setter !== undefined, "The browser input value setter is unavailable.");
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function observeActualHttpRequests(): void {
  const browserFetch = window.fetch.bind(window);
  window.__uc4Requests = [];
  // Observe actual requests while delegating to the browser fetch and Vite proxy unchanged.
  window.fetch = async (input, init) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const request = {
      method: (init?.method ?? "GET").toUpperCase(),
      path: new URL(rawUrl, window.location.href).pathname,
    } satisfies ObservedRequest;
    try {
      const response = await browserFetch(input, init);
      window.__uc4Requests.push({ ...request, status: response.status });
      return response;
    } catch (error: unknown) {
      window.__uc4Requests.push({
        ...request,
        failure: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  };
}

async function runUC4(): Promise<void> {
  check(report !== null, "The UC-4 result marker is missing.");
  const fixture = window.__uc4Fixture;
  check(fixture !== undefined, "The saved-document browser fixture is missing.");
  observeActualHttpRequests();

  createRoot(document.querySelector("#root")!).render(React.createElement(App));

  await waitFor(
    () => visibleOpenNames().length === 2,
    "the authenticated owner's personal document collection",
  );
  check(
    visibleOpenNames().join("|") ===
      `${fixture.newestDocumentName}|${fixture.oldestDocumentName}`,
    "The library did not show only the authenticated owner's documents in newest-first order.",
  );
  const collectionArticles = [...document.querySelectorAll<HTMLElement>("article")];
  check(collectionArticles.length === 2, "The library rendered an unexpected number of document cards.");
  for (const article of collectionArticles) {
    check(article.textContent?.includes("Modified") === true, "A document card omitted its last-modification time.");
    check(article.textContent?.includes("1 page") === true, "A document card omitted its page count.");
  }
  const newestCard = document
    .querySelector<HTMLButtonElement>(`button[aria-label="Open ${fixture.newestDocumentName}"]`)
    ?.closest("article");
  check(newestCard !== null && newestCard !== undefined, "The newest document card is missing.");
  check(
    newestCard.textContent?.includes(new Date(fixture.newestModifiedAt).toLocaleString()) === true,
    "The document card did not show its actual last-modification time.",
  );
  const gridButton = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === "Grid",
  );
  check(gridButton?.getAttribute("aria-pressed") === "true", "The initial grid view was not selected.");
  const gridCardDisplay = window.getComputedStyle(newestCard).display;
  check(gridCardDisplay !== "flex", "The initial grid view rendered document rows as a list.");

  const collectionRequestCount = window.__uc4Requests.filter(
    (request) => request.path === "/api/documents" && request.method === "GET",
  ).length;
  check(collectionRequestCount === 1, "The initial owner-scoped collection was not requested exactly once.");

  const search = document.querySelector<HTMLInputElement>('input[placeholder="Search documents"]');
  check(search !== null, "The document search control is missing.");
  setInputValue(search, "  FIRST  ");
  await waitFor(
    () => visibleOpenNames().join("|") === fixture.oldestDocumentName,
    "case-insensitive trimmed search within the authorized collection",
  );
  setInputValue(search, "");
  await waitFor(() => visibleOpenNames().length === 2, "the unfiltered owner collection");

  const sort = document.querySelector<HTMLSelectElement>('select[aria-label="Sort documents"]');
  check(sort !== null, "The modification sort control is missing.");
  const selectSetter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    "value",
  )?.set;
  check(selectSetter !== undefined, "The browser select value setter is unavailable.");
  selectSetter.call(sort, "modified-asc");
  sort.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(
    () => visibleOpenNames().join("|") === `${fixture.oldestDocumentName}|${fixture.newestDocumentName}`,
    "oldest-first modification sorting",
  );

  const listButton = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === "List",
  );
  check(listButton !== undefined, "The list view control is missing.");
  listButton.click();
  await waitFor(
    () => listButton.getAttribute("aria-pressed") === "true",
    "list presentation selection",
  );
  const currentNewestCard = document
    .querySelector<HTMLButtonElement>(`button[aria-label="Open ${fixture.newestDocumentName}"]`)
    ?.closest("article");
  check(currentNewestCard !== null && currentNewestCard !== undefined, "The newest list row is missing.");
  const listCardDisplay = window.getComputedStyle(currentNewestCard).display;
  check(
    listCardDisplay === "flex",
    `Selecting list view did not render the collection as a list (card display: ${listCardDisplay}).`,
  );
  gridButton!.click();
  await waitFor(
    () => gridButton!.getAttribute("aria-pressed") === "true",
    "grid presentation selection",
  );
  const restoredNewestCard = document
    .querySelector<HTMLButtonElement>(`button[aria-label="Open ${fixture.newestDocumentName}"]`)
    ?.closest("article");
  check(restoredNewestCard !== null && restoredNewestCard !== undefined, "The newest grid card is missing.");
  check(
    window.getComputedStyle(restoredNewestCard).display === gridCardDisplay,
    "Selecting grid view did not restore the grid card layout.",
  );
  check(
    window.__uc4Requests.filter((request) => request.path === "/api/documents").length === collectionRequestCount,
    "Search, sorting, or view selection issued another collection request.",
  );

  const openButton = document.querySelector<HTMLButtonElement>(
    `button[aria-label="Open ${fixture.newestDocumentName}"]`,
  );
  check(openButton !== null, "The selected owner document cannot be opened.");
  openButton.click();

  await waitFor(
    () =>
      document.querySelector('[aria-label="Workspaces"] [aria-current="page"]')
        ?.textContent?.trim() === "Design editor",
    "the authorized saved document to open in CanvasEditor",
  );
  await waitFor(
    () => useDesignStore.getState().documentId === fixture.newestDocumentId,
    "the selected saved document to install in the editor draft",
  );

  const draft = useDesignStore.getState().getOpenDesignDraftProjection();
  check(draft?.documentId === fixture.newestDocumentId, "The wrong saved document was installed.");
  check(draft.acknowledgedRevisionId !== null, "The saved revision identity was not installed.");
  check(draft.isDirty === false, "Opening a saved document marked the draft dirty.");
  check(draft.currentDesign.pages.length === 1, "The complete saved design state was not installed.");
  check(
    window.__uc4Requests.some(
      (request) =>
        request.method === "GET" &&
        request.path === `/api/documents/${fixture.newestDocumentId}` &&
        request.status === 200,
    ),
    "Opening did not read the selected document through its saved-design endpoint.",
  );

  report!.dataset.status = "passed";
  report!.textContent = "Owner-scoped browse, local search/sort/list view, and authorized saved-document open passed.";
}

void runUC4().catch((error: unknown) => {
  if (report !== null) {
    report.dataset.status = "failed";
    report.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  }
});
