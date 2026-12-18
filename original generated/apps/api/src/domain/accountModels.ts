import type {
  AccountIdentity,
  AccountSessionIdentity,
  AccountSessionLifecycleState,
  ImageSourceIdentity,
  ImageSourceMediaType,
  ServerValidatedAuthenticationEvidence,
} from "./primitives";

export interface AccountOwnedImmutableImageSourceRecord {
  sourceId: ImageSourceIdentity;
  ownerAccountId: AccountIdentity;
  filename: string;
  mediaType: ImageSourceMediaType;
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
}

export interface Argon2idPasswordVerifier {
  scheme: "argon2id";
  salt: Uint8Array;
  digest: Uint8Array;
  memoryKiB: number;
  passes: number;
}

export interface OwnedResourceOperationAuthorizationContext {
  authenticationEvidence: ServerValidatedAuthenticationEvidence;
  resourceId: string;
  operationIdentifier: string;
}

export interface AccountImageSourceQuotaUsage {
  accountId: AccountIdentity;
  committedDistinctSourceBytes: number;
  limitBytes: 314572800;
}

export interface AccountSessionRecord {
  sessionId: AccountSessionIdentity;
  accountId: AccountIdentity;
  tokenVerifier: Uint8Array;
  state: AccountSessionLifecycleState;
}

export interface OwnedAccountCredentialRecord {
  accountId: AccountIdentity;
  email: string;
  normalizedEmail: string;
  passwordVerifier: Argon2idPasswordVerifier;
}
