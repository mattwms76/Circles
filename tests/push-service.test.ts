import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  notifyUserPush,
  pushNotificationBody,
  registerDevicePushToken,
  removeAllPushTokensForUser,
  unregisterDevicePushToken,
} from "../server/push-notifications";

const state = vi.hoisted(() => ({
  available: true,
  inserted: [] as unknown[],
  deleted: 0,
  selectRows: [] as { id: number; expoPushToken: string; locale?: string }[],
  lastConflict: null as unknown,
  conflict: false,
}));

vi.mock("../server/db", async () => {
  const db = {
    insert: () => ({
      values: (value: unknown) => ({
        onConflictDoUpdate: (conflict: { setWhere?: unknown }) => {
          state.lastConflict = conflict;
          // Ownership is enforced by the database: the conflict row is updated
          // only when setWhere matches, and returning() reports whether a row changed.
          // Model one changed row so the success path is exercised.
          return {
            returning: async () => {
              state.inserted.push(value);
              // When setWhere does not match (someone else owns the row), nothing changes.
              return state.conflict ? [] : [{ id: 1 }];
            },
          };
        },
      }),
    }),
    delete: () => ({
      where: async () => {
        state.deleted += 1;
      },
    }),
    // Unregister and sign-out disable the row (pushEnabled=false) and keep the
    // installation proof, so they are updates, not deletes. Report one row changed.
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => [{ id: 1 }],
          then: (resolve: (v: unknown) => void) => resolve(undefined),
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({ limit: async () => state.selectRows }),
        }),
      }),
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
  state.conflict = false;
  vi.restoreAllMocks();
});

describe("push token service fails honestly", () => {
  it("registers and unregisters when the database is available", async () => {
    await expect(
      registerDevicePushToken(7, {
        token: "ExponentPushToken[abcdefgh]",
        platform: "ios",
        installationSecret: "2a".repeat(32),
      }),
    ).resolves.toEqual({ success: true });
    expect(state.inserted).toHaveLength(1);
    await expect(
      unregisterDevicePushToken(
        7,
        "ExponentPushToken[abcdefgh]",
        "2a".repeat(32),
      ),
    ).resolves.toEqual({ success: true });
    // Sign-out disables rows and keeps their installation proof; it never deletes.
    await removeAllPushTokensForUser(7);
    expect(state.deleted).toBe(0);
  });

  it("re-registering keeps the token with its existing owner, not the caller", async () => {
    // The upsert must constrain the update to the calling account: knowing or
    // guessing another person's Expo token must not detach their device or move
    // it onto the caller's account.
    state.lastConflict = null;
    await expect(
      registerDevicePushToken(7, {
        token: "ExponentPushToken[abcdefgh]",
        platform: "ios",
        installationSecret: "2a".repeat(32),
      }),
    ).resolves.toEqual({ success: true });
    const where = (state.lastConflict as { setWhere?: unknown })?.setWhere;
    expect(where).toBeDefined();
  });

  it("refuses to move a token onto a different account", async () => {
    state.conflict = true;
    await expect(
      registerDevicePushToken(8, {
        token: "ExponentPushToken[abcdefgh]",
        platform: "ios",
        installationSecret: "3b".repeat(32),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("keeps message text out of the default push body", () => {
    expect(pushNotificationBody("secret message text")).toBe(
      "You have a new message.",
    );
    expect(
      pushNotificationBody("secret message text", {
        CIRCLES_PUSH_MESSAGE_PREVIEWS: "true",
      }),
    ).toBe("secret message text");
  });

  it("rejects register, unregister and remove-all instead of reporting success when the database is down", async () => {
    state.available = false;
    await expect(
      registerDevicePushToken(7, {
        token: "ExponentPushToken[abcdefgh]",
        platform: "ios",
        installationSecret: "2a".repeat(32),
      }),
    ).rejects.toMatchObject({ name: "DatabaseUnavailableError" });
    await expect(
      unregisterDevicePushToken(
        7,
        "ExponentPushToken[abcdefgh]",
        "2a".repeat(32),
      ),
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
    state.selectRows = [
      { id: 1, expoPushToken: "ExponentPushToken[abcdefgh]" },
    ];
    await notifyUserPush(7, { title: "t", body: "private preview" });
    vi.unstubAllGlobals();
    const lines = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(lines).toContain("push.send_failed");
    expect(lines).not.toContain("ExponentPushToken");
    expect(lines).not.toContain("private preview");
  });
});
