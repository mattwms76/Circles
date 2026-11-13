import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const migration = readFileSync(
  new URL("../operations/migrations/0033_circles_stories.sql", import.meta.url),
  "utf8",
);
const scope = JSON.parse(
  readFileSync(
    new URL(
      "../operations/recovery/stories-backup-scope.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
describe("prepared Stories migration and recovery scope", () => {
  it("pins the exact SQL and keeps live/scheduler activation explicitly false", () => {
    expect(createHash("sha256").update(migration).digest("hex")).toBe(
      scope.migration.sha256,
    );
    expect(scope.activation.candidate_migration_applied).toBe(false);
    expect(scope.activation.scheduler_or_provider_activation).toBe(false);
    expect(scope.migration.core_table_count_changed).toBe(false);
    expect(scope.migration.existing_health_or_cron_changed).toBe(false);
  });
  it("uses DB-owned 24h timestamps and immutable column-level publication grants", () => {
    expect(migration).toContain(
      'CONSTRAINT stories_expiry_check CHECK ("expiresAt" = "createdAt" + interval \'24 hours\')',
    );
    expect(migration).toContain(
      'GRANT INSERT ("authorId", "circleId", "operationId", "payloadHash", text, media, "mediaType")',
    );
    expect(migration).toContain('GRANT UPDATE ("deletedAt")');
    expect(migration).toContain('GRANT INSERT ("storyId", "viewerId")');
    expect(migration).not.toMatch(
      /GRANT\s+(?:ALL|DELETE|TRUNCATE|INSERT,|UPDATE,)\s+ON/i,
    );
    expect(migration).not.toMatch(
      /cron\.(?:schedule|unschedule)|DROP\s+(?:TABLE|SCHEMA)/i,
    );
  });
  it("retains expired/tombstoned media without claiming erasure or a backup run", () => {
    expect(scope.expiry.lifetime_hours).toBe(24);
    expect(scope.expiry.view_or_retry_extends_expiry).toBe(false);
    expect(scope.evidence_limits.live_backup_verified).toBe(false);
    expect(scope.evidence_limits.live_restore_verified).toBe(false);
    expect(scope.relations.map((r: { name: string }) => r.name)).toEqual([
      "circles_stories.stories",
      "circles_stories.story_views",
    ]);
  });
});
