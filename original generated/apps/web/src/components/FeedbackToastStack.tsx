import type { ReactElement, ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import type { AlertColor } from "@mui/material/Alert";

export interface FeedbackToastNotice {
  id: string;
  message: ReactNode;
  severity: AlertColor;
  icon?: ReactNode;
  action?: ReactNode;
  onClose?: () => void;
}

interface FeedbackToastStackProps {
  notices: readonly FeedbackToastNotice[];
  placement?: "left" | "right";
}

export function FeedbackToastStack({
  notices,
  placement = "right",
}: FeedbackToastStackProps): ReactElement | null {
  if (notices.length === 0) {
    return null;
  }

  return (
    <Box
      aria-label="Notifications"
      component="aside"
      sx={{
        position: "fixed",
        ...(placement === "left"
          ? { left: { xs: "max(12px, env(safe-area-inset-left))", sm: 20 } }
          : { right: { xs: "max(12px, env(safe-area-inset-right))", sm: 20 } }),
        bottom: {
          xs: "max(12px, env(safe-area-inset-bottom))",
          sm: 20,
        },
        zIndex: (theme) => theme.zIndex.snackbar,
        width: "min(440px, calc(100vw - 24px))",
        maxHeight: "min(60vh, 480px)",
        overflowY: "auto",
        overscrollBehavior: "contain",
        pointerEvents: "none",
      }}
    >
      <Stack spacing={1}>
        {notices.map((notice) => (
          <Alert
            key={notice.id}
            action={
              notice.action !== undefined || notice.onClose !== undefined ? (
                <Stack direction="row" alignItems="center" spacing={0.5}>
                  {notice.action}
                  {notice.onClose !== undefined && (
                    <Tooltip title="Dismiss notification">
                      <IconButton
                        aria-label="Dismiss notification"
                        color="inherit"
                        onClick={notice.onClose}
                        size="small"
                      >
                        <span aria-hidden="true">×</span>
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
              ) : undefined
            }
            icon={notice.icon}
            role={notice.severity === "error" ? "alert" : "status"}
            severity={notice.severity}
            sx={{
              alignItems: "center",
              boxShadow: "0 8px 24px rgba(32, 38, 50, 0.13)",
              borderRadius: 2,
              pointerEvents: "auto",
              "& .MuiAlert-message": { py: "5px" },
            }}
          >
            {notice.message}
          </Alert>
        ))}
      </Stack>
    </Box>
  );
}
