import { describe, expect, it } from "vitest";
import { countLabel } from "../lib/count-copy";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

const circlesScreen = sourceWithDataHooks("app/(tabs)/circles.tsx");

describe("D28-003 Circles result summary", () => {
  it("inflects the existing loaded circle count for zero, one, and multiple results", () => {
    expect([0, 1, 2].map((count) => countLabel(count, "circle"))).toEqual([
      "0 circles",
      "1 circle",
      "2 circles",
    ]);
  });

  it("binds the visible summary to the existing loaded items count", () => {
    expect(circlesScreen).toContain(
      'import { countLabel } from "../../lib/count-copy";',
    );
    expect(circlesScreen).toContain(
      'circles.hasNextPage ? "circlePartial" : "circle"',
    );
  });

  it("marks the count as partial while more pages remain", () => {
    expect([1, 20].map((count) => countLabel(count, "circlePartial"))).toEqual([
      "1+ circle",
      "20+ circles",
    ]);
  });

  it("never shows raw server error text in the error state", () => {
    expect(circlesScreen).not.toContain("circles.error?.message");
    expect(circlesScreen).not.toContain("circles.error.message");
  });
});
