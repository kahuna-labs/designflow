import type { ReactElement } from "react";
import { Box } from "@mui/material";

interface DesignFlowMarkProps {
  size?: number;
}

export function DesignFlowMark({ size = 34 }: DesignFlowMarkProps): ReactElement {
  return (
    <Box
      aria-hidden="true"
      component="span"
      sx={{
        display: "grid",
        width: size,
        height: size,
        flex: "0 0 auto",
        placeItems: "center",
        overflow: "hidden",
        borderRadius: size >= 40 ? "12px" : "10px",
        bgcolor: "primary.main",
        color: "common.white",
        boxShadow: "0 4px 11px var(--df-accent-shadow)",
      }}
    >
      <svg
        focusable="false"
        width={size * 0.65}
        height={size * 0.65}
        viewBox="0 0 24 24"
        fill="none"
      >
        <rect
          x="3.25"
          y="3.25"
          width="13.5"
          height="13.5"
          rx="2.25"
          stroke="currentColor"
          strokeWidth="1.8"
          opacity="0.9"
        />
        <path
          d="M10 10h10.75v10.75H10z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M13 13h4.75M13 16h2.75"
          fill="none"
          stroke="var(--df-accent-dark, #3935a5)"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </Box>
  );
}
