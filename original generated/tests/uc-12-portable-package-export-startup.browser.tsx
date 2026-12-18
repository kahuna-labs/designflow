import React from "react";
import { createRoot } from "react-dom/client";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";
import type {
  AuthoredDocumentIdentity,
  AccountIdentity,
  SavedRevisionIdentity,
} from "../apps/web/src/models/design-primitives";
import { PackageImportAndExportControls } from "../apps/web/src/library/PackageImportAndExportControls";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";

interface Uc12Fixture {
  documentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  documentName: string;
  accountId: AccountIdentity;
}

interface CapturedDownload {
  filename: string;
  blob: Blob;
}

declare global {
  interface Window {
    __uc12Fixture: Uc12Fixture;
  }
}

const result = document.querySelector<HTMLPreElement>("#uc12-result");
const rootElement = document.querySelector<HTMLDivElement>("#root");
let capturedBlob: Blob | null = null;
const capturedDownloads: CapturedDownload[] = [];

function finish(status: "passed" | "failed", value: unknown): void {
  if (result === null) {
    throw new Error("The UC-12 result element is missing.");
  }

  result.dataset.status = status;
  result.textContent = JSON.stringify(value);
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
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(`Timed out waiting for ${description}.`);
}

async function runPackageExport(): Promise<void> {
  if (rootElement === null) {
    throw new Error("The UC-12 React root is missing.");
  }

  const fixture = window.__uc12Fixture;
  const revisionResponse = await fetch(
    `/api/documents/${encodeURIComponent(fixture.documentId)}/revisions/${encodeURIComponent(fixture.revisionId)}`,
    { credentials: "include" },
  );
  if (!revisionResponse.ok) {
    throw new Error(`Saved revision retrieval returned HTTP ${revisionResponse.status}.`);
  }
  const savedRevision = (await revisionResponse.json()) as {
    documentId: AuthoredDocumentIdentity;
    name: string;
    revisionId: SavedRevisionIdentity;
    design: DesignCompositionSnapshot;
  };
  useDesignStore.getState().hydrateSavedDocument(savedRevision);

  // This authored page-name edit is test setup for UC-12's dirty-document branch;
  // save and package export then run through the real editor store and interfaces.
  const dirtyDesign = structuredClone(savedRevision.design);
  const firstPage = dirtyDesign.pages[0];
  if (firstPage === undefined) {
    throw new Error("The saved revision fixture has no page to edit.");
  }
  firstPage.name = "UC-12 saved before export";
  useDesignStore.getState().commitValidatedCommand(dirtyDesign);
  if (useDesignStore.getState().getOpenDesignDraftProjection()?.isDirty !== true) {
    throw new Error("The UC-12 dirty-document fixture did not become unsaved.");
  }

  const downloadUrl = "blob:uc12-package-download";
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: (blob: Blob) => {
      capturedBlob = blob;
      return downloadUrl;
    },
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: () => undefined,
  });
  Object.defineProperty(HTMLAnchorElement.prototype, "click", {
    configurable: true,
    value: function (this: HTMLAnchorElement): void {
      if (this.href === downloadUrl && this.download !== "") {
        capturedDownloads.push({ filename: this.download, blob: capturedBlob as Blob });
      }
    },
  });

  createRoot(rootElement).render(
    <PackageImportAndExportControls
      authenticatedAccountId={fixture.accountId}
      activeDocumentName={fixture.documentName}
      completeImportedDocument={async () => undefined}
    />,
  );

  await waitFor(
    () =>
      [...document.querySelectorAll("button")].some(
        (button) =>
          button.textContent?.trim() === "Export package" && !button.disabled,
      ),
    "the enabled package export control",
  );
  const exportButton = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Export package",
  );
  if (exportButton === undefined) {
    throw new Error("The package export control did not render.");
  }
  exportButton.click();

  await waitFor(
    () => capturedDownloads.length === 1,
    "the completed package download handoff after saving dirty content",
  );
  const dirtyDownload = capturedDownloads[0];
  if (dirtyDownload === undefined) {
    throw new Error("The package download handoff was not captured.");
  }
  if (dirtyDownload.blob.type !== "application/zip") {
    throw new Error(`The download has unexpected media type ${dirtyDownload.blob.type}.`);
  }

  await waitFor(
    () =>
      [...document.querySelectorAll("button")].some(
        (button) => button.textContent?.trim() === "Export package" && !button.disabled,
      ),
    "the package control to release its first in-flight export guard",
  );
  const cleanExportButton = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Export package",
  );
  if (cleanExportButton === undefined) {
    throw new Error("The package export control did not remain available.");
  }
  cleanExportButton.click();
  await waitFor(
    () => capturedDownloads.length === 2,
    "the clean saved-revision package download",
  );

  const cleanDownload = capturedDownloads[1];
  if (cleanDownload === undefined || cleanDownload.blob.type !== "application/zip") {
    throw new Error("The clean package export did not return an application/zip download.");
  }
  const bytes = new Uint8Array(await dirtyDownload.blob.arrayBuffer());
  const savedDraft = useDesignStore.getState().getOpenDesignDraftProjection();
  if (savedDraft === null || savedDraft.isDirty) {
    throw new Error("The package export did not reconcile the saved draft.");
  }
  if (savedDraft.currentDesign.pages[0]?.name !== "UC-12 saved before export") {
    throw new Error("The package export changed or lost the committed edit.");
  }

  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  finish("passed", {
    documentId: savedDraft.documentId,
    revisionId: savedDraft.acknowledgedRevisionId,
    filename: dirtyDownload.filename,
    mediaType: dirtyDownload.blob.type,
    cleanDownloadFilename: cleanDownload.filename,
    cleanDownloadMediaType: cleanDownload.blob.type,
    downloadCount: capturedDownloads.length,
    packageBase64: btoa(binary),
    savedPageName: savedDraft.currentDesign.pages[0]?.name,
  });
}

void runPackageExport().catch((error: unknown) => {
  finish("failed", error instanceof Error ? error.message : String(error));
});
