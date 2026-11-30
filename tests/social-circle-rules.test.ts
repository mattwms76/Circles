import { describe, expect, it } from "vitest";
import {
  isCircleCoverImageMime,
  normalizeCircleHomeId,
  normalizeCircleHomePinInput,
  normalizeCircleHomeTextInput,
} from "../server/social-circle-rules";

// Import the rule boundary directly so these tests need neither database fixtures nor mocks.
describe("circle input rules", () => {
  it.each([1, 2_147_483_647])(
    "accepts circle identifier boundary %s",
    (value) => {
      expect(normalizeCircleHomeId(value)).toBe(value);
    },
  );

  it.each([0, -1, 1.5, NaN, Infinity, 2_147_483_648, "1", null, undefined])(
    "rejects invalid circle identifier %s",
    (value) => {
      expect(() => normalizeCircleHomeId(value)).toThrow(
        "Invalid circle home identifier",
      );
    },
  );

  it("trims text while preserving the Unicode code-point bounds", () => {
    expect(
      normalizeCircleHomeTextInput({
        circleId: 1,
        welcomeMessage: " Welcome ",
        rules: [" Be kind "],
      }),
    ).toEqual({ circleId: 1, welcomeMessage: "Welcome", rules: ["Be kind"] });
    const maximum = {
      circleId: 1,
      welcomeMessage: "😀".repeat(2_000),
      rules: ["😀".repeat(300)],
    };
    expect(normalizeCircleHomeTextInput(maximum)).toEqual(maximum);
    expect(() =>
      normalizeCircleHomeTextInput({
        ...maximum,
        welcomeMessage: maximum.welcomeMessage + "😀",
      }),
    ).toThrow("too long");
  });

  it.each([["same", " SAME "], ["first\nsecond"], [" "], ["😀".repeat(301)]])(
    "rejects invalid rules %j",
    (...rules) => {
      expect(() =>
        normalizeCircleHomeTextInput({
          circleId: 1,
          welcomeMessage: "",
          rules,
        }),
      ).toThrow();
    },
  );

  it("accepts unpinning but validates both identifiers for pinning", () => {
    expect(normalizeCircleHomePinInput({ circleId: 1, postId: null })).toEqual({
      circleId: 1,
      postId: null,
    });
    expect(normalizeCircleHomePinInput({ circleId: 1, postId: 2 })).toEqual({
      circleId: 1,
      postId: 2,
    });
    expect(() =>
      normalizeCircleHomePinInput({ circleId: 0, postId: null }),
    ).toThrow();
    expect(() =>
      normalizeCircleHomePinInput({ circleId: 1, postId: 0 }),
    ).toThrow();
  });

  it.each(["image/jpeg", "image/png", "image/webp"])(
    "accepts supported cover type %s",
    (mime) => {
      expect(isCircleCoverImageMime(mime)).toBe(true);
    },
  );

  it.each([
    "video/mp4",
    "image/gif",
    "IMAGE/PNG",
    "image/png; charset=utf-8",
    "",
  ])("rejects unsupported cover type %s", (mime) => {
    expect(isCircleCoverImageMime(mime)).toBe(false);
  });
});
