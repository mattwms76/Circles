import { randomBytes } from "node:crypto";
import { and, asc, eq, gt, lte, or, sql } from "drizzle-orm";
import { liveCleanupJobs } from "../drizzle/live-cleanup-schema";
import {
  liveProviderIdentity,
  type LiveProviderParticipant,
} from "../shared/live-provider-identity";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import {
  liveKitRoomName,
  loadLiveKitConfiguration,
  type LiveKitConfiguration,
} from "./livekit-config";
import { executeLiveKitCleanup } from "./livekit-rooms";

export const LIVE_CLEANUP_LEASE_MS = 30_000;
export const LIVE_CLEANUP_MAX_BATCH = 25;
export const LIVE_CLEANUP_RUN_DEADLINE_MS = 60_000;
export type LiveCleanupTarget = Readonly<{
  streamId: number;
  hostGeneration?: number;
  identity: string | null;
}>;

/** Backoff is bounded, retained across process loss, and never stores provider error bodies. */
export function liveCleanupRetryDelay(attempts: number): number {
  return Math.min(
    60 * 60_000,
    5_000 * 2 ** Math.min(20, Math.max(0, attempts - 1)),
  );
}

/** Caller holds the stream lock (and any parent/lease locks). Persist BEFORE destructive writes. */
export async function enqueueLiveCleanupInTransaction(
  tx: CirclesTransaction,
  target: LiveCleanupTarget,
): Promise<void> {
  const room = liveKitRoomName(target.streamId, target.hostGeneration);
  if (
    target.identity !== null &&
    (target.identity.length > 160 || !/^[A-Za-z0-9_-]+$/.test(target.identity))
  )
    throw new Error("Invalid live cleanup target.");
  await tx
    .insert(liveCleanupJobs)
    .values({
      streamId: target.streamId,
      room,
      identity: target.identity,
      targetKey: `${room}/${target.identity ?? "*"}`,
    })
    .onConflictDoUpdate({
      target: liveCleanupJobs.targetKey,
      set: {
        state: "pending",
        completedAt: null,
        nextAttemptAt: new Date(),
        errorCategory: null,
      },
      setWhere: and(
        eq(liveCleanupJobs.state, "complete"),
        lte(liveCleanupJobs.nextAttemptAt, new Date()),
      ),
    });
}

export async function enqueueLiveParticipantCleanupInTransaction(
  tx: CirclesTransaction,
  participant: LiveProviderParticipant,
  hostGeneration: number,
): Promise<void> {
  await enqueueLiveCleanupInTransaction(tx, {
    streamId: participant.streamId,
    hostGeneration,
    identity: liveProviderIdentity(participant),
  });
}

/** One job per transaction, SKIP LOCKED, persisted random lease token before any provider I/O. */
export async function claimLiveCleanup(
  db: CirclesDatabase,
  now?: Date,
  streamId?: number,
) {
  const clock = now ?? sql`clock_timestamp()`;
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select({
        id: liveCleanupJobs.id,
        room: liveCleanupJobs.room,
        identity: liveCleanupJobs.identity,
        attempts: liveCleanupJobs.attempts,
      })
      .from(liveCleanupJobs)
      .where(
        and(
          streamId === undefined
            ? undefined
            : eq(liveCleanupJobs.streamId, streamId),
          lte(liveCleanupJobs.nextAttemptAt, clock),
          or(
            eq(liveCleanupJobs.state, "pending"),
            and(
              eq(liveCleanupJobs.state, "leased"),
              lte(liveCleanupJobs.leaseUntil, clock),
            ),
          ),
        ),
      )
      .orderBy(asc(liveCleanupJobs.nextAttemptAt), asc(liveCleanupJobs.id))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!job) return null;
    const claimToken = randomBytes(16).toString("hex");
    const [claimed] = await tx
      .update(liveCleanupJobs)
      .set({
        state: "leased",
        claimToken,
        leaseUntil: now
          ? new Date(now.getTime() + LIVE_CLEANUP_LEASE_MS)
          : sql`clock_timestamp() + interval '30 seconds'`,
        attempts: Math.min(2_147_483_647, job.attempts + 1),
      })
      .where(eq(liveCleanupJobs.id, job.id))
      .returning({
        id: liveCleanupJobs.id,
        room: liveCleanupJobs.room,
        identity: liveCleanupJobs.identity,
        attempts: liveCleanupJobs.attempts,
        claimToken: liveCleanupJobs.claimToken,
      });
    return claimed ?? null;
  });
}

type ClaimedCleanup = NonNullable<Awaited<ReturnType<typeof claimLiveCleanup>>>;
export async function settleLiveCleanup(
  db: CirclesDatabase,
  job: ClaimedCleanup,
  errorCategory: "provider_unavailable" | "provider_failure" | null,
  now?: Date,
): Promise<boolean> {
  const clock = now ?? sql`clock_timestamp()`;
  const [settled] = await db
    .update(liveCleanupJobs)
    .set(
      errorCategory === null
        ? {
            state: "complete",
            completedAt: clock,
            leaseUntil: null,
            claimToken: null,
            errorCategory: null,
            nextAttemptAt: now
              ? new Date(now.getTime() + 15_000)
              : sql`clock_timestamp() + interval '15 seconds'`,
          }
        : {
            state: "pending",
            leaseUntil: null,
            claimToken: null,
            errorCategory,
            nextAttemptAt: now
              ? new Date(now.getTime() + liveCleanupRetryDelay(job.attempts))
              : sql`clock_timestamp() + ${liveCleanupRetryDelay(job.attempts)} * interval '1 millisecond'`,
          },
    )
    .where(
      and(
        eq(liveCleanupJobs.id, job.id),
        eq(liveCleanupJobs.state, "leased"),
        eq(liveCleanupJobs.claimToken, job.claimToken!),
        gt(liveCleanupJobs.leaseUntil, clock),
      ),
    )
    .returning({ id: liveCleanupJobs.id });
  return !!settled;
}

/** Exact idempotent provider target, independent of today's account/membership rows. */
export async function drainLiveCleanup(
  db: CirclesDatabase,
  options: {
    limit?: number;
    streamId?: number;
    configuration?: LiveKitConfiguration | null;
  } = {},
): Promise<{ confirmed: number; retried: number; unavailable: number }> {
  const limit = Math.min(
    LIVE_CLEANUP_MAX_BATCH,
    Math.max(1, Math.floor(options.limit ?? 10)),
  );
  if (
    !Number.isSafeInteger(limit) ||
    (options.streamId !== undefined &&
      (!Number.isSafeInteger(options.streamId) || options.streamId <= 0))
  )
    throw new Error("Invalid live cleanup bound.");
  let config: LiveKitConfiguration | null;
  try {
    config =
      options.configuration === undefined
        ? loadLiveKitConfiguration()
        : options.configuration;
  } catch {
    config = null;
  }
  const counts = { confirmed: 0, retried: 0, unavailable: 0 };
  // Missing configuration leaves jobs untouched and due, not falsely completed or discarded.
  if (!config) {
    counts.unavailable = 1;
    return counts;
  }
  const deadline = Date.now() + LIVE_CLEANUP_RUN_DEADLINE_MS;
  for (let index = 0; index < limit && Date.now() < deadline; index++) {
    const job = await claimLiveCleanup(db, undefined, options.streamId);
    if (!job) break;
    let error: "provider_failure" | null = null;
    try {
      await executeLiveKitCleanup(config, job);
    } catch {
      error = "provider_failure";
    }
    if (await settleLiveCleanup(db, job, error)) {
      if (error) counts.retried++;
      else counts.confirmed++;
    }
  }
  return counts;
}

/** Post-commit latency optimization only. A crash/failure cannot erase durable intent. */
export async function finalizeLiveCleanupPostCommit(
  db: CirclesDatabase,
  streamId: number,
): Promise<void> {
  try {
    await drainLiveCleanup(db, { streamId, limit: 10 });
  } catch {
    /* The maintenance runner retries the committed job; do not misreport the mutation. */
  }
}

/** Repeated removal covers old still-valid join tokens, not a claim that providers revoke them. */
export async function rearmRecentLiveCleanup(
  db: CirclesDatabase,
  now = new Date(),
): Promise<number> {
  const result =
    await db.execute(sql`UPDATE ${liveCleanupJobs} SET state = 'pending', "completedAt" = NULL
    WHERE state = 'complete' AND id IN (
      SELECT id FROM ${liveCleanupJobs} WHERE state = 'complete' AND "nextAttemptAt" <= ${now}
        AND "createdAt" > ${new Date(now.getTime() - 20 * 60_000)}
      ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED
    ) RETURNING id`);
  return result.rows.length;
}

/** Release completed target identifiers after 24h (join tokens expire in ten minutes). */
export async function purgeCompletedLiveCleanup(
  db: CirclesDatabase,
  now = new Date(),
): Promise<number> {
  const result =
    await db.execute(sql`DELETE FROM ${liveCleanupJobs} WHERE id IN (
    SELECT id FROM ${liveCleanupJobs} WHERE state = 'complete' AND "completedAt" < ${new Date(now.getTime() - 24 * 60 * 60_000)}
    ORDER BY id LIMIT 100
  ) RETURNING id`);
  return result.rows.length;
}
