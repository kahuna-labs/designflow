import { Children, isValidElement, useState, type ReactNode } from "react";
import Alert, { type AlertProps } from "@mui/material/Alert";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";

function messageText(children: ReactNode): string {
  return Children.toArray(children).map((child) => {
    if (typeof child === "string" || typeof child === "number") return String(child);
    return isValidElement<{ children?: ReactNode }>(child) ? messageText(child.props.children) : "";
  }).join("");
}

/** Feedback can always be dismissed, even when its owner has no close handler. */
export function FeedbackAlert({ children, action, onClose, closeText = "Dismiss notification", sx, ...props }: AlertProps): React.JSX.Element | null {
  const messageKey = `${props.severity ?? "success"}:${messageText(children)}`;
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  if (dismissedKey === messageKey) return null;

  return <Alert {...props} sx={[{
    "& .MuiAlert-message": { minWidth: 0, whiteSpace: "pre-line", overflowWrap: "anywhere" },
    "& .MuiAlert-action": { flexShrink: 0 },
  }, ...(Array.isArray(sx) ? sx : sx === undefined ? [] : [sx])]} action={<Stack direction="row" alignItems="center" spacing={0.5}>
    {action}
    <Tooltip title={closeText}>
      <IconButton aria-label={closeText} color="inherit" size="small"
        onClick={(event) => { setDismissedKey(messageKey); onClose?.(event); }}
        sx={{ width: 28, height: 28, p: 0.5 }}>
        <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="m5 5 14 14M19 5 5 19" />
        </svg>
      </IconButton>
    </Tooltip>
  </Stack>}>{children}</Alert>;
}
