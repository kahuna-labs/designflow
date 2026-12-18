import { useState } from "react";
import type * as React from "react";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Menu from "@mui/material/Menu";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { RuntimeIssue } from "../contracts/http";
import { useAccountAuthenticationSignOut } from "../auth/AccountAuthenticationInterface";
import { AuthSessionProjection } from "../state/auth-session-projection";
import type {
  AuthenticatedAccountIdentityProjection,
  CurrentSessionPrincipalResult,
} from "../models/runtime-projections";
import type { AccountIdentity } from "../models/design-primitives";
import {
  FeedbackToastStack,
  type FeedbackToastNotice,
} from "../components/FeedbackToastStack";

interface AccountControlProps {
  ui_store: AuthSessionProjection;
}

function readIdentitySnapshot(
  projection: AuthenticatedAccountIdentityProjection,
): React.ReactNode {
  const result: CurrentSessionPrincipalResult = projection.result;

  if (result.kind === "authenticated") {
    const accountId: AccountIdentity = result.accountId;

    return (
      <Typography component="span" noWrap>
        {accountId}
      </Typography>
    );
  }

  return (
    <Typography component="span" noWrap>
      Signed out
    </Typography>
  );
}

function formatIssue(issue: RuntimeIssue): string {
  return `${issue.message} (${issue.code}; reference ${issue.correlationId})`;
}

export function AccountControl({
  ui_store,
}: AccountControlProps): React.JSX.Element {
  const projection = ui_store.useSnapshot();
  const issue = ui_store.useIssue();
  const {
    signOut,
    retryCurrentSession,
    isPending,
    isRetryingSession,
    errorMessage,
  } = useAccountAuthenticationSignOut(ui_store);
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const menuOpen = Boolean(anchorEl);

  function onSignOutClick(event: React.MouseEvent<HTMLButtonElement>): void {
    event.preventDefault();
    void signOut();
  }

  function closeMenu(): void {
    setAnchorEl(null);
  }

  const notices: FeedbackToastNotice[] = [];
  if (issue !== undefined) {
    notices.push({
      id: "account-session-resolution-error",
      severity: "error",
      message: formatIssue(issue),
      action: (
        <Button
          color="inherit"
          disabled={isRetryingSession}
          onClick={() => void retryCurrentSession()}
          size="small"
        >
          {isRetryingSession ? "Retrying…" : "Retry"}
        </Button>
      ),
    });
  }
  if (errorMessage !== undefined) {
    notices.push({
      id: "account-sign-out-error",
      severity: "error",
      message: errorMessage,
    });
  }

  //  Subscribe to the shared projection; query errors do not replace its last authoritative identity result.
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
      <Button
        aria-controls={menuOpen ? "account-control-menu" : undefined}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        variant="outlined"
        onClick={(event) => {
          setAnchorEl(event.currentTarget);
        }}
        size="small"
        sx={{
          minWidth: 0,
          maxWidth: 280,
          minHeight: 36,
          px: 0.75,
          borderColor: issue !== undefined ? "error.main" : "divider",
          bgcolor: "background.paper",
          color: "text.primary",
          "&:hover": { borderColor: "text.secondary", bgcolor: "#f9f9fb" },
        }}
      >
        <Avatar
          aria-hidden="true"
          sx={{
            width: 24,
            height: 24,
            mr: 0.75,
            bgcolor: "primary.main",
            fontSize: "0.7rem",
            fontWeight: 700,
          }}
        >
          <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24">
            <circle cx="12" cy="8" r="3.2" fill="currentColor" />
            <path d="M5.5 20a6.5 6.5 0 0 1 13 0" fill="currentColor" />
          </svg>
        </Avatar>
        {projection === null ? (
          <Typography component="span" noWrap>
            Resolving account
          </Typography>
        ) : (
          readIdentitySnapshot(projection)
        )}
      </Button>

      <Menu
        anchorEl={anchorEl}
        id="account-control-menu"
        onClose={closeMenu}
        open={menuOpen}
      >
        <Box sx={{ px: 2, py: 1, maxWidth: 320 }}>
          {projection === null ? (
            <Typography variant="body2">Resolving account identity</Typography>
          ) : (
            readIdentitySnapshot(projection)
          )}
        </Box>

        {issue !== undefined && (
          <Stack spacing={1} sx={{ px: 1.5, pb: 1 }}>
            <Alert severity="error">{formatIssue(issue)}</Alert>
            <Button
              color="error"
              disabled={isRetryingSession}
              onClick={() => void retryCurrentSession()}
              size="small"
              variant="outlined"
            >
              {isRetryingSession ? "Retrying session…" : "Retry session"}
            </Button>
          </Stack>
        )}

        {projection?.result.kind === "authenticated" && (
          <Stack spacing={1} sx={{ px: 1, pb: 1 }}>
            {errorMessage !== undefined && (
              <Alert severity="error">{errorMessage}</Alert>
            )}
            <Button disabled={isPending} onClick={onSignOutClick} size="small">
              {isPending ? "Signing out…" : "Sign out"}
            </Button>
          </Stack>
        )}
      </Menu>
      <FeedbackToastStack notices={notices} placement="left" />
    </Box>
  );
}

// 
