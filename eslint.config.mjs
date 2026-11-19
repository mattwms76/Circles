// https://docs.expo.dev/guides/using-eslint/
import { defineConfig } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";

export default defineConfig([
  expoConfig,
  {
    // This is a stored Host MCP function body, not a JavaScript module. Its top-level
    // `return` is valid only when the Host evaluates the body.
    // Expo creates router declarations under .expo; they are generated, not source.
    // scripts/build-published-web.sh writes the generated publish bundle to dist-web.
    ignores: [
      "dist/*",
      // Archived (not deleted) code: kept in git for reference, never linted or shipped.
      "archive/**",
      "dist-web/**",
      ".expo/**",
      "artifacts/**",
      "scripts/design-audit-workflow.js",
    ],
  },
  {
    // CORS is Node-only server code. It deliberately reads from a fixed allow-list of
    // runtime environment names, which cannot be expressed as Expo's static access.
    files: ["server/_core/cors.ts"],
    rules: {
      "expo/no-dynamic-env-var": "off",
    },
  },
  {
    // The Chat and Moderation screens are split into sibling state hooks. The
    // base hook owns the operation/authority refs and its siblings mutate them
    // (they are plain useRef handles, not props or state). The React compiler
    // rule cannot see that the refs are hook-owned once they pass through the
    // shared ctx.
    files: ["hooks/chat-screen/**", "hooks/moderation-workspace/**"],
    rules: {
      "react-hooks/immutability": "off",
    },
  },
]);
