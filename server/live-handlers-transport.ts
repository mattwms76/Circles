import { TRPCError } from "@trpc/server";
import { and, count, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { liveSignals, liveViewers, streams } from "../drizzle/live-schema";
import { createHostGenerationRestartSignals } from "../shared/live-generation-restart";
import { MAX_LIVE_SIGNAL_BATCH, VIEWER_LEASE_MS } from "./live-limits";
import {
  liveJoinInput,
  liveLeaveInput,
  livePeerAuthorityInput,
  liveRelayInput,
  liveSignalInput,
  liveSignalsInput,
} from "./live-schemas";

import { assertUserVisibleToViewer } from "./age-space";
import { apiError, liveHostId } from "./api-error";
import {
  enqueueLiveCleanupInTransaction,
  enqueueLiveParticipantCleanupInTransaction,
  finalizeLiveCleanupPostCommit,
} from "./live-cleanup";
import {
  assertActiveParticipantInTransaction,
  assertCurrentLiveHostRole,
  assertLiveHostVisible,
  assertLiveSignalCapacityInTransaction,
  assertLockedLiveStreamCircle,
  canSendSignal,
  currentLivePeerAuthorityInTransaction,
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
  loadLiveTransport,
  lockLiveCircleAccess,
  lockLiveStream,
  notFound,
  purgeExpiredLiveSignalsInTransaction,
  purgeParticipantGenerationSignalsInTransaction,
  signalHighWaterMarkInTransaction,
  signalPayloadIsValid,
  streamHasActiveHostLease,
  streamIsReadyAndActive,
  type LiveContext,
  type LiveJoinGrant,
  type LiveSignalKind,
} from "./live-service";
import { isLiveAudienceAtCapacity } from "./live-transport";
import { assertPlatformFeature } from "./platform-settings";
import { requireDb } from "./require-db";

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
      if (transport.kind === "sfu") {
        await enqueueLiveCleanupInTransaction(tx, {
          streamId: stream.id,
          hostGeneration: priorGeneration,
          identity: null,
        });
        await enqueueLiveCleanupInTransaction(tx, {
          streamId: stream.id,
          identity: null,
        });
      }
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
        )
        .limit(5000);
      // P2P uses restart signals; SFU viewers discover the new room generation
      // from their current-generation heartbeat and rejoin once.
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
      if (transport.kind === "sfu")
        await enqueueLiveParticipantCleanupInTransaction(
          tx,
          {
            streamId: stream.id,
            userId: ctx.user.id,
            role: "viewer",
            generation: existingViewer.generation,
          },
          stream.hostGeneration,
        );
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

    await enqueueLiveParticipantCleanupInTransaction(
      tx,
      {
        streamId: stream.id,
        userId: ctx.user.id,
        role: "viewer",
        generation: input.generation,
      },
      stream.hostGeneration,
    );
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
  await finalizeLiveCleanupPostCommit(db, input.streamId);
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
