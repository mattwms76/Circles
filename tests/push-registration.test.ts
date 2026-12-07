import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  sequence: [] as string[],
  failWrite: false,
}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => state.storage.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    if (state.failWrite) throw new Error("locked");
    state.storage.set(key, value);
    state.sequence.push(
      key.endsWith(".owner") ? `owner:${value}` : "credential",
    );
  },
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device-only",
}));
vi.mock("expo-crypto", () => ({
  getRandomBytesAsync: async () => new Uint8Array(32).fill(42),
}));
vi.mock("expo-notifications", () => ({
  getPermissionsAsync: async () => ({ granted: true }),
  getExpoPushTokenAsync: async () => ({ data: "ExponentPushToken[abcdefgh]" }),
}));
beforeEach(() => {
  vi.resetModules();
  state.storage.clear();
  state.sequence = [];
  state.failWrite = false;
});
describe("native installation credential lifecycle", () => {
  it("persists a device-only random credential before registering and retains it over logout/login", async () => {
    const { registerForPushNotifications, unregisterForPushNotifications } =
      await import("../lib/push-registration");
    const register = vi.fn(async () => {
      state.sequence.push("network");
    });
    await registerForPushNotifications(register, 1);
    expect(state.sequence).toEqual(["credential", "network", "owner:1"]);
    const proof = register.mock.calls[0];
    expect(proof).toBeDefined();
    const unregister = vi.fn(async () => ({}));
    await unregisterForPushNotifications(unregister);
    const second = vi.fn(async () => ({}));
    await registerForPushNotifications(second, 2);
    expect(second).toHaveBeenCalledWith(
      expect.objectContaining({
        installationSecret: "2a".repeat(32),
        previousUserId: 1,
      }),
    );
    expect(unregister).toHaveBeenCalledWith(
      expect.objectContaining({ installationSecret: "2a".repeat(32) }),
    );
  });
  it("serializes a slow A response before B so it cannot overwrite B's durable owner", async () => {
    const { registerForPushNotifications } =
      await import("../lib/push-registration");
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const a = registerForPushNotifications(async () => {
      started();
      await pending;
    }, 1);
    await entered;
    const second = vi.fn(async () => ({}));
    const b = registerForPushNotifications(second, 2);
    expect(second).not.toHaveBeenCalled();
    release();
    await Promise.all([a, b]);
    expect(second).toHaveBeenCalledWith(
      expect.objectContaining({ previousUserId: 1 }),
    );
    expect(state.storage.get("circles.push.installation.v1.owner")).toBe("2");
  });
  it("never writes a server registration when credential persistence fails", async () => {
    const { registerForPushNotifications } =
      await import("../lib/push-registration");
    state.failWrite = true;
    const register = vi.fn(async () => ({}));
    await expect(registerForPushNotifications(register, 1)).resolves.toBeNull();
    expect(register).not.toHaveBeenCalled();
  });
});

describe("push permission prompt timing", () => {
  it("does not prompt on sign-in, but prompts once the member opts in", async () => {
    const requestPermissionsAsync = vi.fn(async () => ({ granted: true }));
    vi.doMock("expo-notifications", () => ({
      getPermissionsAsync: async () => ({ granted: false, canAskAgain: true }),
      requestPermissionsAsync,
      getExpoPushTokenAsync: async () => ({
        data: "ExponentPushToken[abcdefgh]",
      }),
    }));
    const { registerForPushNotifications, enablePushNotifications } =
      await import("../lib/push-registration");
    const register = vi.fn(async () => ({}));

    await expect(registerForPushNotifications(register, 1)).resolves.toBeNull();
    expect(requestPermissionsAsync).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();

    await expect(enablePushNotifications(register, 1)).resolves.toBe(
      "ExponentPushToken[abcdefgh]",
    );
    expect(requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledTimes(1);
    vi.doUnmock("expo-notifications");
  });
});
