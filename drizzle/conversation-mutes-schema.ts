import { index, integer, pgSchema, primaryKey, timestamp } from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");

/**
 * A person's mute for one conversation: pushes for new messages are skipped, nothing else changes.
 * Mirrors operations/migrations/0066_circles_conversation_mutes.sql (prepared, not applied).
 */
export const conversationMutes = circlesApp.table(
  "conversationMutes",
  {
    userId: integer("userId").notNull(),
    conversationId: integer("conversationId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.conversationId] }),
    index("conversation_mutes_conversation_idx").on(table.conversationId),
  ],
);
