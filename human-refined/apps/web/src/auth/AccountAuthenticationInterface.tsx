import { useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, JSX } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  PostApiAccounts,
  PostApiAuthSignIn,
  PostApiAuthSignOut,
} from "../contracts/api-routes-authentication";
import type {
  AccountRegistrationTransportRequest,
  HttpErrorTransportBody,
  SignInTransportRequest,
} from "../contracts/http";
import { AuthenticatedPrincipalAccountControlBoundary } from "./authenticated-principal-account-control-boundary";
import { FrontendRuntimeConfig } from "../data/api/frontend-runtime-config";
import { HttpApiClient } from "../data/api/http-api-client";
import type { DesignFlowStateStoreAccess } from "../state/auth-session-projection";
import type {
  AuthenticatedAccountIdentityProjection,
  CurrentSessionPrincipalResult,
} from "../models/runtime-projections";
import { DesignFlowMark } from "../components/DesignFlowMark";
import {
  FeedbackToastStack,
  type FeedbackToastNotice,
} from "../components/FeedbackToastStack";

const REGISTER_PATH: PostApiAccounts["path"] = "/api/accounts";
const SIGN_IN_PATH: PostApiAuthSignIn["path"] = "/api/auth/sign-in";
const SIGN_OUT_PATH: PostApiAuthSignOut["path"] = "/api/auth/sign-out";
const httpApiClient = new HttpApiClient();

interface AccountAuthenticationInterfaceProps {
  ui_store: DesignFlowStateStoreAccess;
}

interface RegistrationSuccess {
  status: 201;
}

interface SignInSuccess {
  status: 204;
}

interface SignOutSuccess {
  status: 204;
}

class FrontendApiConfigurationError extends Error {
  constructor() {
    super("Frontend HTTP API configuration is missing or invalid.");
    this.name = "FrontendApiConfigurationError";
  }
}

function requireConfiguredApiBase(): void {
  if (FrontendRuntimeConfig.getFrontendHttpApiBase() === null) {
    throw new FrontendApiConfigurationError();
  }
}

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

function httpErrorBody(error: unknown): HttpErrorTransportBody | null {
  if (typeof error !== "object" || error === null || !("body" in error)) {
    return null;
  }

  const body: unknown = error.body;
  return isHttpErrorTransportBody(body) ? body : null;
}

function contextualErrorMessage(error: unknown, fallback: string): string {
  const body = httpErrorBody(error);

  if (body !== null) {
    return `${body.message} (${body.code}; reference ${body.correlationId})`;
  }

  if (error instanceof FrontendApiConfigurationError) {
    return error.message;
  }

  return fallback;
}

function credentialsValidationErrors(
  email: string,
  password: string,
): { emailError: string; passwordError: string } {
  return {
    emailError:
      email.trim().length === 0 ? "Enter an email address." : "",
    passwordError:
      password.length === 0 ? "Enter a password." : "",
  };
}

export interface AccountAuthenticationSignOutAccess {
  signOut(): Promise<void>;
  retryCurrentSession(): Promise<void>;
  isPending: boolean;
  isRetryingSession: boolean;
  errorMessage: string | undefined;
}

export function useAccountAuthenticationSignOut(
  ui_store: DesignFlowStateStoreAccess,
): AccountAuthenticationSignOutAccess {
  const queryClient = useQueryClient();
  const currentSessionBoundary = useMemo(
    () =>
      new AuthenticatedPrincipalAccountControlBoundary(
        queryClient,
        ui_store,
        httpApiClient,
      ),
    [queryClient, ui_store],
  );
  const signOutPendingRef = useRef(false);
  const sessionRetryPendingRef = useRef(false);
  const [isRetryingSession, setIsRetryingSession] = useState(false);
  const [identityResolutionError, setIdentityResolutionError] =
    useState<string | undefined>();

  const signOutMutation = useMutation<SignOutSuccess, unknown, void>({
    mutationFn: async () => {
      requireConfiguredApiBase();

      const response = await httpApiClient.request<void>({
        method: "POST",
        path: SIGN_OUT_PATH,
      });

      if (response.status !== 204) {
        throw new TypeError(
          `Sign-out returned unexpected HTTP status ${response.status}.`,
        );
      }

      return { status: 204 };
    },
    onSuccess: async (response) => {
      if (response.status !== 204) {
        throw new TypeError("Sign-out response was not HTTP 204.");
      }

      try {
        await currentSessionBoundary.refreshCurrentSession();
      } catch (error) {
        setIdentityResolutionError(
          contextualErrorMessage(
            error,
            "Sign-out succeeded, but current-session identity could not be resolved.",
          ),
        );
      }
    },
    onSettled: () => {
      signOutPendingRef.current = false;
    },
  });

  function signOut(): Promise<void> {
    if (signOutPendingRef.current || signOutMutation.isPending) {
      return Promise.resolve();
    }

    signOutMutation.reset();
    setIdentityResolutionError(undefined);
    signOutPendingRef.current = true;

    return signOutMutation
      .mutateAsync(undefined)
      .then(() => undefined, () => undefined)
      .finally(() => {
        signOutPendingRef.current = false;
      });
  }

  async function retryCurrentSession(): Promise<void> {
    if (sessionRetryPendingRef.current) {
      return;
    }

    sessionRetryPendingRef.current = true;
    setIsRetryingSession(true);
    setIdentityResolutionError(undefined);

    try {
      await currentSessionBoundary.refreshCurrentSession();
    } catch (error) {
      setIdentityResolutionError(
        contextualErrorMessage(
          error,
          "Current-session identity could not be resolved. Check the API connection and retry.",
        ),
      );
    } finally {
      sessionRetryPendingRef.current = false;
      setIsRetryingSession(false);
    }
  }

  const errorMessage = signOutMutation.error
    ? contextualErrorMessage(
        signOutMutation.error,
        "Sign-out could not be completed. Your current identity has been retained.",
      )
    : identityResolutionError;

  return {
    signOut,
    retryCurrentSession,
    isPending: signOutMutation.isPending || signOutPendingRef.current,
    isRetryingSession,
    errorMessage,
  };
}

function samePrincipalResult(
  left: CurrentSessionPrincipalResult,
  right: CurrentSessionPrincipalResult,
): boolean {
  if (left.kind !== right.kind) {
    return false;
  }

  return (
    left.kind !== "authenticated" ||
    (right.kind === "authenticated" && left.accountId === right.accountId && left.email === right.email)
  );
}

function reassessComposition(
  uiStore: DesignFlowStateStoreAccess,
): AuthenticatedAccountIdentityProjection | null {
  return uiStore.getSnapshot();
}

export function AccountAuthenticationInterface({
  ui_store,
}: AccountAuthenticationInterfaceProps): JSX.Element {
  const queryClient = useQueryClient();
  const currentSessionBoundary = useMemo(
    () =>
      new AuthenticatedPrincipalAccountControlBoundary(
        queryClient,
        ui_store,
        httpApiClient,
      ),
    [queryClient, ui_store],
  );
  const identityProjection = ui_store.useSnapshot();
  const identityIssue = ui_store.useIssue();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [registrationFeedback, setRegistrationFeedback] = useState("");
  const [signInFeedback, setSignInFeedback] = useState("");
  const [identityResolutionFeedback, setIdentityResolutionFeedback] =
    useState("");
  const [dismissedToastId, setDismissedToastId] = useState<string | null>(null);
  const {
    signOut,
    retryCurrentSession: retrySharedCurrentSession,
    isPending: signOutPending,
    isRetryingSession,
    errorMessage: signOutError,
  } = useAccountAuthenticationSignOut(ui_store);
  const registrationPendingRef = useRef(false);
  const signInPendingRef = useRef(false);

  const registrationMutation = useMutation<
    RegistrationSuccess,
    unknown,
    AccountRegistrationTransportRequest
  >({
    mutationFn: async (credentials) => {
      requireConfiguredApiBase();

      const response = await httpApiClient.request<
        void,
        AccountRegistrationTransportRequest
      >({
        method: "POST",
        path: REGISTER_PATH,
        body: credentials,
      });

      if (response.status !== 201) {
        throw new TypeError(
          `Registration returned unexpected HTTP status ${response.status}.`,
        );
      }

      return { status: 201 };
    },
    onSuccess: (response) => handleRegistrationOutcome(response),
    onSettled: () => handleRegistrationSettled(),
  });

  const signInMutation = useMutation<
    SignInSuccess,
    unknown,
    SignInTransportRequest
  >({
    mutationFn: async (credentials) => {
      requireConfiguredApiBase();

      const response = await httpApiClient.request<
        void,
        SignInTransportRequest
      >({
        method: "POST",
        path: SIGN_IN_PATH,
        body: credentials,
      });

      if (response.status !== 204) {
        throw new TypeError(
          `Sign-in returned unexpected HTTP status ${response.status}.`,
        );
      }

      return { status: 204 };
    },
    onSuccess: (response) => handleSignInResponse(response),
    onSettled: () => {
      signInPendingRef.current = false;
    },
  });

  function handleEmailChange(
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): void {
    const nextEmail = event.target.value;
    setEmail(nextEmail);
    setEmailError(
      nextEmail.trim().length === 0 ? "Enter an email address." : "",
    );
  }

  function handlePasswordChange(
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): void {
    const nextPassword = event.target.value;
    setPassword(nextPassword);
    setPasswordError(
      nextPassword.length === 0 ? "Enter a password." : "",
    );
  }

  function handleRegistrationPending(): void {
    registrationMutation.reset();
    setRegistrationFeedback("");
    registrationPendingRef.current = true;
  }

  function handleRegistrationOutcome(
    outcome: RegistrationSuccess,
  ): void {
    if (outcome.status !== 201) {
      throw new TypeError("Registration outcome was not HTTP 201.");
    }

    setRegistrationFeedback(
      "Account created. You can now sign in.",
    );
  }

  function handleRegistrationSettled(): void {
    registrationPendingRef.current = false;
  }

  function handleRegister(
    registrationEmail: string,
    registrationPassword: string,
  ): Promise<void> {
    const errors = credentialsValidationErrors(
      registrationEmail,
      registrationPassword,
    );
    setEmailError(errors.emailError);
    setPasswordError(errors.passwordError);

    if (errors.emailError !== "" || errors.passwordError !== "") {
      return Promise.resolve();
    }

    if (
      registrationPendingRef.current ||
      registrationMutation.isPending
    ) {
      return Promise.resolve();
    }

    handleRegistrationPending();

    registrationMutation.mutate({
      email: registrationEmail,
      password: registrationPassword,
    });

    return Promise.resolve();
  }

  async function handleRegistrationSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    await handleRegister(email, password);
  }

  function handleSignIn(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void>;
  function handleSignIn(
    credentials: SignInTransportRequest,
  ): Promise<void>;
  function handleSignIn(
    eventOrCredentials:
      | FormEvent<HTMLFormElement>
      | SignInTransportRequest,
  ): Promise<void> {
    let credentials: SignInTransportRequest;

    if ("preventDefault" in eventOrCredentials) {
      eventOrCredentials.preventDefault();
      credentials = { email, password };
    } else {
      credentials = eventOrCredentials;
      if (email !== credentials.email) {
        setEmail(credentials.email);
      }
      if (password !== credentials.password) {
        setPassword(credentials.password);
      }
    }

    const errors = credentialsValidationErrors(
      credentials.email,
      credentials.password,
    );
    setEmailError(errors.emailError);
    setPasswordError(errors.passwordError);

    if (errors.emailError !== "" || errors.passwordError !== "") {
      return Promise.resolve();
    }

    if (signInPendingRef.current || signInMutation.isPending) {
      return Promise.resolve();
    }

    signInMutation.reset();
    setSignInFeedback("");
    setIdentityResolutionFeedback("");
    signInPendingRef.current = true;
    signInMutation.mutate(credentials);

    return Promise.resolve();
  }

  function reconcileCurrentSession(
    result: CurrentSessionPrincipalResult,
  ): void {
    const projection = reassessComposition(ui_store);

    if (
      projection === null ||
      !samePrincipalResult(projection.result, result)
    ) {
      throw new TypeError(
        "The shared current-session projection does not match the resolved result.",
      );
    }

    setIdentityResolutionFeedback("");
    if (result.kind === "authenticated") {
      setSignInFeedback("Your current session is authenticated.");
    } else {
      setSignInFeedback(
        "The current-session result did not establish an authenticated account.",
      );
    }
  }

  async function refreshCurrentSession(): Promise<CurrentSessionPrincipalResult> {
    requireConfiguredApiBase();
    return currentSessionBoundary.refreshCurrentSession();
  }

  async function retryCurrentSession(): Promise<void> {
    setIdentityResolutionFeedback("");
    await retrySharedCurrentSession();
  }

  async function handleSignInResponse(
    response: SignInSuccess,
  ): Promise<void> {
    if (response.status !== 204) {
      throw new TypeError("Sign-in response was not HTTP 204.");
    }

    try {
      const result = await refreshCurrentSession();
      reconcileCurrentSession(result);
    } catch (error) {
      setIdentityResolutionFeedback(
        contextualErrorMessage(
          error,
          "Sign-in succeeded, but current-session identity could not be resolved.",
        ),
      );
    }
  }

  const registrationError = registrationMutation.error
    ? contextualErrorMessage(
        registrationMutation.error,
        "Registration could not be completed. Please try again.",
      )
    : "";

  const signInError = signInMutation.error
    ? contextualErrorMessage(
        signInMutation.error,
        "Sign-in could not be completed. Please check your credentials and try again.",
      )
    : "";

  const notices: FeedbackToastNotice[] = [];
  const sessionStatusNoticeId =
    identityProjection?.result.kind === "authenticated"
      ? "auth-session-active"
      : identityProjection?.result.kind === "no_authenticated_principal"
        ? "auth-session-inactive"
        : null;
  if (
    sessionStatusNoticeId !== null &&
    sessionStatusNoticeId !== dismissedToastId &&
    identityProjection?.result.kind === "authenticated"
  ) {
    notices.push({
      id: sessionStatusNoticeId,
      severity: "success",
      message: "An authenticated session is active.",
      onClose: () => setDismissedToastId(sessionStatusNoticeId),
    });
  } else if (
    sessionStatusNoticeId !== null &&
    sessionStatusNoticeId !== dismissedToastId &&
    identityProjection?.result.kind === "no_authenticated_principal"
  ) {
    notices.push({
      id: sessionStatusNoticeId,
      severity: "info",
      message: "No authenticated session is active.",
      onClose: () => setDismissedToastId(sessionStatusNoticeId),
    });
  }
  const sessionIssueNoticeId =
    identityIssue === undefined
      ? null
      : `auth-session-resolution-error-${identityIssue.correlationId}`;
  if (
    identityIssue !== undefined &&
    sessionIssueNoticeId !== null &&
    sessionIssueNoticeId !== dismissedToastId
  ) {
    notices.push({
      id: sessionIssueNoticeId,
      severity: "error",
      message: `${identityIssue.message} (${identityIssue.code}; reference ${identityIssue.correlationId})`,
      action: (
        <Button
          color="inherit"
          disabled={isRetryingSession}
          onClick={() => void retryCurrentSession()}
          size="small"
        >
          {isRetryingSession ? "Retrying…" : "Retry session"}
        </Button>
      ),
      onClose: () => setDismissedToastId(sessionIssueNoticeId),
    });
  }
  if (identityResolutionFeedback !== "" && identityIssue === undefined) {
    notices.push({
      id: "auth-identity-feedback",
      severity: "error",
      message: identityResolutionFeedback,
      onClose: () => setIdentityResolutionFeedback(""),
    });
  }
  if (registrationFeedback !== "") {
    notices.push({
      id: "registration-feedback",
      severity: "success",
      message: registrationFeedback,
      onClose: () => setRegistrationFeedback(""),
    });
  }
  if (registrationError !== "") {
    notices.push({
      id: "registration-error",
      severity: "error",
      message: registrationError,
      onClose: () => registrationMutation.reset(),
    });
  }
  if (signInFeedback !== "") {
    notices.push({
      id: "sign-in-feedback",
      severity:
        identityProjection?.result.kind === "authenticated" ? "success" : "info",
      message: signInFeedback,
      onClose: () => setSignInFeedback(""),
    });
  }
  if (signInError !== "") {
    notices.push({
      id: "sign-in-error",
      severity: "error",
      message: signInError,
      onClose: () => signInMutation.reset(),
    });
  }
  if (signOutError !== undefined) {
    notices.push({
      id: `sign-out-error-${signOutError}`,
      severity: "error",
      message: signOutError,
      onClose: () => setDismissedToastId(`sign-out-error-${signOutError}`),
    });
  }

  return (
    <Box
      component="main"
      sx={{
        display: "grid",
        minHeight: "100vh",
        placeItems: "center",
        px: { xs: 1.5, sm: 3, md: 5 },
        py: { xs: 2, md: 5 },
        bgcolor: "background.default",
      }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: 1060,
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "0.9fr 1.1fr" },
          overflow: "hidden",
          border: "1px solid rgba(34, 39, 55, 0.1)",
          borderRadius: { xs: 2, md: 2.5 },
          bgcolor: "background.paper",
          boxShadow: "0 20px 58px rgba(32, 38, 50, 0.11)",
        }}
      >
        <Box
          component="section"
          sx={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: { xs: 4, md: 8 },
            minHeight: { md: 540 },
            p: { xs: 3, sm: 4, md: 5 },
            bgcolor: "var(--df-brand-ink)",
            color: "#ffffff",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <DesignFlowMark size={42} />
            <Typography sx={{ fontSize: "1rem", fontWeight: 650, letterSpacing: "-0.02em" }}>
              DesignFlow
            </Typography>
          </Box>
          <Box>
            <Typography
              component="p"
              sx={{
                mb: 1.5,
                color: "var(--df-brand-muted)",
                fontSize: "0.75rem",
                fontWeight: 700,
                letterSpacing: "0.13em",
                textTransform: "uppercase",
              }}
            >
              Your personal design studio
            </Typography>
            <Typography
              component="h1"
              sx={{
                maxWidth: 400,
                mb: 2,
                fontSize: { xs: "2rem", sm: "2.3rem" },
                fontWeight: 650,
                lineHeight: 1.08,
                letterSpacing: "-0.045em",
              }}
            >
              Shape the work you want to put into the world.
            </Typography>
            <Typography sx={{ maxWidth: 390, color: "var(--df-brand-muted)", fontSize: "0.95rem", lineHeight: 1.65 }}>
              Create and refine interface designs, then present and deliver them from one focused workspace.
            </Typography>
          </Box>
          <Stack
            direction="row"
            divider={
              <Box
                sx={{
                  width: "1px",
                  height: "14px",
                  flex: "0 0 1px",
                  bgcolor: "rgba(255,255,255,0.2)",
                }}
              />
            }
            spacing={2}
            sx={{ color: "var(--df-brand-soft)", fontSize: "0.75rem", fontWeight: 600 }}
          >
            <Box>Design</Box>
            <Box>Prototype</Box>
            <Box>Deliver</Box>
          </Stack>
        </Box>

        <Box
          component="section"
          sx={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            minWidth: 0,
            p: { xs: 3, sm: 4, md: 5 },
          }}
        >
          <Box sx={{ mb: 3 }}>
            <Typography color="primary.main" variant="overline">
              Welcome
            </Typography>
            <Typography component="h2" sx={{ mt: 0.5, mb: 0.75 }} variant="h4">
              Continue to your studio
            </Typography>
            <Typography color="text.secondary" variant="body2">
              Sign in or create an account to get started.
            </Typography>
            <Typography color="text.secondary" variant="body2">
              You can use test@test.com pwd:`test` for some demo .fig imports
            </Typography>
          </Box>

          <Stack spacing={2} sx={{ mb: 2.5 }}>
            <TextField
              autoComplete="email"
              error={emailError !== ""}
              fullWidth
              helperText={emailError || " "}
              label="Email"
              onChange={handleEmailChange}
              type="email"
              value={email}
            />

            <TextField
              autoComplete="current-password"
              error={passwordError !== ""}
              fullWidth
              helperText={passwordError || " "}
              label="Password"
              onChange={handlePasswordChange}
              type="password"
              value={password}
            />
          </Stack>

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
              gap: 1.5,
            }}
          >
            <Paper
              component="form"
              elevation={0}
              noValidate
              onSubmit={handleRegistrationSubmit}
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "stretch",
                gap: 1.5,
                p: 2,
                border: "1px solid",
                borderColor: "divider",
                borderRadius: 1.5,
                bgcolor: "#fcfcfd",
                order: { xs: 2, sm: 1 },
              }}
            >
              <Box sx={{ flex: 1 }}>
                <Typography component="h3" variant="subtitle1">
                  Create an account
                </Typography>
                <Typography color="text.secondary" variant="body2">
                  Set up your personal workspace.
                </Typography>
              </Box>
              <Button
                disabled={
                  registrationMutation.isPending ||
                  registrationPendingRef.current
                }
                type="submit"
                variant="outlined"
              >
                {registrationMutation.isPending
                  ? "Creating account…"
                  : "Create account"}
              </Button>
            </Paper>

            <Paper
              component="form"
              elevation={0}
              noValidate
              onSubmit={handleSignIn}
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "stretch",
                gap: 1.5,
                p: 2,
                border: "1px solid",
                borderColor: "var(--df-accent-border)",
                borderRadius: 1.5,
                bgcolor: "#fafaff",
                order: { xs: 1, sm: 2 },
              }}
            >
              <Box sx={{ flex: 1 }}>
                <Typography component="h3" variant="subtitle1">
                  Sign in
                </Typography>
                <Typography color="text.secondary" variant="body2">
                  Pick up where you left off.
                </Typography>
              </Box>
              <Button
                disabled={signInMutation.isPending || signInPendingRef.current}
                type="submit"
                variant="contained"
              >
                {signInMutation.isPending ? "Signing in…" : "Sign in"}
              </Button>
            </Paper>
          </Box>

          {identityProjection?.result.kind === "authenticated" && (
            <Box sx={{ mt: 2, display: "flex", justifyContent: "flex-end" }}>
              <Button
                disabled={signOutPending}
                onClick={() => void signOut()}
                variant="text"
              >
                {signOutPending ? "Signing out…" : "Sign out"}
              </Button>
            </Box>
          )}
        </Box>
      </Box>
      <FeedbackToastStack notices={notices} />
    </Box>
  );
}

//
//
//
//
//
//
//
//
//
//
//
//
//
//
