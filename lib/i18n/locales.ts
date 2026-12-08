import { en } from "./catalog/en";
import { es } from "./catalog/es";
import { pseudoLocalizeCatalog } from "./pseudo";
import type { SourceCatalog, TranslatedCatalog } from "./types";

/** English is the source and fallback locale. */
export const SOURCE_LOCALE = "en";

/** Development-only pseudo-locale: accented, lengthened English for spotting untranslated text and overflow. */
export const PSEUDO_LOCALE = "en-XA";

export type LocaleDefinition = {
  /** Name of the language in that language, for a future language picker. */
  nativeName: string;
  catalog: TranslatedCatalog;
  /**
   * "complete": every CRITICAL_NAMESPACES message is translated, so the locale may be
   * chosen automatically from the device language.
   * "beta": partial translation; offered only as a manual choice and labelled beta.
   */
  status: "complete" | "beta";
};

/**
 * Shipped locales. To add a language, add its catalog under lib/i18n/catalog/<tag>/
 * and register it here; see docs/translations.md. Do not add machine translations.
 */
export const LOCALES = {
  en: { nativeName: "English", catalog: en, status: "complete" },
  es: { nativeName: "Español", catalog: es, status: "beta" },
} as const satisfies Record<string, LocaleDefinition>;

/**
 * Namespaces a locale must translate in full before its status may be "complete"
 * (and so before it is picked automatically): sign-in, the mandatory age step,
 * onboarding, safety/reporting, account and data rights, error copy and navigation.
 * Enforced by tests/i18n-locale-coverage.test.ts.
 */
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

/**
 * Picks the best complete shipped locale for the device's preferred language tags:
 * an exact (case-insensitive) match first, then the bare language subtag, then English.
 * Beta locales are never chosen automatically.
 */
export function matchLocale(preferred: readonly string[]): ShippedLocale {
  const shipped = (Object.keys(LOCALES) as ShippedLocale[]).filter(
    (locale) => LOCALES[locale].status === "complete",
  );
  for (const tag of preferred) {
    const normalized = tag.replace(/_/g, "-").toLowerCase();
    const exact = shipped.find((locale) => locale.toLowerCase() === normalized);
    if (exact) return exact;
    const language = normalized.split("-")[0];
    const byLanguage = shipped.find(
      (locale) => locale.toLowerCase() === language,
    );
    if (byLanguage) return byLanguage;
  }
  return SOURCE_LOCALE;
}
