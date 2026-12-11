/**
 * The single registry that drives "Download my data".
 *
 * Every database table that can hold something about a person is either
 *   - listed here as (part of) an export section, or
 *   - listed in `EXCLUDED_TABLES` with the reason it is not exported.
 * `tests/account-export-coverage.test.ts` walks every table in the Drizzle schema and fails when a
 * table with a user column is in neither list, so a new table cannot be forgotten.
 *
 * Each section is read in pages (ordered by a stable cursor column) so an account with years of
 * history cannot make one request load unbounded rows into memory.
 */

import { and, asc, eq, gt, or, type SQL } from "drizzle-orm";
import {
  getTableConfig,
  type AnyPgTable,
  type PgColumn,
} from "drizzle-orm/pg-core";
import {
  bookmarks,
  circles,
  comments,
  conversationParticipants,
  conversations,
  devicePushTokens,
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
import {
  activityCirclePreferences,
  activityItems,
  activityPreferences,
} from "../drizzle/activity-schema";
import {
  liveChat,
  liveViewerMutes,
  liveViewers,
  scheduledStreams,
  streams,
} from "../drizzle/live-schema";
import {
  teenGraduationChoices,
  teenGraduationReminders,
} from "../drizzle/graduation-schema";
import { moderationAppeals } from "../drizzle/moderation-schema";
import { circlePrompts } from "../drizzle/member-features-schema";
import { postPublishReceipts } from "../drizzle/post-publish-receipt-schema";
import {
  accountSuspensions,
  directMessageRequests,
  safetyReports,
  safetyReportAttempts,
  userAgeRecords,
  userBlocks,
  userMutes,
  circleBans,
  postShares,
  circleMemberAudit,
} from "../drizzle/safety-schema";
import { stories, storyViews } from "../drizzle/stories-schema";
import {
  circleEventRsvps,
  circleEvents,
} from "../drizzle/circle-events-schema";
import { circleInviteTokens } from "../drizzle/circle-invite-tokens-schema";
import { conversationMutes } from "../drizzle/conversation-mutes-schema";
import { memberTotp } from "../drizzle/member-totp-schema";
import { messageReactions } from "../drizzle/message-extras-schema";
import type { CirclesTransaction } from "./db";

/** Rows per section per request. Larger histories continue with `afterId`. */
export const EXPORT_PAGE_SIZE = 2_000;

export type SectionPage = { afterId: number | string | null; limit: number };
export type SectionResult = {
  rows: unknown[];
  nextAfterId: number | string | null;
  truncated: boolean;
};

export type ExportSection = {
  /** Key in the exported JSON. */
  key: string;
  /** Cursor type required for continuation requests; numeric by default. */
  cursorType?: "number" | "string";
  /** `schema.table` names this section accounts for (checked by the coverage test). */
  covers: readonly string[];
  /** The tables behind `covers`; they also drive the under-16 shell scrub. */
  tables: readonly AnyPgTable[];
  /** The section is one object (or null) rather than a list. */
  single?: boolean;
  load: (
    tx: CirclesTransaction,
    userId: number,
    page: SectionPage,
  ) => Promise<SectionResult>;
};

export function tableId(table: AnyPgTable): string {
  const { schema, name } = getTableConfig(table);
  return `${schema ?? "public"}.${name}`;
}

type OwnRowsOptions = {
  /** Stable column used to continue after a full page; unique within this query. */
  cursor?: PgColumn;
  cursorType?: "number" | "string";
  columns?: Record<string, PgColumn | SQL>;
};

/** Rows of `table` matching `where`, one page at a time. */
function ownRows(
  table: AnyPgTable,
  where: (userId: number) => SQL | undefined,
  options: OwnRowsOptions = {},
) {
  return async (
    tx: CirclesTransaction,
    userId: number,
    page: SectionPage,
  ): Promise<SectionResult> => {
    const cursor = options.cursor;
    const condition = and(
      where(userId),
      cursor && page.afterId !== null
        ? gt(
            cursor,
            (options.cursorType === "string"
              ? String(page.afterId)
              : Number(page.afterId)) as never,
          )
        : undefined,
    );
    const base = options.columns ? tx.select(options.columns) : tx.select();
    const query = (
      base.from(table) as unknown as {
        where: (c: SQL | undefined) => {
          orderBy: (...o: SQL[]) => {
            limit: (n: number) => Promise<Record<string, unknown>[]>;
          };
          limit: (n: number) => Promise<Record<string, unknown>[]>;
        };
      }
    ).where(condition);
    const rows = cursor
      ? await query.orderBy(asc(cursor)).limit(page.limit + 1)
      : await query.limit(page.limit + 1);
    const truncated = rows.length > page.limit;
    const visible = truncated ? rows.slice(0, page.limit) : rows;
    const last = visible[visible.length - 1];
    const cursorValue =
      cursor && last ? (last[cursor.name] ?? last["id"]) : null;
    const nextAfterId =
      truncated &&
      (typeof cursorValue === "string" || typeof cursorValue === "number")
        ? cursorValue
        : null;
    return { rows: visible, nextAfterId, truncated };
  };
}

function section(
  key: string,
  table: AnyPgTable,
  where: (userId: number) => SQL | undefined,
  options: OwnRowsOptions & { single?: boolean } = {},
): ExportSection {
  const { single, ...rest } = options;
  return {
    key,
    covers: [tableId(table)],
    tables: [table],
    single,
    cursorType: rest.cursorType ?? "number",
    load: ownRows(table, where, rest),
  };
}

/** Sections in export order. Existing keys are unchanged from export version 1. */
export const EXPORT_SECTIONS: readonly ExportSection[] = [
  section("account", users, (id) => eq(users.id, id), {
    single: true,
    // Sign-in identifiers only; never anything secret.
    columns: {
      id: users.id,
      name: users.name,
      email: users.email,
      loginMethod: users.loginMethod,
      role: users.role,
      createdAt: users.createdAt,
      lastSignedIn: users.lastSignedIn,
    },
  }),
  section("profile", profiles, (id) => eq(profiles.userId, id), {
    single: true,
  }),
  section("ageRecord", userAgeRecords, (id) => eq(userAgeRecords.userId, id), {
    single: true,
    columns: {
      dateOfBirth: userAgeRecords.dateOfBirth,
      status: userAgeRecords.status,
      verificationStatus: userAgeRecords.verificationStatus,
      declaredAt: userAgeRecords.declaredAt,
    },
  }),
  section(
    "suspension",
    accountSuspensions,
    (id) => eq(accountSuspensions.userId, id),
    {
      single: true,
      columns: { since: accountSuspensions.createdAt },
    },
  ),
  section("posts", posts, (id) => eq(posts.authorId, id), { cursor: posts.id }),
  section("comments", comments, (id) => eq(comments.authorId, id), {
    cursor: comments.id,
  }),
  section("messagesSent", messages, (id) => eq(messages.authorId, id), {
    cursor: messages.id,
  }),
  {
    key: "conversations",
    covers: [tableId(conversationParticipants), tableId(conversations)],
    tables: [conversationParticipants, conversations],
    async load(tx, userId, page) {
      const rows = await tx
        .select({
          id: conversationParticipants.id,
          conversationId: conversationParticipants.conversationId,
          kind: conversations.kind,
          circleId: conversations.circleId,
          joinedAt: conversationParticipants.createdAt,
        })
        .from(conversationParticipants)
        .innerJoin(
          conversations,
          eq(conversations.id, conversationParticipants.conversationId),
        )
        .where(
          and(
            eq(conversationParticipants.userId, userId),
            page.afterId !== null
              ? gt(conversationParticipants.id, Number(page.afterId))
              : undefined,
          ),
        )
        .orderBy(asc(conversationParticipants.id))
        .limit(page.limit + 1);
      const truncated = rows.length > page.limit;
      const visible = truncated ? rows.slice(0, page.limit) : rows;
      return {
        rows: visible,
        nextAfterId: truncated ? visible[visible.length - 1]!.id : null,
        truncated,
      };
    },
  },
  section("following", follows, (id) => eq(follows.followerId, id), {
    cursor: follows.id,
    columns: {
      id: follows.id,
      userId: follows.followingId,
      since: follows.createdAt,
    },
  }),
  section("followers", follows, (id) => eq(follows.followingId, id), {
    cursor: follows.id,
    columns: {
      id: follows.id,
      userId: follows.followerId,
      since: follows.createdAt,
    },
  }),
  section("blockedPeople", userBlocks, (id) => eq(userBlocks.blockerId, id), {
    cursor: userBlocks.id,
  }),
  section("mutedPeople", userMutes, (id) => eq(userMutes.muterId, id), {
    cursor: userMutes.id,
  }),
  section("savedPosts", bookmarks, (id) => eq(bookmarks.userId, id), {
    cursor: bookmarks.id,
  }),
  // A removal that sticks is a record about the person removed, so it is theirs to see.
  section("circleRemovals", circleBans, (id) => eq(circleBans.userId, id), {
    cursor: circleBans.id,
  }),
  section("sharedPosts", postShares, (id) => eq(postShares.userId, id), {
    cursor: postShares.id,
  }),
  // Decisions taken about this person in a circle are theirs to see.
  section(
    "circleMemberDecisions",
    circleMemberAudit,
    (id) => eq(circleMemberAudit.subjectId, id),
    { cursor: circleMemberAudit.id },
  ),
  section("likes", reactions, (id) => eq(reactions.userId, id), {
    cursor: reactions.id,
  }),
  section(
    "circleMemberships",
    memberships,
    (id) => eq(memberships.userId, id),
    { cursor: memberships.id },
  ),
  section("circlesOwned", circles, (id) => eq(circles.ownerId, id), {
    cursor: circles.id,
  }),
  section(
    "circlePromptsEdited",
    circlePrompts,
    (id) => eq(circlePrompts.updatedBy, id),
    {
      cursor: circlePrompts.circleId,
    },
  ),
  section(
    "messageRequestsSent",
    directMessageRequests,
    (id) => eq(directMessageRequests.senderId, id),
    {
      cursor: directMessageRequests.id,
    },
  ),
  section(
    "messageRequestsReceived",
    directMessageRequests,
    (id) => eq(directMessageRequests.recipientId, id),
    { cursor: directMessageRequests.id },
  ),
  section("uploads", socialUploads, (id) => eq(socialUploads.userId, id), {
    cursor: socialUploads.id,
    columns: {
      id: socialUploads.id,
      url: socialUploads.url,
      mimeType: socialUploads.mimeType,
      bytes: socialUploads.bytes,
      createdAt: socialUploads.createdAt,
    },
  }),
  section("stories", stories, (id) => eq(stories.authorId, id), {
    cursor: stories.id,
  }),
  section("storiesViewed", storyViews, (id) => eq(storyViews.viewerId, id), {
    cursor: storyViews.storyId,
  }),
  section("notificationPreferences", activityPreferences, (id) =>
    eq(activityPreferences.recipientId, id),
  ),
  section(
    "circleNotificationPreferences",
    activityCirclePreferences,
    (id) => eq(activityCirclePreferences.recipientId, id),
    { cursor: activityCirclePreferences.circleId },
  ),
  section(
    "activityInbox",
    activityItems,
    (id) => eq(activityItems.recipientId, id),
    {
      cursor: activityItems.id,
    },
  ),
  section("hostedStreams", streams, (id) => eq(streams.hostId, id), {
    cursor: streams.id,
  }),
  section(
    "liveStreamsJoined",
    liveViewers,
    (id) => eq(liveViewers.userId, id),
    {
      cursor: liveViewers.streamId,
    },
  ),
  section("liveChatMessages", liveChat, (id) => eq(liveChat.userId, id), {
    cursor: liveChat.id,
  }),
  // Mutes name both the muted viewer and the host who muted them, so both see their side.
  section(
    "liveViewerMutes",
    liveViewerMutes,
    (id) => or(eq(liveViewerMutes.userId, id), eq(liveViewerMutes.mutedBy, id)),
    { cursor: liveViewerMutes.id },
  ),
  section(
    "scheduledStreams",
    scheduledStreams,
    (id) => eq(scheduledStreams.hostId, id),
    { cursor: scheduledStreams.id },
  ),
  section(
    "teenGraduationChoices",
    teenGraduationChoices,
    (id) => eq(teenGraduationChoices.userId, id),
    { cursor: teenGraduationChoices.id },
  ),
  section(
    "teenGraduationReminders",
    teenGraduationReminders,
    (id) => eq(teenGraduationReminders.userId, id),
    { cursor: teenGraduationReminders.userId },
  ),
  section(
    "appeals",
    moderationAppeals,
    (id) => eq(moderationAppeals.authorId, id),
    {
      cursor: moderationAppeals.id,
    },
  ),
  section(
    "reportsFiled",
    safetyReports,
    (id) => eq(safetyReports.reporterId, id),
    {
      cursor: safetyReports.id,
      columns: {
        id: safetyReports.id,
        targetType: safetyReports.targetType,
        targetId: safetyReports.targetId,
        reason: safetyReports.reason,
        createdAt: safetyReports.createdAt,
      },
    },
  ),
  section(
    "reportFilingHistory",
    safetyReportAttempts,
    (id) => eq(safetyReportAttempts.reporterId, id),
    {
      cursor: safetyReportAttempts.id,
      columns: {
        id: safetyReportAttempts.id,
        targetType: safetyReportAttempts.targetType,
        targetId: safetyReportAttempts.targetId,
        createdAt: safetyReportAttempts.createdAt,
      },
    },
  ),
  section("legacyReportsFiled", reports, (id) => eq(reports.reporterId, id), {
    cursor: reports.id,
  }),
  section(
    "publishReceipts",
    postPublishReceipts,
    (id) => eq(postPublishReceipts.actorId, id),
    {
      // A deleted post leaves a null postId; use the immutable receipt identity for pagination.
      cursor: postPublishReceipts.operationId,
      cursorType: "string",
      columns: {
        operationId: postPublishReceipts.operationId,
        postId: postPublishReceipts.postId,
        createdAt: postPublishReceipts.createdAt,
      },
    },
  ),
  section(
    "pushDevices",
    devicePushTokens,
    (id) => eq(devicePushTokens.userId, id),
    {
      cursor: devicePushTokens.id,
      // The token itself is a device credential: report the device, never the secret.
      columns: {
        id: devicePushTokens.id,
        platform: devicePushTokens.platform,
        registeredAt: devicePushTokens.createdAt,
        updatedAt: devicePushTokens.updatedAt,
      },
    },
  ),
  section(
    "circleEvents",
    circleEvents,
    (id) => eq(circleEvents.creatorId, id),
    { cursor: circleEvents.id },
  ),
  section(
    "circleEventRsvps",
    circleEventRsvps,
    (id) => eq(circleEventRsvps.userId, id),
    { cursor: circleEventRsvps.eventId },
  ),
  section(
    "circleInvitesCreated",
    circleInviteTokens,
    (id) => eq(circleInviteTokens.createdBy, id),
    {
      cursor: circleInviteTokens.id,
      // Report invite metadata without dumping active bearer invite codes.
      columns: {
        id: circleInviteTokens.id,
        circleId: circleInviteTokens.circleId,
        maxUses: circleInviteTokens.maxUses,
        useCount: circleInviteTokens.useCount,
        expiresAt: circleInviteTokens.expiresAt,
        createdAt: circleInviteTokens.createdAt,
      },
    },
  ),
  section(
    "conversationMutes",
    conversationMutes,
    (id) => eq(conversationMutes.userId, id),
    { cursor: conversationMutes.conversationId },
  ),
  section(
    "messageReactions",
    messageReactions,
    (id) => eq(messageReactions.userId, id),
    { cursor: messageReactions.messageId },
  ),
  section("twoFactorStatus", memberTotp, (id) => eq(memberTotp.userId, id), {
    single: true,
    // Never export the TOTP shared secret; export only enrollment timestamps.
    columns: {
      verifiedAt: memberTotp.verifiedAt,
      createdAt: memberTotp.createdAt,
      updatedAt: memberTotp.updatedAt,
    },
  }),
];

/**
 * Tables with a user column that are deliberately not exported, each with the reason. Keeping
 * the reason next to the name is what makes the omission a decision rather than an accident.
 */
export const EXCLUDED_TABLES: Readonly<Record<string, string>> = {
  "circles_app.liveSignals":
    "Ephemeral WebRTC signalling (connection offers, not content); deleted when the stream ends.",
  "circles_app.activeHostLeases":
    "A transient lock proving which device is currently hosting; no personal content.",
  "circles_app.moderationCases":
    "Safety-team case files about content, including reporter-supplied text about other people (third-party data).",
  "circles_app.moderationActions":
    "Reviewer decisions and notes written by the safety team (staff and third-party data).",
  "circles_app.safetyAdminActions":
    "Internal audit log of administrator actions.",
  "circles_app.contentTakedowns":
    "Administrator takedown records for content; internal safety data.",
  "circles_app.applicationSessions":
    "Sign-in session secrets (hashed); must never be exported.",
  "circles_app.userBlockCutoffs":
    "Which of this person's blocks are still acting as a consent cutoff; the people themselves appear under `blockedPeople` and `messageRequests*`.",
  "circles_app.commentClientIds":
    "Internal offline-retry idempotency keys mapping client drafts to comments; the comments themselves are exported under `comments`.",
  "circles_media.socialUploadBudgets":
    "Internal quota counters; the person's uploads (the real data) are exported under `uploads`.",
  "circles_media.socialUploadReservations":
    "Internal quota ledger for in-flight uploads; the person's uploads are exported under `uploads`.",
  "circles_app.mediaDeletionJobs":
    "Operational queue of storage keys awaiting deletion; no user column.",
};

/** Safety reports filed *about* someone are third-party data and stay out of their export. */
export const NOT_INCLUDED_NOTES = [
  "Other people's posts, comments and messages",
  "Reports about you and notes from our safety team",
  "Sign-in session secrets and the push notification tokens themselves (the devices are listed)",
  "The photo and video files themselves (the list of uploads is included)",
] as const;

/** Resolves a section by key (used for continuation requests). */
export function findSection(key: string): ExportSection | undefined {
  return EXPORT_SECTIONS.find((candidate) => candidate.key === key);
}

/** Column names that point at a person when a table has no foreign key saying so. */
const USER_REFERENCE_COLUMNS: ReadonlySet<string> = new Set([
  "userId",
  "authorId",
  "ownerId",
  "hostId",
  "creatorId",
  "createdBy",
  "reporterId",
  "senderId",
  "recipientId",
  "viewerId",
  "followerId",
  "followingId",
  "blockerId",
  "blockedId",
  "muterId",
  "mutedId",
  "mutedBy",
  "actorId",
  "updatedBy",
  "subjectUserId",
  "reviewedBy",
  "decidedById",
  "suspendedBy",
]);

type ShellScrubStep = {
  table: AnyPgTable;
  column: PgColumn;
  /** `delete` removes the row; `null` keeps the row without the person. */
  action: "delete" | "null";
};

/**
 * Tables the under-16 shell keeps: the user row itself (it carries the sign-in key) and the age
 * record (the refusal). Everything else the export registry knows about the person is erased.
 */
const SHELL_KEEPS = new Set([
  "circles_app.users",
  "circles_app.userAgeRecords",
]);

/**
 * What deleting the user row would have done to each registry table, applied while the row
 * stays. Foreign keys to `users` decide per column: CASCADE deletes the row, SET NULL clears the
 * column. Person columns without a declared foreign key are deleted. RESTRICT columns are left to
 * the explicit hand-over that runs first (circle ownership, prompt editor).
 */
export function shellScrubPlan(): ShellScrubStep[] {
  const seen = new Set<string>();
  const steps: ShellScrubStep[] = [];
  for (const table of EXPORT_SECTIONS.flatMap((s) => [...s.tables])) {
    const id = tableId(table);
    if (seen.has(id) || SHELL_KEEPS.has(id)) continue;
    seen.add(id);
    const config = getTableConfig(table);
    const handled = new Set<string>();
    for (const fk of config.foreignKeys) {
      const ref = fk.reference();
      if (tableId(ref.foreignTable) !== tableId(users)) continue;
      for (const column of ref.columns) {
        handled.add(column.name);
        const action =
          fk.onDelete === "set null"
            ? "null"
            : fk.onDelete === "cascade"
              ? "delete"
              : "restrict";
        if (action === "restrict") continue;
        steps.push({ table, column, action });
      }
    }
    for (const column of config.columns) {
      if (handled.has(column.name)) continue;
      if (!USER_REFERENCE_COLUMNS.has(column.name)) continue;
      steps.push({ table, column, action: "delete" });
    }
  }
  // Clear references before deleting, so a SET NULL row is never removed by an earlier cascade
  // it did not need.
  return [
    ...steps.filter((step) => step.action === "null"),
    ...steps.filter((step) => step.action === "delete"),
  ];
}
