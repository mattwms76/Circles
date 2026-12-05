import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { circlesApp, circles, memberships, users } from "./schema";
export const circleInvites = circlesApp.table(
  "circleInvites",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    circleId: integer("circleId").notNull(),
    createdBy: integer("createdBy").notNull(),
    tokenHash: varchar("tokenHash", { length: 64 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    maxUses: integer("maxUses").notNull().default(10),
    uses: integer("uses").notNull().default(0),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "circleInvites_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "circleInvites_createdBy_fkey",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("circleInvites_tokenHash_key").on(table.tokenHash),
    index("circleInvites_circleId_idx").on(table.circleId, table.id),
    index("circleInvites_createdBy_idx").on(table.createdBy),
    check(
      "circleInvites_hash_check",
      sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "circleInvites_expiry_check",
      sql`${table.expiresAt} >= ${table.createdAt} + interval '300 seconds' AND ${table.expiresAt} <= ${table.createdAt} + interval '604800 seconds'`,
    ),
    check(
      "circleInvites_uses_check",
      sql`${table.maxUses} BETWEEN 1 AND 100 AND ${table.uses} BETWEEN 0 AND ${table.maxUses}`,
    ),
  ],
);
/** Unique actor-bound receipt: retries never consume twice or resurrect a left/removed membership. */
export const circleInviteAcceptances = circlesApp.table(
  "circleInviteAcceptances",
  {
    inviteId: integer("inviteId").notNull(),
    userId: integer("userId").notNull(),
    membershipId: integer("membershipId"),
    acceptedAt: timestamp("acceptedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("circleInviteAcceptances_invite_user_key").on(
      table.inviteId,
      table.userId,
    ),
    foreignKey({
      name: "circleInviteAcceptances_inviteId_fkey",
      columns: [table.inviteId],
      foreignColumns: [circleInvites.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "circleInviteAcceptances_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "circleInviteAcceptances_membershipId_fkey",
      columns: [table.membershipId],
      foreignColumns: [memberships.id],
    }).onDelete("set null"),
    index("circleInviteAcceptances_userId_idx").on(table.userId),
    index("circleInviteAcceptances_membershipId_idx").on(table.membershipId),
  ],
);
