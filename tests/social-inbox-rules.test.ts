import { describe, expect, it } from "vitest";
import type { InboxPageOptions } from "../shared/inbox-pagination";
import { normalizeInboxPageOptions } from "../server/social-inbox-rules";

function optionsWithCursor(): InboxPageOptions {
  const { scope } = normalizeInboxPageOptions(7, { search: "Coffee" });
  return {
    search: "Coffee",
    cursor: {
      scope,
      snapshot: "1:3:",
      messageCeiling: 10,
      conversationCeiling: 5,
      activityId: 8,
      id: 4,
    },
  };
}

describe("inbox request normalization", () => {
  it("retains defaults and trims search without losing its display casing", () => {
    expect(normalizeInboxPageOptions(7)).toMatchObject({
      limit: 20,
      search: "",
      cursor: undefined,
    });
    expect(normalizeInboxPageOptions(7, { search: " Coffee " }).search).toBe(
      "Coffee",
    );
  });

  it("binds cursors to the viewer, kind, and case-insensitive search", () => {
    const input = optionsWithCursor();
    expect(
      normalizeInboxPageOptions(7, { ...input, search: " COFFEE " }).cursor,
    ).toBe(input.cursor);
    expect(() => normalizeInboxPageOptions(8, input)).toThrow(
      "different criteria",
    );
    expect(() =>
      normalizeInboxPageOptions(7, { ...input, kind: "direct" }),
    ).toThrow("different criteria");
    expect(() =>
      normalizeInboxPageOptions(7, { ...input, search: "Tea" }),
    ).toThrow("different criteria");
  });

  it.each([0, -1, 1.5, 51, NaN, Infinity])(
    "rejects an invalid limit %s",
    (limit) => {
      expect(() => normalizeInboxPageOptions(7, { limit })).toThrow(
        "Invalid inbox page",
      );
    },
  );

  it("keeps both page-limit boundaries valid and enforces search and kind bounds", () => {
    for (const limit of [1, 50])
      expect(normalizeInboxPageOptions(7, { limit }).limit).toBe(limit);
    expect(() =>
      normalizeInboxPageOptions(7, { search: "x".repeat(121) }),
    ).toThrow("Invalid inbox page");
    expect(() =>
      normalizeInboxPageOptions(7, { kind: "other" as never }),
    ).toThrow("Invalid inbox page");
  });

  it.each([
    { snapshot: "invalid" },
    { id: 0 },
    { id: 6 },
    { activityId: 11 },
    { messageCeiling: -1 },
    { conversationCeiling: 1.5 },
    { activityId: NaN },
    { id: Number.MAX_SAFE_INTEGER + 1 },
  ])("rejects an invalid cursor %j", (patch) => {
    const input = optionsWithCursor();
    expect(() =>
      normalizeInboxPageOptions(7, {
        ...input,
        cursor: { ...input.cursor!, ...patch },
      }),
    ).toThrow("different criteria");
  });
});
