import * as SecureStore from "expo-secure-store";

/**
 * Saved language choice on iOS and Android. SecureStore is already installed for
 * the session token; the value is a short locale tag. Reads are asynchronous, so
 * the first frame uses the device locale and lib/i18n applies the saved one once
 * hydrated (subscribers re-render; nothing remounts).
 */
export const LOCALE_STORAGE_KEY = "circles.preferred-locale.v1";

export function readStoredLocaleTagSync(): string | null {
  return null;
}

export async function readStoredLocaleTag(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(LOCALE_STORAGE_KEY);
  } catch {
    // Keychain/Keystore unavailable: keep the device locale.
    return null;
  }
}

export function clearStoredLocaleTag(): void {
  SecureStore.deleteItemAsync(LOCALE_STORAGE_KEY).catch(() => {
    // A failed delete only means the old choice is kept next launch.
  });
}

export function writeStoredLocaleTag(tag: string): void {
  SecureStore.setItemAsync(LOCALE_STORAGE_KEY, tag).catch(() => {
    // A failed write only means the choice is not remembered next launch.
  });
}
