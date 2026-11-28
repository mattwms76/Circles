import {
  customType,
  index,
  integer,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { circles, posts, users } from "./schema";
import { circlesPublish } from "./post-publish-receipt-schema";

const bytea = customType<{ data: Buffer; default: false }>({
  dataType() {
    return "bytea";
  },
});

/** Ciphertext for uploads when managed object storage is not configured. */
export const mediaObjects = circlesPublish.table("mediaObjects", {
  key: varchar("key", { length: 512 }).primaryKey(),
  bytes: bytea("bytes").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// The legacy circles_publish."devicePushTokens" table (migration 0017) is intentionally no
// longer modelled here: push tokens live only in circles_app."devicePushTokens" (see
// drizzle/schema.ts). Migration 0041 copies any rows across; the old table is left in place.

export const circlePrompts = circlesPublish.table("circlePrompts", {
  circleId: integer("circleId")
    .primaryKey()
    .references(() => circles.id, { onDelete: "cascade" }),
  body: varchar("body", { length: 180 }).notNull(),
  updatedBy: integer("updatedBy")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  },
  (table) => [
    index("circle_prompts_updated_by_fk_idx").on(table.updatedBy),
  ],
);

export const promptPosts = circlesPublish.table("promptPosts", {
  postId: integer("postId")
    .primaryKey()
    .references(() => posts.id, { onDelete: "cascade" }),
  circleId: integer("circleId")
    .notNull()
    .references(() => circles.id, { onDelete: "cascade" }),
  promptBody: varchar("promptBody", { length: 180 }).notNull(),
  },
  (table) => [
    index("prompt_posts_circle_id_fk_idx").on(table.circleId),
  ],
);
