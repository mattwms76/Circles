import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgSchema,
  primaryKey,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");

/** An event a circle owner or moderator schedules. Mirrors operations/migrations/0070. */
export const circleEvents = circlesApp.table(
  "circleEvents",
  {
    id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
    circleId: integer("circleId").notNull(),
    creatorId: integer("creatorId").notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    description: varchar("description", { length: 2000 }).notNull().default(""),
    location: varchar("location", { length: 200 }).notNull().default(""),
    startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
    endsAt: timestamp("endsAt", { withTimezone: true }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("circle_events_circle_starts_idx").on(table.circleId, table.startsAt),
    check(
      "circle_events_title_check",
      sql`pg_catalog.length(pg_catalog.btrim(${table.title})) > 0`,
    ),
    check(
      "circle_events_ends_after_starts_check",
      sql`${table.endsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`,
    ),
  ],
);

/** One reply per member per event. */
export const circleEventRsvps = circlesApp.table(
  "circleEventRsvps",
  {
    eventId: integer("eventId").notNull(),
    userId: integer("userId").notNull(),
    status: varchar("status", { length: 8 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.userId] }),
    index("circle_event_rsvps_user_idx").on(table.userId),
    check(
      "circle_event_rsvps_status_check",
      sql`${table.status} IN ('going', 'maybe', 'no')`,
    ),
  ],
);
