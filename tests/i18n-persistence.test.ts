import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "circles.preferred-locale.v1";

function stubLocalStorage(seed: Record<string, string> = {}) {
  const store = new Map(Object.entries(seed));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.doUnmock("../lib/i18n/locale-storage");
  vi.doUnmock("expo-secure-store");
  vi.resetModules();
});

describe("saved language (web localStorage)", () => {
  it("restores a saved shipped locale on the next start", async () => {
    stubLocalStorage({ [KEY]: "es" });
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    expect(i18n.getLocale()).toBe("es");
    expect(i18n.t("feed.photoSharedBy", { name: "Ada" })).toBe(
      "Foto compartida por Ada",
    );
    await expect(i18n.localeHydration).resolves.toBe("es");
  });

  it("ignores a saved value that is not a shipped locale", async () => {
    stubLocalStorage({ [KEY]: "toString" });
    vi.resetModules();
    const { getLocale, LOCALE_STORAGE_KEY } = await import("../lib/i18n");
    expect(LOCALE_STORAGE_KEY).toBe(KEY);
    expect(getLocale()).not.toBe("toString");
  });

  it("saves shipped choices but never the development pseudo-locale", async () => {
    vi.stubEnv("EXPO_PUBLIC_I18N_PSEUDO", "");
    const store = stubLocalStorage();
    vi.resetModules();
    const { setLocale, PSEUDO_LOCALE } = await import("../lib/i18n");
    setLocale("es");
    expect(store.get(KEY)).toBe("es");
    vi.stubEnv("EXPO_PUBLIC_I18N_PSEUDO", "1");
    setLocale(PSEUDO_LOCALE);
    expect(store.get(KEY)).toBe("es");
  });

  it("isShippedLocale accepts only shipped locale keys", async () => {
    const { isShippedLocale } = await import("../lib/i18n/locales");
    expect(isShippedLocale("es")).toBe(true);
    expect(isShippedLocale("en")).toBe(true);
    expect(isShippedLocale("en-XA")).toBe(false);
    expect(isShippedLocale("constructor")).toBe(false);
  });
});

describe("saved language (iOS/Android SecureStore)", () => {
  function mockSecureStore(seed: Record<string, string> = {}) {
    const store = new Map(Object.entries(seed));
    const secure = {
      getItemAsync: vi.fn(async (k: string) => store.get(k) ?? null),
      deleteItemAsync: vi.fn(async (k: string) => {
        store.delete(k);
      }),
      setItemAsync: vi.fn(async (k: string, v: string) => {
        store.set(k, v);
      }),
    };
    vi.doMock("expo-secure-store", () => secure);
    // Metro resolves locale-storage.native.ts on iOS/Android; do the same here.
    vi.doMock(
      "../lib/i18n/locale-storage",
      () => import("../lib/i18n/locale-storage.native"),
    );
    return { store, secure };
  }

  it("hydrates the saved locale after start-up and notifies subscribers", async () => {
    let release!: (value: string | null) => void;
    const secure = {
      getItemAsync: vi.fn(
        () =>
          new Promise<string | null>((resolve) => {
            release = resolve;
          }),
      ),
      setItemAsync: vi.fn(async () => undefined),
    };
    vi.doMock("expo-secure-store", () => secure);
    vi.doMock(
      "../lib/i18n/locale-storage",
      () => import("../lib/i18n/locale-storage.native"),
    );
    vi.stubGlobal("navigator", { languages: ["en-GB"] });
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    // First render uses the device locale; storage is still being read.
    expect(i18n.getLocale()).toBe("en");
    let notified = 0;
    const unsubscribe = i18n.subscribeLocale(() => {
      notified += 1;
    });
    release("es");
    await expect(i18n.localeHydration).resolves.toBe("es");
    unsubscribe();
    expect(secure.getItemAsync).toHaveBeenCalledWith(KEY);
    expect(i18n.getLocale()).toBe("es");
    expect(notified).toBe(1);
  });

  it("writes the choice to SecureStore", async () => {
    const { store, secure } = mockSecureStore();
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    await i18n.localeHydration;
    await i18n.saveLocaleChoice(i18n.getLocale() === "es" ? "en" : "es");
    expect(secure.setItemAsync).toHaveBeenCalledTimes(1);
    expect(store.get(KEY)).toBe(i18n.getLocale());
  });

  it("does not let a late hydration override a choice made meanwhile", async () => {
    let release!: (value: string | null) => void;
    const secure = {
      getItemAsync: vi.fn(
        () =>
          new Promise<string | null>((resolve) => {
            release = resolve;
          }),
      ),
      setItemAsync: vi.fn(async () => undefined),
    };
    vi.doMock("expo-secure-store", () => secure);
    vi.doMock(
      "../lib/i18n/locale-storage",
      () => import("../lib/i18n/locale-storage.native"),
    );
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    i18n.setLocale("en");
    release("es");
    await expect(i18n.localeHydration).resolves.toBe("en");
    expect(i18n.getLocale()).toBe("en");
  });

  it("keeps the device locale when SecureStore fails", async () => {
    vi.doMock("expo-secure-store", () => ({
      getItemAsync: vi.fn(async () => {
        throw new Error("keychain unavailable");
      }),
      setItemAsync: vi.fn(async () => undefined),
    }));
    vi.doMock(
      "../lib/i18n/locale-storage",
      () => import("../lib/i18n/locale-storage.native"),
    );
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    const before = i18n.getLocale();
    await expect(i18n.localeHydration).resolves.toBe(before);
  });
});
