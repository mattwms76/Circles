import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  activeHostLeases,
  liveSignals,
  liveViewers,
  streams,
} from "../drizzle/live-schema";
import type { CirclesTransaction } from "./db";
import {
  enqueueLiveCleanupInTransaction,
  finalizeLiveCleanupPostCommit,
} from "./live-cleanup";
import { requireDb } from "./require-db";
import { notifyLiveStreamEnded } from "./live-realtime";
import { publishRealtime } from "./realtime-bus";

/** Who must hear that a stream ended once the ending transaction has committed. */
export type EndedStreamNotice = {
  streamId: number;
  recipientIds: number[];
};

/**
 * Ends live streams immediately, inside the caller's transaction (takedown, suspension and circle
 * deletion). The hosts' lease rows are locked first, in host order, matching the live paths'
 * lease-then-stream lock order. Signals are cleared and every host lease pointing at an ended
 * stream is released. The returned notices must be passed to
 * {@link finalizeEndedStreamsPostCommit} after the transaction commits.
 */
export async function endLiveStreamsInTransaction(
  tx: CirclesTransaction,
  streamIds: readonly number[],
): Promise<EndedStreamNotice[]> {
  if (!streamIds.length) return [];
  if (streamIds.length > 1000)
    throw new Error("Live ending batch exceeds its bound.");
  const hosts = await tx
    .selectDistinct({ hostId: streams.hostId })
    .from(streams)
    .where(and(inArray(streams.id, [...streamIds]), eq(streams.status, "live")))
    .limit(1000);
  const hostIds = hosts.flatMap((row) =>
    row.hostId === null ? [] : [row.hostId],
  );
  if (hostIds.length) {
    await tx
      .select({ hostId: activeHostLeases.hostId })
      .from(activeHostLeases)
      .where(inArray(activeHostLeases.hostId, hostIds))
      .orderBy(asc(activeHostLeases.hostId))
      .limit(1000)
      .for("update");
  }
  await tx
    .select({ id: streams.id })
    .from(streams)
    .where(and(inArray(streams.id, [...streamIds]), eq(streams.status, "live")))
    .orderBy(asc(streams.id))
    .limit(1000)
    .for("update");
  const ended = await tx
    .update(streams)
    .set({ status: "ended", endedAt: new Date(), cleanupQueuedAt: new Date() })
    .where(and(inArray(streams.id, [...streamIds]), eq(streams.status, "live")))
    .returning({
      id: streams.id,
      hostId: streams.hostId,
      hostGeneration: streams.hostGeneration,
    });
  if (!ended.length) return [];
  const endedIds = ended.map((row) => row.id);
  const viewerRows: { streamId: number; userId: number }[] = [];
  for (const streamId of endedIds) {
    await enqueueLiveCleanupInTransaction(tx, { streamId, identity: null });
    await enqueueLiveCleanupInTransaction(tx, {
      streamId,
      hostGeneration: ended.find((stream) => stream.id === streamId)!
        .hostGeneration,
      identity: null,
    });
    viewerRows.push(
      ...(await tx
        .select({ streamId: liveViewers.streamId, userId: liveViewers.userId })
        .from(liveViewers)
        .where(
          and(
            eq(liveViewers.streamId, streamId),
            sql`${liveViewers.leftAt} is null`,
          ),
        )
        .limit(5000)),
    );
  }
  await tx.delete(liveSignals).where(inArray(liveSignals.streamId, endedIds));
  await tx
    .update(activeHostLeases)
    .set({ streamId: null, lastHeartbeatAt: null })
    .where(inArray(activeHostLeases.streamId, endedIds));
  return ended.map((stream) => {
    const recipients = new Set<number>();
    if (stream.hostId !== null) recipients.add(stream.hostId);
    for (const v of viewerRows) {
      if (v.streamId === stream.id) recipients.add(v.userId);
    }
    return { streamId: stream.id, recipientIds: [...recipients] };
  });
}

/**
 * Post-commit side effects of {@link endLiveStreamsInTransaction}: realtime hints and, for SFU
 * transport, closing the LiveKit room. Best-effort; the committed status is authoritative.
 */
export async function finalizeEndedStreamsPostCommit(
  notices: readonly EndedStreamNotice[],
  options: { drain?: boolean } = {},
): Promise<void> {
  if (!notices.length) return;
  for (const { streamId, recipientIds } of notices) {
    notifyLiveStreamEnded(streamId);
    // The stream may no longer resolve to its former audience (taken down, host suspended, or its
    // circle deleted), so also notify the participants who were in the room when it was ended.
    for (const userId of recipientIds) {
      publishRealtime(userId, { type: "live", streamId, kind: "state" });
      publishRealtime(userId, { type: "live_list" });
    }
    try {
      if (options.drain !== false)
        await finalizeLiveCleanupPostCommit(await requireDb(), streamId);
    } catch {
      /* Durable intent survives absent configuration, DB outage, or process interruption. */
    }
  }
}
