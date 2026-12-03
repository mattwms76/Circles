import { describe, expect, it } from "vitest";
import {
  formatScheduledStart,
  scheduleOptions,
} from "../lib/stream-schedule-options";
import { graduationNeedsAttention } from "../lib/graduation-ui";

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

describe("stream schedule presets", () => {
  it("only offers start times the server accepts (5 minutes to 30 days ahead)", () => {
    for (const hour of [0, 6, 12, 19, 19.5, 23]) {
      const now = new Date(2027, 5, 1, Math.floor(hour), (hour % 1) * 60);
      for (const option of scheduleOptions(now)) {
        const ahead = option.startsAt.getTime() - now.getTime();
        expect(ahead, option.key).toBeGreaterThanOrEqual(5 * MIN);
        expect(ahead, option.key).toBeLessThanOrEqual(30 * DAY);
      }
    }
  });

  it("moves the evening slot to tomorrow when 8pm is under an hour away", () => {
    const early = scheduleOptions(new Date(2027, 5, 1, 12, 0));
    expect(early.find((o) => o.key === "evening")?.label).toBe(
      "Tonight at 8pm",
    );
    const late = scheduleOptions(new Date(2027, 5, 1, 19, 30));
    const evening = late.find((o) => o.key === "evening")!;
    expect(evening.label).toBe("Tomorrow at 8pm");
    expect(evening.startsAt.getDate()).toBe(2);
  });

  it("labels today and tomorrow in words", () => {
    const now = new Date(2027, 5, 1, 12, 0);
    expect(formatScheduledStart(new Date(2027, 5, 1, 20, 0), now)).toMatch(
      /^Today at /,
    );
    expect(formatScheduledStart(new Date(2027, 5, 2, 9, 0), now)).toMatch(
      /^Tomorrow at /,
    );
    expect(formatScheduledStart(new Date(2027, 5, 5, 9, 0), now)).not.toMatch(
      /^(Today|Tomorrow)/,
    );
  });
});

describe("graduation banner", () => {
  it("shows only when choices are open or circles are waiting to move", () => {
    expect(graduationNeedsAttention(undefined)).toBe(false);
    expect(graduationNeedsAttention({ phase: "none" })).toBe(false);
    expect(
      graduationNeedsAttention({ phase: "upcoming", choicesOpen: false }),
    ).toBe(false);
    expect(
      graduationNeedsAttention({ phase: "upcoming", choicesOpen: true }),
    ).toBe(true);
    expect(graduationNeedsAttention({ phase: "moving", pending: 0 })).toBe(
      false,
    );
    expect(graduationNeedsAttention({ phase: "moving", pending: 2 })).toBe(
      true,
    );
  });
});
