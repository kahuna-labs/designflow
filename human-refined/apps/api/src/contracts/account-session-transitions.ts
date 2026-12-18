import type { AccountSessionLifecycleState } from "../domain/primitives.js";

export const ACCOUNT_SESSION_TRANSITIONS = {
  active: ["revoked"],
  revoked: [],
} as const satisfies Record<
  AccountSessionLifecycleState,
  readonly AccountSessionLifecycleState[]
>;
