import { describe, expect, it } from "vitest";
import { postShareMessage, postShareUrl } from "../lib/post-link";

describe("post share links", () => {
  it("uses the configured app-link host", () => {
    expect(postShareUrl(42, "Example.Test")).toBe(
      "https://example.test/post/42",
    );
  });

  it("falls back to the app scheme when links are disabled", () => {
    expect(postShareUrl(7, "")).toBe("circles://post/7");
  });

  it("shares a permalink, never an internal media path", () => {
    const message = postShareMessage("Ari", "Sunrise walk", 5, "example.test");
    expect(message).toBe(
      "Ari on Circles: Sunrise walk\nhttps://example.test/post/5",
    );
    expect(message).not.toContain("/media/");
  });

  it("keeps the excerpt short", () => {
    const message = postShareMessage("Ari", "x".repeat(500), 5, "example.test");
    expect(message.split("\n")[0].length).toBeLessThan(200);
  });
});
