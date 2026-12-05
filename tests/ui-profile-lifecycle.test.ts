import { normalizeOAuthContinuation } from "../lib/auth-oauth";
import { describe, expect, it, vi } from "vitest";
import { createAvatarUploadLifecycle } from "../lib/avatar-upload-lifecycle";
import { collectFullExport } from "../lib/account-export";
import { redirectSystemPath } from "../app/+native-intent";
import {
  CIRCLE_CATEGORIES,
  normalizeCircleCategory,
} from "../shared/circle-categories";
import { INTERESTS } from "../shared/onboarding";

describe("avatar lifecycle (owned unclaimed upload helper, not media provider proof)", () => {
  it("disposes a replaced new upload, never the existing profile avatar", async () => {
    const discard = vi.fn(async () => {}),
      owner = createAvatarUploadLifecycle(discard);
    owner.adopt({ url: "new-a", actorId: 7 }, owner.begin());
    owner.adopt({ url: "new-b", actorId: 7 }, owner.begin());
    await owner.drain();
    expect(discard.mock.calls).toEqual([[{ url: "new-a", actorId: 7 }]]);
  });
  it("disposes a late picker upload after cancellation or unmount", async () => {
    const discard = vi.fn(async () => {}),
      owner = createAvatarUploadLifecycle(discard);
    const ticket = owner.begin();
    owner.close();
    expect(owner.adopt({ url: "late", actorId: 7 }, ticket)).toBe(false);
    await owner.drain();
    expect(discard).toHaveBeenCalledWith({ url: "late", actorId: 7 });
  });
  it("a successful save claims only its own upload, never the replacement", async () => {
    const discard = vi.fn(async () => {}),
      owner = createAvatarUploadLifecycle(discard);
    owner.adopt({ url: "replacement", actorId: 7 }, owner.begin());
    owner.claimed("old");
    owner.close();
    await owner.drain();
    expect(discard).toHaveBeenCalledWith({ url: "replacement", actorId: 7 });
  });
  it("does not discard a confirmed claimed avatar on close", async () => {
    const discard = vi.fn(async () => {}),
      owner = createAvatarUploadLifecycle(discard);
    owner.adopt({ url: "saved", actorId: 7 }, owner.begin());
    owner.claimed("saved");
    owner.close();
    await owner.drain();
    expect(discard).not.toHaveBeenCalled();
  });
  it("keeps cleanup bounded and contains failed discard without claiming physical erasure", async () => {
    const owner = createAvatarUploadLifecycle(async () => {
      throw new Error("authority unavailable");
    });
    owner.adopt({ url: "abandoned", actorId: 7 }, owner.begin());
    owner.clear();
    await expect(owner.drain()).resolves.toBeUndefined();
  });
});
describe("full export actor and continuation boundary", () => {
  it("rejects a mismatched first-page actor before paging", async () => {
    const fetch = vi.fn();
    await expect(
      collectFullExport({ exportActorId: 8 }, fetch, {
        actorId: 7,
        assertCurrent() {},
      }),
    ).rejects.toThrow("account changed");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("stops immediately after account replacement in a pending continuation", async () => {
    let current = true;
    const fetch = vi.fn(async () => {
      current = false;
      return { exportActorId: 7, rows: [{ id: 2 }], nextAfterId: 2 };
    });
    await expect(
      collectFullExport(
        {
          exportActorId: 7,
          posts: [],
          pagination: { pageSize: 1, truncated: { posts: 1 } },
        },
        fetch,
        {
          actorId: 7,
          assertCurrent() {
            if (!current) throw new Error("stale actor");
          },
        },
      ),
    ).rejects.toThrow("stale actor");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("refuses a foreign actor page rather than mixing accounts", async () => {
    await expect(
      collectFullExport(
        {
          exportActorId: 7,
          posts: [],
          pagination: { pageSize: 1, truncated: { posts: 1 } },
        },
        async () => ({
          exportActorId: 8,
          rows: [{ id: 2 }],
          nextAfterId: null,
        }),
        { actorId: 7, assertCurrent() {} },
      ),
    ).rejects.toThrow("account changed");
  });
  it("preserves bounded legacy collectors while scoped collectors verify every page", async () => {
    const assertCurrent = vi.fn();
    const result = await collectFullExport(
      {
        exportActorId: 7,
        posts: [{ id: 1 }],
        pagination: { pageSize: 1, truncated: { posts: 1 } },
      },
      async () => ({ exportActorId: 7, rows: [{ id: 2 }], nextAfterId: null }),
      { actorId: 7, assertCurrent },
    );
    expect(result.posts).toEqual([{ id: 1 }, { id: 2 }]);
    expect(assertCurrent).toHaveBeenCalledTimes(4);
  });
});
describe("legacy OAuth invitation-only continuation grammar", () => {
  it("allows canonical invitation paths and existing email migration only", () => {
    expect(normalizeOAuthContinuation(`/invite/${"a".repeat(43)}`)).toBe(
      `/invite/${"a".repeat(43)}`,
    );
    expect(normalizeOAuthContinuation("/account/email")).toBe("/account/email");
    for (const value of [
      "https://evil.invalid/invite/",
      "/invite/bad",
      `/invite/${"a".repeat(43)}?next=/profile`,
      `/invite/${"a".repeat(43)}/other`,
      "/account/security",
    ])
      expect(normalizeOAuthContinuation(value)).toBeNull();
  });
});
describe("taxonomy and native invitation route", () => {
  it("uses one canonical taxonomy for onboarding choices", () => {
    expect(INTERESTS.map((interest) => interest.category)).toEqual(
      CIRCLE_CATEGORIES,
    );
    expect(normalizeCircleCategory("coffee")).toBe("Food");
    expect(normalizeCircleCategory("unknown")).toBeNull();
  });
  it("normalizes only exact Circles invite links", () => {
    const token = "a".repeat(43);
    expect(
      redirectSystemPath({ path: `circles://invite/${token}`, initial: true }),
    ).toBe(`/invite/${token}`);
  });
  it("does not hijack Google or other schemes and rejects token suffix/query injection", () => {
    for (const path of [
      "circles://oauth/google?handoff=test",
      "https://example.invalid/other",
      "/circle/9",
    ])
      expect(redirectSystemPath({ path, initial: false })).toBe(path);
    expect(
      redirectSystemPath({
        path: `circles://invite/${"a".repeat(43)}?bypass=true`,
        initial: true,
      }),
    ).toBe("/invite/unavailable");
  });
});
