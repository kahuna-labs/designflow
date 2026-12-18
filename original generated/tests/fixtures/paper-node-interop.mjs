import { createRequire } from "node:module";
import { resolve } from "node:path";

// The focused Node test bundle runs from the repository root and needs Paper.js's actual CommonJS export.
const require = createRequire(resolve(process.cwd(), "apps/web/package.json"));
const paper = require("paper");

export default paper;
export const PaperScope = paper.PaperScope;
