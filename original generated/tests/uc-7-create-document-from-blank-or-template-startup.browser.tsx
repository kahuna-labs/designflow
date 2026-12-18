import React from "react";
import { createRoot } from "react-dom/client";

import { App } from "../apps/web/src/App";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import type { AuthoredDocumentIdentity } from "../apps/web/src/models/design-primitives";
import type { PersonalTemplateIdentity } from "../apps/web/src/models/design-domain";

interface UC7Fixture {
  ownerTemplateId: PersonalTemplateIdentity;
  ownerTemplateName: string;
  sourceDocumentId: AuthoredDocumentIdentity;
  sourcePageId: string;
  privateTemplateName: string;
}

interface ObservedRequest {
  method: string;
  path: string;
  status?: number;
  body?: unknown;
}

declare global {
  interface Window {
    __uc7Fixture: UC7Fixture;
    __uc7Requests: ObservedRequest[];
    __uc7CurrentDocument: () => unknown;
  }
}

const report = document.querySelector<HTMLPreElement>("#uc7-result");

function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

async function waitFor(
  predicate: () => boolean,
  description: string,
): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

function exactButton(label: string, root: ParentNode = document): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  check(button !== undefined, `Missing button: ${label}`);
  return button;
}

function dialog(): HTMLElement {
  const active = document.querySelector<HTMLElement>('[role="dialog"]');
  check(active !== null, "The document creation dialog is not open.");
  return active;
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
  window.__uc7Requests = [];
  // This observer records the real browser requests and delegates them unchanged.
  window.fetch = async (input, init) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    let body: unknown;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body) as unknown;
      } catch {
        body = init.body;
      }
    }
    const request = {
      method: (init?.method ?? "GET").toUpperCase(),
      path: new URL(rawUrl, window.location.href).pathname,
      body,
    };
    const response = await browserFetch(input, init);
    window.__uc7Requests.push({ ...request, status: response.status });
    return response;
  };
}

function requestFor(
  method: string,
  path: string,
  afterIndex = -1,
): ObservedRequest | undefined {
  return window.__uc7Requests.find(
    (request, index) =>
      index >= afterIndex && request.method === method && request.path === path,
  );
}

function currentWorkspace(): string | undefined {
  return document
    .querySelector('[aria-label="Workspaces"] [aria-current="page"]')
    ?.textContent?.trim();
}

async function createThroughDialog(
  name: string,
  startingPoint: "blank" | "template",
): Promise<void> {
  exactButton("New document").click();
  await waitFor(
    () => document.querySelector('[role="dialog"]') !== null,
    "the document creation dialog",
  );
  const creationDialog = dialog();
  check(
    exactButton("Create document", creationDialog).disabled,
    "Document creation was enabled before a required name was supplied.",
  );
  const nameInput = [...creationDialog.querySelectorAll<HTMLInputElement>("input")]
    .find((input) => input.type === "text");
  check(nameInput !== undefined, "The document-name field is missing.");
  setInputValue(nameInput, name);

  if (startingPoint === "template") {
    const templateChoice = creationDialog.querySelector<HTMLInputElement>(
      'input[type="radio"][value="from-template"]',
    );
    check(templateChoice !== null, "The From template choice is missing.");
    templateChoice.click();
    await waitFor(
      () =>
        requestFor("GET", "/api/templates")?.status === 200 &&
        creationDialog.textContent?.includes(
          window.__uc7Fixture.ownerTemplateName,
        ) === true,
      "the authenticated owner's authorized template candidates",
    );
    check(
      creationDialog.textContent?.includes(window.__uc7Fixture.privateTemplateName) ===
        false,
      "A template owned by another account was disclosed in the creation dialog.",
    );
    const ownerTemplateChoice = creationDialog.querySelector<HTMLInputElement>(
      `input[type="radio"][value="${window.__uc7Fixture.ownerTemplateId}"]`,
    );
    check(ownerTemplateChoice !== null, "The authorized template cannot be selected.");
    ownerTemplateChoice.click();
  }

  exactButton("Create document", creationDialog).click();
}

async function runUC7(): Promise<void> {
  check(report !== null, "The UC-7 result marker is missing.");
  observeActualHttpRequests();
  window.__uc7CurrentDocument = () => {
    const draft = useDesignStore.getState().getOpenDesignDraftProjection();
    return draft === null
      ? null
      : {
          documentId: draft.documentId,
          name: draft.documentName,
          revisionId: draft.acknowledgedRevisionId,
          isDirty: draft.isDirty,
          design: draft.currentDesign,
        };
  };

  createRoot(document.querySelector("#root")!).render(React.createElement(App));
  await waitFor(
    () =>
      document.querySelector<HTMLButtonElement>('button[aria-label="Open Source document"]') !==
      null,
    "the signed-in owner's document library",
  );

  const blankStart = window.__uc7Requests.length;
  await createThroughDialog("Created blank", "blank");
  await waitFor(
    () => currentWorkspace() === "Design editor",
    "the blank document to open in CanvasEditor after library confirmation",
  );
  const blankPost = requestFor("POST", "/api/documents", blankStart);
  check(blankPost?.status === 201, "Blank creation did not complete through POST /api/documents.");
  check(
    typeof blankPost.body === "object" &&
      blankPost.body !== null &&
      (blankPost.body as Record<string, unknown>).kind === "blank" &&
      (blankPost.body as Record<string, unknown>).name === "Created blank",
    "The blank request did not carry the selected name and branch.",
  );
  const blankCollectionRead = requestFor("GET", "/api/documents", blankStart);
  check(
    blankCollectionRead?.status === 200 &&
      window.__uc7Requests.indexOf(blankCollectionRead) >
        window.__uc7Requests.indexOf(blankPost),
    "The created document was not confirmed in the authorized library after creation.",
  );
  const blankDraft = window.__uc7CurrentDocument() as {
    documentId: string;
    name: string;
    revisionId: string | null;
    isDirty: boolean;
    design: { pages: { name: string; pageId: string }[]; layers: Record<string, unknown> };
  } | null;
  check(blankDraft !== null, "The blank document was not installed in the editor draft.");
  check(blankDraft.name === "Created blank", "The installed blank document has the wrong name.");
  check(blankDraft.revisionId !== null, "The initial saved revision was not installed.");
  check(blankDraft.isDirty === false, "Installing a newly created document marked it unsaved.");
  check(
    blankDraft.design.pages.length === 1 &&
      blankDraft.design.pages[0]?.name === "Page 1" &&
      Object.keys(blankDraft.design.layers).length === 0,
    "Blank creation did not install exactly one empty Page 1.",
  );

  const workspaces = document.querySelector<HTMLElement>('[aria-label="Workspaces"]');
  check(workspaces !== null, "The application workspace navigation is missing.");
  exactButton("Documents", workspaces).click();
  await waitFor(
    () => currentWorkspace() === "Documents",
    "the Documents workspace after blank creation",
  );

  const templateStart = window.__uc7Requests.length;
  await createThroughDialog("Created from template", "template");
  await waitFor(
    () => currentWorkspace() === "Design editor",
    "the template-based document to open in CanvasEditor after library confirmation",
  );
  const templateQuery = requestFor("GET", "/api/templates", templateStart);
  check(templateQuery?.status === 200, "The template choice did not retrieve candidates.");
  const templatePost = requestFor("POST", "/api/documents", templateStart);
  check(templatePost?.status === 201, "Template-based creation did not complete successfully.");
  check(
    typeof templatePost.body === "object" &&
      templatePost.body !== null &&
      (templatePost.body as Record<string, unknown>).kind === "from-template" &&
      (templatePost.body as Record<string, unknown>).templateId ===
        window.__uc7Fixture.ownerTemplateId,
    "The selected authorized template identity was not sent to document creation.",
  );
  const templateDraft = window.__uc7CurrentDocument() as {
    documentId: string;
    name: string;
    revisionId: string | null;
    isDirty: boolean;
    design: { pages: { name: string; pageId: string }[] };
  } | null;
  check(templateDraft !== null, "The template-based document was not installed in the editor draft.");
  check(
    templateDraft.documentId !== window.__uc7Fixture.sourceDocumentId &&
      templateDraft.name === "Created from template" &&
      templateDraft.revisionId !== null &&
      templateDraft.isDirty === false,
    "Template creation did not install an independent acknowledged document.",
  );
  check(
    templateDraft.design.pages.length === 1 &&
      templateDraft.design.pages[0]?.name === "Template source page" &&
      templateDraft.design.pages[0]?.pageId !== window.__uc7Fixture.sourcePageId,
    "Template creation did not preserve the authored page while remapping its identity.",
  );

  report!.dataset.status = "passed";
  report!.textContent =
    "Blank and owner-template document creation, owner-scoped discovery, authorized API requests, library confirmation, and CanvasEditor opening passed.";
}

void runUC7().catch((error: unknown) => {
  if (report !== null) {
    report.dataset.status = "failed";
    report.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  }
});
