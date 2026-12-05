export const LOCALE_STORAGE_KEY = "circles.preferred-locale.v1";
export function readStoredLocaleTagSync(): string | null {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.getItem === "function"
    )
      return window.localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    /* Restricted storage: use device language. */
  }
  return null;
}
export async function readStoredLocaleTag(): Promise<string | null> {
  return null;
}
/** Null removes the manual override. Failure is reported to the picker. */
export async function writeStoredLocaleTag(
  tag: string | null,
): Promise<boolean> {
  try {
    if (typeof window === "undefined") return true;
    if (tag === null) window.localStorage.removeItem(LOCALE_STORAGE_KEY);
    else window.localStorage.setItem(LOCALE_STORAGE_KEY, tag);
    return true;
  } catch {
    return false;
  }
}
