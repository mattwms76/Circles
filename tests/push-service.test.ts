import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  notifyUserPush,
  registerDevicePushToken,
  removeAllPushTokensForUser,
  unregisterDevicePushToken,
} from "../server/push-notifications";

const state = vi.hoisted(() => ({
  available: true,
  inserted: [] as unknown[],
  deleted: 0,
  selectRows: [] as { expoPushToken: string }[],
}));

vi.mock("../server/db", async () => {
  const db = {
    insert: () => ({
      values: (value: unknown) => ({
        onConflictDoUpdate: async () => {
          state.inserted.push(value);
        },
      }),
    }),
    delete: () => ({
      where: async () => {
        state.deleted += 1;
      },
    }),
    select: () => ({
      from: () => ({ where: async () => state.selectRows }),
    }),
  };
  return {
    getDb: async () => (state.available ? db : null),
  };
});

beforeEach(() => {
  state.available = true;
  state.inserted = [];
  state.deleted = 0;
  state.selectRows = [];
  vi.restoreAllMocks();
});

describe("push token service fails honestly", () => {
  it("registers and unregisters when the database is available", async () => {
    await expect(
      registerDevicePushToken(7, {
        token: "ExponentPushToken[abcdefgh]",
        platform: "ios",
      }),
    ).resolves.toEqual({ success: true });
    expect(state.inserted).toHaveLength(1);
    await expect(
      unregisterDevicePushToken(7, "ExponentPushToken[abcdefgh]"),
    ).resolves.toEqual({ success: true });
    await removeAllPushTokensForUser(7);
    expect(state.deleted).toBe(2);
  });

  it("rejects register, unregister and remove-all instead of reporting success when the database is down", async () => {
    state.available = false;
    await expect(
      registerDevicePushToken(7, {
        token: "ExponentPushToken[abcdefgh]",
        platform: "ios",
      }),
    ).rejects.toMatchObject({ name: "DatabaseUnavailableError" });
    await expect(
      unregisterDevicePushToken(7, "ExponentPushToken[abcdefgh]"),
    ).rejects.toMatchObject({ name: "DatabaseUnavailableError" });
    await expect(removeAllPushTokensForUser(7)).rejects.toMatchObject({
      name: "DatabaseUnavailableError",
    });
  });

  it("logs a push failure category (never token or message text) and does not throw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    state.available = false;
    await expect(
      notifyUserPush(7, { title: "t", body: "secret message text" }),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain("push.notify_failed");
    expect(line).not.toContain("secret message text");
  });

  it("logs a failed send batch without the token or message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down with ExponentPushToken[abcdefgh]");
      }),
    );
    state.selectRows = [{ expoPushToken: "ExponentPushToken[abcdefgh]" }];
    await notifyUserPush(7, { title: "t", body: "private preview" });
    vi.unstubAllGlobals();
    const lines = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(lines).toContain("push.send_failed");
    expect(lines).not.toContain("ExponentPushToken");
    expect(lines).not.toContain("private preview");
  });
});

describe("push coalescing per (recipient, post, kind)", () => {
  const memory = {
    RATE_LIMIT_STORE: "memory",
    NODE_ENV: "test",
  } as NodeJS.ProcessEnv;
  const comment = { subject: "post:42", kind: "comment_on_your_post" };

  beforeEach(async () => {
    (await import("../server/rate-limit")).resetRateLimitsForTests();
    state.selectRows = [{ expoPushToken: "ExponentPushToken[abcdefgh]" }];
  });

  it("sends the first push in a window and drops repeats, then sends again after it", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ status: "ok" }] }),
    }));
    vi.stubGlobal("fetch", fetchSpy);
    const send = (now: number) =>
      notifyUserPush(
        7,
        { title: "New comment", body: "b" },
        { coalesce: comment, now, environment: memory },
      );
    await send(0);
    await send(1_000);
    await send(5 * 60_000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await send(10 * 60_000);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("keys on recipient, post and kind independently", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ status: "ok" }] }),
    }));
    vi.stubGlobal("fetch", fetchSpy);
    const opts = (c: typeof comment) => ({
      coalesce: c,
      now: 0,
      environment: memory,
    });
    await notifyUserPush(7, { title: "t", body: "b" }, opts(comment));
    await notifyUserPush(8, { title: "t", body: "b" }, opts(comment));
    await notifyUserPush(
      7,
      { title: "t", body: "b" },
      opts({ ...comment, subject: "post:43" }),
    );
    await notifyUserPush(
      7,
      { title: "t", body: "b" },
      opts({ ...comment, kind: "other" }),
    );
    await notifyUserPush(7, { title: "t", body: "b" }, opts(comment));
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    vi.unstubAllGlobals();
  });

  it("does not coalesce pushes that ask for none", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ status: "ok" }] }),
    }));
    vi.stubGlobal("fetch", fetchSpy);
    await notifyUserPush(7, { title: "t", body: "b" });
    await notifyUserPush(7, { title: "t", body: "b" });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("comment pushes are coalesced by post", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("server/social-comments.ts", "utf8");
    expect(source).toContain(
      'coalesce: { subject: `post:${postId}`, kind: "comment_on_your_post" }',
    );
  });
});
