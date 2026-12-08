import { describe, expect, it } from "vitest";

import { en } from "../lib/i18n/catalog/en";
import {
  CRITICAL_NAMESPACES,
  LOCALES,
  SOURCE_LOCALE,
  matchLocale,
} from "../lib/i18n/locales";
import type { Message } from "../lib/i18n/types";

type Catalog = Record<string, Record<string, Message> | undefined>;
const source = en as unknown as Catalog;

function missingCriticalKeys(catalog: Catalog): string[] {
  const missing: string[] = [];
  for (const namespace of CRITICAL_NAMESPACES) {
    for (const name of Object.keys(source[namespace] ?? {})) {
      if (catalog[namespace]?.[name] === undefined)
        missing.push(`${namespace}.${name}`);
    }
  }
  return missing;
}

describe("locale coverage", () => {
  it("lists only real English namespaces as critical", () => {
    for (const namespace of CRITICAL_NAMESPACES)
      expect(Object.keys(source)).toContain(namespace);
  });

  it("marks a locale complete only when every critical namespace is fully translated", () => {
    const problems: string[] = [];
    for (const [locale, definition] of Object.entries(LOCALES)) {
      if (locale === SOURCE_LOCALE || definition.status !== "complete")
        continue;
      const missing = missingCriticalKeys(definition.catalog as Catalog);
      if (missing.length)
        problems.push(
          `${locale} is "complete" but misses ${missing.length} critical messages, e.g. ${missing.slice(0, 5).join(", ")}`,
        );
    }
    expect(problems).toEqual([]);
  });

  it("never selects a beta locale from the device language", () => {
    for (const [locale, definition] of Object.entries(LOCALES)) {
      if (definition.status !== "beta") continue;
      expect(matchLocale([locale])).toBe(SOURCE_LOCALE);
      expect(matchLocale([`${locale}-XX`])).toBe(SOURCE_LOCALE);
    }
  });

  it("keeps Spanish in beta while its critical namespaces are incomplete", () => {
    const missing = missingCriticalKeys(
      LOCALES.es.catalog as unknown as Catalog,
    );
    if (missing.length > 0) expect(LOCALES.es.status).toBe("beta");
  });
});
