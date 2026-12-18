import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { projectComponentAssets } from "../apps/web/src/editor/components/ComponentAssetsPanel";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  SavedRevisionIdentity,
} from "../apps/web/src/models/design-primitives";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";

const report = document.querySelector<HTMLPreElement>("#uc8-result");
const frameId = "frame-uc8" as AuthoredDesignLayerIdentity;
const childId = "child-uc8" as AuthoredDesignLayerIdentity;
const pageId = "page-uc8" as AuthoredDesignPageIdentity;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function installFixture(): void {
  const design: DesignCompositionSnapshot = {
    pages: [{ pageId, name: "Page 1", guides: [] }],
    layers: {
      [frameId]: {
        kind: "frame",
        layerId: frameId,
        pageId,
        parentLayerId: null,
        siblingOrder: 0,
        name: "Card",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 40, y: 30, rotationDegrees: 0 },
        size: { width: 180, height: 96 },
        background: {
          kind: "solid",
          enabled: true,
          color: { red: 1, green: 1, blue: 1, alpha: 1 },
        },
        stroke: null,
        shadow: null,
        cornerRadius: 8,
        clipContent: false,
        layout: { kind: "free" },
      },
      [childId]: {
        kind: "rectangle",
        layerId: childId,
        pageId,
        parentLayerId: frameId,
        siblingOrder: 0,
        name: "Accent",
        visible: true,
        locked: false,
        opacityPercent: 100,
        transform: { x: 12, y: 12, rotationDegrees: 0 },
        size: { width: 30, height: 20 },
        appearance: {
          fill: {
            kind: "solid",
            enabled: true,
            color: { red: 0.2, green: 0.4, blue: 0.7, alpha: 1 },
          },
          stroke: null,
          shadow: null,
          cornerRadius: 2,
        },
      },
    },
    imageSourceIds: [],
    componentDefinitions: {},
    variantFamilies: {},
    prototype: { startFrameId: null, interactions: {} },
  };

  // This fixture supplies an isolated unsaved browser draft for UC-8 only. The UI, processor, authored store actions, history, and component-assets rendering are the application implementations.
  useDesignStore.setState({
    documentId: "document-uc8" as AuthoredDocumentIdentity,
    documentName: "UC-8 fixture",
    acknowledgedRevisionId: "revision-uc8" as SavedRevisionIdentity,
    acknowledgedDesign: structuredClone(design),
    currentDesign: design,
  });

  const contextInstalled = useEditorUiStore.getState().setEditorContext(
    {
      activePageId: pageId,
      selection: [{ kind: "authored-layer", layerId: frameId }],
      view: { center: { x: 130, y: 78 }, zoomPercent: 100 },
    },
    design,
  );
  check(contextInstalled, "The UC-8 frame fixture must be selectable.");

  // The fixture injection above is test-only setup, so it is cleared out of authored history before the user flow begins.
  useDesignStore.temporal.getState().clear();
}

function button(label: string): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  check(match instanceof HTMLButtonElement, `Missing button: ${label}`);
  return match;
}

function input(labelText: string): HTMLInputElement {
  const label = [...document.querySelectorAll("label")].find((candidate) =>
    candidate.textContent?.trim().startsWith(labelText),
  );
  check(label !== undefined, `Missing input label: ${labelText}`);
  const targetId = label.htmlFor || label.getAttribute("for");
  const target = targetId === null ? null : document.getElementById(targetId);
  check(target instanceof HTMLInputElement, `Missing input: ${labelText}`);
  return target;
}

function fill(field: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  check(setter !== undefined, "The browser input setter is unavailable.");
  setter.call(field, value);
  field.dispatchEvent(new InputEvent("input", { bubbles: true, data: value }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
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

async function runUC8(): Promise<void> {
  check(report !== null, "The UC-8 result marker is missing.");
  installFixture();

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
    () =>
      [...document.querySelectorAll("button")].some(
        (candidate) => candidate.textContent?.trim() === "Create component",
      ),
    "the create-component action for the selected unlocked frame",
  );
  button("Create component").click();
  await waitFor(
    () =>
      [...document.querySelectorAll("label")].some((candidate) =>
        candidate.textContent?.trim().startsWith("Component name"),
      ),
    "the component-name form",
  );
  const componentName = input("Component name");
  fill(componentName, "Card Component");
  check(componentName.value === "Card Component", "The component name draft did not update.");
  button("Create").click();

  await waitFor(
    () =>
      useDesignStore.getState().currentDesign?.layers[frameId]?.kind ===
      "component-definition",
    "the named component definition to enter the open draft",
  );
  const convertedDesign = useDesignStore.getState().currentDesign!;
  const sourceDefinition = convertedDesign.layers[frameId];
  check(sourceDefinition.name === "Card Component", "The component name was not retained.");
  const sourceChild = convertedDesign.layers[childId];
  check(
    typeof sourceChild.logicalDescendantId === "string",
    "The component descendant did not receive a stable correspondence identity.",
  );

  await waitFor(
    () =>
      [...document.querySelectorAll("label")].some((candidate) =>
        candidate.textContent?.trim().startsWith("Variant family name"),
      ),
    "the variant-family form",
  );
  const familyName = input("Variant family name");
  fill(familyName, "Button");
  button("Create variant family").click();
  await waitFor(
    () => Object.keys(useDesignStore.getState().currentDesign!.variantFamilies).length === 1,
    "the family creation command to update the open draft",
  );

  button("Duplicate variant member").click();
  await waitFor(
    () =>
      Object.values(useDesignStore.getState().currentDesign!.variantFamilies)[0] !==
        undefined &&
      Object.keys(
        Object.values(useDesignStore.getState().currentDesign!.variantFamilies)[0]!
          .memberValues,
      ).length === 2,
    "the family-member duplication command to update the open draft",
  );

  const finalDesign = useDesignStore.getState().currentDesign!;
  const family = Object.values(finalDesign.variantFamilies)[0]!;
  const memberIds = Object.keys(family.memberValues);
  const copiedMemberId = memberIds.find(
    (memberId) => memberId !== family.defaultMemberId,
  );
  check(copiedMemberId !== undefined, "The copied variant member is missing.");
  check(
    family.memberValues[family.defaultMemberId] === "Default" &&
      family.memberValues[copiedMemberId] === "Variant 2",
    "The family must retain its Default member and add Variant 2.",
  );
  const copiedDefinitionId = family.definitionIdsByMemberId[copiedMemberId];
  const copiedDefinition = finalDesign.componentDefinitions[copiedDefinitionId];
  check(copiedDefinition !== undefined, "The copied member definition is missing.");
  const copiedRoot = finalDesign.layers[copiedDefinition.rootLayerId];
  check(
    copiedRoot.kind === "component-definition" &&
      copiedRoot.parentLayerId === null &&
      copiedRoot.pageId === pageId &&
      copiedRoot.layerId !== frameId,
    "The copied member must be an independent page-root definition on the same page.",
  );
  const copiedChild = Object.values(finalDesign.layers).find(
    (layer) =>
      layer.layerId !== childId &&
      layer.logicalDescendantId === sourceChild.logicalDescendantId,
  );
  check(
    copiedChild !== undefined &&
      copiedChild.parentLayerId === copiedRoot.layerId &&
      copiedChild.layerId !== childId,
    "The copied subtree must have new authored identities and preserve descendant correspondence.",
  );
  check(
    useDesignStore.getState().getOpenDesignDraftProjection()!.isDirty,
    "Component edits must remain in the open unsaved design.",
  );
  check(!button("Save").disabled, "The existing document-save action must remain available for these edits.");
  check(
    useDesignStore.temporal.getState().pastStates.length === 3,
    `Definition conversion, family creation, and duplication must each add one history operation (found ${useDesignStore.temporal.getState().pastStates.length}).`,
  );
  const componentAssets = projectComponentAssets(finalDesign).filter(
    (asset) => asset.kind === "variant-family",
  );
  check(
    componentAssets.length === 1 &&
      componentAssets[0].members.length === 2 &&
      componentAssets[0].members.some((member) => member.value === "Variant 2"),
    "ComponentAssetsPanel must project the created family and duplicated value.",
  );

  button("Components").click();
  const variantFamilyButtons = (): HTMLButtonElement[] =>
    [...document.querySelectorAll("button")].filter(
      (asset) =>
        asset.textContent?.includes("Button") &&
        asset.textContent.includes("Variants"),
    );
  await waitFor(
    () => variantFamilyButtons().length === 1,
    "the family asset to appear in the component-assets view",
  );
  const familyAsset = variantFamilyButtons()[0];
  check(familyAsset !== undefined, "The variant family was not exposed as one asset.");
  familyAsset.click();
  await waitFor(
    () => {
      const details = document.body.textContent ?? "";
      return (
        details.includes("State") &&
        details.includes("2 variants") &&
        details.includes("Selected value: Default · Default member")
      );
    },
    "the family property, member count, and selected default member in the asset detail",
  );

  report.dataset.status = "passed";
  report.textContent = "PASS: frame conversion, family creation, variant duplication, draft history, and component-assets projection";
}

void runUC8().catch((error: unknown) => {
  if (report !== null) {
    const currentDesign = useDesignStore.getState().currentDesign;
    report.dataset.status = "failed";
    report.textContent = [
      error instanceof Error ? error.stack ?? error.message : String(error),
      `Left panel view: ${useEditorUiStore.getState().continuity.panels.leftView}`,
      `Component asset projection: ${JSON.stringify(currentDesign === null ? [] : projectComponentAssets(currentDesign))}`,
      `Visible UI: ${(document.body.innerText ?? document.body.textContent ?? "").slice(-1600)}`,
    ].join("\n");
  }
});
