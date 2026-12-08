import {
  foreignKey,
  boolean,
  check,
  index,
  integer,
  primaryKey,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { circles, circlesApp, posts, users } from "./schema";

const createdAt = (name = "createdAt") =>
  timestamp(name, { withTimezone: true }).defaultNow().notNull();
const updatedAt = (name = "updatedAt") =>
  timestamp(name, { withTimezone: true }).defaultNow().notNull();

/**
 * Durable recipient-private metadata for activity created after this feature ships.
 * `sourceId` deliberately has no FK: a deleted comment/membership remains deduplicated
 * and safely resolves as unavailable rather than changing identity.
 */
export const activityItems = circlesApp.table(
  "activityItems",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    recipientId: integer("recipientId").notNull(),
    actorId: integer("actorId"),
    kind: varchar("kind", { length: 32 }).notNull(),
    sourceId: integer("sourceId").notNull(),
    circleId: integer("circleId"),
    postId: integer("postId"),
    createdAt: createdAt(),
    readAt: timestamp("readAt", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "activityItems_recipientId_fkey",
      columns: [table.recipientId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "activityItems_actorId_fkey",
      columns: [table.actorId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "activityItems_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("set null"),
    foreignKey({
      name: "activityItems_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("set null"),
    unique("activity_items_recipient_kind_source_unique").on(
      table.recipientId,
      table.kind,
      table.sourceId,
    ),
    index("activity_items_recipient_id_desc_idx").on(
      table.recipientId,
      table.id.desc().nullsFirst(),
    ),
    index("activity_items_recipient_unread_idx")
      .on(table.recipientId, table.id.desc().nullsFirst())
      .where(sql`${table.readAt} IS NULL`),
    index("activity_items_actor_idx").on(table.actorId),
    index("activity_items_circle_idx").on(table.circleId),
    index("activity_items_post_idx").on(table.postId),
    check(
      "activity_items_kind_check",
      sql`${table.kind} IN ('comment_on_your_post', 'membership_requested', 'membership_approved', 'moderation_post_removed', 'moderation_appeal_received', 'moderation_appeal_decided', 'message_request', 'message_request_accepted')`,
    ),
    check(
      "activity_items_source_id_positive_check",
      sql`${table.sourceId} > 0`,
    ),
    check(
      "activity_items_target_shape_check",
      // FK SET NULL must retain a deleted post/circle activity row as an unavailable tombstone.
      // The only type-specific payload invariant that survives target deletion is that approvals
      // and message-request notices never name a post; current-source hooks always supply targets.
      sql`${table.kind} NOT IN ('membership_approved', 'membership_requested', 'message_request', 'message_request_accepted') OR ${table.postId} IS NULL`,
    ),
  ],
);

/** One global desired-state category row per recipient, materialized only on the first write. */
export const activityPreferences = circlesApp.table(
  "activityPreferences",
  {
    recipientId: integer("recipientId").primaryKey(),
    commentsEnabled: boolean("commentsEnabled").default(true).notNull(),
    membershipApprovalsEnabled: boolean("membershipApprovalsEnabled")
      .default(true)
      .notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: "activityPreferences_recipientId_fkey",
      columns: [table.recipientId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
  ],
);

/** A current member (including a pending requester) may mute future activity for one circle. */
export const activityCirclePreferences = circlesApp.table(
  "activityCirclePreferences",
  {
    recipientId: integer("recipientId").notNull(),
    circleId: integer("circleId").notNull(),
    muted: boolean("muted").default(false).notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: "activityCirclePreferences_recipientId_fkey",
      columns: [table.recipientId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "activityCirclePreferences_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    primaryKey({
      name: "activity_circle_preferences_recipient_circle_pkey",
      columns: [table.recipientId, table.circleId],
    }),
    index("activity_circle_preferences_circle_idx").on(table.circleId),
  ],
);
