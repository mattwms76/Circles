import * as SecureStore from "expo-secure-store";
import { createChunkedTextOutboxStorage } from "./text-outbox-storage-core";
import { OutboxStorageError, type TextOutboxStorage } from "./text-outbox";

/** Native-only explicit factory. No availability or write failure ever falls back to memory. */
export async function createNativeTextOutboxStorage(): Promise<TextOutboxStorage> {
  if (!(await SecureStore.isAvailableAsync())) throw new OutboxStorageError();
  const options: SecureStore.SecureStoreOptions = {
    keychainService: "circles.text-outbox.v2",
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: false,
  };
  return createChunkedTextOutboxStorage(
    {
      get: (key) => SecureStore.getItemAsync(key, options),
      set: (key, value) => SecureStore.setItemAsync(key, value, options),
      remove: (key) => SecureStore.deleteItemAsync(key, options),
    },
    "native-secure-store",
  );
}

export {
  createBrowserTextOutboxStorage,
  createChunkedTextOutboxStorage,
} from "./text-outbox-storage-core";
export const createPlatformTextOutboxStorage = createNativeTextOutboxStorage;
