import { useSyncExternalStore } from "react";
import { createStore } from "zustand/vanilla";
import type { RuntimeIssue } from "../contracts/http";
import type {
  AuthenticatedAccountIdentityProjection,
  CurrentSessionPrincipalResult,
} from "../models/runtime-projections";

interface AuthSessionProjectionState {
  projection: AuthenticatedAccountIdentityProjection | null;
  issue: RuntimeIssue | undefined;
}

function samePrincipalResult(
  left: CurrentSessionPrincipalResult,
  right: CurrentSessionPrincipalResult,
): boolean {
  if (left.kind !== right.kind) {
    return false;
  }

  if (left.kind === "authenticated" && right.kind === "authenticated") {
    return left.accountId === right.accountId && left.email === right.email;
  }

  return true;
}

function sameIssue(
  left: RuntimeIssue | undefined,
  right: RuntimeIssue | undefined,
): boolean {
  return (
    left === right ||
    (left !== undefined &&
      right !== undefined &&
      left.code === right.code &&
      left.message === right.message &&
      left.correlationId === right.correlationId)
  );
}

export class AuthSessionProjection {
  private readonly store = createStore<AuthSessionProjectionState>(() => ({
    projection: null,
    issue: undefined,
  }));

  private readonly subscribeProjection = (onStoreChange: () => void) =>
    this.store.subscribe((state, previousState) => {
      if (state.projection !== previousState.projection) {
        onStoreChange();
      }
    });

  private readonly subscribeIssue = (onStoreChange: () => void) =>
    this.store.subscribe((state, previousState) => {
      if (state.issue !== previousState.issue) {
        onStoreChange();
      }
    });

  private readonly getProjectionSnapshot = () =>
    this.store.getState().projection;

  private readonly getIssueSnapshot = () => this.store.getState().issue;

  getSnapshot(): AuthenticatedAccountIdentityProjection | null {
    return this.getProjectionSnapshot();
  }

  getIssue(): RuntimeIssue | undefined {
    return this.getIssueSnapshot();
  }

  subscribe(
    listener: (
      projection: AuthenticatedAccountIdentityProjection | null,
      issue: RuntimeIssue | undefined,
    ) => void,
  ): () => void {
    return this.store.subscribe((state, previousState) => {
      if (
        state.projection !== previousState.projection ||
        state.issue !== previousState.issue
      ) {
        listener(state.projection, state.issue);
      }
    });
  }

  useSnapshot(): AuthenticatedAccountIdentityProjection | null {
    return useSyncExternalStore(
      this.subscribeProjection,
      this.getProjectionSnapshot,
      this.getProjectionSnapshot,
    );
  }

  useIssue(): RuntimeIssue | undefined {
    return useSyncExternalStore(
      this.subscribeIssue,
      this.getIssueSnapshot,
      this.getIssueSnapshot,
    );
  }

  // Only current-session results establish identity; failures preserve the last result.
  reconcileCurrentSessionResult(
    result: CurrentSessionPrincipalResult | null,
    issue?: RuntimeIssue,
  ): void {
    const current = this.store.getState();

    if (result === null) {
      if (issue === undefined || sameIssue(current.issue, issue)) {
        return;
      }

      // Before the first authoritative result, retain the issue separately rather than inventing a result.
      const projection =
        current.projection === null
          ? null
          : { result: current.projection.result, issue };

      this.store.setState({ projection, issue });
      return;
    }

    if (
      current.projection !== null &&
      samePrincipalResult(current.projection.result, result) &&
      sameIssue(current.issue, issue)
    ) {
      return;
    }

    const projection =
      issue === undefined ? { result } : { result, issue };

    this.store.setState({ projection, issue });
  }
}

export type DesignFlowStateStoreAccess = AuthSessionProjection;
