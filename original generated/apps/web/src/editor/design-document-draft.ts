import { useDesignStore } from "../state/useDesignStore";
import type {
  CreatedDocumentTransportResponse,
  SavedDocumentTransportResponse,
} from "../contracts/document-transport";
import type { ImportedDocumentTransportResponse } from "../contracts/document-transport";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type { OpenDesignDraftProjection } from "../models/runtime-projections";
import type { ValidatedDesignCommand } from "../contracts/editor-state";

export class DesignDocumentDraft {
  getCurrentDesignSnapshot(): DesignCompositionSnapshot {
    const design = useDesignStore.getState().currentDesign;

    if (design === null) {
      throw new Error("There is no open design snapshot.");
    }

    return design;
  }

  getOpenDesignDraftProjection(): OpenDesignDraftProjection | null {
    return useDesignStore.getState().getOpenDesignDraftProjection();
  }

  applyValidatedCommand(command: ValidatedDesignCommand): void {
    this.commitValidatedCommand(command);
  }

  commitValidatedCommand(command: ValidatedDesignCommand): void {
    useDesignStore.getState().commitValidatedCommand(command);
  }

  installLoadedDocument(response: SavedDocumentTransportResponse): void {
    // The caller validates authorization, completeness, and the current open intent before installation.
    useDesignStore.getState().hydrateSavedDocument(response);
  }

  installReloadedRevision(
    response: SavedDocumentTransportResponse,
    intent: {
      documentId: AuthoredDocumentIdentity;
      revisionId: SavedRevisionIdentity;
    },
  ): void {
    // The reload caller retains the active intent; reject mismatched or stale-document results before hydration.
    const store = useDesignStore.getState();
    const currentDraft = store.getOpenDesignDraftProjection();

    if (
      currentDraft === null ||
      currentDraft.documentId !== intent.documentId ||
      response.documentId !== intent.documentId ||
      response.revisionId !== intent.revisionId
    ) {
      return;
    }

    store.hydrateSavedDocument(response);
  }

  installCreatedDocument(response: CreatedDocumentTransportResponse): void {
    // The caller installs only a complete successful creation response.
    useDesignStore.getState().hydrateSavedDocument(response);
  }

  installImportedDocument(response: ImportedDocumentTransportResponse): void {
    // The caller installs only a complete successful import response.
    useDesignStore.getState().hydrateImportedDocument(response);
  }

  acknowledgeSavedRevision(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    snapshot: DesignCompositionSnapshot,
    revisionId: SavedRevisionIdentity,
  ): void {
    useDesignStore
      .getState()
      .acknowledgeSavedRevision(documentId, baseRevisionId, snapshot, revisionId);
  }

  undo(): void {
    useDesignStore.temporal.getState().undo();
  }

  redo(): void {
    useDesignStore.temporal.getState().redo();
  }
}

// These flow items describe processor, controller, or direct store behavior rather than an operation owned by this draft component.
