import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  primaryKey,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { comments, messages, users } from "./schema";
import { circlesPublish } from "./post-publish-receipt-schema";

export const commentWriteReceipts = circlesPublish.table(
  "commentWriteReceipts",
  {
    actorId: integer("actorId").notNull(),
    operationId: varchar("operationId", { length: 96 }).notNull(),
    payloadHash: varchar("payloadHash", { length: 64 }).notNull(),
    parentId: integer("parentId").notNull(),
    contentId: integer("contentId"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .default(sql`pg_catalog.clock_timestamp()`)
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: "comment_write_receipts_pkey",
      columns: [table.actorId, table.operationId],
    }),
    foreignKey({
      name: "comment_write_receipts_actor_fkey",
      columns: [table.actorId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "comment_write_receipts_content_fkey",
      columns: [table.contentId],
      foreignColumns: [comments.id],
    }).onDelete("set null"),
    index("comment_write_receipts_content_idx").on(table.contentId),
  ],
);

export const messageWriteReceipts = circlesPublish.table(
  "messageWriteReceipts",
  {
    actorId: integer("actorId").notNull(),
    operationId: varchar("operationId", { length: 96 }).notNull(),
    payloadHash: varchar("payloadHash", { length: 64 }).notNull(),
    parentId: integer("parentId").notNull(),
    contentId: integer("contentId"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .default(sql`pg_catalog.clock_timestamp()`)
      .notNull(),
  },
  (table) => [
    primaryKey({
      name: "message_write_receipts_pkey",
      columns: [table.actorId, table.operationId],
    }),
    foreignKey({
      name: "message_write_receipts_actor_fkey",
      columns: [table.actorId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "message_write_receipts_content_fkey",
      columns: [table.contentId],
      foreignColumns: [messages.id],
    }).onDelete("set null"),
    index("message_write_receipts_content_idx").on(table.contentId),
  ],
);
