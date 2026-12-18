import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// Vite SSR cannot infer Paper.js's named exports from its CommonJS bundle.
// This adapter exposes the real package export to the test module runner.
const require = createRequire(
  fileURLToPath(new URL("../../apps/web/package.json", import.meta.url)),
);
const paper = require("paper");

export default paper;
export const PaperScope = paper.PaperScope;
