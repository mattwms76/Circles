import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import {
  activeHostLeases,
  liveChat,
  liveSignals,
  liveViewers,
  streams,
  type Stream,
} from "../drizzle/live-schema";
import { circles, memberships } from "../drizzle/schema";
import type { LiveStream } from "../shared/social";

import {
  liveChatRateWindowMs,
  type LiveChatAdmissionKind,
  wouldExceedLiveChatAdmission,
} from "../shared/live-chat-limits";
import {
  currentLivePeerAuthority,
  isLiveCircleParticipantRole,
  type LivePeerAuthorityViewer,
} from "../shared/live-peer-authority";
import type { CirclesDatabase } from "./db";
import { requireDb } from "./require-db";
import { assertPlatformFeature } from "./platform-settings";

import {
  loadTurnConfiguration,
  TurnConfigurationError,
  type TurnConfiguration,
} from "./turn-config";
import { issueTurnIceConfiguration } from "./turn-credentials";
import {
  createLiveSfuCredentials,
  LiveKitConfigurationError,
  type LiveSfuCredentials,
} from "./livekit-config";
import {
  loadLiveMediaTransport,
  type LiveMediaTransport,
  type LiveMediaTransportKind,
} from "./live-transport";
import {
  assertUserVisibleToViewer,
  isCircleSpaceVisibleToViewer,
  isTakenDown,
  viewerCanSeeUserSql,
} from "./age-space";
import {
  getCircleContentAccessForProtectedRead,
  getDisplayProfileWithDb,
} from "./social-service";

import {
  MAX_SIGNAL_BYTES,
  MAX_ICE_CANDIDATE_BYTES,
  MAX_ICE_SDP_MID_BYTES,
  P2P_VIEWER_LIMIT,
  LIVE_SIGNAL_TTL_MS,
  MAX_LIVE_SIGNALS_PER_STREAM,
  MAX_LIVE_SIGNALS_PER_PARTICIPANT,
  LIVE_SIGNAL_RATE_WINDOW_MS,
  MAX_LIVE_SIGNALS_PER_PARTICIPANT_PER_WINDOW,
  HOST_SETUP_DEADLINE_MS,
  VIEWER_LEASE_MS,
  HOST_LEASE_MS,
} from "./live-limits";
import { signalKind } from "./live-schemas";
import { apiError, liveHostId } from "./api-error";

/** What a live procedure needs from the request: the authenticated, age-gated viewer. */
export type LiveContext = { user: { id: number } };

export type SignalKind = z.infer<typeof signalKind>;
export type LiveSignalKind = SignalKind | "join" | "leave";
export type CircleMembershipRole = "owner" | "moderator" | "member" | "pending";
export type LiveDatabase = CirclesDatabase;
export type LiveTransaction = Parameters<
  Parameters<LiveDatabase["transaction"]>[0]
>[0];
export type LiveReadDatabase = LiveDatabase | LiveTransaction;
export type ActiveHostLease = typeof activeHostLeases.$inferSelect;

/** Strict boundary keeps an expired lease expired at exactly its cutoff. */
export function hasActiveLease(
  lastSeenAt: Date | null | undefined,
  now: number,
  leaseMs: number,
): boolean {
  return !!lastSeenAt && lastSeenAt.getTime() > now - leaseMs;
}

export function hasActiveHostLease(
  lastHeartbeatAt: Date | null | undefined,
  now = Date.now(),
): boolean {
  return hasActiveLease(lastHeartbeatAt, now, HOST_LEASE_MS);
}

/** The lease may be released only by the stream that currently owns it. */
export function hostLeaseBelongsToStream(
  leaseStreamId: number | null,
  streamId: number,
): boolean {
  return leaseStreamId === streamId;
}

export function hasActiveViewerLease(
  viewer: { leftAt: Date | null; lastSeenAt: Date | null | undefined },
  now = Date.now(),
): boolean {
  return (
    viewer.leftAt === null &&
    hasActiveLease(viewer.lastSeenAt, now, VIEWER_LEASE_MS)
  );
}

export function isP2pAudienceAtCapacity(activeViewerCount: number): boolean {
  return activeViewerCount >= P2P_VIEWER_LIMIT;
}

/**
 * This predicate is evaluated with the stream row locked, immediately before
 * an insert. It limits both retained rows and burst work per participant.
 */
export function wouldExceedLiveSignalQuota(input: {
  streamSignals: number;
  participantSignals: number;
  recentParticipantSignals: number;
}): boolean {
  return (
    input.streamSignals >= MAX_LIVE_SIGNALS_PER_STREAM ||
    input.participantSignals >= MAX_LIVE_SIGNALS_PER_PARTICIPANT ||
    input.recentParticipantSignals >=
      MAX_LIVE_SIGNALS_PER_PARTICIPANT_PER_WINDOW
  );
}

/** Hosting is a member capability even when a circle is publicly readable. */
export function canHostCircleRole(
  role: CircleMembershipRole | string | null | undefined,
): boolean {
  return isLiveCircleParticipantRole(role);
}

/**
 * Pure authorization rule used by the signal mutation. The sender identity is
 * always derived from the session; callers never submit a fromId.
 */
export function canSendSignal(input: {
  streamIsLive: boolean;
  hostId: number;
  senderId: number;
  recipientId: number;
  kind: SignalKind;
  recipientIsActiveViewer: boolean;
  senderIsActiveViewer: boolean;
  senderHasJoinedCurrentHostGeneration?: boolean;
}): boolean {
  if (!input.streamIsLive) return false;

  if (input.senderId === input.hostId) {
    return (
      input.recipientId !== input.hostId &&
      input.recipientIsActiveViewer &&
      (input.kind === "offer" || input.kind === "ice")
    );
  }

  return (
    input.senderIsActiveViewer &&
    input.senderHasJoinedCurrentHostGeneration !== false &&
    input.recipientId === input.hostId &&
    (input.kind === "answer" || input.kind === "ice")
  );
}

export type LiveSignalSession = {
  generation: number;
  cursor: number;
};

/** A replaced media lifecycle cannot read or write through its old generation. */
export function hasCurrentLiveSignalGeneration(
  presentedGeneration: number,
  currentGeneration: number | null,
): boolean {
  return (
    currentGeneration !== null && presentedGeneration === currentGeneration
  );
}

/** Defense in depth for the SQL generation/cursor predicates in signals. */
export function isLiveSignalVisibleToSession(
  signal: { id: number; toGeneration: number },
  session: LiveSignalSession,
): boolean {
  return (
    signal.id > session.cursor && signal.toGeneration === session.generation
  );
}

/** The generation-bound lifecycle a join transaction committed, before media credentials. */
export type LiveJoinGrant = Readonly<{
  streamId: number;
  hostId: number;
  generation: number;
  hostGeneration: number;
  signalCursor: number;
  userId: number;
}>;

export type LiveJoinSession = Readonly<{
  hostId: number;
  generation: number;
  hostGeneration: number;
  signalCursor: number;
  /** Server-selected media transport; the client never chooses. */
  transport: LiveMediaTransportKind;
  /** Short-lived P2P relay credentials (null for SFU and non-production STUN). */
  ice: Awaited<ReturnType<typeof issueTurnIceConfiguration>>;
  /** Short-lived, room-scoped LiveKit credentials (null for P2P). */
  sfu: LiveSfuCredentials | null;
}>;

/**
 * Media credentials are minted only after the join transaction committed the
 * caller's authorized generation, and outside it, so a provider request never
 * holds stream or circle row locks. Neither path exposes a server secret.
 */
export async function issueLiveJoinSession(
  grant: LiveJoinGrant,
  transport: LiveMediaTransport,
): Promise<LiveJoinSession> {
  const base = {
    hostId: grant.hostId,
    generation: grant.generation,
    hostGeneration: grant.hostGeneration,
    signalCursor: grant.signalCursor,
  };
  try {
    if (transport.kind === "sfu") {
      return {
        ...base,
        transport: "sfu",
        ice: null,
        sfu: await createLiveSfuCredentials({
          config: transport.livekit,
          streamId: grant.streamId,
          userId: grant.userId,
          hostId: grant.hostId,
          role: grant.userId === grant.hostId ? "host" : "viewer",
          generation: grant.generation,
        }),
      };
    }
    return {
      ...base,
      transport: "p2p",
      ice: await issueTurnIceConfiguration(grant.userId, transport.turn),
      sfu: null,
    };
  } catch (error) {
    if (
      error instanceof TurnConfigurationError ||
      error instanceof LiveKitConfigurationError
    ) {
      unavailable();
    }
    throw error;
  }
}

/** Relay-only refresh for a P2P session, with the same error mapping as join. */
export async function issueLiveRelayIceConfiguration(
  userId: number,
  turn: TurnConfiguration | null,
) {
  try {
    return await issueTurnIceConfiguration(userId, turn);
  } catch (error) {
    if (error instanceof TurnConfigurationError) unavailable();
    throw error;
  }
}

export function unavailable(): never {
  apiError("SERVICE_UNAVAILABLE", "Live streaming is temporarily unavailable.");
}

/**
 * Keep malformed or absent production relay settings scoped to live calls.
 * This preserves strict parser behavior without making feeds, auth, or DMs
 * fail while the live provider is unavailable.
 */
export function loadLiveTurnConfiguration(): TurnConfiguration | null {
  try {
    return loadTurnConfiguration();
  } catch (error) {
    if (error instanceof TurnConfigurationError) unavailable();
    throw error;
  }
}

/**
 * Selects the media transport for one live operation. Malformed provider
 * settings disable live calls only, like the relay loader above.
 */
export function loadLiveTransport(): LiveMediaTransport {
  try {
    return loadLiveMediaTransport();
  } catch (error) {
    if (
      error instanceof TurnConfigurationError ||
      error instanceof LiveKitConfigurationError
    ) {
      unavailable();
    }
    throw error;
  }
}

export function notFound(): never {
  apiError("NOT_FOUND", "Live stream not found.");
}

export function forbidden(
  message = "You are not allowed to access this live stream.",
): never {
  throw new TRPCError({ code: "FORBIDDEN", message });
}

export function signalPayloadIsValid(
  kind: SignalKind,
  payload: string,
): boolean {
  try {
    if (Buffer.byteLength(payload, "utf8") > MAX_SIGNAL_BYTES) return false;
    const value: unknown = JSON.parse(payload);
    if (!value || typeof value !== "object" || Array.isArray(value))
      return false;
    const signal = value as Record<string, unknown>;
    const liveOfferEpoch = signal.liveOfferEpoch;
    if (
      liveOfferEpoch !== undefined &&
      (typeof liveOfferEpoch !== "number" ||
        !Number.isInteger(liveOfferEpoch) ||
        liveOfferEpoch <= 0)
    ) {
      return false;
    }

    if (kind === "ice") {
      return (
        typeof signal.candidate === "string" &&
        signal.candidate.length > 0 &&
        Buffer.byteLength(signal.candidate, "utf8") <=
          MAX_ICE_CANDIDATE_BYTES &&
        (signal.sdpMid === null ||
          signal.sdpMid === undefined ||
          (typeof signal.sdpMid === "string" &&
            Buffer.byteLength(signal.sdpMid, "utf8") <=
              MAX_ICE_SDP_MID_BYTES)) &&
        (signal.sdpMLineIndex === null ||
          signal.sdpMLineIndex === undefined ||
          (typeof signal.sdpMLineIndex === "number" &&
            Number.isInteger(signal.sdpMLineIndex) &&
            signal.sdpMLineIndex >= 0))
      );
    }

    return (
      signal.type === kind &&
      typeof signal.sdp === "string" &&
      signal.sdp.length > 0 &&
      Buffer.byteLength(signal.sdp, "utf8") <= MAX_SIGNAL_BYTES
    );
  } catch {
    return false;
  }
}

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
  const [circle] = await tx
    .select({ privacy: circles.privacy, space: circles.space })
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
    forbidden("You do not have access to this circle live stream.");
  }
  return { privacy: circle.privacy, role };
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

export function isValidDate(value: Date | null | undefined): value is Date {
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

  await Promise.all(
    hostStreams
      .filter((stream) => !streamHasActiveHostLease(stream, nowMs))
      .map((stream) =>
        tx
          .update(streams)
          .set({ status: "ended", endedAt: now })
          .where(and(eq(streams.id, stream.id), eq(streams.status, "live"))),
      ),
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
  const [streamRows, participantRows, recentParticipantRows] =
    await Promise.all([
      tx
        .select({ total: count() })
        .from(liveChat)
        .where(eq(liveChat.streamId, input.streamId)),
      tx
        .select({ total: count() })
        .from(liveChat)
        .where(
          and(
            eq(liveChat.streamId, input.streamId),
            eq(liveChat.userId, input.participantId),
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
    apiError("TOO_MANY_REQUESTS", "Live chat is busy. Please wait and retry.");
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
