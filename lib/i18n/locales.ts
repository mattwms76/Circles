import { en } from "./catalog/en";
import { es } from "./catalog/es";
import { pseudoLocalizeCatalog } from "./pseudo";
import type { TranslatedCatalog } from "./types";

/** English is the source and fallback locale. */
export const SOURCE_LOCALE = "en";

/** Development-only pseudo-locale: accented, lengthened English for spotting untranslated text and overflow. */
export const PSEUDO_LOCALE = "en-XA";

export type LocaleDefinition = {
  /** Name of the language in that language, for a future language picker. */
  nativeName: string;
  catalog: TranslatedCatalog;
  /**
   * Whether startup may pick this locale from the device language. A partial catalog stays a
   * manual "beta" choice so sign-in, the age step and safety menus are never half translated.
   */
  autoSelect: boolean;
};

/**
 * Shipped locales. To add a language, add its catalog under lib/i18n/catalog/<tag>/
 * and register it here; see docs/translations.md. Do not add machine translations.
 */
export const LOCALES = {
  en: { nativeName: "English", catalog: en, autoSelect: true },
  es: { nativeName: "Español", catalog: es, autoSelect: false },
} as const satisfies Record<string, LocaleDefinition>;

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
 * Picks the best shipped locale for the device's preferred language tags:
 * an exact (case-insensitive) match first, then the bare language subtag, then English.
 */
export function matchLocale(preferred: readonly string[]): ShippedLocale {
  const shipped = (Object.keys(LOCALES) as ShippedLocale[]).filter(
    (locale) => LOCALES[locale].autoSelect,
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
