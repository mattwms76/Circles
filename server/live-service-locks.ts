import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { repairCircleGovernance } from "./circle-governance";
import {
  activeHostLeases,
  liveSignals,
  liveViewers,
  streams,
  type Stream,
} from "../drizzle/live-schema";
import { circles, memberships } from "../drizzle/schema";

import { assertPlatformFeature } from "./platform-settings";
import { requireDb } from "./require-db";
import { assertCircleActivityAllowed } from "./circle-pause";
import { appColumnInstalled } from "./undefined-column";

import {
  assertUserVisibleToViewer,
  isCircleSpaceVisibleToViewer,
  isTakenDown,
} from "./age-space";

import { apiError, liveHostId } from "./api-error";
import { releaseLiveCohosts } from "./live-cohost-store";
import {
  HOST_LEASE_MS,
  HOST_SETUP_DEADLINE_MS,
  VIEWER_LEASE_MS,
} from "./live-limits";

import {
  ActiveHostLease,
  canHostCircleRole,
  CircleMembershipRole,
  forbidden,
  hasActiveHostLease,
  hasCurrentLiveSignalGeneration,
  hostLeaseBelongsToStream,
  LiveDatabase,
  LiveReadDatabase,
  LiveTransaction,
  notFound,
} from "./live-service-rules";

export async function getStreamOrThrow(streamId: number): Promise<Stream> {
  const db = await requireDb();
  const [stream] = await db
    .select()
    .from(streams)
    .where(eq(streams.id, streamId))
    .limit(1);
  if (!stream) notFound();
  return stream;
}

/**
 * Every live write takes this row lock before examining lifecycle state. It is
 * the common serialization boundary for end, join, leave, signaling, and
 * chat writes, so a completed end cannot be followed by a stale insert.
 */
export async function lockLiveStream(
  tx: LiveTransaction,
  streamId: number,
): Promise<Stream> {
  const [stream] = await tx
    .select()
    .from(streams)
    .where(eq(streams.id, streamId))
    .for("update")
    .limit(1);
  if (!stream) notFound();
  return stream;
}

export type LockedLiveCircleAccess = Readonly<{
  privacy: "public" | "private";
  role: CircleMembershipRole | null;
  paused: boolean;
}>;

/**
 * Circle removal takes this same parent-row lock. Every protected live
 * transaction takes it before host-lease or stream locks, so role revocation
 * and live admission/work are ordered without holding a lock over WebRTC I/O.
 */
export async function lockLiveCircleAccess(
  tx: LiveTransaction,
  userId: number,
  circleId: number | null,
): Promise<LockedLiveCircleAccess | null> {
  if (circleId === null) return null;
  // 0062 adds paused. Pre-0062 fixtures have no pause flag; selecting it aborts the lock.
  const pauseInstalled = await appColumnInstalled(tx, "circles", "paused");
  const [circle] = await tx
    .select({
      privacy: circles.privacy,
      space: circles.space,
      ...(pauseInstalled === false ? {} : { paused: circles.paused }),
    })
    .from(circles)
    .where(eq(circles.id, circleId))
    .limit(1)
    .for("update");
  if (!circle) notFound();
  // Teen and Adult circles never admit people from the other space, live included.
  if (!(await isCircleSpaceVisibleToViewer(tx, userId, circle.space)))
    notFound();
  const [membership] = await tx
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(eq(memberships.circleId, circleId), eq(memberships.userId, userId)),
    )
    .limit(1);
  const role = membership?.role ?? null;
  if (circle.privacy === "private" && !canHostCircleRole(role)) {
    notFound();
  }
  if (role === "owner" || role === "moderator" || role === "member") {
    await repairCircleGovernance(tx, circleId, { freezeWrites: true });
  }
  const paused =
    "paused" in circle && typeof circle.paused === "boolean"
      ? circle.paused
      : false;
  return { privacy: circle.privacy, role, paused };
}

/** Admission/production only. Reads, moderation, leave and end do not call this. */
export function assertCurrentLiveCircleActivity(
  circleAccess: LockedLiveCircleAccess | null,
): void {
  if (circleAccess !== null) assertCircleActivityAllowed(circleAccess.paused);
}

export function assertCurrentLiveHostRole(
  circleAccess: LockedLiveCircleAccess | null,
): void {
  if (circleAccess !== null && !canHostCircleRole(circleAccess.role)) {
    forbidden("Join this circle before hosting a live stream.");
  }
}

export function assertLockedLiveStreamCircle(
  stream: Stream,
  expectedCircleId: number | null,
): void {
  if (stream.circleId !== expectedCircleId) notFound();
}

/**
 * Viewers only ever reach hosts in their own age space. Hidden hosts look exactly like a missing
 * stream so the other space cannot probe for them.
 */
export async function assertLiveHostVisible(
  tx: LiveTransaction,
  viewerId: number,
  stream: Stream,
): Promise<void> {
  // A stream taken down by a platform admin is gone for everyone, its host included.
  if (await isTakenDown(tx, "live_stream", stream.id)) {
    apiError("NOT_FOUND", "Live stream not found.");
  }
  const hostId = liveHostId(stream);
  if (hostId === viewerId) return;
  await assertUserVisibleToViewer(
    tx,
    viewerId,
    hostId,
    "Live stream not found.",
  );
}

export function streamHasActiveHostLease(
  stream: Stream,
  now = Date.now(),
): boolean {
  return (
    stream.status === "live" && hasActiveHostLease(stream.lastHeartbeatAt, now)
  );
}

function isValidDate(value: Date | null | undefined): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

export function streamIsReadyAndActive(
  stream: Stream,
  now = Date.now(),
): boolean {
  return streamHasActiveHostLease(stream, now) && isValidDate(stream.readyAt);
}

/**
 * A discovery response is allowed to show a live indicator only while the
 * ready stream's host lease is still current. Malformed timestamps fail closed
 * rather than creating an unbounded or fabricated indicator.
 */
export function liveAvailability(
  stream: Stream,
  now: number,
): {
  liveReady: boolean;
  liveExpiresAt: string | null;
} {
  if (!streamIsReadyAndActive(stream, now)) {
    return { liveReady: false, liveExpiresAt: null };
  }

  const heartbeatMs = stream.lastHeartbeatAt.getTime();
  const expiresAt = new Date(heartbeatMs + HOST_LEASE_MS);
  if (!isValidDate(expiresAt)) {
    return { liveReady: false, liveExpiresAt: null };
  }

  return { liveReady: true, liveExpiresAt: expiresAt.toISOString() };
}

/**
 * A ready-only avatar must not survive a host's removal from its circle. The
 * viewer's circle read check remains separate: both the viewer and host must
 * currently be allowed by their respective policies before this is exposed.
 */
export async function hostRetainsCircleMembership(
  db: LiveReadDatabase,
  stream: Stream,
): Promise<boolean> {
  if (stream.circleId === null) return true;
  if (stream.hostId === null) return false;
  const [membership] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(
        eq(memberships.circleId, stream.circleId),
        eq(memberships.userId, stream.hostId),
      ),
    )
    .limit(1);
  return canHostCircleRole(membership?.role);
}

/**
 * Creates the per-host lease row if needed, then locks it for this transaction.
 * The no-op duplicate update serializes first-use creators before SELECT FOR
 * UPDATE reads the row.
 */
export async function lockActiveHostLease(
  tx: LiveTransaction,
  hostId: number,
): Promise<ActiveHostLease> {
  await tx.insert(activeHostLeases).values({ hostId }).onConflictDoUpdate({
    // A no-op conflict update acquires the existing primary-key row lock before
    // the SELECT FOR UPDATE below. DO NOTHING would leave first-use creators
    // able to race between the insert and locked read.
    target: activeHostLeases.hostId,
    set: { hostId },
  });
  const [lease] = await tx
    .select()
    .from(activeHostLeases)
    .where(eq(activeHostLeases.hostId, hostId))
    .for("update")
    .limit(1);
  if (!lease) throw new Error("Active host lease row was not created.");
  return lease;
}

/**
 * With the host lease row locked, terminate only expired live rows and return
 * the deterministic active owner. This also backfills the lease table for a
 * live stream that predates the additive migration.
 */
export async function reconcileActiveHostLease(
  tx: LiveTransaction,
  lease: ActiveHostLease,
  hostId: number,
  now: Date,
): Promise<Stream | null> {
  const hostStreams = await tx
    .select()
    .from(streams)
    .where(and(eq(streams.hostId, hostId), eq(streams.status, "live")))
    .orderBy(desc(streams.createdAt), desc(streams.id))
    .for("update");
  const nowMs = now.getTime();
  const active = hostStreams.find((stream) =>
    streamHasActiveHostLease(stream, nowMs),
  );

  const expired = hostStreams.filter(
    (stream) => !streamHasActiveHostLease(stream, nowMs),
  );
  await Promise.all(
    expired.map((stream) =>
      tx
        .update(streams)
        .set({ status: "ended", endedAt: now })
        .where(and(eq(streams.id, stream.id), eq(streams.status, "live"))),
    ),
  );
  await releaseLiveCohosts(
    tx,
    expired.map((stream) => stream.id),
    now,
  );

  if (active) {
    if (
      !hostLeaseBelongsToStream(lease.streamId, active.id) ||
      lease.lastHeartbeatAt?.getTime() !== active.lastHeartbeatAt.getTime()
    ) {
      await tx
        .update(activeHostLeases)
        .set({ streamId: active.id, lastHeartbeatAt: active.lastHeartbeatAt })
        .where(eq(activeHostLeases.hostId, hostId));
    }
    return active;
  }

  if (lease.streamId !== null || lease.lastHeartbeatAt !== null) {
    await tx
      .update(activeHostLeases)
      .set({ streamId: null, lastHeartbeatAt: null })
      .where(eq(activeHostLeases.hostId, hostId));
  }
  return null;
}

export async function endHostStreamAtomically(
  db: LiveDatabase,
  hostId: number,
  streamId: number,
  expectedCircleId: number | null,
  expectedGeneration: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    const circleAccess = await lockLiveCircleAccess(
      tx,
      hostId,
      expectedCircleId,
    );
    assertCurrentLiveHostRole(circleAccess);
    const lease = await lockActiveHostLease(tx, hostId);
    const [stream] = await tx
      .select()
      .from(streams)
      .where(eq(streams.id, streamId))
      .for("update")
      .limit(1);
    if (!stream || stream.status !== "live") notFound();
    assertLockedLiveStreamCircle(stream, expectedCircleId);
    if (stream.hostId !== hostId)
      forbidden("Only the host can end this live stream.");
    if (
      !hasCurrentLiveSignalGeneration(expectedGeneration, stream.hostGeneration)
    ) {
      forbidden("This live media session has been replaced.");
    }

    const active = await reconcileActiveHostLease(
      tx,
      lease,
      hostId,
      new Date(),
    );
    await tx
      .update(streams)
      .set({ status: "ended", endedAt: new Date() })
      .where(and(eq(streams.id, stream.id), eq(streams.status, "live")));
    await tx.delete(liveSignals).where(eq(liveSignals.streamId, stream.id));

    if (
      hostLeaseBelongsToStream(lease.streamId, stream.id) ||
      active?.id === stream.id
    ) {
      await tx
        .update(activeHostLeases)
        .set({ streamId: null, lastHeartbeatAt: null })
        .where(eq(activeHostLeases.hostId, hostId));
    }
    await releaseLiveCohosts(tx, [stream.id]);
  });
}

export async function renewHostLeaseAtomically(
  db: LiveDatabase,
  hostId: number,
  streamId: number,
  expectedCircleId: number | null,
  ready: boolean | undefined,
  setup: boolean | undefined,
  expectedGeneration: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      hostId,
      expectedCircleId,
    );
    assertCurrentLiveCircleActivity(circleAccess);
    assertCurrentLiveHostRole(circleAccess);
    const lease = await lockActiveHostLease(tx, hostId);
    const stream = await lockLiveStream(tx, streamId);
    assertLockedLiveStreamCircle(stream, expectedCircleId);
    if (stream.status !== "live") notFound();
    if (stream.hostId !== hostId) notFound();
    if (
      !hasCurrentLiveSignalGeneration(expectedGeneration, stream.hostGeneration)
    ) {
      forbidden("This live media session has been replaced.");
    }

    const now = new Date();
    if (ready && setup) {
      apiError(
        "BAD_REQUEST",
        "A host setup heartbeat cannot mark a stream ready.",
      );
    }
    if (stream.readyAt === null && ready !== true) {
      if (setup !== true) {
        apiError(
          "CONFLICT",
          "Live setup must send a provisional heartbeat before media is ready.",
        );
      }
      if (
        now.getTime() - stream.createdAt.getTime() >=
        HOST_SETUP_DEADLINE_MS
      ) {
        apiError(
          "CONFLICT",
          "Live camera setup timed out. Start a new live moment.",
        );
      }
    }
    const active = await reconcileActiveHostLease(tx, lease, hostId, now);
    if (active?.id !== stream.id) notFound();

    await tx
      .update(streams)
      .set({
        lastHeartbeatAt: now,
        ...(ready === true && stream.readyAt === null ? { readyAt: now } : {}),
      })
      .where(and(eq(streams.id, stream.id), eq(streams.status, "live")));
    await tx
      .update(activeHostLeases)
      .set({ streamId: stream.id, lastHeartbeatAt: now })
      .where(
        and(
          eq(activeHostLeases.hostId, hostId),
          eq(activeHostLeases.streamId, stream.id),
        ),
      );
  });
}

/** The caller already holds the stream row lock for the whole lifecycle write. */
export async function getActiveViewerGenerationInTransaction(
  tx: LiveTransaction,
  streamId: number,
  userId: number,
  now = Date.now(),
): Promise<number | null> {
  const rows = await tx
    .select({ generation: liveViewers.generation })
    .from(liveViewers)
    .where(
      and(
        eq(liveViewers.streamId, streamId),
        eq(liveViewers.userId, userId),
        isNull(liveViewers.leftAt),
        gt(liveViewers.lastSeenAt, new Date(now - VIEWER_LEASE_MS)),
      ),
    )
    .limit(1);
  return rows[0]?.generation ?? null;
}

/**
 * Transaction counterpart used after the parent-circle lock and
 * lockLiveStream(). The parent lock serializes current role admission with
 * member removal before this checks generation-bound viewer presence.
 */
export async function assertActiveParticipantInTransaction(
  tx: LiveTransaction,
  stream: Stream,
  userId: number,
): Promise<number> {
  if (!streamIsReadyAndActive(stream)) notFound();
  if (stream.hostId === userId) return stream.hostGeneration;
  const generation = await getActiveViewerGenerationInTransaction(
    tx,
    stream.id,
    userId,
  );
  if (generation === null) {
    forbidden("Join this live stream before participating.");
  }
  return generation;
}
