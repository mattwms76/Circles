import { readdirSync } from "node:fs";
import { readLocalizedSource } from "./localized-source";

/**
 * components/moderation-workspace.tsx is a thin shell: state lives in hooks/moderation-workspace/*
 * (composed by use-moderation-workspace.ts) and markup in components/moderation-workspace/*.
 * Source-text contract tests that read the one big component file read this concatenation
 * (state first) instead.
 */
const HOOKS = [
  "use-moderation-base.ts",
  "use-moderation-data.ts",
  "use-moderation-authority.ts",
  "use-moderation-navigation.ts",
  "use-moderation-resolution.ts",
  "use-moderation-workspace.ts",
  "shared.ts",
];

export function moderationWorkspaceSource(): string {
  const components = readdirSync("components/moderation-workspace").sort();
  components.sort(
    (a, b) =>
      Number(b === "moderation-workspace-view.tsx") -
      Number(a === "moderation-workspace-view.tsx"),
  );
  return [
    ...HOOKS.map((name) => `hooks/moderation-workspace/${name}`),
    ...components.map((name) => `components/moderation-workspace/${name}`),
    "components/moderation-workspace.tsx",
  ]
    .map((path) => readLocalizedSource(path))
    .join("\n");
}
