import { and, count, desc, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { liveChat, liveViewerMutes, streams } from "../drizzle/live-schema";
import {
  LIVE_HEART_TEXT,
  MAX_LIVE_CHAT_POLL_BATCH,
} from "../shared/live-chat-limits";
import {
  liveChatInput,
  liveReactInput,
  liveSendChatInput,
} from "./live-schemas";

import { viewerCanSeeUserSql } from "./age-space";
import { apiError } from "./api-error";
import {
  assertActiveParticipantInTransaction,
  assertCurrentLiveCircleActivity,
  assertCurrentLiveHostRole,
  assertLiveChatAdmissionInTransaction,
  assertLiveHostVisible,
  assertLockedLiveStreamCircle,
  forbidden,
  getStreamOrThrow,
  lockLiveCircleAccess,
  lockLiveStream,
  notFound,
  type LiveContext,
} from "./live-service";
import { assertPlatformFeature } from "./platform-settings";
import { requireDb } from "./require-db";
import { activePublisherRole } from "./live-cohost-store";
import { canModerateCircle } from "./social-core";
import { getProfile } from "./social-service";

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
          // Hearts are reactions, not conversation: they are counted separately (live.hearts).
          ne(liveChat.text, LIVE_HEART_TEXT),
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

/** How many hearts the stream has received, for people who can read its chat. */
export async function handleLiveHearts(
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
    const [row] = await tx
      .select({ total: count() })
      .from(liveChat)
      .where(
        and(
          eq(liveChat.streamId, stream.id),
          eq(liveChat.text, LIVE_HEART_TEXT),
          viewerCanSeeUserSql(ctx.user.id, liveChat.userId),
        ),
      );
    return { count: Number(row?.total ?? 0) };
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
    assertCurrentLiveCircleActivity(circleAccess);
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
      if (muted) {
        forbidden(
          "The host or a co-host has muted you in this stream.",
          "muted_by_host",
        );
      }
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
    assertCurrentLiveCircleActivity(circleAccess);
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
      if (muted) {
        forbidden(
          "The host or a co-host has muted you in this stream.",
          "muted_by_host",
        );
      }
    }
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
      text: LIVE_HEART_TEXT,
    });
  });
  return { success: true } as const;
}

/**
 * Stop one viewer sending chat on this stream. The viewer stays in the stream; only
 * their chat is blocked, and the check is enforced at send time. The primary host or an
 * active co-host may mute. Circle moderators cannot. A publisher cannot be muted.
 */
export async function handleLiveMuteViewer(
  ctx: LiveContext,
  input: { streamId: number; userId: number },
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
    if (stream.status !== "live") notFound();
    const publisher = await activePublisherRole(
      tx,
      stream.id,
      stream.hostId,
      ctx.user.id,
    );
    if (!publisher) {
      forbidden("Only the host or a co-host can mute a viewer on this stream.");
    }
    if (publisher === "host") assertCurrentLiveHostRole(circleAccess);
    if (input.userId === ctx.user.id) {
      apiError("BAD_REQUEST", "You cannot mute yourself.");
    }
    const target = await activePublisherRole(
      tx,
      stream.id,
      stream.hostId,
      input.userId,
    );
    if (target) {
      apiError("BAD_REQUEST", "You cannot mute a host or co-host.");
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

/** Primary host or active co-host: lift a mute so the viewer can chat again. */
export async function handleLiveUnmuteViewer(
  ctx: LiveContext,
  input: { streamId: number; userId: number },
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
    if (stream.status !== "live") notFound();
    const publisher = await activePublisherRole(
      tx,
      stream.id,
      stream.hostId,
      ctx.user.id,
    );
    if (!publisher) {
      forbidden(
        "Only the host or a co-host can unmute a viewer on this stream.",
      );
    }
    if (publisher === "host") assertCurrentLiveHostRole(circleAccess);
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

/**
 * Removes one live chat line. The primary host, an active co-host, or a circle
 * owner or moderator may remove a line. The row is deleted so the text stops
 * being served.
 */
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
    const publisher = await activePublisherRole(
      tx,
      stream.id,
      stream.hostId,
      ctx.user.id,
    );
    const moderates = canModerateCircle(circleAccess?.role ?? null);
    if (!publisher && !moderates) {
      forbidden(
        "Only the host, a co-host, or a circle moderator can remove live chat.",
      );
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
