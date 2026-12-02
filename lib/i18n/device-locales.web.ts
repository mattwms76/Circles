import { getLocales } from "expo-localization";

/** The browser's preferred language tags (navigator.languages), most preferred first. */
export function deviceLanguageTags(): string[] {
  try {
    return getLocales().map((locale) => locale.languageTag);
  } catch {
    return [];
  }
}
