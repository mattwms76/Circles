import { isPositiveSafeId, isRecord } from "../shared/guards";
import {
  OutboxStorageError,
  TEXT_OUTBOX_MAX_SERIALIZED_UTF16,
  type TextOutboxStorage,
} from "./text-outbox";
export type OutboxKeyValueStorage = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};
const PREFIX = "circles.text-outbox.v2";
const MAX_CHUNKS = 256;
const CHUNK_UTF8_BYTES = 1_800;
function key(actorId: number, suffix: string) {
  if (!isPositiveSafeId(actorId)) throw new OutboxStorageError();
  return `${PREFIX}.${actorId}.${suffix}`;
}
function chunksOf(value: string): string[] {
  const chunks: string[] = [];
  let part = "";
  let bytes = 0;
  for (const character of value) {
    const point = character.codePointAt(0)!;
    const size = point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
    if (bytes + size > CHUNK_UTF8_BYTES) {
      chunks.push(part);
      part = "";
      bytes = 0;
    }
    part += character;
    bytes += size;
  }
  if (part) chunks.push(part);
  if (chunks.length > MAX_CHUNKS) throw new OutboxStorageError();
  return chunks;
}
function manifestOf(
  raw: string | null,
): { slot: 0 | 1; chunks: number; length: number } | null {
  if (raw === null) return null;
  const value: unknown = JSON.parse(raw);
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 3 ||
    ![0, 1].includes(Number(value.slot)) ||
    !Number.isInteger(value.chunks) ||
    Number(value.chunks) < 1 ||
    Number(value.chunks) > MAX_CHUNKS ||
    !Number.isInteger(value.length) ||
    Number(value.length) < 1 ||
    Number(value.length) > TEXT_OUTBOX_MAX_SERIALIZED_UTF16
  )
    throw new OutboxStorageError();
  return value as { slot: 0 | 1; chunks: number; length: number };
}
/**
 * Inactive chunks are written completely before the manifest switches slots. A interrupted write
 * cannot label an item queued. Requires per-actor serialization (provided by createTextOutbox).
 * Native values stay below common secure-store per-value limits; this does not promise atomic
 * device power-loss guarantees, guaranteed secure deletion or survival of backup/uninstall.
 */
export function createChunkedTextOutboxStorage(
  kv: OutboxKeyValueStorage,
  durability: TextOutboxStorage["durability"],
): TextOutboxStorage {
  return {
    durability,
    async read(actorId) {
      const manifest = manifestOf(await kv.get(key(actorId, "manifest")));
      if (!manifest) return null;
      let value = "";
      for (let i = 0; i < manifest.chunks; i += 1) {
        const chunk = await kv.get(key(actorId, `${manifest.slot}.${i}`));
        if (chunk === null || chunk.length > CHUNK_UTF8_BYTES)
          throw new OutboxStorageError();
        value += chunk;
        if (value.length > TEXT_OUTBOX_MAX_SERIALIZED_UTF16)
          throw new OutboxStorageError();
      }
      if (value.length !== manifest.length) throw new OutboxStorageError();
      return value;
    },
    async write(actorId, value) {
      if (!value || value.length > TEXT_OUTBOX_MAX_SERIALIZED_UTF16)
        throw new OutboxStorageError();
      const manifest = manifestOf(await kv.get(key(actorId, "manifest")));
      const slot = manifest?.slot === 0 ? 1 : 0;
      const chunks = chunksOf(value);
      for (let i = 0; i < chunks.length; i += 1)
        await kv.set(key(actorId, `${slot}.${i}`), chunks[i]!);
      await kv.set(
        key(actorId, "manifest"),
        JSON.stringify({ slot, chunks: chunks.length, length: value.length }),
      );
    },
    async clear(actorId) {
      // Remove the capability first; then remove both slots, including partially written/orphaned
      // chunks. Attempt every bounded key even if one fails; cleanup failure remains observable.
      let failed = false;
      try {
        await kv.remove(key(actorId, "manifest"));
      } catch {
        failed = true;
      }
      for (let slot = 0; slot <= 1; slot += 1)
        for (let i = 0; i < MAX_CHUNKS; i += 1) {
          try {
            await kv.remove(key(actorId, `${slot}.${i}`));
          } catch {
            failed = true;
          }
        }
      if (failed) throw new OutboxStorageError();
    },
  };
}
export function createBrowserTextOutboxStorage(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
): TextOutboxStorage {
  return createChunkedTextOutboxStorage(
    {
      get: async (key) => storage.getItem(key),
      set: async (key, value) => storage.setItem(key, value),
      remove: async (key) => storage.removeItem(key),
    },
    "browser-local-storage",
  );
}
