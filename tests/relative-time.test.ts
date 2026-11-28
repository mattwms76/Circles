import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "../lib/relative-time";

const NOW = Date.parse("2026-11-28T12:00:00.000Z");
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

describe("formatRelativeTime", () => {
  it("renders anything under a minute as now, not 1m", () => {
    expect(formatRelativeTime(at(0), NOW)).toBe("now");
    expect(formatRelativeTime(at(-2_000), NOW)).toBe("now");
    expect(formatRelativeTime(at(-59_999), NOW)).toBe("now");
  });

  it("starts counting minutes at exactly one minute", () => {
    expect(formatRelativeTime(at(-60_000), NOW)).toBe("1m");
    expect(formatRelativeTime(at(-90_000), NOW)).toBe("1m");
    expect(formatRelativeTime(at(-59 * 60_000), NOW)).toBe("59m");
  });

  it("clamps future timestamps from clock skew to now instead of aging backwards", () => {
    // A server clock a second ahead of this device must not show a message
    // that reads "1m" now and later jumps forward as the clock catches up.
    expect(formatRelativeTime(at(1_000), NOW)).toBe("now");
    expect(formatRelativeTime(at(10 * 60_000), NOW)).toBe("now");
  });

  it("renders hours and days at their boundaries", () => {
    expect(formatRelativeTime(at(-60 * 60_000), NOW)).toBe("1h");
    expect(formatRelativeTime(at(-23 * 60 * 60_000), NOW)).toBe("23h");
    expect(formatRelativeTime(at(-24 * 60 * 60_000), NOW)).toBe("1d");
    expect(formatRelativeTime(at(-72 * 60 * 60_000), NOW)).toBe("3d");
  });

  it("accepts Date objects and epoch milliseconds", () => {
    expect(formatRelativeTime(new Date(NOW - 120_000), NOW)).toBe("2m");
    expect(formatRelativeTime(NOW - 120_000, NOW)).toBe("2m");
  });

  it("falls back to now for an unparseable timestamp", () => {
    expect(formatRelativeTime("not-a-date", NOW)).toBe("now");
  });
});
