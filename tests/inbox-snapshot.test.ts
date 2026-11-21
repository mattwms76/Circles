import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isInboxSnapshot } from "../shared/inbox-pagination";
import { conversationsPageInput } from "../server/social-router";
import { DATABASE_READINESS_SQL } from "../server/_core/database-contracts";

const scope = "a".repeat(64);
const cursor = {
  snapshot: "10:20:12,15",
  scope,
  messageCeiling: 100,
  conversationCeiling: 30,
  activityId: 95,
  id: 20,
};

describe("SOC-03 bounded full insertion snapshot continuation", () => {
  it.each([
    "10:20:12,15",
    "10:20:",
    "4294967297:4294967300:4294967298",
    "9223372036854775806:9223372036854775807:",
  ])("accepts canonical full-XID snapshot %s", (snapshot) => {
    expect(isInboxSnapshot(snapshot)).toBe(true);
    expect(
      conversationsPageInput.safeParse({ cursor: { ...cursor, snapshot } })
        .success,
    ).toBe(true);
  });
  it.each([
    undefined,
    null,
    "",
    "0:1:",
    "20:10:",
    "10:20:20",
    "10:20:9",
    "10:20:12,12",
    "10:20:15,12",
    "-1:20:",
    "10:20:;select",
    "10:20:12:",
    "9223372036854775807:9223372036854775808:",
    "1:10000:" + Array.from({ length: 513 }, (_, i) => i + 1).join(","),
    "1".repeat(8193),
  ])(
    "rejects malformed or oversized snapshot without a SQL cast (%s)",
    (snapshot) => {
      expect(isInboxSnapshot(snapshot)).toBe(false);
      expect(
        conversationsPageInput.safeParse({ cursor: { ...cursor, snapshot } })
          .success,
      ).toBe(false);
    },
  );
  it("keeps rollout explicit and requires both physical fields before readiness", () => {
    expect(DATABASE_READINESS_SQL).toContain(
      "'conversations'::pg_catalog.name, 'inboxCreatedXid'::pg_catalog.name, 'bigint'::pg_catalog.text, true",
    );
    expect(DATABASE_READINESS_SQL).toContain(
      "'messages'::pg_catalog.name, 'inboxCreatedXid'::pg_catalog.name, 'bigint'::pg_catalog.text, true",
    );
    const runner = readFileSync("scripts/run-circle-home-e2e.py", "utf8");
    expect(runner).toContain("0026_circles_inbox_snapshot.sql");
    expect(runner).toContain("0027_circles_ops_inbox_snapshot_health.sql");
    expect(runner).toContain(
      'fail("Inbox fixtures require the complete schema/health pair")',
    );
  });
});
