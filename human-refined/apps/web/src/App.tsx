import { loadInstalledFonts } from "./data/api/font-library-interface";
import { useEffect, useMemo, useState } from "react";
import { loadResourceBudgets } from "./data/api/resource-budget-interface";
import type { ReactElement } from "react";
import {
  Box,
  Alert,
  Button,
  CircularProgress,
  CssBaseline,
  ThemeProvider,
} from "@mui/material";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
  useQuery,
} from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { AccountAuthenticationInterface } from "./auth/AccountAuthenticationInterface";
import { AuthenticatedPrincipalAccountControlBoundary } from "./auth/authenticated-principal-account-control-boundary";
import { ApplicationShellPassage } from "./app/ApplicationShellPassage";
import { ApplicationShellMountLifecycle } from "./app/application-shell-mount-lifecycle";
import type { AccountIdentity } from "./models/design-primitives";
import { AuthSessionProjection } from "./state/auth-session-projection";
import { TemplateProjection } from "./editor/templates/template-projection";
import { useEditorUiTheme } from "./theme/useEditorTheme";
import { synchronizeThemePreference } from "./state/useThemePreferenceStore";

function authenticatedAccountId(
  projection: ReturnType<AuthSessionProjection["getSnapshot"]>,
): AccountIdentity | undefined {
  if (projection === null || projection.result.kind !== "authenticated") {
    return undefined;
  }

  return projection.result.accountId;
}

interface AuthenticatedApplicationProps {
  authSessionProjection: AuthSessionProjection;
  templateProjection: TemplateProjection;
}

function AuthenticatedApplication({
  authSessionProjection,
  templateProjection,
}: AuthenticatedApplicationProps): ReactElement {
  useQuery({ queryKey: ["installed-fonts"], queryFn: loadInstalledFonts, staleTime: Infinity, retry: false });
  const budgets = useQuery({ queryKey: ["resource-budgets"], queryFn: loadResourceBudgets, staleTime: Infinity,
    retry: 1, refetchOnWindowFocus: false });
  useEffect(() => { if (budgets.isSuccess) ApplicationShellPassage.reassessComposition(); }, [budgets.isSuccess]);
  if (budgets.isError) return <Alert severity="error" action={<Button onClick={() => void budgets.refetch()}>Retry</Button>}>
    {budgets.error.message}</Alert>;
  if (!budgets.isSuccess) return <Box sx={{ display: "grid", placeItems: "center", height: "100vh" }}><CircularProgress aria-label="Loading editor resource settings" /></Box>;

  return (
    <>
      <ApplicationShellPassage ui_store={authSessionProjection} />
      <ApplicationShellMountLifecycle
        applicationShell={ApplicationShellPassage}
        templateProjection={templateProjection}
      />
    </>
  );
}

function ApplicationComposition(): ReactElement {
  const queryClient = useQueryClient();
  const [authSessionProjection] = useState(() => new AuthSessionProjection());
  const sessionBoundary = useMemo(
    () =>
      new AuthenticatedPrincipalAccountControlBoundary(
        queryClient,
        authSessionProjection,
      ),
    [authSessionProjection, queryClient],
  );
  const [sessionResolutionComplete, setSessionResolutionComplete] =
    useState(false);
  const sessionProjection = authSessionProjection.useSnapshot();
  const accountId = authenticatedAccountId(sessionProjection);
  const templateProjection = useMemo(
    () =>
      accountId === undefined ? null : new TemplateProjection(accountId),
    [accountId],
  );

  useEffect(() => {
    let active = true;

    void sessionBoundary
      .ResolveAuthenticatedPrincipalForProjection()
      .catch(() => undefined)
      .finally(() => {
        if (active) {
          setSessionResolutionComplete(true);
        }
      });

    return () => {
      active = false;
      sessionBoundary.stopCurrentSessionResolution();
    };
  }, [sessionBoundary]);

  if (!sessionResolutionComplete) {
    return (
      <Box
        sx={{
          display: "grid",
          minHeight: "100vh",
          placeItems: "center",
        }}
      >
        <CircularProgress aria-label="Resolving current session" />
      </Box>
    );
  }

  if (accountId !== undefined && templateProjection !== null) {
    return (
      <AuthenticatedApplication
        authSessionProjection={authSessionProjection}
        templateProjection={templateProjection}
      />
    );
  }

  return (
    <Box sx={{ minHeight: "100vh" }}>
      <AccountAuthenticationInterface ui_store={authSessionProjection} />
    </Box>
  );
}

export function App(): ReactElement {
  const editorUiTheme = useEditorUiTheme();
  useEffect(synchronizeThemePreference, []);
  const [queryClient] = useState(() => new QueryClient());

  return (
    <ThemeProvider theme={editorUiTheme}>
      <CssBaseline />
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={applicationRouter} />
      </QueryClientProvider>
    </ThemeProvider>
  );
}

// Workspace selection belongs to the shell. This root route supplies the
// editor's unsaved-transition blocker without assigning workspace URLs.
const applicationRouter = createBrowserRouter([
  {
    path: "*",
    element: <ApplicationComposition />,
  },
]);
