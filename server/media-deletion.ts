/**
 * Durable physical-deletion pipeline for managed media objects.
 *
 * Deleting content (a post, a moderation removal, a discarded upload) removes its database
 * rows and its application route immediately, but the encrypted object in storage can only be
 * physically deleted through the separately authorized operator capability in
 * `storageOperatorDeletion` (server/storage.ts) — runtime credentials deliberately have no
 * DELETE path. This module bridges the two: content deletion enqueues a job in the same
 * transaction, and `drainMediaDeletionJobs` confirms physical absence through the operator
 * capability when a deployment provides one. Jobs retry with bounded exponential backoff and
 * stop as `failed` after the attempt cap, where they stay visible instead of being dropped.
 */

import { and, asc, eq, lte } from "drizzle-orm";
import { mediaDeletionJobs, socialUploads } from "../drizzle/schema";
import { managedSocialMediaUrlForKey } from "../shared/media";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { hasMediaUploadAttachment } from "./media-upload-attachments";
import { storageOperatorDeletion } from "./storage";

export const MEDIA_DELETION_MAX_ATTEMPTS = 8;
export const MEDIA_DELETION_BASE_DELAY_MS = 5 * 60 * 1000;
export const MEDIA_DELETION_MAX_DELAY_MS = 24 * 60 * 60 * 1000;
const MEDIA_DELETION_OPERATION_TIMEOUT_MS = 20_000;

export type MediaDeletionReason =
  | "post_deleted"
  | "moderation_removed"
  | "upload_discarded"
  | "account_deleted";

export type MediaDeletionJobRow = typeof mediaDeletionJobs.$inferSelect;

/** Pure backoff: 5m, 10m, 20m … capped at 24h. `attempts` is the failure count so far. */
export function mediaDeletionBackoffMs(attempts: number): number {
  const exponent = Math.max(0, Math.floor(attempts));
  return Math.min(
    MEDIA_DELETION_MAX_DELAY_MS,
    MEDIA_DELETION_BASE_DELAY_MS * 2 ** exponent,
  );
}

type EnqueueTransaction = {
  insert: (table: typeof mediaDeletionJobs) => {
    values: (value: { storageKey: string; reason: string }) => {
      onConflictDoNothing: (config: {
        target: typeof mediaDeletionJobs.storageKey;
      }) => Promise<unknown>;
    };
  };
};

/**
 * Records one physical-deletion job inside the caller's transaction. Idempotent per storage
 * key: re-deleting content that references an already-queued object stays a single job.
 */
export async function enqueueMediaDeletion(
  tx: EnqueueTransaction,
  input: { storageKey: string; reason: MediaDeletionReason },
): Promise<void> {
  const storageKey = input.storageKey.trim();
  if (!storageKey) return;
  await tx
    .insert(mediaDeletionJobs)
    .values({ storageKey, reason: input.reason })
    .onConflictDoNothing({ target: mediaDeletionJobs.storageKey });
}

export type MediaDeletionStore = {
  listDue: (input: {
    limit: number;
    now: Date;
  }) => Promise<Pick<MediaDeletionJobRow, "id" | "storageKey" | "attempts">[]>;
  markConfirmed: (id: number, confirmedAt: Date) => Promise<void>;
  markAttempt: (
    id: number,
    attempts: number,
    nextAttemptAt: Date,
    failed: boolean,
  ) => Promise<void>;
  hasAttachment: (storageKey: string) => Promise<boolean>;
  defer: (id: number, nextAttemptAt: Date) => Promise<void>;
};

export function drizzleMediaDeletionStore(
  db: CirclesDatabase,
): MediaDeletionStore {
  const typed = db as unknown as {
    select: () => {
      from: (table: typeof mediaDeletionJobs) => {
        where: (condition: unknown) => {
          orderBy: (...cols: unknown[]) => {
            limit: (
              n: number,
            ) => Promise<
              Pick<MediaDeletionJobRow, "id" | "storageKey" | "attempts">[]
            >;
          };
        };
      };
    };
    update: (table: typeof mediaDeletionJobs) => {
      set: (values: Record<string, unknown>) => {
        where: (condition: unknown) => Promise<unknown>;
      };
    };
    transaction: <T>(
      callback: (tx: CirclesTransaction) => Promise<T>,
    ) => Promise<T>;
  };
  return {
    async listDue({ limit, now }) {
      return typed
        .select()
        .from(mediaDeletionJobs)
        .where(
          and(
            eq(mediaDeletionJobs.status, "pending"),
            lte(mediaDeletionJobs.nextAttemptAt, now),
          ),
        )
        .orderBy(asc(mediaDeletionJobs.nextAttemptAt))
        .limit(limit);
    },
    async markConfirmed(id, confirmedAt) {
      await typed
        .update(mediaDeletionJobs)
        .set({ status: "confirmed", confirmedAt })
        .where(eq(mediaDeletionJobs.id, id));
    },
    async markAttempt(id, attempts, nextAttemptAt, failed) {
      await typed
        .update(mediaDeletionJobs)
        .set({
          attempts,
          nextAttemptAt,
          status: failed ? "failed" : "pending",
        })
        .where(eq(mediaDeletionJobs.id, id));
    },
    async hasAttachment(storageKey) {
      const media = managedSocialMediaUrlForKey(storageKey);
      if (!media) return true;
      return typed.transaction(async (tx) => {
        await tx
          .select({ id: socialUploads.id })
          .from(socialUploads)
          .where(eq(socialUploads.storageKey, storageKey))
          .limit(1)
          .for("update");
        if (await hasMediaUploadAttachment(tx, media)) return true;
        // Retire claim authority under the same lock as the last-reference check. Otherwise
        // another surface could claim this upload after this transaction but before operator I/O.
        await tx
          .delete(socialUploads)
          .where(eq(socialUploads.storageKey, storageKey));
        return false;
      });
    },
    async defer(id, nextAttemptAt) {
      await typed
        .update(mediaDeletionJobs)
        .set({ status: "pending", nextAttemptAt })
        .where(eq(mediaDeletionJobs.id, id));
    },
  };
}

type MediaDeletionDrainResult = {
  available: boolean;
  confirmed: number;
  retried: number;
  failed: number;
};

/**
 * Attempts physical deletion for due jobs through the operator capability. When no operator
 * capability is configured the queue is left untouched and `available` is false — content
 * deletion never blocks on, or fabricates, physical deletion.
 */
export async function drainMediaDeletionJobs(input: {
  store: MediaDeletionStore;
  deleteObject: (storageKey: string, signal: AbortSignal) => Promise<boolean>;
  available: boolean;
  limit?: number;
  now?: Date;
}): Promise<MediaDeletionDrainResult> {
  const now = input.now ?? new Date();
  const result: MediaDeletionDrainResult = {
    available: input.available,
    confirmed: 0,
    retried: 0,
    failed: 0,
  };
  if (!input.available) return result;

  const jobs = await input.store.listDue({ limit: input.limit ?? 25, now });
  for (const job of jobs) {
    if (await input.store.hasAttachment(job.storageKey)) {
      // An older queued row may predate attachment protection. Keep it for a
      // later check, but never consume retry budget or delete a live object.
      await input.store.defer(
        job.id,
        new Date(now.getTime() + MEDIA_DELETION_BASE_DELAY_MS),
      );
      continue;
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      MEDIA_DELETION_OPERATION_TIMEOUT_MS,
    );
    let deleted = false;
    try {
      deleted = await input.deleteObject(job.storageKey, controller.signal);
    } catch {
      deleted = false;
    } finally {
      clearTimeout(timer);
    }
    if (deleted) {
      await input.store.markConfirmed(job.id, now);
      result.confirmed += 1;
      continue;
    }
    const attempts = job.attempts + 1;
    const failed = attempts >= MEDIA_DELETION_MAX_ATTEMPTS;
    await input.store.markAttempt(
      job.id,
      attempts,
      new Date(now.getTime() + mediaDeletionBackoffMs(attempts)),
      failed,
    );
    if (failed) result.failed += 1;
    else result.retried += 1;
  }
  return result;
}

/**
 * Drain entry point for operations/startup callers. The operator delete implementation is
 * deployment-supplied (see server/storage.ts); without it this reports `available: false`.
 */
export async function drainConfiguredMediaDeletions(
  db: Parameters<typeof drizzleMediaDeletionStore>[0],
  limit = 25,
): Promise<MediaDeletionDrainResult> {
  const operator = storageOperatorDeletion();
  return drainMediaDeletionJobs({
    store: drizzleMediaDeletionStore(db),
    deleteObject: operator.deleteObject,
    available: operator.available,
    limit,
  });
}
