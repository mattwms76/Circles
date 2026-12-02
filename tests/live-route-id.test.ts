import { describe, expect, it } from "vitest";
import { parsePositiveSafeId } from "../lib/feed-ui-helpers";
import { readLocalizedSource } from "./helpers/localized-source";

const liveRoute = readLocalizedSource("app/live/[id].tsx", "utf8");

describe("live route id", () => {
  it("rejects non-canonical ids that Number() would silently coerce", () => {
    // The defect: Number("0x64") is 100 and Number("1e3") is 1000, so a
    // hand-edited link opened a real, unrelated stream.
    expect(Number("0x64")).toBe(100);
    expect(Number("1e3")).toBe(1000);

    expect(parsePositiveSafeId("0x64")).toBeUndefined();
    expect(parsePositiveSafeId("1e3")).toBeUndefined();
    expect(parsePositiveSafeId("12.9")).toBeUndefined();
    expect(parsePositiveSafeId(" 42")).toBeUndefined();
    expect(parsePositiveSafeId("")).toBeUndefined();
    expect(parsePositiveSafeId("0")).toBeUndefined();
    expect(parsePositiveSafeId(["42"])).toBeUndefined();
  });

  it("still accepts a canonical stream id", () => {
    expect(parsePositiveSafeId("42")).toBe(42);
    expect(parsePositiveSafeId(42)).toBe(42);
  });

  it("parses the route param with the shared validator instead of Number()", () => {
    expect(liveRoute).toContain("parsePositiveSafeId(id)");
    expect(liveRoute).not.toContain("Number(id)");
  });

  it("renders a bad-link state instead of claiming the moment has ended", () => {
    expect(liveRoute).toContain("That live link doesn’t look right.");
    // The ended state stays reserved for a valid id whose stream is gone.
    const endedStateIndex = liveRoute.indexOf("This live moment has ended.");
    const invalidStateIndex = liveRoute.indexOf("function InvalidLiveRoute");
    expect(invalidStateIndex).toBeGreaterThanOrEqual(0);
    expect(endedStateIndex).toBeGreaterThan(invalidStateIndex);
  });
});
