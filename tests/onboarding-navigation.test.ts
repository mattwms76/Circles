import { describe, expect, it } from "vitest";
import {
  INTERESTS,
  INTRODUCTION_DRAFT,
  interestMatches,
  recommendationReason,
} from "../shared/onboarding";
import { createScreenSource } from "./helpers/create-source";

describe("circle-first onboarding integration contracts", () => {
  it("uses an explicit bounded constant editable introduction and no publishing side effect", () => {
    const source = createScreenSource();
    expect(source).toContain('params.intro === "1"');
    expect(source).toContain("parsePositiveSafeId(params.circleId)");
    expect(source).toContain("INTRODUCTION_DRAFT");
    expect(INTRODUCTION_DRAFT.length).toBeLessThan(300);
    expect(INTRODUCTION_DRAFT).not.toMatch(/https?:|<script/i);
  });
  it("matches only explicit categories and makes fallback reasons truthful", () => {
    expect(new Set(INTERESTS.map((item) => item.id)).size).toBe(
      INTERESTS.length,
    );
    expect(interestMatches(" Photography ", ["music", "photography"])).toEqual([
      "photography",
    ]);
    expect(interestMatches("Secret travel messages", ["travel"])).toEqual([]);
    expect(recommendationReason(["photography"])).toBe(
      "Because you chose Photography.",
    );
    expect(recommendationReason([])).toContain("not an interest match");
  });
});
