/**
 * Circles' typed translation layer. English (lib/i18n/catalog/en) is the source
 * and fallback; keys are `namespace.key` and are type-checked against it, as are
 * the interpolation variables (`{name}`) each message needs.
 *
 * The active locale is the saved choice (localStorage on web, read synchronously;
 * SecureStore on iOS/Android, hydrated asynchronously after the first render) or
 * else the best match for the device. Changing it notifies subscribers: route
 * screens and list views call useLocale(), so `t()` callers re-render in place
 * without remounting navigation.
 */
import { en } from "./catalog/en";
import { deviceLanguageTags } from "./device-locales";
import {
  PSEUDO_LOCALE,
  SOURCE_LOCALE,
  catalogFor,
  isShippedLocale,
  matchLocale,
  type AppLocale,
  type ShippedLocale,
} from "./locales";
import {
  readStoredLocaleTag,
  readStoredLocaleTagSync,
  writeStoredLocaleTag,
} from "./locale-storage";
import type {
  Message,
  MessageArgs,
  MessageKey,
  PluralForms,
  TranslatedCatalog,
} from "./types";

export type { AppLocale } from "./locales";
export { LOCALES, PSEUDO_LOCALE, SOURCE_LOCALE } from "./locales";
export type { MessageKey, PlainMessageKey } from "./types";

declare const __DEV__: boolean | undefined;

/** The pseudo-locale exists in development builds, or when EXPO_PUBLIC_I18N_PSEUDO=1. */
export function isPseudoLocaleAvailable(): boolean {
  return (
    (typeof __DEV__ !== "undefined" && __DEV__ === true) ||
    process.env.EXPO_PUBLIC_I18N_PSEUDO === "1"
  );
}

export { LOCALE_STORAGE_KEY } from "./locale-storage";

function savedShippedLocale(tag: string | null): ShippedLocale | null {
  return tag && isShippedLocale(tag) ? tag : null;
}

function initialLocale(): AppLocale {
  if (process.env.EXPO_PUBLIC_I18N_PSEUDO === "1") return PSEUDO_LOCALE;
  return (
    savedShippedLocale(readStoredLocaleTagSync()) ??
    matchLocale(deviceLanguageTags())
  );
}

let activeLocale: AppLocale = initialLocale();
let activeCatalog: TranslatedCatalog = catalogFor(activeLocale);
let manualPreference = savedShippedLocale(readStoredLocaleTagSync());
const listeners = new Set<() => void>();
const pluralRules = new Map<string, Intl.PluralRules | null>();

export function getLocale(): AppLocale {
  return activeLocale;
}

/** BCP 47 tag for Intl formatters; the pseudo-locale formats like English. */
export function getFormattingLocale(): string {
  return activeLocale === PSEUDO_LOCALE ? SOURCE_LOCALE : activeLocale;
}

function applyLocale(locale: AppLocale): void {
  if (locale === activeLocale) return;
  activeLocale = locale;
  activeCatalog = catalogFor(locale);
  listeners.forEach((listener) => listener());
}

/** Set once someone picks a language, so a late native hydration never overrides it. */
let chosenThisSession = false;

export function saveLocaleChoice(locale: AppLocale): Promise<boolean> {
  if (locale === PSEUDO_LOCALE && !isPseudoLocaleAvailable())
    return Promise.resolve(false);
  chosenThisSession = true;
  // The pseudo-locale is a development aid and is never remembered.
  let saved = Promise.resolve(true);
  if (locale !== PSEUDO_LOCALE) {
    manualPreference = locale;
    saved = writeStoredLocaleTag(locale);
  }
  const changed = locale !== activeLocale;
  applyLocale(locale);
  if (!changed) listeners.forEach((listener) => listener());
  return saved;
}

export function setLocale(locale: AppLocale): void {
  void saveLocaleChoice(locale);
}

export function getLocalePreference(): ShippedLocale | null {
  return manualPreference;
}

/** Reset fences late hydration even if the resulting language is unchanged. */
export async function resetLocaleToDevice(): Promise<boolean> {
  chosenThisSession = true;
  manualPreference = null;
  const locale = matchLocale(deviceLanguageTags());
  const changed = locale !== activeLocale;
  applyLocale(locale);
  if (!changed) listeners.forEach((listener) => listener());
  return writeStoredLocaleTag(null);
}

/**
 * Applies a language saved in asynchronous (native) storage. Startup renders in
 * the device locale meanwhile; subscribers (useLocale) re-render once it lands.
 * Resolves to the active locale afterwards.
 */
export async function hydrateStoredLocale(): Promise<AppLocale> {
  if (process.env.EXPO_PUBLIC_I18N_PSEUDO === "1") return activeLocale;
  const saved = savedShippedLocale(await readStoredLocaleTag());
  if (saved && !chosenThisSession) {
    manualPreference = saved;
    applyLocale(saved);
  }
  return activeLocale;
}

/** Startup hydration, started on first import so it overlaps the first render. */
export const localeHydration: Promise<AppLocale> = hydrateStoredLocale();

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function pluralCategory(count: number): Intl.LDMLPluralRule {
  const locale = getFormattingLocale();
  if (!pluralRules.has(locale)) {
    // Hermes builds without Intl.PluralRules fall back to the English rule.
    pluralRules.set(
      locale,
      typeof Intl !== "undefined" && typeof Intl.PluralRules === "function"
        ? new Intl.PluralRules(locale)
        : null,
    );
  }
  const rules = pluralRules.get(locale);
  if (rules) return rules.select(count);
  return count === 1 ? "one" : "other";
}

function lookup(
  catalog: TranslatedCatalog,
  namespace: string,
  name: string,
): Message | undefined {
  return (catalog as Record<string, Record<string, Message> | undefined>)[
    namespace
  ]?.[name];
}

function interpolate(
  template: string,
  params: Record<string, string | number> | undefined,
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, variable: string) =>
    Object.prototype.hasOwnProperty.call(params, variable)
      ? String(params[variable])
      : match,
  );
}

/**
 * Translates `namespace.key` into the active locale, falling back to English for
 * a missing key. Plural messages select their form from `count`.
 */
export function t<K extends MessageKey>(
  key: K,
  ...args: MessageArgs<K>
): string {
  const params = args[0] as Record<string, string | number> | undefined;
  const dot = key.indexOf(".");
  const namespace = key.slice(0, dot);
  const name = key.slice(dot + 1);
  const message =
    lookup(activeCatalog, namespace, name) ??
    lookup(en as TranslatedCatalog, namespace, name);
  if (message === undefined) return key;
  if (typeof message === "string") return interpolate(message, params);
  const count = Number(params?.count ?? 0);
  const forms = message as PluralForms;
  const form =
    (count === 0 && forms.zero) || forms[pluralCategory(count)] || forms.other;
  return interpolate(form, params);
}

/** Locale-aware number formatting (grouping separators, digits). */
export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  try {
    return new Intl.NumberFormat(getFormattingLocale(), options).format(value);
  } catch {
    return String(value);
  }
}

/** Whether `namespace.key` exists in the English source catalog. */
export function hasMessage(key: string): boolean {
  const dot = key.indexOf(".");
  if (dot < 0) return false;
  return (
    lookup(en as TranslatedCatalog, key.slice(0, dot), key.slice(dot + 1)) !==
    undefined
  );
}

/** Only call for fixed product feedback, never user-authored content or provider errors.
 * Exact catalog matches let retained errors/notices change language in place.
 */
export function localizeFixedMessage(
  message: string | null | undefined,
  namespaces: readonly string[],
): string | null {
  if (!message) return null;
  for (const namespace of namespaces) {
    const source = (en as TranslatedCatalog)[
      namespace as keyof TranslatedCatalog
    ];
    for (const [name, text] of Object.entries(source ?? {})) {
      if (typeof text !== "string" || /\{\w+\}/.test(text)) continue;
      const key = `${namespace}.${name}`;
      const spanish = lookup(catalogFor("es"), namespace, name);
      if (
        message === text ||
        (typeof spanish === "string" && message === spanish)
      )
        return t(key as import("./types").PlainMessageKey);
    }
  }
  return message;
}
