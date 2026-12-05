import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatScheduledStart,
  formatAbsoluteScheduledStart,
  resolveScheduleChoice,
  scheduleOptions,
} from "../lib/stream-schedule-options";
import { setLocale } from "../lib/i18n";
import { designD2ScheduleDenied } from "../lib/design-d2-copy";
import {
  LIVE_SCHEDULE_MIN_AHEAD_MS,
  LIVE_SCHEDULE_MAX_AHEAD_MS,
} from "../shared/live-scheduling";

const oldTimezone = process.env.TZ;
beforeEach(() => {
  process.env.TZ = "America/New_York";
  setLocale("en");
});
afterEach(() => {
  process.env.TZ = oldTimezone;
  vi.useRealTimers();
  setLocale("en");
});

describe("D2 current-clock scheduling (pure synthetic clock, not native/provider)", () => {
  it("resolves relative keys at submission after hours of delay", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 5, 1, 12, 0));
    const mounted = resolveScheduleChoice("30m")!;
    vi.setSystemTime(new Date(2027, 5, 1, 17, 0));
    const submitted = resolveScheduleChoice("30m")!;
    expect(submitted.startsAt.getHours()).toBe(17);
    expect(submitted.startsAt.getMinutes()).toBe(30);
    expect(submitted.startsAt.getTime() - mounted.startsAt.getTime()).toBe(
      5 * 3_600_000,
    );
  });
  it("refreshes evening exactly at the one-hour threshold, and midnight labels", () => {
    expect(
      resolveScheduleChoice("evening", new Date(2027, 5, 1, 19, 0))!.label,
    ).toBe("Tonight at 8pm");
    expect(
      resolveScheduleChoice("evening", new Date(2027, 5, 1, 19, 0, 1))!.label,
    ).toBe("Tomorrow at 8pm");
    const next = new Date(2027, 5, 2, 20);
    expect(formatScheduledStart(next, new Date(2027, 5, 1, 23, 59))).toMatch(
      /^Tomorrow at /,
    );
    expect(formatScheduledStart(next, new Date(2027, 5, 2, 0, 1))).toMatch(
      /^Today at /,
    );
  });
  it.each([
    [2027, 2, 13, 23],
    [2027, 10, 6, 25],
  ])(
    "tomorrow retains local clock across DST: %s-%s-%s",
    (year, month, day, hours) => {
      const now = new Date(year, month, day, 12, 15, 42);
      const tomorrow = resolveScheduleChoice("tomorrow", now)!.startsAt;
      expect(tomorrow.getDate()).toBe(day + 1);
      expect(tomorrow.getHours()).toBe(12);
      expect(tomorrow.getMinutes()).toBe(15);
      expect(tomorrow.getSeconds()).toBe(0);
      expect(
        tomorrow.getTime() - new Date(year, month, day, 12, 15).getTime(),
      ).toBe(hours * 3_600_000);
    },
  );
  it("uses calendar-day labels through both daylight transitions", () => {
    for (const now of [new Date(2027, 2, 13, 12), new Date(2027, 10, 6, 12)]) {
      const next = new Date(now);
      next.setDate(next.getDate() + 1);
      expect(formatScheduledStart(next, now)).toMatch(/^Tomorrow at /);
    }
  });
  it("localizes absolute preview without changing the selected instant", () => {
    const now = new Date(2027, 5, 1, 12);
    const selected = resolveScheduleChoice("1h", now)!;
    expect(formatScheduledStart(selected.startsAt, now)).toMatch(/^Today at /);
    const absolute = formatAbsoluteScheduledStart(selected.startsAt);
    expect(absolute).toContain("2027");
    expect(absolute).toContain("1:00 PM");
    expect(absolute).toContain("EDT");
    setLocale("es");
    expect(formatAbsoluteScheduledStart(selected.startsAt)).not.toBe(absolute);
    expect(formatScheduledStart(selected.startsAt, now)).toMatch(/^Hoy a las /);
    expect(resolveScheduleChoice("1h", now)!.startsAt).toEqual(
      selected.startsAt,
    );
  });
  it("rejects unknown/invalid keys and uses the unchanged inclusive server window", () => {
    expect(resolveScheduleChoice("missing", new Date())).toBeNull();
    expect(resolveScheduleChoice("1h", new Date(NaN))).toBeNull();
    expect(LIVE_SCHEDULE_MIN_AHEAD_MS).toBe(300_000);
    expect(LIVE_SCHEDULE_MAX_AHEAD_MS).toBe(2_592_000_000);
    for (let hour = 0; hour < 24; hour++)
      for (const option of scheduleOptions(new Date(2027, 5, 1, hour))) {
        expect(
          resolveScheduleChoice(option.key, new Date(2027, 5, 1, hour)),
        ).not.toBeNull();
      }
  });
  it("never mistakes transport failures for denial, or NOT_FOUND for confirmed cancellation", () => {
    expect(designD2ScheduleDenied(new Error("socket hang up"))).toBe(false);
    expect(
      designD2ScheduleDenied({ data: { code: "INTERNAL_SERVER_ERROR" } }),
    ).toBe(false);
    for (const code of ["FORBIDDEN", "UNAUTHORIZED", "NOT_FOUND"])
      expect(designD2ScheduleDenied({ data: { code } })).toBe(true);
  });
});
