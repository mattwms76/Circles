import { QueryClient } from "@tanstack/react-query";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { SignJWT, decodeJwt } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ApplicationSessionBinding,
  NewApplicationSession,
} from "../server/_core/application-sessions";
import { sdk } from "../server/_core/sdk";
import { registerOAuthRoutes } from "../server/_core/oauth";
import { logoutCredentialFromSession } from "../lib/logout-recovery";

const seam = vi.hoisted(() => {
  process.env.CIRCLES_APP_ID = "legacy-recovery-synthetic-app";
  process.env.CIRCLES_SESSION_SECRET =
    "synthetic-legacy-recovery-key-not-a-real-secret";
  process.env.CIRCLES_OAUTH_API_URL = "https://oauth.synthetic.invalid";
  process.env.FRONTEND_ORIGIN = "https://web.synthetic.invalid";
  const rows = new Map<
    string,
    NewApplicationSession & { revokedAt: Date | null }
  >();
  const watermarks = new Map<string, Date>();
  return {
    rows,
    values: new Map<string, string>(),
    base: "",
    failStore: false,
    failReceipt: false,
    failMarkerDelete: false,
    events: [] as string[],
    store: {
      async create(row: NewApplicationSession) {
        rows.set(row.sessionId, { ...row, revokedAt: null });
      },
      async findActive(binding: ApplicationSessionBinding, now: Date) {
        if (seam.failStore) throw new Error("synthetic durable unavailable");
        const row = rows.get(binding.sessionId);
        return row &&
          !(
            watermarks.get(`${binding.openId}\0${binding.appId}`)! >=
            row.createdAt
          ) &&
          row.openId === binding.openId &&
          row.appId === binding.appId &&
          !row.revokedAt &&
          row.expiresAt > now
          ? row
          : null;
      },
      async revokeAll(account: { openId: string; appId: string }, when: Date) {
        if (seam.failStore) throw new Error("synthetic durable unavailable");
        const key = `${account.openId}\0${account.appId}`;
        const previous = watermarks.get(key);
        watermarks.set(key, previous && previous > when ? previous : when);
        for (const row of rows.values()) {
          if (
            row.openId === account.openId &&
            row.appId === account.appId &&
            !row.revokedAt
          )
            row.revokedAt = when;
        }
      },
      async revoke(binding: ApplicationSessionBinding, when: Date) {
        if (seam.failStore) throw new Error("synthetic durable unavailable");
        seam.events.push("remote-revoked");
        const row = rows.get(binding.sessionId);
        if (row && row.openId === binding.openId && row.appId === binding.appId)
          row.revokedAt = when;
      },
    },
  };
});
vi.mock("../server/_core/application-sessions", () => ({
  applicationSessionStore: seam.store,
}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-secure-store", () => ({
  async getItemAsync(key: string) {
    return seam.values.get(key) ?? null;
  },
  async setItemAsync(key: string, value: string) {
    if (key === "circles.sec27.incomplete-logout" && value.startsWith("{")) {
      const record = JSON.parse(value);
      if (record.remoteConfirmed && seam.failReceipt)
        throw new Error("synthetic receipt unavailable");
      if (record.remoteConfirmed) seam.events.push("receipt-persisted");
    }
    seam.values.set(key, value);
  },
  async deleteItemAsync(key: string) {
    if (key === "circles.sec27.incomplete-logout" && seam.failMarkerDelete)
      throw new Error("synthetic marker unavailable");
    if (key === "session") seam.events.push("bearer-deleted");
    seam.values.delete(key);
  },
}));
vi.mock("@/constants/oauth", () => ({
  SESSION_TOKEN_KEY: "session",
  USER_INFO_KEY: "userinfo",
  getApiRequestUrl: (path: string) => `${seam.base}${path}`,
}));
let server: Server | undefined;
let offline = false;
let loseAcknowledgement = false;
let requests = 0;
const realFetch = globalThis.fetch;
beforeEach(async () => {
  vi.resetModules();
  seam.rows.clear();
  seam.values.clear();
  seam.events.length = 0;
  seam.failStore = false;
  seam.failReceipt = false;
  seam.failMarkerDelete = false;
  offline = false;
  loseAcknowledgement = false;
  requests = 0;
  const app = express();
  registerOAuthRoutes(app);
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const port = (server.address() as AddressInfo).port;
  expect([3000, 8081]).not.toContain(port);
  seam.base = `http://127.0.0.1:${port}`;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
      requests += 1;
      if (offline) throw new Error("synthetic offline");
      const response = await realFetch(url, {
        ...options,
        signal: AbortSignal.timeout(2000),
      });
      if (loseAcknowledgement) {
        loseAcknowledgement = false;
        await response.arrayBuffer();
        throw new Error(
          "synthetic acknowledgement lost after real route revocation",
        );
      }
      return response;
    }),
  );
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  server?.closeAllConnections();
  if (server)
    await new Promise<void>((resolve, reject) =>
      server!.close((error) => (error ? reject(error) : resolve())),
    );
  server = undefined;
});
async function signedLegacy(
  expired = false,
  appId = "legacy-recovery-synthetic-app",
) {
  const now = Math.floor(Date.now() / 1000);
  const sessionId = "L".repeat(43);
  const expiresAt = now + (expired ? -60 : 3600);
  const token = await new SignJWT({
    openId: "legacy-numeric-actor",
    appId,
    name: "",
    userId: 7,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setJti(sessionId)
    .setIssuedAt(now - 120)
    .setExpirationTime(expiresAt)
    .sign(
      new TextEncoder().encode(
        "synthetic-legacy-recovery-key-not-a-real-secret",
      ),
    );
  await seam.store.create({
    sessionId,
    openId: "legacy-numeric-actor",
    appId,
    createdAt: new Date(),
    expiresAt: new Date(expiresAt * 1000),
  });
  seam.values.set("session", token);
  seam.values.set("userinfo", "synthetic private actor state");
  return token;
}
async function bootstrap() {
  vi.resetModules();
  const Auth = await import("../lib/_core/auth");
  const Api = await import("../lib/_core/api");
  const { credentialAdmission: admission } =
    await import("../lib/credential-admission");
  await Auth.initializeCredentialAdmission();
  return { Auth, Api, admission };
}
async function logout(modules: Awaited<ReturnType<typeof bootstrap>>) {
  const { Auth, Api } = modules;
  const attempt = Auth.beginIncompleteLogoutCredentialAdmission();
  const captured = await Auth.getSessionTokenForIncompleteLogoutRecovery();
  const { logoutAndPurgeClientSession } = await import("../lib/client-session");
  await logoutAndPurgeClientSession(
    async () => {
      if (!Auth.isIncompleteLogoutRemoteRevocationConfirmed()) {
        await Api.logout(captured);
        await Auth.confirmIncompleteLogoutRemoteRevocation();
      }
    },
    new QueryClient(),
    {
      clearLocalCredentials: Auth.clearLocalSessionCredentials,
      clearPrivateImageCaches: async () => undefined,
      resetProtectedNavigation: () => undefined,
    },
    {
      confirmPersisted: attempt.confirmPersisted,
      clearAfterConfirmedLogout: () =>
        Auth.clearCredentialAdmissionAfterConfirmedLogout(attempt),
    },
  );
}

describe("IR-02 real signed legacy logout transition with actual loopback route and controlled durable store", () => {
  it("keeps offline legacy authority solely in the original fenced bearer key and confirms remotely before purging after restart", async () => {
    const legacy = await signedLegacy();
    expect(logoutCredentialFromSession(legacy)).toBeNull();
    await expect(sdk.verifySession(legacy)).resolves.toMatchObject({
      userId: 7,
    });
    let modules = await bootstrap();
    offline = true;
    await expect(logout(modules)).rejects.toThrow();
    expect(seam.values.get("session")).toBe(legacy);
    expect(seam.values.get("circles.sec27.incomplete-logout")).toBe("v1");
    await expect(modules.Auth.getSessionToken()).resolves.toBeNull();
    modules = await bootstrap();
    await expect(modules.Auth.getSessionToken()).resolves.toBeNull();
    await expect(modules.Auth.setSessionToken("replacement")).rejects.toThrow(
      "recovery must finish",
    );
    seam.failStore = true;
    // An unreachable session store is an infrastructure failure, not "signed out".
    await expect(sdk.verifySession(legacy)).rejects.toMatchObject({
      name: "AuthInfrastructureError",
    });
    seam.failStore = false;
    offline = false;
    await logout(modules);
    expect(seam.events.indexOf("receipt-persisted")).toBeLessThan(
      seam.events.indexOf("bearer-deleted"),
    );
    expect(seam.values.size).toBe(0);
    await expect(sdk.verifySession(legacy)).resolves.toBeNull();
    expect(modules.admission.getSnapshot().admitted).toBe(true);
  });
  it.each(["lost-ack", "receipt", "store"])(
    "preserves the original legacy bearer on %s and safely retries the actual exact-session route after restart",
    async (failure) => {
      const legacy = await signedLegacy();
      let modules = await bootstrap();
      loseAcknowledgement = failure === "lost-ack";
      seam.failReceipt = failure === "receipt";
      seam.failStore = failure === "store";
      await expect(logout(modules)).rejects.toThrow();
      expect(seam.values.get("session")).toBe(legacy);
      expect(seam.values.get("circles.sec27.incomplete-logout")).toBe("v1");
      expect(modules.admission.getSnapshot().admitted).toBe(false);
      modules = await bootstrap();
      seam.failReceipt = false;
      seam.failStore = false;
      await logout(modules);
      expect(seam.values.size).toBe(0);
      await expect(sdk.verifySession(legacy)).resolves.toBeNull();
      expect(requests).toBe(2);
    },
  );
  it("stores only a credential-free receipt after legacy revocation when marker cleanup fails, and resumes offline", async () => {
    const legacy = await signedLegacy();
    let modules = await bootstrap();
    seam.failMarkerDelete = true;
    await expect(logout(modules)).rejects.toThrow();
    expect(
      JSON.parse(seam.values.get("circles.sec27.incomplete-logout")!),
    ).toEqual({ version: 2, credential: null, remoteConfirmed: true });
    expect(JSON.stringify([...seam.values])).not.toContain(legacy);
    await expect(sdk.verifySession(legacy)).resolves.toBeNull();
    modules = await bootstrap();
    seam.failMarkerDelete = false;
    offline = true;
    await logout(modules);
    expect(requests).toBe(1);
    expect(seam.values.size).toBe(0);
  });
  it("confirms an expired exact signed legacy binding without ever admitting it as an application session", async () => {
    const legacy = await signedLegacy(true);
    await expect(sdk.verifySession(legacy)).resolves.toBeNull();
    const modules = await bootstrap();
    await logout(modules);
    expect(seam.values.size).toBe(0);
    expect(requests).toBe(1);
  });
  it("never purges a tampered or app-mismatched legacy credential on a rejected transition", async () => {
    const wrongApp = await signedLegacy(false, "wrong-app");
    const parts = wrongApp.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]![0] === "A" ? "B" : "A"}${parts[2]!.slice(1)}`;
    for (const token of [wrongApp, tampered]) {
      seam.values.set("session", token);
      const modules = await bootstrap();
      await expect(logout(modules)).rejects.toThrow();
      expect(seam.values.get("session")).toBe(token);
      expect(seam.values.get("circles.sec27.incomplete-logout")).toBe("v1");
      await expect(sdk.verifySession(token)).resolves.toBeNull();
    }
  });
  it("keeps new narrow proof persistence cryptographically unable to admit before revocation", async () => {
    const bearer = await sdk.createSessionToken("fresh-actor", { userId: 8 });
    const proof = logoutCredentialFromSession(bearer)!;
    expect(decodeJwt(proof).tokenUse).toBe("logout-only");
    await expect(sdk.verifySession(bearer)).resolves.not.toBeNull();
    await expect(sdk.verifySession(proof)).resolves.toBeNull();
    seam.values.set("session", bearer);
    const modules = await bootstrap();
    offline = true;
    await expect(logout(modules)).rejects.toThrow();
    const stored = JSON.parse(
      seam.values.get("circles.sec27.incomplete-logout")!,
    );
    expect(stored.credential).toBe(proof);
    await expect(sdk.verifySession(stored.credential)).resolves.toBeNull();
    expect(JSON.stringify([...seam.values])).not.toContain(bearer);
  });
});
