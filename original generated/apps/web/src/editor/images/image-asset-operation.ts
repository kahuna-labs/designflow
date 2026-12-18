import type {
  AuthoredDesignLayerIdentity,
  AuthoredDocumentIdentity,
} from "../../models/design-primitives";
import { useDesignStore } from "../../state/useDesignStore";
import { editorUiStoreAccess, useEditorUiStore } from "../../state/useEditorUiStore";

export class ImageAssetOperation {
  captureImageOperationIntent(intent: {
    kind: "replace";
    documentId: AuthoredDocumentIdentity;
    layerId: AuthoredDesignLayerIdentity;
  }): void {
    const draft = useDesignStore.getState().getOpenDesignDraftProjection();

    if (draft === null || draft.documentId !== intent.documentId) {
      throw new Error(
        "The captured replacement target does not belong to the open design.",
      );
    }

    const target = Object.values(draft.currentDesign.layers).find(
      (layer) => layer.layerId === intent.layerId,
    );

    if (target === undefined || target.kind !== "image") {
      throw new Error(
        "The captured replacement target is not an image layer in the open design.",
      );
    }

    editorUiStoreAccess.setImageAssetOperation({
      state: "uploading",
      intent: {
        kind: "replacement",
        documentId: intent.documentId,
        layerId: intent.layerId,
      },
    });
  }

  beginReplacementUpload(
    file: File | undefined,
  ): {
    file: File;
    documentId: AuthoredDocumentIdentity;
    layerId: AuthoredDesignLayerIdentity;
  } | null {
    if (file === undefined) {
      this.cancelReplacementIntent();
      return null;
    }

    const operation = useEditorUiStore.getState().imageAssetOperation;

    if (
      operation === null ||
      operation.state !== "uploading" ||
      operation.intent.kind !== "replacement"
    ) {
      return null;
    }

    const target = {
      documentId: operation.intent.documentId,
      layerId: operation.intent.layerId,
    };

    if (!editorUiStoreAccess.tryBeginReplacementUpload(target)) {
      return null;
    }

    return { file, ...target };
  }

  settleReplacementUpload(target: {
    documentId: AuthoredDocumentIdentity;
    layerId: AuthoredDesignLayerIdentity;
  }): void {
    editorUiStoreAccess.settleReplacementUpload(target);
  }

  cancelReplacementIntent(): void {
    const state = useEditorUiStore.getState();
    const operation = state.imageAssetOperation;

    if (
      operation === null ||
      operation.state !== "uploading" ||
      operation.intent.kind !== "replacement"
    ) {
      return;
    }

    const { documentId, layerId } = operation.intent;
    const uploadIsInFlight = state.replacementUploadsInFlight.some(
      (target) =>
        target.documentId === documentId && target.layerId === layerId,
    );

    if (!uploadIsInFlight) {
      editorUiStoreAccess.setImageAssetOperation(null);
    }
  }
}

// 
