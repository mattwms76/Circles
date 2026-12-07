import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgSchema,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");

/**
 * A description of a post's photo or video for screen readers. Mirrors
 * operations/migrations/0068_circles_post_media_alts.sql (applied live 7 Dec 2026).
 */
export const postMediaAlts = circlesApp.table(
  "postMediaAlts",
  {
    postId: integer("postId").primaryKey(),
    alt: varchar("alt", { length: 1000 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "post_media_alts_alt_check",
      sql`pg_catalog.length(pg_catalog.btrim(${table.alt})) > 0`,
    ),
  ],
);
