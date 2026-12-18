import type { FastifyError } from "fastify";
import { ZodError } from "zod";

import type {
  AccountOperationFailure,
  HttpErrorTransportBody,
  RuntimeIssue,
} from "../contracts/errorContracts";
import { SqliteStorageFailureMapper } from "../db/sqlite-storage-failure-mapper.js";
import type { PackageImportFailure } from "../packages/package-import-processor.js";

type ErrorResponse = {
  statusCode: number;
  contentType: "application/json";
  body: HttpErrorTransportBody;
};

type FastifyErrorWithStatus = FastifyError & { statusCode: number };

type ProcessorErrorWithDetails = {
  statusCode: number;
  code: string;
  message: string;
};

function requestValidationMessage(error: ZodError): string {
  const messages = error.issues.map(issue => {
    const path = issue.path.length === 0 ? "request" : issue.path.map((part, index) =>
      typeof part === "number" ? `[${part}]` : `${index === 0 ? "" : "."}${part}`).join("");
    switch (issue.code) {
      case "unrecognized_keys": return `${path}: unsupported fields ${issue.keys.join(", ")}.`;
      case "invalid_type": return `${path}: expected ${issue.expected}, received ${issue.received}.`;
      case "invalid_enum_value": return `${path}: expected one of ${issue.options.join(", ")}.`;
      case "too_small": return `${path}: below the required minimum ${issue.minimum}.`;
      case "too_big": return `${path}: exceeds the permitted maximum ${issue.maximum}.`;
      case "invalid_string": return `${path}: invalid format.`;
      default: return `${path}: failed validation (${issue.code}).`;
    }
  });
  return `The request is invalid.\n${[...new Set(messages)].join("\n")}`;
}

const imageFailureCodesByStatus: Readonly<Record<number, readonly string[]>> = {
  404: ["IMAGE_SOURCE_NOT_FOUND"],
  409: ["IMAGE_SOURCE_IN_USE"],
  413: ["IMAGE_SOURCE_TOO_LARGE"],
  422: ["INVALID_IMAGE_SOURCE"],
  429: [
    "IMAGE_SOURCE_DOCUMENT_LIMIT_REACHED",
    "IMAGE_SOURCE_ACCOUNT_QUOTA_EXCEEDED",
  ],
};

function isFastifyErrorWithStatus(
  error: unknown,
): error is FastifyErrorWithStatus {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  );
}

function isAccountOperationFailure(
  error: unknown,
): error is AccountOperationFailure {
  if (typeof error !== "object" || error === null || !("kind" in error)) {
    return false;
  }

  return (
    error.kind === "duplicate_email" ||
    error.kind === "registration_rule_failure" ||
    error.kind === "sign_in_rule_failure" ||
    error.kind === "invalid_credentials"
  );
}

function isPackageImportFailure(
  error: unknown,
): error is PackageImportFailure {
  if (!(error instanceof Error) || !("kind" in error)) {
    return false;
  }

  return (
    error.kind === "authentication_denied" ||
    error.kind === "invalid_package" ||
    error.kind === "quota_exceeded" ||
    error.kind === "source_staging_unavailable"
  );
}

function isProcessorErrorWithDetails(
  error: unknown,
): error is ProcessorErrorWithDetails {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof error.statusCode === "number" &&
    "code" in error &&
    typeof error.code === "string" &&
    "message" in error &&
    typeof error.message === "string"
  );
}

function isRegistrationFailure(
  error: unknown,
): error is ProcessorErrorWithDetails {
  return (
    isProcessorErrorWithDetails(error) &&
    ((error.statusCode === 409 && error.code === "email_already_registered") ||
      (error.statusCode === 422 &&
        error.code === "invalid_registration_details"))
  );
}

function isImageAssetFailure(
  error: unknown,
): error is ProcessorErrorWithDetails {
  if (
    !isProcessorErrorWithDetails(error) ||
    typeof error.message !== "string"
  ) {
    return false;
  }

  return (
    imageFailureCodesByStatus[error.statusCode]?.includes(error.code) ?? false
  );
}

function isInvalidCredentialsError(error: unknown): error is Error {
  return (
    error instanceof Error && error.message === "Invalid email or password."
  );
}

export class FastifyErrorResponseMapper {
  /**
   * 
   * Reports controlled validation rules and field paths, excluding submitted
   * values, raw exception messages and internal stack traces.
   */
  public mapError(error: unknown, correlationId: string): ErrorResponse {
    const knownFailure = this.responseForKnownFailure(error, correlationId);
    if (knownFailure !== undefined) {
      return knownFailure;
    }

    if (error instanceof ZodError) {
      return this.responseWithDetails(400, "INVALID_REQUEST", requestValidationMessage(error), correlationId);
    }

    if (isFastifyErrorWithStatus(error)) {
      return this.responseForStatus(error.statusCode, correlationId);
    }

    return this.responseForStatus(500, correlationId);
  }

  /**
   * 
   * Normalizes SQLite failures before mapping them; rollback and staged-file
   * cleanup remain owned by their respective processors.
   */
  public mapOperationError(
    error: unknown,
    correlationId: string,
  ): ErrorResponse {
    const normalizedError =
      error instanceof Error
        ? SqliteStorageFailureMapper.normalizePersistenceFailure(error)
        : error;

    const knownFailure = this.responseForKnownFailure(
      normalizedError,
      correlationId,
    );
    if (knownFailure !== undefined) {
      return knownFailure;
    }

    // SqliteStorageFailureMapper assigns this name to normalized persistence failures.
    if (
      normalizedError instanceof Error &&
      normalizedError.name === "TemporaryPersistenceUnavailableError"
    ) {
      return this.responseForStatus(503, correlationId);
    }

    if (isFastifyErrorWithStatus(normalizedError)) {
      return this.responseForStatus(normalizedError.statusCode, correlationId);
    }

    return this.responseForStatus(500, correlationId);
  }

  private responseForKnownFailure(
    error: unknown,
    correlationId: string,
  ): ErrorResponse | undefined {
    if (error instanceof Error && error.name === "DocumentOperationError" &&
        isProcessorErrorWithDetails(error) && error.statusCode === 400 && error.code === "invalid_request") {
      return this.responseWithDetails(400, "INVALID_REQUEST", error.message, correlationId);
    }
    if (isProcessorErrorWithDetails(error) && error.code === "INVALID_FIGMA_FILE" && error.statusCode === 422) {
      return this.responseWithDetails(422, error.code, error.message, correlationId);
    }
    if (isPackageImportFailure(error)) {
      switch (error.kind) {
        case "authentication_denied":
          return this.responseForStatus(403, correlationId);
        case "invalid_package":
          return this.responseWithDetails(
            422,
            "INVALID_PACKAGE",
            "The package is invalid or unsupported.",
            correlationId,
          );
        case "quota_exceeded":
          return this.responseForStatus(429, correlationId);
        case "source_staging_unavailable":
          return this.responseForStatus(503, correlationId);
      }
    }

    if (isRegistrationFailure(error)) {
      return this.responseWithDetails(
        error.statusCode,
        error.code,
        error.message,
        correlationId,
      );
    }

    if (isAccountOperationFailure(error)) {
      switch (error.kind) {
        case "duplicate_email":
          return this.responseWithDetails(
            409,
            "email_already_registered",
            "An account with this email already exists.",
            correlationId,
          );
        case "registration_rule_failure":
          return this.responseWithDetails(
            422,
            "invalid_registration_details",
            "The submitted registration details are invalid.",
            correlationId,
          );
        case "sign_in_rule_failure":
          return this.responseWithDetails(
            422,
            "invalid_sign_in_details",
            "The submitted sign-in details are invalid.",
            correlationId,
          );
        case "invalid_credentials":
          return this.responseWithDetails(
            401,
            "invalid_credentials",
            "Invalid email or password.",
            correlationId,
          );
      }
    }

    if (isImageAssetFailure(error)) {
      return this.responseWithDetails(
        error.statusCode,
        error.code,
        error.message,
        correlationId,
      );
    }

    if (isInvalidCredentialsError(error)) {
      return this.responseWithDetails(
        401,
        "invalid_credentials",
        "Invalid email or password.",
        correlationId,
      );
    }

    return undefined;
  }

  private responseForStatus(
    statusCode: number,
    correlationId: string,
  ): ErrorResponse {
    let code: string;
    let message: string;

    switch (statusCode) {
      case 400:
        code = "INVALID_REQUEST";
        message = "The request is invalid.";
        break;
      case 401:
        code = "AUTHENTICATION_FAILED";
        message = "Authentication failed.";
        break;
      case 403:
        code = "REQUEST_NOT_PERMITTED";
        message = "The request is not permitted.";
        break;
      case 404:
        code = "RESOURCE_NOT_FOUND";
        message = "The requested resource was not found.";
        break;
      case 409:
        code = "REQUEST_CONFLICT";
        message = "The request conflicts with existing state.";
        break;
      case 413:
        code = "REQUEST_TOO_LARGE";
        message = "The submitted content exceeds the permitted size.";
        break;
      case 422:
        code = "INVALID_INPUT";
        message = "The submitted input is invalid.";
        break;
      case 429:
        code = "QUOTA_EXCEEDED";
        message = "The request exceeds an applicable quota or limit.";
        break;
      case 503:
        code = "SERVICE_UNAVAILABLE";
        message = "The service is temporarily unavailable.";
        break;
      default:
        code = "INTERNAL_SERVER_ERROR";
        message = "The request could not be completed.";
        break;
    }

    return this.responseWithDetails(statusCode, code, message, correlationId);
  }

  private responseWithDetails(
    statusCode: number,
    code: string,
    message: string,
    correlationId: string,
  ): ErrorResponse {
    const issue: RuntimeIssue = { code, message, correlationId };
    const body: HttpErrorTransportBody = issue;

    return { statusCode, contentType: "application/json", body };
  }
}

//
