import type { ReactElement, ReactNode } from "react";
import { FeedbackAlert as Alert } from "./FeedbackAlert";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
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
            id={notice.id}
            action={notice.action}
            onClose={notice.onClose}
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
