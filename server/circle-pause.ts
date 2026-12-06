import { integer, pgSchema, text, varchar } from "drizzle-orm/pg-core";
import { circlePrivacy } from "../drizzle/schema";
import { apiError } from "./api-error";

/**
 * Call only with a fresh source value while holding the circle parent row lock.
 * Missing/partial schema or malformed fixture values never certify admission.
 * This is deliberately separate from membership/read/moderation/cleanup policy.
 */
export function assertCircleActivityAllowed(paused: unknown): void {
  if (typeof paused !== "boolean") {
    apiError("PRECONDITION_FAILED", "Circle activity status is unavailable.");
  }
  if (paused) {
    apiError(
      "FORBIDDEN",
      "This circle is paused. New posts, comments and live activity are unavailable.",
    );
  }
}

// Drizzle enumerates defaulted columns during INSERT. The canonical schema must
// keep paused for exact catalogs/reads, but runtime must never INSERT that field.
// This private physical projection is not a second exported migration table.
const circleInsertTarget = pgSchema("circles_app").table("circles", {
  id: integer("id").generatedByDefaultAsIdentity().notNull(),
  ownerId: integer("ownerId").notNull(),
  name: varchar("name", { length: 140 }).notNull(),
  description: text("description").notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  privacy: circlePrivacy("privacy").notNull(),
  image: varchar("image", { length: 2048 }).notNull(),
  color: varchar("color", { length: 32 }).notNull(),
  space: varchar("space", { length: 8 }),
});

/** Parent replaces only the circle-create INSERT target/returning projection. */
export function circleRuntimeInsertProjection() {
  return circleInsertTarget;
}
