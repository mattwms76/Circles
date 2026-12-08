import { sql } from "drizzle-orm";
import { check, integer, pgSchema, timestamp, varchar } from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");

/**
 * Opt-in authenticator-app secrets for member accounts.
 * Mirrors operations/migrations/0075 (prepared; the server probes and skips until applied).
 */
export const memberTotp = circlesApp.table(
  "memberTotp",
  {
    userId: integer("userId").primaryKey(),
    secret: varchar("secret", { length: 64 }).notNull(),
    verifiedAt: timestamp("verifiedAt", { withTimezone: true }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "member_totp_secret_check",
      sql`${table.secret} ~ '^[A-Z2-7]{16,64}$'`,
    ),
  ],
);
