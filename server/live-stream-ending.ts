import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  activeHostLeases,
  liveSignals,
  liveViewers,
  streams,
} from "../drizzle/live-schema";
import type { CirclesTransaction } from "./db";
import { loadLiveTransportOrNull } from "./live-handlers-shared";
import { notifyLiveStreamEnded } from "./live-realtime";
import { releaseLiveCohosts } from "./live-cohost-store";
import { closeLiveKitRoom } from "./livekit-rooms";
import { publishRealtime } from "./realtime-bus";

/** Who must hear that a stream ended once the ending transaction has committed. */
export type EndedStreamNotice = {
  streamId: number;
  recipientIds: number[];
};

async function lockEndingHostLease(tx: CirclesTransaction, hostId: number) {
  await tx.insert(activeHostLeases).values({ hostId }).onConflictDoUpdate({
    target: activeHostLeases.hostId,
    set: { hostId },
  });
  await tx
    .select({ hostId: activeHostLeases.hostId })
    .from(activeHostLeases)
    .where(eq(activeHostLeases.hostId, hostId))
    .for("update");
}

/** Discover the live set after the host lease lock, not from a pre-lock snapshot. */
export async function endLiveStreamsForHostInTransaction(
  tx: CirclesTransaction,
  hostId: number,
): Promise<EndedStreamNotice[]> {
  await lockEndingHostLease(tx, hostId);
  const live = await tx
    .select({ id: streams.id })
    .from(streams)
    .where(and(eq(streams.hostId, hostId), eq(streams.status, "live")));
  return endLiveStreamsInTransaction(
    tx,
    live.map((row) => row.id),
  );
}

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
  const hosts = await tx
    .selectDistinct({ hostId: streams.hostId })
    .from(streams)
    .where(
      and(inArray(streams.id, [...streamIds]), eq(streams.status, "live")),
    );
  const hostIds = hosts.flatMap((row) =>
    row.hostId === null ? [] : [row.hostId],
  );
  for (const hostId of [...new Set(hostIds)].sort((a, b) => a - b)) {
    await lockEndingHostLease(tx, hostId);
  }
  // Match host reconciliation's createdAt/id order before updating several
  // streams. The UPDATE planner alone does not provide a row-lock order.
  await tx
    .select({ id: streams.id })
    .from(streams)
    .where(and(inArray(streams.id, [...streamIds]), eq(streams.status, "live")))
    .orderBy(
      asc(streams.hostId),
      sql`${streams.createdAt} desc`,
      sql`${streams.id} desc`,
    )
    .for("update");
  const ended = await tx
    .update(streams)
    .set({ status: "ended", endedAt: new Date() })
    .where(and(inArray(streams.id, [...streamIds]), eq(streams.status, "live")))
    .returning({ id: streams.id, hostId: streams.hostId });
  if (!ended.length) return [];
  const endedIds = ended.map((row) => row.id);
  const viewerRows = await tx
    .select({ streamId: liveViewers.streamId, userId: liveViewers.userId })
    .from(liveViewers)
    .where(
      and(
        inArray(liveViewers.streamId, endedIds),
        sql`${liveViewers.leftAt} is null`,
      ),
    );
  await releaseLiveCohosts(tx, endedIds);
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
): Promise<void> {
  if (!notices.length) return;
  const transport = loadLiveTransportOrNull();
  for (const { streamId, recipientIds } of notices) {
    notifyLiveStreamEnded(streamId);
    // The stream may no longer resolve to its former audience (taken down, host suspended, or its
    // circle deleted), so also notify the participants who were in the room when it was ended.
    for (const userId of recipientIds) {
      publishRealtime(userId, { type: "live", streamId, kind: "state" });
      publishRealtime(userId, { type: "live_list" });
    }
    if (transport?.kind === "sfu") {
      await closeLiveKitRoom(transport.livekit, streamId);
    }
  }
}
