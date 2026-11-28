import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { decodeJwt, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ApplicationSessionBinding,
  NewApplicationSession,
} from "../server/_core/application-sessions";
import { registerOAuthRoutes } from "../server/_core/oauth";
import { sdk } from "../server/_core/sdk";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

const fixture = vi.hoisted(() => {
  process.env.CIRCLES_APP_ID = "remediation11-session-app";
  process.env.CIRCLES_SESSION_SECRET =
    "synthetic-remediation11-session-signing-key-not-a-real-secret";
  process.env.CIRCLES_OAUTH_API_URL = "https://oauth.synthetic.invalid";
  process.env.FRONTEND_ORIGIN = "https://web.synthetic.invalid";
  const rows = new Map<
    string,
    NewApplicationSession & { revokedAt: Date | null }
  >();
  const watermarks = new Map<string, Date>();
  return {
    rows,
    failWrites: false,
    writes: [] as ApplicationSessionBinding[],
    store: {
      async create(session: NewApplicationSession) {
        rows.set(session.sessionId, { ...session, revokedAt: null });
      },
      async findActive(binding: ApplicationSessionBinding, now: Date) {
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
        if (fixture.failWrites)
          throw new Error("synthetic durable write failure");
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
      async revoke(binding: ApplicationSessionBinding, revokedAt: Date) {
        if (fixture.failWrites)
          throw new Error("synthetic durable write failure");
        fixture.writes.push(binding);
        const row = rows.get(binding.sessionId);
        if (
          row &&
          row.openId === binding.openId &&
          row.appId === binding.appId &&
          !row.revokedAt
        )
          row.revokedAt = revokedAt;
      },
    },
  };
});
vi.mock("../server/_core/application-sessions", () => ({
  applicationSessionStore: fixture.store,
}));

let server: Server | undefined;
let baseUrl = "";
beforeEach(async () => {
  fixture.rows.clear();
  fixture.writes.length = 0;
  fixture.failWrites = false;
  const app = express();
  registerOAuthRoutes(app);
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const port = (server.address() as AddressInfo).port;
  expect([3000, 8081]).not.toContain(port);
  baseUrl = `http://127.0.0.1:${port}`;
});
afterEach(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server!.close((error) => (error ? reject(error) : resolve())),
    );
    server = undefined;
  }
});

function request(credential: string, endpoint = "/api/auth/logout") {
  return fetch(`${baseUrl}${endpoint}`, {
    method: endpoint === "/api/auth/logout" ? "POST" : "GET",
    headers: { Authorization: `Bearer ${credential}` },
    signal: AbortSignal.timeout(2000),
  });
}

async function expiredCredential(
  appId = "remediation11-session-app",
  tokenUse?: string,
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    openId: "expired-actor",
    appId,
    name: "",
    ...(tokenUse ? { tokenUse } : {}),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setJti("e".repeat(43))
    .setIssuedAt(now - 120)
    .setExpirationTime(now - 60)
    .sign(
      new TextEncoder().encode(
        "synthetic-remediation11-session-signing-key-not-a-real-secret",
      ),
    );
}

describe("AUTH-02 real loopback logout route with controlled durable store", () => {
  it("admits normal sessions durably, rejects logout-only proofs for app access, and confirms lost-response retries", async () => {
    const bearer = await sdk.createSessionToken("actor-one", { userId: 11 });
    const proof = decodeJwt(bearer).logoutCredential as string;
    expect(decodeJwt(proof)).toMatchObject({
      tokenUse: "logout-only",
      jti: decodeJwt(bearer).jti,
    });
    await expect(sdk.verifySession(bearer)).resolves.toMatchObject({
      openId: "actor-one",
      userId: 11,
    });
    await expect(sdk.verifySession(proof)).resolves.toBeNull();
    expect((await request(proof, "/api/auth/me")).status).toBe(401);
    // The first response is intentionally not used to complete any client state.
    const first = await request(proof);
    expect(first.status).toBe(200);
    await first.arrayBuffer();
    expect((await request(proof)).status).toBe(200);
    expect((await request(bearer)).status).toBe(200);
    await expect(sdk.verifySession(bearer)).resolves.toBeNull();
    expect(fixture.writes).toHaveLength(3);
    expect(
      new Set(fixture.writes.map((binding) => binding.sessionId)).size,
    ).toBe(1);
  });

  it("confirms expired and missing exact signed bindings only through a successful durable statement", async () => {
    const expired = await expiredCredential();
    await expect(sdk.verifySession(expired)).resolves.toBeNull();
    expect((await request(expired)).status).toBe(200);
    const bearer = await sdk.createSessionToken("missing-row");
    const proof = decodeJwt(bearer).logoutCredential as string;
    fixture.rows.clear();
    await expect(sdk.verifySession(bearer)).resolves.toBeNull();
    expect((await request(proof)).status).toBe(200);
    fixture.failWrites = true;
    expect((await request(proof)).status).toBe(503);
    fixture.failWrites = false;
    expect((await request(proof)).status).toBe(200);
  });

  it("rejects tampered, app-mismatched, purpose-mismatched, no-session and origin-less cookie-only input", async () => {
    const bearer = await sdk.createSessionToken("actor-one");
    const parts = bearer.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]![0] === "A" ? "B" : "A"}${parts[2]!.slice(1)}`;
    for (const input of [
      tampered,
      await expiredCredential("wrong-app"),
      await expiredCredential(undefined, "other-purpose"),
      "not-a-jwt",
    ]) {
      expect((await request(input)).status).toBe(403);
    }
    const noSession = await new SignJWT({
      openId: "actor-one",
      appId: "remediation11-session-app",
      name: "",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(
        new TextEncoder().encode(
          "synthetic-remediation11-session-signing-key-not-a-real-secret",
        ),
      );
    expect((await request(noSession)).status).toBe(403);
    expect(
      (
        await fetch(`${baseUrl}/api/auth/logout`, {
          method: "POST",
          headers: { cookie: `app_session_id=${bearer}` },
          signal: AbortSignal.timeout(2000),
        })
      ).status,
    ).toBe(403);
    expect(fixture.writes).toHaveLength(0);
    await expect(sdk.verifySession(bearer)).resolves.not.toBeNull();
  });

  it("shares idempotent logout-only admission with the real tRPC caller", async () => {
    const bearer = await sdk.createSessionToken("trpc-actor");
    const proof = decodeJwt(bearer).logoutCredential as string;
    const ctx = {
      user: null,
      req: {
        protocol: "http",
        hostname: "127.0.0.1",
        headers: { authorization: `Bearer ${proof}` },
      },
      res: { clearCookie: vi.fn() },
    } as unknown as TrpcContext;
    const caller = appRouter.createCaller(ctx);
    await expect(caller.auth.logout()).resolves.toEqual({ success: true });
    await expect(caller.auth.logout()).resolves.toEqual({ success: true });
    await expect(sdk.verifySession(proof)).resolves.toBeNull();
    await expect(sdk.verifySession(bearer)).resolves.toBeNull();
  });
});
