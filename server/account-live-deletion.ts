import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { activeHostLeases, liveViewers, streams } from "../drizzle/live-schema";
import { circles } from "../drizzle/schema";
import { apiError } from "./api-error";
import type { CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import { errorKind, logError } from "./log";
import {
  drainLiveCleanup,
  enqueueLiveParticipantCleanupInTransaction,
} from "./live-cleanup";
import {
  endLiveStreamsInTransaction,
  finalizeEndedStreamsPostCommit,
  type EndedStreamNotice,
} from "./live-stream-ending";

export type AccountLiveDeletion = {
  ended: EndedStreamNotice[];
  viewers: {
    streamId: number;
    userId: number;
    generation: number;
    hostGeneration: number;
  }[];
};
const MAX_ACCOUNT_LIVE_RESOURCES = 1_000;

/**
 * Lock every affected circle before *any* host lease, then leases in host order and streams
 * in id order. Includes owned-circle streams so later no-successor deletion cannot invert
 * parent/lease ordering. Calls the common ending path, before cascades erase participants.
 */
export async function prepareAccountLiveDeletionInTransaction(
  tx: CirclesTransaction,
  userId: number,
): Promise<AccountLiveDeletion> {
  const involvedStream = sql`(
    ${streams.hostId} = ${userId}
    or exists (select 1 from ${circles} c where c.id = ${streams.circleId} and c."ownerId" = ${userId} limit 1)
    or exists (select 1 from ${liveViewers} v where v."streamId" = ${streams.id} and v."userId" = ${userId} and v."leftAt" is null limit 1)
  )`;
  const parents = await tx
    .select({ id: circles.id })
    .from(circles)
    .where(
      or(
        eq(circles.ownerId, userId),
        inArray(
          circles.id,
          tx
            .select({ circleId: streams.circleId })
            .from(streams)
            .where(involvedStream),
        ),
      ),
    )
    .orderBy(asc(circles.id))
    .limit(MAX_ACCOUNT_LIVE_RESOURCES + 1)
    .for("update");
  if (parents.length > MAX_ACCOUNT_LIVE_RESOURCES)
    apiError(
      "PRECONDITION_FAILED",
      "Too many circle resources to safely delete this account at once. Contact support.",
    );
  const affected = await tx
    .select({ id: streams.id, hostId: streams.hostId })
    .from(streams)
    .where(involvedStream)
    .orderBy(asc(streams.id))
    .limit(MAX_ACCOUNT_LIVE_RESOURCES + 1);
  if (affected.length > MAX_ACCOUNT_LIVE_RESOURCES)
    apiError(
      "PRECONDITION_FAILED",
      "Too many live resources to safely delete this account at once. Contact support.",
    );
  const ids = affected.map((row) => row.id);
  const hosts = [
    ...new Set(
      affected.flatMap((row) => (row.hostId === null ? [] : [row.hostId])),
    ),
  ];
  if (hosts.length) {
    await tx
      .select({ hostId: activeHostLeases.hostId })
      .from(activeHostLeases)
      .where(inArray(activeHostLeases.hostId, hosts))
      .orderBy(asc(activeHostLeases.hostId))
      .limit(MAX_ACCOUNT_LIVE_RESOURCES)
      .for("update");
  }
  if (ids.length) {
    await tx
      .select({ id: streams.id })
      .from(streams)
      .where(inArray(streams.id, ids))
      .orderBy(asc(streams.id))
      .limit(MAX_ACCOUNT_LIVE_RESOURCES)
      .for("update");
  }
  const viewers = ids.length
    ? await tx
        .select({
          streamId: liveViewers.streamId,
          userId: liveViewers.userId,
          generation: liveViewers.generation,
          hostGeneration: streams.hostGeneration,
        })
        .from(liveViewers)
        .innerJoin(streams, eq(streams.id, liveViewers.streamId))
        .where(
          and(
            eq(liveViewers.userId, userId),
            isNull(liveViewers.leftAt),
            inArray(liveViewers.streamId, ids),
          ),
        )
        .orderBy(asc(liveViewers.streamId))
        .limit(MAX_ACCOUNT_LIVE_RESOURCES)
    : [];
  // Capture both immutable generations while parent/lease/stream locks are still held.
  for (const viewer of viewers) {
    await enqueueLiveParticipantCleanupInTransaction(
      tx,
      {
        streamId: viewer.streamId,
        userId: viewer.userId,
        role: "viewer",
        generation: viewer.generation,
      },
      viewer.hostGeneration,
    );
  }
  const hosted = affected
    .filter((row) => row.hostId === userId)
    .map((row) => row.id);
  const ended = await endLiveStreamsInTransaction(tx, hosted);
  return { ended, viewers };
}

/** No provider I/O under transaction locks. Live owns durable generation-fenced cleanup. */
export async function finalizeAccountLiveDeletionPostCommit(
  notices: AccountLiveDeletion,
): Promise<void> {
  await finalizeEndedStreamsPostCommit(notices.ended);
  const endedIds = new Set(notices.ended.map((notice) => notice.streamId));
  try {
    const db = await requireDb();
    for (const streamId of new Set(
      notices.viewers.map((viewer) => viewer.streamId),
    )) {
      if (!endedIds.has(streamId)) await drainLiveCleanup(db, { streamId });
    }
  } catch (error) {
    // The durable cleanup intent already committed; maintenance retries it independently.
    logError("account.live-cleanup.deferred", { error: errorKind(error) });
  }
}
