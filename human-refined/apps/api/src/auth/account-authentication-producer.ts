import { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";
import * as argon2 from "argon2";
import type { Argon2idPasswordVerifier } from "../domain/accountModels.js";
import type {
  AccountIdentity,
  AccountSessionIdentity,
  CurrentSessionPrincipalResult,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type { SignInTransportRequest } from "../contracts/transportSchemas.js";
import type { SQLiteDatastore } from "../db/sqlite-datastore.js";

export class AccountAuthenticationProducer {
  public constructor(private readonly datastore: SQLiteDatastore) {}

  //
  public async AuthenticateCredentialsForSession(
    credentials: SignInTransportRequest,
  ): Promise<CurrentSessionPrincipalResult> {
    const normalizedEmail = credentials.email
      .trim()
      .replace(/[A-Z]/g, (character) =>
        String.fromCharCode(character.charCodeAt(0) + 0x20),
      );

    const account =
      await this.datastore.findAccountByNormalizedEmail(normalizedEmail);

    if (account === null) {
      return { kind: "no_authenticated_principal" };
    }

    const verifier: Argon2idPasswordVerifier = account.passwordVerifier;
    const calculatedDigest = await argon2.hash(credentials.password, {
      type: argon2.argon2id,
      salt: Buffer.from(verifier.salt),
      memoryCost: verifier.memoryKiB,
      timeCost: verifier.passes,
      hashLength: verifier.digest.byteLength,
      raw: true,
    });
    const storedDigest = Buffer.from(verifier.digest);

    if (!timingSafeEqual(calculatedDigest, storedDigest)) {
      return { kind: "no_authenticated_principal" };
    }

    return { kind: "authenticated", accountId: account.accountId };
  }

  //
  public async ResolveAuthenticatedPrincipalForProjection(
    sessionEvidence?: string,
  ): Promise<CurrentSessionPrincipalResult> {
    if (sessionEvidence === undefined) {
      return { kind: "no_authenticated_principal" };
    }

    const session = await this.findActiveSession(sessionEvidence);
    if (session === null) return { kind: "no_authenticated_principal" };
    const account = await this.datastore.findAccountById(session.accountId);
    return account === null
      ? { kind: "no_authenticated_principal" }
      : { kind: "authenticated", accountId: session.accountId, email: account.email };
  }

  public async resolveAuthenticatedAccountId(
    authenticationEvidence: ServerValidatedAuthenticationEvidence,
  ): Promise<AccountIdentity | null> {
    if (authenticationEvidence.length === 0) {
      return null;
    }

    const principal = await this.ResolveAuthenticatedPrincipalForProjection(
      authenticationEvidence,
    );
    return principal.kind === "authenticated" ? principal.accountId : null;
  }

  public async ResolveAuthenticatedSessionContext(
    sessionEvidence: string,
  ): Promise<{
    authenticationEvidence: ServerValidatedAuthenticationEvidence;
    accountId: AccountIdentity;
    sessionId: AccountSessionIdentity;
  } | null> {
    const session = await this.findActiveSession(sessionEvidence);
    return session === null
      ? null
      : {
          authenticationEvidence:
            sessionEvidence as ServerValidatedAuthenticationEvidence,
          accountId: session.accountId,
          sessionId: session.sessionId,
        };
  }

  public sessionEvidenceToTokenVerifier(
    sessionEvidence: string,
  ): Uint8Array {
    return createHash("sha256").update(sessionEvidence, "utf8").digest();
  }

  private findActiveSession(sessionEvidence: string) {
    return this.datastore.findActiveSessionByTokenVerifier(
      this.sessionEvidenceToTokenVerifier(sessionEvidence),
    );
  }
}

//
