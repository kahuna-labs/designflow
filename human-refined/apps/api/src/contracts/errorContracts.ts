export interface RuntimeIssue {
  code: string;
  message: string;
  correlationId: string;
}

export type HttpErrorTransportBody = RuntimeIssue;

export type AccountOperationFailure =
  | { kind: "duplicate_email" }
  | { kind: "registration_rule_failure" }
  | { kind: "sign_in_rule_failure" }
  | { kind: "invalid_credentials" };
