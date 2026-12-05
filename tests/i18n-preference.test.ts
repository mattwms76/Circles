import { afterEach, describe, expect, it, vi } from "vitest";
const KEY = "circles.preferred-locale.v1";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.doUnmock("../lib/i18n/locale-storage");
  vi.doUnmock("expo-secure-store");
  vi.resetModules();
});

describe("language preference reset", () => {
  it("persists an explicit selection even when it equals the device language, then removes it on reset", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
    vi.stubGlobal("navigator", { languages: ["es-MX"] });
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    expect(i18n.getLocale()).toBe("es");
    await i18n.saveLocaleChoice("es");
    expect(store.get(KEY)).toBe("es");
    expect(i18n.getLocalePreference()).toBe("es");
    vi.stubGlobal("navigator", { languages: ["en-GB"] });
    expect(await i18n.resetLocaleToDevice()).toBe(true);
    expect(store.has(KEY)).toBe(false);
    expect(i18n.getLocale()).toBe("en");
    expect(i18n.getLocalePreference()).toBeNull();
  });
  it("reports storage failure without claiming the choice was remembered", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw new Error("quota");
        },
        removeItem: () => {
          throw new Error("locked");
        },
      },
    });
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    expect(await i18n.saveLocaleChoice("es")).toBe(false);
    expect(i18n.getLocale()).toBe("es");
    expect(await i18n.resetLocaleToDevice()).toBe(false);
  });
  it("reset fences late native hydration and serialized deletion follows an older write", async () => {
    let hydrate!: (value: string | null) => void;
    let finishSave!: () => void;
    const operations: string[] = [];
    const pendingSave = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    vi.doMock("expo-secure-store", () => ({
      getItemAsync: () =>
        new Promise<string | null>((resolve) => {
          hydrate = resolve;
        }),
      setItemAsync: async () => {
        operations.push("save-start");
        await pendingSave;
        operations.push("save-end");
      },
      deleteItemAsync: async () => {
        operations.push("delete");
      },
    }));
    vi.doMock(
      "../lib/i18n/locale-storage",
      () => import("../lib/i18n/locale-storage.native"),
    );
    vi.stubGlobal("navigator", { languages: ["en-US"] });
    vi.resetModules();
    const i18n = await import("../lib/i18n");
    const saving = i18n.saveLocaleChoice("es");
    await Promise.resolve();
    const reset = i18n.resetLocaleToDevice();
    hydrate("es");
    await i18n.localeHydration;
    expect(i18n.getLocale()).toBe("en");
    expect(operations).toEqual(["save-start"]);
    finishSave();
    expect(await saving).toBe(true);
    expect(await reset).toBe(true);
    expect(operations).toEqual(["save-start", "save-end", "delete"]);
    expect(i18n.getLocalePreference()).toBeNull();
  });
});
