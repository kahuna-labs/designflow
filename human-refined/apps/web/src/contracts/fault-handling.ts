import type { RuntimeIssue, HttpErrorTransportBody } from "./http";

export type FailureRecovery =
  | { kind: "preserve-local-state"; issue: RuntimeIssue }
  | { kind: "user-requested-retry"; issue: RuntimeIssue }
  | { kind: "transaction-rolled-back"; issue: RuntimeIssue }
  | { kind: "terminal-operation-failure"; issue: RuntimeIssue };

export interface ExternalFailureHandlingContract {
  mapHttpFailure(status: number, body: HttpErrorTransportBody): RuntimeIssue;
  mapServerOperationFailure(error: unknown): HttpErrorTransportBody;
  recoverExternalFailure(issue: RuntimeIssue): FailureRecovery;
}
