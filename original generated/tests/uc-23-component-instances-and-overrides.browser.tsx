import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { bundledTextFontsReady } from "../packages/design-core/text/shared-text-layout-rules";

import { CanvasEditingController } from "../apps/web/src/editor/canvas/CanvasEditingController";
import { LayerHierarchyProcessor } from "../apps/web/src/editor/hierarchy/layer-hierarchy-processor";
import type {
  AuthoredComponentDefinitionLayer,
  AuthoredImageLayer,
  AuthoredLayerBase,
  AuthoredRectangleLayer,
  AuthoredTextLayer,
} from "../apps/web/src/models/authored-design";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ImageSourceIdentity,
  LogicalComponentDescendantIdentity,
  SavedRevisionIdentity,
} from "../apps/web/src/models/design-primitives";
import type { DesignCompositionSnapshot } from "../apps/web/src/models/design-composition";
import { useDesignStore } from "../apps/web/src/state/useDesignStore";
import { useEditorUiStore } from "../apps/web/src/state/useEditorUiStore";

const report = document.querySelector<HTMLPreElement>("#uc23-result");
const pageId = "page-uc23" as AuthoredDesignPageIdentity;
const documentId = "document-uc23" as AuthoredDocumentIdentity;
const revisionId = "revision-uc23" as SavedRevisionIdentity;
const defaultDefinitionId = "definition-default-uc23" as ComponentDefinitionIdentity;
const activeDefinitionId = "definition-active-uc23" as ComponentDefinitionIdentity;
const familyId = "family-button-uc23" as ComponentVariantFamilyIdentity;
const defaultMemberId = "member-default-uc23" as ComponentVariantMemberIdentity;
const activeMemberId = "member-active-uc23" as ComponentVariantMemberIdentity;
const defaultRootId = "root-default-uc23" as AuthoredDesignLayerIdentity;
const activeRootId = "root-active-uc23" as AuthoredDesignLayerIdentity;
const defaultTextId = "text-default-uc23" as AuthoredDesignLayerIdentity;
const activeTextId = "text-active-uc23" as AuthoredDesignLayerIdentity;
const defaultFillId = "fill-default-uc23" as AuthoredDesignLayerIdentity;
const activeFillId = "fill-active-uc23" as AuthoredDesignLayerIdentity;
const defaultImageId = "image-default-uc23" as AuthoredDesignLayerIdentity;
const activeImageId = "image-active-uc23" as AuthoredDesignLayerIdentity;
const activeOnlyTextId = "text-active-only-uc23" as AuthoredDesignLayerIdentity;
const textDescendantId = "logical-text-uc23" as LogicalComponentDescendantIdentity;
const fillDescendantId = "logical-fill-uc23" as LogicalComponentDescendantIdentity;
const imageDescendantId = "logical-image-uc23" as LogicalComponentDescendantIdentity;
const activeOnlyDescendantId = "logical-active-only-uc23" as LogicalComponentDescendantIdentity;
const defaultSourceId = "image-default-source-uc23" as ImageSourceIdentity;
const alternateSourceId = "image-alternate-source-uc23" as ImageSourceIdentity;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function color(red: number, green: number, blue: number, alpha = 1) {
  return { red, green, blue, alpha };
}

function layerBase(
  layerId: AuthoredDesignLayerIdentity,
  name: string,
  parentLayerId: AuthoredDesignLayerIdentity | null,
  siblingOrder: number,
  logicalDescendantId?: LogicalComponentDescendantIdentity,
): AuthoredLayerBase {
  return {
    layerId,
    pageId,
    parentLayerId,
    siblingOrder,
    name,
    visible: true,
    locked: false,
    opacityPercent: 100,
    transform: {
      x: parentLayerId === null ? -1000 : siblingOrder * 8,
      y: parentLayerId === null ? -1000 : siblingOrder * 8,
      rotationDegrees: 0,
    },
    ...(logicalDescendantId === undefined ? {} : { logicalDescendantId }),
  };
}

function definitionRoot(
  layerId: AuthoredDesignLayerIdentity,
  definitionId: ComponentDefinitionIdentity,
  name: string,
  siblingOrder: number,
): AuthoredComponentDefinitionLayer {
  return {
    ...layerBase(layerId, name, null, siblingOrder),
    kind: "component-definition",
    definitionId,
    size: { width: 180, height: 96 },
    background: null,
    stroke: null,
    shadow: null,
    cornerRadius: 4,
    clipContent: true,
    layout: { kind: "free" },
  };
}

function textLayer(
  layerId: AuthoredDesignLayerIdentity,
  parentLayerId: AuthoredDesignLayerIdentity,
  logicalId: LogicalComponentDescendantIdentity,
  text: string,
  siblingOrder: number,
): AuthoredTextLayer {
  return {
    ...layerBase(layerId, "Label", parentLayerId, siblingOrder, logicalId),
    kind: "text",
    text,
    style: {
      family: "sans-serif",
      weight: "regular",
      italic: false,
      fontSize: 14,
      lineHeightPercent: 120,
      letterSpacing: 0,
      horizontalAlignment: "left",
      color: color(0.1, 0.1, 0.1),
    },
    widthMode: "auto",
    fixedWidth: null,
  };
}

function fillLayer(
  layerId: AuthoredDesignLayerIdentity,
  parentLayerId: AuthoredDesignLayerIdentity,
  logicalId: LogicalComponentDescendantIdentity,
  fillColor: ReturnType<typeof color>,
  siblingOrder: number,
): AuthoredRectangleLayer {
  return {
    ...layerBase(layerId, "Surface", parentLayerId, siblingOrder, logicalId),
    kind: "rectangle",
    size: { width: 60, height: 28 },
    appearance: {
      fill: { kind: "solid", enabled: true, color: fillColor },
      stroke: null,
      shadow: null,
      cornerRadius: 3,
    },
  };
}

function imageLayer(
  layerId: AuthoredDesignLayerIdentity,
  parentLayerId: AuthoredDesignLayerIdentity,
  logicalId: LogicalComponentDescendantIdentity,
  sourceId: ImageSourceIdentity,
  siblingOrder: number,
): AuthoredImageLayer {
  return {
    ...layerBase(layerId, "Thumbnail", parentLayerId, siblingOrder, logicalId),
    kind: "image",
    sourceId,
    size: { width: 32, height: 32 },
    fitting: "contain",
    cropSourceOffset: { x: 0, y: 0 },
    stroke: null,
    shadow: null,
  };
}

function installFixture(): void {
  const defaultRoot = definitionRoot(
    defaultRootId,
    defaultDefinitionId,
    "Default Card",
    0,
  );
  const activeRoot = definitionRoot(
    activeRootId,
    activeDefinitionId,
    "Active Card",
    1,
  );
  const design: DesignCompositionSnapshot = {
    pages: [{ pageId, name: "Page 1", guides: [] }],
    layers: {
      [defaultRootId]: defaultRoot,
      [activeRootId]: activeRoot,
      [defaultTextId]: textLayer(
        defaultTextId,
        defaultRootId,
        textDescendantId,
        "Default label",
        0,
      ),
      [activeTextId]: textLayer(
        activeTextId,
        activeRootId,
        textDescendantId,
        "Active label",
        0,
      ),
      [defaultFillId]: fillLayer(
        defaultFillId,
        defaultRootId,
        fillDescendantId,
        color(0.15, 0.35, 0.75),
        1,
      ),
      [activeFillId]: fillLayer(
        activeFillId,
        activeRootId,
        fillDescendantId,
        color(0.75, 0.25, 0.15),
        1,
      ),
      [defaultImageId]: imageLayer(
        defaultImageId,
        defaultRootId,
        imageDescendantId,
        defaultSourceId,
        2,
      ),
      [activeImageId]: imageLayer(
        activeImageId,
        activeRootId,
        imageDescendantId,
        defaultSourceId,
        2,
      ),
      [activeOnlyTextId]: textLayer(
        activeOnlyTextId,
        activeRootId,
        activeOnlyDescendantId,
        "Active-only note",
        3,
      ),
    },
    imageSourceIds: [defaultSourceId, alternateSourceId],
    componentDefinitions: {
      [defaultDefinitionId]: {
        definitionId: defaultDefinitionId,
        rootLayerId: defaultRootId,
      },
      [activeDefinitionId]: {
        definitionId: activeDefinitionId,
        rootLayerId: activeRootId,
      },
    },
    variantFamilies: {
      [familyId]: {
        familyId,
        name: "Button",
        propertyName: "State",
        memberValues: {
          [defaultMemberId]: "Default",
          [activeMemberId]: "Active",
        },
        definitionIdsByMemberId: {
          [defaultMemberId]: defaultDefinitionId,
          [activeMemberId]: activeDefinitionId,
        },
        defaultMemberId,
      },
    },
    prototype: { startFrameId: null, interactions: {} },
  };

  // This test-only fixture installs an isolated open draft and authorized image descriptors.
  // The local API fixture supplies existing image metadata/content and save responses so this test
  // can exercise the real browser interfaces, processor, editor store, and save transport without
  // creating or modifying external application data. Image override behavior and the saved design
  // are still produced and validated by the application code.
  useDesignStore.setState({
    documentId,
    documentName: "UC-23 component fixture",
    acknowledgedRevisionId: revisionId,
    acknowledgedDesign: structuredClone(design),
    currentDesign: design,
  });
  check(
    useEditorUiStore.getState().setEditorContext(
      {
        activePageId: pageId,
        selection: [],
        view: { center: { x: 400, y: 260 }, zoomPercent: 100 },
      },
      design,
    ),
    "The UC-23 page fixture must initialize editor continuity.",
  );
  useEditorUiStore.setState({
    pendingComponentVariant: null,
    componentPlacementIntent: null,
  });
  useDesignStore.temporal.getState().clear();
}

function button(label: string): HTMLButtonElement {
  const normalizedLabel = label.replace(/\s+/gu, " ").trim().toLocaleLowerCase();
  const match = [...document.querySelectorAll("button")].find(
    (candidate) => {
      const ariaLabel = candidate.getAttribute("aria-label");
      const text = candidate.textContent?.replace(/\s+/gu, " ").trim();
      return (
        ariaLabel?.replace(/\s+/gu, " ").trim().toLocaleLowerCase() ===
          normalizedLabel ||
        text?.toLocaleLowerCase() === normalizedLabel
      );
    },
  );
  check(
    match instanceof HTMLButtonElement,
    `Missing button: ${label}; matching buttons=${JSON.stringify([...document.querySelectorAll("button")].map((candidate) => ({ text: candidate.textContent?.trim(), aria: candidate.getAttribute("aria-label") })).filter((candidate) => `${candidate.text} ${candidate.aria}`.toLocaleLowerCase().includes("detach")))}`,
  );
  return match;
}

function assetButton(name: string, kind: "Definition" | "Variants"): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find(
    (candidate) =>
      candidate.textContent?.includes(name) === true &&
      candidate.textContent.includes(kind),
  );
  check(
    match instanceof HTMLButtonElement,
    `Missing ${kind} asset: ${name}; buttons=${JSON.stringify([...document.querySelectorAll("button")].map((candidate) => candidate.textContent?.trim()))}`,
  );
  return match;
}

function rowFor(layerRowId: string): HTMLElement {
  const match = [...document.querySelectorAll<HTMLElement>("[data-layer-row]")].find(
    (candidate) => candidate.dataset.layerRow === layerRowId,
  );
  check(match !== undefined, `Missing layer tree row: ${layerRowId}`);
  return match;
}

function labeledField(label: string): HTMLInputElement | HTMLTextAreaElement {
  const labelNode = [...document.querySelectorAll("label")].find(
    (candidate) => candidate.textContent?.trim().startsWith(label),
  );
  check(labelNode !== undefined, `Missing field label: ${label}`);
  const id = labelNode.htmlFor || labelNode.getAttribute("for");
  const target = id === null ? null : document.getElementById(id);
  check(
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement,
    `Missing input control for: ${label}`,
  );
  return target;
}

function setField(
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  check(setter !== undefined, "The browser value setter is unavailable.");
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

async function saveCurrentDesign(description: string): Promise<void> {
  const before = useDesignStore
    .getState()
    .getOpenDesignDraftProjection();
  check(before !== null, "The UC-23 design must remain open before Save.");
  button("Save").click();
  await waitFor(
    () => {
      const current = useDesignStore
        .getState()
        .getOpenDesignDraftProjection();
      return (
        current !== null &&
        current.isDirty === false &&
        current.acknowledgedRevisionId !== before.acknowledgedRevisionId
      );
    },
    description,
  );
}

async function chooseOption(
  control: HTMLElement,
  optionText: string,
): Promise<void> {
  control.dispatchEvent(
    new MouseEvent("mousedown", { bubbles: true, button: 0 }),
  );
  control.click();
  await waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].some(
        (option) => option.textContent?.trim().startsWith(optionText),
      ),
    `the ${optionText} option`,
  );
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent?.trim().startsWith(optionText),
  );
  check(option !== undefined, `Missing option: ${optionText}`);
  option.click();
}

async function chooseSelectByLabel(label: string, optionText: string): Promise<void> {
  const findControl = (): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>("[role='combobox']")].find(
      (candidate) =>
        candidate
          .getAttribute("aria-labelledby")
          ?.split(/\s+/u)
          .some(
            (labelId) =>
              document.getElementById(labelId)?.textContent?.trim() === label,
          ) === true,
    );
  await waitFor(() => findControl() !== undefined, `the ${label} select control`);
  const control = findControl();
  check(control !== undefined, `Missing select control: ${label}`);
  await chooseOption(control, optionText);
}

async function chooseSelectByAriaLabel(
  label: string,
  optionText: string,
): Promise<void> {
  const findControl = (): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>("[role='combobox']")].find(
      (candidate) => candidate.getAttribute("aria-label") === label,
    );
  await waitFor(() => findControl() !== undefined, `the ${label} select control`);
  const control = findControl();
  check(control !== undefined, `Missing select control: ${label}`);
  await chooseOption(control, optionText);
}

function clickCanvasCenter(): void {
  const canvas = document.querySelector<SVGSVGElement>(
    "[data-designflow-canvas]",
  );
  check(canvas !== null, "The design canvas is unavailable.");
  const bounds = canvas.getBoundingClientRect();
  canvas.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2,
    }),
  );
}

function currentDesign(): DesignCompositionSnapshot {
  const design = useDesignStore.getState().currentDesign;
  check(design !== null, "The open design draft disappeared.");
  return design;
}

function componentInstance(layerId: AuthoredDesignLayerIdentity) {
  const layer = currentDesign().layers[layerId];
  check(layer?.kind === "component-instance", `Layer ${layerId} is not linked.`);
  return layer;
}

function isVariantMember(
  layerId: AuthoredDesignLayerIdentity,
  memberId: ComponentVariantMemberIdentity,
): boolean {
  const instance = componentInstance(layerId);
  return (
    instance.component.kind === "variant-member" &&
    instance.component.memberId === memberId
  );
}

async function insertDefinition(): Promise<AuthoredDesignLayerIdentity> {
  assetButton("Default Card", "Definition").click();
  await waitFor(
    () => [...document.querySelectorAll("button")].some((item) => item.textContent?.trim() === "Insert component"),
    "the component insert action",
  );
  button("Insert component").click();
  clickCanvasCenter();
  await waitFor(
    () => Object.values(currentDesign().layers).some((layer) => layer.kind === "component-instance" && layer.component.kind === "definition"),
    "a linked definition instance in the open draft",
  );
  return Object.values(currentDesign().layers).find(
    (layer) => layer.kind === "component-instance" && layer.component.kind === "definition",
  )!.layerId;
}

async function insertActiveVariant(): Promise<AuthoredDesignLayerIdentity> {
  assetButton("Button", "Variants").click();
  await chooseSelectByLabel("Variant", "Active");
  button("Insert variant").click();
  clickCanvasCenter();
  await waitFor(
    () => Object.values(currentDesign().layers).some((layer) => layer.kind === "component-instance" && layer.component.kind === "variant-member" && layer.component.memberId === activeMemberId),
    "the selected variant instance in the open draft",
  );
  return Object.values(currentDesign().layers).find(
    (layer) => layer.kind === "component-instance" && layer.component.kind === "variant-member" && layer.component.memberId === activeMemberId,
  )!.layerId;
}

async function selectInstanceDescendant(
  instanceId: AuthoredDesignLayerIdentity,
  descendantId: LogicalComponentDescendantIdentity,
  instanceName: string,
): Promise<void> {
  const instanceRow = rowFor(instanceId);
  if (instanceRow.getAttribute("aria-expanded") !== "true") {
    const expander = instanceRow.querySelector<HTMLButtonElement>(
      `button[aria-label="Expand ${instanceName}"]`,
    );
    check(expander !== null, `Missing expander for component instance ${instanceId}.`);
    expander.click();
  }
  const descendantRow = (): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>("[data-layer-row][data-component-instance-id]")].find(
      (candidate) =>
        candidate.getAttribute("data-component-instance-id") === instanceId &&
        candidate.getAttribute("data-logical-descendant-id") === descendantId,
    );
  await waitFor(
    () => descendantRow() !== undefined,
    `the resolved descendant row ${descendantId}`,
  );
  const selectedRow = descendantRow();
  check(selectedRow !== undefined, `Missing resolved component descendant ${descendantId}.`);
  selectedRow.click();
}

async function runUC23(): Promise<void> {
  check(report !== null, "The UC-23 result marker is missing.");
  // The production browser entry awaits this same bundled-font lifecycle before mounting the editor.
  await bundledTextFontsReady;
  installFixture();

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
    },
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
    () => [...document.querySelectorAll("button")].some((item) => item.textContent?.trim() === "Components"),
    "the editor component-assets view control",
  );
  button("Components").click();
  await waitFor(
    () =>
      [...document.querySelectorAll("button")].some(
        (item) =>
          item.textContent?.includes("Default Card") === true &&
          item.textContent.includes("Definition"),
      ),
    "component definition assets",
  );
  check(
    currentDesign().layers[defaultRootId].kind === "component-definition" &&
      useDesignStore.temporal.getState().pastStates.length === 0,
    "Browsing assets must not mutate the authored design or history.",
  );

  const definitionInstanceId = await insertDefinition();
  const definitionInstance = componentInstance(definitionInstanceId);
  check(
    definitionInstance.component.kind === "definition" &&
      definitionInstance.component.definitionId === defaultDefinitionId,
    "Insert component must create a separate linked instance for the selected definition.",
  );

  const variantInstanceId = await insertActiveVariant();
  button("Layers").click();
  await waitFor(
    () => [...document.querySelectorAll("[data-layer-row]")].some((row) => (row as HTMLElement).dataset.layerRow === variantInstanceId),
    "the linked variant in the layer hierarchy",
  );
  // The layer tree exposes no separate component-delete button, so exercise its real hierarchy
  // processor directly to verify the documented referenced-master deletion guard.
  const designBeforeReferencedMasterDeletion = JSON.stringify(currentDesign());
  const historyBeforeReferencedMasterDeletion =
    useDesignStore.temporal.getState().pastStates.length;
  const masterDeletion = new LayerHierarchyProcessor().deleteSelection([
    activeRootId,
  ]);
  check(
    !masterDeletion.accepted &&
      masterDeletion.reason?.includes("surviving instances") === true &&
      JSON.stringify(currentDesign()) === designBeforeReferencedMasterDeletion &&
      useDesignStore.temporal.getState().pastStates.length ===
        historyBeforeReferencedMasterDeletion,
    "Deleting a referenced component master must be rejected without changing the design or history.",
  );
  rowFor(activeRootId).click();
  await waitFor(
    () => [...document.querySelectorAll("button")].some((item) => item.textContent?.trim() === "Remove"),
    "the variant-member removal action",
  );
  const historyBeforeBlockedRemoval =
    useDesignStore.temporal.getState().pastStates.length;
  button("Remove").click();
  await waitFor(
    () => document.body.innerText.includes("Detach or remove these instances"),
    "the referenced variant-member removal rejection",
  );
  check(
    currentDesign().variantFamilies[familyId]?.memberValues[activeMemberId] === "Active" &&
      isVariantMember(variantInstanceId, activeMemberId) &&
      useDesignStore.temporal.getState().pastStates.length === historyBeforeBlockedRemoval,
    "Removing a referenced variant member must leave the member, instance link, and authored history unchanged.",
  );
  rowFor(variantInstanceId).click();
  const variantInstance = componentInstance(variantInstanceId);
  const initialPosition = { ...variantInstance.transform };
  check(
    variantInstance.component.kind === "variant-member" &&
      variantInstance.component.familyId === familyId &&
      variantInstance.component.memberId === activeMemberId &&
      variantInstance.overrides.length === 0 &&
      variantInstance.transform.x !== -1000,
    "Insert variant must link the selected member, retain independent placement, and start without overrides.",
  );
  check(
    !Object.values(currentDesign().layers).some(
      (layer) => layer.layerId !== variantInstanceId && layer.name === variantInstance.name && layer.parentLayerId === variantInstanceId,
    ),
    "An inserted instance must reference its master instead of copying its subtree.",
  );

  // Exercise root placement and instance-owned layer fields through the inspector/tree controls.
  rowFor(variantInstanceId).click();
  const rotationField = labeledField("Rotation");
  rotationField.focus();
  setField(rotationField, "35");
  rotationField.blur();
  const opacityField = labeledField("Opacity (%)");
  opacityField.focus();
  setField(opacityField, "75");
  opacityField.blur();
  await waitFor(
    () => componentInstance(variantInstanceId).transform.rotationDegrees === 35 && componentInstance(variantInstanceId).opacityPercent === 75,
    "instance-owned rotation and opacity edits",
  );
  const visibilityButton = rowFor(variantInstanceId).querySelector<HTMLButtonElement>('button[aria-label="Hide layer"]');
  check(visibilityButton !== null, "The instance visibility control is missing.");
  visibilityButton.click();
  await waitFor(() => componentInstance(variantInstanceId).visible === false, "instance visibility change");
  rowFor(variantInstanceId).querySelector<HTMLButtonElement>('button[aria-label="Show layer"]')?.click();
  await waitFor(() => componentInstance(variantInstanceId).visible === true, "restored instance visibility");
  rowFor(variantInstanceId).querySelector<HTMLButtonElement>('button[aria-label="Lock layer"]')?.click();
  await waitFor(() => componentInstance(variantInstanceId).locked === true, "instance lock change");
  rowFor(variantInstanceId).querySelector<HTMLButtonElement>('button[aria-label="Unlock layer"]')?.click();
  await waitFor(() => componentInstance(variantInstanceId).locked === false, "restored instance lock");

  await selectInstanceDescendant(variantInstanceId, textDescendantId, "Active Card");
  const textField = labeledField("Text");
  textField.focus();
  setField(textField, "Instance label");
  textField.blur();
  await waitFor(
    () => componentInstance(variantInstanceId).overrides.some((override) => override.property === "text" && override.value === "Instance label"),
    "the stable-descendant text override",
  );

  await selectInstanceDescendant(variantInstanceId, fillDescendantId, "Active Card");
  const fillField = labeledField("Solid fill");
  setField(fillField, "#aabbcc");
  await waitFor(
    () => componentInstance(variantInstanceId).overrides.some((override) => override.property === "solid-fill" && override.value.red > 0.65),
    "the solid-fill color override",
  );
  const fillAlphaField = labeledField("Fill alpha");
  fillAlphaField.focus();
  setField(fillAlphaField, "0.35");
  fillAlphaField.blur();
  await waitFor(
    () => componentInstance(variantInstanceId).overrides.some((override) => override.property === "solid-fill" && override.value.red > 0.65 && Math.abs(override.value.alpha - 0.35) < 0.001),
    "the solid-fill alpha override",
  );

  await selectInstanceDescendant(variantInstanceId, imageDescendantId, "Active Card");
  await chooseSelectByAriaLabel("Component image source", "alternate-uc23.png");
  await waitFor(
    () => componentInstance(variantInstanceId).overrides.some((override) => override.property === "image-source" && override.value === alternateSourceId),
    "the authorized image-source override",
  );

  await selectInstanceDescendant(variantInstanceId, fillDescendantId, "Active Card");
  const visibility = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((field) => {
    const label = field.closest("label");
    return label?.textContent?.trim() === "Visible";
  });
  check(visibility !== undefined, "The descendant visibility override control is missing.");
  visibility.click();
  await waitFor(
    () => componentInstance(variantInstanceId).overrides.some((override) => override.property === "visibility" && override.value === false),
    "the descendant visibility override",
  );
  check(
    componentInstance(variantInstanceId).overrides.length === 4,
    "Text, fill, image-source, and visibility must be stored as separate per-instance overrides.",
  );
  await saveCurrentDesign(
    "UC-22 to acknowledge the saved revision containing all four component overrides",
  );
  check(
    useDesignStore.getState().acknowledgedRevisionId === "revision-uc23-saved-1",
    "Saving the overridden component instance must advance its acknowledged revision.",
  );

  await selectInstanceDescendant(
    variantInstanceId,
    activeOnlyDescendantId,
    "Active Card",
  );
  const activeOnlyTextField = labeledField("Text");
  activeOnlyTextField.focus();
  setField(activeOnlyTextField, "Instance-only note");
  activeOnlyTextField.blur();
  await waitFor(
    () => componentInstance(variantInstanceId).overrides.length === 5,
    "an override on a descendant absent from the next variant",
  );

  rowFor(variantInstanceId).click();
  await chooseSelectByAriaLabel("Change component variant", "Default");
  await waitFor(
    () => isVariantMember(variantInstanceId, defaultMemberId),
    "switching the instance to another family member",
  );
  check(
    JSON.stringify(componentInstance(variantInstanceId).transform) === JSON.stringify({ ...initialPosition, rotationDegrees: 35 }) &&
      componentInstance(variantInstanceId).opacityPercent === 75 &&
      componentInstance(variantInstanceId).visible === true &&
      componentInstance(variantInstanceId).locked === false &&
      componentInstance(variantInstanceId).overrides.length === 4 &&
      componentInstance(variantInstanceId).overrides.some((override) => override.property === "solid-fill" && Math.abs(override.value.alpha - 0.35) < 0.001),
    "Variant switching must preserve instance-owned state and compatible overrides.",
  );
  button("Undo").click();
  await waitFor(
    () => isVariantMember(variantInstanceId, activeMemberId) && componentInstance(variantInstanceId).overrides.length === 5,
    "undo restoring the prior component relationship",
  );
  check(
    componentInstance(variantInstanceId).overrides.some((override) => override.descendantId === activeOnlyDescendantId),
    "Undoing variant switching must restore the override whose descendant returns with the prior variant.",
  );
  button("Redo").click();
  await waitFor(
    () => isVariantMember(variantInstanceId, defaultMemberId),
    "redo restoring the switched component relationship",
  );

  await selectInstanceDescendant(variantInstanceId, textDescendantId, "Default Card");
  button("Reset text").click();
  await waitFor(
    () => !componentInstance(variantInstanceId).overrides.some((override) => override.property === "text") && componentInstance(variantInstanceId).overrides.length === 3,
    "resetting one override while preserving the others",
  );
  await selectInstanceDescendant(variantInstanceId, fillDescendantId, "Default Card");
  button("Reset all overrides").click();
  await waitFor(
    () => componentInstance(variantInstanceId).overrides.length === 0,
    "resetting all inherited values",
  );

  // A second unmodified instance demonstrates master propagation through the same linked definition.
  button("Components").click();
  await waitFor(
    () => [...document.querySelectorAll("button")].some((item) => item.textContent?.trim() === "Insert variant"),
    "the component asset panel after switching views",
  );
  const secondVariantId = await insertActiveVariant();
  button("Layers").click();
  await waitFor(
    () => [...document.querySelectorAll("[data-layer-row]")].some((row) => (row as HTMLElement).dataset.layerRow === secondVariantId),
    "the second linked variant in the layer hierarchy",
  );
  const secondVariant = componentInstance(secondVariantId);
  check(
    secondVariant.component.kind === "variant-member" &&
      secondVariant.component.memberId === activeMemberId &&
      secondVariant.overrides.length === 0,
    "The second inserted variant should begin linked and inherit all master properties.",
  );

  rowFor(secondVariantId).click();
  await chooseSelectByAriaLabel("Change component variant", "Default");
  await waitFor(
    () => isVariantMember(secondVariantId, defaultMemberId),
    "switching the second linked instance to the same master",
  );

  rowFor(variantInstanceId).click();
  button("Go to main component").click();
  button("Layers").click();
  const defaultRootRow = rowFor(defaultRootId);
  if (defaultRootRow.getAttribute("aria-expanded") !== "true") {
    button("Expand Default Card").click();
  }
  await waitFor(
    () => [...document.querySelectorAll("[data-layer-row]")].some((row) => (row as HTMLElement).dataset.layerRow === defaultTextId),
    "the main component's authored descendant",
  );
  rowFor(defaultTextId).click();
  await waitFor(
    () => [...document.querySelectorAll("label")].some((label) => label.textContent?.trim().startsWith("Text") === true),
    "the selected main component text field",
  );
  const masterTextField = labeledField("Text");
  masterTextField.focus();
  setField(masterTextField, "Updated master label");
  masterTextField.blur();
  await waitFor(
    () => (currentDesign().layers[defaultTextId] as AuthoredTextLayer).text === "Updated master label",
    "the master text edit",
  );
  const resolvedTextFor = (instanceId: AuthoredDesignLayerIdentity): string | null =>
    document
      .querySelector<SVGGElement>(
        `svg [data-component-instance-id="${instanceId}"][data-logical-descendant-id="${textDescendantId}"]`,
      )
      ?.textContent?.trim() ?? null;
  check(
    componentInstance(variantInstanceId).overrides.length === 0 &&
      componentInstance(secondVariantId).overrides.length === 0 &&
      resolvedTextFor(variantInstanceId) === "Updated master label" &&
      resolvedTextFor(secondVariantId) === "Updated master label",
    `Unmodified linked instances of the edited master must render the propagated text: ${JSON.stringify({ first: resolvedTextFor(variantInstanceId), second: resolvedTextFor(secondVariantId), matching: [...document.querySelectorAll<HTMLElement>("[data-logical-descendant-id]")].map((element) => ({ instance: element.getAttribute("data-component-instance-id"), descendant: element.getAttribute("data-logical-descendant-id"), text: element.textContent?.trim() })) })}`,
  );

  rowFor(variantInstanceId).click();
  await waitFor(
    () =>
      [...document.querySelectorAll("button")].some(
        (candidate) => candidate.textContent?.trim().toLocaleLowerCase() === "detach instance",
      ),
    "the selected instance's detach action",
  );
  button("Detach instance").click();
  await waitFor(
    () => currentDesign().layers[variantInstanceId]?.kind === "frame",
    "detaching the selected component hierarchy",
  );
  const detachedRoot = currentDesign().layers[variantInstanceId];
  check(
    detachedRoot?.kind === "frame" &&
      detachedRoot.layerId === variantInstanceId &&
      Object.values(currentDesign().layers).some((layer) => layer.parentLayerId === variantInstanceId && layer.kind === "image" && layer.sourceId === defaultSourceId) &&
      Object.values(currentDesign().layers).some((layer) => layer.parentLayerId === variantInstanceId && layer.kind === "text" && layer.text === "Updated master label"),
    "Detachment must materialize the currently resolved master hierarchy as independent authored layers after overrides were reset.",
  );

  await saveCurrentDesign(
    "the existing UC-22 save transport to persist the detached component design",
  );
  check(
    useDesignStore.getState().getOpenDesignDraftProjection()?.acknowledgedRevisionId !== revisionId,
    "The successful UC-22 save response must advance the acknowledged revision.",
  );

  report.dataset.status = "passed";
  report.textContent = "PASS: component and variant insertion, instance overrides, variant undo, resets, master propagation, detachment, and UC-22 save transport";
}

void runUC23().catch((error: unknown) => {
  if (report !== null) {
    const design = useDesignStore.getState().currentDesign;
    report.dataset.status = "failed";
    report.textContent = [
      error instanceof Error ? error.stack ?? error.message : String(error),
      `Editor selection: ${JSON.stringify(useEditorUiStore.getState().continuity.selection)}`,
      `Component instances: ${JSON.stringify(design === null ? [] : Object.values(design.layers).filter((layer) => layer.kind === "component-instance"))}`,
      `Comboboxes: ${JSON.stringify([...document.querySelectorAll<HTMLElement>("[role=combobox]")].map((item) => ({ label: item.getAttribute("aria-label"), labelledBy: item.getAttribute("aria-labelledby"), text: item.textContent?.trim() })))}`,
      `Visible UI: ${(document.body.innerText ?? document.body.textContent ?? "").slice(-1800)}`,
    ].join("\n");
  }
});
