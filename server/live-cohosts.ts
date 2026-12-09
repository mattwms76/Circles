/**
 * Co-host invites and stage membership. The primary host remains streams.hostId.
 * Co-hosts receive the host's live moderation (mute, unmute, remove chat) and
 * cannot end the broadcast, invite, or mute another publisher.
 */
import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  activeHostLeases,
  liveCoHosts,
  liveViewerMutes,
  streams,
} from "../drizzle/live-schema";
import { memberships, profiles } from "../drizzle/schema";
import { assertUserVisibleToViewer, viewerCanSeeUserSql } from "./age-space";
import { apiError } from "./api-error";
import { pgErrorCode } from "./db-errors";
import {
  LIVE_COHOST_CAP,
  LIVE_COHOST_OPEN_STATUSES,
  activePublisherRole,
  liveCohostsReady,
  releaseOneCohost,
} from "./live-cohost-store";
import {
  assertCurrentLiveHostRole,
  assertLockedLiveStreamCircle,
  forbidden,
  getStreamOrThrow,
  lockActiveHostLease,
  lockLiveCircleAccess,
  lockLiveStream,
  notFound,
  type LiveContext,
} from "./live-service";
import { loadLiveMediaTransport } from "./live-transport";
import { removeLiveKitParticipant } from "./livekit-rooms";
import { consumeRateLimit } from "./rate-limit";
import { requireDb } from "./require-db";
import { isApprovedCircleRole, membershipRoleWithDb } from "./social-core";

const P2P_COHOST_MESSAGE = "Co-hosts are available when Live is on LiveKit.";
const SCHEMA_MESSAGE =
  "Co-hosts are not available until the database update is applied.";

export type LiveCohostPerson = {
  userId: number;
  name: string;
  handle: string;
  avatar: string;
  status: string;
  invitedBy: number;
  invitedByName: string;
  joinedAt: string | null;
  leftAt: string | null;
};

async function requireCohostSchema(
  db: Awaited<ReturnType<typeof requireDb>>,
): Promise<void> {
  if (!(await liveCohostsReady(db))) {
    apiError("PRECONDITION_FAILED", SCHEMA_MESSAGE);
  }
}

function requireSfuTransport(): void {
  let kind: "sfu" | "p2p";
  try {
    kind = loadLiveMediaTransport().kind;
  } catch {
    apiError("PRECONDITION_FAILED", P2P_COHOST_MESSAGE);
  }
  if (kind !== "sfu") apiError("PRECONDITION_FAILED", P2P_COHOST_MESSAGE);
}

function raiseCohostWriteError(error: unknown): never {
  const code = pgErrorCode(error);
  const message = error instanceof Error ? error.message : "";
  if (code === "23514" && message.includes("LIVE_COHOST_CAP")) {
    apiError("CONFLICT", "This live moment already has 3 co-hosts.");
  }
  if (code === "23514" && message.includes("LIVE_COHOST_HOST")) {
    apiError(
      "BAD_REQUEST",
      "The host cannot join their own stream as a co-host.",
    );
  }
  if (code === "23505") {
    apiError(
      "CONFLICT",
      "That person already has a co-host seat on this stream.",
    );
  }
  throw error;
}

async function disconnectPublisher(
  streamId: number,
  userId: number,
): Promise<void> {
  try {
    const transport = loadLiveMediaTransport();
    if (transport.kind !== "sfu") return;
    await removeLiveKitParticipant(transport.livekit, streamId, userId);
  } catch {
    // The database seat is authoritative. The next reconcile drops a token
    // the room service could not remove.
  }
}

function isOpenStatus(status: string): boolean {
  return LIVE_COHOST_OPEN_STATUSES.includes(
    status as (typeof LIVE_COHOST_OPEN_STATUSES)[number],
  );
}

async function peopleFor(
  db: Awaited<ReturnType<typeof requireDb>>,
  streamId: number,
  viewerId: number,
): Promise<LiveCohostPerson[]> {
  if (!(await liveCohostsReady(db))) return [];
  const rows = await db
    .select({
      userId: liveCoHosts.userId,
      status: liveCoHosts.status,
      invitedBy: liveCoHosts.invitedBy,
      joinedAt: liveCoHosts.joinedAt,
      leftAt: liveCoHosts.leftAt,
      name: profiles.name,
      handle: profiles.handle,
      avatar: profiles.avatar,
    })
    .from(liveCoHosts)
    .innerJoin(profiles, eq(profiles.userId, liveCoHosts.userId))
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        viewerCanSeeUserSql(viewerId, liveCoHosts.userId),
      ),
    );
  const inviterIds = [...new Set(rows.map((row) => row.invitedBy))];
  const inviters = inviterIds.length
    ? await db
        .select({ userId: profiles.userId, name: profiles.name })
        .from(profiles)
        .where(inArray(profiles.userId, inviterIds))
    : [];
  const inviterName = new Map(inviters.map((row) => [row.userId, row.name]));
  return rows.map((row) => ({
    userId: row.userId,
    name: row.name,
    handle: row.handle,
    avatar: row.avatar,
    status: row.status,
    invitedBy: row.invitedBy,
    invitedByName: inviterName.get(row.invitedBy) ?? "",
    joinedAt: row.joinedAt?.toISOString() ?? null,
    leftAt: row.leftAt?.toISOString() ?? null,
  }));
}

export async function handleLiveCohosts(
  ctx: LiveContext,
  input: { streamId: number },
) {
  const db = await requireDb();
  await getStreamOrThrow(input.streamId);
  const people = await peopleFor(db, input.streamId, ctx.user.id);
  return {
    cap: LIVE_COHOST_CAP,
    open: people.filter((person) => isOpenStatus(person.status)).length,
    people,
  };
}

export async function handleLiveCohostCandidates(
  ctx: LiveContext,
  input: { streamId: number },
) {
  const db = await requireDb();
  const stream = await getStreamOrThrow(input.streamId);
  if (stream.hostId !== ctx.user.id || stream.circleId === null) return [];
  const seated = new Set(
    (await peopleFor(db, stream.id, ctx.user.id))
      .filter((person) => isOpenStatus(person.status))
      .map((person) => person.userId),
  );
  const rows = await db
    .select({
      userId: memberships.userId,
      name: profiles.name,
      handle: profiles.handle,
      avatar: profiles.avatar,
    })
    .from(memberships)
    .innerJoin(profiles, eq(profiles.userId, memberships.userId))
    .where(
      and(
        eq(memberships.circleId, stream.circleId),
        or(
          eq(memberships.role, "owner"),
          eq(memberships.role, "moderator"),
          eq(memberships.role, "member"),
        ),
        viewerCanSeeUserSql(ctx.user.id, memberships.userId),
      ),
    )
    .limit(50);
  return rows.filter(
    (row) => row.userId !== stream.hostId && !seated.has(row.userId),
  );
}

export async function handleLiveMutedViewers(
  ctx: LiveContext,
  input: { streamId: number },
) {
  const db = await requireDb();
  const stream = await getStreamOrThrow(input.streamId);
  const role = await activePublisherRole(
    db,
    stream.id,
    stream.hostId,
    ctx.user.id,
  );
  if (!role) return [];
  const rows = await db
    .select({
      userId: liveViewerMutes.userId,
      mutedBy: liveViewerMutes.mutedBy,
      name: profiles.name,
      handle: profiles.handle,
    })
    .from(liveViewerMutes)
    .innerJoin(profiles, eq(profiles.userId, liveViewerMutes.userId))
    .where(
      and(
        eq(liveViewerMutes.streamId, stream.id),
        viewerCanSeeUserSql(ctx.user.id, liveViewerMutes.userId),
      ),
    );
  return rows;
}

export async function handleLiveInviteCohost(
  ctx: LiveContext,
  input: { streamId: number; userId: number },
) {
  requireSfuTransport();
  const db = await requireDb();
  await requireCohostSchema(db);
  if (input.userId === ctx.user.id) {
    apiError("BAD_REQUEST", "You cannot invite yourself as a co-host.");
  }
  await consumeRateLimit({
    scope: "live-cohost-invite",
    key: String(ctx.user.id),
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  const accessible = await getStreamOrThrow(input.streamId);
  try {
    await db.transaction(async (tx) => {
      const circleAccess = await lockLiveCircleAccess(
        tx,
        ctx.user.id,
        accessible.circleId,
      );
      const stream = await lockLiveStream(tx, input.streamId);
      assertLockedLiveStreamCircle(stream, accessible.circleId);
      if (stream.status !== "live" || stream.hostId !== ctx.user.id) {
        forbidden("Only the host can invite a co-host.");
      }
      assertCurrentLiveHostRole(circleAccess);
      if (stream.circleId === null) {
        apiError("BAD_REQUEST", "Invite a co-host from a circle live moment.");
      }
      const role = await membershipRoleWithDb(
        tx,
        input.userId,
        stream.circleId,
      );
      if (!isApprovedCircleRole(role)) {
        apiError(
          "BAD_REQUEST",
          "Co-hosts must be approved members of this circle.",
        );
      }
      await assertUserVisibleToViewer(
        tx,
        ctx.user.id,
        input.userId,
        "That member could not be found.",
      );
      const [open] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(liveCoHosts)
        .where(
          and(
            eq(liveCoHosts.streamId, stream.id),
            inArray(liveCoHosts.status, [...LIVE_COHOST_OPEN_STATUSES]),
          ),
        );
      if (Number(open?.total ?? 0) >= LIVE_COHOST_CAP) {
        apiError("CONFLICT", "This live moment already has 3 co-hosts.");
      }
      const [existing] = await tx
        .select({ id: liveCoHosts.id })
        .from(liveCoHosts)
        .where(
          and(
            eq(liveCoHosts.streamId, stream.id),
            eq(liveCoHosts.userId, input.userId),
            inArray(liveCoHosts.status, [...LIVE_COHOST_OPEN_STATUSES]),
          ),
        )
        .limit(1);
      if (existing) {
        apiError(
          "CONFLICT",
          "That person already has a co-host seat on this stream.",
        );
      }
      await tx.insert(liveCoHosts).values({
        streamId: stream.id,
        userId: input.userId,
        invitedBy: ctx.user.id,
        status: "invited",
      });
    });
  } catch (error) {
    raiseCohostWriteError(error);
  }
  return { success: true } as const;
}

export async function handleLiveCancelCohost(
  ctx: LiveContext,
  input: { streamId: number; userId: number },
) {
  const db = await requireDb();
  await requireCohostSchema(db);
  const accessible = await getStreamOrThrow(input.streamId);
  await db.transaction(async (tx) => {
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessible.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessible.circleId);
    if (stream.hostId !== ctx.user.id) {
      forbidden("Only the host can change co-hosts.");
    }
    assertCurrentLiveHostRole(circleAccess);
    const released = await releaseOneCohost(
      tx,
      stream.id,
      input.userId,
      "declined",
      new Date(),
      ["invited"],
    );
    if (!released) notFound();
  });
  return { success: true } as const;
}

export async function handleLiveAcceptCohost(
  ctx: LiveContext,
  input: { streamId: number },
) {
  requireSfuTransport();
  const db = await requireDb();
  await requireCohostSchema(db);
  const accessible = await getStreamOrThrow(input.streamId);
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await lockLiveCircleAccess(tx, ctx.user.id, accessible.circleId);
      const stream = await lockLiveStream(tx, input.streamId);
      assertLockedLiveStreamCircle(stream, accessible.circleId);
      if (stream.status !== "live" || stream.hostId === null) notFound();
      if (stream.hostId === ctx.user.id) {
        apiError(
          "BAD_REQUEST",
          "The host cannot join their own stream as a co-host.",
        );
      }
      const lease = await lockActiveHostLease(tx, ctx.user.id);
      const [hosted] = await tx
        .select({ id: streams.id })
        .from(streams)
        .where(and(eq(streams.hostId, ctx.user.id), eq(streams.status, "live")))
        .limit(1);
      if (hosted || (lease.streamId !== null && lease.streamId !== stream.id)) {
        apiError(
          "CONFLICT",
          "End your own live stream before joining as a co-host.",
        );
      }
      const [seat] = await tx
        .select({ id: liveCoHosts.id })
        .from(liveCoHosts)
        .where(
          and(
            eq(liveCoHosts.streamId, stream.id),
            eq(liveCoHosts.userId, ctx.user.id),
            eq(liveCoHosts.status, "invited"),
          ),
        )
        .limit(1);
      if (!seat) {
        apiError(
          "NOT_FOUND",
          "There is no co-host invite for you on this stream.",
        );
      }
      if (stream.circleId === null) {
        apiError("BAD_REQUEST", "Invite a co-host from a circle live moment.");
      }
      const role = await membershipRoleWithDb(tx, ctx.user.id, stream.circleId);
      if (!isApprovedCircleRole(role)) {
        apiError(
          "BAD_REQUEST",
          "Co-hosts must be approved members of this circle.",
        );
      }
      await tx
        .update(liveCoHosts)
        .set({
          status: "active",
          joinedAt: now,
          lastHeartbeatAt: now,
          leftAt: null,
        })
        .where(eq(liveCoHosts.id, seat.id));
      await tx
        .update(activeHostLeases)
        .set({ streamId: stream.id, lastHeartbeatAt: now })
        .where(eq(activeHostLeases.hostId, ctx.user.id));
    });
  } catch (error) {
    raiseCohostWriteError(error);
  }
  return { success: true } as const;
}

export async function handleLiveDeclineCohost(
  ctx: LiveContext,
  input: { streamId: number },
) {
  const db = await requireDb();
  await requireCohostSchema(db);
  const accessible = await getStreamOrThrow(input.streamId);
  await db.transaction(async (tx) => {
    await lockLiveCircleAccess(tx, ctx.user.id, accessible.circleId);
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessible.circleId);
    const released = await releaseOneCohost(
      tx,
      stream.id,
      ctx.user.id,
      "declined",
      new Date(),
      ["invited"],
    );
    if (!released) notFound();
  });
  return { success: true } as const;
}

export async function handleLiveLeaveCohost(
  ctx: LiveContext,
  input: { streamId: number },
) {
  const db = await requireDb();
  await requireCohostSchema(db);
  const accessible = await getStreamOrThrow(input.streamId);
  let released = false;
  await db.transaction(async (tx) => {
    await lockLiveCircleAccess(tx, ctx.user.id, accessible.circleId);
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessible.circleId);
    if (stream.hostId === ctx.user.id) {
      forbidden("The host ends the live moment instead of leaving the stage.");
    }
    released = await releaseOneCohost(
      tx,
      stream.id,
      ctx.user.id,
      "left",
      new Date(),
      ["active"],
    );
  });
  if (!released) notFound();
  await disconnectPublisher(input.streamId, ctx.user.id);
  return { success: true } as const;
}

export async function handleLiveRemoveCohost(
  ctx: LiveContext,
  input: { streamId: number; userId: number },
) {
  const db = await requireDb();
  await requireCohostSchema(db);
  const accessible = await getStreamOrThrow(input.streamId);
  let released = false;
  await db.transaction(async (tx) => {
    const circleAccess = await lockLiveCircleAccess(
      tx,
      ctx.user.id,
      accessible.circleId,
    );
    const stream = await lockLiveStream(tx, input.streamId);
    assertLockedLiveStreamCircle(stream, accessible.circleId);
    if (stream.hostId !== ctx.user.id) {
      forbidden("Only the host can remove a co-host.");
    }
    assertCurrentLiveHostRole(circleAccess);
    if (input.userId === ctx.user.id) {
      apiError("BAD_REQUEST", "You cannot remove yourself as a co-host.");
    }
    released = await releaseOneCohost(
      tx,
      stream.id,
      input.userId,
      "removed",
      new Date(),
      ["active"],
    );
  });
  if (!released) notFound();
  await disconnectPublisher(input.streamId, input.userId);
  return { success: true } as const;
}
