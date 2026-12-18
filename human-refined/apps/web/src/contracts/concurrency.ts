import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";
import type { DesignCompositionSnapshot } from "../models/design-composition";
import type { SaveDesignTransportResponse } from "./document-transport";

export interface ConcurrencyAndAtomicityContract {
  joinOrSubmitSave(
    documentId: string,
    baseRevisionId: string,
    snapshot: unknown
  ): Promise<unknown>;

  insertRevisionIfCurrent(
    documentId: string,
    baseRevisionId: string,
    revision: unknown
  ): Promise<string | null>;

  runTransaction<T>(work: () => Promise<T>): Promise<T>;

  recheckAccountSourceQuota(accountId: string): Promise<void>;

  acceptWorkerMessage(
    operationId: string,
    sequence: number,
    message: unknown
  ): boolean;
}

export interface IDocumentMutationControl {
  joinOrSubmitSave(
    documentId: AuthoredDocumentIdentity,
    baseRevisionId: SavedRevisionIdentity,
    snapshot: DesignCompositionSnapshot
  ): Promise<SaveDesignTransportResponse>;
}
