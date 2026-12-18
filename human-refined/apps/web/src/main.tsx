import {
  Alert,
  Box,
  Button,
  CssBaseline,
  ThemeProvider,
} from "@mui/material";
import { createRoot } from "react-dom/client";
import type { ReactElement } from "react";
import { bundledTextFontsReady } from "../../../packages/design-core/text/shared-text-layout-rules";
import { App } from "./App";
import { useEditorUiTheme } from "./theme/useEditorTheme";

function FontBootstrapFailure(): ReactElement {
  const editorUiTheme = useEditorUiTheme();
  return (
    <ThemeProvider theme={editorUiTheme}>
      <CssBaseline />
      <Box
        role="alert"
        sx={{ maxWidth: 640, mx: "auto", p: 3, pt: 8 }}
      >
        <Alert
          action={
            <Button
              color="inherit"
              onClick={() => window.location.reload()}
              size="small"
            >
              Reload
            </Button>
          }
          severity="error"
        >
          Local font assets could not be loaded. Reload after checking that the application assets are available.
        </Alert>
      </Box>
    </ThemeProvider>
  );
}

const mountContainer = document.getElementById("root");

if (mountContainer === null) {
  throw new Error('The application mount container "#root" was not found.');
}

const root = createRoot(mountContainer);

void bundledTextFontsReady.then(
  () => root.render(<App />),
  () => root.render(<FontBootstrapFailure />),
);
