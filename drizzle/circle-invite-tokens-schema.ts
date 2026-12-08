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
 * Opaque invite codes for circle deep-link landing pages.
 * Mirrors operations/migrations/0074 (prepared; the server probes and skips until applied).
 */
export const circleInviteTokens = circlesApp.table(
  "circleInviteTokens",
  {
    id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
    circleId: integer("circleId").notNull(),
    createdBy: integer("createdBy").notNull(),
    code: varchar("code", { length: 32 }).notNull(),
    maxUses: integer("maxUses").notNull().default(50),
    useCount: integer("useCount").notNull().default(0),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "circle_invite_tokens_code_check",
      sql`${table.code} ~ '^[A-Za-z0-9_-]{8,32}$'`,
    ),
    check(
      "circle_invite_tokens_uses_check",
      sql`${table.maxUses} BETWEEN 1 AND 500 AND ${table.useCount} >= 0 AND ${table.useCount} <= ${table.maxUses}`,
    ),
  ],
);
