import {
  check,
  date,
  foreignKey,
  integer,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { circlesApp, users } from "./schema";

/**
 * Server-held age record. The date of birth is private: it is never part of a client DTO and the
 * runtime role may only SELECT and INSERT these rows (migration 0037), so a stored date of birth
 * cannot be edited through the application. The Teen/Adult band is always derived from it, which
 * means a teen moves to Adult Space automatically on their 18th birthday.
 */
export const userAgeRecords = circlesApp.table(
  "userAgeRecords",
  {
    userId: integer("userId").primaryKey(),
    /** Null only for a refused (under-16) declaration; a child's date of birth is not kept. */
    dateOfBirth: date("dateOfBirth", { mode: "string" }),
    /** `accepted` or `refused_under_minimum`. */
    status: varchar("status", { length: 24 }).notNull(),
    /** Which verification provider produced this record, for example `self_declared`. */
    verificationMethod: varchar("verificationMethod", { length: 32 }).notNull(),
    /** `self_declared`, `verified`, or `pending`. Only the first two grant social access. */
    verificationStatus: varchar("verificationStatus", { length: 16 }).notNull(),
    declaredAt: timestamp("declaredAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "userAgeRecords_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    check(
      "user_age_records_status_check",
      sql`${table.status} IN ('accepted', 'refused_under_minimum')`,
    ),
    check(
      "user_age_records_verification_status_check",
      sql`${table.verificationStatus} IN ('self_declared', 'verified', 'pending')`,
    ),
    check(
      "user_age_records_dob_presence_check",
      sql`(${table.status} = 'accepted') = (${table.dateOfBirth} IS NOT NULL)`,
    ),
  ],
);

export type UserAgeRecord = typeof userAgeRecords.$inferSelect;
