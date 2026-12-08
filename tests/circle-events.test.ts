import { describe, expect, it } from "vitest";

import {
  circleEventTimingIssue,
  rsvpCircleEvent,
} from "../server/circle-events";
import { parseEventDateTime } from "../shared/circle-events";

describe("circle event timing", () => {
  const now = new Date("2026-06-01T12:00:00.000Z");

  it("accepts a future start, including one that ends afterwards", () => {
    const startsAt = new Date(now.getTime() + 3_600_000);
    expect(circleEventTimingIssue({ startsAt }, now)).toBeNull();
    expect(
      circleEventTimingIssue(
        { startsAt, endsAt: new Date(now.getTime() + 7_200_000) },
        now,
      ),
    ).toBeNull();
    expect(
      circleEventTimingIssue(
        { startsAt: new Date(now.getTime() + 366 * 86_400_000) },
        now,
      ),
    ).toBeNull();
  });

  it("rejects a missing, past, too-distant, or backwards time", () => {
    expect(
      circleEventTimingIssue({ startsAt: new Date(Number.NaN) }, now),
    ).toBe("Choose a start time");
    expect(
      circleEventTimingIssue({ startsAt: new Date(now.getTime() - 1) }, now),
    ).toBe("An event has to start in the future");
    expect(
      circleEventTimingIssue(
        { startsAt: new Date(now.getTime() + 366 * 86_400_000 + 1) },
        now,
      ),
    ).toBe("Events can be scheduled up to a year ahead");
    const startsAt = new Date(now.getTime() + 3_600_000);
    expect(circleEventTimingIssue({ startsAt, endsAt: startsAt }, now)).toBe(
      "An event has to end after it starts",
    );
  });
});

describe("event date entry", () => {
  it("parses a local wall time and a real ISO instant", () => {
    const local = parseEventDateTime("2026-12-20 18:30");
    expect(local?.getFullYear()).toBe(2026);
    expect(local?.getMonth()).toBe(11);
    expect(local?.getDate()).toBe(20);
    expect(local?.getHours()).toBe(18);
    expect(local?.getMinutes()).toBe(30);
    expect(parseEventDateTime("2026-12-20T18:30:00.000Z")?.toISOString()).toBe(
      "2026-12-20T18:30:00.000Z",
    );
  });

  it("rejects a date that does not exist", () => {
    expect(parseEventDateTime("2026-02-31 00:00")).toBeNull();
    expect(parseEventDateTime("next friday")).toBeNull();
  });
});

describe("event replies", () => {
  it("rejects an unknown reply before it touches the database", async () => {
    await expect(rsvpCircleEvent(1, 1, "nope" as never)).rejects.toMatchObject({
      name: "TRPCError",
      code: "BAD_REQUEST",
      message: "That reply isn't available",
    });
  });
});
