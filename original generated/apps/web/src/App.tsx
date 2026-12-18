import { useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import {
  Box,
  CircularProgress,
  CssBaseline,
  ThemeProvider,
} from "@mui/material";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { AccountAuthenticationInterface } from "./auth/AccountAuthenticationInterface";
import { AuthenticatedPrincipalAccountControlBoundary } from "./auth/authenticated-principal-account-control-boundary";
import { ApplicationShellPassage } from "./app/ApplicationShellPassage";
import { ApplicationShellMountLifecycle } from "./app/application-shell-mount-lifecycle";
import type { AccountIdentity } from "./models/design-primitives";
import { AuthSessionProjection } from "./state/auth-session-projection";
import { TemplateProjection } from "./editor/templates/template-projection";
import editorUiTheme from "./theme/editor-ui";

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
  useEffect(() => {
    ApplicationShellPassage.reassessComposition();
  }, []);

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
