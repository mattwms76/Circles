import {
  MAX_LIVE_SIGNAL_BATCH,
  VIEWER_LEASE_MS,
  HOST_LEASE_MS,
} from "./live-limits";
import {
  liveListInput,
  liveCreateInput,
  liveEndInput,
  liveHeartbeatInput,
  liveJoinInput,
  liveRelayInput,
  livePeerAuthorityInput,
  liveLeaveInput,
  liveSignalsInput,
  liveSignalInput,
  liveChatInput,
  liveSendChatInput,
  liveReactInput,
} from "./live-schemas";
import { TRPCError } from "@trpc/server";
import {
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import {
  activeHostLeases,
  liveChat,
  liveSignals,
  liveViewerMutes,
  liveViewers,
  streams,
} from "../drizzle/live-schema";
import { circles } from "../drizzle/schema";
import type { LiveStream } from "../shared/social";
import { createHostGenerationRestartSignals } from "../shared/live-generation-restart";
import { MAX_LIVE_CHAT_POLL_BATCH } from "../shared/live-chat-limits";

import { requireDb } from "./require-db";
import { assertPlatformFeature } from "./platform-settings";
import {
  isLiveAudienceAtCapacity,
  type LiveMediaTransport,
} from "./live-transport";
import {
  closeLiveKitRoom,
  reconcileLiveKitRoom,
  removeLiveKitParticipant,
  shouldReconcileLiveKitRoom,
} from "./livekit-rooms";
import {
  assertUserVisibleToViewer,
  circleInViewerSpaceSql,
  viewerCanSeeUserSql,
  notTakenDownSql,
} from "./age-space";
import {
  assertCircleCoverImageOwnership,
  claimMediaOwnership,
  getProfile,
  escapeSearchLikePattern,
} from "./social-service";
import { canModerateCircle } from "./social-core";
import {
  assertActiveParticipantInTransaction,
  assertCurrentLiveHostRole,
  assertLiveChatAdmissionInTransaction,
  assertLiveHostVisible,
  assertLiveSignalCapacityInTransaction,
  assertLockedLiveStreamCircle,
  canSendSignal,
  currentLivePeerAuthorityInTransaction,
  currentLiveStreamOutput,
  endHostStreamAtomically,
  forbidden,
  getActiveViewerGenerationInTransaction,
  getStreamOrThrow,
  hasActiveViewerLease,
  hasCurrentLiveSignalGeneration,
  hasDuplicateLiveIceInTransaction,
  insertSystemSignalInTransaction,
  isLiveSignalVisibleToSession,
  issueLiveJoinSession,
  issueLiveRelayIceConfiguration,
  liveAvailability,
  loadLiveTransport,
  lockActiveHostLease,
  lockLiveCircleAccess,
  lockLiveStream,
  notFound,
  purgeExpiredLiveSignalsInTransaction,
  purgeParticipantGenerationSignalsInTransaction,
  reconcileActiveHostLease,
  renewHostLeaseAtomically,
  signalHighWaterMarkInTransaction,
  signalPayloadIsValid,
  streamHasActiveHostLease,
  streamIsReadyAndActive,
  toLiveStream,
  type LiveContext,
  type LiveJoinGrant,
  type LiveSignalKind,
} from "./live-service";
import { apiError, liveHostId } from "./api-error";

const LIVE_LIST_CONCURRENCY = 4;

/** Best-effort post-commit work must never turn a committed write into an error. */
function loadLiveTransportOrNull(): LiveMediaTransport | null {
  try {
    return loadLiveTransport();
  } catch {
    return null;
  }
}

async function reconcileLiveKitAuthority(
  db: Awaited<ReturnType<typeof requireDb>>,
  transport: Extract<LiveMediaTransport, { kind: "sfu" }>,
  hostId: number,
  accessibleStream: Awaited<ReturnType<typeof getStreamOrThrow>>,
): Promise<void> {
  let authority: Parameters<typeof reconcileLiveKitRoom>[2] | null = null;
  try {
    authority = await db.transaction(async (tx) => {
      const circleAccess = await lockLiveCircleAccess(
        tx,
        hostId,
        accessibleStream.circleId,
      );
      const stream = await lockLiveStream(tx, accessibleStream.id);
      assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
      if (stream.hostId !== hostId || !streamIsReadyAndActive(stream)) {
        return null;
      }
      const viewers = await currentLivePeerAuthorityInTransaction(
        tx,
        stream,
        circleAccess,
        Date.now(),
        transport.viewerLimit,
      );
      return {
        hostId,
        hostGeneration: stream.hostGeneration,
        viewers: new Map(
          viewers.map((viewer) => [viewer.userId, viewer.generation]),
        ),
      };
    });
  } catch {
    return;
  }
  if (authority) {
    await reconcileLiveKitRoom(
      transport.livekit,
      accessibleStream.id,
      authority,
    );
  }
}

export async function handleLiveList(
  ctx: LiveContext,
  input: z.infer<typeof liveListInput>,
): Promise<LiveStream[]> {
  const viewerId = ctx.user.id;
  if (input?.viewerScope !== undefined && input.viewerScope !== viewerId) {
    apiError(
      viewerId === null ? "UNAUTHORIZED" : "FORBIDDEN",
      "You are not allowed to access live streams.",
    );
  }

  const db = await requireDb();
  await assertPlatformFeature(db, "liveStreamingEnabled");

  const search = input?.search;
  const now = Date.now();
  const readyOnly = input?.readyOnly === true;
  const conditions = [
    eq(streams.status, "live"),
    // Only hosts in the viewer's own age space, and only circles in that space.
    viewerCanSeeUserSql(viewerId, streams.hostId),
    notTakenDownSql("live_stream", streams.id),
    sql`(${streams.circleId} is null or exists (
          select 1 from ${circles}
          where ${circles.id} = ${streams.circleId}
            and ${circleInViewerSpaceSql(viewerId, circles.space)}
        ))`,
  ];
  if (search)
    conditions.push(
      ilike(streams.title, `%${escapeSearchLikePattern(search)}%`),
    );
  if (readyOnly) {
    // Keep the ready-avatar source bounded in SQL before its fixed list cap.
    conditions.push(
      isNotNull(streams.readyAt),
      gt(streams.lastHeartbeatAt, new Date(now - HOST_LEASE_MS)),
    );
  }
  if (input?.hostIds) {
    conditions.push(inArray(streams.hostId, input.hostIds));
  }
  const rows = await db
    .select()
    .from(streams)
    .where(conditions.length === 1 ? conditions[0] : and(...conditions))
    .orderBy(desc(streams.createdAt))
    .limit(100);

  const eligible: typeof rows = [];
  const readyHostIds = new Set<number>();
  for (const stream of rows) {
    // History whose host account was deleted is not listed.
    if (stream.hostId === null) continue;
    const availability = liveAvailability(stream, now);
    // A host retains visibility of its own preparing session in the legacy
    // list so its live screen can mount media. Ready-only discovery never
    // makes that exception, including for the current host.
    if (
      readyOnly
        ? !availability.liveReady
        : stream.hostId !== viewerId && !availability.liveReady
    ) {
      continue;
    }
    // Existing data can contain historical duplicate host sessions. The
    // newest eligible ready-only row wins, rather than falling through to
    // an older session if its circle is not readable by this viewer.
    if (readyOnly) {
      if (readyHostIds.has(stream.hostId)) continue;
      readyHostIds.add(stream.hostId);
    }
    eligible.push(stream);
  }

  // Each circle stream needs its own access transaction. Run them in small
  // bounded batches (order preserved) instead of one round trip at a time,
  // without letting a 100-row list monopolise the connection pool.
  const visible: LiveStream[] = [];
  for (let start = 0; start < eligible.length; start += LIVE_LIST_CONCURRENCY) {
    const outputs = await Promise.all(
      eligible
        .slice(start, start + LIVE_LIST_CONCURRENCY)
        .map((stream) =>
          currentLiveStreamOutput(db, stream, viewerId, readyOnly, now),
        ),
    );
    for (const output of outputs) if (output) visible.push(output);
  }
  return visible;
}

export async function handleLiveCreate(
  ctx: LiveContext,
  input: z.infer<typeof liveCreateInput>,
): Promise<LiveStream> {
  const db = await requireDb();
  // Read the authoritative feature flag before TURN acquisition or any
  // stream/lease lifecycle work. In inactive mode this is a no-op.
  await assertPlatformFeature(db, "liveStreamingEnabled");
  // Production must not create a stream that would later fall back to a
  // public STUN-only transport (or a half-configured SFU). Do this before any
  // stream/lease write.
  loadLiveTransport();
  const circleId = input.circleId ?? null;

  const now = new Date();
  const stream = await db.transaction(async (tx) => {
    // Serialize admission with the lifecycle transaction. The settings
    // reader runs before this path locks the host lease or any stream row.
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(tx, ctx.user.id, circleId);
    assertCurrentLiveHostRole(circleAccess);
    // Live cards render this value to other viewers. Reuse the circle-cover policy so only a
    // canonical upload owned by this host or an explicit trusted starter image can persist.
    const thumbnailUpload = await assertCircleCoverImageOwnership(
      tx,
      ctx.user.id,
      input.thumbnail,
    );
    const lease = await lockActiveHostLease(tx, ctx.user.id);
    const active = await reconcileActiveHostLease(tx, lease, ctx.user.id, now);
    if (active) return null;

    const [created] = await tx
      .insert(streams)
      .values({
        hostId: ctx.user.id,
        title: input.title,
        circleId,
        thumbnail: input.thumbnail ?? "",
        // The initial lease gives camera startup time without publishing a fake
        // broadcast. The client makes it ready only after capture succeeds.
        lastHeartbeatAt: now,
        readyAt: null,
      })
      .returning();
    if (!created) throw new Error("Created live stream was not returned.");
    if (thumbnailUpload) await claimMediaOwnership(tx, thumbnailUpload);
    await tx
      .update(activeHostLeases)
      .set({ streamId: created.id, lastHeartbeatAt: now })
      .where(eq(activeHostLeases.hostId, ctx.user.id));
    return created;
  });

  if (!stream) {
    apiError(
      "CONFLICT",
      "End your current live stream before starting another one.",
    );
  }
  // Profile creation belongs to the authenticated host action, never a public formatter.
  await getProfile(ctx.user.id);
  return toLiveStream(db, stream);
}

export async function handleLiveEnd(
  ctx: LiveContext,
  input: z.infer<typeof liveEndInput>,
) {
  const db = await requireDb();
  const stream = await getStreamOrThrow(input.streamId);
  await endHostStreamAtomically(
    db,
    ctx.user.id,
    input.streamId,
    stream.circleId,
    input.generation,
  );
  // Post-commit and best-effort: the database end is authoritative, and every
  // remaining viewer also learns it from its next heartbeat.
  const transport = loadLiveTransportOrNull();
  if (transport?.kind === "sfu") {
    await closeLiveKitRoom(transport.livekit, stream.id);
  }
  return { success: true } as const;
}

export async function handleLiveHeartbeat(
  ctx: LiveContext,
  input: z.infer<typeof liveHeartbeatInput>,
) {
  const db = await requireDb();
  await assertPlatformFeature(db, "liveStreamingEnabled");
  const stream = await getStreamOrThrow(input.streamId);
  const now = new Date();

  if (stream.hostId === ctx.user.id) {
    // An expired lease cannot be revived: create() will release it and lets
    // the host make a fresh session instead of resurrecting stale metadata.
    await renewHostLeaseAtomically(
      db,
      ctx.user.id,
      stream.id,
      stream.circleId,
      input.ready,
      input.setup,
      input.generation,
    );
    const transport = loadLiveTransportOrNull();
    if (
      transport?.kind === "sfu" &&
      input.setup !== true &&
      shouldReconcileLiveKitRoom(stream.id, now.getTime())
    ) {
      // The SFU cannot see Circles' authorization. The live host's heartbeat
      // (already throttled per process) drives a bounded, post-commit sweep
      // that disconnects revoked, blocked, expired or replaced sessions.
      await reconcileLiveKitAuthority(db, transport, ctx.user.id, stream);
    }
    return { success: true } as const;
  }

  if (input.ready !== undefined) {
    apiError("BAD_REQUEST", "Only the host can mark a live stream ready.");
  }
  const viewerGeneration = input.generation;
  await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    await lockLiveCircleAccess(tx, ctx.user.id, stream.circleId);
    const lockedStream = await lockLiveStream(tx, stream.id);
    assertLockedLiveStreamCircle(lockedStream, stream.circleId);
    // A viewer who can no longer see the host (block, suspension, space change) loses the lease.
    await assertLiveHostVisible(tx, ctx.user.id, lockedStream);
    if (!streamIsReadyAndActive(lockedStream, now.getTime())) notFound();
    const currentGeneration = await getActiveViewerGenerationInTransaction(
      tx,
      lockedStream.id,
      ctx.user.id,
      now.getTime(),
    );
    if (!hasCurrentLiveSignalGeneration(viewerGeneration, currentGeneration)) {
      forbidden("This live media session has been replaced.");
    }
    const [renewed] = await tx
      .update(liveViewers)
      .set({ lastSeenAt: now })
      .where(
        and(
          eq(liveViewers.streamId, lockedStream.id),
          eq(liveViewers.userId, ctx.user.id),
          eq(liveViewers.generation, viewerGeneration),
          isNull(liveViewers.leftAt),
        ),
      )
      .returning({ generation: liveViewers.generation });
    if (!renewed) {
      forbidden("This live media session has been replaced.");
    }
  });
  return { success: true } as const;
}

export async function handleLiveJoin(
  ctx: LiveContext,
  input: z.infer<typeof liveJoinInput>,
) {
  // Validate media transport availability before this path can replace
  // host/viewer generations or insert a membership-presence row.
  const transport = loadLiveTransport();
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);
  const now = new Date();

  const grant: LiveJoinGrant = await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    // Both host restarts and viewer joins take this same stream-row lock. A
    // joining viewer therefore either appears in the restart snapshot or
    // targets the newer host generation; it can never fall between them.
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(circleAccess);
    }
    if (!streamHasActiveHostLease(stream, now.getTime())) notFound();
    await purgeExpiredLiveSignalsInTransaction(tx, stream.id, now);

    // The host does not inflate viewer counts, but a reload is a fresh media
    // lifecycle. The locked stream serializes each increment and snapshot.
    if (stream.hostId === ctx.user.id) {
      const signalCursor = await signalHighWaterMarkInTransaction(
        tx,
        stream.id,
      );
      const priorGeneration = stream.hostGeneration;
      const generation = priorGeneration + 1;
      await tx
        .update(streams)
        .set({ hostGeneration: generation })
        .where(
          and(
            eq(streams.id, stream.id),
            eq(streams.status, "live"),
            eq(streams.hostGeneration, priorGeneration),
          ),
        );
      await purgeParticipantGenerationSignalsInTransaction(tx, {
        streamId: stream.id,
        participantId: stream.hostId,
        generation: priorGeneration,
      });
      const activeViewers = await tx
        .select({
          userId: liveViewers.userId,
          generation: liveViewers.generation,
        })
        .from(liveViewers)
        .where(
          and(
            eq(liveViewers.streamId, stream.id),
            isNull(liveViewers.leftAt),
            gt(
              liveViewers.lastSeenAt,
              new Date(now.getTime() - VIEWER_LEASE_MS),
            ),
          ),
        );
      // SFU viewers stay subscribed to the room and pick up the new host
      // track; only P2P viewers need a server-issued restart signal.
      const restartSignals =
        transport.kind === "p2p"
          ? createHostGenerationRestartSignals({
              streamId: stream.id,
              hostId: stream.hostId,
              hostGeneration: generation,
              viewers: activeViewers,
            })
          : [];
      if (restartSignals.length > 0) {
        await tx.insert(liveSignals).values(restartSignals);
      }
      return {
        streamId: stream.id,
        hostId: stream.hostId,
        generation,
        hostGeneration: generation,
        signalCursor,
        userId: ctx.user.id,
      };
    }
    if (stream.readyAt === null) notFound();

    const [existingViewer] = await tx
      .select({
        generation: liveViewers.generation,
        lastSeenAt: liveViewers.lastSeenAt,
        leftAt: liveViewers.leftAt,
      })
      .from(liveViewers)
      .where(
        and(
          eq(liveViewers.streamId, stream.id),
          eq(liveViewers.userId, ctx.user.id),
        ),
      )
      .for("update")
      .limit(1);
    const isAlreadyActive =
      existingViewer !== undefined &&
      hasActiveViewerLease(existingViewer, now.getTime());
    if (!isAlreadyActive) {
      const cutoff = new Date(now.getTime() - VIEWER_LEASE_MS);
      const [activeViewerTotal] = await tx
        .select({ total: count() })
        .from(liveViewers)
        .where(
          and(
            eq(liveViewers.streamId, stream.id),
            isNull(liveViewers.leftAt),
            gt(liveViewers.lastSeenAt, cutoff),
          ),
        );
      if (
        isLiveAudienceAtCapacity(
          Number(activeViewerTotal?.total ?? 0),
          transport,
        )
      ) {
        apiError(
          "CONFLICT",
          transport.kind === "sfu"
            ? "This live moment is full. Please try again later."
            : "This live moment has reached its small direct audience limit. Please try again later.",
        );
      }
    }
    const generation = (existingViewer?.generation ?? 0) + 1;
    await tx
      .insert(liveViewers)
      .values({
        streamId: stream.id,
        userId: ctx.user.id,
        joinedAt: now,
        lastSeenAt: now,
        generation,
        leftAt: null,
      })
      .onConflictDoUpdate({
        target: [liveViewers.streamId, liveViewers.userId],
        set: { joinedAt: now, lastSeenAt: now, generation, leftAt: null },
      });
    if (existingViewer) {
      await purgeParticipantGenerationSignalsInTransaction(tx, {
        streamId: stream.id,
        participantId: ctx.user.id,
        generation: existingViewer.generation,
      });
    }
    const signalCursor = await signalHighWaterMarkInTransaction(tx, stream.id);
    if (transport.kind === "p2p") {
      // SFU hosts never poll P2P signals; the room subscription replaces the
      // join offer handshake.
      await insertSystemSignalInTransaction(tx, {
        streamId: stream.id,
        fromId: ctx.user.id,
        toId: liveHostId(stream),
        kind: "join",
        fromGeneration: generation,
        toGeneration: stream.hostGeneration,
      });
    }
    return {
      streamId: stream.id,
      hostId: liveHostId(stream),
      generation,
      hostGeneration: stream.hostGeneration,
      signalCursor,
      userId: ctx.user.id,
    };
  });
  return issueLiveJoinSession(grant, transport);
}

export async function handleLiveRelay(
  ctx: LiveContext,
  input: z.infer<typeof liveRelayInput>,
) {
  const transport = loadLiveTransport();
  if (transport.kind !== "p2p") {
    apiError("CONFLICT", "This live moment does not use direct media relays.");
  }
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);
  await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(circleAccess);
    }
    const currentGeneration = await assertActiveParticipantInTransaction(
      tx,
      stream,
      ctx.user.id,
    );
    if (!hasCurrentLiveSignalGeneration(input.generation, currentGeneration)) {
      forbidden("This live media session has been replaced.");
    }

    // A viewer cannot refresh credentials for a generation which has not
    // joined the currently active host lifecycle, matching signal()'s
    // restart guard without writing a new join row or bumping generations.
    if (ctx.user.id !== stream.hostId) {
      const joinedCurrentHostGeneration = !!(
        await tx
          .select({ id: liveSignals.id })
          .from(liveSignals)
          .where(
            and(
              eq(liveSignals.streamId, stream.id),
              eq(liveSignals.fromId, ctx.user.id),
              eq(liveSignals.toId, liveHostId(stream)),
              eq(liveSignals.kind, "join"),
              eq(liveSignals.fromGeneration, currentGeneration),
              eq(liveSignals.toGeneration, stream.hostGeneration),
            ),
          )
          .limit(1)
      )[0];
      if (!joinedCurrentHostGeneration) {
        apiError(
          "CONFLICT",
          "The host media session restarted; waiting to rejoin.",
        );
      }
    }
  });
  // Minted after commit, outside row locks, because a managed relay may need a
  // provider round trip.
  return {
    ice: await issueLiveRelayIceConfiguration(ctx.user.id, transport.turn),
  };
}

export async function handleLivePeerAuthority(
  ctx: LiveContext,
  input: z.infer<typeof livePeerAuthorityInput>,
) {
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);

  return db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId !== ctx.user.id) {
      forbidden("Only the host can reconcile live media peers.");
    }
    assertCurrentLiveHostRole(circleAccess);
    if (!streamIsReadyAndActive(stream)) notFound();
    if (
      !hasCurrentLiveSignalGeneration(input.generation, stream.hostGeneration)
    ) {
      forbidden("This live media session has been replaced.");
    }

    return {
      viewers: await currentLivePeerAuthorityInTransaction(
        tx,
        stream,
        circleAccess,
        Date.now(),
      ),
    };
  });
}

export async function handleLiveLeave(
  ctx: LiveContext,
  input: z.infer<typeof liveLeaveInput>,
) {
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);

  await db.transaction(async (tx) => {
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.status !== "live") notFound();
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(circleAccess);
      forbidden("The host must end the live stream instead of leaving it.");
    }
    const [viewer] = await tx
      .select({
        generation: liveViewers.generation,
        lastSeenAt: liveViewers.lastSeenAt,
      })
      .from(liveViewers)
      .where(
        and(
          eq(liveViewers.streamId, stream.id),
          eq(liveViewers.userId, ctx.user.id),
          isNull(liveViewers.leftAt),
        ),
      )
      .for("update")
      .limit(1);
    if (!viewer) {
      forbidden("You have not joined this live stream.");
    }
    if (!hasCurrentLiveSignalGeneration(input.generation, viewer.generation)) {
      forbidden("This live media session has been replaced.");
    }

    const leftAt = new Date();
    const [left] = await tx
      .update(liveViewers)
      .set({ leftAt })
      .where(
        and(
          eq(liveViewers.streamId, stream.id),
          eq(liveViewers.userId, ctx.user.id),
          eq(liveViewers.generation, input.generation),
          isNull(liveViewers.leftAt),
        ),
      )
      .returning({ generation: liveViewers.generation });
    if (!left) {
      forbidden("This live media session has been replaced.");
    }

    // Signals and the leave notification are coupled to the successful CAS,
    // never merely to a stale pre-update viewer read. Hosts reconcile current
    // peer authority before polling, so only the newest leave wakeup is
    // needed: coalesce disposable leaves, never another viewer's join marker.
    await purgeParticipantGenerationSignalsInTransaction(tx, {
      streamId: stream.id,
      participantId: ctx.user.id,
      generation: input.generation,
      coalesceLeaveNotifications: true,
    });
    if (
      hasActiveViewerLease(
        { leftAt: null, lastSeenAt: viewer.lastSeenAt },
        leftAt.getTime(),
      )
    ) {
      await insertSystemSignalInTransaction(tx, {
        streamId: stream.id,
        fromId: ctx.user.id,
        toId: liveHostId(stream),
        kind: "leave",
        fromGeneration: input.generation,
        toGeneration: stream.hostGeneration,
      });
    }
  });
  const transport = loadLiveTransportOrNull();
  if (transport?.kind === "sfu") {
    // The successful generation CAS above proves this exact session left; a
    // newer generation cannot exist yet without a later join for this user.
    await removeLiveKitParticipant(
      transport.livekit,
      input.streamId,
      ctx.user.id,
    );
  }
  return { success: true } as const;
}

export async function handleLiveSignals(
  ctx: LiveContext,
  input: z.infer<typeof liveSignalsInput>,
) {
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);
  return db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(circleAccess);
    }
    const now = new Date();
    await purgeExpiredLiveSignalsInTransaction(tx, stream.id, now);
    const currentGeneration = await assertActiveParticipantInTransaction(
      tx,
      stream,
      ctx.user.id,
    );
    if (!hasCurrentLiveSignalGeneration(input.generation, currentGeneration)) {
      forbidden("This live media session has been replaced.");
    }

    const conditions = [
      eq(liveSignals.streamId, stream.id),
      eq(liveSignals.toId, ctx.user.id),
      eq(liveSignals.toGeneration, currentGeneration),
    ];
    if (input.afterId !== undefined)
      conditions.push(gt(liveSignals.id, input.afterId));
    const rows = await tx
      .select({
        id: liveSignals.id,
        fromId: liveSignals.fromId,
        toId: liveSignals.toId,
        kind: liveSignals.kind,
        fromGeneration: liveSignals.fromGeneration,
        toGeneration: liveSignals.toGeneration,
        payload: liveSignals.payload,
      })
      .from(liveSignals)
      .where(and(...conditions))
      .orderBy(liveSignals.id)
      .limit(MAX_LIVE_SIGNAL_BATCH);

    return rows
      .filter((row) =>
        isLiveSignalVisibleToSession(row, {
          generation: currentGeneration,
          cursor: input.afterId ?? 0,
        }),
      )
      .map((row) => ({
        id: row.id,
        fromId: row.fromId,
        toId: row.toId,
        kind: row.kind as LiveSignalKind,
        fromGeneration: row.fromGeneration,
        payload: row.payload,
      }));
  });
}

export async function handleLiveSignal(
  ctx: LiveContext,
  input: z.infer<typeof liveSignalInput>,
) {
  const db = await requireDb();
  if (!signalPayloadIsValid(input.kind, input.payload)) {
    apiError("BAD_REQUEST", "Invalid WebRTC signal payload.");
  }

  const accessibleStream = await getStreamOrThrow(input.streamId);

  await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const senderCircleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const recipientCircleAccess =
      input.toId === ctx.user.id
        ? senderCircleAccess
        : await lockLiveCircleAccess(tx, input.toId, accessibleStream.circleId);
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(senderCircleAccess);
    }
    if (stream.hostId === input.toId) {
      assertCurrentLiveHostRole(recipientCircleAccess);
    }
    if (input.toId !== ctx.user.id) {
      await assertUserVisibleToViewer(
        tx,
        ctx.user.id,
        input.toId,
        "Live stream not found.",
      );
    }
    if (!streamIsReadyAndActive(stream)) notFound();
    const now = new Date();
    await purgeExpiredLiveSignalsInTransaction(tx, stream.id, now);
    const [senderGeneration, recipientGeneration] = await Promise.all([
      ctx.user.id === stream.hostId
        ? Promise.resolve(stream.hostGeneration)
        : getActiveViewerGenerationInTransaction(tx, stream.id, ctx.user.id),
      input.toId === stream.hostId
        ? Promise.resolve(stream.hostGeneration)
        : getActiveViewerGenerationInTransaction(tx, stream.id, input.toId),
    ]);
    if (
      senderGeneration === null ||
      !hasCurrentLiveSignalGeneration(input.generation, senderGeneration)
    ) {
      forbidden("This live media session has been replaced.");
    }
    if (recipientGeneration === null) {
      forbidden("This WebRTC signal is not allowed for these participants.");
    }
    const senderHasJoinedCurrentHostGeneration =
      ctx.user.id === stream.hostId ||
      !!(
        await tx
          .select({ id: liveSignals.id })
          .from(liveSignals)
          .where(
            and(
              eq(liveSignals.streamId, stream.id),
              eq(liveSignals.fromId, ctx.user.id),
              eq(liveSignals.toId, liveHostId(stream)),
              eq(liveSignals.kind, "join"),
              eq(liveSignals.fromGeneration, senderGeneration),
              eq(liveSignals.toGeneration, stream.hostGeneration),
            ),
          )
          .limit(1)
      )[0];
    if (!senderHasJoinedCurrentHostGeneration) {
      throw new TRPCError({
        // A stale peer can emit ICE while the viewer is waiting to consume the
        // restart signal. This is intentionally non-terminal: the pending
        // server-issued reset lets that still-authorized viewer rejoin.
        code: "CONFLICT",
        message: "The host media session restarted; waiting to rejoin.",
      });
    }
    if (
      !canSendSignal({
        streamIsLive: streamIsReadyAndActive(stream),
        hostId: liveHostId(stream),
        senderId: ctx.user.id,
        recipientId: input.toId,
        kind: input.kind,
        recipientIsActiveViewer:
          input.toId !== stream.hostId && recipientGeneration !== null,
        senderIsActiveViewer:
          ctx.user.id !== stream.hostId && senderGeneration !== null,
        senderHasJoinedCurrentHostGeneration,
      })
    ) {
      forbidden("This WebRTC signal is not allowed for these participants.");
    }

    if (
      input.kind === "ice" &&
      (await hasDuplicateLiveIceInTransaction(tx, {
        streamId: stream.id,
        fromId: ctx.user.id,
        toId: input.toId,
        fromGeneration: senderGeneration,
        toGeneration: recipientGeneration,
        payload: input.payload,
      }))
    ) {
      // ICE retransmission is normal; keeping one durable copy avoids
      // inflating both the recipient queue and the quota counters.
      return;
    }
    await assertLiveSignalCapacityInTransaction(tx, {
      streamId: stream.id,
      participantId: ctx.user.id,
      now,
    });

    await tx.insert(liveSignals).values({
      streamId: stream.id,
      fromId: ctx.user.id,
      toId: input.toId,
      kind: input.kind,
      fromGeneration: senderGeneration,
      toGeneration: recipientGeneration,
      payload: input.payload,
    });
  });
  return { success: true } as const;
}

export async function handleLiveChat(
  ctx: LiveContext,
  input: z.infer<typeof liveChatInput>,
) {
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);
  return db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(circleAccess);
    }
    await assertActiveParticipantInTransaction(tx, stream, ctx.user.id);
    const rows = await tx
      .select({
        id: liveChat.id,
        userId: liveChat.userId,
        userName: liveChat.userName,
        avatar: liveChat.avatar,
        text: liveChat.text,
        createdAt: liveChat.createdAt,
      })
      .from(liveChat)
      .where(
        and(
          eq(liveChat.streamId, stream.id),
          // Blocked and suspended people's chat lines are hidden from this viewer.
          viewerCanSeeUserSql(ctx.user.id, liveChat.userId),
        ),
      )
      .orderBy(desc(liveChat.createdAt), desc(liveChat.id))
      .limit(MAX_LIVE_CHAT_POLL_BATCH);

    // Only the host learns who is muted; viewers never see another viewer's mute state.
    const isHost = stream.hostId === ctx.user.id;
    const mutedIds = isHost
      ? new Set(
          (
            await tx
              .select({ userId: liveViewerMutes.userId })
              .from(liveViewerMutes)
              .where(eq(liveViewerMutes.streamId, stream.id))
          ).map((mute) => mute.userId),
        )
      : null;

    return rows.reverse().map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      ...(mutedIds ? { muted: mutedIds.has(row.userId) } : {}),
    }));
  });
}

export async function handleLiveSendChat(
  ctx: LiveContext,
  input: z.infer<typeof liveSendChatInput>,
) {
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);
  const profile = await getProfile(ctx.user.id);
  await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(circleAccess);
    }
    await assertActiveParticipantInTransaction(tx, stream, ctx.user.id);
    if (stream.hostId !== ctx.user.id) {
      const [muted] = await tx
        .select({ id: liveViewerMutes.id })
        .from(liveViewerMutes)
        .where(
          and(
            eq(liveViewerMutes.streamId, stream.id),
            eq(liveViewerMutes.userId, ctx.user.id),
          ),
        )
        .limit(1);
      if (muted) forbidden("The host has muted you in this stream.");
    }
    await assertLiveChatAdmissionInTransaction(tx, {
      streamId: stream.id,
      participantId: ctx.user.id,
      kind: "chat",
      now: new Date(),
    });
    await tx.insert(liveChat).values({
      streamId: stream.id,
      userId: ctx.user.id,
      userName: profile.name || profile.handle,
      avatar: profile.avatar,
      text: input.text,
    });
  });
  return { success: true } as const;
}

export async function handleLiveReact(
  ctx: LiveContext,
  input: z.infer<typeof liveReactInput>,
) {
  const db = await requireDb();
  const accessibleStream = await getStreamOrThrow(input.streamId);
  const profile = await getProfile(ctx.user.id);
  await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "liveStreamingEnabled");
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessibleStream.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
    await assertLiveHostVisible(tx, ctx.user.id, stream);
    if (stream.hostId === ctx.user.id) {
      assertCurrentLiveHostRole(circleAccess);
    }
    await assertActiveParticipantInTransaction(tx, stream, ctx.user.id);
    await assertLiveChatAdmissionInTransaction(tx, {
      streamId: stream.id,
      participantId: ctx.user.id,
      kind: "reaction",
      now: new Date(),
    });
    await tx.insert(liveChat).values({
      streamId: stream.id,
      userId: ctx.user.id,
      userName: profile.name || profile.handle,
      avatar: profile.avatar,
      text: "❤",
    });
  });
  return { success: true } as const;
}

/**
 * Removes one live chat line. Live chat was insert-only: a host could not take down abuse in their
 * own broadcast, and there was no report path either. The host, or a circle owner or moderator,
 * may remove a line; the row is deleted rather than flagged so the text stops being served.
 *
 * Authorization mirrors hosting: the caller must hold host authority on this stream, or moderate
 * the circle the stream belongs to.
 */
/**
 * Host-only: stop one viewer sending chat on this stream. The viewer stays in the stream; only
 * their chat is blocked, and the check is enforced at send time. Circle moderators cannot mute:
 * muting is a host decision about their own broadcast.
 */
export async function handleLiveMuteViewer(
  ctx: LiveContext,
  input: { streamId: number; userId: number },
) {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const stream = await lockLiveStream(tx, input.streamId);
    if (stream.hostId !== ctx.user.id) {
      forbidden("Only the host can mute a viewer on their stream.");
    }
    if (input.userId === ctx.user.id) {
      apiError("BAD_REQUEST", "You cannot mute yourself.");
    }
    await tx
      .insert(liveViewerMutes)
      .values({
        streamId: input.streamId,
        userId: input.userId,
        mutedBy: ctx.user.id,
      })
      .onConflictDoNothing({
        target: [liveViewerMutes.streamId, liveViewerMutes.userId],
      });
  });
  return { success: true } as const;
}

/** Host-only: lift a mute, so the viewer can chat again on this stream. */
export async function handleLiveUnmuteViewer(
  ctx: LiveContext,
  input: { streamId: number; userId: number },
) {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const stream = await lockLiveStream(tx, input.streamId);
    if (stream.hostId !== ctx.user.id) {
      forbidden("Only the host can unmute a viewer on their stream.");
    }
    await tx
      .delete(liveViewerMutes)
      .where(
        and(
          eq(liveViewerMutes.streamId, input.streamId),
          eq(liveViewerMutes.userId, input.userId),
        ),
      );
  });
  return { success: true } as const;
}

export async function handleLiveRemoveChat(
  ctx: LiveContext,
  input: { streamId: number; chatId: number },
) {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    // Lock order matches every other live transaction: circle first, then stream
    // (see lockLiveCircleAccess). Taking the stream lock first could deadlock against
    // a concurrent join, heartbeat or chat on the same circle stream. The unlocked read
    // only finds the circle; the locked stream row is rechecked against it below.
    const [target] = await tx
      .select({ circleId: streams.circleId })
      .from(streams)
      .where(eq(streams.id, input.streamId))
      .limit(1);
    if (!target) notFound();
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      target.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, target.circleId);
    const isHost = stream.hostId === ctx.user.id;
    const moderates = canModerateCircle(circleAccess?.role ?? null);
    if (!isHost && !moderates) {
      forbidden("Only the host or a circle moderator can remove live chat.");
    }
    const removed = await tx
      .delete(liveChat)
      .where(
        and(
          eq(liveChat.id, input.chatId),
          eq(liveChat.streamId, input.streamId),
        ),
      )
      .returning({ id: liveChat.id });
    if (!removed[0]) notFound();
  });
  return { success: true } as const;
}
