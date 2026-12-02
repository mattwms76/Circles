import {
  index,
  integer,
  pgSchema,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");

/**
 * A teen's decision about one circle they own: move it to Adult Space after their 18th birthday,
 * or leave it behind. Mirrors operations/migrations/0053_circles_teen_graduation.sql.
 */
export const teenGraduationChoices = circlesApp.table(
  "teenGraduationChoices",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    userId: integer("userId").notNull(),
    circleId: integer("circleId").notNull(),
    choice: varchar("choice", { length: 8 }).$type<"move" | "leave">().notNull(),
    decidedAt: timestamp("decidedAt", { withTimezone: true }).defaultNow().notNull(),
    movedCircleId: integer("movedCircleId"),
    movedAt: timestamp("movedAt", { withTimezone: true }),
  },
  (table) => [
    unique("teen_graduation_user_circle_unique").on(table.userId, table.circleId),
    index("teen_graduation_user_idx").on(table.userId),
  ],
);

/** One row per teen once their graduation reminder has gone out. Mirrors migration 0053. */
export const teenGraduationReminders = circlesApp.table(
  "teenGraduationReminders",
  {
    userId: integer("userId").primaryKey(),
    sentAt: timestamp("sentAt", { withTimezone: true }).defaultNow().notNull(),
  },
);
