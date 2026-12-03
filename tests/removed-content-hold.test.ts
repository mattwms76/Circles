import { describe, expect, it } from "vitest";
import {
  isRemovedContentAppealOpen,
  PURGEABLE_TAKEDOWN_TARGET_TYPES,
  REMOVED_CONTENT_HOLD_DAYS,
  removedContentHoldDaysLeft,
  removedContentPurgeAfter,
} from "../shared/removed-content-hold";
import { defaultMaintenanceJobs } from "../server/maintenance-scheduler";
import { readFileSync } from "node:fs";

const NOW = new Date("2026-12-03T12:00:00.000Z");
const days = (n: number) =>
  new Date(NOW.getTime() + n * 86_400_000).toISOString();

describe("removed content hold rule", () => {
  it("holds for 90 days", () => {
    expect(REMOVED_CONTENT_HOLD_DAYS).toBe(90);
    expect(removedContentPurgeAfter(NOW).toISOString()).toBe(days(90));
    expect(PURGEABLE_TAKEDOWN_TARGET_TYPES).toEqual(["post", "story"]);
  });

  it("opens the appeal window only while held and before purgeAfter", () => {
    expect(isRemovedContentAppealOpen(null, NOW)).toBe(false);
    expect(
      isRemovedContentAppealOpen({ purgeAfter: days(1), purgedAt: null }, NOW),
    ).toBe(true);
    expect(
      isRemovedContentAppealOpen(
        { purgeAfter: NOW.toISOString(), purgedAt: null },
        NOW,
      ),
    ).toBe(false);
    expect(
      isRemovedContentAppealOpen({ purgeAfter: days(-1), purgedAt: null }, NOW),
    ).toBe(false);
    expect(
      isRemovedContentAppealOpen(
        { purgeAfter: days(5), purgedAt: days(-1) },
        NOW,
      ),
    ).toBe(false);
  });

  it("counts whole days left, rounded up, and never below zero", () => {
    expect(
      removedContentHoldDaysLeft({ purgeAfter: days(90), purgedAt: null }, NOW),
    ).toBe(90);
    expect(
      removedContentHoldDaysLeft(
        { purgeAfter: days(0.2), purgedAt: null },
        NOW,
      ),
    ).toBe(1);
    expect(
      removedContentHoldDaysLeft({ purgeAfter: days(-3), purgedAt: null }, NOW),
    ).toBe(0);
    expect(
      removedContentHoldDaysLeft(
        { purgeAfter: days(3), purgedAt: days(-1) },
        NOW,
      ),
    ).toBe(0);
    expect(removedContentHoldDaysLeft(null, NOW)).toBe(0);
  });

  it("matches the migration default and backfill", () => {
    const sql = readFileSync(
      new URL(
        "../operations/migrations/0060_circles_removed_content_hold.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(sql).toContain(`interval '${REMOVED_CONTENT_HOLD_DAYS} days'`);
    expect(sql).toContain(
      `SET "purgeAfter" = "createdAt" + interval '90 days'`,
    );
    expect(sql).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(sql).toContain("-- Rollback");
    expect(sql).toContain("content_takedowns_purge_due_idx");
  });
});

describe("removed content purge job", () => {
  it("runs daily, without the storage operator, batch-limited, with an early first run", () => {
    const job = defaultMaintenanceJobs({}).find(
      (candidate) => candidate.name === "removedContentPurge",
    );
    expect(job).toMatchObject({
      requiresDeletion: false,
      intervalMs: 86_400_000,
      lockKey: "circles.maintenance.removed-content-purge.v1",
    });
    expect(job?.initialDelayMs).toBeLessThan(job!.intervalMs);
    const custom = defaultMaintenanceJobs({
      CIRCLES_REMOVED_CONTENT_PURGE_INTERVAL_SECONDS: "3600",
    }).find((candidate) => candidate.name === "removedContentPurge");
    expect(custom?.intervalMs).toBe(3_600_000);
  });
});
