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

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/db")>()),
  getDb: async () => seam.db,
}));

const { confirmAge, getAgeStatus } = await import("../server/age-service");
const { upsertUserInTransaction } = await import("../server/db");
const { deleteAccount } = await import("../server/account-service");

function dobYearsAgo(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "under-16 refusals follow the sign-in email",
  () => {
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
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
    });

    async function signUp(openId: string, email: string): Promise<number> {
      await fixture.db.transaction((tx) =>
        upsertUserInTransaction(tx as never, { openId, email, name: openId }),
      );
      const { rows } = await fixture.pool.query(
        `select id from circles_app.users where "openId"=$1`,
        [openId],
      );
      return rows[0].id as number;
    }

    it("starts a new OAuth account refused when its email was refused before", async () => {
      const child = await signUp("email:child", "Kid@Example.com");
      await expect(confirmAge(child, dobYearsAgo(14))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      const again = await signUp("oauth:child", "kid@example.COM");
      await expect(getAgeStatus(again)).resolves.toEqual({ state: "refused" });
      await expect(confirmAge(again, dobYearsAgo(20))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("keeps the email refusal after the refused account is scrubbed", async () => {
      const child = await signUp("email:child2", "kid2@example.com");
      await expect(confirmAge(child, dobYearsAgo(13))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await deleteAccount(child, { confirmEmail: "kid2@example.com" });
      const { rows } = await fixture.pool.query(
        `select email from circles_app.users where id=$1`,
        [child],
      );
      expect(rows[0].email).toBeNull();

      const again = await signUp("oauth:child2", "KID2@example.com");
      await expect(confirmAge(again, dobYearsAgo(25))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("refuses at the age step an existing account that shares a refused email", async () => {
      // The second account existed before the first was refused, so sign-up could not catch it.
      const first = await signUp("email:a", "shared@example.com");
      const second = await signUp("oauth:a", "shared@example.com");
      await expect(confirmAge(first, dobYearsAgo(15))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(confirmAge(second, dobYearsAgo(30))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(getAgeStatus(second)).resolves.toEqual({ state: "refused" });
    });

    for (const first of ["refusal", "adult"] as const) {
      it(`serializes overlapping age steps with ${first} committing first`, async () => {
        const email = "race@example.com";
        const child = await signUp("email:r", email);
        const adult = await signUp("oauth:r", email);
        let enterVerifier!: () => void;
        const verifierEntered = new Promise<void>((resolve) => {
          enterVerifier = resolve;
        });
        let releaseVerifier!: () => void;
        const verifierGate = new Promise<void>((resolve) => {
          releaseVerifier = resolve;
        });
        // Finish the adult's initial transaction, but hold its final decision so
        // this exercises the refusal recheck AFTER verification, not just precheck.
        const adultResult = confirmAge(adult, dobYearsAgo(30), {
          verifier: {
            method: "self_declared",
            async verify() {
              enterVerifier();
              await verifierGate;
              return { status: "self_declared" };
            },
          },
        }).then(
          (value) => ({ value, error: null }),
          (error: unknown) => ({ value: null, error }),
        );
        const pending: Promise<unknown>[] = [adultResult];
        const blocker = await fixture.pool.connect();
        try {
          await verifierEntered;
          await blocker.query("BEGIN");
          await blocker.query(
            `SELECT pg_catalog.pg_advisory_xact_lock(
              pg_catalog.hashtextextended('circles.user-email:' || $1, 0))`,
            [email],
          );
          const { rows: holder } = await blocker.query(
            "SELECT pg_backend_pid() AS pid",
          );
          const holderPid = holder[0].pid as number;
          // Observe actual PostgreSQL lock waits, never infer commit order from
          // declaredAt (now() records transaction start, not commit).
          async function waitForWaiter(
            exclude: number[] = [],
          ): Promise<number> {
            let pid: number | undefined;
            await vi.waitFor(
              async () => {
                const { rows } = await fixture.pool.query(
                  `SELECT pid FROM pg_catalog.pg_stat_activity
                 WHERE datname = current_database()
                   AND wait_event_type = 'Lock' AND wait_event = 'advisory'
                   AND $1 = ANY(pg_catalog.pg_blocking_pids(pid))
                   AND NOT (pid = ANY($2::int[]))`,
                  [holderPid, exclude],
                );
                expect(rows).toHaveLength(1);
                pid = rows[0].pid as number;
              },
              { timeout: 5_000, interval: 10 },
            );
            return pid!;
          }
          const startRefusal = () => {
            const result = confirmAge(child, dobYearsAgo(14)).then(
              () => null,
              (error: unknown) => error,
            );
            pending.push(result);
            return result;
          };
          let refusalResult: Promise<unknown>;
          if (first === "refusal") {
            refusalResult = startRefusal();
          } else {
            releaseVerifier();
          }
          const firstPid = await waitForWaiter();
          if (first === "refusal") {
            releaseVerifier();
          } else {
            refusalResult = startRefusal();
          }
          const secondPid = await waitForWaiter([firstPid]);
          // A queued advisory-lock waiter blocks later incompatible waiters too.
          // This proves both operations overlap and fixes their serialization order.
          const { rows: queue } = await fixture.pool.query(
            "SELECT pg_catalog.pg_blocking_pids($1) AS blockers",
            [secondPid],
          );
          expect(queue[0].blockers).toContain(firstPid);
          await blocker.query("COMMIT");

          expect(await refusalResult!).toMatchObject({ code: "FORBIDDEN" });
          const result = await adultResult;
          if (first === "refusal") {
            expect(result.error).toMatchObject({ code: "FORBIDDEN" });
            expect(result.value).toBeNull();
            await expect(getAgeStatus(adult)).resolves.toEqual({
              state: "refused",
            });
          } else {
            expect(result.error).toBeNull();
            expect(result.value).toMatchObject({ state: "accepted" });
            await expect(getAgeStatus(adult)).resolves.toMatchObject({
              state: "accepted",
            });
          }
          const { rows } = await fixture.pool.query(
            `SELECT "userId", status FROM circles_app."userAgeRecords" ORDER BY "userId"`,
          );
          expect(rows).toEqual([
            { userId: child, status: "refused_under_minimum" },
            {
              userId: adult,
              status:
                first === "refusal" ? "refused_under_minimum" : "accepted",
            },
          ]);
        } finally {
          releaseVerifier();
          await blocker.query("ROLLBACK");
          blocker.release();
          await Promise.allSettled(pending);
        }
      }, 20_000);
    }

    it("stores only a hash of the email", async () => {
      const child = await signUp("email:h", "hash@example.com");
      await expect(confirmAge(child, dobYearsAgo(10))).rejects.toThrow();
      const { rows } = await fixture.pool.query(
        `select "emailHash" from circles_app."userAgeRecords" where "emailHash" is not null`,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].emailHash).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0].emailHash).not.toContain("hash@");
    });
  },
);
