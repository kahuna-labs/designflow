import type { AccountAuthenticationProducer } from "./account-authentication-producer.js";
import type { CurrentSessionPrincipalResult } from "../domain/primitives.js";

export class ApplicationServerToBrowserAuthenticatedPrincipalRelay {
  public constructor(
    private readonly authenticationProducer: AccountAuthenticationProducer,
  ) {}

  public resolveCurrentSession(
    sessionEvidence?: string,
  ): Promise<CurrentSessionPrincipalResult> {
    // The producer resolves supplied evidence with the same verifier derivation
    // used during session creation and returns the authoritative projection.
    return this.authenticationProducer.ResolveAuthenticatedPrincipalForProjection(
      sessionEvidence,
    );
  }
}

//
