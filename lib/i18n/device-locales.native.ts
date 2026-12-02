import { getLocales } from "expo-localization";

/** The device's preferred language tags, most preferred first. */
export function deviceLanguageTags(): string[] {
  try {
    return getLocales().map((locale) => locale.languageTag);
  } catch {
    return [];
  }
}
