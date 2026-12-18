import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import type { GetApiAuthSession } from "../contracts/api-routes-authentication";
import type {
  HttpErrorTransportBody,
  RuntimeIssue,
} from "../contracts/http";
import { HttpApiClient } from "../data/api/http-api-client";
import { FrontendRuntimeConfig } from "../data/api/frontend-runtime-config";
import type { AccountIdentity } from "../models/design-primitives";
import type { CurrentSessionPrincipalResult } from "../models/runtime-projections";
import { AuthSessionProjection } from "../state/auth-session-projection";

const CURRENT_SESSION_QUERY_KEY = [
  "authenticated_principal",
  "current_session",
] as const;

const CURRENT_SESSION_PATH: GetApiAuthSession["path"] =
  "/api/auth/session";

function isHttpErrorTransportBody(
  value: unknown,
): value is HttpErrorTransportBody {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  return (
    "code" in value &&
    typeof value.code === "string" &&
    "message" in value &&
    typeof value.message === "string" &&
    "correlationId" in value &&
    typeof value.correlationId === "string"
  );
}

function runtimeIssueFromError(error: unknown): RuntimeIssue {
  if (
    typeof error !== "object" ||
    error === null ||
    !("body" in error)
  ) {
    return createCurrentSessionResolutionIssue(error);
  }

  const body: unknown = error.body;
  return isHttpErrorTransportBody(body)
    ? body
    : createCurrentSessionResolutionIssue(error);
}

function createCurrentSessionResolutionIssue(error: unknown): RuntimeIssue {
  const isConfigurationError =
    error instanceof Error &&
    (error.name === "FrontendHttpApiConfigurationError" ||
      error.message.includes("Frontend HTTP API configuration is missing or invalid"));
  const cryptoApi = globalThis.crypto;
  const correlationId =
    typeof cryptoApi?.randomUUID === "function"
      ? cryptoApi.randomUUID()
      : `session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  return {
    code: isConfigurationError
      ? "frontend_http_api_configuration_invalid"
      : "current_session_resolution_failed",
    message: isConfigurationError
      ? `${error.message} Set VITE_FRONTEND_HTTP_API_BASE to the configured API origin.`
      : "The current session could not be resolved. Check the API connection and retry.",
    correlationId,
  };
}

function parseCurrentSessionPrincipalResult(
  value: unknown,
): CurrentSessionPrincipalResult {
  if (
    typeof value !== "object" ||
    value === null ||
    !("kind" in value) ||
    typeof value.kind !== "string"
  ) {
    throw new TypeError("The current-session response has an invalid shape.");
  }

  if (value.kind === "no_authenticated_principal") {
    return { kind: "no_authenticated_principal" };
  }

  if (
    value.kind === "authenticated" &&
    "accountId" in value &&
    typeof value.accountId === "string"
  ) {
    const accountId = value.accountId as AccountIdentity;
    const email = "email" in value ? value.email : undefined;
    if (email !== undefined && typeof email !== "string") {
      throw new TypeError("The current-session email has an invalid shape.");
    }
    return { kind: "authenticated", accountId, ...(email === undefined ? {} : { email }) };
  }

  throw new TypeError("The current-session response has an invalid shape.");
}

export class AuthenticatedPrincipalAccountControlBoundary {
  private readonly currentSessionQueryObserver: QueryObserver<
    CurrentSessionPrincipalResult,
    Error,
    CurrentSessionPrincipalResult,
    CurrentSessionPrincipalResult,
    typeof CURRENT_SESSION_QUERY_KEY
  >;

  private unsubscribeCurrentSessionObserver: (() => void) | null = null;

  constructor(
    private readonly queryClient: QueryClient,
    private readonly authSessionProjection: AuthSessionProjection,
    private readonly httpApiClient: HttpApiClient = new HttpApiClient(),
  ) {
    this.currentSessionQueryObserver = new QueryObserver(queryClient, {
      queryKey: CURRENT_SESSION_QUERY_KEY,
      queryFn: () => this.requestCurrentSession(),
      staleTime: 0,
    });
  }

  // 
  startCurrentSessionResolution(): void {
    if (this.unsubscribeCurrentSessionObserver !== null) {
      void this.currentSessionQueryObserver.refetch();
      return;
    }

    this.unsubscribeCurrentSessionObserver =
      this.currentSessionQueryObserver.subscribe((queryResult) => {
        this.reconcileQueryObserverResult(queryResult);
      });
  }

  stopCurrentSessionResolution(): void {
    this.unsubscribeCurrentSessionObserver?.();
    this.unsubscribeCurrentSessionObserver = null;
  }

  // 
  async ResolveAuthenticatedPrincipalForProjection(): Promise<CurrentSessionPrincipalResult> {
    try {
      const result = await this.queryClient.fetchQuery({
        queryKey: CURRENT_SESSION_QUERY_KEY,
        queryFn: () => this.requestCurrentSession(),
        staleTime: 0,
      });

      this.reconcileCurrentSession(result);
      return result;
    } catch (error) {
      this.reconcileQueryFailure(error);
      throw error;
    }
  }

  // 
  onCurrentSessionResult(queryResult: {
    data?: CurrentSessionPrincipalResult;
    error?: RuntimeIssue;
  }): void {
    if (queryResult.error !== undefined) {
      this.authSessionProjection.reconcileCurrentSessionResult(
        null,
        queryResult.error,
      );
      return;
    }

    if (queryResult.data !== undefined) {
      this.reconcileCurrentSession(queryResult.data);
    }
  }

  // 
  async refreshCurrentSession(): Promise<CurrentSessionPrincipalResult> {
    return this.ResolveAuthenticatedPrincipalForProjection();
  }

  reconcileCurrentSession(result: CurrentSessionPrincipalResult): void {
    this.authSessionProjection.reconcileCurrentSessionResult(result);
  }

  private async requestCurrentSession(): Promise<CurrentSessionPrincipalResult> {
    const apiBase = FrontendRuntimeConfig.getFrontendHttpApiBase();

    if (apiBase === null) {
      throw new Error(
        "Frontend HTTP API configuration is missing or invalid; current-session resolution was not sent.",
      );
    }

    const response = await this.httpApiClient.request<unknown>({
      method: "GET",
      path: CURRENT_SESSION_PATH,
    });

    return parseCurrentSessionPrincipalResult(response.body);
  }

  private reconcileQueryObserverResult(
    queryResult: ReturnType<
      QueryObserver<
        CurrentSessionPrincipalResult,
        Error
      >["getCurrentResult"]
    >,
  ): void {
    if (queryResult.isError) {
      this.reconcileQueryFailure(queryResult.error);
      return;
    }

    if (queryResult.isSuccess) {
      this.onCurrentSessionResult({ data: queryResult.data });
    }
  }

  private reconcileQueryFailure(error: unknown): void {
    const issue = runtimeIssueFromError(error);
    this.onCurrentSessionResult({ error: issue });
  }
}

// 
