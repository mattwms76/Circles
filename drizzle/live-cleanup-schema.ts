import {
  index,
  integer,
  pgSchema,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/** Mirrors 0063. Deliberately no cascade FKs; targets survive deletion. */
export const liveCleanupJobs = pgSchema("circles_app").table(
  "liveCleanupJobs",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    targetKey: varchar("targetKey", { length: 256 }).notNull(),
    streamId: integer("streamId").notNull(),
    room: varchar("room", { length: 96 }).notNull(),
    identity: varchar("identity", { length: 160 }),
    state: varchar("state", { length: 16 })
      .$type<"pending" | "leased" | "complete">()
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("nextAttemptAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    leaseUntil: timestamp("leaseUntil", { withTimezone: true }),
    claimToken: varchar("claimToken", { length: 64 }),
    errorCategory: varchar("errorCategory", { length: 32 }).$type<
      "provider_unavailable" | "provider_failure"
    >(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completedAt", { withTimezone: true }),
  },
  (table) => [
    unique("live_cleanup_target_unique").on(table.targetKey),
    index("live_cleanup_due_idx")
      .on(table.nextAttemptAt, table.id)
      .where(sql`${table.state} <> 'complete'`),
  ],
);
