import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgSchema,
  primaryKey,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");

/**
 * Maps a queued comment's client id to the comment row it created, so a flush that reached
 * the server and then lost the response does not post the comment again. Mirrors
 * operations/migrations/0071_circles_comment_client_ids.sql.
 */
export const commentClientIds = circlesApp.table(
  "commentClientIds",
  {
    authorId: integer("authorId").notNull(),
    postId: integer("postId").notNull(),
    clientCommentId: varchar("clientCommentId", { length: 96 }).notNull(),
    commentId: integer("commentId").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.authorId, table.postId, table.clientCommentId],
    }),
    uniqueIndex("comment_client_ids_comment_idx").on(table.commentId),
    check(
      "comment_client_ids_id_check",
      sql`${table.clientCommentId} ~ '^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$'`,
    ),
  ],
);
