import { readdirSync } from "node:fs";
import { readLocalizedSource } from "./localized-source";

/**
 * hooks/circles-context.tsx is a thin shell: state lives in hooks/circles-provider/* (composed by
 * use-circles-provider.ts) and markup in components/circles-provider/*. Source-text contract tests
 * that read the one big provider file read this concatenation (state first) instead.
 */
export function circlesProviderSource(): string {
  const hooks = readdirSync("hooks/circles-provider").sort();
  const components = readdirSync("components/circles-provider").sort();
  return [
    ...hooks.map((name) => `hooks/circles-provider/${name}`),
    ...components.map((name) => `components/circles-provider/${name}`),
    "hooks/circles-context.tsx",
  ]
    .map((path) => readLocalizedSource(path))
    .join("\n");
}
