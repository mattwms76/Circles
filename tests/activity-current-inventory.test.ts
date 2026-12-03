import { describe, expect, it } from "vitest";
const { currentAuditInventory } = await import(
  new URL("../scripts/circles-supabase-security-audit.mjs", import.meta.url)
    .href
);
const { REQUIRED_APPLICATION_COLUMNS } = await import(
  new URL("../scripts/recover-api.mjs", import.meta.url).href
);
const { LEGACY_TABLE_NAMES } = await import(
  new URL("../scripts/supabase-data-manifest.mjs", import.meta.url).href
);

describe("active Activity Inbox schema inventory", () => {
  it("adds PostgreSQL-only tables without rewriting the historical source inventory", () => {
    const current = currentAuditInventory(
      REQUIRED_APPLICATION_COLUMNS,
      LEGACY_TABLE_NAMES,
    );
    expect(LEGACY_TABLE_NAMES).toHaveLength(21);
    expect(LEGACY_TABLE_NAMES).not.toContain("activityItems");
    // 39 + circleBans + postShares (0047) + circleMemberAudit (0049)
    // + liveViewerMutes and scheduledStreams (0052) + teenGraduationChoices and teenGraduationReminders (0053)
    // + safetyReportAttempts (0056).
    // + postVideoPosters (0058).
    expect(current).toHaveLength(48);
    expect(current).toEqual(
      expect.arrayContaining([
        "activityItems",
        "activityPreferences",
        "activityCirclePreferences",
        "moderationAppeals",
        "mediaDeletionJobs",
        "devicePushTokens",
        "safetyReportAttempts",
      ]),
    );
    expect(current).not.toContain("_dataMigrations");
  });
  it("fails closed if the current contract loses legacy objects or the import marker", () => {
    expect(() => currentAuditInventory({ users: ["id"] }, ["users"])).toThrow();
    expect(() =>
      currentAuditInventory({ _dataMigrations: ["key"] }, ["users"]),
    ).toThrow();
    expect(() => currentAuditInventory({ _dataMigrations: [] }, [])).toThrow();
  });
});
