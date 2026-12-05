import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const fixture = readFileSync("scripts/run-email-auth-http-e2e.mjs", "utf8");

describe("D7 current email HTTP fixture prerequisites", () => {
  it("replays actual age and database-ordered auth migrations in prerequisite order", () => {
    const age = fixture.indexOf(
      '"operations/migrations/0037_circles_age_spaces.sql"',
    );
    const auth = fixture.indexOf(
      '"operations/migrations/0062_circles_auth_age_erasure.sql"',
    );
    expect(age).toBeGreaterThan(0);
    expect(auth).toBeGreaterThan(age);
    expect(fixture).toContain(
      'await admin.query(await readFile(join(PROJECT_ROOT, migration), "utf8"))',
    );
  });

  it("keeps explicit migration owner approval inside the disposable schema setup", () => {
    const setup = fixture.indexOf("async function applyFixtureSchema(admin)");
    const replay = fixture.indexOf(
      "for (const migration of FIXTURE_MIGRATIONS)",
      setup,
    );
    expect(setup).toBeGreaterThan(0);
    expect(replay).toBeGreaterThan(setup);
    expect(fixture.slice(setup, replay)).toContain(
      "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
    );
    expect(fixture).toContain('const LOOPBACK_HOST = "127.0.0.1"');
    expect(fixture).toContain("const RESERVED_PORTS = new Set([3000, 8081])");
  });

  it("labels selected auth replay without claiming complete operational lineage", () => {
    expect(fixture).toContain(
      "selected auth-only 0037/0062 prerequisites; not full operational/admin/cron lineage",
    );
    expect(fixture).toContain("migration_count: FIXTURE_MIGRATIONS.length");
    expect(fixture).toContain('provider_boundary: "in-process-mock"');
    expect(fixture).toContain("production_writes: false");
  });
});
