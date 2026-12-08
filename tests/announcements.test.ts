import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import {
  parseActiveAnnouncements,
  readActiveAnnouncements,
  type AnnouncementExecutor,
} from "../server/announcements";

const item = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Maintenance",
  body: "Circles will be briefly unavailable.",
  severity: "warning",
  startsAt: "2026-12-08T09:00:00.000Z",
  endsAt: "2026-12-08T12:00:00.000Z",
};

describe("active announcements", () => {
  it("accepts the bounded reader payload", () => {
    expect(parseActiveAnnouncements([item])).toEqual([item]);
  });

  it("rejects a payload that is not the bounded list", () => {
    expect(
      parseActiveAnnouncements([
        { ...item, body: "<b>html</b>" + "x".repeat(500) },
      ]),
    ).toEqual([]);
    expect(parseActiveAnnouncements({ announcements: [item] })).toEqual([]);
    expect(parseActiveAnnouncements([item, item, item, item])).toEqual([]);
  });

  it("returns an empty list when the reader fails", async () => {
    const execute = vi.fn(async (_query: SQL) => {
      throw new Error("missing function");
    });
    const executor: AnnouncementExecutor = { execute };
    await expect(readActiveAnnouncements(executor)).resolves.toEqual([]);
  });

  it("loads on launch and foreground, and never on a timer", () => {
    const source = readFileSync(
      "components/platform-announcements.tsx",
      "utf8",
    );
    expect(source).toContain("useForegroundState");
    expect(source).toContain("enabled: foreground");
    expect(source).toContain("refetchInterval: false");
    expect(source).not.toMatch(/refetchInterval:\s*\d/);
    expect(source).not.toContain("dangerouslySetInnerHTML");
    expect(source).not.toContain("WebView");
  });

  it("returns the parsed list from a successful read", async () => {
    const executor: AnnouncementExecutor = {
      execute: async () => ({ rows: [{ announcements: [item] }] }),
    };
    await expect(readActiveAnnouncements(executor)).resolves.toEqual([item]);
  });
});
