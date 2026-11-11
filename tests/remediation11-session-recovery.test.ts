import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as AuthModule from "../lib/_core/auth";
import type * as ApiModule from "../lib/_core/api";
import type * as AdmissionModule from "../lib/sec27-credential-admission";

const mocks = vi.hoisted(() => ({
  values: new Map<string, string>(),
  events: [] as string[],
  platform: { OS: "android" },
  failRecoveryWrite: false,
  failReceiptWrite: false,
  failMarkerRead: false,
  failMarkerDelete: false,
  failBearerDelete: false,
  memory: vi.fn(),
  disk: vi.fn(),
}));
vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("expo-image", () => ({
  Image: { clearMemoryCache: mocks.memory, clearDiskCache: mocks.disk },
}));
vi.mock("expo-secure-store", () => ({
  async getItemAsync(key: string) {
    if (key === "circles.sec27.incomplete-logout" && mocks.failMarkerRead)
      throw new Error("synthetic marker read failure");
    return mocks.values.get(key) ?? null;
  },
  async setItemAsync(key: string, value: string) {
    if (value.startsWith("{")) {
      const record = JSON.parse(value);
      if (mocks.failRecoveryWrite && !record.remoteConfirmed)
        throw new Error("synthetic protected write failure");
      if (mocks.failReceiptWrite && record.remoteConfirmed)
        throw new Error("synthetic receipt write failure");
      mocks.events.push(
        record.remoteConfirmed ? "receipt-persisted" : "proof-persisted",
      );
    }
    mocks.values.set(key, value);
  },
  async deleteItemAsync(key: string) {
    if (key === "circles.sec27.incomplete-logout" && mocks.failMarkerDelete)
      throw new Error("synthetic marker delete failure");
    if (key === "session" && mocks.failBearerDelete)
      throw new Error("synthetic bearer delete failure");
    if (key === "session") mocks.events.push("bearer-deleted");
    mocks.values.delete(key);
  },
}));
vi.mock("@/constants/oauth", () => ({
  SESSION_TOKEN_KEY: "session",
  USER_INFO_KEY: "userinfo",
  getApiRequestUrl: (path: string) => `https://api.synthetic.invalid${path}`,
}));

type Modules = {
  Auth: typeof AuthModule;
  Api: typeof ApiModule;
  admission: typeof AdmissionModule.credentialAdmission;
};
async function bootstrap(): Promise<Modules> {
  vi.resetModules();
  const Auth = await import("../lib/_core/auth");
  const Api = await import("../lib/_core/api");
  const { credentialAdmission: admission } =
    await import("../lib/sec27-credential-admission");
  await Auth.initializeCredentialAdmission();
  return { Auth, Api, admission };
}
const proof = `header.${btoa(JSON.stringify({ tokenUse: "logout-only" }))}.signature`;
const bearer = `header.${btoa(JSON.stringify({ logoutCredential: proof }))}.signature`;
let offline = false;
let loseAcknowledgement = false;
let logoutRequests = 0;
let remoteRevoked = false;
let lastLogoutHeader: string | null = null;
beforeEach(() => {
  mocks.values.clear();
  mocks.events.length = 0;
  mocks.values.set("session", bearer);
  mocks.values.set("userinfo", "private actor one");
  mocks.platform.OS = "android";
  mocks.failRecoveryWrite = false;
  mocks.failReceiptWrite = false;
  mocks.failMarkerRead = false;
  mocks.failMarkerDelete = false;
  mocks.failBearerDelete = false;
  mocks.memory.mockReset().mockResolvedValue(true);
  mocks.disk.mockReset().mockResolvedValue(true);
  offline = false;
  loseAcknowledgement = false;
  logoutRequests = 0;
  remoteRevoked = false;
  lastLogoutHeader = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith("/api/auth/logout")) {
        logoutRequests += 1;
        lastLogoutHeader = new Headers(options?.headers).get("Authorization");
        if (offline) throw new Error("synthetic offline");
        remoteRevoked = true;
        if (loseAcknowledgement) {
          loseAcknowledgement = false;
          throw new Error("synthetic lost acknowledgement");
        }
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { "content-type": "application/json" },
      });
    }),
  );
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
/** Invokes the same real source methods and drain/serialized transition as the provider. */
async function completeLogout(
  modules: Modules,
  navigation: () => void = () => undefined,
) {
  const { Auth, Api } = modules;
  const attempt = Auth.beginIncompleteLogoutCredentialAdmission();
  const { logoutNativeSessionAfterEmailAuthDrain } =
    await import("../hooks/native-login-transition");
  const { logoutAndPurgeClientSession } = await import("../lib/client-session");
  const { clearPrivateImageCaches } = await import("../lib/media-cache");
  await logoutNativeSessionAfterEmailAuthDrain({
    drainEmailAuthRequests: async () => {
      mocks.events.push("drained");
    },
    getNativeBearer: Auth.getSessionTokenForIncompleteLogoutRecovery,
    logoutAndPurge: async (captured) => {
      await logoutAndPurgeClientSession(
        async () => {
          if (!Auth.isIncompleteLogoutRemoteRevocationConfirmed()) {
            await Api.logout(captured);
            await Auth.confirmIncompleteLogoutRemoteRevocation();
          }
        },
        new QueryClient({ defaultOptions: { queries: { retry: false } } }),
        {
          clearLocalCredentials: Auth.clearLocalSessionCredentials,
          clearPrivateImageCaches,
          resetProtectedNavigation: navigation,
        },
        {
          confirmPersisted: attempt.confirmPersisted,
          clearAfterConfirmedLogout: () =>
            Auth.clearCredentialAdmissionAfterConfirmedLogout(attempt),
        },
      );
    },
  });
}
function record() {
  return JSON.parse(mocks.values.get("circles.sec27.incomplete-logout")!);
}

describe("AUTH-02 protected native logout recovery lifecycle", () => {
  it("persists only the nested logout proof before purge and cleans all recovery state on success", async () => {
    const modules = await bootstrap();
    await completeLogout(modules);
    expect(lastLogoutHeader).toBe(`Bearer ${proof}`);
    expect(mocks.events.indexOf("proof-persisted")).toBeGreaterThan(
      mocks.events.indexOf("drained"),
    );
    expect(mocks.events.indexOf("bearer-deleted")).toBeGreaterThan(
      mocks.events.indexOf("proof-persisted"),
    );
    expect(mocks.values.size).toBe(0);
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });

  it("recovers offline purge plus process restart without sending recovery authority to ordinary requests", async () => {
    let modules = await bootstrap();
    offline = true;
    await expect(completeLogout(modules)).rejects.toThrow();
    expect(mocks.values.has("session")).toBe(false);
    expect(record()).toMatchObject({
      credential: proof,
      remoteConfirmed: false,
    });
    expect(JSON.stringify([...mocks.values])).not.toContain(bearer);
    modules = await bootstrap();
    expect(modules.admission.getSnapshot().admitted).toBe(false);
    await expect(modules.Auth.getSessionToken()).resolves.toBeNull();
    await expect(
      modules.Auth.setSessionToken("replacement-account"),
    ).rejects.toThrow("recovery must finish");
    await modules.Api.apiCall("/api/auth/me", {
      headers: { Authorization: `Bearer ${proof}` },
    });
    const calls = vi.mocked(fetch).mock.calls;
    const ordinary = calls[calls.length - 1]![1];
    expect(new Headers(ordinary?.headers).has("Authorization")).toBe(false);
    expect(ordinary?.credentials).toBe("omit");
    offline = false;
    await completeLogout(modules);
    expect(lastLogoutHeader).toBe(`Bearer ${proof}`);
    expect(mocks.values.size).toBe(0);
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });

  it("retries lost acknowledgements with the preserved proof, not an active-login reread", async () => {
    let modules = await bootstrap();
    loseAcknowledgement = true;
    await expect(completeLogout(modules)).rejects.toThrow();
    expect(remoteRevoked).toBe(true);
    expect(record().credential).toBe(proof);
    modules = await bootstrap();
    await completeLogout(modules);
    expect(logoutRequests).toBe(2);
    expect(lastLogoutHeader).toBe(`Bearer ${proof}`);
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });

  it.each(["cache", "navigation", "marker", "bearer"])(
    "retains a credential-free protected receipt after acknowledged revocation with %s failure and resumes offline",
    async (failure) => {
      let modules = await bootstrap();
      if (failure === "cache") mocks.memory.mockResolvedValue(false);
      if (failure === "marker") mocks.failMarkerDelete = true;
      if (failure === "bearer") mocks.failBearerDelete = true;
      const navigation = () => {
        if (failure === "navigation")
          throw new Error("synthetic navigation failure");
      };
      await expect(completeLogout(modules, navigation)).rejects.toThrow();
      expect(record()).toEqual({
        version: 2,
        credential: null,
        remoteConfirmed: true,
      });
      modules = await bootstrap();
      expect(modules.admission.getSnapshot().admitted).toBe(false);
      expect(modules.Auth.isIncompleteLogoutRemoteRevocationConfirmed()).toBe(
        true,
      );
      mocks.memory.mockResolvedValue(true);
      mocks.failMarkerDelete = false;
      mocks.failBearerDelete = false;
      offline = true;
      await completeLogout(modules);
      expect(logoutRequests).toBe(1);
      expect(mocks.values.size).toBe(0);
      expect(modules.admission.getSnapshot().admitted).toBe(true);
    },
  );

  it("does not purge the only bearer when protected recovery writes fail, and permits a truthful retry", async () => {
    const modules = await bootstrap();
    mocks.failRecoveryWrite = true;
    await expect(completeLogout(modules)).rejects.toThrow(
      "could not be persisted",
    );
    expect(mocks.values.get("session")).toBe(bearer);
    expect(logoutRequests).toBe(0);
    expect(modules.admission.getSnapshot().admitted).toBe(false);
    mocks.failRecoveryWrite = false;
    await completeLogout(modules);
    expect(mocks.values.size).toBe(0);
  });

  it("retains the proof when acknowledgement receipt writes fail and re-confirms after restart", async () => {
    let modules = await bootstrap();
    mocks.failReceiptWrite = true;
    await expect(completeLogout(modules)).rejects.toThrow();
    expect(remoteRevoked).toBe(true);
    expect(record()).toMatchObject({
      credential: proof,
      remoteConfirmed: false,
    });
    modules = await bootstrap();
    mocks.failReceiptWrite = false;
    await completeLogout(modules);
    expect(logoutRequests).toBe(2);
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });

  it("keeps an offline legacy bearer in its ordinary fenced key and stores no app JWT in recovery, then confirms before purge after restart", async () => {
    const legacy = `header.${btoa(JSON.stringify({ openId: "legacy-actor" }))}.signature`;
    mocks.values.set("session", legacy);
    let modules = await bootstrap();
    offline = true;
    await expect(completeLogout(modules)).rejects.toThrow();
    expect(mocks.values.get("session")).toBe(legacy);
    expect(mocks.values.get("circles.sec27.incomplete-logout")).toBe("v1");
    await expect(modules.Auth.getSessionToken()).resolves.toBeNull();
    modules = await bootstrap();
    await expect(modules.Auth.getSessionToken()).resolves.toBeNull();
    offline = false;
    await completeLogout(modules);
    expect(lastLogoutHeader).toBe(`Bearer ${legacy}`);
    expect(mocks.events.indexOf("receipt-persisted")).toBeLessThan(
      mocks.events.indexOf("bearer-deleted"),
    );
    expect(mocks.values.size).toBe(0);
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });

  it("does not reinterpret an old orphaned barrier without any proof as remote confirmation", async () => {
    mocks.values.clear();
    mocks.values.set("circles.sec27.incomplete-logout", "v1");
    const modules = await bootstrap();
    await expect(completeLogout(modules)).rejects.toThrow();
    expect(logoutRequests).toBe(0);
    expect(modules.admission.getSnapshot().admitted).toBe(false);
    expect(record().remoteConfirmed).toBe(false);
  });

  it("does not turn an empty or negative HTTP 200 response into a revocation receipt", async () => {
    const modules = await bootstrap();
    for (const response of [{}, { success: false }]) {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify(response), {
          headers: { "content-type": "application/json" },
        }),
      );
      await expect(completeLogout(modules)).rejects.toThrow(
        "not explicitly confirmed",
      );
      expect(record()).toMatchObject({
        credential: proof,
        remoteConfirmed: false,
      });
      expect(modules.admission.getSnapshot().admitted).toBe(false);
    }
    await completeLogout(modules);
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });

  it("retains proof/receipt when retry begins synchronously before native marker hydration", async () => {
    mocks.values.clear();
    mocks.values.set(
      "circles.sec27.incomplete-logout",
      JSON.stringify({ version: 2, credential: proof, remoteConfirmed: false }),
    );
    vi.resetModules();
    const Auth = await import("../lib/_core/auth");
    const attempt = Auth.beginIncompleteLogoutCredentialAdmission();
    await expect(
      Auth.getSessionTokenForIncompleteLogoutRecovery(),
    ).resolves.toBe(proof);
    expect(await attempt.confirmPersisted()).toBe(true);
    expect(record().credential).toBe(proof);
  });

  it("does not overwrite unreadable protected authority and recovers when the marker read is available again", async () => {
    mocks.values.clear();
    const persisted = JSON.stringify({
      version: 2,
      credential: proof,
      remoteConfirmed: false,
    });
    mocks.values.set("circles.sec27.incomplete-logout", persisted);
    mocks.failMarkerRead = true;
    const modules = await bootstrap();
    await expect(completeLogout(modules)).rejects.toThrow();
    expect(mocks.values.get("circles.sec27.incomplete-logout")).toBe(persisted);
    expect(logoutRequests).toBe(0);
    expect(modules.admission.getSnapshot().admitted).toBe(false);
    mocks.failMarkerRead = false;
    await completeLogout(modules);
    expect(lastLogoutHeader).toBe(`Bearer ${proof}`);
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });

  it("keeps malformed protected markers closed and unchanged rather than fabricating confirmation", async () => {
    mocks.values.clear();
    mocks.values.set(
      "circles.sec27.incomplete-logout",
      "unreadable-record-format",
    );
    const modules = await bootstrap();
    await expect(completeLogout(modules)).rejects.toThrow();
    expect(logoutRequests).toBe(0);
    expect(mocks.values.get("circles.sec27.incomplete-logout")).toBe(
      "unreadable-record-format",
    );
    expect(modules.admission.getSnapshot().admitted).toBe(false);
  });
});
