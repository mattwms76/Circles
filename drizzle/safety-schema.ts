import {
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  primaryKey,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { REPORT_TARGET_TYPES } from "../shared/safety-reasons";
import { circles, circlesApp, posts, users } from "./schema";

/**
 * Server-held age record. The date of birth is private: it is never part of a client DTO and the
 * runtime role may only SELECT and INSERT these rows (migration 0037), so a stored date of birth
 * cannot be edited through the application. The Teen/Adult band is always derived from it, which
 * means a teen moves to Adult Space automatically on their 18th birthday.
 */
export const userAgeRecords = circlesApp.table(
  "userAgeRecords",
  {
    userId: integer("userId").primaryKey(),
    /** Null only for a refused (under-16) declaration; a child's date of birth is not kept. */
    dateOfBirth: date("dateOfBirth", { mode: "string" }),
    /** `accepted` or `refused_under_minimum`. */
    status: varchar("status", { length: 24 }).notNull(),
    /** Which verification provider produced this record, for example `self_declared`. */
    verificationMethod: varchar("verificationMethod", { length: 32 }).notNull(),
    /** `self_declared`, `verified`, or `pending`. Only the first two grant social access. */
    verificationStatus: varchar("verificationStatus", { length: 16 }).notNull(),
    declaredAt: timestamp("declaredAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    /**
     * Refusals only: SHA-256 of the lowercased sign-in email (never the address), so the refusal
     * follows the email to any other account. The refused account keeps its row as a shell.
     */
    emailHash: char("emailHash", { length: 64 }),
  },
  (table) => [
    index("user_age_records_email_hash_idx")
      .on(table.emailHash)
      .where(sql`${table.emailHash} IS NOT NULL`),
    foreignKey({
      name: "userAgeRecords_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    check(
      "user_age_records_status_check",
      sql`${table.status} IN ('accepted', 'refused_under_minimum')`,
    ),
    check(
      "user_age_records_verification_status_check",
      sql`${table.verificationStatus} IN ('self_declared', 'verified', 'pending')`,
    ),
    check(
      "user_age_records_dob_presence_check",
      sql`(${table.status} = 'accepted') = (${table.dateOfBirth} IS NOT NULL)`,
    ),
  ],
);

export type UserAgeRecord = typeof userAgeRecords.$inferSelect;

/**
 * A block hides both people from each other everywhere (directory, feed, comments, members, DMs,
 * live) and stops DMs, message requests and follows in both directions.
 */
export const userBlocks = circlesApp.table(
  "userBlocks",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    blockerId: integer("blockerId").notNull(),
    blockedId: integer("blockedId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "userBlocks_blockerId_fkey",
      columns: [table.blockerId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "userBlocks_blockedId_fkey",
      columns: [table.blockedId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("user_blocks_pair_unique").on(table.blockerId, table.blockedId),
    index("user_blocks_blocked_idx").on(table.blockedId),
    check(
      "user_blocks_not_self_check",
      sql`${table.blockerId} <> ${table.blockedId}`,
    ),
  ],
);

/**
 * First contact between two people who do not follow each other needs the recipient's consent.
 * A request carries no message text, so nothing unmoderated reaches the recipient before consent.
 */
export const directMessageRequests = circlesApp.table(
  "directMessageRequests",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    senderId: integer("senderId").notNull(),
    recipientId: integer("recipientId").notNull(),
    /** `pending`, `accepted` or `declined`. */
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    respondedAt: timestamp("respondedAt", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "directMessageRequests_senderId_fkey",
      columns: [table.senderId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "directMessageRequests_recipientId_fkey",
      columns: [table.recipientId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("direct_message_requests_pair_unique").on(
      table.senderId,
      table.recipientId,
    ),
    index("direct_message_requests_recipient_status_idx").on(
      table.recipientId,
      table.status,
    ),
    check(
      "direct_message_requests_status_check",
      sql`${table.status} IN ('pending', 'accepted', 'declined')`,
    ),
    check(
      "direct_message_requests_not_self_check",
      sql`${table.senderId} <> ${table.recipientId}`,
    ),
  ],
);

/**
 * A mute is one-way and silent: the muted person is not told. Their posts and comments stop
 * appearing in the muter's feeds and comment lists, and their messages no longer notify the muter.
 * Unlike a block it does not stop them messaging, following or seeing the muter.
 */
export const userMutes = circlesApp.table(
  "userMutes",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    muterId: integer("muterId").notNull(),
    mutedId: integer("mutedId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "userMutes_muterId_fkey",
      columns: [table.muterId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "userMutes_mutedId_fkey",
      columns: [table.mutedId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("user_mutes_pair_unique").on(table.muterId, table.mutedId),
    index("user_mutes_muted_idx").on(table.mutedId),
    check(
      "user_mutes_not_self_check",
      sql`${table.muterId} <> ${table.mutedId}`,
    ),
  ],
);

/**
 * The most recent time A blocked B, kept after an unblock so the "already replied" fallback in
 * hasDirectMessageConsent only counts messages written since. A separate table rather than a
 * marker row in directMessageRequests: a block never sent anything, so it must not look like a
 * message request the blocked person could answer or one that counts against their quota.
 */
export const userBlockCutoffs = circlesApp.table(
  "userBlockCutoffs",
  {
    blockerId: integer("blockerId").notNull(),
    blockedId: integer("blockedId").notNull(),
    blockedAt: timestamp("blockedAt", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.blockerId, table.blockedId] }),
    foreignKey({
      name: "userBlockCutoffs_blockerId_fkey",
      columns: [table.blockerId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "userBlockCutoffs_blockedId_fkey",
      columns: [table.blockedId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    index("user_block_cutoffs_blocked_idx").on(table.blockedId),
    check(
      "user_block_cutoffs_not_self_check",
      sql`${table.blockerId} <> ${table.blockedId}`,
    ),
  ],
);

export type UserBlock = typeof userBlocks.$inferSelect;
export type UserBlockCutoff = typeof userBlockCutoffs.$inferSelect;
export type DirectMessageRequest = typeof directMessageRequests.$inferSelect;

/** What a platform safety report or takedown can point at. */
export const SAFETY_TARGET_TYPES = REPORT_TARGET_TYPES;
export type SafetyTargetType = (typeof SAFETY_TARGET_TYPES)[number];
export const TAKEDOWN_TARGET_TYPES = [
  "post",
  "comment",
  "message",
  "live_stream",
] as const;
export type TakedownTargetType = (typeof TAKEDOWN_TARGET_TYPES)[number];

export const TAKEDOWN_SOURCES = [
  "admin",
  "circle_moderation",
  "moderator_removed",
  "author_deleted",
] as const;
export type TakedownSource = (typeof TAKEDOWN_SOURCES)[number];

/**
 * Platform safety queue. One row per reporter and target; reporting again updates the reason.
 * Reviewed only by platform admins (users.role = 'admin'), never by circle moderators.
 */
export const safetyReports = circlesApp.table(
  "safetyReports",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    /** Null once the reporter has deleted their account; the report itself is kept. */
    reporterId: integer("reporterId"),
    targetType: varchar("targetType", { length: 16 })
      .$type<SafetyTargetType>()
      .notNull(),
    targetId: integer("targetId").notNull(),
    /** The person responsible for the reported content (the user themself for user reports). */
    subjectUserId: integer("subjectUserId"),
    reason: varchar("reason", { length: 500 }).notNull(),
    /** `open`, `actioned` or `dismissed`. */
    status: varchar("status", { length: 12 }).notNull().default("open"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    reviewedBy: integer("reviewedBy"),
    reviewedAt: timestamp("reviewedAt", { withTimezone: true }),
    resolutionNote: varchar("resolutionNote", { length: 500 }),
  },
  (table) => [
    index("circles_app_safety_reports_reviewed_by_fk_idx").on(table.reviewedBy),
    index("circles_app_safety_reports_subject_user_id_fk_idx").on(table.subjectUserId),
    foreignKey({
      name: "safetyReports_reporterId_fkey",
      columns: [table.reporterId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "safetyReports_subjectUserId_fkey",
      columns: [table.subjectUserId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "safetyReports_reviewedBy_fkey",
      columns: [table.reviewedBy],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    unique("safety_reports_reporter_target_unique").on(
      table.reporterId,
      table.targetType,
      table.targetId,
    ),
    index("safety_reports_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    index("safety_reports_target_idx").on(table.targetType, table.targetId),
    check(
      "safety_reports_target_type_check",
      sql`${table.targetType} IN ('post', 'comment', 'message', 'user', 'live_stream')`,
    ),
    check(
      "safety_reports_status_check",
      sql`${table.status} IN ('open', 'actioned', 'dismissed')`,
    ),
  ],
);

/**
 * Admin takedowns. The content row is kept (evidence for appeals and law-enforcement requests)
 * but every read path filters it out, for everyone including its author.
 */
export const contentTakedowns = circlesApp.table(
  "contentTakedowns",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    targetType: varchar("targetType", { length: 16 })
      .$type<TakedownTargetType>()
      .notNull(),
    targetId: integer("targetId").notNull(),
    reason: varchar("reason", { length: 500 }).notNull(),
    /** Who removed it: an admin, a circle moderator, a moderator, or the author. */
    source: varchar("source", { length: 32 })
      .$type<TakedownSource>()
      .default("admin")
      .notNull(),
    takenDownBy: integer("takenDownBy"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    /**
     * Set when the takedown is reversed (migration 0051). The row is kept as the record; it is
     * in force only while this is null. A fresh takedown re-opens it.
     */
    liftedAt: timestamp("liftedAt", { withTimezone: true }),
    liftedBy: integer("liftedBy"),
  },
  (table) => [
    index("circles_app_content_takedowns_taken_down_by_fk_idx").on(table.takenDownBy),
    index("circles_app_content_takedowns_lifted_by_fk_idx").on(table.liftedBy),
    foreignKey({
      name: "contentTakedowns_takenDownBy_fkey",
      columns: [table.takenDownBy],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "contentTakedowns_liftedBy_fkey",
      columns: [table.liftedBy],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    check(
      "content_takedowns_lifted_by_check",
      sql`${table.liftedBy} IS NULL OR ${table.liftedAt} IS NOT NULL`,
    ),
    unique("content_takedowns_target_unique").on(
      table.targetType,
      table.targetId,
    ),
    check(
      "content_takedowns_target_type_check",
      sql`${table.targetType} IN ('post', 'comment', 'message', 'live_stream')`,
    ),
  ],
);

/** A suspended account cannot use any social feature and is hidden from everyone. */
export const accountSuspensions = circlesApp.table(
  "accountSuspensions",
  {
    userId: integer("userId").primaryKey(),
    reason: varchar("reason", { length: 500 }).notNull(),
    suspendedBy: integer("suspendedBy"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    /**
     * Set when the suspension is lifted (migration 0051). The row is kept as the record; the
     * account is suspended only while this is null. A fresh suspension re-opens it.
     */
    liftedAt: timestamp("liftedAt", { withTimezone: true }),
    liftedBy: integer("liftedBy"),
  },
  (table) => [
    index("circles_app_account_suspensions_suspended_by_fk_idx").on(table.suspendedBy),
    index("circles_app_account_suspensions_lifted_by_fk_idx").on(table.liftedBy),
    foreignKey({
      name: "accountSuspensions_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "accountSuspensions_suspendedBy_fkey",
      columns: [table.suspendedBy],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "accountSuspensions_liftedBy_fkey",
      columns: [table.liftedBy],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    check(
      "account_suspensions_lifted_by_check",
      sql`${table.liftedBy} IS NULL OR ${table.liftedAt} IS NOT NULL`,
    ),
  ],
);

/** Append-only record of every platform admin safety action. */
export const safetyAdminActions = circlesApp.table(
  "safetyAdminActions",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    adminId: integer("adminId"),
    /** `dismiss`, `takedown`, `restore`, `suspend` or `unsuspend`. */
    action: varchar("action", { length: 16 }).notNull(),
    targetType: varchar("targetType", { length: 16 }).notNull(),
    targetId: integer("targetId").notNull(),
    reportId: integer("reportId"),
    note: varchar("note", { length: 500 }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("circles_app_safety_admin_actions_admin_id_fk_idx").on(table.adminId),
    foreignKey({
      name: "safetyAdminActions_adminId_fkey",
      columns: [table.adminId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    index("safety_admin_actions_target_idx").on(
      table.targetType,
      table.targetId,
    ),
    check(
      "safety_admin_actions_action_check",
      sql`${table.action} IN ('dismiss', 'takedown', 'restore', 'suspend', 'unsuspend')`,
    ),
  ],
);

export type SafetyReport = typeof safetyReports.$inferSelect;
export type ContentTakedown = typeof contentTakedowns.$inferSelect;
export type AccountSuspension = typeof accountSuspensions.$inferSelect;

/**
 * A removal that sticks. Removing a member deletes their membership row; without this table the
 * next join recreated it immediately. A row here refuses a fresh join until it is lifted.
 */
export const circleBans = circlesApp.table(
  "circleBans",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    circleId: integer("circleId").notNull(),
    userId: integer("userId").notNull(),
    /** Null once the moderator who made the ban deletes their account; the ban stays. */
    bannedBy: integer("bannedBy"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "circleBans_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "circleBans_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "circleBans_bannedBy_fkey",
      columns: [table.bannedBy],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    unique("circle_bans_pair_unique").on(table.circleId, table.userId),
    index("circle_bans_user_idx").on(table.userId),
    index("circle_bans_banned_by_idx").on(table.bannedBy),
  ],
);

/**
 * A recorded share. The share sheet alone left no trace, so a post could not report how often it
 * was shared and the author could not see it.
 */
export const postShares = circlesApp.table(
  "postShares",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    postId: integer("postId").notNull(),
    userId: integer("userId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "postShares_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "postShares_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    index("post_shares_post_idx").on(table.postId),
    index("post_shares_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export type CircleBan = typeof circleBans.$inferSelect;
export type PostShare = typeof postShares.$inferSelect;

/**
 * Append-only record of circle member-management decisions. Approvals already produced an
 * activity item; role changes and removals produced nothing, so a demoted moderator or a removed
 * member left no trace — which matters more now that removal is a ban.
 */
export const circleMemberAudit = circlesApp.table(
  "circleMemberAudit",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    circleId: integer("circleId").notNull(),
    // Both sides become null when that account is deleted; the record itself is kept.
    actorId: integer("actorId"),
    subjectId: integer("subjectId"),
    action: varchar("action", { length: 32 })
      .$type<
        "role_granted" | "role_revoked" | "member_removed" | "ban_lifted"
      >()
      .notNull(),
    detail: varchar("detail", { length: 64 }).notNull().default(""),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "circleMemberAudit_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "circleMemberAudit_actorId_fkey",
      columns: [table.actorId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "circleMemberAudit_subjectId_fkey",
      columns: [table.subjectId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    index("circle_member_audit_circle_created_idx").on(
      table.circleId,
      table.createdAt,
    ),
    index("circle_member_audit_subject_idx").on(table.subjectId),
    index("circle_member_audit_actor_idx").on(table.actorId),
  ],
);

export type CircleMemberAuditRow = typeof circleMemberAudit.$inferSelect;
