/**
 * Database-unavailability error types. Kept in a module with no imports so every layer
 * (tRPC, auth, services) can recognise the failure without loading the database client.
 */

/** Why the application database could not be used. Never carries connection material. */
export type DatabaseUnavailableReason =
  | "configuration_invalid"
  | "connection_failed"
  | "query_failed";

/**
 * The one typed "database unavailable" error. Database errors are intentionally generic so
 * connection material cannot reach API logs or clients; `reason` is a fixed, non-sensitive
 * category that operators can log. The tRPC layer turns this into a 503 in one place.
 */
export class DatabaseUnavailableError extends Error {
  readonly reason: DatabaseUnavailableReason;
  constructor(reason: DatabaseUnavailableReason = "connection_failed") {
    super("PostgreSQL database is unavailable");
    this.name = "DatabaseUnavailableError";
    this.reason = reason;
  }
}

export function isDatabaseUnavailableError(
  error: unknown,
): error is DatabaseUnavailableError {
  return error instanceof DatabaseUnavailableError;
}

let lastUnavailableReason: DatabaseUnavailableReason | null = null;

/** Called by the database module whenever it learns why the database cannot be used. */
export function recordDatabaseUnavailableReason(
  reason: DatabaseUnavailableReason | null,
): void {
  lastUnavailableReason = reason;
}

/** Reason the last `getDb()` attempt failed, or null when the database is configured. */
export function getDatabaseUnavailableReason(): DatabaseUnavailableReason | null {
  return lastUnavailableReason;
}
