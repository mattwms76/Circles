import * as SecureStore from "expo-secure-store";
export const LOCALE_STORAGE_KEY = "circles.preferred-locale.v1";
let writes: Promise<unknown> = Promise.resolve();
export function readStoredLocaleTagSync(): string | null {
  return null;
}
export async function readStoredLocaleTag(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}
/** Serialized so a delayed older save cannot resurrect an override after reset. */
export function writeStoredLocaleTag(tag: string | null): Promise<boolean> {
  const operation = writes.then(async () => {
    try {
      if (tag === null) await SecureStore.deleteItemAsync(LOCALE_STORAGE_KEY);
      else await SecureStore.setItemAsync(LOCALE_STORAGE_KEY, tag);
      return true;
    } catch {
      return false;
    }
  });
  writes = operation;
  return operation;
}
