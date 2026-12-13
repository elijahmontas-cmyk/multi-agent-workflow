import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", ".claude/worktrees/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // The dashboard page runs in the browser with no build step.
    files: ["dashboard/public/**/*.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        document: "readonly", location: "readonly", history: "readonly", EventSource: "readonly", URL: "readonly", URLSearchParams: "readonly",
        window: "readonly", localStorage: "readonly", sessionStorage: "readonly", Notification: "readonly", setInterval: "readonly", fetch: "readonly", queueMicrotask: "readonly",
      },
    },
  },
);
