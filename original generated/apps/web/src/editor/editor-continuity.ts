import type {
  AuthoredComponentInstanceLayer,
  AuthoredDesignLayerRecord,
  AuthoredTextLayer,
} from "../models/authored-design";
import type {
  ComponentDefinitionIdentity,
  DesignRect,
  DesignPoint,
} from "../models/design-primitives";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type { BrowserEditorContinuityProjection } from "../models/runtime-projections";
import {
  panelLayoutWithVisibleAnchor,
  panelsWithLeftView,
} from "./editor-panel-layout";
import { globalStylingTokens } from "../theme/editor-ui";
import { useEditorUiStore } from "../state/useEditorUiStore";
import { SharedTextLayoutRules } from "../../../../packages/design-core/text/shared-text-layout-rules";

interface AffineTransform {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

interface ContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  hasPoint: boolean;
}

const identityTransform: AffineTransform = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  e: 0,
  f: 0,
};

function composeTransform(
  parent: AffineTransform,
  layer: AuthoredDesignLayerRecord,
): AffineTransform {
  const radians = (layer.transform.rotationDegrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);

  return {
    a: parent.a * cosine + parent.c * sine,
    b: parent.b * cosine + parent.d * sine,
    c: -parent.a * sine + parent.c * cosine,
    d: -parent.b * sine + parent.d * cosine,
    e: parent.a * layer.transform.x + parent.c * layer.transform.y + parent.e,
    f: parent.b * layer.transform.x + parent.d * layer.transform.y + parent.f,
  };
}

function transformPoint(
  transform: AffineTransform,
  point: DesignPoint,
): DesignPoint {
  return {
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  };
}

function rectanglePoints(width: number, height: number): DesignPoint[] {
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
}

const sharedTextLayoutRules = new SharedTextLayoutRules();

function measureTextBounds(layer: AuthoredTextLayer): DesignPoint[] {
  if (layer.text.length === 0) {
    return [];
  }

  const bounds = sharedTextLayoutRules.measureTextDraft(layer, layer.text).bounds;
  return rectanglePoints(bounds.width, bounds.height);
}

function localContentPoints(
  layer: AuthoredDesignLayerRecord,
  design: DesignCompositionSnapshot,
): DesignPoint[] {
  switch (layer.kind) {
    case "frame":
    case "component-definition":
    case "rectangle":
    case "ellipse":
    case "polygon":
    case "image":
      return rectanglePoints(layer.size.width, layer.size.height);

    case "line":
      return [layer.start, layer.end];

    case "vector-path":
      return layer.subpaths.flatMap((subpath) =>
        subpath.anchors.flatMap((anchor) => [
          anchor.point,
          ...(anchor.incomingHandle === null ? [] : [anchor.incomingHandle]),
          ...(anchor.outgoingHandle === null ? [] : [anchor.outgoingHandle]),
        ]),
      );

    case "text":
      return measureTextBounds(layer);

    case "component-instance": {
      const bounds = resolveComponentInstanceBounds(design, layer);
      return rectanglePoints(bounds.width, bounds.height);
    }

    case "group":
    case "boolean":
    case "mask-group":
      return [];
  }
}

function resolveComponentInstanceBounds(
  design: DesignCompositionSnapshot,
  instance: AuthoredComponentInstanceLayer,
): DesignRect {
  const component = instance.component;
  const definitionId: ComponentDefinitionIdentity | undefined =
    component.kind === "definition"
      ? component.definitionId
      : Object.values(design.variantFamilies).find(
          (family) => family.familyId === component.familyId,
        )?.definitionIdsByMemberId[component.memberId];
  if (definitionId === undefined) {
    throw new Error("Component instance has no resolvable definition.");
  }

  const definition = Object.values(design.componentDefinitions).find(
    (candidate) => candidate.definitionId === definitionId,
  );
  const rootLayer =
    definition === undefined ? undefined : design.layers[definition.rootLayerId];
  if (rootLayer === undefined || rootLayer.kind !== "component-definition") {
    throw new Error("Component definition has no authored component root.");
  }

  return {
    x: 0,
    y: 0,
    width: rootLayer.size.width,
    height: rootLayer.size.height,
  };
}

function includePoint(bounds: ContentBounds, point: DesignPoint): void {
  bounds.minX = Math.min(bounds.minX, point.x);
  bounds.minY = Math.min(bounds.minY, point.y);
  bounds.maxX = Math.max(bounds.maxX, point.x);
  bounds.maxY = Math.max(bounds.maxY, point.y);
  bounds.hasPoint = true;
}

function pageContentBounds(
  design: DesignCompositionSnapshot,
  pageId: BrowserEditorContinuityProjection["activePageId"],
): ContentBounds {
  const bounds: ContentBounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    hasPoint: false,
  };
  const pageLayers = Object.values(design.layers).filter(
    (layer) => layer.pageId === pageId,
  );
  const childrenByParent = new Map<string, AuthoredDesignLayerRecord[]>();

  for (const layer of pageLayers) {
    if (layer.parentLayerId === null) {
      continue;
    }

    const siblings = childrenByParent.get(layer.parentLayerId) ?? [];
    siblings.push(layer);
    childrenByParent.set(layer.parentLayerId, siblings);
  }

  const visit = (
    layer: AuthoredDesignLayerRecord,
    parentTransform: AffineTransform,
    parentVisible: boolean,
  ): void => {
    if (!parentVisible || !layer.visible || layer.opacityPercent === 0) {
      return;
    }

    const transform = composeTransform(parentTransform, layer);

    for (const point of localContentPoints(layer, design)) {
      includePoint(bounds, transformPoint(transform, point));
    }

    for (const child of childrenByParent.get(layer.layerId) ?? []) {
      visit(child, transform, true);
    }
  };

  for (const layer of pageLayers) {
    if (layer.parentLayerId === null) {
      visit(layer, identityTransform, true);
    }
  }

  return bounds;
}

function fittedPageView(
  design: DesignCompositionSnapshot,
  pageId: BrowserEditorContinuityProjection["activePageId"],
): BrowserEditorContinuityProjection["view"] {
  const bounds = pageContentBounds(design, pageId);

  if (!bounds.hasPoint) {
    return {
      center: { x: 0, y: 0 },
      zoomPercent: 100,
    };
  }

  const toolbarHeight = Number.parseFloat(
    globalStylingTokens[":root"]["--df-toolbar-height"],
  );
  const availableWidth = 1440 - 240 - 320;
  const availableHeight = 900 - toolbarHeight;
  const contentWidth = bounds.maxX - bounds.minX;
  const contentHeight = bounds.maxY - bounds.minY;
  const zoomPercent = Math.min(
    800,
    Math.max(
      10,
      Math.min(
        (availableWidth / contentWidth) * 100,
        (availableHeight / contentHeight) * 100,
      ),
    ),
  );

  return {
    center: {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    },
    zoomPercent,
  };
}

export class EditorContinuity {
  initializeOpenedDocument(design: DesignCompositionSnapshot): void {
    const state = useEditorUiStore.getState();
    const firstPage = design.pages[0];

    if (firstPage === undefined) {
      if (
        state.continuity.activePageId === undefined &&
        state.continuity.view !== undefined
      ) {
        return;
      }

      useEditorUiStore.setState((current) => ({
        continuity: {
          ...current.continuity,
          activePageId: undefined,
          selection: [],
          activeTool: "select",
          mode: "design",
          view: { center: { x: 0, y: 0 }, zoomPercent: 100 },
          panels: {
            leftOpen: true,
            rightOpen: true,
            leftWidth: 240,
            rightWidth: 320,
            leftView: "layers",
          },
          expandedLayerIds: [],
        },
      }));
      return;
    }

    if (state.continuity.activePageId !== undefined) {
      return;
    }

    const view = fittedPageView(design, firstPage.pageId);

    // 
    useEditorUiStore.setState((current) => ({
      continuity: {
        ...current.continuity,
        activePageId: firstPage.pageId,
        selection: [],
        activeTool: "select",
        mode: "design",
        view,
        panels: {
          leftOpen: true,
          rightOpen: true,
          leftWidth: 240,
          rightWidth: 320,
          leftView: "layers",
        },
        expandedLayerIds: [],
      },
    }));
  }

  setPanelLayout(
    panels: BrowserEditorContinuityProjection["panels"],
    viewAnchor: DesignPoint,
  ): void {
    // 
    useEditorUiStore.setState((state) => {
      const view = state.continuity.view;

      if (view === undefined) {
        throw new Error("Editor view must be initialized before panel layout changes.");
      }

      return {
        continuity: {
          ...state.continuity,
          ...panelLayoutWithVisibleAnchor(
            { ...state.continuity, view },
            panels,
            viewAnchor,
          ),
        },
      };
    });
  }

  setPanelCollapsed(panelId: "left" | "right", collapsed: boolean): void {
    useEditorUiStore.setState((state) => {
      const openKey = panelId === "left" ? "leftOpen" : "rightOpen";
      const open = !collapsed;

      if (state.continuity.panels[openKey] === open) {
        return state;
      }

      return {
        continuity: {
          ...state.continuity,
          panels: { ...state.continuity.panels, [openKey]: open },
        },
      };
    });
  }

  setLeftPanelView(
    leftView: BrowserEditorContinuityProjection["panels"]["leftView"],
  ): void {
    useEditorUiStore.setState((state) => {
      if (state.continuity.panels.leftView === leftView) {
        return state;
      }

      return {
        continuity: {
          ...state.continuity,
          panels: panelsWithLeftView(state.continuity.panels, leftView),
        },
      };
    });
  }
}

//
