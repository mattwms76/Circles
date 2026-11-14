import {
  check,
  date,
  foreignKey,
  index,
  integer,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { circlesApp, users } from "./schema";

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
  },
  (table) => [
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
    check("user_blocks_not_self_check", sql`${table.blockerId} <> ${table.blockedId}`),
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
    unique("direct_message_requests_pair_unique").on(table.senderId, table.recipientId),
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
    check("user_mutes_not_self_check", sql`${table.muterId} <> ${table.mutedId}`),
  ],
);

export type UserBlock = typeof userBlocks.$inferSelect;
export type DirectMessageRequest = typeof directMessageRequests.$inferSelect;
