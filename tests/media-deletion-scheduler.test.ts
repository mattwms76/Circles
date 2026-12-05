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
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge } = await import("../server/age-service");
const { accountRouter } = await import("../server/account-router");
const {
  defaultMaintenanceJobs,
  maintenanceJobsEnabled,
  physicalDeletionAvailable,
  runMaintenanceJob,
  startMaintenanceScheduler,
} = await import("../server/maintenance-scheduler");
const { registerStorageOperatorDelete } = await import("../server/storage");

describe("maintenance scheduler configuration", () => {
  it("is on only in production unless explicitly overridden", () => {
    expect(maintenanceJobsEnabled({ NODE_ENV: "production" })).toBe(true);
    expect(maintenanceJobsEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(maintenanceJobsEnabled({})).toBe(false);
    expect(
      maintenanceJobsEnabled({
        NODE_ENV: "production",
        CIRCLES_MAINTENANCE_JOBS: "off",
      }),
    ).toBe(false);
    expect(
      maintenanceJobsEnabled({
        NODE_ENV: "development",
        CIRCLES_MAINTENANCE_JOBS: "on",
      }),
    ).toBe(true);
  });

  it("clamps intervals to at least a minute and uses sane defaults", () => {
    const jobs = defaultMaintenanceJobs({
      CIRCLES_MEDIA_DELETION_INTERVAL_SECONDS: "1",
    });
    const deletion = jobs.find((job) => job.name === "mediaDeletion");
    const reclamation = jobs.find((job) => job.name === "uploadReclamation");
    expect(deletion?.intervalMs).toBe(60_000);
    expect(reclamation?.intervalMs).toBe(3_600_000);
    expect(
      defaultMaintenanceJobs({}).find((job) => job.name === "mediaDeletion")
        ?.intervalMs,
    ).toBe(300_000);
  });

  it("does nothing, and says so, until a storage operator can really delete", async () => {
    const run = vi.fn(async () => ({}));
    const outcome = await runMaintenanceJob(
      {
        name: "mediaDeletion",
        requiresDeletion: true,
        intervalMs: 60_000,
        lockKey: "k",
        run,
      },
      { deletionAvailable: () => false },
    );
    expect(outcome).toEqual({
      status: "skipped",
      reason: "deletion_unavailable",
    });
    expect(run).not.toHaveBeenCalled();
    expect(physicalDeletionAvailable()).toBe(false);
  });

  it("still runs reclamation without a storage operator, so charges stay visible", async () => {
    // Regression: the deletion gate wrapped every job, so an unconfigured deployment
    // never ran reclamation at all and abandoned uploads stayed charged with nothing
    // looking at them.
    const run = vi.fn(async () => ({ examined: 3, deletionUnavailable: 3 }));
    seam.db = {
      transaction: async (body: (tx: unknown) => unknown) =>
        body({ execute: async () => ({ rows: [{ locked: true }] }) }),
    };
    const outcome = await runMaintenanceJob(
      {
        name: "uploadReclamation",
        requiresDeletion: false,
        intervalMs: 60_000,
        lockKey: "k",
        run,
      },
      { deletionAvailable: () => false },
    );
    expect(outcome).toEqual({
      status: "ok",
      counts: { examined: 3, deletionUnavailable: 3 },
    });
    expect(run).toHaveBeenCalled();
    seam.db = null;
  });

  it("declares which jobs genuinely need the storage operator", () => {
    const jobs = defaultMaintenanceJobs({});
    const deletion = jobs.find((job) => job.name === "mediaDeletion");
    const reclamation = jobs.find((job) => job.name === "uploadReclamation");
    expect(deletion?.requiresDeletion).toBe(true);
    expect(reclamation?.requiresDeletion).toBe(false);
  });

  it("returns null (starts nothing) when disabled", () => {
    expect(startMaintenanceScheduler({ env: { NODE_ENV: "test" } })).toBeNull();
  });
});

function dobYearsAgo(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

describe.skipIf(!hasSafetyPostgres)(
  "a deleted account's stored file ends up physically deleted (real PostgreSQL)",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const key =
      "social-encrypted/1/00000000-0000-4000-8000-000000000001.jpg.enc";
    const deleted: string[] = [];

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      registerStorageOperatorDelete(undefined);
      vi.unstubAllEnvs();
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      deleted.length = 0;
      await fixture.pool.query(
        'truncate circles_app.users, circles_app."mediaDeletionJobs" restart identity cascade',
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name,email) values (1,'synthetic-1','Leaver','l@example.test')`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) values (1,'Leaver','leaver','','')`,
      );
      await confirmAge(1, dobYearsAgo(30));
      await fixture.pool.query(
        `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes) values (1,$1,$2,'image/jpeg',100)`,
        [key, `/media/${key}`],
      );
    }, 60_000);

    const deleteLeaver = () =>
      accountRouter
        .createCaller({
          user: { id: 1, role: "user", openId: "synthetic-1" } as never,
          req: { headers: {}, protocol: "https" } as never,
          res: {
            clearCookie: () => undefined,
            cookie: () => undefined,
          } as never,
        })
        .delete({ confirm: "DELETE", confirmEmail: "l@example.test" });
    const drainJob = defaultMaintenanceJobs({}).find(
      (job) => job.name === "mediaDeletion",
    );

    it("queues the file on deletion and removes it once a storage operator is configured", async () => {
      await deleteLeaver();
      const queued = await fixture.pool.query(
        `select "storageKey", status from circles_app."mediaDeletionJobs"`,
      );
      expect(queued.rows).toEqual([{ storageKey: key, status: "pending" }]);

      // Without a storage operator the runner is inert and the job stays queued.
      expect(await runMaintenanceJob(drainJob!)).toEqual({
        status: "skipped",
        reason: "deletion_unavailable",
      });
      expect(deleted).toEqual([]);

      vi.stubEnv("CIRCLES_STORAGE_OPERATOR_KEY", "synthetic-operator-key");
      registerStorageOperatorDelete(async ({ storageKey }) => {
        deleted.push(storageKey);
        return { deleted: true };
      });
      const outcome = await runMaintenanceJob(drainJob!);
      expect(outcome).toMatchObject({ status: "ok", counts: { confirmed: 1 } });
      expect(deleted).toEqual([key]);
      const done = await fixture.pool.query(
        `select status from circles_app."mediaDeletionJobs" where "storageKey"=$1`,
        [key],
      );
      expect(done.rows).toEqual([{ status: "confirmed" }]);
    });

    it("does not run the same job twice at once across instances", async () => {
      vi.stubEnv("CIRCLES_STORAGE_OPERATOR_KEY", "synthetic-operator-key");
      registerStorageOperatorDelete(async () => ({ deleted: true }));
      const hold = await fixture.pool.connect();
      try {
        await hold.query(
          `select pg_advisory_lock(hashtextextended('circles.maintenance.media-deletion.v1', 0))`,
        );
        // A transaction-scoped try-lock cannot take a key already held at session level.
        expect(await runMaintenanceJob(drainJob!)).toEqual({
          status: "skipped",
          reason: "lock_held",
        });
      } finally {
        await hold.query("select pg_advisory_unlock_all()");
        hold.release();
      }
    });
  },
);
