import { defineConfig, globalIgnores } from "eslint/config";

import globals from "globals";
import js from "@eslint/js";

export default defineConfig([
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.node,
        ...globals.vitest,
        ...globals.browser,
      },
    },

    rules: {
      "func-names": "off",
      "global-require": "off",

      "spaced-comment": [
        "error",
        "always",
        {
          exceptions: ["*", ","],
        },
      ],

      "one-var": "off",
      "one-var-declaration-per-line": "off",
      "no-restricted-syntax": "off",
      "no-redeclare": ["error", { builtinGlobals: false }],
      "no-shadow": "error",
      "no-unused-vars": [
        "error",
        {
          args: "none",
          caughtErrors: "none",
        },
      ],
      "no-eval": "error",
      "vars-on-top": "error",
      "no-array-constructor": "error",
      "no-new-wrappers": "error",
      "consistent-return": "error",
    },
  },
  globalIgnores(["**/express-sample/*", "**/express/*", "**/browser/*"]),
]);
