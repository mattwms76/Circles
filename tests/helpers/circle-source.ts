import { readdirSync } from "node:fs";
import { readLocalizedSource } from "./localized-source";

/**
 * app/circle/[id].tsx is a thin shell: state lives in hooks/circle-screen/* (composed by
 * use-circle-screen.ts) and markup in components/circle-screen/*. Source-text contract tests that
 * read the one big route file read this concatenation (state first) instead.
 */
const HOOKS = [
  "use-circle-base.ts",
  "use-circle-data.ts",
  "use-circle-membership.ts",
  "use-circle-manage.ts",
  "use-circle-screen.ts",
];

export function circleScreenSource(): string {
  const components = readdirSync("components/circle-screen").sort();
  // The root view first so its markup reads top-down before the tab views.
  components.sort(
    (a, b) =>
      Number(b === "circle-screen-view.tsx") -
      Number(a === "circle-screen-view.tsx"),
  );
  return [
    "hooks/use-circle-mutations.ts",
    ...HOOKS.map((name) => `hooks/circle-screen/${name}`),
    ...components.map((name) => `components/circle-screen/${name}`),
    "app/circle/[id].tsx",
  ]
    .map((path) => readLocalizedSource(path))
    .join("\n");
}
