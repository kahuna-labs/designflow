import eslint from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.git/**",
      "**/.build/**",
      "**/build/**",
      "**/dist/**",
      "**/coverage/**",
      "**/.cache/**",
      "**/vendor/**",
    ],
  },
  {
    ...eslint.configs.recommended,
    files: ["apps/**/*.js"],
    languageOptions: {
      globals: globals.node,
    },
  },
  ...tseslint.configs.recommended,
);
