import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPrivateImageCaches } from "../lib/media-cache";
import { admitActorAfterPrivateCacheCleanup } from "../lib/session-cache-admission";
import { completeNativeLoginTransition } from "../hooks/native-login-transition";
import {
  logoutAndPurgeClientSession,
  ClientSessionLogoutIncompleteError,
} from "../lib/client-session";

const mocks = vi.hoisted(() => ({
  platform: { OS: "android" },
  memory: vi.fn(),
  disk: vi.fn(),
}));
vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("expo-image", () => ({
  Image: { clearMemoryCache: mocks.memory, clearDiskCache: mocks.disk },
}));
beforeEach(() => {
  mocks.platform.OS = "android";
  mocks.memory.mockReset().mockResolvedValue(true);
  mocks.disk.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());
function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe("MEDIA-01 explicit native cache success", () => {
  it.each([
    [false, true],
    [true, false],
    [false, false],
    [undefined, true],
  ])(
    "fails closed for memory=%s disk=%s and retains the logout barrier",
    async (memory, disk) => {
      mocks.memory.mockResolvedValue(memory);
      mocks.disk.mockResolvedValue(disk);
      const remove = vi.fn(async () => true);
      const qc = client();
      qc.setQueryData(["private-actor-one"], ["private image"]);
      await expect(
        logoutAndPurgeClientSession(
          async () => undefined,
          qc,
          {
            clearLocalCredentials: async () => ({
              platform: "native",
              nativeBearer: "cleared",
              cachedUserInfo: "cleared",
              httpOnlySessionCookie: "not_applicable",
            }),
            clearPrivateImageCaches,
            resetProtectedNavigation: () => undefined,
          },
          {
            confirmPersisted: async () => true,
            clearAfterConfirmedLogout: remove,
          },
        ),
      ).rejects.toBeInstanceOf(ClientSessionLogoutIncompleteError);
      expect(remove).not.toHaveBeenCalled();
      expect(qc.getQueryCache().getAll()).toHaveLength(0);
      expect(mocks.memory).toHaveBeenCalledOnce();
      expect(mocks.disk).toHaveBeenCalledOnce();
    },
  );

  it("waits for both explicit native successes and preserves rejected-clear errors", async () => {
    let resolveDisk!: (value: boolean) => void;
    mocks.disk.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveDisk = resolve;
      }),
    );
    let completed = false;
    const clear = clearPrivateImageCaches().then(() => {
      completed = true;
    });
    await Promise.resolve();
    expect(completed).toBe(false);
    resolveDisk(true);
    await clear;
    expect(completed).toBe(true);
    mocks.disk.mockRejectedValue(new Error("synthetic native cache error"));
    await expect(clearPrivateImageCaches()).rejects.toThrow(
      "synthetic native cache error",
    );
  });

  it("treats web native-cache APIs as not applicable rather than a failed native purge", async () => {
    mocks.platform.OS = "web";
    mocks.memory.mockResolvedValue(false);
    mocks.disk.mockResolvedValue(false);
    await expect(clearPrivateImageCaches()).resolves.toBeUndefined();
    expect(mocks.memory).not.toHaveBeenCalled();
    expect(mocks.disk).not.toHaveBeenCalled();
  });

  it("does not verify/admit a new native account after a cache-clear failure", async () => {
    mocks.memory.mockResolvedValue(false);
    const invalidate = vi.fn(async () => undefined);
    const refetch = vi.fn(async () => ({ data: { id: 22 } }));
    await expect(
      completeNativeLoginTransition({
        queryClient: client(),
        resetLoginModal: vi.fn(),
        resetSigning: vi.fn(),
        clearCachedUser: async () => undefined,
        clearPrivateImageCaches,
        invalidateAuth: invalidate,
        refetchAuth: refetch,
      }),
    ).rejects.toThrow("not confirmed");
    expect(invalidate).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
  });

  it("admits replacement actors only after cache and state cleanup; fences superseded completions", async () => {
    let resolveCache!: () => void;
    const admit = vi.fn();
    let current = true;
    const pending = admitActorAfterPrivateCacheCleanup({
      resetActorState: async () => undefined,
      clearPrivateImageCaches: () =>
        new Promise<void>((resolve) => {
          resolveCache = resolve;
        }),
      isCurrent: () => current,
      admit,
    });
    await Promise.resolve();
    expect(admit).not.toHaveBeenCalled();
    current = false;
    resolveCache();
    await expect(pending).resolves.toBe(false);
    expect(admit).not.toHaveBeenCalled();
    current = true;
    await expect(
      admitActorAfterPrivateCacheCleanup({
        resetActorState: async () => undefined,
        clearPrivateImageCaches,
        isCurrent: () => current,
        admit,
      }),
    ).resolves.toBe(true);
    expect(admit).toHaveBeenCalledOnce();
    mocks.disk.mockResolvedValue(false);
    await expect(
      admitActorAfterPrivateCacheCleanup({
        resetActorState: async () => undefined,
        clearPrivateImageCaches,
        isCurrent: () => current,
        admit,
      }),
    ).rejects.toThrow("not confirmed");
    expect(admit).toHaveBeenCalledOnce();
  });
});
