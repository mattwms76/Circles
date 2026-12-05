import { describe, expect, it } from "vitest";
import {
  CIRCLE_CATEGORIES,
  CIRCLE_CATEGORY_TRIM_CHARACTERS,
  normalizeCircleCategory,
} from "../shared/circle-categories";
import {
  circleInviteDeepLink,
  circleInvitePath,
  isCircleInviteToken,
} from "../shared/circle-invites";
import { interestMatches, INTERESTS } from "../shared/onboarding";
import {
  circleCategoryInput,
  circlesPageInput,
} from "../server/social-router-inputs";
import {
  circleInviteTokenInput,
  circleInviteCreateInput,
} from "../server/social-router-invites";
import { circleInviteTokenHash } from "../server/social-circle-invites";

describe("canonical category and invitation contracts", () => {
  it("keeps the approved twelve English stored labels and onboarding aligned", () => {
    expect(CIRCLE_CATEGORIES).toEqual([
      "Lifestyle",
      "Outdoors",
      "Design",
      "Photography",
      "Fitness",
      "Music",
      "Food",
      "Travel",
      "Books",
      "Gaming",
      "Technology",
      "Art",
    ]);
    expect(INTERESTS.map((item) => item.category)).toEqual(CIRCLE_CATEGORIES);
  });
  it("normalizes case, aliases and exactly ECMAScript whitespace, not unknown categories", () => {
    for (const space of CIRCLE_CATEGORY_TRIM_CHARACTERS)
      expect(normalizeCircleCategory(`${space}pHoTo${space}`)).toBe(
        "Photography",
      );
    expect(normalizeCircleCategory("running")).toBe("Fitness");
    expect(normalizeCircleCategory("MOUNTAINS")).toBe("Outdoors");
    expect(normalizeCircleCategory("coffee")).toBe("Food");
    for (const invalid of [
      "unknown",
      "%",
      "_",
      "Food%",
      "\u200bFood",
      "\ud83d\ude00",
      null,
    ])
      expect(normalizeCircleCategory(invalid)).toBeNull();
    expect(interestMatches(" COFFEE ", ["food", "books"])).toEqual(["food"]);
  });
  it("validates create/update and exact filters without wildcard broadening", () => {
    expect(circleCategoryInput.parse(" photo ")).toBe("Photography");
    expect(circlesPageInput.parse({ category: " FITNESS " }).category).toBe(
      "Fitness",
    );
    expect(circlesPageInput.parse({ category: " " }).category).toBeUndefined();
    for (const category of ["%", "_", "Food%", "unknown"])
      expect(() => circlesPageInput.parse({ category })).toThrow();
  });
  it("has compatible token landing/deep links and stores only domain hashes", () => {
    const token = "A".repeat(43);
    expect(isCircleInviteToken(token)).toBe(true);
    expect(circleInvitePath(token)).toBe(`/invite/${token}`);
    expect(circleInviteDeepLink(token)).toBe(`circles://invite/${token}`);
    expect(circleInviteTokenHash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(circleInviteTokenHash(token)).not.toContain(token);
    for (const bad of [
      "A".repeat(42),
      "A".repeat(44),
      `/${token}`,
      `${token}\n`,
      "=",
      "☃".repeat(43),
    ]) {
      expect(isCircleInviteToken(bad)).toBe(false);
      expect(() => circleInvitePath(bad)).toThrow();
    }
  });
  it("bounds issue lifetime/uses and rejects caller identity/email authority", () => {
    expect(
      circleInviteCreateInput.parse({
        circleId: 1,
        expiresInSeconds: 300,
        maxUses: 100,
      }).maxUses,
    ).toBe(100);
    for (const input of [
      { circleId: 1, expiresInSeconds: 299 },
      { circleId: 1, expiresInSeconds: 604801 },
      { circleId: 1, maxUses: 0 },
      { circleId: 1, maxUses: 101 },
      { circleId: 1, userId: 2 },
      { circleId: 1, email: "synthetic@example.invalid" },
    ])
      expect(() => circleInviteCreateInput.parse(input)).toThrow();
    expect(() =>
      circleInviteTokenInput.parse({ token: "A".repeat(43), userId: 3 }),
    ).toThrow();
  });
});
