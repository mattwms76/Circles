/**
 * Preferred language tags outside Metro's native/web builds (Node and tests).
 * Native and web builds resolve device-locales.native.ts / .web.ts, which read
 * expo-localization.
 */
export function deviceLanguageTags(): string[] {
  const tags: string[] = [];
  const nav = (
    globalThis as {
      navigator?: { languages?: readonly string[]; language?: string };
    }
  ).navigator;
  if (nav?.languages?.length) tags.push(...nav.languages);
  else if (nav?.language) tags.push(nav.language);
  try {
    tags.push(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    // Intl may be unavailable; English is the fallback.
  }
  return tags;
}
