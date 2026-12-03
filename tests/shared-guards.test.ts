import { describe, expect, it } from "vitest";
import {
  isPositiveSafeId,
  isRecord,
  nonnegativeFinite,
  validTimestamp,
} from "../shared/guards";
import { normalizedPathname } from "../lib/app-navigation-state";

describe("shared type guards and normalizers", () => {
  it("accepts plain objects in isRecord and rejects null, primitives, and arrays", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord("text")).toBe(false);
    expect(isRecord([1, 2, 3])).toBe(false);
  });

  it("validates positive safe integer IDs", () => {
    expect(isPositiveSafeId(1)).toBe(true);
    expect(isPositiveSafeId(42)).toBe(true);
    expect(isPositiveSafeId(0)).toBe(false);
    expect(isPositiveSafeId(-1)).toBe(false);
    expect(isPositiveSafeId(1.5)).toBe(false);
    expect(isPositiveSafeId("1")).toBe(false);
  });

  it("normalizes timestamps, finite numbers, and pathnames consistently", () => {
    expect(validTimestamp(1234)).toBe(1234);
    expect(validTimestamp(-5)).toBe(0);
    expect(validTimestamp(undefined)).toBe(0);
    expect(nonnegativeFinite(18)).toBe(18);
    expect(nonnegativeFinite(-4)).toBe(0);
    expect(nonnegativeFinite(Number.NaN)).toBe(0);
    expect(normalizedPathname("discover/?focus=search#top")).toBe("/discover");
    expect(normalizedPathname("/")).toBe("/");
  });
});
