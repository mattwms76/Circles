/**
 * Database-unavailability error types. Kept in a module with no imports so every layer
 * (tRPC, auth, services) can recognise the failure without loading the database client.
 */

/** Why the application database could not be used. Never carries connection material. */
type DatabaseUnavailableReason =
  "configuration_invalid" | "connection_failed" | "query_failed";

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

/**
 * Extracts a 5-character PostgreSQL SQLSTATE code from an error or its `.cause` chain.
 * Drizzle ORM wraps driver errors inside `DrizzleQueryError.cause`, so top-level `.code`
 * checks miss real database errors unless `.cause` is traversed.
 */
export function pgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current !== "object") return undefined;
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export function isPostgresUniqueViolation(error: unknown): boolean {
  return pgErrorCode(error) === "23505";
}
