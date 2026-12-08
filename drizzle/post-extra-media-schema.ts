import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgSchema,
  primaryKey,
  smallint,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");

/**
 * Extra photos on a multi-photo post. The first photo stays on posts.media.
 * Mirrors operations/migrations/0077 (prepared; the server probes and skips until applied).
 */
export const postExtraMedia = circlesApp.table(
  "postExtraMedia",
  {
    postId: integer("postId").notNull(),
    position: smallint("position").notNull(),
    media: varchar("media", { length: 2048 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.position] }),
    check(
      "post_extra_media_position_check",
      sql`${table.position} BETWEEN 1 AND 9`,
    ),
    check(
      "post_extra_media_media_check",
      sql`${table.media} LIKE '/media/social-encrypted/%'`,
    ),
  ],
);

/** Maximum extra photos beyond the primary posts.media slot. */
export const POST_EXTRA_MEDIA_MAX = 9;
