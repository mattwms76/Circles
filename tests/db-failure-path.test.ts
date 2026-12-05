import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "The database is down" has one failure path: `requireDb()` (server/require-db.ts) throws the
 * typed DatabaseUnavailableError and the tRPC layer turns it into a 503. A server module that
 * calls `getDb()` and invents its own null branch is how the old code ended up reporting the
 * same outage as 412, 503 or "forbidden" depending on the file. Only the modules below may call
 * `getDb()` directly, each for a stated reason.
 */
const MAY_CALL_GET_DB: Record<string, string> = {
  "server/_core/google-identity.ts":
    "Private immutable Google mapping store answers typed unavailable on missing connection; no social-data fallback.",
  "server/_core/security-order.ts":
    "Private database security-order allocator answers typed unavailable on missing connection, never wall-clock fallback.",
  "server/db.ts": "Defines getDb.",
  "server/db-errors.ts": "Mentions getDb in a comment only.",
  "server/require-db.ts": "Defines requireDb, the single failure path.",
  "server/rate-limit.ts":
    "Chooses a store: memory is allowed in development, production fails closed with the typed error.",
  "server/_core/storageProxy.ts":
    "Plain HTTP route, not tRPC: answers 503 itself.",
  "server/_core/oauth-pending-state.ts":
    "Has its own typed OAuthPendingStateStoreUnavailableError for the OAuth callback.",
  "server/platform-settings.ts":
    "Feature-flag read that must report 'not ready' (fail closed), never throw.",
  "server/stories-readiness.ts":
    "Public status probe: reports ready=false rather than failing.",
  "server/private-media-store.ts":
    "Storage layer: reports a StorageOperationError that callers map for storage clients.",
};

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(join(dir, entry.name))
      : entry.name.endsWith(".ts")
        ? [join(dir, entry.name)]
        : [],
  );
}

describe("database failure path", () => {
  it("is requireDb() everywhere except the reviewed modules", () => {
    const offenders = walk("server")
      .filter((file) => /\bgetDb\(\)/.test(readFileSync(file, "utf8")))
      .filter((file) => !(file in MAY_CALL_GET_DB));
    expect(
      offenders,
      `These modules call getDb() directly. Use requireDb() from server/require-db.ts instead, or add the module to MAY_CALL_GET_DB with a reason: ${offenders.join(", ")}`,
    ).toEqual([]);
  });

  it("only lists modules that still call getDb()", () => {
    const stale = Object.keys(MAY_CALL_GET_DB).filter(
      (file) => !/\bgetDb\b/.test(readFileSync(file, "utf8")),
    );
    expect(stale).toEqual([]);
  });
});
