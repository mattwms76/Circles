import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { circles, users } from "./schema";
import type { StoryMediaType } from "../shared/stories";

/** Optional private schema: publication content is immutable; deletion retains retry tombstones. */
export const circlesStories = pgSchema("circles_stories");
export const stories = circlesStories.table(
  "stories",
  {
    id: integer("id").generatedAlwaysAsIdentity().notNull(),
    authorId: integer("authorId").notNull(),
    circleId: integer("circleId"),
    operationId: varchar("operationId", { length: 96 }).notNull(),
    payloadHash: varchar("payloadHash", { length: 64 }).notNull(),
    text: text("text").notNull(),
    media: varchar("media", { length: 2048 }),
    mediaType: varchar("mediaType", { length: 8 })
      .$type<StoryMediaType>()
      .notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .default(sql`pg_catalog.statement_timestamp()`)
      .notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true })
      .default(sql`pg_catalog.statement_timestamp() + interval '24 hours'`)
      .notNull(),
    deletedAt: timestamp("deletedAt", { withTimezone: true }),
    /** Age space of the author when the story was published. See posts.space. */
    space: varchar("space", { length: 8 }).$type<"teen" | "adult">(),
  },
  (table) => [
    primaryKey({ name: "stories_pkey", columns: [table.id] }),
    foreignKey({
      name: "stories_author_id_fkey",
      columns: [table.authorId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "stories_circle_id_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    unique("stories_author_operation_unique").on(
      table.authorId,
      table.operationId,
    ),
    index("stories_author_created_idx").on(
      table.authorId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index("stories_expires_idx").on(table.expiresAt, table.authorId),
    index("stories_media_idx")
      .on(table.media)
      .where(sql`${table.media} IS NOT NULL`),
    index("stories_circle_idx")
      .on(table.circleId)
      .where(sql`${table.circleId} IS NOT NULL`),
    check(
      "stories_operation_id_check",
      sql`${table.operationId} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'`,
    ),
    check(
      "stories_payload_hash_check",
      sql`${table.payloadHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "stories_expiry_check",
      sql`${table.expiresAt} = ${table.createdAt} + interval '24 hours'`,
    ),
    check(
      "stories_text_check",
      sql`pg_catalog.char_length(${table.text}) <= 2000`,
    ),
    check(
      "stories_content_check",
      sql`(${table.mediaType} = 'text' AND ${table.media} IS NULL AND pg_catalog.btrim(${table.text}) <> '') OR (${table.mediaType} IN ('photo', 'video') AND ${table.media} IS NOT NULL)`,
    ),
    check(
      "stories_media_check",
      sql`${table.media} IS NULL OR ${table.media} ~ '^/manus-storage/social-encrypted/[1-9][0-9]*/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(jpg|png|webp|mp4)\\.enc$'`,
    ),
    check(
      "stories_space_check",
      sql`${table.space} IS NULL OR ${table.space} IN ('teen', 'adult')`,
    ),
  ],
);
export const storyViews = circlesStories.table(
  "story_views",
  {
    storyId: integer("storyId").notNull(),
    viewerId: integer("viewerId").notNull(),
    watchedAt: timestamp("watchedAt", { withTimezone: true })
      .default(sql`pg_catalog.statement_timestamp()`)
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: "story_views_pkey",
      columns: [table.storyId, table.viewerId],
    }),
    foreignKey({
      name: "story_views_story_id_fkey",
      columns: [table.storyId],
      foreignColumns: [stories.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "story_views_viewer_id_fkey",
      columns: [table.viewerId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    index("story_views_viewer_idx").on(table.viewerId, table.storyId),
  ],
);

/** Restricted INSERT projections omit protected/default columns even when Drizzle enumerates them. */
const storiesInsertTarget = circlesStories.table("stories", {
  authorId: integer("authorId").notNull(),
  circleId: integer("circleId"),
  operationId: varchar("operationId", { length: 96 }).notNull(),
  payloadHash: varchar("payloadHash", { length: 64 }).notNull(),
  text: text("text").notNull(),
  media: varchar("media", { length: 2048 }),
  mediaType: varchar("mediaType", { length: 8 })
    .$type<StoryMediaType>()
    .notNull(),
  space: varchar("space", { length: 8 }).$type<"teen" | "adult">(),
});
const storyViewsInsertTarget = circlesStories.table("story_views", {
  storyId: integer("storyId").notNull(),
  viewerId: integer("viewerId").notNull(),
});
export function storiesInsertProjection() {
  return storiesInsertTarget;
}
export function storyViewsInsertProjection() {
  return storyViewsInsertTarget;
}
