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

    it("lets only one of two racing age steps on the same email through", async () => {
      const first = await signUp("email:r", "race@example.com");
      const second = await signUp("oauth:r", "race@example.com");
      const results = await Promise.allSettled([
        confirmAge(first, dobYearsAgo(14)),
        confirmAge(second, dobYearsAgo(30)),
      ]);
      // Under suite-wide load this race can resolve in either order. When it fails,
      // capture the actual outcome rather than reporting only "expected X to be Y".
      const diagnostics = () =>
        JSON.stringify(
          results.map((result) =>
            result.status === "fulfilled"
              ? { status: "fulfilled" }
              : {
                  status: "rejected",
                  reason:
                    result.reason instanceof Error
                      ? result.reason.message
                      : String(result.reason),
                },
          ),
        );
      expect(results[0].status, diagnostics()).toBe("rejected");
      await expect(getAgeStatus(first), diagnostics()).resolves.toEqual({
        state: "refused",
      });
      // The adult claim is accepted only when it committed before the refusal did.
      // `declaredAt` cannot witness that: it defaults to now(), which is
      // transaction_timestamp - the transaction's START. A transaction that starts
      // later can legitimately commit first, so comparing the two timestamps
      // asserts start order and fails under load while the behaviour is correct.
      // Assert the invariant the code actually guarantees instead: an email can
      // never end up with two age-confirmed accounts, and the second person lands
      // in exactly one of the two valid end states.
      const { rows } = await fixture.pool.query(
        `select "userId",status from circles_app."userAgeRecords"`,
      );
      const refusal = rows.find((row) => row.userId === first);
      const adult = rows.find((row) => row.userId === second);

      expect(refusal?.status).toBe("refused_under_minimum");
      expect(["accepted", "refused_under_minimum"]).toContain(adult?.status);
      // Commit order is deliberately not asserted. `declaredAt` defaults to now(),
      // which is the transaction's START: a refusal transaction that begins after
      // an acceptance commits can still record an earlier declaredAt, so the
      // timestamps cannot witness which claim committed first. The properties that
      // matter are the two above: the under-16 is refused, and the other account is
      // in exactly one of the two valid end states. Two age-confirmed accounts on
      // one email are impossible by design (one row per user, and the email
      // advisory lock serializes the decision).
    });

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
