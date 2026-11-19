import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import {
  bookmarks,
  circles,
  comments,
  conversationParticipants,
  conversations,
  follows,
  memberships,
  messages,
  posts,
  profiles,
  reactions,
  reports,
  socialUploads,
  users,
} from "../drizzle/schema";
import { activityPreferences } from "../drizzle/activity-schema";
import { circlePrompts } from "../drizzle/member-features-schema";
import { applicationSessions } from "../drizzle/session-schema";
import {
  accountSuspensions,
  directMessageRequests,
  safetyReports,
  userAgeRecords,
  userBlocks,
  userMutes,
} from "../drizzle/safety-schema";
import { stories, storyViews } from "../drizzle/stories-schema";
import { enqueueMediaDeletion } from "./media-deletion";
import { managedSocialMediaKeyFromUrl } from "../shared/media";
import { requireDb } from "./social-core";
import type { CirclesTransaction } from "./db";

export const ACCOUNT_EXPORT_VERSION = 1;
/** Exporting scans every table the person appears in, so it is limited per person. */
export const EXPORTS_PER_HOUR = 3;
const exportTimes = new Map<number, number[]>();

function refuse(
  code: "PRECONDITION_FAILED" | "TOO_MANY_REQUESTS" | "NOT_FOUND",
  message: string,
): never {
  throw new TRPCError({ code, message });
}

/** Test hook: the limiter is process-local, so tests start from a clean slate. */
export function resetAccountExportLimiter(): void {
  exportTimes.clear();
}

function assertExportAllowed(userId: number, now = Date.now()): void {
  const recent = (exportTimes.get(userId) ?? []).filter(
    (at) => now - at < 60 * 60 * 1000,
  );
  if (recent.length >= EXPORTS_PER_HOUR) {
    refuse(
      "TOO_MANY_REQUESTS",
      "You've downloaded your data a few times already. Try again in an hour.",
    );
  }
  recent.push(now);
  exportTimes.set(userId, recent);
}

/**
 * Rows become plain JSON: dates as ISO text, bigint ids as text, and the internal ordering
 * column used by the inbox (`inboxCreatedXid`) left out.
 */
function jsonSafe(value: unknown): any {
  return JSON.parse(
    JSON.stringify(value, (key, item) =>
      key === "inboxCreatedXid"
        ? undefined
        : typeof item === "bigint"
          ? item.toString()
          : item,
    ),
  );
}

/**
 * Everything the app holds about one person, as plain JSON, for "Download my data".
 *
 * Included: account, profile, date of birth, posts, comments, messages they sent, conversations
 * they are in, follows, blocks, mutes, bookmarks, likes, circle memberships and circles they own,
 * message requests, upload records (not the files), stories and story views, notification
 * preferences and reports they filed.
 * Not included, deliberately: other people's content, reports about them and admin notes (safety
 * and third-party data), push tokens and session secrets.
 */
export async function exportAccountData(userId: number) {
  const db = await requireDb();
  assertExportAllowed(userId);
  return db.transaction(async (tx) => {
    const account = (
      await tx
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          loginMethod: users.loginMethod,
          role: users.role,
          createdAt: users.createdAt,
          lastSignedIn: users.lastSignedIn,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
    )[0];
    if (!account) refuse("NOT_FOUND", "Account not found");

    const [
      profile,
      age,
      suspension,
      myPosts,
      myComments,
      myMessages,
      myConversations,
      following,
      followers,
      blocked,
      muted,
      saved,
      likes,
      myMemberships,
      ownedCircles,
      requestsSent,
      requestsReceived,
      uploads,
      myStories,
      viewedStories,
      notificationPreferences,
      reportsFiled,
      legacyReportsFiled,
    ] = await Promise.all([
      tx.select().from(profiles).where(eq(profiles.userId, userId)),
      tx
        .select({
          dateOfBirth: userAgeRecords.dateOfBirth,
          status: userAgeRecords.status,
          verificationStatus: userAgeRecords.verificationStatus,
          declaredAt: userAgeRecords.declaredAt,
        })
        .from(userAgeRecords)
        .where(eq(userAgeRecords.userId, userId)),
      tx
        .select({ createdAt: accountSuspensions.createdAt })
        .from(accountSuspensions)
        .where(eq(accountSuspensions.userId, userId)),
      tx.select().from(posts).where(eq(posts.authorId, userId)),
      tx.select().from(comments).where(eq(comments.authorId, userId)),
      tx.select().from(messages).where(eq(messages.authorId, userId)),
      tx
        .select({
          conversationId: conversationParticipants.conversationId,
          kind: conversations.kind,
          circleId: conversations.circleId,
        })
        .from(conversationParticipants)
        .innerJoin(
          conversations,
          eq(conversations.id, conversationParticipants.conversationId),
        )
        .where(eq(conversationParticipants.userId, userId)),
      tx
        .select({ userId: follows.followingId, since: follows.createdAt })
        .from(follows)
        .where(eq(follows.followerId, userId)),
      tx
        .select({ userId: follows.followerId, since: follows.createdAt })
        .from(follows)
        .where(eq(follows.followingId, userId)),
      tx.select().from(userBlocks).where(eq(userBlocks.blockerId, userId)),
      tx.select().from(userMutes).where(eq(userMutes.muterId, userId)),
      tx.select().from(bookmarks).where(eq(bookmarks.userId, userId)),
      tx.select().from(reactions).where(eq(reactions.userId, userId)),
      tx.select().from(memberships).where(eq(memberships.userId, userId)),
      tx.select().from(circles).where(eq(circles.ownerId, userId)),
      tx
        .select()
        .from(directMessageRequests)
        .where(eq(directMessageRequests.senderId, userId)),
      tx
        .select()
        .from(directMessageRequests)
        .where(eq(directMessageRequests.recipientId, userId)),
      tx
        .select({
          url: socialUploads.url,
          mimeType: socialUploads.mimeType,
          bytes: socialUploads.bytes,
          createdAt: socialUploads.createdAt,
        })
        .from(socialUploads)
        .where(eq(socialUploads.userId, userId)),
      tx.select().from(stories).where(eq(stories.authorId, userId)),
      tx.select().from(storyViews).where(eq(storyViews.viewerId, userId)),
      tx
        .select()
        .from(activityPreferences)
        .where(eq(activityPreferences.recipientId, userId)),
      tx
        .select({
          targetType: safetyReports.targetType,
          targetId: safetyReports.targetId,
          reason: safetyReports.reason,
          createdAt: safetyReports.createdAt,
        })
        .from(safetyReports)
        .where(eq(safetyReports.reporterId, userId)),
      tx.select().from(reports).where(eq(reports.reporterId, userId)),
    ]);

    return jsonSafe({
      exportVersion: ACCOUNT_EXPORT_VERSION,
      generatedAt: new Date().toISOString(),
      account,
      profile: profile[0] ?? null,
      ageRecord: age[0] ?? null,
      suspended: suspension.length > 0,
      posts: myPosts,
      comments: myComments,
      messagesSent: myMessages,
      conversations: myConversations,
      following,
      followers,
      blockedPeople: blocked,
      mutedPeople: muted,
      savedPosts: saved,
      likes,
      circleMemberships: myMemberships,
      circlesOwned: ownedCircles,
      messageRequestsSent: requestsSent,
      messageRequestsReceived: requestsReceived,
      uploads,
      stories: myStories,
      storiesViewed: viewedStories,
      notificationPreferences,
      reportsFiled: [...reportsFiled, ...legacyReportsFiled],
      notIncluded: [
        "Other people's posts, comments and messages",
        "Reports about you and notes from our safety team",
        "Push notification tokens and sign-in session secrets",
        "The photo and video files themselves (the list of uploads is included)",
      ],
    });
  });
}

/**
 * Hands each circle the person owns to its longest-standing moderator, else longest-standing
 * member, so `circles.ownerId` (ON DELETE RESTRICT) never blocks the deletion. A circle nobody
 * else belongs to is deleted with the account. Returns how many circles were handed over and how
 * many were removed.
 */
async function releaseOwnedCircles(
  tx: CirclesTransaction,
  userId: number,
): Promise<{ transferred: number; deleted: number }> {
  const owned = await tx
    .select({ id: circles.id })
    .from(circles)
    .where(eq(circles.ownerId, userId))
    .orderBy(asc(circles.id))
    .for("update");
  let transferred = 0;
  let deleted = 0;
  for (const { id } of owned) {
    const successor = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(
        and(
          eq(memberships.circleId, id),
          ne(memberships.userId, userId),
          inArray(memberships.role, ["moderator", "member"]),
          notExists(
            tx
              .select({ one: sql`1` })
              .from(accountSuspensions)
              .where(eq(accountSuspensions.userId, memberships.userId)),
          ),
        ),
      )
      .orderBy(
        sql`case when ${memberships.role} = 'moderator' then 0 else 1 end`,
        asc(memberships.createdAt),
        asc(memberships.id),
      )
      .limit(1);
    if (!successor[0]) {
      await tx.delete(circles).where(eq(circles.id, id));
      deleted += 1;
      continue;
    }
    const next = successor[0].userId;
    await tx
      .update(memberships)
      .set({ role: "owner" })
      .where(and(eq(memberships.circleId, id), eq(memberships.userId, next)));
    await tx.update(circles).set({ ownerId: next }).where(eq(circles.id, id));
    // circle prompts remember who last edited them and block deletion of that person.
    await tx
      .update(circlePrompts)
      .set({ updatedBy: next })
      .where(
        and(
          eq(circlePrompts.circleId, id),
          eq(circlePrompts.updatedBy, userId),
        ),
      );
    transferred += 1;
  }
  // Prompts the person edited in circles they do not own.
  const stillEdited = await tx
    .select({ circleId: circlePrompts.circleId, ownerId: circles.ownerId })
    .from(circlePrompts)
    .innerJoin(circles, eq(circles.id, circlePrompts.circleId))
    .where(eq(circlePrompts.updatedBy, userId));
  for (const row of stillEdited) {
    await tx
      .update(circlePrompts)
      .set({ updatedBy: row.ownerId })
      .where(eq(circlePrompts.circleId, row.circleId));
  }
  return { transferred, deleted };
}

export type AccountDeletionResult = {
  deleted: true;
  circlesTransferred: number;
  circlesDeleted: number;
  /** Under-16 accounts keep an empty shell so the refusal cannot be dodged by signing up again. */
  retainedAgeRefusal: boolean;
};

/**
 * Erases the account. One transaction: hands over or removes owned circles, queues every stored
 * upload for physical deletion, ends sessions, then deletes the user row, which cascades through
 * profile, posts, comments, messages, follows, blocks, mutes, bookmarks, likes, memberships,
 * stories, notifications, push tokens, sign-in links and age record.
 *
 * Safety holds: an account that is suspended, or that has an open safety report against it, cannot
 * be deleted yet (otherwise deleting would destroy the evidence). Reports someone else filed stay
 * (without the reporter's identity once they leave); reports about a deleted person go with them
 * once the review is finished.
 *
 * A declared under-16 keeps a bare shell (no name, email, profile or content) so a second sign-up
 * with the same sign-in cannot enter a different birth date.
 */
export async function deleteAccount(
  userId: number,
): Promise<AccountDeletionResult> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: users.id, openId: users.openId, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("update");
    const account = locked[0];
    if (!account) refuse("NOT_FOUND", "Account not found");

    const hold = await tx
      .select({ one: sql<number>`1` })
      .from(accountSuspensions)
      .where(eq(accountSuspensions.userId, userId))
      .limit(1);
    const openReports = await tx
      .select({ one: sql<number>`1` })
      .from(safetyReports)
      .where(
        and(
          eq(safetyReports.subjectUserId, userId),
          eq(safetyReports.status, "open"),
        ),
      )
      .limit(1);
    if (hold[0] || openReports[0]) {
      refuse(
        "PRECONDITION_FAILED",
        "Your account is under review by our safety team, so we can't delete it yet. Contact support and we'll finish your request as soon as the review ends.",
      );
    }

    const ageRecord = await tx
      .select({ status: userAgeRecords.status })
      .from(userAgeRecords)
      .where(eq(userAgeRecords.userId, userId))
      .limit(1);
    const retainedAgeRefusal = ageRecord[0]?.status === "refused_under_minimum";

    const handed = await releaseOwnedCircles(tx, userId);

    // Stored files: every upload the person made, plus any managed avatar or cover.
    const keys = new Set<string>();
    for (const row of await tx
      .select({ storageKey: socialUploads.storageKey })
      .from(socialUploads)
      .where(eq(socialUploads.userId, userId))) {
      keys.add(row.storageKey);
    }
    for (const row of await tx
      .select({ avatar: profiles.avatar, cover: profiles.cover })
      .from(profiles)
      .where(eq(profiles.userId, userId))) {
      for (const url of [row.avatar, row.cover]) {
        const key = url ? managedSocialMediaKeyFromUrl(url) : null;
        if (key) keys.add(key);
      }
    }
    for (const storageKey of keys) {
      await enqueueMediaDeletion(tx, { storageKey, reason: "account_deleted" });
    }

    await tx
      .delete(applicationSessions)
      .where(eq(applicationSessions.userOpenId, account.openId));

    if (retainedAgeRefusal) {
      // Scrub everything but the sign-in key and the refusal itself.
      await tx.delete(profiles).where(eq(profiles.userId, userId));
      await tx.delete(posts).where(eq(posts.authorId, userId));
      await tx.delete(comments).where(eq(comments.authorId, userId));
      await tx.delete(messages).where(eq(messages.authorId, userId));
      await tx
        .delete(follows)
        .where(
          or(eq(follows.followerId, userId), eq(follows.followingId, userId)),
        );
      await tx.delete(memberships).where(eq(memberships.userId, userId));
      await tx.delete(socialUploads).where(eq(socialUploads.userId, userId));
      await tx
        .update(users)
        .set({ name: null, email: null, loginMethod: null })
        .where(eq(users.id, userId));
    } else {
      await tx.delete(users).where(eq(users.id, userId));
    }

    // A direct conversation with nobody left in it has nothing to show anyone.
    await tx.delete(conversations).where(
      and(
        eq(conversations.kind, "direct"),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(conversationParticipants)
            .where(
              eq(conversationParticipants.conversationId, conversations.id),
            ),
        ),
      ),
    );

    return {
      deleted: true as const,
      circlesTransferred: handed.transferred,
      circlesDeleted: handed.deleted,
      retainedAgeRefusal,
    };
  });
}
