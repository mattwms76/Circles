import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  MEDIA_DELETION_BASE_DELAY_MS,
  MEDIA_DELETION_MAX_ATTEMPTS,
  MEDIA_DELETION_MAX_DELAY_MS,
  drainMediaDeletionJobs,
  enqueueMediaDeletion,
  mediaDeletionBackoffMs,
  type MediaDeletionStore,
} from "../server/media-deletion";
import { mediaDeletionJobs } from "../drizzle/schema";
import { socialServiceSource } from "./helpers/social-source";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("media deletion backoff", () => {
  it("doubles from the base delay and caps at 24 hours", () => {
    expect(mediaDeletionBackoffMs(0)).toBe(MEDIA_DELETION_BASE_DELAY_MS);
    expect(mediaDeletionBackoffMs(1)).toBe(MEDIA_DELETION_BASE_DELAY_MS * 2);
    expect(mediaDeletionBackoffMs(3)).toBe(MEDIA_DELETION_BASE_DELAY_MS * 8);
    expect(mediaDeletionBackoffMs(20)).toBe(MEDIA_DELETION_MAX_DELAY_MS);
    expect(mediaDeletionBackoffMs(-3)).toBe(MEDIA_DELETION_BASE_DELAY_MS);
  });
});

function fakeStore(
  jobs: { id: number; storageKey: string; attempts: number }[],
  attachedKeys: readonly string[] = [],
): MediaDeletionStore & {
  confirmed: number[];
  attempts: { id: number; attempts: number; failed: boolean }[];
  deferred: number[];
} {
  const record = {
    confirmed: [] as number[],
    attempts: [] as { id: number; attempts: number; failed: boolean }[],
    deferred: [] as number[],
  };
  return {
    ...record,
    async listDue() {
      return jobs;
    },
    async markConfirmed(id) {
      record.confirmed.push(id);
    },
    async markAttempt(id, attempts, _nextAttemptAt, failed) {
      record.attempts.push({ id, attempts, failed });
    },
    async hasAttachment(storageKey) {
      return attachedKeys.includes(storageKey);
    },
    async defer(id) {
      record.deferred.push(id);
    },
  };
}

describe("media deletion drain", () => {
  const now = new Date("2026-11-13T12:00:00Z");

  it("does nothing when the operator capability is unavailable", async () => {
    const store = fakeStore([{ id: 1, storageKey: "k1", attempts: 0 }]);
    const result = await drainMediaDeletionJobs({
      store,
      available: false,
      deleteObject: async () => true,
      now,
    });
    expect(result).toEqual({
      available: false,
      confirmed: 0,
      retried: 0,
      failed: 0,
    });
    expect(store.confirmed).toEqual([]);
    expect(store.attempts).toEqual([]);
  });

  it("confirms jobs the operator deletes and retries the rest", async () => {
    const store = fakeStore([
      { id: 1, storageKey: "gone", attempts: 0 },
      { id: 2, storageKey: "stuck", attempts: 2 },
    ]);
    const result = await drainMediaDeletionJobs({
      store,
      available: true,
      deleteObject: async (key) => key === "gone",
      now,
    });
    expect(result).toEqual({
      available: true,
      confirmed: 1,
      retried: 1,
      failed: 0,
    });
    expect(store.confirmed).toEqual([1]);
    expect(store.attempts).toEqual([{ id: 2, attempts: 3, failed: false }]);
  });

  it("treats operator errors as retries and caps attempts as failed", async () => {
    const store = fakeStore([
      {
        id: 9,
        storageKey: "k9",
        attempts: MEDIA_DELETION_MAX_ATTEMPTS - 1,
      },
    ]);
    const result = await drainMediaDeletionJobs({
      store,
      available: true,
      deleteObject: async () => {
        throw new Error("provider unavailable");
      },
      now,
    });
    expect(result.failed).toBe(1);
    expect(store.attempts).toEqual([
      { id: 9, attempts: MEDIA_DELETION_MAX_ATTEMPTS, failed: true },
    ]);
  });

  it("defers a referenced object without calling storage or consuming attempts", async () => {
    const store = fakeStore(
      [{ id: 10, storageKey: "still-attached", attempts: 3 }],
      ["still-attached"],
    );
    const deleteObject = vi.fn(async () => true);
    const result = await drainMediaDeletionJobs({
      store,
      available: true,
      deleteObject,
      now,
    });
    expect(deleteObject).not.toHaveBeenCalled();
    expect(store.deferred).toEqual([10]);
    expect(store.attempts).toEqual([]);
    expect(result).toEqual({
      available: true,
      confirmed: 0,
      retried: 0,
      failed: 0,
    });
  });
});

describe("media deletion enqueue and wiring", () => {
  it("enqueues idempotently by storage key and skips blank keys", async () => {
    const calls: unknown[] = [];
    const tx = {
      insert: (table: unknown) => {
        expect(table).toBe(mediaDeletionJobs);
        return {
          values: (value: unknown) => {
            calls.push(value);
            return {
              onConflictDoNothing: async (config: unknown) => {
                calls.push(config);
              },
            };
          },
        };
      },
    };
    await enqueueMediaDeletion(tx as never, {
      storageKey: "media/abc.png",
      reason: "post_deleted",
    });
    await enqueueMediaDeletion(tx as never, {
      storageKey: "  ",
      reason: "post_deleted",
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({
      storageKey: "media/abc.png",
      reason: "post_deleted",
    });
  });

  it("is wired into post deletion, moderation removal and upload discard", () => {
    const social = socialServiceSource();
    expect(social).toContain("enqueueMediaDeletion");
    // Circle-moderator removal is now a soft delete (media kept as evidence), so it no longer
    // enqueues storage deletion; the reason type remains for a later purge of upheld removals.
    expect(social).toContain("softDeleteContent");
    expect(read("server/media-deletion.ts")).toContain('"moderation_removed"');
    expect(social).toContain('"upload_discarded"');
    const migration = read(
      "operations/migrations/0034_media_deletion_jobs.sql",
    );
    expect(migration).toContain("APPLIED live on 1 Dec 2026");
    expect(migration).toContain('"mediaDeletionJobs"');
  });
});
