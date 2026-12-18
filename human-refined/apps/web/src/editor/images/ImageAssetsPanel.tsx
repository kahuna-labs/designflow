import { FeedbackAlert as Alert } from "../../components/FeedbackAlert";
import { VirtualRows } from "../../components/VirtualRows";
import { CompactPropertyField as TextField } from "../components/CompactPropertyField";
import { EditorCommandButton as Button } from "../components/EditorCommandButton";
import {
  Box,
  CircularProgress,
  Divider,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  MenuItem,
  Select,
  Stack,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from "@mui/material";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ChangeEvent,
  DragEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
} from "react";

import type { ImageAssetOperationState } from "../../contracts/operation-state";
import type {
  DocumentImageAssetsTransportResponse,
  ImageSourceDescriptorTransportResponse,
} from "../../contracts/image-transport";
import type { RuntimeIssue } from "../../contracts/http";
import type {
  AuthoredDocumentIdentity,
  AuthoredDesignLayerIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ImageSourceIdentity,
  LogicalComponentDescendantIdentity,
  SrgbColor,
} from "../../models/design-primitives";
import type { AuthoredComponentDefinitionLayer } from "../../models/authored-design";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import type {
  ComponentAssetPanelRuntimeProjection,
  DocumentImageAssetCollectionProjection,
  EditorLayerSelectionReference,
} from "../../models/runtime-projections";
import { CanvasEditingController as CanvasEditingControllerBindings } from "../canvas/CanvasEditingController";
import { ReusableComponentProcessor } from "../components/reusable-component-processor";
import { ImageAssetInterface } from "../../data/api/image-asset-interface";
import { ImageAssetOperation } from "./image-asset-operation";
import { useDesignStore } from "../../state/useDesignStore";
import {
  editorUiStoreAccess,
  useEditorUiStore,
} from "../../state/useEditorUiStore";

type UploadIntent = Extract<
  ImageAssetOperationState,
  { state: "uploading" }
>["intent"];

type PreviewState = "loading" | "ready" | "failed";

type ComponentAssetIdentity =
  ComponentAssetPanelRuntimeProjection["assetId"];

const imageAssetQueryKey = (documentId: AuthoredDocumentIdentity) =>
  ["document_assets", documentId] as const;
const imageAssetOperation = new ImageAssetOperation();

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  throw error;
}

function colorCss(color: SrgbColor): string {
  return `rgba(${Math.round(color.red * 255)}, ${Math.round(
    color.green * 255,
  )}, ${Math.round(color.blue * 255)}, ${color.alpha})`;
}

function imageDescriptorOrder(
  assets: ImageSourceDescriptorTransportResponse[],
): ImageSourceDescriptorTransportResponse[] {
  return [...assets].sort(
    (left, right) =>
      left.filename.localeCompare(right.filename, undefined, {
        sensitivity: "base",
      }) || left.sourceId.localeCompare(right.sourceId),
  );
}

function componentAssetName(
  asset: ComponentAssetPanelRuntimeProjection,
): string {
  return asset.name;
}

function sortFilteredComponentAssets(
  assets: ComponentAssetPanelRuntimeProjection[],
): ComponentAssetPanelRuntimeProjection[] {
  return [...assets].sort(
    (left, right) =>
      componentAssetName(left).localeCompare(componentAssetName(right), undefined, {
        sensitivity: "base",
      }) || left.assetId.localeCompare(right.assetId),
  );
}

function filterComponentAssets(
  searchText: string,
  assets: ComponentAssetPanelRuntimeProjection[],
): ComponentAssetPanelRuntimeProjection[] {
  const search = searchText.trim().toLocaleLowerCase();

  if (search === "") {
    return sortFilteredComponentAssets(assets);
  }

  return sortFilteredComponentAssets(
    assets.filter((asset) => {
      const matchesName = componentAssetName(asset)
        .toLocaleLowerCase()
        .includes(search);

      return (
        matchesName ||
        (asset.kind === "variant-family" &&
          asset.members.some((member) =>
            member.value.toLocaleLowerCase().includes(search),
          ))
      );
    }),
  );
}

// 
function readComponentAssets(
  design: DesignCompositionSnapshot,
): ComponentAssetPanelRuntimeProjection[] {
  const definitions: ComponentAssetPanelRuntimeProjection[] = Object.values(
    design.componentDefinitions,
  ).map((definition) => {
    const root = Object.values(design.layers).find(
      (layer) => layer.layerId === definition.rootLayerId,
    );

    if (root === undefined || root.kind !== "component-definition") {
      throw new TypeError(
        `Component definition ${definition.definitionId} has no authored definition root.`,
      );
    }

    return {
      kind: "component-definition",
      assetId: definition.definitionId,
      definitionId: definition.definitionId,
      name: root.name,
    };
  });

  const families: ComponentAssetPanelRuntimeProjection[] = Object.values(
    design.variantFamilies,
  ).map((family) => {
    if (
      !Object.prototype.hasOwnProperty.call(
        family.memberValues,
        family.defaultMemberId,
      )
    ) {
      throw new TypeError(
        `Variant family ${family.familyId} has no value for its default member.`,
      );
    }

    return {
      kind: "variant-family",
      assetId: family.familyId,
      familyId: family.familyId,
      name: family.name,
      propertyName: family.propertyName,
      defaultMemberId: family.defaultMemberId,
      members: Object.entries(family.memberValues)
        .map(([memberId, value]) => ({
          memberId: memberId as ComponentVariantMemberIdentity,
          value,
        }))
        .sort(
          (left, right) =>
            left.value.localeCompare(right.value, undefined, {
              sensitivity: "base",
            }) || left.memberId.localeCompare(right.memberId),
        ),
    };
  });

  return sortFilteredComponentAssets([...definitions, ...families]);
}

function captureImageOperationIntentInStore(intent: UploadIntent): void {
  if (intent.kind === "replacement") {
    imageAssetOperation.captureImageOperationIntent({
      kind: "replace",
      documentId: intent.documentId,
      layerId: intent.layerId,
    });
    return;
  }

  const draft = useDesignStore.getState().getOpenDesignDraftProjection();

  if (draft === null || draft.documentId !== intent.documentId) {
    throw new Error(
      "The captured image operation requires its target document to be open.",
    );
  }

  if (intent.kind === "canvas-placement") {
    if (
      !draft.currentDesign.pages.some((page) => page.pageId === intent.pageId)
    ) {
      throw new Error(
        `The captured image placement page ${intent.pageId} does not exist.`,
      );
    }

    const parent =
      intent.parentLayerId === null
        ? undefined
        : Object.values(draft.currentDesign.layers).find(
        (layer) => layer.layerId === intent.parentLayerId,
      );
    if (
      intent.parentLayerId !== null &&
      (parent === undefined ||
        parent.pageId !== intent.pageId ||
        parent.locked ||
        (parent.kind !== "frame" &&
          parent.kind !== "component-definition" &&
          parent.kind !== "group"))
    ) {
      throw new Error("The captured image placement parent is unavailable.");
    }

    const siblings = Object.values(draft.currentDesign.layers).filter(
      (layer) =>
        layer.pageId === intent.pageId &&
        layer.parentLayerId === intent.parentLayerId,
    );
    if (
      !Number.isSafeInteger(intent.insertionIndex) ||
      intent.insertionIndex < 0 ||
      intent.insertionIndex > siblings.length
    ) {
      throw new Error("The captured image insertion position is unavailable.");
    }
  }

  editorUiStoreAccess.setImageAssetOperation({
    state: "uploading",
    intent,
  });
}

function clearCapturedImageOperation(intent: UploadIntent): void {
  const operation = useEditorUiStore.getState().imageAssetOperation;
  const matchingOperation =
    operation !== null &&
    operation.state === "uploading" &&
    operation.intent === intent;

  if (!matchingOperation) {
    return;
  }

  if (intent.kind === "replacement") {
    imageAssetOperation.cancelReplacementIntent();
    return;
  }

  editorUiStoreAccess.setImageAssetOperation(null);
}

function ComponentDefinitionPreview({
  root,
}: {
  root: AuthoredComponentDefinitionLayer;
}): ReactElement {
  const gradientId = useMemo(
    () => `component-preview-${globalThis.crypto.randomUUID()}`,
    [],
  );
  const background = root.background;
  const backgroundPaint =
    background === null || !background.enabled
      ? "none"
      : background.kind === "solid"
        ? colorCss(background.color)
        : `url(#${gradientId})`;

  return (
    <svg
      aria-label={`${root.name} component preview`}
      viewBox={`0 0 ${root.size.width} ${root.size.height}`}
      preserveAspectRatio="xMidYMid meet"
      width="100%"
      height="54"
      role="img"
    >
      {background?.kind === "linear-gradient" && background.enabled ? (
        <defs>
          <linearGradient
            id={gradientId}
            gradientUnits="userSpaceOnUse"
            x1={background.start.x}
            y1={background.start.y}
            x2={background.end.x}
            y2={background.end.y}
          >
            {background.stops.map((stop, index) => (
              <stop
                key={`${stop.positionPercent}:${index}`}
                offset={`${stop.positionPercent}%`}
                stopColor={colorCss(stop.color)}
              />
            ))}
          </linearGradient>
        </defs>
      ) : null}
      <rect
        width={root.size.width}
        height={root.size.height}
        rx={root.cornerRadius}
        fill={backgroundPaint}
        stroke={root.stroke === null || root.stroke.enabled === false ? "none" : colorCss(root.stroke.color)}
        strokeWidth={root.stroke?.width}
      />
    </svg>
  );
}

function readVariantFamilyMemberPreviewRoot(
  design: DesignCompositionSnapshot,
  familyId: ComponentVariantFamilyIdentity,
  memberId: ComponentVariantMemberIdentity,
): AuthoredComponentDefinitionLayer {
  const family = design.variantFamilies[familyId];
  const definitionId = family?.definitionIdsByMemberId[memberId];
  const definition =
    definitionId === undefined
      ? undefined
      : design.componentDefinitions[definitionId];
  const root =
    definition === undefined
      ? undefined
      : design.layers[definition.rootLayerId];

  if (
    family === undefined ||
    family.familyId !== familyId ||
    !Object.prototype.hasOwnProperty.call(family.memberValues, memberId) ||
    definitionId === undefined ||
    definition === undefined ||
    definition.definitionId !== definitionId ||
    root === undefined ||
    root.kind !== "component-definition" ||
    root.definitionId !== definitionId
  ) {
    throw new TypeError(
      `Variant family ${familyId} member ${memberId} has no authored preview definition.`,
    );
  }

  return root;
}

function AuthorizedImageThumbnail({
  sourceId,
  mediaType,
  imageAssets,
  onStateChange,
}: {
  sourceId: ImageSourceIdentity;
  mediaType: ImageSourceDescriptorTransportResponse["mediaType"];
  imageAssets: ImageAssetInterface;
  onStateChange(
    sourceId: ImageSourceIdentity,
    state: PreviewState,
    failureMessage?: string,
  ): void;
}): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [state, setState] = useState<PreviewState>("loading");
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    const canvas = canvasRef.current; if (canvas === null) return;
    if (typeof IntersectionObserver === "undefined") { setNearViewport(true); return; }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setNearViewport(true); observer.disconnect(); } }, { rootMargin: "160px" });
    observer.observe(canvas); return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!nearViewport) return;
    let active = true;
    let bitmap: ImageBitmap | null = null;

    setState("loading");
    onStateChange(sourceId, "loading");

    const loadAuthorizedPreview = async (): Promise<void> => {
      const content = await imageAssets.readThumbnailBytes(sourceId);

      if (content.sourceId !== sourceId) {
        throw new Error(
          "The authorized image content belongs to a different source.",
        );
      }

      const imageBytes = new Uint8Array(content.bytes.byteLength);
      imageBytes.set(content.bytes);
      bitmap = await createImageBitmap(
        new Blob([imageBytes], { type: content.mediaType }),
      );

      if (!active) {
        bitmap.close();
        bitmap = null;
        return;
      }

      const canvas = canvasRef.current;

      if (canvas === null) {
        throw new Error("The image preview canvas is unavailable.");
      }

      const context = canvas.getContext("2d");

      if (context === null) {
        throw new Error("The image preview canvas has no 2D context.");
      }

      const width = canvas.width;
      const height = canvas.height;
      const scale = Math.min(width / bitmap.width, height / bitmap.height);
      const drawWidth = bitmap.width * scale;
      const drawHeight = bitmap.height * scale;

      context.clearRect(0, 0, width, height);
      context.fillStyle = "#e7e9ef";
      context.fillRect(0, 0, width, height);
      context.drawImage(
        bitmap,
        (width - drawWidth) / 2,
        (height - drawHeight) / 2,
        drawWidth,
        drawHeight,
      );

      bitmap.close();
      bitmap = null;
      setState("ready");
      onStateChange(sourceId, "ready");
    };

    void loadAuthorizedPreview().catch((error: unknown) => {
      if (!active) {
        return;
      }

      setState("failed");
      onStateChange(
        sourceId,
        "failed",
        error instanceof Error
          ? error.message
          : "The authorized image preview is unavailable.",
      );
    });

    return () => {
      active = false;
      bitmap?.close();
      bitmap = null;
    };
  }, [imageAssets, mediaType, onStateChange, sourceId, nearViewport]);

  return (
    <Box
      sx={{
        position: "relative",
        display: "grid",
        width: 80,
        height: 54,
        flex: "0 0 80px",
        placeItems: "center",
        overflow: "hidden",
        border: "1px solid",
        borderColor: "divider",
        borderRadius: 0.5,
        bgcolor: "#e7e9ef",
      }}
    >
      <canvas
        ref={canvasRef}
        width={160}
        height={108}
        aria-label={
          state === "ready"
            ? "Authorized image preview"
            : state === "failed"
              ? "Image preview unavailable"
              : "Loading authorized image preview"
        }
        style={{
          display: state === "ready" ? "block" : "none",
          width: 80,
          height: 54,
        }}
      />
      {state === "loading" ? (
        <CircularProgress size={18} aria-label="Loading image preview" />
      ) : null}
      {state === "failed" ? (
        <Typography variant="caption" color="text.secondary">
          Preview unavailable
        </Typography>
      ) : null}
    </Box>
  );
}

const ImageAssetsPanelComponent = function ImageAssetsPanel({ category, onCategoryChange }: {
  category?: "images" | "components";
  onCategoryChange?(category: "images" | "components"): void;
} = {}): ReactElement {
  const queryClient = useQueryClient();
  const draft = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );
  const currentDesign = draft?.currentDesign ?? null;
  const documentId = draft?.documentId ?? null;
  const continuity = useEditorUiStore((state) => state.continuity);
  const selectedComponentAssetId = continuity.selectedComponentAssetId;
  const pendingComponentVariant = useEditorUiStore(
    (state) => state.pendingComponentVariant,
  );
  const imageOperation = useEditorUiStore(
    (state) => state.imageAssetOperation,
  );

  const imageAssetInterface = useMemo(
    () => new ImageAssetInterface(),
    [],
  );
  const reusableComponentProcessor = useMemo(
    () => new ReusableComponentProcessor(imageAssetInterface),
    [imageAssetInterface],
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageScrollRef = useRef<HTMLDivElement | null>(null);
  const componentScrollRef = useRef<HTMLDivElement | null>(null);
  const removalRequestsInFlight = useRef(new Set<string>());

  const [localTab, setLocalTab] = useState<"images" | "components">("images");
  const activeTab = category ?? localTab;
  const [componentSearch, setComponentSearch] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [previewStates, setPreviewStates] = useState<
    Record<string, PreviewState>
  >({});
  const [pendingRemovals, setPendingRemovals] = useState<Set<string>>(
    () => new Set(),
  );
  const [draggedImageSourceId, setDraggedImageSourceId] =
    useState<ImageSourceIdentity | null>(null);

  const imageQuery = useQuery({
    queryKey: ["document_assets", documentId],
    enabled: documentId !== null,
    queryFn: async (): Promise<DocumentImageAssetsTransportResponse> => {
      if (documentId === null) {
        throw new Error(
          "Document image assets cannot be queried without an open document.",
        );
      }

      const requestedDocumentId = documentId;
      return imageAssetInterface.listDocumentSources(requestedDocumentId);
    },
  });

  const componentAssets = useMemo(
    () =>
      currentDesign === null
        ? []
        : readComponentAssets(currentDesign),
    [currentDesign],
  );

  const filteredComponentAssets = useMemo(
    () => filterComponentAssets(componentSearch, componentAssets),
    [componentAssets, componentSearch],
  );

  const imageCollectionProjection =
    useMemo<DocumentImageAssetCollectionProjection | null>(() => {
      if (documentId === null) {
        return null;
      }

      const response = imageQuery.data;

      if (response !== undefined) {
        if (response.documentId !== documentId) {
          throw new Error(
            "The image collection response belongs to a different document.",
          );
        }

        return {
          documentId,
          state: "available",
          assets: imageDescriptorOrder(response.assets).map((asset) => ({
            ...asset,
            previewState: previewStates[asset.sourceId] ?? "loading",
          })),
        };
      }

      if (imageQuery.isError) {
        return {
          documentId,
          state: "unavailable",
          assets: [],
        };
      }

      return {
        documentId,
        state: "loading",
        assets: [],
      };
    }, [documentId, imageQuery.data, imageQuery.isError, previewStates]);

  const onPreviewStateChange = useCallback(
    (
      sourceId: ImageSourceIdentity,
      state: PreviewState,
      failureMessage?: string,
    ): void => {
      setPreviewStates((previous) => ({
        ...previous,
        [sourceId]: state,
      }));
      if (failureMessage !== undefined) {
        setFeedback(
          `Image preview for source ${sourceId} is unavailable: ${failureMessage}`,
        );
      }
      if (documentId !== null) {
        imageAssetInterface.projectSourcePreviewState(
          documentId,
          sourceId,
          state,
        );
      }
    },
    [documentId, imageAssetInterface],
  );

  const captureImageOperationIntent = useCallback(
    (intent: UploadIntent): void => {
      captureImageOperationIntentInStore(intent);
      setFeedback(null);
    },
    [],
  );

  const clearRemovalGuard = useCallback(
    (
      targetDocumentId: AuthoredDocumentIdentity,
      sourceId: ImageSourceIdentity,
    ): void => {
      const key = JSON.stringify([targetDocumentId, sourceId]);
      removalRequestsInFlight.current.delete(key);
      setPendingRemovals((previous) => {
        if (!previous.has(key)) {
          return previous;
        }

        const next = new Set(previous);
        next.delete(key);
        return next;
      });
    },
    [],
  );

  const reconcileAcceptedSource = useCallback(
    async (
      intent: UploadIntent,
      descriptor: ImageSourceDescriptorTransportResponse,
    ): Promise<void> => {
      try {
        await imageAssetInterface.reconcileAcceptedDescriptor(
          descriptor,
          intent,
          intent.kind === "canvas-placement"
            ? (sourceId, placement) =>
                CanvasEditingControllerBindings.commitImageComposition(
                  sourceId,
                  placement,
                )
            : undefined,
        );
      } finally {
        await queryClient.invalidateQueries({
          queryKey: imageAssetQueryKey(intent.documentId),
        });
      }
    },
    [imageAssetInterface, queryClient],
  );

  const uploadCapturedFile = useCallback(
    async (file: File, intent: UploadIntent): Promise<void> => {
      let activeIntent = intent;
      let replacementTarget: {
        documentId: AuthoredDocumentIdentity;
        layerId: AuthoredDesignLayerIdentity;
      } | null = null;

      if (intent.kind === "replacement") {
        replacementTarget = imageAssetOperation.beginReplacementUpload(file);

        if (replacementTarget === null) {
          setFeedback(
            "A replacement upload is already in progress for this image.",
          );
          imageAssetOperation.cancelReplacementIntent();
          return;
        }

        activeIntent = {
          kind: "replacement",
          documentId: replacementTarget.documentId,
          layerId: replacementTarget.layerId,
        };
      }

      editorUiStoreAccess.setImageAssetOperation({
        state: "uploading",
        intent: activeIntent,
      });
      setFeedback(null);

      try {
        const descriptor = await imageAssetInterface.uploadSource(
          file,
          activeIntent.documentId,
          activeIntent,
        );
        await reconcileAcceptedSource(activeIntent, descriptor);
      } catch (error: unknown) {
        setFeedback(errorMessage(error));
      } finally {
        if (replacementTarget !== null) {
          imageAssetOperation.settleReplacementUpload(replacementTarget);
        } else {
          clearCapturedImageOperation(activeIntent);
        }
      }
    },
    [
      clearCapturedImageOperation,
      imageAssetInterface,
      reconcileAcceptedSource,
    ],
  );

  const handleFileSelection = useCallback(
    async (file: File): Promise<void> => {
      const operation = useEditorUiStore.getState().imageAssetOperation;

      if (operation === null || operation.state !== "uploading") {
        setFeedback(
          "The selected image has no captured upload or replacement intent.",
        );
        return;
      }

      await uploadCapturedFile(file, operation.intent);
    },
    [uploadCapturedFile],
  );

  const onReplacementFileSelection = useCallback(
    async (file?: File): Promise<void> => {
      const operation = useEditorUiStore.getState().imageAssetOperation;

      if (file === undefined) {
        imageAssetOperation.beginReplacementUpload(undefined);
        return;
      }

      if (
        operation === null ||
        operation.state !== "uploading" ||
        operation.intent.kind !== "replacement"
      ) {
        setFeedback(
          "Replacement selection requires its captured document and image-layer target.",
        );
        return;
      }

      await uploadCapturedFile(file, operation.intent);
    },
    [uploadCapturedFile],
  );

  const cancelFileSelection = useCallback((): void => {
    const operation = useEditorUiStore.getState().imageAssetOperation;

    if (operation === null || operation.state !== "uploading") {
      return;
    }

    if (operation.intent.kind === "replacement") {
      imageAssetOperation.beginReplacementUpload(undefined);
    } else {
      clearCapturedImageOperation(operation.intent);
    }
  }, [clearCapturedImageOperation]);

  useEffect(() => {
    const input = fileInputRef.current;

    if (input === null) {
      return;
    }

    input.addEventListener("cancel", cancelFileSelection);
    return () => input.removeEventListener("cancel", cancelFileSelection);
  }, [cancelFileSelection]);

  const onFileSelection = useCallback(
    (event: ChangeEvent<HTMLInputElement>): void => {
      const file = event.currentTarget.files?.item(0) ?? undefined;
      event.currentTarget.value = "";

      if (file === undefined) {
        cancelFileSelection();
        return;
      }

      const operation = useEditorUiStore.getState().imageAssetOperation;

      if (operation === null || operation.state !== "uploading") {
        setFeedback(
          "The selected image has no captured upload or replacement intent.",
        );
        return;
      }

      if (operation.intent.kind === "replacement") {
        void onReplacementFileSelection(file);
        return;
      }

      void handleFileSelection(file);
    },
    [
      cancelFileSelection,
      handleFileSelection,
      onReplacementFileSelection,
    ],
  );

  const beginAssetImportSelection = useCallback((): void => {
    if (documentId === null) {
      setFeedback("Open a design document before importing an image.");
      return;
    }

    const intent: UploadIntent = {
      kind: "asset-import",
      documentId,
    };
    captureImageOperationIntent(intent);

    const input = fileInputRef.current;

    if (input === null) {
      throw new Error("The image file input is unavailable.");
    }

    input.click();
  }, [captureImageOperationIntent, documentId]);

  // 
  const handleFileDrop = useCallback(
    async (event: DragEvent<HTMLElement>): Promise<void> => {
      event.preventDefault();
      event.stopPropagation();

      if (documentId === null) {
        setFeedback("Open a design document before importing an image.");
        return;
      }

      const files = Array.from(event.dataTransfer.files);

      for (const file of files) {
        const intent: UploadIntent = {
          kind: "asset-import",
          documentId,
        };
        captureImageOperationIntent(intent);
        await uploadCapturedFile(file, intent);
      }
    },
    [captureImageOperationIntent, documentId, uploadCapturedFile],
  );

  const onFileDrop = useCallback(
    (event: DragEvent<HTMLElement>): void => {
      if (event.dataTransfer.files.length === 0) {
        return;
      }

      void handleFileDrop(event);
    },
    [handleFileDrop],
  );

  // 
  const reconcileRemovalResult = useCallback(
    (
      result: { ok: boolean; issue?: RuntimeIssue },
      targetDocumentId: AuthoredDocumentIdentity,
      sourceId: ImageSourceIdentity,
    ): void => {
      clearRemovalGuard(targetDocumentId, sourceId);

      if (!result.ok) {
        const issue = result.issue;

        if (issue === undefined) {
          throw new Error(
            "A failed image-source removal did not include its required issue.",
          );
        }

        setFeedback(issue.message);
        return;
      }

      const key = imageAssetQueryKey(targetDocumentId);
      const current =
        queryClient.getQueryData<DocumentImageAssetsTransportResponse>(key);

      if (current !== undefined) {
        if (current.documentId !== targetDocumentId) {
          throw new Error(
            "The cached image collection belongs to a different document.",
          );
        }

        if (current.assets.some((asset) => asset.sourceId === sourceId)) {
          queryClient.setQueryData<DocumentImageAssetsTransportResponse>(
            key,
            {
              ...current,
              assets: imageDescriptorOrder(
                current.assets.filter((asset) => asset.sourceId !== sourceId),
              ),
            },
          );
        }
      }

      void queryClient.invalidateQueries({ queryKey: key });
    },
    [clearRemovalGuard, queryClient],
  );

  const onRemoveSourceControlClick = useCallback(
    async (
      targetDocumentId: AuthoredDocumentIdentity,
      sourceId: ImageSourceIdentity,
    ): Promise<void> => {
      const key = JSON.stringify([targetDocumentId, sourceId]);

      if (removalRequestsInFlight.current.has(key)) {
        return;
      }

      removalRequestsInFlight.current.add(key);
      setPendingRemovals((previous) => new Set(previous).add(key));
      setFeedback(null);

      try {
        await imageAssetInterface.removeSource(sourceId, targetDocumentId);
      } catch (error: unknown) {
        setFeedback(errorMessage(error));
        clearRemovalGuard(targetDocumentId, sourceId);
        return;
      }

      reconcileRemovalResult(
        { ok: true },
        targetDocumentId,
        sourceId,
      );
    },
    [
      clearRemovalGuard,
      imageAssetInterface,
      reconcileRemovalResult,
    ],
  );

  // 
  const beginAssetDrag = useCallback(
    (
      sourceId: ImageSourceIdentity,
      event: DragEvent<HTMLElement>,
    ): void => {
      const asset = imageCollectionProjection?.assets.find(
        (candidate) => candidate.sourceId === sourceId,
      );

      if (asset === undefined || asset.previewState !== "ready") {
        event.preventDefault();
        setFeedback("Only an image with ready authorized content can be dragged.");
        return;
      }

      event.dataTransfer.setData(
        "application/x-designflow-image-source",
        sourceId,
      );
      event.dataTransfer.effectAllowed = "copy";
      setDraggedImageSourceId(sourceId);
    },
    [imageCollectionProjection],
  );

  const onAssetDragStart = useCallback(
    (
      sourceId: ImageSourceIdentity,
      event: DragEvent<HTMLElement>,
    ): void => {
      beginAssetDrag(sourceId, event);
    },
    [beginAssetDrag],
  );

  // 
  const requestAssetInsertion = useCallback(
    async (sourceId: ImageSourceIdentity): Promise<void> => {
      const asset = imageCollectionProjection?.assets.find(
        (candidate) => candidate.sourceId === sourceId,
      );

      if (asset === undefined || asset.previewState !== "ready") {
        setFeedback("The image source is not ready for insertion.");
        return;
      }

      if (
        documentId === null ||
        currentDesign === null ||
        continuity.activePageId === undefined ||
        continuity.view === undefined ||
        !currentDesign.pages.some(
          (page) => page.pageId === continuity.activePageId,
        )
      ) {
        setFeedback("The active canvas placement context is unavailable.");
        return;
      }

      try {
        await CanvasEditingControllerBindings.commitImageComposition(sourceId, {
          documentId,
          pageId: continuity.activePageId,
          position: continuity.view.center,
        });
        setFeedback(null);
      } catch (error: unknown) {
        setFeedback(
          error instanceof Error
            ? error.message
            : "The image could not be placed.",
        );
      }
    },
    [
      continuity.activePageId,
      continuity.view,
      currentDesign,
      documentId,
      imageCollectionProjection,
    ],
  );

  const selectedImageLayer = useMemo(() => {
    if (currentDesign === null || continuity.selection?.length !== 1) {
      return undefined;
    }

    const selected = continuity.selection[0];

    if (selected === undefined || selected.kind !== "authored-layer") {
      return undefined;
    }

    return Object.values(currentDesign.layers).find(
      (layer) =>
        layer.layerId === selected.layerId && layer.kind === "image",
    );
  }, [continuity.selection, currentDesign]);

  const openReplacementPicker = useCallback((): void => {
    if (documentId === null || selectedImageLayer === undefined) {
      setFeedback("Select an image layer in the open document before replacing it.");
      return;
    }

    const intent: UploadIntent = {
      kind: "replacement",
      documentId,
      layerId: selectedImageLayer.layerId,
    };
    captureImageOperationIntent(intent);

    const input = fileInputRef.current;

    if (input === null) {
      throw new Error("The image file input is unavailable.");
    }

    input.click();
  }, [
    captureImageOperationIntent,
    documentId,
    selectedImageLayer,
  ]);

  const selectComponentAsset = useCallback(
    (assetId: ComponentAssetIdentity): boolean => {
      if (!componentAssets.some((asset) => asset.assetId === assetId)) {
        setFeedback(`Component asset ${assetId} is no longer available.`);
        return false;
      }

      if (!editorUiStoreAccess.setSelectedComponentAsset(assetId, componentAssets)) {
        setFeedback(`Component asset ${assetId} is no longer available.`);
        return false;
      }

      setFeedback(null);
      return true;
    },
    [componentAssets],
  );

  // 
  const handleVariantChange = useCallback(
    (
      familyId: ComponentVariantFamilyIdentity,
      memberId: ComponentVariantMemberIdentity,
    ): void => {
      const family = componentAssets.find(
        (asset) =>
          asset.kind === "variant-family" && asset.familyId === familyId,
      );

      if (
        family === undefined ||
        family.kind !== "variant-family" ||
        !family.members.some((member) => member.memberId === memberId)
      ) {
        setFeedback(
          `Variant member ${memberId} does not belong to family ${familyId}.`,
        );
        return;
      }

      const result = reusableComponentProcessor.validateInsertionVariant(
        familyId,
        memberId,
      );
      if (!result.accepted) {
        setFeedback(
          result.issue?.message ?? "The selected variant is unavailable.",
        );
        return;
      }
      setFeedback(null);
    },
    [componentAssets, reusableComponentProcessor],
  );

  // 
  const handleInsertClick = useCallback(
    (
      assetId: ComponentAssetIdentity,
      memberId?: ComponentVariantMemberIdentity,
    ): void => {
      if (!componentAssets.some((asset) => asset.assetId === assetId)) {
        setFeedback(`Component asset ${assetId} is no longer available.`);
        return;
      }

      CanvasEditingControllerBindings.beginComponentPlacement(assetId, memberId);
    },
    [componentAssets],
  );

  const handleComponentAssetPointerDown = useCallback(
    (
      asset: ComponentAssetPanelRuntimeProjection,
      event: PointerEvent<HTMLElement>,
    ): void => {
      if (event.button !== 0) {
        return;
      }

      if (!selectComponentAsset(asset.assetId)) {
        return;
      }
      const memberId =
        asset.kind !== "variant-family"
          ? undefined
          : pendingComponentVariant?.familyId === asset.familyId &&
              asset.members.some(
                (member) =>
                  member.memberId === pendingComponentVariant.memberId,
              )
            ? pendingComponentVariant.memberId
            : asset.defaultMemberId;

      CanvasEditingControllerBindings.beginComponentAssetDrag(
        asset.assetId,
        memberId,
        event,
      );
    },
    [pendingComponentVariant, selectComponentAsset],
  );

  // 
  const handleImageAssetClick = useCallback(
    (
      sourceId: ImageSourceIdentity,
      instanceId: AuthoredDesignLayerIdentity,
      descendantId: LogicalComponentDescendantIdentity,
    ): void => {
      const asset = imageCollectionProjection?.assets.find(
        (candidate) => candidate.sourceId === sourceId,
      );

      if (asset === undefined || asset.previewState !== "ready") {
        setFeedback("The selected image source is not ready.");
        return;
      }

      try {
        const result = reusableComponentProcessor.setImageSourceOverride(
          instanceId,
          descendantId,
          sourceId,
        );

        if (!result.accepted) {
          setFeedback(
            result.issue?.message ??
              "The image source is not compatible with this component descendant.",
          );
          return;
        }

        if (result.command !== undefined) {
          useDesignStore
            .getState()
            .applyComponentImageSourceOverride(result.command);
        }

        setFeedback(null);
      } catch (error: unknown) {
        setFeedback(errorMessage(error));
      }
    },
    [imageCollectionProjection, reusableComponentProcessor],
  );

  const selectedComponentAsset =
    selectedComponentAssetId === undefined
      ? undefined
      : componentAssets.find(
          (asset) => asset.assetId === selectedComponentAssetId,
        );

  const selectedOverrideReference: Extract<
    EditorLayerSelectionReference,
    { kind: "component-descendant" }
  > | null =
    continuity.selection?.length === 1 &&
    continuity.selection[0]?.kind === "component-descendant"
      ? continuity.selection[0]
      : null;

  const selectedFamilyMember =
    selectedComponentAsset?.kind === "variant-family"
      ? pendingComponentVariant?.familyId === selectedComponentAsset.familyId &&
        selectedComponentAsset.members.some(
          (member) => member.memberId === pendingComponentVariant.memberId,
        )
        ? pendingComponentVariant.memberId
        : selectedComponentAsset.defaultMemberId
      : undefined;

  const selectedFamilyMemberValue =
    selectedComponentAsset?.kind === "variant-family"
      ? selectedComponentAsset.members.find(
          (member) => member.memberId === selectedFamilyMember,
        )?.value
      : undefined;

  const defaultFamilyMemberValue =
    selectedComponentAsset?.kind === "variant-family"
      ? selectedComponentAsset.members.find(
          (member) => member.memberId === selectedComponentAsset.defaultMemberId,
        )?.value
      : undefined;

  const selectedFamilyPreviewRoot =
    currentDesign !== null &&
    selectedComponentAsset?.kind === "variant-family" &&
    selectedFamilyMember !== undefined
      ? readVariantFamilyMemberPreviewRoot(
          currentDesign,
          selectedComponentAsset.familyId,
          selectedFamilyMember,
        )
      : undefined;

  const draggedImageAsset =
    draggedImageSourceId === null
      ? undefined
      : imageCollectionProjection?.assets.find(
          (asset) => asset.sourceId === draggedImageSourceId,
        );

  // 
  const renderDocumentAssets = (
    documentAssets: DocumentImageAssetsTransportResponse,
  ): ReactNode => (
    <List disablePadding>
      <VirtualRows items={imageDescriptorOrder(documentAssets.assets)} rowHeight={132} scrollRef={imageScrollRef}
        getKey={(asset) => asset.sourceId} pinnedKeys={draggedImageSourceId === null ? [] : [draggedImageSourceId]} renderRow={(asset) => {
        const previewState =
          previewStates[asset.sourceId] ?? "loading";
        const removalKey = JSON.stringify([
          documentAssets.documentId,
          asset.sourceId,
        ]);
        const removalPending = pendingRemovals.has(removalKey);

        return (
          <ListItem
            key={asset.sourceId}
            disableGutters
            sx={{
              alignItems: "flex-start",
              height: 132,
              gap: 1,
              py: 1,
              borderBottom: "1px solid",
              borderColor: "divider",
            }}
          >
            <AuthorizedImageThumbnail
              sourceId={asset.sourceId}
              mediaType={asset.mediaType}
              imageAssets={imageAssetInterface}
              onStateChange={onPreviewStateChange}
            />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="body2" noWrap title={asset.filename}>
                {asset.filename}
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block">
                {asset.width} × {asset.height} · {asset.mediaType} ·{" "}
                {asset.byteSize} bytes
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                display="block"
                noWrap
                title={asset.sha256}
              >
                SHA-256: {asset.sha256}
              </Typography>
              <Typography
                variant="caption"
                color={previewState === "failed" ? "error" : "text.secondary"}
                display="block"
              >
                {previewState === "ready"
                  ? "Ready"
                  : previewState === "failed"
                    ? "Preview unavailable"
                    : "Loading authorized preview"}
              </Typography>
              <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }}>
                <Tooltip title="Insert at the visible canvas center">
                  <span>
                    <Button
                      size="small"
                      disabled={previewState !== "ready"}
                      draggable={previewState === "ready"}
                      onDragStart={(event) =>
                        onAssetDragStart(asset.sourceId, event)
                      }
                      onDragEnd={() => setDraggedImageSourceId(null)}
                      onClick={() => requestAssetInsertion(asset.sourceId)}
                    >
                      Insert
                    </Button>
                  </span>
                </Tooltip>
                {selectedOverrideReference !== null ? (
                  <Button
                    size="small"
                    disabled={previewState !== "ready"}
                    onClick={() =>
                      handleImageAssetClick(
                        asset.sourceId,
                        selectedOverrideReference.instanceId,
                        selectedOverrideReference.descendantId,
                      )
                    }
                  >
                    Use for selected image
                  </Button>
                ) : null}
              </Stack>
            </Box>
            <Tooltip title="Remove source from this document">
              <span>
                <IconButton
                  size="small"
                  aria-label={`Remove ${asset.filename}`}
                  disabled={removalPending}
                  onClick={() =>
                    void onRemoveSourceControlClick(
                      documentAssets.documentId,
                      asset.sourceId,
                    )
                  }
                >
                  {removalPending ? (
                    <CircularProgress size={16} />
                  ) : (
                    <span aria-hidden="true">×</span>
                  )}
                </IconButton>
              </span>
            </Tooltip>
          </ListItem>
        );
      }} />
    </List>
  );

  return (
    <Box
      sx={{
        display: "flex",
        minWidth: 0,
        minHeight: 0,
        height: "100%",
        flexDirection: "column",
        bgcolor: "background.paper",
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
        }
      }}
      onDrop={onFileDrop}
    >
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        spacing={0.75}
        sx={{ px: 1, py: 0.75, borderBottom: "1px solid", borderColor: "divider" }}
      >
        {category === undefined ? <Typography variant="subtitle2">Assets</Typography> : <Box sx={{ flex: 1 }} />}
        <Stack direction="row" spacing={0.5}>
          <Button
            size="small"
            disabled={documentId === null || imageOperation?.state === "uploading"}
            onClick={beginAssetImportSelection}
          >
            Import image
          </Button>
          {selectedImageLayer !== undefined ? (
            <Button
              size="small"
              disabled={imageOperation?.state === "uploading"}
              onClick={openReplacementPicker}
            >
              Replace
            </Button>
          ) : null}
        </Stack>
      </Stack>

      <input
        ref={fileInputRef}
        hidden
        type="file"
        accept="image/png,image/jpeg"
        onChange={onFileSelection}
        aria-label="Choose an image source"
      />

      <Tabs
        value={activeTab}
        onChange={(_event, value: "images" | "components") => {
          setLocalTab(value);
          onCategoryChange?.(value);
        }}
        aria-label="Asset categories"
        variant="fullWidth"
        sx={{ minHeight: 32, borderBottom: "1px solid", borderColor: "divider" }}
      >
        <Tab value="images" label="Images" sx={{ minHeight: 32 }} />
        <Tab value="components" label="Components" sx={{ minHeight: 32 }} />
      </Tabs>

      {feedback !== null ? (
        <Alert
          severity="info"
          onClose={() => setFeedback(null)}
          sx={{ mx: 1, mt: 1 }}
        >
          {feedback}
        </Alert>
      ) : null}

      {imageOperation?.state === "uploading" ? (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ px: 1, pt: 0.75 }}
        >
          Image operation in progress
        </Typography>
      ) : null}

      {activeTab === "images" ? (
        <Box ref={imageScrollRef} sx={{ minHeight: 0, flex: 1, overflow: "auto", px: 1 }}>
          {documentId === null ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
              Open a design document to view its image assets.
            </Typography>
          ) : imageCollectionProjection?.state === "loading" ? (
            <Stack
              direction="row"
              spacing={0.75}
              alignItems="center"
              sx={{ py: 2 }}
            >
              <CircularProgress size={18} />
              <Typography variant="body2" color="text.secondary">
                Loading authorized image assets
              </Typography>
            </Stack>
          ) : imageCollectionProjection?.state === "unavailable" ? (
            <Typography variant="body2" color="error" sx={{ py: 2 }}>
              {imageQuery.error === null
                ? "The authorized image collection is unavailable."
                : errorMessage(imageQuery.error)}
            </Typography>
          ) : imageCollectionProjection?.state === "available" ? (
            <>
              {imageQuery.isError ? (
                <Alert severity="warning" sx={{ my: 1 }}>
                  {errorMessage(imageQuery.error)}
                </Alert>
              ) : null}
              {imageCollectionProjection.assets.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
                  No image assets in this document.
                </Typography>
              ) : (
                renderDocumentAssets({
                  documentId: imageCollectionProjection.documentId,
                  assets: imageCollectionProjection.assets,
                })
              )}
            </>
          ) : null}
        </Box>
      ) : (
        <Box ref={componentScrollRef} sx={{ minHeight: 0, flex: 1, overflow: "auto", px: 1 }}>
          <TextField
            size="small"
            fullWidth
            value={componentSearch}
            onChange={(event) => setComponentSearch(event.currentTarget.value)}
            placeholder="Search components"
            inputProps={{ "aria-label": "Search components and variants" }}
            sx={{ mt: 1, mb: 0.5 }}
          />
          {currentDesign === null ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
              Open a design document to view its component assets.
            </Typography>
          ) : filteredComponentAssets.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
              No matching component assets.
            </Typography>
          ) : (
            <List disablePadding>
              <VirtualRows items={filteredComponentAssets} rowHeight={86} scrollRef={componentScrollRef}
                getKey={(asset) => asset.assetId} activeKey={selectedComponentAssetId}
                pinnedKeys={selectedComponentAssetId === undefined ? [] : [selectedComponentAssetId]} renderRow={(asset) => {
                const selected = selectedComponentAssetId === asset.assetId;

                return (
                  <ListItem key={asset.assetId} disablePadding sx={{ height: 86 }}>
                    <ListItemButton
                      selected={selected}
                      onClick={() => selectComponentAsset(asset.assetId)}
                      onPointerDown={(event) =>
                        handleComponentAssetPointerDown(asset, event)
                      }
                      onPointerMove={(event) =>
                        CanvasEditingControllerBindings.updateComponentAssetDrag({
                          pointerId: event.pointerId,
                          clientX: event.clientX,
                          clientY: event.clientY,
                        })
                      }
                      onPointerUp={(event) =>
                        CanvasEditingControllerBindings.finishComponentAssetDrag(
                          event,
                        )
                      }
                      onPointerCancel={(event) =>
                        CanvasEditingControllerBindings.cancelPlacementGesture(
                          event,
                        )
                      }
                      onLostPointerCapture={(event) =>
                        CanvasEditingControllerBindings.cancelPlacementGesture(
                          event,
                        )
                      }
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 1,
                        minWidth: 0,
                        py: 0.75,
                      }}
                    >
                      <Box
                        sx={{
                          display: "grid",
                          width: 72,
                          height: 48,
                          flex: "0 0 72px",
                          placeItems: "center",
                          overflow: "hidden",
                          border: "1px solid",
                          borderColor: "divider",
                          borderRadius: 0.5,
                          bgcolor: "#e7e9ef",
                        }}
                      >
                        {asset.kind === "component-definition" ? (
                          <ComponentDefinitionPreview
                            root={(() => {
                              const definition = Object.values(
                                currentDesign.componentDefinitions,
                              ).find(
                                (candidate) =>
                                  candidate.definitionId === asset.definitionId,
                              );
                              const root = definition === undefined
                                ? undefined
                                : currentDesign.layers[definition.rootLayerId];

                              if (
                                root === undefined ||
                                root.kind !== "component-definition"
                              ) {
                                throw new TypeError(
                                  `Component definition ${asset.definitionId} has no preview root.`,
                                );
                              }

                              return root;
                            })()}
                          />
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            {asset.members.find(
                              (member) =>
                                member.memberId === asset.defaultMemberId,
                            )?.value}
                          </Typography>
                        )}
                      </Box>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="body2" noWrap title={asset.name}>
                          {asset.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {asset.kind === "component-definition"
                            ? "Component"
                            : `${asset.propertyName} · ${asset.members.length} variants`}
                        </Typography>
                      </Box>
                    </ListItemButton>
                  </ListItem>
                );
              }} />
            </List>
          )}

          {selectedComponentAsset?.kind === "variant-family" ? (
            <Box
              sx={{
                mt: 1,
                p: 1,
                border: "1px solid",
                borderColor: "divider",
                borderRadius: 1,
              }}
            >
              <Typography variant="subtitle2" gutterBottom>
                {selectedComponentAsset.name}
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block">
                Default: {defaultFamilyMemberValue}
              </Typography>
              {selectedFamilyMemberValue !== undefined ? (
                <Typography variant="caption" color="text.secondary" display="block">
                  Previewing: {selectedFamilyMemberValue}
                </Typography>
              ) : null}
              <Select
                size="small"
                fullWidth
                value={selectedFamilyMember ?? ""}
                aria-label={`Choose ${selectedComponentAsset.propertyName} variant`}
                onChange={(event) => {
                  const member = selectedComponentAsset.members.find(
                    (candidate) => candidate.memberId === event.target.value,
                  );

                  if (member === undefined) {
                    setFeedback(
                      "The selected variant is not part of this family.",
                    );
                    return;
                  }

                  handleVariantChange(
                    selectedComponentAsset.familyId,
                    member.memberId,
                  );
                }}
                sx={{ mt: 1 }}
              >
                {selectedComponentAsset.members.map((member) => (
                  <MenuItem key={member.memberId} value={member.memberId}>
                    {member.value}
                    {member.memberId === selectedComponentAsset.defaultMemberId
                      ? " · Default"
                      : ""}
                  </MenuItem>
                ))}
              </Select>
              {selectedFamilyPreviewRoot !== undefined ? (
                <Box
                  sx={{
                    mt: 1,
                    height: 72,
                    overflow: "hidden",
                    border: "1px solid",
                    borderColor: "divider",
                    borderRadius: 0.5,
                  }}
                >
                  <ComponentDefinitionPreview root={selectedFamilyPreviewRoot} />
                </Box>
              ) : null}
              <Button
                size="small"
                sx={{ mt: 1 }}
                onClick={() =>
                  handleInsertClick(
                    selectedComponentAsset.assetId,
                    selectedFamilyMember,
                  )
                }
              >
                Insert variant
              </Button>
            </Box>
          ) : selectedComponentAsset?.kind === "component-definition" ? (
            <Box
              sx={{
                mt: 1,
                p: 1,
                border: "1px solid",
                borderColor: "divider",
                borderRadius: 1,
              }}
            >
              <Typography variant="subtitle2">
                {selectedComponentAsset.name}
              </Typography>
              <Button
                size="small"
                sx={{ mt: 1 }}
                onClick={() =>
                  handleInsertClick(selectedComponentAsset.assetId)
                }
              >
                Insert component
              </Button>
            </Box>
          ) : null}

        </Box>
      )}

      {draggedImageAsset !== undefined ? (
        <>
          <Divider />
          <Stack
            direction="row"
            spacing={0.75}
            alignItems="center"
            sx={{ px: 1, py: 0.75 }}
          >
            <Typography variant="caption" color="text.secondary">
              Dragging {draggedImageAsset.filename}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Drop on the canvas to place.
            </Typography>
          </Stack>
        </>
      ) : null}
    </Box>
  );
};

export const ImageAssetsPanel = Object.assign(ImageAssetsPanelComponent, {
  captureImageOperationIntent(intent: UploadIntent): void {
    captureImageOperationIntentInStore(intent);
  },

  beginReplacementUpload(
    file: File | undefined,
  ): {
    file: File;
    documentId: AuthoredDocumentIdentity;
    layerId: AuthoredDesignLayerIdentity;
  } | null {
    return imageAssetOperation.beginReplacementUpload(file);
  },

  settleReplacementUpload(target: {
    documentId: AuthoredDocumentIdentity;
    layerId: AuthoredDesignLayerIdentity;
  }): void {
    imageAssetOperation.settleReplacementUpload(target);
  },

  cancelReplacementIntent(): void {
    imageAssetOperation.cancelReplacementIntent();
  },

  clearImageOperationIntent(intent: UploadIntent): void {
    clearCapturedImageOperation(intent);
  },
});

// 
/* The document collection is loaded only through the authorized ImageAssetInterface response. */
// 
// Image metadata is supplied by the document asset collection; this panel does not initiate a separate source-metadata request.
//  */
