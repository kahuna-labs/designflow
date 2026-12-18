// Browser entry for UC-14. The document and image source are read through the
// same interfaces used by the editor before CanvasEditingController is mounted.

import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import { ImageAssetInterface } from "../apps/web/src/data/api/image-asset-interface";
import { SavedDesignRevisionInterface } from "../apps/web/src/data/api/saved-design-revision-interface";
import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import { bundledTextFontsReady } from "../packages/design-core/text/shared-text-layout-rules";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
  ImageSourceIdentity,
} from "../apps/web/src/models/design-primitives";

declare global {
  interface Window {
    __uc14CheckOtherAccount(): Promise<void>;
    __uc14CheckUnauthenticated(): Promise<void>;
  }
}

const result = document.querySelector<HTMLPreElement>("#uc14-result");

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function required<T>(value: T | null, field: string): T {
  if (value === null) throw new Error(`The UC-14 fixture is missing ${field}.`);
  return value;
}

function report(status: string, message: string): void {
  if (result === null) throw new Error("The UC-14 result marker is missing.");
  result.dataset.status = status;
  result.textContent = message;
}

function waitFor(
  condition: () => boolean,
  description: string,
  timeoutMs = 8_000,
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = (): void => {
      if (condition()) {
        resolve();
        return;
      }
      if (performance.now() >= deadline) {
        reject(new Error(`Timed out waiting for ${description}.`));
        return;
      }
      requestAnimationFrame(poll);
    };
    poll();
  });
}

const params = new URLSearchParams(window.location.search);
const documentId = required(
  params.get("documentId") as AuthoredDocumentIdentity | null,
  "documentId",
);
const inspectedRevisionId = required(
  params.get("inspectedRevisionId") as SavedRevisionIdentity | null,
  "inspectedRevisionId",
);
const latestRevisionId = required(
  params.get("latestRevisionId") as SavedRevisionIdentity | null,
  "latestRevisionId",
);
const sourceId = required(
  params.get("sourceId") as ImageSourceIdentity | null,
  "sourceId",
);
const expectedDigest = required(params.get("expectedDigest"), "expectedDigest");
const pageId = required(params.get("pageId"), "pageId");
const frameId = required(
  params.get("frameId") as AuthoredDesignLayerIdentity | null,
  "frameId",
);
const childId = required(
  params.get("childId") as AuthoredDesignLayerIdentity | null,
  "childId",
);
const definitionId = required(params.get("definitionId"), "definitionId");
const definitionRootId = required(
  params.get("definitionRootId") as AuthoredDesignLayerIdentity | null,
  "definitionRootId",
);
const componentDescendantId = required(
  params.get("componentDescendantId") as AuthoredDesignLayerIdentity | null,
  "componentDescendantId",
);
const instanceId = required(
  params.get("instanceId") as AuthoredDesignLayerIdentity | null,
  "instanceId",
);
const interactionId = required(params.get("interactionId"), "interactionId");

const savedRevisionInterface = new SavedDesignRevisionInterface();
const imageAssetInterface = new ImageAssetInterface();

async function runOwnerFlow(): Promise<void> {
  await bundledTextFontsReady;

  const current = await savedRevisionInterface.readCurrentSavedDocument(documentId);
  check(current.revisionId === latestRevisionId, "The latest saved revision identity was not returned.");
  check(current.design.pages[0]?.name === "Latest saved page", "The latest authored page state was not returned.");

  await savedRevisionInterface.readSelectedDocument(documentId, {
    kind: "open",
    documentId,
    attemptId: crypto.randomUUID(),
  });
  const reloadIntent = savedRevisionInterface.retainReloadIntent(
    documentId,
    inspectedRevisionId,
  );
  const inspectedRevision = await savedRevisionInterface.readSavedRevision(
    documentId,
    inspectedRevisionId,
    reloadIntent,
  );
  check(inspectedRevision.revisionId === inspectedRevisionId, "The requested immutable revision was not returned.");
  check(inspectedRevision.design.pages[0]?.name === "Page 1", "The requested revision did not retain its authored page state.");
  check(
    inspectedRevision.design.imageSourceIds.includes(sourceId),
    "The authored saved state omitted its image source identity.",
  );
  const resolvedChild = inspectedRevision.design.layers[childId];
  check(
    resolvedChild?.parentLayerId === frameId &&
      resolvedChild.siblingOrder === 0 &&
      resolvedChild.kind === "rectangle" &&
      resolvedChild.size.width === 360 &&
      resolvedChild.appearance.fill?.kind === "solid",
    "The saved state did not retain authored hierarchy, geometry, and appearance.",
  );
  check(
    inspectedRevision.design.layers[frameId]?.kind === "frame" &&
      inspectedRevision.design.layers[frameId].layout.kind === "auto",
    "The saved state did not retain responsive layout configuration.",
  );
  check(
    inspectedRevision.design.componentDefinitions[definitionId]?.rootLayerId === definitionRootId &&
      inspectedRevision.design.layers[componentDescendantId]?.logicalDescendantId !== undefined,
    "The saved state did not retain component definition relationships.",
  );
  const componentInstance = inspectedRevision.design.layers[instanceId];
  check(
    componentInstance?.kind === "component-instance" &&
      componentInstance.component.kind === "definition" &&
      componentInstance.component.definitionId === definitionId &&
      componentInstance.overrides[0]?.property === "solid-fill",
    "The saved state did not retain the component instance and its override.",
  );
  check(
    inspectedRevision.design.prototype.startFrameId === frameId &&
      inspectedRevision.design.prototype.interactions[interactionId]?.sourceLayerId === childId,
    "The saved state did not retain prototype links.",
  );
  check(
    useDesignStore.getState().acknowledgedRevisionId === inspectedRevisionId,
    "The verified revision was not installed as the editor baseline.",
  );

  const metadata = await imageAssetInterface.readSourceMetadata(sourceId);
  check(metadata.sourceId === sourceId, "Source metadata returned a different source identity.");
  check(metadata.sha256 === expectedDigest, "Source metadata did not return the stored SHA-256 digest.");
  check(metadata.width === 1 && metadata.height === 1, "Source dimensions did not match stored metadata.");

  const design = inspectedRevision.design;
  check(design.layers[childId] !== undefined, "The selected layer is missing from the saved revision.");
  check(
    useEditorUiStore.getState().setEditorContext(
      {
        activePageId: pageId as AuthoredDesignPageIdentity,
        selection: [],
        view: { center: { x: 120, y: 160 }, zoomPercent: 100 },
      },
      design,
    ),
    "The editor context rejected the saved page fixture.",
  );

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter([
    {
      path: "/",
      element: React.createElement(CanvasEditingController, {
        onPresent: () => undefined,
      }),
    },
  ]);
  createRoot(document.querySelector("#root")!).render(
    React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(RouterProvider, { router }),
    ),
  );

  await waitFor(
    () => document.querySelector(`[data-layer-id="${childId}"]`) !== null,
    "the saved child layer in the canvas",
  );
  const child = document.querySelector<SVGGElement>(`[data-layer-id="${childId}"]`);
  check(child !== null, "The canvas did not render the target layer.");
  child.dispatchEvent(
    new MouseEvent("click", { bubbles: true, view: window, clientX: 200, clientY: 200 }),
  );

  await waitFor(
    () => {
      const selected = useEditorUiStore.getState().continuity.selection?.[0];
      return (
        selected?.kind === "authored-layer" &&
        selected.layerId === childId &&
        document.querySelector('[data-testid="resolved-geometry"]') !== null
      );
    },
    "canvas selection to appear in DesignInspector",
  );

  const resolvedText = document.querySelector('[data-testid="resolved-geometry"]')?.textContent ?? "";
  check(resolvedText.includes("Width 240"), `DesignInspector did not expose effective fill width: ${resolvedText}`);
  const authoredWidth = document.querySelector<HTMLInputElement>('input[aria-label="Width"]');
  check(authoredWidth?.value === "360", "The read-only resolved projection replaced the authored width control.");

  window.__uc14CheckOtherAccount = async (): Promise<void> => {
    try {
      const otherReader = new SavedDesignRevisionInterface();
      const otherIntent = otherReader.retainReloadIntent(documentId, inspectedRevisionId);
      let revisionDenied = false;
      try {
        await otherReader.readSavedRevision(documentId, inspectedRevisionId, otherIntent);
      } catch (error: unknown) {
        revisionDenied =
          typeof error === "object" && error !== null &&
          "status" in error && error.status === 404;
      }
      check(revisionDenied, "A different authenticated account read the saved revision.");

      let metadataDenied = false;
      try {
        await imageAssetInterface.readSourceMetadata(sourceId);
      } catch (error: unknown) {
        metadataDenied =
          typeof error === "object" && error !== null &&
          "status" in error && error.status === 404;
      }
      check(metadataDenied, "A different authenticated account read source metadata.");
      check(
        useDesignStore.getState().acknowledgedRevisionId === inspectedRevisionId,
        "A denied read changed the editor's acknowledged revision.",
      );
      report("other-passed", "The non-owner was denied both protected reads.");
    } catch (error: unknown) {
      report("failed", error instanceof Error ? error.stack ?? error.message : String(error));
    }
  };

  window.__uc14CheckUnauthenticated = async (): Promise<void> => {
    try {
      let authenticationDenied = false;
      try {
        await imageAssetInterface.readSourceMetadata(sourceId);
      } catch (error: unknown) {
        authenticationDenied =
          typeof error === "object" && error !== null &&
          "status" in error && error.status === 401;
      }
      check(authenticationDenied, "A request without session evidence read source metadata.");
      report("unauthenticated-passed", "The session guard denied the request without credentials.");
    } catch (error: unknown) {
      report("failed", error instanceof Error ? error.stack ?? error.message : String(error));
    }
  };

  report(
    "owner-passed",
    `Owner reads passed; effective width ${resolvedText}; source digest ${metadata.sha256}.`,
  );
}

void runOwnerFlow().catch((error: unknown) => {
  const details =
    typeof error === "object" && error !== null
      ? JSON.stringify({
          status: "status" in error ? error.status : undefined,
          code: "code" in error ? error.code : undefined,
          body: "body" in error ? error.body : undefined,
        })
      : String(error);
  report(
    "failed",
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n${details}`,
  );
});
