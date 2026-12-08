import { apiError } from "./api-error";
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import {
  conversations,
  follows,
  messages,
  profiles,
  users,
} from "../drizzle/schema";
import {
  directMessageRequests,
  userAgeRecords,
  userBlockCutoffs,
  userBlocks,
  userMutes,
} from "../drizzle/safety-schema";
import { liveViewers, streams } from "../drizzle/live-schema";
import type { Profile } from "../shared/social";
import { type CirclesDatabase, type CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import { notifyUserPush } from "./push-notifications";
import { publishRealtime } from "./realtime-bus";
import {
  assertUserVisibleToViewer,
  isUserVisibleToViewer,
  viewersWhoCanSeeUser,
  ageBandSql,
  eligibleAgeRecord,
  viewerAgeBandSql,
  viewerCanSeeUserSql,
  viewerSharesAgeSpace,
} from "./age-space";

type Db = CirclesDatabase | CirclesTransaction;

/** At most this many new message requests per sender in any rolling 24 hours. */
export const MESSAGE_REQUESTS_PER_DAY = 20;
export const MESSAGE_REQUEST_SENT_MESSAGE =
  "Message request sent. You can chat once they accept.";

export async function isBlockedEitherWay(
  db: Db,
  a: number,
  b: number,
): Promise<boolean> {
  const rows = await db
    .select({ id: userBlocks.id })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)),
        and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * Blocking is idempotent. It removes follows in both directions and closes any message requests
 * between the two people. Existing DMs disappear for both through the shared visibility rule.
 */
export async function blockUser(
  userId: number,
  targetUserId: number,
): Promise<{ blocked: true }> {
  if (userId === targetUserId)
    apiError("BAD_REQUEST", "You cannot block yourself");
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: userBlocks.id })
      .from(userBlocks)
      .where(
        and(
          eq(userBlocks.blockerId, userId),
          eq(userBlocks.blockedId, targetUserId),
        ),
      )
      .limit(1);
    if (!existing.length) {
      // You can only block someone in your own space, so block cannot be used to probe for
      // accounts in the other space. Someone who already blocked you can still be blocked back,
      // so the block survives if they later unblock.
      if (!(await viewerSharesAgeSpace(tx, userId, targetUserId))) {
        apiError("NOT_FOUND", "Profile not found");
      }
      if (!(await isBlockedEitherWay(tx, userId, targetUserId))) {
        await assertUserVisibleToViewer(tx, userId, targetUserId);
      }
      await tx
        .insert(userBlocks)
        .values({ blockerId: userId, blockedId: targetUserId })
        .onConflictDoNothing({
          target: [userBlocks.blockerId, userBlocks.blockedId],
        });
    }
    await tx
      .delete(follows)
      .where(
        or(
          and(
            eq(follows.followerId, userId),
            eq(follows.followingId, targetUserId),
          ),
          and(
            eq(follows.followerId, targetUserId),
            eq(follows.followingId, userId),
          ),
        ),
      );
    // A block ends consent in both directions: pending and accepted requests become declined.
    const blockedAt = new Date();
    await tx
      .update(directMessageRequests)
      .set({ status: "declined", respondedAt: blockedAt })
      .where(
        and(
          inArray(directMessageRequests.status, ["pending", "accepted"]),
          or(
            and(
              eq(directMessageRequests.senderId, userId),
              eq(directMessageRequests.recipientId, targetUserId),
            ),
            and(
              eq(directMessageRequests.senderId, targetUserId),
              eq(directMessageRequests.recipientId, userId),
            ),
          ),
        ),
      );
    // Either person watching the other's live stream is removed from it in both directions.
    const leftAt = new Date();
    for (const [viewerId, hostId] of [
      [userId, targetUserId],
      [targetUserId, userId],
    ] as const) {
      await tx
        .update(liveViewers)
        .set({ leftAt })
        .where(
          and(
            eq(liveViewers.userId, viewerId),
            isNull(liveViewers.leftAt),
            inArray(
              liveViewers.streamId,
              tx
                .select({ id: streams.id })
                .from(streams)
                .where(eq(streams.hostId, hostId)),
            ),
          ),
        );
    }
    // Leave a durable record of when this block happened, so after an unblock the "already
    // replied" fallback in hasDirectMessageConsent only counts messages written since. It lives
    // in its own table: the blocked person never sent anything, so a marker in
    // directMessageRequests could be answered like a real request and would count against their
    // daily request quota.
    await tx
      .insert(userBlockCutoffs)
      .values({ blockerId: userId, blockedId: targetUserId, blockedAt })
      .onConflictDoUpdate({
        target: [userBlockCutoffs.blockerId, userBlockCutoffs.blockedId],
        set: { blockedAt },
      });
    return { blocked: true as const };
  });
}

export async function unblockUser(
  userId: number,
  targetUserId: number,
): Promise<{ blocked: false }> {
  const db = await requireDb();
  await db
    .delete(userBlocks)
    .where(
      and(
        eq(userBlocks.blockerId, userId),
        eq(userBlocks.blockedId, targetUserId),
      ),
    );
  return { blocked: false };
}

type BlockedUser = { userId: number; name: string; blockedAt: string };

/** The people this user has blocked (so they can unblock). Never shows who blocked *them*. */
export async function listBlockedUsers(userId: number): Promise<BlockedUser[]> {
  const db = await requireDb();
  const rows = await db
    .select({
      userId: userBlocks.blockedId,
      name: profiles.name,
      createdAt: userBlocks.createdAt,
    })
    .from(userBlocks)
    .innerJoin(users, eq(users.id, userBlocks.blockedId))
    .leftJoin(profiles, eq(profiles.userId, userBlocks.blockedId))
    .where(
      and(
        eq(userBlocks.blockerId, userId),
        sql`exists (
          select 1 from ${userAgeRecords} as blocked_age
          where blocked_age."userId" = ${userBlocks.blockedId}
            and ${eligibleAgeRecord("blocked_age")}
            and ${ageBandSql(sql.raw('blocked_age."dateOfBirth"'))} = ${viewerAgeBandSql(userId)}
        )`,
      ),
    )
    .orderBy(desc(userBlocks.createdAt))
    .limit(200);
  return rows.map((row) => ({
    userId: row.userId,
    name: row.name?.trim() || "Circles member",
    blockedAt: row.createdAt.toISOString(),
  }));
}

async function followsUser(db: Db, followerId: number, followingId: number) {
  const rows = await db
    .select({ id: follows.id })
    .from(follows)
    .where(
      and(
        eq(follows.followerId, followerId),
        eq(follows.followingId, followingId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * Consent rule for direct messages. Two people may DM when they follow each other, when either
 * accepted a message request from the other, or (for threads that existed before this rule) when
 * the other person has already written in their shared direct conversation.
 */
export async function hasDirectMessageConsent(
  db: Db,
  userId: number,
  targetUserId: number,
): Promise<boolean> {
  const [forward, backward] = await Promise.all([
    followsUser(db, userId, targetUserId),
    followsUser(db, targetUserId, userId),
  ]);
  if (forward && backward) return true;
  const accepted = await db
    .select({ id: directMessageRequests.id })
    .from(directMessageRequests)
    .where(
      and(
        eq(directMessageRequests.status, "accepted"),
        or(
          and(
            eq(directMessageRequests.senderId, userId),
            eq(directMessageRequests.recipientId, targetUserId),
          ),
          and(
            eq(directMessageRequests.senderId, targetUserId),
            eq(directMessageRequests.recipientId, userId),
          ),
        ),
      ),
    )
    .limit(1);
  if (accepted.length) return true;
  // The fallback only counts messages written after the most recent block or decline between
  // the two people, so a block (even one later undone) wipes out "they replied before".
  const [lastClosed, lastBlock] = await Promise.all([
    db
      .select({
        at: sql<Date | null>`max(${directMessageRequests.respondedAt})`,
      })
      .from(directMessageRequests)
      .where(
        and(
          eq(directMessageRequests.status, "declined"),
          or(
            and(
              eq(directMessageRequests.senderId, userId),
              eq(directMessageRequests.recipientId, targetUserId),
            ),
            and(
              eq(directMessageRequests.senderId, targetUserId),
              eq(directMessageRequests.recipientId, userId),
            ),
          ),
        ),
      ),
    db
      .select({ at: sql<Date | null>`max(${userBlockCutoffs.blockedAt})` })
      .from(userBlockCutoffs)
      .where(
        or(
          and(
            eq(userBlockCutoffs.blockerId, userId),
            eq(userBlockCutoffs.blockedId, targetUserId),
          ),
          and(
            eq(userBlockCutoffs.blockerId, targetUserId),
            eq(userBlockCutoffs.blockedId, userId),
          ),
        ),
      ),
  ]);
  const declineAt = lastClosed[0]?.at ?? null;
  const blockAt = lastBlock[0]?.at ?? null;
  const closedAt =
    declineAt && blockAt
      ? declineAt > blockAt
        ? declineAt
        : blockAt
      : (declineAt ?? blockAt);
  const directKey = [userId, targetUserId].sort((a, b) => a - b).join(":");
  const replied = await db
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(
      and(
        eq(conversations.kind, "direct"),
        eq(conversations.directKey, directKey),
        eq(messages.authorId, targetUserId),
        closedAt === null
          ? undefined
          : sql`${messages.createdAt} > ${closedAt}::timestamptz`,
      ),
    )
    .limit(1);
  return replied.length > 0;
}

/**
 * Records (or quietly keeps) a pending request from `userId` to `targetUserId`. A declined request
 * is not re-opened and the sender is not told it was declined.
 */
export async function recordMessageRequest(
  userId: number,
  targetUserId: number,
): Promise<void> {
  const db = await requireDb();
  const created = await db.transaction(async (tx) => {
    // Serialize first-contact admissions for this sender before the existing-row check and count.
    // Different recipients otherwise race on the same daily cap and can both spend its last slot.
    await tx.execute(
      sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.message-requests:' || ${userId}::text, 0))`,
    );
    const existing = await tx
      .select({
        id: directMessageRequests.id,
        status: directMessageRequests.status,
      })
      .from(directMessageRequests)
      .where(
        and(
          eq(directMessageRequests.senderId, userId),
          eq(directMessageRequests.recipientId, targetUserId),
        ),
      )
      .limit(1)
      .for("update");
    if (existing[0]) return false;
    const recent = await tx
      .select({ total: sql<number>`count(*)` })
      .from(directMessageRequests)
      .where(
        and(
          eq(directMessageRequests.senderId, userId),
          gt(
            directMessageRequests.createdAt,
            sql`pg_catalog.clock_timestamp() - interval '24 hours'`,
          ),
        ),
      );
    if (Number(recent[0]?.total ?? 0) >= MESSAGE_REQUESTS_PER_DAY) {
      apiError(
        "TOO_MANY_REQUESTS",
        "You've sent a lot of message requests today. Try again tomorrow.",
        "message_request_limit",
      );
    }
    const inserted = await tx
      .insert(directMessageRequests)
      .values({
        senderId: userId,
        recipientId: targetUserId,
        createdAt: sql`pg_catalog.clock_timestamp()`,
      })
      .onConflictDoNothing({
        target: [
          directMessageRequests.senderId,
          directMessageRequests.recipientId,
        ],
      })
      .returning({ id: directMessageRequests.id });
    return inserted[0]?.id ?? null;
  });
  if (!created) return;
  // After commit, write the Updates row (best-effort: needs owner-approved kind migration)
  // and nudge the recipient's open Message Requests screen. The hint carries no content,
  // and nobody who has muted the sender or cannot see them is nudged.
  const notifiable = await filterNotifiableRecipients(db, userId, [
    targetUserId,
  ]);
  if (!notifiable.includes(targetUserId)) return;
  try {
    const { recordMessageRequestActivity } = await import("./activity-events");
    await db.transaction(async (tx) => {
      await recordMessageRequestActivity(tx, {
        recipientId: targetUserId,
        actorId: userId,
        requestId: created,
      });
    });
  } catch {
    // Activity kinds need migration 0073; the request itself already landed.
  }
  publishRealtime(targetUserId, { type: "activity" });
  void notifyUserPush(targetUserId, {
    title: "Message request",
    body: "Someone wants to message you.",
    data: {
      kind: "message_request",
      senderId: String(userId),
    },
  });
}

type MessageRequestItem = {
  id: number;
  from: Pick<Profile, "id" | "name" | "handle" | "avatar">;
  createdAt: string;
};

/** Incoming pending requests from people the viewer can currently see. */
export async function listIncomingMessageRequests(
  userId: number,
): Promise<MessageRequestItem[]> {
  const db = await requireDb();
  const rows = await db
    .select({
      id: directMessageRequests.id,
      senderId: directMessageRequests.senderId,
      name: profiles.name,
      handle: profiles.handle,
      avatar: profiles.avatar,
      createdAt: directMessageRequests.createdAt,
    })
    .from(directMessageRequests)
    .innerJoin(users, eq(users.id, directMessageRequests.senderId))
    .leftJoin(profiles, eq(profiles.userId, directMessageRequests.senderId))
    .where(
      and(
        eq(directMessageRequests.recipientId, userId),
        eq(directMessageRequests.status, "pending"),
        viewerCanSeeUserSql(userId, directMessageRequests.senderId),
      ),
    )
    .orderBy(desc(directMessageRequests.createdAt))
    .limit(100);
  return rows.map((row) => ({
    id: row.id,
    from: {
      id: row.senderId,
      name: row.name?.trim() || "Circles member",
      handle: row.handle ?? "",
      avatar: row.avatar ?? "",
    },
    createdAt: row.createdAt.toISOString(),
  }));
}

/** Only the recipient may answer; answering a request from someone now hidden is refused. */
export async function respondToMessageRequest(
  userId: number,
  requestId: number,
  accept: boolean,
): Promise<{ status: "accepted" | "declined"; senderId: number }> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(directMessageRequests)
      .where(
        and(
          eq(directMessageRequests.id, requestId),
          eq(directMessageRequests.recipientId, userId),
          // Only a pending request can be answered. A closed one (declined, or the old block
          // markers that were stored as declined requests) must never be turned into consent.
          eq(directMessageRequests.status, "pending"),
        ),
      )
      .limit(1)
      .for("update");
    const request = rows[0];
    if (!request) apiError("NOT_FOUND", "Message request not found");
    if (
      accept &&
      !(await isUserVisibleToViewer(tx, userId, request.senderId))
    ) {
      apiError("NOT_FOUND", "Message request not found");
    }
    const status = accept ? "accepted" : "declined";
    await tx
      .update(directMessageRequests)
      .set({ status, respondedAt: new Date() })
      .where(eq(directMessageRequests.id, request.id));
    return { status, senderId: request.senderId };
  });
}

/** At most this many messages per sender in any rolling 60 seconds (all conversations). */
export const MESSAGES_PER_MINUTE = 30;
const MESSAGE_RATE_LIMIT_MESSAGE =
  "You're sending messages too quickly. Wait a moment and try again.";

/**
 * Per-user message rate limit. Counts what the sender has already stored, inside the send
 * transaction. A per-sender transaction lock is taken first, so parallel sends from one person
 * queue up behind each other and each sees the others' rows; without it, 30 concurrent sends
 * could all count the same 29 and all pass. Must be called inside the send transaction.
 */
export async function assertMessageRateLimit(
  tx: CirclesTransaction,
  userId: number,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.message-rate:' || ${userId}::text, 0))`,
  );
  const rows = await tx
    .select({ total: sql<number>`count(*)` })
    .from(messages)
    .where(
      and(
        eq(messages.authorId, userId),
        // clock_timestamp, not now(): the transaction may have waited on the lock above.
        gt(messages.createdAt, sql`clock_timestamp() - interval '60 seconds'`),
      ),
    );
  if (Number(rows[0]?.total ?? 0) >= MESSAGES_PER_MINUTE) {
    apiError("TOO_MANY_REQUESTS", MESSAGE_RATE_LIMIT_MESSAGE, "rate_limited");
  }
}

/**
 * Mute is one-way and silent. Muting needs the same visibility as following (same age space, not
 * blocked); unmuting is always allowed.
 */
export async function muteUser(
  userId: number,
  targetUserId: number,
): Promise<{ muted: true }> {
  if (userId === targetUserId)
    apiError("BAD_REQUEST", "You cannot mute yourself");
  const db = await requireDb();
  await assertUserVisibleToViewer(db, userId, targetUserId);
  await db
    .insert(userMutes)
    .values({ muterId: userId, mutedId: targetUserId })
    .onConflictDoNothing({ target: [userMutes.muterId, userMutes.mutedId] });
  return { muted: true };
}

export async function unmuteUser(
  userId: number,
  targetUserId: number,
): Promise<{ muted: false }> {
  const db = await requireDb();
  await db
    .delete(userMutes)
    .where(
      and(eq(userMutes.muterId, userId), eq(userMutes.mutedId, targetUserId)),
    );
  return { muted: false };
}

type MutedUser = { userId: number; name: string; mutedAt: string };

export async function listMutedUsers(userId: number): Promise<MutedUser[]> {
  const db = await requireDb();
  const rows = await db
    .select({
      userId: userMutes.mutedId,
      name: profiles.name,
      createdAt: userMutes.createdAt,
    })
    .from(userMutes)
    .innerJoin(users, eq(users.id, userMutes.mutedId))
    .leftJoin(profiles, eq(profiles.userId, userMutes.mutedId))
    .where(
      and(
        eq(userMutes.muterId, userId),
        sql`exists (
          select 1 from ${userAgeRecords} as muted_age
          where muted_age."userId" = ${userMutes.mutedId}
            and ${eligibleAgeRecord("muted_age")}
            and ${ageBandSql(sql.raw('muted_age."dateOfBirth"'))} = ${viewerAgeBandSql(userId)}
        )`,
      ),
    )
    .orderBy(desc(userMutes.createdAt))
    .limit(200);
  return rows.map((row) => ({
    userId: row.userId,
    name: row.name?.trim() || "Circles member",
    mutedAt: row.createdAt.toISOString(),
  }));
}

/** SQL predicate: `authorId` is NOT muted by `viewerId`. True for anonymous viewers. */
export function notMutedByViewerSql(
  viewerId: number | null,
  authorId: SQLWrapper | SQL,
): SQL {
  if (viewerId === null) return sql`true`;
  return sql`not exists (
    select 1 from ${userMutes} as mute_pair
    where mute_pair."muterId" = ${viewerId}::integer and mute_pair."mutedId" = ${authorId}
  )`;
}

/**
 * Which of `recipientIds` should be notified about something `senderId` wrote: they must still be
 * able to see the sender (same space, no block) and must not have muted them.
 */
export async function filterNotifiableRecipients(
  db: Db,
  senderId: number,
  recipientIds: number[],
): Promise<number[]> {
  if (!recipientIds.length) return [];
  const muted = await db
    .select({ muterId: userMutes.muterId })
    .from(userMutes)
    .where(
      and(
        eq(userMutes.mutedId, senderId),
        inArray(userMutes.muterId, recipientIds),
      ),
    );
  const mutedSet = new Set(muted.map((row) => row.muterId));
  // One query for every remaining recipient instead of one per recipient.
  const candidates = recipientIds.filter((id) => !mutedSet.has(id));
  const visible = await viewersWhoCanSeeUser(db, candidates, senderId);
  return candidates.filter((id) => visible.has(id));
}
