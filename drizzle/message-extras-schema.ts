import { check, index, integer, pgSchema, primaryKey, timestamp, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const circlesApp = pgSchema("circles_app");

/**
 * Which earlier message a message answers. Mirrors
 * operations/migrations/0069_circles_message_replies_reactions.sql.
 */
export const messageReplies = circlesApp.table(
  "messageReplies",
  {
    messageId: integer("messageId").primaryKey(),
    replyToId: integer("replyToId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("message_replies_reply_to_idx").on(table.replyToId),
    check("message_replies_not_self_check", sql`${table.messageId} <> ${table.replyToId}`),
  ],
);

/** One emoji reaction per person per message (changing it replaces the previous one). */
export const messageReactions = circlesApp.table(
  "messageReactions",
  {
    messageId: integer("messageId").notNull(),
    userId: integer("userId").notNull(),
    emoji: varchar("emoji", { length: 16 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.userId] }),
    index("message_reactions_message_idx").on(table.messageId),
  ],
);
