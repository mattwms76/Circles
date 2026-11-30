import { beforeEach, describe, expect, it, vi } from "vitest";

import { unregisterForPushNotifications } from "../lib/push-registration";

const platform = vi.hoisted(() => ({ OS: "ios" as string }));
vi.mock("react-native", () => ({ Platform: platform }));

vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => "a".repeat(64),
  setItemAsync: async () => undefined,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device",
}));
const notifications = vi.hoisted(() => ({
  granted: true,
  token: "ExponentPushToken[abcdefgh]",
  tokenCalls: 0,
}));
vi.mock("expo-notifications", () => ({
  getPermissionsAsync: async () => ({
    granted: notifications.granted,
    canAskAgain: true,
  }),
  requestPermissionsAsync: async () => {
    throw new Error("sign-out must never prompt for permission");
  },
  getExpoPushTokenAsync: async () => {
    notifications.tokenCalls += 1;
    return { data: notifications.token };
  },
}));

beforeEach(() => {
  platform.OS = "ios";
  notifications.granted = true;
  notifications.tokenCalls = 0;
});

describe("unregisterForPushNotifications (sign-out)", () => {
  it("removes this device's token from the signed-in account", async () => {
    const unregister = vi.fn(async () => ({ success: true }));
    await expect(unregisterForPushNotifications(unregister)).resolves.toBe(
      true,
    );
    expect(unregister).toHaveBeenCalledWith({
      token: "ExponentPushToken[abcdefgh]",
      installationSecret: "a".repeat(64),
    });
  });

  it("does nothing on web and never prompts without permission", async () => {
    const unregister = vi.fn(async () => ({}));
    platform.OS = "web";
    await expect(unregisterForPushNotifications(unregister)).resolves.toBe(
      true,
    );
    platform.OS = "android";
    notifications.granted = false;
    await expect(unregisterForPushNotifications(unregister)).resolves.toBe(
      true,
    );
    expect(unregister).not.toHaveBeenCalled();
  });

  it("reports false (not success) when the server could not remove the token", async () => {
    const failing = vi.fn(async () => {
      throw new Error("503");
    });
    await expect(unregisterForPushNotifications(failing)).resolves.toBe(false);
  });

  it("never blocks sign-out longer than its time limit", async () => {
    const hanging = vi.fn(() => new Promise<unknown>(() => undefined));
    const started = Date.now();
    await expect(unregisterForPushNotifications(hanging, 50)).resolves.toBe(
      false,
    );
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
