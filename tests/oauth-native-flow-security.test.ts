import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CIRCLES_NATIVE_OAUTH_REDIRECT_URI } from "../shared/oauth-redirect-contract";
import {
  decodeOAuthState,
  encodeOAuthState,
  registerOAuthRoutes,
} from "../server/_core/oauth";
import { fingerprintOAuthPendingStateSecret } from "../server/_core/oauth-pending-state";
import { NATIVE_OAUTH_HANDOFF_TTL_MS } from "../server/_core/oauth-native-handoff";

const mocks = vi.hoisted(() => {
  process.env.CIRCLES_APP_ID = "circles-oauth-security-test";
  process.env.CIRCLES_SESSION_SECRET =
    "synthetic-oauth-cookie-signing-secret-for-security-tests";
  process.env.CIRCLES_OAUTH_PORTAL_URL = "https://oauth.synthetic.invalid";
  process.env.FRONTEND_ORIGIN = "https://web.synthetic.invalid";
  return {
    createWeb: vi.fn(),
    consumeWeb: vi.fn(),
    createNative: vi.fn(),
    consumeNativeCallback: vi.fn(),
    exchangeCodeForToken: vi.fn(),
    getUserInfo: vi.fn(),
    createSessionToken: vi.fn(),
    getUserByOpenId: vi.fn(),
    upsertUser: vi.fn(),
  };
});
vi.mock("../server/_core/oauth-pending-state", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../server/_core/oauth-pending-state")
  >()),
  oauthPendingStateStore: {
    createWeb: mocks.createWeb,
    consumeWeb: mocks.consumeWeb,
    createNative: mocks.createNative,
    consumeNativeCallback: mocks.consumeNativeCallback,
  },
}));
vi.mock("../server/_core/sdk", () => ({
  sdk: {
    beginAuthentication: vi.fn(async () => "synthetic-auth-order"),
    exchangeCodeForToken: mocks.exchangeCodeForToken,
    getUserInfo: mocks.getUserInfo,
    createSessionToken: mocks.createSessionToken,
    revokeRequestSessions: vi.fn(),
    authenticateRequest: vi.fn(),
  },
}));
vi.mock("../server/db", () => ({
  getUserByOpenId: mocks.getUserByOpenId,
  upsertUser: mocks.upsertUser,
}));

const nonce = "N4s1a7B9cD2eF5gH8jK0mN3pQ6rT9vW1yZ4_AbCdEfG";
const flowToken = "native-flow-token-abcdefghijklmnopqrstuvwxyz";
const callbackOrigin = "https://api.synthetic.invalid";
const serverCallback = `${callbackOrigin}/api/oauth/callback`;
const callbackEnvNames = [
  "OAUTH_CALLBACK_ORIGIN",
  "API_ORIGIN",
  "API_BASE_URL",
  "EXPO_PUBLIC_API_BASE_URL",
  "EXPO_PACKAGER_PROXY_URL",
  "EXPO_WEB_PREVIEW_URL",
] as const;
async function withOAuthApp(run: (url: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  registerOAuthRoutes(app);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}
function nativePending(redirectUri = serverCallback) {
  return {
    redirectUri,
    nonce,
    expiresAt: new Date(Date.now() + 60_000),
    flowTokenFingerprint: fingerprintOAuthPendingStateSecret(flowToken),
  };
}
async function callback(url: string, pending = nativePending()) {
  mocks.consumeNativeCallback.mockResolvedValueOnce(pending);
  return fetch(
    `${url}/api/oauth/callback?code=synthetic-provider-code&state=${encodeURIComponent(encodeOAuthState(pending))}`,
    { redirect: "manual" },
  );
}
async function ticketFromCallback(url: string) {
  const response = await callback(url);
  expect(response.status).toBe(302);
  return new URL(response.headers.get("location")!).searchParams.get(
    "handoff",
  )!;
}
function redeem(
  url: string,
  handoff: unknown,
  token: string | null = flowToken,
  query = "",
) {
  return fetch(`${url}/api/oauth/mobile/exchange${query}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token === null ? {} : { "X-Circles-OAuth-Flow": token }),
    },
    body: JSON.stringify({ handoff }),
  });
}

describe("server-mediated native OAuth security", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    for (const name of callbackEnvNames) vi.stubEnv(name, "");
    vi.stubEnv("OAUTH_CALLBACK_ORIGIN", callbackOrigin);
    mocks.consumeNativeCallback.mockResolvedValue(null);
    mocks.exchangeCodeForToken.mockResolvedValue({
      accessToken: "synthetic-provider-access-token",
    });
    mocks.getUserInfo.mockResolvedValue({ openId: "synthetic-user" });
    mocks.upsertUser.mockResolvedValue(undefined);
    mocks.getUserByOpenId.mockResolvedValue({
      id: 1,
      openId: "synthetic-user",
      name: "Synthetic User",
      email: null,
      loginMethod: "email",
      lastSignedIn: new Date(),
    });
    mocks.createSessionToken.mockResolvedValue("synthetic-app-session");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("preserves the configured web start callback", async () =>
    withOAuthApp(async (url) => {
      const redirectUri = "https://web.synthetic.invalid/api/oauth/callback";
      const response = await fetch(
        `${url}/api/oauth/start?redirectUri=${encodeURIComponent(redirectUri)}&frontendOrigin=https%3A%2F%2Fweb.synthetic.invalid`,
        { redirect: "manual" },
      );
      expect(response.status).toBe(302);
      expect(mocks.createWeb).toHaveBeenCalledWith(
        expect.objectContaining({
          redirectUri,
          frontendOrigin: "https://web.synthetic.invalid",
          nonce: expect.any(String),
          state: expect.any(String),
          cookieBinding: expect.any(String),
        }),
      );
    }));
  it("preserves a signed Circles web continuation while a native callback completes in the same browser", async () =>
    withOAuthApp(async (url) => {
      const redirectUri = "https://web.synthetic.invalid/api/oauth/callback";
      const start = await fetch(
        `${url}/api/oauth/start?redirectUri=${encodeURIComponent(redirectUri)}&frontendOrigin=https%3A%2F%2Fweb.synthetic.invalid&continuation=%2Faccount%2Femail`,
        { redirect: "manual" },
      );
      expect(start.status).toBe(302);
      const cookies = start.headers.getSetCookie();
      expect(
        cookies.some((cookie) => cookie.startsWith("circles_oauth_state=")),
      ).toBe(true);
      expect(
        cookies.some((cookie) =>
          cookie.startsWith("circles_oauth_continuation="),
        ),
      ).toBe(true);
      const cookieHeader = cookies
        .map((cookie) => cookie.split(";")[0])
        .join("; ");

      const native = nativePending();
      mocks.consumeNativeCallback.mockResolvedValueOnce(native);
      const nativeCallback = await fetch(
        `${url}/api/oauth/callback?code=native-provider-code&state=${encodeURIComponent(encodeOAuthState(native))}`,
        { headers: { Cookie: cookieHeader }, redirect: "manual" },
      );
      expect(nativeCallback.status).toBe(302);
      expect(nativeCallback.headers.get("set-cookie")).toBeNull();
      expect(
        new URL(nativeCallback.headers.get("location")!).searchParams.has(
          "handoff",
        ),
      ).toBe(true);
      expect(mocks.consumeWeb).not.toHaveBeenCalled();

      const issued = mocks.createWeb.mock.calls[0]![0];
      mocks.consumeWeb.mockResolvedValueOnce({
        redirectUri: issued.redirectUri,
        nonce: issued.nonce,
        frontendOrigin: issued.frontendOrigin,
        expiresAt: issued.expiresAt,
      });
      const webCallback = await fetch(
        `${url}/api/oauth/callback?code=web-provider-code&state=${encodeURIComponent(issued.state)}`,
        { headers: { Cookie: cookieHeader }, redirect: "manual" },
      );
      expect(webCallback.status).toBe(302);
      expect(webCallback.headers.get("location")).toBe(
        "https://web.synthetic.invalid/account/email",
      );
      expect(mocks.consumeWeb).toHaveBeenCalledWith({
        state: issued.state,
        cookieBinding: issued.cookieBinding,
      });
      const sessionCookies = webCallback.headers.getSetCookie();
      expect(
        sessionCookies.some(
          (cookie) =>
            cookie.startsWith("circles_local_session_") &&
            cookie.includes("=synthetic-app-session;"),
        ),
      ).toBe(true);
      expect(
        sessionCookies.some((cookie) =>
          cookie.startsWith("circles_oauth_state=;"),
        ),
      ).toBe(true);
      expect(
        sessionCookies.some((cookie) =>
          cookie.startsWith("circles_oauth_continuation=;"),
        ),
      ).toBe(true);
    }));
  it.each([
    CIRCLES_NATIVE_OAUTH_REDIRECT_URI,
    "otherapp999999999999999:///oauth/callback",
  ])(
    "uses only the configured server callback, ignoring receiver %s and forwarded Host",
    async (requestedRedirect) =>
      withOAuthApp(async (url) => {
        const response = await fetch(
          `${url}/api/oauth/mobile/start?redirectUri=${encodeURIComponent(requestedRedirect)}&host=evil.invalid`,
          {
            headers: { Host: "localhost", "X-Forwarded-Host": "evil.invalid" },
          },
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        const body = await response.json();
        const authorization = new URL(body.authorizationUrl);
        expect(authorization.origin).toBe("https://oauth.synthetic.invalid");
        expect(authorization.searchParams.get("redirectUri")).toBe(
          serverCallback,
        );
        const issued = mocks.createNative.mock.calls[0]![0];
        expect(issued).toMatchObject({
          redirectUri: serverCallback,
          nonce: expect.any(String),
          state: expect.any(String),
          flowToken: expect.any(String),
        });
        expect(decodeOAuthState(issued.state)).toEqual({
          redirectUri: serverCallback,
          nonce: issued.nonce,
        });
        expect(authorization.searchParams.get("state")).toBe(issued.state);
        expect(body.flowToken).toBe(issued.flowToken);
        expect(body.authorizationUrl).not.toContain(body.flowToken);
        expect(authorization.searchParams.has("code_challenge")).toBe(false);
      }),
  );
  it.each(callbackEnvNames.slice(0, 4))(
    "supports the existing configured backend origin input %s",
    async (name) => {
      vi.stubEnv("OAUTH_CALLBACK_ORIGIN", "");
      vi.stubEnv(name, callbackOrigin);
      await withOAuthApp(async (url) => {
        const response = await fetch(`${url}/api/oauth/mobile/start`);
        expect(response.status).toBe(200);
        expect(
          new URL((await response.json()).authorizationUrl).searchParams.get(
            "redirectUri",
          ),
        ).toBe(serverCallback);
      });
    },
  );
  it.each([
    [
      "https://8081-project.us1.manus.computer",
      "https://3000-project.us1.manus.computer/api/oauth/callback",
    ],
    ["http://localhost:8081", "http://localhost:3000/api/oauth/callback"],
  ])(
    "retains the configured derived local proxy callback for %s",
    async (frontend, expected) => {
      vi.stubEnv("OAUTH_CALLBACK_ORIGIN", "");
      vi.stubEnv("EXPO_PACKAGER_PROXY_URL", frontend);
      await withOAuthApp(async (url) => {
        const response = await fetch(`${url}/api/oauth/mobile/start`);
        expect(response.status).toBe(200);
        expect(
          new URL((await response.json()).authorizationUrl).searchParams.get(
            "redirectUri",
          ),
        ).toBe(expected);
      });
    },
  );
  it.each([
    "",
    "http://insecure.invalid",
    "https://api.synthetic.invalid/other",
    "https://user:password@api.synthetic.invalid",
    "https://api.synthetic.invalid?callback=evil",
  ])(
    "fails closed for absent/unsafe callback configuration %s",
    async (configured) => {
      vi.stubEnv("OAUTH_CALLBACK_ORIGIN", configured);
      await withOAuthApp(async (url) => {
        const response = await fetch(
          `${url}/api/oauth/mobile/start?redirectUri=${encodeURIComponent(serverCallback)}`,
          {
            headers: {
              Host: "localhost",
              "X-Forwarded-Host": "api.synthetic.invalid",
            },
          },
        );
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({
          error: "OAuth is temporarily unavailable",
        });
        expect((await callback(url)).status).toBe(503);
        expect(mocks.createNative).not.toHaveBeenCalled();
        expect(mocks.consumeNativeCallback).not.toHaveBeenCalled();
        expect(mocks.exchangeCodeForToken).not.toHaveBeenCalled();
      });
    },
  );
  it("exchanges server-to-server once and redirects only ciphertext to the fixed native receiver", async () =>
    withOAuthApp(async (url) => {
      const pending = nativePending();
      const state = encodeOAuthState(pending);
      const response = await callback(url, pending);
      expect(response.status).toBe(302);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(mocks.consumeNativeCallback).toHaveBeenCalledWith({ state });
      expect(mocks.exchangeCodeForToken).toHaveBeenCalledWith(
        "synthetic-provider-code",
        state,
      );
      expect(mocks.createSessionToken).toHaveBeenCalledTimes(1);
      const location = response.headers.get("location")!;
      const redirect = new URL(location);
      expect(location.split("?")[0]).toBe(CIRCLES_NATIVE_OAUTH_REDIRECT_URI);
      expect([...redirect.searchParams.keys()]).toEqual(["handoff"]);
      expect(redirect.searchParams.get("handoff")).toMatch(
        /^v1\.[A-Za-z0-9_-]+$/,
      );
      expect(location.length).toBeLessThan(8_300);
      for (const secret of [
        "synthetic-provider-code",
        "synthetic-provider-access-token",
        "synthetic-app-session",
        state,
        flowToken,
      ])
        expect(location).not.toContain(secret);
      const replay = await fetch(
        `${url}/api/oauth/callback?code=synthetic-provider-code&state=${encodeURIComponent(state)}`,
        { redirect: "manual" },
      );
      expect(replay.status).toBe(400);
      expect(mocks.exchangeCodeForToken).toHaveBeenCalledTimes(1);
    }));
  it("only lets the original exact flow token redeem; a wrong flow cannot substitute its session", async () =>
    withOAuthApp(async (url) => {
      const handoff = await ticketFromCallback(url);
      for (const token of [
        null,
        "wrong-flow-token-abcdefghijklmnopqrstuvwxyz",
        `${flowToken}x`,
        "short",
      ]) {
        const rejected = await redeem(url, handoff, token);
        expect(rejected.status).toBe(400);
        expect(await rejected.json()).toEqual({
          error: "Invalid OAuth handoff",
        });
        expect(rejected.headers.get("cache-control")).toBe("no-store");
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        const accepted = await redeem(url, handoff);
        expect(accepted.status).toBe(200);
        expect(accepted.headers.get("cache-control")).toBe("no-store");
        expect(accepted.headers.get("set-cookie")).toBeNull();
        expect(await accepted.json()).toMatchObject({
          app_session_id: "synthetic-app-session",
          user: { id: 1, openId: "synthetic-user" },
        });
      }
      expect(mocks.exchangeCodeForToken).toHaveBeenCalledTimes(1);
      expect(mocks.createSessionToken).toHaveBeenCalledTimes(1);
    }));
  it("rejects the legacy flow header without consuming a valid handoff", async () =>
    withOAuthApp(async (url) => {
      const handoff = await ticketFromCallback(url);
      const legacyHeader = await fetch(`${url}/api/oauth/mobile/exchange`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Manus-OAuth-Flow": flowToken,
        },
        body: JSON.stringify({ handoff }),
      });
      expect(legacyHeader.status).toBe(400);
      expect((await redeem(url, handoff)).status).toBe(200);
    }));
  it("rejects expired handoffs at the two-minute boundary", async () =>
    withOAuthApp(async (url) => {
      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now);
      const handoff = await ticketFromCallback(url);
      vi.mocked(Date.now).mockReturnValue(now + NATIVE_OAUTH_HANDOFF_TTL_MS);
      expect((await redeem(url, handoff)).status).toBe(400);
    }));
  it("rejects malformed, tampered, oversized, query and legacy body handoffs", async () =>
    withOAuthApp(async (url) => {
      const handoff = await ticketFromCallback(url);
      const bytes = Buffer.from(handoff.slice(3), "base64url");
      bytes[12] ^= 1;
      for (const invalid of [
        null,
        {},
        [],
        12,
        "",
        "v1.AA",
        "v2.invalid",
        `v1.${bytes.toString("base64url")}`,
        `v1.${"A".repeat(8_192)}`,
      ])
        expect((await redeem(url, invalid)).status).toBe(400);
      expect(
        (
          await redeem(
            url,
            handoff,
            flowToken,
            `?handoff=${encodeURIComponent(handoff)}`,
          )
        ).status,
      ).toBe(400);
      const legacyBody = await fetch(`${url}/api/oauth/mobile/exchange`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Circles-OAuth-Flow": flowToken,
        },
        body: JSON.stringify({
          code: "provider-code",
          state: "provider-state",
          handoff,
        }),
      });
      expect(legacyBody.status).toBe(400);
      expect(
        (
          await fetch(
            `${url}/api/oauth/mobile/exchange?handoff=${encodeURIComponent(handoff)}`,
          )
        ).status,
      ).toBe(404);
    }));
  it.each([
    CIRCLES_NATIVE_OAUTH_REDIRECT_URI,
    "https://evil.invalid/api/oauth/callback",
    `${callbackOrigin}/other`,
    `${serverCallback}?next=evil`,
    "http://api.synthetic.invalid/api/oauth/callback",
  ])(
    "rejects unsafe/legacy persisted callbacks before exchange: %s",
    async (redirect) =>
      withOAuthApp(async (url) => {
        expect((await callback(url, nativePending(redirect))).status).toBe(400);
        expect(mocks.exchangeCodeForToken).not.toHaveBeenCalled();
      }),
  );
  it("rejects mismatched/expired stored state before provider exchange", async () =>
    withOAuthApp(async (url) => {
      const state = encodeOAuthState(nativePending());
      for (const pending of [
        { ...nativePending(), nonce: `${nonce}x` },
        { ...nativePending(), expiresAt: new Date(Date.now() - 1) },
      ]) {
        mocks.consumeNativeCallback.mockResolvedValueOnce(pending);
        expect(
          (
            await fetch(
              `${url}/api/oauth/callback?code=provider-code&state=${encodeURIComponent(state)}`,
              { redirect: "manual" },
            )
          ).status,
        ).toBe(400);
      }
      expect(mocks.exchangeCodeForToken).not.toHaveBeenCalled();
    }));
  it.each([
    ["GET", "X-Circles-OAuth-Flow"],
    ["POST", "X-Circles-OAuth-Flow"],
    ["GET", "X-Manus-OAuth-Flow"],
    ["POST", "X-Manus-OAuth-Flow"],
  ])(
    "unconditionally rejects legacy direct code exchange via %s with %s",
    async (method, header) =>
      withOAuthApp(async (url) => {
        const state = encodeOAuthState({
          redirectUri: CIRCLES_NATIVE_OAUTH_REDIRECT_URI,
          nonce,
        });
        expect(
          (
            await fetch(
              `${url}/api/oauth/mobile?code=provider-code&state=${encodeURIComponent(state)}`,
              { method, headers: { [header]: flowToken } },
            )
          ).status,
        ).toBe(410);
        expect(mocks.consumeNativeCallback).not.toHaveBeenCalled();
        expect(mocks.exchangeCodeForToken).not.toHaveBeenCalled();
      }),
  );
  it("requires secure transport rather than trusting a spoofed forwarding header", async () =>
    withOAuthApp(async (url) => {
      const handoff = await ticketFromCallback(url);
      const headers = {
        Host: "remote.synthetic.invalid",
        "Content-Type": "application/json",
        "X-Circles-OAuth-Flow": flowToken,
        "X-Forwarded-Proto": "https",
      };
      expect(
        (await fetch(`${url}/api/oauth/mobile/start`, { headers })).status,
      ).toBe(400);
      expect(
        (
          await fetch(`${url}/api/oauth/mobile/exchange`, {
            method: "POST",
            headers,
            body: JSON.stringify({ handoff }),
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await fetch(
            `${url}/api/oauth/callback?code=code&state=${encodeURIComponent(encodeOAuthState(nativePending()))}`,
            { headers, redirect: "manual" },
          )
        ).status,
      ).toBe(400);
      expect(mocks.exchangeCodeForToken).toHaveBeenCalledTimes(1);
    }));
  it("fails closed when the shared state store is unavailable", async () =>
    withOAuthApp(async (url) => {
      mocks.consumeNativeCallback.mockRejectedValueOnce(
        new Error("private database details"),
      );
      const response = await fetch(
        `${url}/api/oauth/callback?code=code&state=${encodeURIComponent(encodeOAuthState(nativePending()))}`,
        { redirect: "manual" },
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: "OAuth is temporarily unavailable",
      });
      expect(mocks.exchangeCodeForToken).not.toHaveBeenCalled();
    }));
});
