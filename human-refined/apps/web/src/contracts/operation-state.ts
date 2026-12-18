import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  AuthoredDocumentIdentity,
  DesignPoint,
  ImageSourceIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type { RuntimeIssue } from "./http";
import type { CapturedDesignExportRequest } from "./package-export-transport";

export type SaveDependentActionIntent =
  | {
      kind: "export";
      request: Omit<CapturedDesignExportRequest, "revisionId">;
    }
  | {
      kind: "package-export";
      documentId: AuthoredDocumentIdentity;
      filename: string;
    }
  | {
      kind: "create-template";
      documentId: AuthoredDocumentIdentity;
      name: string;
    }
  | {
      kind: "reload-revision";
      documentId: AuthoredDocumentIdentity;
      revisionId: SavedRevisionIdentity;
    }
  | { kind: "navigate-to-library" };

export type ImageAssetOperationState =
  | {
      state: "uploading";
      intent:
        | {
            kind: "asset-import";
            documentId: AuthoredDocumentIdentity;
          }
        | {
            kind: "canvas-placement";
            documentId: AuthoredDocumentIdentity;
            pageId: AuthoredDesignPageIdentity;
            position: DesignPoint;
            parentLayerId: AuthoredDesignLayerIdentity | null;
            insertionIndex: number;
          }
        | {
            kind: "replacement";
            documentId: AuthoredDocumentIdentity;
            layerId: AuthoredDesignLayerIdentity;
          };
    }
  | {
      state: "awaiting-source-content";
      sourceId: ImageSourceIdentity;
      intent:
        | {
            kind: "asset-import";
            documentId: AuthoredDocumentIdentity;
          }
        | {
            kind: "canvas-placement";
            documentId: AuthoredDocumentIdentity;
            pageId: AuthoredDesignPageIdentity;
            position: DesignPoint;
            parentLayerId: AuthoredDesignLayerIdentity | null;
            insertionIndex: number;
          }
        | {
            kind: "replacement";
            documentId: AuthoredDocumentIdentity;
            layerId: AuthoredDesignLayerIdentity;
          };
    }
  | {
      state: "failed";
      issue: RuntimeIssue;
    };

export type DocumentSaveOperationState =
  | { state: "idle" }
  | {
      state: "pending";
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      snapshot: DesignCompositionSnapshot;
    }
  | {
      state: "conflicted";
      documentId: AuthoredDocumentIdentity;
      baseRevisionId: SavedRevisionIdentity;
      issue: RuntimeIssue;
    }
  | {
      state: "failed";
      documentId: AuthoredDocumentIdentity;
      issue: RuntimeIssue;
    };

export interface DeferredSaveDependentActionState {
  intent: SaveDependentActionIntent;
  state: "waiting-for-save";
}
