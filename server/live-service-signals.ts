import { TRPCError } from "@trpc/server";
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  or,
} from "drizzle-orm";
import {
  liveChat,
  liveSignals,
  liveViewers,
  type Stream,
} from "../drizzle/live-schema";
import { memberships } from "../drizzle/schema";
import type { LiveStream } from "../shared/social";

import {
  LIVE_HEART_TEXT,
  liveChatRateWindowMs,
  wouldExceedLiveChatAdmission,
  type LiveChatAdmissionKind,
} from "../shared/live-chat-limits";
import {
  currentLivePeerAuthority,
  type LivePeerAuthorityViewer,
} from "../shared/live-peer-authority";

import { viewerCanSeeUserSql } from "./age-space";
import {
  getCircleContentAccessForProtectedRead,
  getDisplayProfileWithDb,
} from "./social-service";

import { apiError, liveHostId } from "./api-error";
import {
  LIVE_SIGNAL_RATE_WINDOW_MS,
  LIVE_SIGNAL_TTL_MS,
  P2P_VIEWER_LIMIT,
  VIEWER_LEASE_MS,
} from "./live-limits";

import {
  hostRetainsCircleMembership,
  liveAvailability,
  LockedLiveCircleAccess,
} from "./live-service-locks";
import {
  LiveDatabase,
  LiveReadDatabase,
  LiveTransaction,
  wouldExceedLiveSignalQuota,
} from "./live-service-rules";

export async function viewerCount(
  db: LiveReadDatabase,
  streamId: number,
): Promise<number> {
  const cutoff = new Date(Date.now() - VIEWER_LEASE_MS);
  const [result] = await db
    .select({ total: count() })
    .from(liveViewers)
    .where(
      and(
        eq(liveViewers.streamId, streamId),
        isNull(liveViewers.leftAt),
        gt(liveViewers.lastSeenAt, cutoff),
      ),
    );
  return Number(result?.total ?? 0);
}

/**
 * The host receives this bounded, current snapshot before processing a signal
 * batch. It intentionally rechecks private-circle membership here instead of
 * waiting for social-service removal hooks, which do not own live transport.
 */
export async function currentLivePeerAuthorityInTransaction(
  tx: LiveTransaction,
  stream: Stream,
  circleAccess: LockedLiveCircleAccess | null,
  now: number,
  limit: number = P2P_VIEWER_LIMIT,
): Promise<LivePeerAuthorityViewer[]> {
  const viewers = await tx
    .select({
      userId: liveViewers.userId,
      generation: liveViewers.generation,
      lastSeenAt: liveViewers.lastSeenAt,
      leftAt: liveViewers.leftAt,
    })
    .from(liveViewers)
    .where(
      and(
        eq(liveViewers.streamId, stream.id),
        isNull(liveViewers.leftAt),
        gt(liveViewers.lastSeenAt, new Date(now - VIEWER_LEASE_MS)),
        // The host never gets media authority for someone they cannot see (block, space).
        viewerCanSeeUserSql(stream.hostId, liveViewers.userId),
      ),
    )
    .orderBy(liveViewers.userId)
    // Admission already bounds this collection (four for P2P, the configured
    // SFU cap otherwise). Keeping the snapshot explicitly bounded fails closed
    // if historical data violates it.
    .limit(limit);

  const privateCircle = circleAccess?.privacy === "private";
  const membershipsForViewers =
    privateCircle && stream.circleId !== null && viewers.length > 0
      ? await tx
          .select({ userId: memberships.userId, role: memberships.role })
          .from(memberships)
          .where(
            and(
              eq(memberships.circleId, stream.circleId),
              inArray(
                memberships.userId,
                viewers.map((viewer) => viewer.userId),
              ),
            ),
          )
      : [];

  return currentLivePeerAuthority({
    viewers,
    memberships: membershipsForViewers,
    privateCircle,
    now,
    viewerLeaseMs: VIEWER_LEASE_MS,
  });
}

export async function toLiveStream(
  db: LiveReadDatabase,
  stream: Stream,
  now = Date.now(),
): Promise<LiveStream> {
  const [host, viewers] = await Promise.all([
    getDisplayProfileWithDb(db, liveHostId(stream)),
    viewerCount(db, stream.id),
  ]);
  const availability = liveAvailability(stream, now);
  return {
    id: stream.id,
    host,
    title: stream.title,
    circleId: stream.circleId,
    thumbnail: stream.thumbnail,
    viewers,
    status: stream.status,
    createdAt: stream.createdAt.toISOString(),
    liveReady: availability.liveReady,
    liveExpiresAt: availability.liveExpiresAt,
  };
}

/**
 * Circle-scoped discovery serializes its current membership decision and DTO mapping with member
 * removal. The shared parent SHARE lock yields removal-wins when removal acquired UPDATE first,
 * while a read that acquired SHARE first completes a single coherent card before removal commits.
 */
export async function currentLiveStreamOutput(
  db: LiveDatabase,
  stream: Stream,
  viewerId: number | null,
  readyOnly: boolean,
  now: number,
): Promise<LiveStream | null> {
  const circleId = stream.circleId;
  if (circleId === null) return toLiveStream(db, stream, now);

  return db.transaction(async (tx) => {
    let access: Awaited<
      ReturnType<typeof getCircleContentAccessForProtectedRead>
    >;
    try {
      access = await getCircleContentAccessForProtectedRead(
        tx,
        viewerId,
        circleId,
      );
    } catch (error) {
      // `canAccessCircle` previously omitted a stale/deleted circle from discovery. Preserve that
      // public read behavior while allowing unavailable database/authorization failures to surface.
      if (error instanceof TRPCError && error.code === "NOT_FOUND") return null;
      throw error;
    }
    if (!access) return null;
    if (readyOnly && !(await hostRetainsCircleMembership(tx, stream))) {
      return null;
    }
    return toLiveStream(tx, stream, now);
  });
}

export async function signalHighWaterMarkInTransaction(
  tx: LiveTransaction,
  streamId: number,
): Promise<number> {
  const [latest] = await tx
    .select({ id: liveSignals.id })
    .from(liveSignals)
    .where(eq(liveSignals.streamId, streamId))
    .orderBy(desc(liveSignals.id))
    .limit(1);
  return latest?.id ?? 0;
}

/**
 * Negotiation work and disposable leave wakeups expire under the stream lock.
 * Join markers do not: signal/relay require the exact current host/viewer join.
 */
export async function purgeExpiredLiveSignalsInTransaction(
  tx: LiveTransaction,
  streamId: number,
  now: Date,
): Promise<void> {
  await tx
    .delete(liveSignals)
    .where(
      and(
        eq(liveSignals.streamId, streamId),
        lt(liveSignals.createdAt, new Date(now.getTime() - LIVE_SIGNAL_TTL_MS)),
        or(
          eq(liveSignals.kind, "offer"),
          eq(liveSignals.kind, "answer"),
          eq(liveSignals.kind, "ice"),
          eq(liveSignals.kind, "leave"),
        ),
      ),
    );
}

export async function assertLiveSignalCapacityInTransaction(
  tx: LiveTransaction,
  input: { streamId: number; participantId: number; now: Date },
): Promise<void> {
  const recentCutoff = new Date(
    input.now.getTime() - LIVE_SIGNAL_RATE_WINDOW_MS,
  );
  const [streamRows, participantRows, recentParticipantRows] =
    await Promise.all([
      tx
        .select({ total: count() })
        .from(liveSignals)
        .where(
          and(
            eq(liveSignals.streamId, input.streamId),
            inArray(liveSignals.kind, ["offer", "answer", "ice"]),
          ),
        ),
      tx
        .select({ total: count() })
        .from(liveSignals)
        .where(
          and(
            eq(liveSignals.streamId, input.streamId),
            eq(liveSignals.fromId, input.participantId),
            inArray(liveSignals.kind, ["offer", "answer", "ice"]),
          ),
        ),
      tx
        .select({ total: count() })
        .from(liveSignals)
        .where(
          and(
            eq(liveSignals.streamId, input.streamId),
            eq(liveSignals.fromId, input.participantId),
            gt(liveSignals.createdAt, recentCutoff),
            inArray(liveSignals.kind, ["offer", "answer", "ice"]),
          ),
        ),
    ]);
  const [streamTotal] = streamRows;
  const [participantTotal] = participantRows;
  const [recentParticipantTotal] = recentParticipantRows;
  if (
    wouldExceedLiveSignalQuota({
      streamSignals: Number(streamTotal?.total ?? 0),
      participantSignals: Number(participantTotal?.total ?? 0),
      recentParticipantSignals: Number(recentParticipantTotal?.total ?? 0),
    })
  ) {
    apiError(
      "TOO_MANY_REQUESTS",
      "Live signaling is busy. Please wait and retry.",
    );
  }
}

/**
 * The parent-circle then stream-row locks already held by every caller make
 * these counts and the following insert one atomic admission decision. Rows
 * are retained up to the explicit caps; this path never deletes live history.
 */
export async function assertLiveChatAdmissionInTransaction(
  tx: LiveTransaction,
  input: {
    streamId: number;
    participantId: number;
    kind: LiveChatAdmissionKind;
    now: Date;
  },
): Promise<void> {
  const recentCutoff = new Date(
    input.now.getTime() - liveChatRateWindowMs(input.kind),
  );
  // Hearts and conversation lines are limited separately.
  const sameKind =
    input.kind === "reaction"
      ? eq(liveChat.text, LIVE_HEART_TEXT)
      : ne(liveChat.text, LIVE_HEART_TEXT);
  const [streamRows, participantRows, recentParticipantRows] =
    await Promise.all([
      tx
        .select({ total: count() })
        .from(liveChat)
        .where(and(eq(liveChat.streamId, input.streamId), sameKind)),
      tx
        .select({ total: count() })
        .from(liveChat)
        .where(
          and(
            eq(liveChat.streamId, input.streamId),
            eq(liveChat.userId, input.participantId),
            sameKind,
          ),
        ),
      tx
        .select({ total: count() })
        .from(liveChat)
        .where(
          and(
            eq(liveChat.streamId, input.streamId),
            eq(liveChat.userId, input.participantId),
            gt(liveChat.createdAt, recentCutoff),
            sameKind,
          ),
        ),
    ]);

  if (
    wouldExceedLiveChatAdmission(input.kind, {
      streamRows: Number(streamRows[0]?.total ?? 0),
      participantRows: Number(participantRows[0]?.total ?? 0),
      recentParticipantRows: Number(recentParticipantRows[0]?.total ?? 0),
    })
  ) {
    apiError(
      "TOO_MANY_REQUESTS",
      "Live chat is busy. Please wait and retry.",
      "rate_limited",
    );
  }
}

export async function hasDuplicateLiveIceInTransaction(
  tx: LiveTransaction,
  input: {
    streamId: number;
    fromId: number;
    toId: number;
    fromGeneration: number;
    toGeneration: number;
    payload: string;
  },
): Promise<boolean> {
  const [duplicate] = await tx
    .select({ id: liveSignals.id })
    .from(liveSignals)
    .where(
      and(
        eq(liveSignals.streamId, input.streamId),
        eq(liveSignals.fromId, input.fromId),
        eq(liveSignals.toId, input.toId),
        eq(liveSignals.kind, "ice"),
        eq(liveSignals.fromGeneration, input.fromGeneration),
        eq(liveSignals.toGeneration, input.toGeneration),
        eq(liveSignals.payload, input.payload),
      ),
    )
    .limit(1);
  return !!duplicate;
}

/**
 * Remove messages belonging to the media lifecycle that was superseded.
 * A successful leave also coalesces old disposable wakeups in this same purge;
 * current join authority and generation-bound host restarts are never coalesced.
 */
export async function purgeParticipantGenerationSignalsInTransaction(
  tx: LiveTransaction,
  input: {
    streamId: number;
    participantId: number;
    generation: number;
    coalesceLeaveNotifications?: true;
  },
): Promise<void> {
  await tx
    .delete(liveSignals)
    .where(
      and(
        eq(liveSignals.streamId, input.streamId),
        or(
          and(
            eq(liveSignals.fromId, input.participantId),
            eq(liveSignals.fromGeneration, input.generation),
          ),
          and(
            eq(liveSignals.toId, input.participantId),
            eq(liveSignals.toGeneration, input.generation),
          ),
          input.coalesceLeaveNotifications
            ? eq(liveSignals.kind, "leave")
            : undefined,
        ),
      ),
    );
}

export async function insertSystemSignalInTransaction(
  tx: LiveTransaction,
  input: {
    streamId: number;
    fromId: number;
    toId: number;
    kind: "join" | "leave";
    fromGeneration: number;
    toGeneration: number;
  },
): Promise<void> {
  await tx.insert(liveSignals).values({ ...input, payload: "{}" });
}
