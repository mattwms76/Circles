import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
let tail: Promise<unknown> = Promise.resolve();
function queue<T>(work: () => Promise<T>): Promise<T> {
  const value = tail.then(work);
  tail = value.catch(() => undefined);
  return value;
}
/** Native capabilities stay device-only and unlocked; web uses this tab's session, not localStorage. */
export const profileSessionStorage = {
  get(key: string) {
    return queue(async () =>
      Platform.OS === "web"
        ? window.sessionStorage.getItem(key)
        : SecureStore.getItemAsync(key),
    );
  },
  set(key: string, value: string) {
    return queue(async () => {
      if (Platform.OS === "web") window.sessionStorage.setItem(key, value);
      else
        await SecureStore.setItemAsync(key, value, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
    });
  },
  remove(key: string) {
    return queue(async () => {
      if (Platform.OS === "web") window.sessionStorage.removeItem(key);
      else await SecureStore.deleteItemAsync(key);
    });
  },
  removeIfEqual(key: string, expected: string) {
    return queue(async () => {
      const current =
        Platform.OS === "web"
          ? window.sessionStorage.getItem(key)
          : await SecureStore.getItemAsync(key);
      if (current !== expected) return false;
      if (Platform.OS === "web") window.sessionStorage.removeItem(key);
      else await SecureStore.deleteItemAsync(key);
      return true;
    });
  },
};
