/**
 * Saved language choice outside native builds (web, Node and tests): the
 * browser's localStorage, read synchronously so the first render already uses it.
 * Native builds resolve locale-storage.native.ts (SecureStore, read asynchronously).
 */
export const LOCALE_STORAGE_KEY = "circles.preferred-locale.v1";

/** The saved tag when it can be read synchronously; null otherwise. */
export function readStoredLocaleTagSync(): string | null {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.getItem === "function"
    ) {
      return window.localStorage.getItem(LOCALE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage read errors in restricted environments.
  }
  return null;
}

/** The saved tag for startup hydration; web has nothing beyond the synchronous read. */
export async function readStoredLocaleTag(): Promise<string | null> {
  return null;
}

export function clearStoredLocaleTag(): void {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.removeItem === "function"
    ) {
      window.localStorage.removeItem(LOCALE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

export function writeStoredLocaleTag(tag: string): void {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.setItem === "function"
    ) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, tag);
    }
  } catch {
    // Ignore storage quota errors.
  }
}
