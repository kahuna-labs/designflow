import { randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { AccountOperationFailure } from "../contracts/errorContracts.js";
import type {
  Argon2idPasswordVerifier,
  OwnedAccountCredentialRecord,
} from "../domain/accountModels.js";
import type { AccountIdentity } from "../domain/primitives.js";
import { SQLiteDatastore } from "../db/sqlite-datastore.js";
import { SqliteTransactionScope } from "../db/sqlite-transaction-scope.js";

type RegistrationFailureStatus = 409 | 422;
type RegistrationFailureCode =
  | "email_already_registered"
  | "invalid_registration_details";
type RegistrationFailureKind = Extract<
  AccountOperationFailure,
  { kind: "duplicate_email" | "registration_rule_failure" }
>["kind"];

class AccountRegistrationFailure extends Error {
  public constructor(
    public readonly kind: RegistrationFailureKind,
    public readonly statusCode: RegistrationFailureStatus,
    public readonly code: RegistrationFailureCode,
    message: string,
  ) {
    super(message);
    this.name = "AccountRegistrationFailure";
  }
}

export class AccountRegistrationProcessor {
  public constructor(
    private readonly datastore: SQLiteDatastore,
    private readonly transactionScope: SqliteTransactionScope,
  ) {}

  public async registerAccount(email: string, password: string): Promise<void> {
    const trimmedEmail = email.trim();

    if (trimmedEmail.length === 0 || password.length === 0) {
      throw new AccountRegistrationFailure(
        "registration_rule_failure",
        422,
        "invalid_registration_details",
        "Email and password are required.",
      );
    }

    const normalizedEmail = this.normalizeAsciiEmail(trimmedEmail);
    const existingAccount =
      await this.datastore.findAccountByNormalizedEmail(normalizedEmail);

    if (existingAccount !== null) {
      throw this.duplicateEmailFailure();
    }

    const passwordVerifier = await this.derivePasswordVerifier(password);
    const accountRecord: OwnedAccountCredentialRecord = {
      accountId: randomUUID() as AccountIdentity,
      email: trimmedEmail,
      normalizedEmail,
      passwordVerifier,
    };

    try {
      await this.transactionScope.run(() =>
        this.datastore.createAccountRecord(accountRecord),
      );
    } catch (error: unknown) {
      if (this.isNormalizedEmailUniqueViolation(error)) {
        throw this.duplicateEmailFailure();
      }

      throw error;
    }
  }

  private normalizeAsciiEmail(email: string): string {
    return email.replace(/[A-Z]/g, (character) =>
      String.fromCharCode(character.charCodeAt(0) + 32),
    );
  }

  private async derivePasswordVerifier(
    password: string,
  ): Promise<Argon2idPasswordVerifier> {
    const salt = randomBytes(16);
    const digest = await argon2.hash(password, {
      type: argon2.argon2id,
      salt,
      memoryCost: 19 * 1024,
      timeCost: 2,
      raw: true,
    });

    return {
      scheme: "argon2id",
      salt,
      digest,
      memoryKiB: 19 * 1024,
      passes: 2,
    };
  }

  private isNormalizedEmailUniqueViolation(error: unknown): boolean {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      !("message" in error)
    ) {
      return false;
    }

    return (
      error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
      error.message === "UNIQUE constraint failed: accounts.normalized_email"
    );
  }

  private duplicateEmailFailure(): AccountRegistrationFailure {
    return new AccountRegistrationFailure(
      "duplicate_email",
      409,
      "email_already_registered",
      "An account with this email already exists.",
    );
  }
}
