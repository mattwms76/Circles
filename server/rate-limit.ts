import { sql } from "drizzle-orm";
import { getDb } from "./db";
import {
  DatabaseUnavailableError,
  getDatabaseUnavailableReason,
} from "./db-errors";
import { logWarning } from "./log";
import { securityControlsArmed } from "./_core/strict-runtime";

/**
 * The one rate limiter for limits that protect people (sign-in, data export).
 *
 * Counting happens in a store. In normal operation that is the database table
 * `circles_app."rateLimitBuckets"` (migration 0042): one atomic upsert per attempt, so the
 * count is exact across server instances and survives restarts. The in-memory store is an
 * explicit fallback, never a silent one:
 *   - `RATE_LIMIT_STORE=memory` selects it on purpose for local, single-instance development;
 *     production rejects this mode because it splits the protection budget by instance.
 *   - `RATE_LIMIT_STORE=database` never falls back: a missing table or database is an error.
 *   - unset: the database is used; if the table has not been installed yet, development logs one
 *     warning (`rate_limit.store_fallback`) and temporarily uses memory, retrying after five
 *     minutes. Production fails closed with `DatabaseUnavailableError` until the shared table is
 *     installed; it never silently weakens the limit to per-process storage.
 * Transport admission and the media work budget are different: they bound concurrency and CPU
 * of one process, so they stay per-process by design (see server/_core/index.ts).
 */

const RATE_LIMIT_KEY_MAX_LENGTH = 200;
const RATE_LIMIT_MEMORY_MAX_KEYS = 10_000;

type RateLimitHit = {
  /** Attempts in the current window, including this one. */
  attempts: number;
  /** Milliseconds until the window restarts. */
  retryAfterMs: number;
};

type RateLimitStore = {
  readonly kind: "database" | "memory";
  hit(key: string, windowMs: number, now: number): Promise<RateLimitHit>;
};

type MemoryEntry = { startedAt: number; attempts: number };

/** Bounded, pruned counters. When full of live keys it rejects rather than evicting a budget. */
export class MemoryRateLimitStore implements RateLimitStore {
  readonly kind = "memory" as const;
  private readonly entries = new Map<string, MemoryEntry>();

  constructor(private readonly maxKeys = RATE_LIMIT_MEMORY_MAX_KEYS) {}

  async hit(key: string, windowMs: number, now: number): Promise<RateLimitHit> {
    let entry = this.entries.get(key);
    if (entry && now - entry.startedAt >= windowMs) {
      this.entries.delete(key);
      entry = undefined;
    }
    if (!entry) {
      if (this.entries.size >= this.maxKeys) {
        this.prune(now, windowMs);
        if (this.entries.size >= this.maxKeys) {
          return { attempts: Number.MAX_SAFE_INTEGER, retryAfterMs: windowMs };
        }
      }
      entry = { startedAt: now, attempts: 0 };
      this.entries.set(key, entry);
    }
    entry.attempts += 1;
    return {
      attempts: entry.attempts,
      retryAfterMs: Math.max(0, entry.startedAt + windowMs - now),
    };
  }

  private prune(now: number, windowMs: number): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.startedAt >= windowMs) this.entries.delete(key);
    }
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

type RateLimitDatabase = {
  execute(query: ReturnType<typeof sql>): Promise<{ rows: unknown[] }>;
};

/** PostgreSQL `undefined_table`: migration 0042 has not been applied. */
function isMissingTable(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if ((current as { code?: unknown }).code === "42P01") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

class TableMissingError extends Error {
  constructor() {
    super("rateLimitBuckets table is not installed");
    this.name = "TableMissingError";
  }
}

/** Probability that a hit also deletes long-expired rows, so the table stays small. */
const PRUNE_PROBABILITY = 0.01;
const PRUNE_AFTER_HOURS = 24;

class DatabaseRateLimitStore implements RateLimitStore {
  readonly kind = "database" as const;

  constructor(private readonly db: RateLimitDatabase) {}

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    // The database clock decides when a window is over, so every instance agrees.
    let result;
    try {
      result = await this.db.execute(sql`
        INSERT INTO circles_app."rateLimitBuckets" AS bucket ("bucketKey", "windowStartedAt", "attempts")
        VALUES (${key}, now(), 1)
        ON CONFLICT ("bucketKey") DO UPDATE SET
          "windowStartedAt" = CASE
            WHEN bucket."windowStartedAt" <= now() - (${windowMs}::double precision * interval '1 millisecond')
              THEN now() ELSE bucket."windowStartedAt" END,
          "attempts" = CASE
            WHEN bucket."windowStartedAt" <= now() - (${windowMs}::double precision * interval '1 millisecond')
              THEN 1 ELSE bucket."attempts" + 1 END
        RETURNING
          "attempts",
          (extract(epoch FROM (bucket."windowStartedAt" + (${windowMs}::double precision * interval '1 millisecond') - now())) * 1000)::double precision AS "retryAfterMs"
      `);
    } catch (error) {
      if (isMissingTable(error)) throw new TableMissingError();
      throw error;
    }
    const row = result.rows[0] as
      { attempts: number | string; retryAfterMs: number | string } | undefined;
    if (!row) throw new DatabaseUnavailableError("query_failed");
    if (Math.random() < PRUNE_PROBABILITY) {
      void this.db
        .execute(
          sql`DELETE FROM circles_app."rateLimitBuckets" WHERE "windowStartedAt" < now() - (${PRUNE_AFTER_HOURS} * interval '1 hour')`,
        )
        .catch(() => undefined);
    }
    return {
      attempts: Number(row.attempts),
      retryAfterMs: Math.max(0, Number(row.retryAfterMs)),
    };
  }
}

const memoryStore = new MemoryRateLimitStore();
/** When the table was found missing; the database is tried again after this long. */
const FALLBACK_RETRY_MS = 5 * 60 * 1000;
let fellBackAt: number | null = null;

function configuredStore(
  environment: NodeJS.ProcessEnv,
): "database" | "memory" | "auto" {
  const value = environment.RATE_LIMIT_STORE?.trim().toLowerCase();
  return value === "database" || value === "memory" ? value : "auto";
}

/** Which store is in use, for health output and tests. */
export function describeRateLimitStore(
  environment: NodeJS.ProcessEnv = process.env,
): { configured: string; fellBackToMemory: boolean } {
  return {
    configured: configuredStore(environment),
    fellBackToMemory: fellBackAt !== null,
  };
}

/** Test hook: counters in memory start empty and the fallback flag resets. */
export function resetRateLimitsForTests(): void {
  memoryStore.clear();
  fellBackAt = null;
}

async function consumeFrom(
  store: RateLimitStore,
  key: string,
  windowMs: number,
  now: number,
): Promise<RateLimitHit> {
  return store.hit(key, windowMs, now);
}

async function hitWithPolicy(
  key: string,
  windowMs: number,
  now: number,
  environment: NodeJS.ProcessEnv,
): Promise<RateLimitHit> {
  const mode = configuredStore(environment);
  // In-memory limiting is a development convenience only: never in production, and never once
  // security controls are armed (for example a process pointed at Supabase cloud).
  const allowMemory =
    environment.NODE_ENV !== "production" &&
    !securityControlsArmed(environment);
  if (mode === "memory") {
    if (!allowMemory) {
      throw new DatabaseUnavailableError("configuration_invalid");
    }
    return consumeFrom(memoryStore, key, windowMs, now);
  }
  if (
    fellBackAt !== null &&
    (!allowMemory || now - fellBackAt >= FALLBACK_RETRY_MS)
  ) {
    fellBackAt = null;
  }
  if (allowMemory && fellBackAt !== null) {
    return consumeFrom(memoryStore, key, windowMs, now);
  }
  const db = await getDb();
  if (!db) {
    if (mode === "auto" && !securityControlsArmed(environment)) {
      return consumeFrom(memoryStore, key, windowMs, now);
    }
    throw new DatabaseUnavailableError(
      getDatabaseUnavailableReason() ?? "configuration_invalid",
    );
  }
  try {
    return await consumeFrom(
      new DatabaseRateLimitStore(db as unknown as RateLimitDatabase),
      key,
      windowMs,
      now,
    );
  } catch (error) {
    if (error instanceof TableMissingError && mode === "auto" && allowMemory) {
      fellBackAt = now;
      logWarning("rate_limit.store_fallback", {
        reason: "rateLimitBuckets_table_missing",
        migration: "0042_circles_rate_limit_buckets",
      });
      return consumeFrom(memoryStore, key, windowMs, now);
    }
    if (error instanceof TableMissingError && !allowMemory) {
      throw new DatabaseUnavailableError("query_failed");
    }
    throw error;
  }
}

type RateLimitRule = {
  /** Short stable name, e.g. "account-export". Part of the stored key. */
  scope: string;
  /** Who is limited. Must not be a raw email address or network address; pass a digest or id. */
  key: string;
  limit: number;
  windowMs: number;
};

type RateLimitDecision = {
  allowed: boolean;
  attempts: number;
  retryAfterSeconds: number;
};

/**
 * Counts one attempt against the rule and says whether it is within the limit. An attempt
 * over the limit is still counted, so hammering a limited key cannot shorten its own window.
 */
export async function consumeRateLimit(
  rule: RateLimitRule,
  options: { now?: number; environment?: NodeJS.ProcessEnv } = {},
): Promise<RateLimitDecision> {
  const storedKey = `${rule.scope}:${rule.key}`;
  if (
    !rule.scope ||
    !rule.key ||
    storedKey.length > RATE_LIMIT_KEY_MAX_LENGTH ||
    !Number.isFinite(rule.limit) ||
    rule.limit < 1 ||
    !(rule.windowMs > 0)
  ) {
    // A malformed rule must never become "unlimited".
    return { allowed: false, attempts: 0, retryAfterSeconds: 1 };
  }
  const hit = await hitWithPolicy(
    storedKey,
    rule.windowMs,
    options.now ?? Date.now(),
    options.environment ?? process.env,
  );
  return {
    allowed: hit.attempts <= rule.limit,
    attempts: hit.attempts,
    retryAfterSeconds: Math.max(1, Math.ceil(hit.retryAfterMs / 1000)),
  };
}
