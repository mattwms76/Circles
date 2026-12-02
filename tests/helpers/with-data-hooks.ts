import { readLocalizedSource } from "./localized-source";

/**
 * Screens and components keep their server calls in hooks/server/use-*-data.ts so they only
 * display. Source-text contract tests that assert a screen's queries and mutations read the
 * screen together with the data hooks it imports.
 */
export function sourceWithDataHooks(path: string): string {
  const source = readLocalizedSource(path);
  const hooks = [
    ...source.matchAll(/from "((?:\.\.\/)+hooks\/server\/[^"]+)"/g),
  ].map((match) =>
    readLocalizedSource(`hooks/server/${match[1].split("/").pop()}.ts`),
  );
  return [source, ...hooks].join("\n");
}
