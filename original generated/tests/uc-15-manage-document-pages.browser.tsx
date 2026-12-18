import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  PrototypeInteractionIdentity,
  SavedRevisionIdentity,
  AuthoredDocumentIdentity,
} from "../apps/web/src/models/design-primitives";
import type {
  AuthoredComponentInstanceLayer,
  AuthoredComponentDefinitionLayer,
  AuthoredDesignLayerRecord,
  AuthoredFrameLayer,
  AuthoredTextLayer,
} from "../apps/web/src/models/authored-design";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";
import { bundledTextFontsReady } from "../packages/design-core/text/shared-text-layout-rules";

const report = document.querySelector<HTMLPreElement>("#uc15-result");
const pageOne = "page-uc15-one" as AuthoredDesignPageIdentity;
const pageTwo = "page-uc15-two" as AuthoredDesignPageIdentity;
const sourceFrameId = "frame-uc15-source" as AuthoredDesignLayerIdentity;
const textLayerId = "text-uc15-source" as AuthoredDesignLayerIdentity;
const destinationFrameId = "frame-uc15-internal" as AuthoredDesignLayerIdentity;
const definitionDefaultId = "definition-uc15-default" as AuthoredDesignLayerIdentity;
const definitionActiveId = "definition-uc15-active" as AuthoredDesignLayerIdentity;
const sourceInstanceId = "instance-uc15-source" as AuthoredDesignLayerIdentity;
const externalFrameId = "frame-uc15-external" as AuthoredDesignLayerIdentity;
const externalInstanceId = "instance-uc15-external" as AuthoredDesignLayerIdentity;
const sourceDefinitionId = "definition-id-uc15" as ComponentDefinitionIdentity;
const activeDefinitionId = "definition-id-uc15-active" as ComponentDefinitionIdentity;
const sourceFamilyId = "family-uc15" as ComponentVariantFamilyIdentity;
const defaultMemberId = "member-uc15-default" as ComponentVariantMemberIdentity;
const activeMemberId = "member-uc15-active" as ComponentVariantMemberIdentity;
const internalInteractionId = "interaction-uc15-internal" as PrototypeInteractionIdentity;
const externalInteractionId = "interaction-uc15-external" as PrototypeInteractionIdentity;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function frame(
  layerId: AuthoredDesignLayerIdentity,
  pageId: AuthoredDesignPageIdentity,
  name: string,
  siblingOrder: number,
  kind: "frame" | "component-definition" = "frame",
  definitionId?: ComponentDefinitionIdentity,
): AuthoredFrameLayer | AuthoredComponentDefinitionLayer {
  const common = {
    layerId,
    pageId,
    parentLayerId: null,
    siblingOrder,
    name,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: siblingOrder * 24, y: 20, rotationDegrees: 0 },
    size: { width: 180, height: 96 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 0,
    clipContent: false,
    layout: { kind: "free" as const },
  };
  return kind === "frame"
    ? { ...common, kind }
    : { ...common, kind, definitionId: definitionId! };
}

function componentInstance(
  layerId: AuthoredDesignLayerIdentity,
  pageId: AuthoredDesignPageIdentity,
  siblingOrder: number,
  component: AuthoredComponentInstanceLayer["component"],
): AuthoredComponentInstanceLayer {
  return {
    kind: "component-instance",
    layerId,
    pageId,
    parentLayerId: null,
    siblingOrder,
    name: "Stateful button",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 250, y: 20, rotationDegrees: 0 },
    component,
    overrides: [],
  };
}

function installFixture(): void {
  const textLayer: AuthoredTextLayer = {
    kind: "text",
    layerId: textLayerId,
    pageId: pageOne,
    parentLayerId: sourceFrameId,
    siblingOrder: 0,
    name: "Label",
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: { x: 12, y: 12, rotationDegrees: 0 },
    text: "Original label",
    style: {
      family: "sans-serif",
      weight: "regular",
      italic: false,
      fontSize: 16,
      lineHeightPercent: 120,
      letterSpacing: 0,
      horizontalAlignment: "left",
      color: { red: 0, green: 0, blue: 0, alpha: 1 },
    },
    widthMode: "auto",
    fixedWidth: null,
  };

  const design: DesignCompositionSnapshot = {
    pages: [
      { pageId: pageOne, name: "Page 1", guides: [] },
      { pageId: pageTwo, name: "Page 2", guides: [] },
    ],
    layers: {
      [sourceFrameId]: frame(sourceFrameId, pageOne, "Source", 0),
      [textLayerId]: textLayer,
      [destinationFrameId]: frame(destinationFrameId, pageOne, "Internal target", 1),
      [definitionDefaultId]: frame(
        definitionDefaultId,
        pageOne,
        "Default component",
        2,
        "component-definition",
        sourceDefinitionId,
      ),
      [definitionActiveId]: frame(
        definitionActiveId,
        pageOne,
        "Active component",
        3,
        "component-definition",
        activeDefinitionId,
      ),
      [sourceInstanceId]: componentInstance(sourceInstanceId, pageOne, 4, {
        kind: "variant-member",
        familyId: sourceFamilyId,
        memberId: defaultMemberId,
      }),
      [externalFrameId]: frame(externalFrameId, pageTwo, "External target", 0),
      [externalInstanceId]: componentInstance(externalInstanceId, pageTwo, 1, {
        kind: "variant-member",
        familyId: sourceFamilyId,
        memberId: activeMemberId,
      }),
    },
    imageSourceIds: [],
    componentDefinitions: {
      [sourceDefinitionId]: {
        definitionId: sourceDefinitionId,
        rootLayerId: definitionDefaultId,
      },
      [activeDefinitionId]: {
        definitionId: activeDefinitionId,
        rootLayerId: definitionActiveId,
      },
    },
    variantFamilies: {
      [sourceFamilyId]: {
        familyId: sourceFamilyId,
        name: "Button",
        propertyName: "State",
        memberValues: {
          [defaultMemberId]: "Default",
          [activeMemberId]: "Active",
        },
        definitionIdsByMemberId: {
          [defaultMemberId]: sourceDefinitionId,
          [activeMemberId]: activeDefinitionId,
        },
        defaultMemberId,
      },
    },
    prototype: {
      startFrameId: externalFrameId,
      interactions: {
        [internalInteractionId]: {
          interactionId: internalInteractionId,
          sourceLayerId: sourceFrameId,
          trigger: "click",
          action: { kind: "navigate-to", destinationFrameId, animation: { kind: "instant" } },
        },
        [externalInteractionId]: {
          interactionId: externalInteractionId,
          sourceLayerId: destinationFrameId,
          trigger: "click",
          action: {
            kind: "navigate-to",
            destinationFrameId: externalFrameId,
            animation: { kind: "instant" },
          },
        },
      },
    },
  };

  // Test-only setup: install an isolated open draft and baseline in the browser stores. The user actions below start from the real page panel and use the application processor; no fixture provisioning is part of UC-15 behavior.
  useDesignStore.setState({
    documentId: "document-uc15" as AuthoredDocumentIdentity,
    documentName: "UC-15 fixture",
    acknowledgedRevisionId: "revision-uc15" as SavedRevisionIdentity,
    acknowledgedDesign: structuredClone(design),
    currentDesign: design,
  });
  check(
    useEditorUiStore.getState().setEditorContext(
      {
        activePageId: pageOne,
        selection: [{ kind: "authored-layer", layerId: sourceFrameId }],
        view: { center: { x: 160, y: 100 }, zoomPercent: 100 },
      },
      design,
    ),
    "The UC-15 fixture page and selection must initialize.",
  );
  useDesignStore.temporal.getState().clear();
}

function pageEntry(pageId: AuthoredDesignPageIdentity): HTMLElement {
  const row = document.querySelector<HTMLElement>(`[data-page-row="${pageId}"]`);
  check(row !== null, `Missing page entry ${pageId}.`);
  return row;
}

function button(label: string): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find(
    (candidate) => candidate.getAttribute("aria-label") === label || candidate.textContent?.trim() === label,
  );
  check(match instanceof HTMLButtonElement, `Missing button: ${label}`);
  return match;
}

function createPageButton(): HTMLButtonElement {
  const heading = [...document.querySelectorAll<HTMLElement>("*")].find(
    (candidate) => candidate.childElementCount === 0 && candidate.textContent?.trim() === "Pages",
  );
  const control = heading?.parentElement?.querySelector("button");
  check(control instanceof HTMLButtonElement, "The page-panel create control is missing.");
  return control;
}

function currentDesign(): DesignCompositionSnapshot {
  const design = useDesignStore.getState().getOpenDesignDraftProjection()?.currentDesign;
  check(design !== undefined && design !== null, "The open document draft disappeared.");
  return design;
}

function assertPageContextCleared(): void {
  const state = useEditorUiStore.getState();
  check(state.continuity.selection?.length === 0, "Page switching retained layer selection.");
  check(state.continuity.selectedPrototypeInteractionId === undefined, "Page switching retained a prototype interaction selection.");
  check(state.hover === null, "Page switching retained hover state.");
  check(state.prototypeSourceLayerId === null, "Page switching retained a prototype source.");
  check(state.prototypeInteractionDraft === null, "Page switching retained a prototype edit draft.");
  check(state.prototypeConnectionProposal === null, "Page switching retained a prototype connector proposal.");
  check(state.responsiveLayoutPreview === null, "Page switching retained a responsive-layout preview.");
  check(state.gesturePreviewProposal === null, "Page switching retained a canvas gesture preview.");
  check(state.penPathProposal === null, "Page switching retained a Pen path proposal.");
  check(state.hoveredVectorSegment === null, "Page switching retained a vector hover target.");
  check(state.pageReorderProposal === null, "Page switching retained a page reorder proposal.");
  check(state.pendingPageDeletionId === null, "Page switching retained a deletion confirmation target.");
  check(state.maskChildEditContext === null, "Page switching retained mask child-edit context.");
  check(state.cropTargetLayerId === null, "Page switching retained a crop target.");
  check(state.textEditDraft === null, "Page switching retained a text edit draft.");
  check(state.vectorEditTarget === null, "Page switching retained vector-edit context.");
  check(state.selectedBooleanOperandId === null, "Page switching retained a Boolean operand selection.");
  check(state.pendingComponentVariant === null, "Page switching retained a pending component variant.");
  check(state.componentPlacementIntent === null, "Page switching retained component placement intent.");
}

function seedPageBoundUiState(
  pageId = pageOne,
  layerId = sourceFrameId,
): void {
  useEditorUiStore.setState((state) => ({
    continuity: {
      ...state.continuity,
      activePageId: pageId,
      selection: [{ kind: "authored-layer", layerId }],
      selectedPrototypeInteractionId: internalInteractionId,
    },
    hover: { kind: "authored-layer", layerId },
    prototypeSourceLayerId: layerId,
    prototypeInteractionDraft: {
      sourceLayerId: layerId,
      actionKind: "navigate-to",
      destinationFrameId,
      memberId: null,
      trigger: "click",
    },
    prototypeConnectionProposal: {
      sourceLayerId: sourceFrameId,
      targetFrameId: destinationFrameId,
      sourcePosition: { x: 0, y: 0 },
      targetPosition: { x: 10, y: 10 },
      valid: true,
    },
    responsiveLayoutPreview: {
      frameId: layerId,
      setting: "gap",
      value: 8,
      geometry: {},
      showGeometry: true,
    },
    gesturePreviewProposal: { geometry: {}, valid: true },
    penPathProposal: { pageId, anchors: [], pointerPosition: null, closed: false },
    hoveredVectorSegment: {
      vectorId: layerId,
      segmentId: "segment-uc15",
      pointerPosition: { x: 2, y: 3 },
      canvasPosition: { x: 2, y: 3 },
    },
    pageReorderProposal: { draggedPageId: pageId, insertionPosition: 1, active: true },
    pendingPageDeletionId: pageId,
    maskChildEditContext: layerId,
    cropTargetLayerId: layerId,
    textEditDraft: { layerId, value: "draft" },
    vectorEditTarget: layerId,
    selectedBooleanOperandId: layerId,
    pendingComponentVariant: { familyId: sourceFamilyId, memberId: activeMemberId },
    componentPlacementIntent: {
      assetId: sourceDefinitionId,
      memberId: null,
      documentId: "document-uc15" as AuthoredDocumentIdentity,
    },
  }));
}

async function waitFor(predicate: () => boolean, description: string): Promise<void> {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

async function runUC15(): Promise<void> {
  check(report !== null, "The UC-15 result marker is missing.");
  // The production browser entry waits for local font registration before it renders the editor.
  await bundledTextFontsReady;
  installFixture();

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/", element: React.createElement(CanvasEditingController, { onPresent: () => undefined }) },
  ]);
  createRoot(document.querySelector("#root")!).render(
    React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(RouterProvider, { router }),
    ),
  );

  await waitFor(() => document.querySelector(`[data-page-row="${pageTwo}"]`) !== null, "the page list");
  const originalHistory = useDesignStore.temporal.getState().pastStates.length;
  seedPageBoundUiState();
  const rowEntry = pageEntry(pageTwo).querySelector<HTMLElement>("div[style*='cursor']") ?? pageEntry(pageTwo).firstElementChild;
  check(rowEntry instanceof HTMLElement, "The second page switch control is missing.");
  rowEntry.click();
  await waitFor(() => useEditorUiStore.getState().continuity.activePageId === pageTwo, "switching to page two");
  assertPageContextCleared();
  check(useDesignStore.temporal.getState().pastStates.length === originalHistory, "Switching pages created an authored history entry.");
  check(currentDesign().pages.length === 2, "Switching pages changed the authored document.");

  const pageNameInput = [...document.querySelectorAll<HTMLInputElement>("input")].find((input) =>
    [...document.querySelectorAll("label")].some((label) => label.htmlFor === input.id && label.textContent?.includes("Page name")),
  );
  check(pageNameInput !== undefined, "The active page-name input is missing.");
  const historyBeforeRename = useDesignStore.temporal.getState().pastStates.length;
  const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  check(inputSetter !== undefined, "The browser input setter is unavailable.");
  inputSetter.call(pageNameInput, "Checkout details");
  pageNameInput.dispatchEvent(new InputEvent("input", { bubbles: true, data: "Checkout details" }));
  pageNameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await waitFor(() => currentDesign().pages.find((page) => page.pageId === pageTwo)?.name === "Checkout details", "the page rename");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeRename + 1, "Renaming did not create exactly one history entry.");
  check(currentDesign().pages.find((page) => page.pageId === pageTwo)?.pageId === pageTwo, "Renaming changed page identity.");
  check(currentDesign().layers[externalFrameId]?.name === "External target", "Renaming altered authored layer content.");

  const pageOneEntry = pageEntry(pageOne).firstElementChild;
  const pageTwoEntry = pageEntry(pageTwo).firstElementChild;
  check(pageOneEntry instanceof HTMLElement && pageTwoEntry instanceof HTMLElement, "The page drag controls are missing.");
  const historyBeforeReorder = useDesignStore.temporal.getState().pastStates.length;
  const transfer = new DataTransfer();
  pageOneEntry.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  const targetBounds = pageEntry(pageTwo).getBoundingClientRect();
  pageEntry(pageTwo).dispatchEvent(new DragEvent("dragover", {
    bubbles: true,
    cancelable: true,
    dataTransfer: transfer,
    clientY: targetBounds.top + targetBounds.height * 0.75,
  }));
  pageEntry(pageTwo).dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  await waitFor(() => currentDesign().pages[0]?.pageId === pageTwo, "the page reorder");
  check(useEditorUiStore.getState().continuity.activePageId === pageTwo, "Reordering changed the active page identity.");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeReorder + 1, "Reordering did not create exactly one history entry.");

  const historyBeforeDuplicate = useDesignStore.temporal.getState().pastStates.length;
  button("Duplicate Page 1").click();
  await waitFor(() => currentDesign().pages.length === 3, "duplicating the source page");
  const copiedPage = currentDesign().pages.find((page) => page.pageId !== pageOne && page.pageId !== pageTwo);
  check(copiedPage?.name === "Page 1 (copy)", "The duplicate page name or identity was not created.");
  check(currentDesign().pages[2]?.pageId === copiedPage.pageId, "The duplicate was not inserted immediately after its source.");
  check(useEditorUiStore.getState().continuity.activePageId === copiedPage.pageId, "The copy was not activated after duplication.");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeDuplicate + 1, "Page duplication did not create exactly one history entry.");

  const copiedLayers = Object.values(currentDesign().layers).filter((layer) => layer.pageId === copiedPage.pageId);
  const copiedSource = copiedLayers.find((layer) => layer.name === "Source");
  const copiedText = copiedLayers.find((layer) => layer.name === "Label");
  const copiedDestination = copiedLayers.find((layer) => layer.name === "Internal target");
  check(copiedSource !== undefined && copiedText?.kind === "text" && copiedDestination !== undefined, "Page duplication omitted authored content.");
  check(copiedText.text === "Original label" && copiedText.layerId !== textLayerId, "Page duplication did not make independent authored content.");
  const copiedInteractions = Object.values(currentDesign().prototype.interactions).filter((interaction) =>
    copiedLayers.some((layer) => layer.layerId === interaction.sourceLayerId),
  );
  const copiedInternalInteraction = copiedInteractions.find((interaction) => interaction.sourceLayerId === copiedSource.layerId);
  const copiedExternalInteraction = copiedInteractions.find((interaction) => interaction.sourceLayerId === copiedDestination.layerId);
  check(copiedInternalInteraction?.action.kind === "navigate-to" && copiedInternalInteraction.action.destinationFrameId === copiedDestination.layerId, "Duplication did not remap a copied-to-copied prototype reference.");
  check(copiedExternalInteraction?.action.kind === "navigate-to" && copiedExternalInteraction.action.destinationFrameId === externalFrameId, "Duplication did not retain a valid reference outside the copied page.");
  check(currentDesign().prototype.startFrameId === externalFrameId, "Duplication changed the document start frame.");

  const copiedFamily = Object.values(currentDesign().variantFamilies).find((family) => family.familyId !== sourceFamilyId);
  check(copiedFamily !== undefined, "Page duplication omitted the component variant family.");
  check(copiedFamily.familyId !== sourceFamilyId && Object.keys(copiedFamily.memberValues).length === 2, "The copied variant family did not retain independent members.");
  const copiedDefinitions = Object.values(currentDesign().componentDefinitions).filter((definition) =>
    currentDesign().layers[definition.rootLayerId]?.pageId === copiedPage.pageId,
  );
  check(copiedDefinitions.length === 2, "Page duplication did not copy both family definitions.");
  const copiedInstances = copiedLayers.filter((layer): layer is AuthoredComponentInstanceLayer => layer.kind === "component-instance");
  check(copiedInstances.length === 1 && copiedInstances[0]?.component.kind === "variant-member" && copiedInstances[0].component.familyId === copiedFamily.familyId, "The copied instance does not reference the copied family.");
  const outsideInstance = currentDesign().layers[externalInstanceId];
  check(outsideInstance?.kind === "component-instance" && outsideInstance.component.kind === "variant-member" && outsideInstance.component.familyId === sourceFamilyId, "Duplicating the page changed an outside component instance.");

  const copiedTextGroup = document.querySelector<SVGGElement>(`g[data-layer-id="${copiedText.layerId}"]`);
  check(copiedTextGroup !== null, "The copied text object is not rendered on the active page.");
  copiedTextGroup.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  CanvasEditingController.editTextContent(copiedText, "Uncommitted local draft");
  const historyBeforeCreate = useDesignStore.temporal.getState().pastStates.length;
  createPageButton().click();
  try {
    await waitFor(() => currentDesign().pages.length === 4, "creating a page from the page panel");
  } catch (error: unknown) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Current page count: ${currentDesign().pages.length}; active page: ${useEditorUiStore.getState().continuity.activePageId}; feedback: ${useEditorUiStore.getState().viewValidationFeedback}; clicked control: ${createPageButton().outerHTML}`,
    );
  }
  const createdPage = currentDesign().pages.find((page) => page.pageId !== pageOne && page.pageId !== pageTwo && page.pageId !== copiedPage.pageId);
  check(createdPage?.name === "Page 4" && createdPage.guides.length === 0, "The created page is not an empty appended page with the expected name.");
  check(useEditorUiStore.getState().continuity.activePageId === createdPage.pageId, "The new page was not activated.");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeCreate + 1, "Page creation did not create exactly one history entry.");
  const undo = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
  window.dispatchEvent(undo);
  await waitFor(() => currentDesign().pages.length === 3, "undoing page creation after switching away from text editing");
  const copiedTextAfterUndo = currentDesign().layers[copiedText.layerId];
  check(copiedTextAfterUndo?.kind === "text" && copiedTextAfterUndo.text === "Original label", "The local text draft was committed while switching pages.");

  const historyBeforeCancelDelete = useDesignStore.temporal.getState().pastStates.length;
  const designBeforeCancelDelete = JSON.stringify(currentDesign());
  button(`Delete ${copiedPage.name}`).click();
  await waitFor(() => [...document.querySelectorAll("h2")].some((heading) => heading.textContent === "Delete page?"), "confirmation for deleting the nonempty duplicate");
  check(currentDesign().pages.some((page) => page.pageId === copiedPage.pageId), "Requesting deletion mutated the nonempty page before confirmation.");
  button("Cancel").click();
  await waitFor(() => ![...document.querySelectorAll("h2")].some((heading) => heading.textContent === "Delete page?"), "canceling page deletion");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeCancelDelete, "Canceling deletion changed authored history.");
  check(JSON.stringify(currentDesign()) === designBeforeCancelDelete, "Canceling deletion changed authored state.");

  button(`Delete ${copiedPage.name}`).click();
  await waitFor(() => document.querySelector("h2")?.textContent === "Delete page?", "reopening duplicate deletion confirmation");
  button("Delete").click();
  await waitFor(() => !currentDesign().pages.some((page) => page.pageId === copiedPage.pageId), "deleting the confirmed duplicate");
  check(!Object.values(currentDesign().componentDefinitions).some((definition) => copiedDefinitions.some((copied) => copied.definitionId === definition.definitionId)), "Deleting the duplicate retained its copied definitions.");
  check(!Object.values(currentDesign().variantFamilies).some((family) => family.familyId === copiedFamily.familyId), "Deleting the duplicate retained its copied family.");
  check(currentDesign().prototype.startFrameId === externalFrameId, "Deleting a different page changed the document start frame.");
  check(Object.prototype.hasOwnProperty.call(currentDesign().prototype.interactions, internalInteractionId), "Deleting the duplicate removed an original-page interaction.");

  const historyBeforeRejectedDelete = useDesignStore.temporal.getState().pastStates.length;
  button("Delete Page 1").click();
  await waitFor(() => document.querySelector("h2")?.textContent === "Delete page?", "confirmation for deleting a page with an outside component instance");
  button("Delete").click();
  await waitFor(() => useEditorUiStore.getState().viewValidationFeedback !== null, "the outside component-instance deletion rejection");
  check(currentDesign().pages.some((page) => page.pageId === pageOne), "A component definition with a surviving outside instance was deleted.");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeRejectedDelete, "Rejected deletion changed authored history.");
  check(document.querySelector("h2")?.textContent === "Delete page?", "Rejected deletion lost its confirmation context.");
  button("Cancel").click();

  seedPageBoundUiState(pageTwo, externalFrameId);
  const historyBeforeExternalDelete = useDesignStore.temporal.getState().pastStates.length;
  button("Delete Checkout details").click();
  await waitFor(() => document.querySelector("h2")?.textContent === "Delete page?", "confirmation for deleting the external-reference page");
  button("Delete").click();
  await waitFor(() => currentDesign().pages.length === 1, "deleting page two and its referenced content");
  check(useEditorUiStore.getState().continuity.activePageId === pageOne, "Deleting the active page did not activate the page at its former index or the preceding last page.");
  assertPageContextCleared();
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeExternalDelete + 1, "Confirmed deletion did not create exactly one history entry.");
  check(currentDesign().layers[externalFrameId] === undefined && currentDesign().layers[externalInstanceId] === undefined, "Deleting page two retained its authored objects.");
  check(currentDesign().prototype.startFrameId === null, "Deleting the start frame did not clear the start-frame reference.");
  check(!Object.prototype.hasOwnProperty.call(currentDesign().prototype.interactions, externalInteractionId), "Deleting an interaction target retained its invalid prototype reference.");

  const historyBeforeFinalPageDelete = useDesignStore.temporal.getState().pastStates.length;
  button("Delete Page 1").click();
  check(currentDesign().pages.length === 1, "The final page was deleted.");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeFinalPageDelete, "Rejecting final-page deletion changed history.");
  await waitFor(() => document.body.textContent?.toLowerCase().includes("final page") === true, "final-page deletion feedback");

  for (let index = 2; index <= 5; index += 1) {
    createPageButton().click();
    await waitFor(() => currentDesign().pages.length === index, `creating page ${index}`);
  }
  const historyAtLimit = useDesignStore.temporal.getState().pastStates.length;
  const stateAtLimit = JSON.stringify(currentDesign());
  createPageButton().click();
  await new Promise((resolve) => window.setTimeout(resolve, 50));
  check(JSON.stringify(currentDesign()) === stateAtLimit, "Creating a sixth page changed the open document.");
  check(useDesignStore.temporal.getState().pastStates.length === historyAtLimit, "Rejected page creation changed authored history.");
  await waitFor(() => document.body.textContent?.toLowerCase().includes("five pages") === true, "five-page limit feedback");

  const historyBeforeDuplicateAtLimit = useDesignStore.temporal.getState().pastStates.length;
  button("Duplicate Page 5").click();
  await waitFor(() => useEditorUiStore.getState().viewValidationFeedback !== null, "duplicate page limit feedback");
  check(JSON.stringify(currentDesign()) === stateAtLimit, "Duplicating a sixth page changed the open document.");
  check(useDesignStore.temporal.getState().pastStates.length === historyBeforeDuplicateAtLimit, "Rejected page duplication changed authored history.");

  const savedBaseline = useDesignStore.getState().acknowledgedDesign;
  check(savedBaseline?.pages.length === 2, "Page operations replaced the saved baseline instead of remaining as an open local draft.");
  check(currentDesign().pages.length === 5, "Page operations did not remain in the open document draft.");
  report!.dataset.status = "passed";
  report!.textContent = "UC-15 passed: panel actions, page state, one-step history, copy remapping, relationship-safe deletion, confirmation, and page limits.";
}

void runUC15().catch((error: unknown) => {
  if (report !== null) {
    report.dataset.status = "failed";
    report.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  }
});

