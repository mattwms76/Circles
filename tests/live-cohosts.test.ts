import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIVE_COHOST_CAP } from "../server/live-cohost-store";

describe("live co-host contract", () => {
  it("prepares an owner-gated table with a three-seat cap", () => {
    const sql = readFileSync(
      new URL(
        "../operations/migrations/0078_circles_live_cohosts.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(sql).toContain("PREPARED, not applied");
    expect(sql).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(sql).toContain('circles_app."liveCoHosts"');
    expect(sql).toContain("LIVE_COHOST_CAP");
    expect(sql).toContain("status IN ('invited', 'active')");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("circles_app_runtime");
    expect(LIVE_COHOST_CAP).toBe(3);
  });
});
