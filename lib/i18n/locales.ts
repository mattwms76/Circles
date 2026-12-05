import { en } from "./catalog/en";
import { es } from "./catalog/es";
import { catalogCoverageProblems } from "./coverage";
import { pseudoLocalizeCatalog } from "./pseudo";
import type { SourceCatalog, TranslatedCatalog } from "./types";

export const SOURCE_LOCALE = "en";
export const PSEUDO_LOCALE = "en-XA";

export type LocaleDefinition = {
  nativeName: string;
  catalog: TranslatedCatalog;
  status: "complete" | "beta";
  /** Complete requires a semantic review as well as structural coverage. */
  semanticReview: string | null;
};
export const LOCALES = {
  en: {
    nativeName: "English",
    catalog: en,
    status: "complete",
    semanticReview: "source",
  },
  es: {
    nativeName: "Español",
    catalog: es,
    status: "complete",
    semanticReview: "2026-12-05 direct translation; docs/translations.md",
  },
} as const satisfies Record<string, LocaleDefinition>;

export const CRITICAL_NAMESPACES = [
  "account",
  "ageGate",
  "auth",
  "common",
  "onboarding",
  "safeErrors",
  "safety",
  "shell",
  "tabs",
] as const satisfies readonly (keyof SourceCatalog)[];
export type ShippedLocale = keyof typeof LOCALES;
export type AppLocale = ShippedLocale | typeof PSEUDO_LOCALE;
let pseudoCatalog: TranslatedCatalog | undefined;

export function catalogFor(locale: AppLocale): TranslatedCatalog {
  if (locale === PSEUDO_LOCALE) {
    pseudoCatalog ??= pseudoLocalizeCatalog(en);
    return pseudoCatalog;
  }
  return LOCALES[locale].catalog;
}
export function isShippedLocale(tag: string): tag is ShippedLocale {
  return Object.prototype.hasOwnProperty.call(LOCALES, tag);
}

/** Future incomplete additions cannot silently auto-select even with stale metadata. */
export function isCompleteDefinition(definition: LocaleDefinition): boolean {
  return (
    definition.status === "complete" &&
    Boolean(definition.semanticReview) &&
    catalogCoverageProblems(en, definition.catalog).length === 0
  );
}
export function localeStatus(locale: ShippedLocale): "complete" | "beta" {
  return isCompleteDefinition(LOCALES[locale]) ? "complete" : "beta";
}

/** Complete-only exact or bare-language matching. Beta remains explicit opt-in. */
export function matchLocaleDefinitions(
  preferred: readonly string[],
  definitions: Readonly<Record<string, LocaleDefinition>>,
): string {
  const complete = Object.keys(definitions).filter((locale) =>
    isCompleteDefinition(definitions[locale]),
  );
  for (const tag of preferred) {
    // Bounded BCP47 language hints are preference only, never authority.
    if (
      tag.length > 64 ||
      !/^[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})*$/.test(tag)
    )
      continue;
    const normalized = tag.replace(/_/g, "-").toLowerCase();
    const exact = complete.find(
      (locale) => locale.toLowerCase() === normalized,
    );
    if (exact) return exact;
    const language = normalized.split("-")[0];
    const match = complete.find((locale) => locale.toLowerCase() === language);
    if (match) return match;
  }
  return SOURCE_LOCALE;
}
export function matchLocale(preferred: readonly string[]): ShippedLocale {
  return matchLocaleDefinitions(preferred, LOCALES) as ShippedLocale;
}
