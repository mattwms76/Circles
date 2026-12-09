import {
  and,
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
import { activeHostLeases, liveViewers, streams } from "../drizzle/live-schema";
import { circles } from "../drizzle/schema";
import type { LiveStream } from "../shared/social";
import { HOST_LEASE_MS } from "./live-limits";
import {
  liveCreateInput,
  liveEndInput,
  liveHeartbeatInput,
  liveListInput,
} from "./live-schemas";

import {
  circleInViewerSpaceSql,
  notTakenDownSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";
import { touchCohostHeartbeat } from "./live-cohost-store";
import {
  LIVE_LIST_CONCURRENCY,
  loadLiveTransportOrNull,
  reconcileLiveKitAuthority,
} from "./live-handlers-shared";
import {
  assertCurrentLiveCircleActivity,
  assertCurrentLiveHostRole,
  assertLiveHostVisible,
  assertLockedLiveStreamCircle,
  currentLiveStreamOutput,
  endHostStreamAtomically,
  forbidden,
  getActiveViewerGenerationInTransaction,
  getStreamOrThrow,
  hasCurrentLiveSignalGeneration,
  liveAvailability,
  loadLiveTransport,
  lockActiveHostLease,
  lockLiveCircleAccess,
  lockLiveStream,
  notFound,
  reconcileActiveHostLease,
  renewHostLeaseAtomically,
  streamIsReadyAndActive,
  toLiveStream,
  type LiveContext,
} from "./live-service";
import { closeLiveKitRoom, shouldReconcileLiveKitRoom } from "./livekit-rooms";
import { assertPlatformFeature } from "./platform-settings";
import { markScheduledStreamStarted } from "./scheduled-streams";
import { requireDb } from "./require-db";
import {
  assertCircleCoverImageOwnership,
  claimMediaOwnership,
  escapeSearchLikePattern,
  getProfile,
} from "./social-service";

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
    assertCurrentLiveCircleActivity(circleAccess);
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
    await markScheduledStreamStarted(
      tx,
      ctx.user.id,
      circleId,
      created.id,
      now,
    );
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
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      stream.circleId,
    );
    assertCurrentLiveCircleActivity(circleAccess);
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
    if (
      (await touchCohostHeartbeat(
        tx,
        lockedStream.id,
        ctx.user.id,
        viewerGeneration,
        now,
      )) === "replaced"
    ) {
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
