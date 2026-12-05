/** Locale is a presentation preference only, never identity, role or resource authority. */
export const PRODUCTION_LOCALES = ["en", "es"] as const;
export type ProductionLocale = (typeof PRODUCTION_LOCALES)[number];
export const LOCALE_HEADER = "x-circles-locale";
/** Exact bounded wire grammar: regions, pseudo-locale, arrays and arbitrary headers fall back. */
export function productionLocale(value: unknown): ProductionLocale {
  return value === "es" ? "es" : "en";
}
