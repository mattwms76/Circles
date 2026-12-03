import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

import {
  DatabaseUnavailableError,
  isPostgresUniqueViolation,
  pgErrorCode,
} from "../server/db-errors";
import { logWarning } from "../server/log";
import {
  consumeRateLimit,
  describeRateLimitStore,
  MemoryRateLimitStore,
  resetRateLimitsForTests,
} from "../server/rate-limit";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
vi.mock("../server/log", () => ({
  logWarning: vi.fn(),
  logError: vi.fn(),
  errorKind: () => "x",
}));

const MINUTE = 60_000;
const rule = (key = "k", limit = 3) => ({
  scope: "test",
  key,
  limit,
  windowMs: MINUTE,
});

describe("memory store", () => {
  it("counts per key, restarts the window, and never evicts a live budget when full", async () => {
    const store = new MemoryRateLimitStore(2);
    expect((await store.hit("a", MINUTE, 0)).attempts).toBe(1);
    expect((await store.hit("a", MINUTE, 10)).attempts).toBe(2);
    expect((await store.hit("b", MINUTE, 10)).attempts).toBe(1);
    // Full of live keys: a third key is rejected (fail closed), "a" keeps its count.
    expect((await store.hit("c", MINUTE, 20)).attempts).toBeGreaterThan(1e9);
    expect((await store.hit("a", MINUTE, 30)).attempts).toBe(3);
    // After the window the key restarts and old keys are pruned to make room.
    expect((await store.hit("a", MINUTE, MINUTE + 20)).attempts).toBe(1);
    expect((await store.hit("c", MINUTE, MINUTE + 30)).attempts).toBe(1);
    expect(store.size()).toBeLessThanOrEqual(2);
  });
});

describe("policy without a database", () => {
  beforeEach(() => {
    seam.db = null;
    resetRateLimitsForTests();
  });

  it("uses memory in development and says so", async () => {
    const env = { NODE_ENV: "development" } as NodeJS.ProcessEnv;
    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await consumeRateLimit(rule(), { environment: env }));
    }
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]!.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("fails closed in production with a typed error instead of silently using memory", async () => {
    const env = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
    await expect(
      consumeRateLimit(rule(), { environment: env }),
    ).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });

  it("rejects explicit per-process memory storage in production", async () => {
    const env = {
      NODE_ENV: "production",
      RATE_LIMIT_STORE: "memory",
    } as NodeJS.ProcessEnv;
    await expect(
      consumeRateLimit(rule(), { environment: env }),
    ).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });

  it("treats a malformed rule as limited, never unlimited", async () => {
    for (const bad of [
      { ...rule(), limit: 0 },
      { ...rule(), windowMs: 0 },
      { ...rule(), key: "" },
      { ...rule(), key: "x".repeat(300) },
    ]) {
      expect((await consumeRateLimit(bad)).allowed).toBe(false);
    }
  });
});

describe.skipIf(!hasSafetyPostgres)("database store (real PostgreSQL)", () => {
  let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
  beforeAll(async () => {
    fixture = await startSafetyPostgres();
    seam.db = fixture.db;
  }, 120_000);
  afterAll(async () => {
    seam.db = null;
    await fixture?.stop();
  }, 30_000);
  beforeEach(async () => {
    resetRateLimitsForTests();
    vi.mocked(logWarning).mockClear();
    await fixture.pool.query('truncate circles_app."rateLimitBuckets"');
  });

  it("counts exactly even when attempts arrive at the same moment", async () => {
    const env = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
    const decisions = await Promise.all(
      Array.from({ length: 10 }, () =>
        consumeRateLimit(rule("race", 4), { environment: env }),
      ),
    );
    expect(decisions.filter((d) => d.allowed)).toHaveLength(4);
    const row = await fixture.pool.query(
      'select attempts from circles_app."rateLimitBuckets" where "bucketKey" = $1',
      ["test:race"],
    );
    expect(row.rows[0].attempts).toBe(10);
  });

  it("is shared between callers and restarts the window after it has passed", async () => {
    const env = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
    for (let i = 0; i < 3; i += 1)
      await consumeRateLimit(rule("w"), { environment: env });
    expect(
      (await consumeRateLimit(rule("w"), { environment: env })).allowed,
    ).toBe(false);
    await fixture.pool.query(
      `update circles_app."rateLimitBuckets" set "windowStartedAt" = now() - interval '2 minutes' where "bucketKey" = 'test:w'`,
    );
    const fresh = await consumeRateLimit(rule("w"), { environment: env });
    expect(fresh).toMatchObject({ allowed: true, attempts: 1 });
  });

  it("fails closed in production when the shared counter table is missing", async () => {
    const env = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
    await fixture.pool.query(
      'alter table circles_app."rateLimitBuckets" rename to "rateLimitBucketsHidden"',
    );
    try {
      await expect(
        consumeRateLimit(rule("fb"), { environment: env }),
      ).rejects.toBeInstanceOf(DatabaseUnavailableError);
      expect(vi.mocked(logWarning)).not.toHaveBeenCalled();
      expect(describeRateLimitStore(env).fellBackToMemory).toBe(false);

      resetRateLimitsForTests();
      await expect(
        consumeRateLimit(rule("fb2"), {
          environment: { ...env, RATE_LIMIT_STORE: "database" },
        }),
      ).rejects.toThrow();
      resetRateLimitsForTests();
      await expect(
        consumeRateLimit(rule("armed"), {
          environment: { NODE_ENV: "production" },
        }),
      ).rejects.toBeInstanceOf(DatabaseUnavailableError);
    } finally {
      await fixture.pool.query(
        'alter table circles_app."rateLimitBucketsHidden" rename to "rateLimitBuckets"',
      );
    }
  });

  it("uses the warned memory fallback only in development when the shared table is missing", async () => {
    const env = { NODE_ENV: "development" } as NodeJS.ProcessEnv;
    await fixture.pool.query(
      'alter table circles_app."rateLimitBuckets" rename to "rateLimitBucketsHidden"',
    );
    try {
      await expect(
        consumeRateLimit(rule("dev-fb"), { environment: env }),
      ).resolves.toMatchObject({ allowed: true, attempts: 1 });
      expect(vi.mocked(logWarning)).toHaveBeenCalledTimes(1);
      expect(describeRateLimitStore(env).fellBackToMemory).toBe(true);

      // A development process pointed at Supabase cloud is armed: no memory fallback.
      resetRateLimitsForTests();
      await expect(
        consumeRateLimit(rule("armed-dev"), {
          environment: {
            NODE_ENV: "development",
            SUPABASE_DATABASE_URL:
              "postgresql://user:pass@aws-0-eu-west-1.pooler.supabase.com:6543/postgres",
          },
        }),
      ).rejects.toBeInstanceOf(DatabaseUnavailableError);
    } finally {
      await fixture.pool.query(
        'alter table circles_app."rateLimitBucketsHidden" rename to "rateLimitBuckets"',
      );
    }
  });

  it("goes back to the database after the retry delay once the table exists", async () => {
    const env = { NODE_ENV: "development" } as NodeJS.ProcessEnv;
    await fixture.pool.query(
      'alter table circles_app."rateLimitBuckets" rename to "rateLimitBucketsHidden"',
    );
    const t0 = Date.now();
    await consumeRateLimit(rule("rt"), { environment: env, now: t0 });
    await fixture.pool.query(
      'alter table circles_app."rateLimitBucketsHidden" rename to "rateLimitBuckets"',
    );
    await consumeRateLimit(rule("rt"), {
      environment: env,
      now: t0 + 6 * MINUTE,
    });
    expect(describeRateLimitStore(env).fellBackToMemory).toBe(false);
    const row = await fixture.pool.query(
      'select attempts from circles_app."rateLimitBuckets" where "bucketKey" = $1',
      ["test:rt"],
    );
    expect(row.rows[0].attempts).toBe(1);
  });

  it("extracts PostgreSQL SQLSTATE codes across nested Drizzle cause chains", () => {
    const driverError = Object.assign(new Error("duplicate key value"), {
      code: "23505",
    });
    const drizzleWrapped = new Error("Failed query", { cause: driverError });
    expect(pgErrorCode(driverError)).toBe("23505");
    expect(pgErrorCode(drizzleWrapped)).toBe("23505");
    expect(isPostgresUniqueViolation(drizzleWrapped)).toBe(true);
    expect(isPostgresUniqueViolation(new Error("plain"))).toBe(false);
    expect(pgErrorCode({ code: "not-a-sqlstate" })).toBeUndefined();
  });
});
