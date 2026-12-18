import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// Resolve the actual workspace package through Node for Vite SSR's named export.
const require = createRequire(
  fileURLToPath(new URL("../../apps/web/package.json", import.meta.url)),
);
const router = require("react-router-dom");

export const useBlocker = router.useBlocker;
export const createBrowserRouter = router.createBrowserRouter;
export const RouterProvider = router.RouterProvider;
