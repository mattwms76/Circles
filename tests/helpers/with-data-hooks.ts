import { readLocalizedSource } from "./localized-source";

function stripImports(source: string): string {
  return source.replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "");
}

/**
 * Screens and components keep their server calls in hooks/server/use-*-data.ts and extracted
 * screen parts in components/discover/* or components/live/* so they stay focused. Source-text
 * contract tests read the screen together with the data hooks and extracted parts it imports.
 */
export function sourceWithDataHooks(path: string): string {
  const source = readLocalizedSource(path);
  const hooks = [
    ...source.matchAll(/from "((?:\.\.\/)+hooks\/server\/[^"]+)"/g),
  ].map((match) =>
    stripImports(
      readLocalizedSource(`hooks/server/${match[1].split("/").pop()}.ts`),
    ),
  );
  const parts = [
    ...source.matchAll(
      /from "(?:@\/|(?:\.\.\/)+)components\/(discover|live)\/([^"]+)"/g,
    ),
  ].map((match) =>
    stripImports(readLocalizedSource(`components/${match[1]}/${match[2]}.tsx`)),
  );
  return [source, ...hooks, ...parts].join("\n");
}
