import { randomBytes, randomUUID } from "node:crypto";
import type { AccountOperationFailure } from "../contracts/errorContracts.js";
import type { SignInTransportRequest } from "../contracts/transportSchemas.js";
import type {
  AccountSessionRecord,
} from "../domain/accountModels.js";
import type {
  AccountSessionIdentity,
  AccountSessionLifecycleState,
  CurrentSessionPrincipalResult,
} from "../domain/primitives.js";
import { AccountAuthenticationProducer } from "./account-authentication-producer.js";
import { SQLiteDatastore } from "../db/sqlite-datastore.js";
import { SqliteTransactionScope } from "../db/sqlite-transaction-scope.js";

class AccountSessionFailure extends Error
  implements Extract<AccountOperationFailure, { kind: "invalid_credentials" }>
{
  public readonly kind = "invalid_credentials" as const;

  public constructor() {
    super("Invalid email or password.");
    this.name = "AccountSessionFailure";
  }
}

export class AccountSessionManagementProcessor {
  public constructor(
    private readonly authenticationProducer: AccountAuthenticationProducer,
    private readonly datastore: SQLiteDatastore,
    private readonly transactionScope: SqliteTransactionScope,
  ) {}

  public async signIn(
    credentials: SignInTransportRequest,
  ): Promise<{ sessionToken: string }> {
    // 
    const credentialDecision: CurrentSessionPrincipalResult =
      await this.authenticationProducer.AuthenticateCredentialsForSession(
        credentials,
      );

    if (credentialDecision.kind === "no_authenticated_principal") {
      throw new AccountSessionFailure();
    }

    const accountId = credentialDecision.accountId;
    const sessionToken = randomBytes(32).toString("base64url");
    const tokenVerifier =
      this.authenticationProducer.sessionEvidenceToTokenVerifier(sessionToken);
    const sessionId = randomUUID() as AccountSessionIdentity;
    const activeState: AccountSessionLifecycleState = "active";
    const session: AccountSessionRecord = {
      sessionId,
      accountId,
      tokenVerifier,
      state: activeState,
    };

    // 
    await this.transactionScope.run(() => this.datastore.insertSession(session));

    return { sessionToken };
  }

  public async signOut(sessionId: AccountSessionIdentity): Promise<void> {
    // 
    await this.transactionScope.run(() => this.datastore.revokeSession(sessionId));
  }
}

// 
