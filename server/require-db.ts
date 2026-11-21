import type { CirclesDatabase } from "./db";
import { getDb } from "./db";
import {
  DatabaseUnavailableError,
  getDatabaseUnavailableReason,
} from "./db-errors";

/**
 * The preferred way to obtain the database: returns it, or throws the one typed
 * `DatabaseUnavailableError` (with a non-sensitive `reason`) that the tRPC layer maps to a
 * 503 in a single place. Services use this instead of `getDb()` plus a hand-written null
 * branch, so "the database is down" has exactly one failure path.
 */
export async function requireDb(): Promise<CirclesDatabase> {
  const db = await getDb();
  if (!db) {
    throw new DatabaseUnavailableError(
      getDatabaseUnavailableReason() ?? "configuration_invalid",
    );
  }
  return db;
}
