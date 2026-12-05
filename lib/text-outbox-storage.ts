import { createBrowserTextOutboxStorage } from "./text-outbox-storage-core";
import { OutboxStorageError, type TextOutboxStorage } from "./text-outbox";
export {
  createBrowserTextOutboxStorage,
  createChunkedTextOutboxStorage,
} from "./text-outbox-storage-core";
/** Web storage is origin/browser scoped, not encrypted native storage. Failures are explicit. */
export async function createPlatformTextOutboxStorage(): Promise<TextOutboxStorage> {
  try {
    if (typeof window === "undefined" || !window.localStorage)
      throw new OutboxStorageError();
    return createBrowserTextOutboxStorage(window.localStorage);
  } catch {
    throw new OutboxStorageError();
  }
}
