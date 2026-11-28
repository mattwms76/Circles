import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request } from "express";
import { SDKServer } from "../server/_core/sdk";

const db = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  upserts: [] as Record<string, unknown>[],
}));

vi.mock("../server/db", () => ({
  db: {},
  getDb: async () => ({}),
  getUserByOpenId: async () => db.user,
  upsertUser: async (input: Record<string, unknown>) => {
    db.upserts.push(input);
  },
}));

vi.hoisted(() => {
  process.env.CIRCLES_APP_ID = "throttle-last-signed-in";
  process.env.CIRCLES_SESSION_SECRET = "throttle-last-signed-in-signing-secret";
  process.env.CIRCLES_OAUTH_API_URL = "https://oauth.synthetic.invalid";
});

function authedRequest(): Request {
  return {
    protocol: "https",
    hostname: "api.synthetic.invalid",
    headers: {},
  } as Request;
}

const session = { openId: "user-9", userId: 9 };

function syntheticUser(lastSignedIn: Date | null) {
  return {
    id: 9,
    openId: "user-9",
    name: "Nine",
    email: null,
    loginMethod: null,
    role: "user",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    lastSignedIn,
  };
}

describe("lastSignedIn write throttling", () => {
  beforeEach(() => {
    db.upserts.length = 0;
  });

  it("does not rewrite lastSignedIn when the row is already fresh", async () => {
    db.user = syntheticUser(new Date());
    const server = new SDKServer();
    vi.spyOn(server, "verifySession").mockResolvedValue(session as never);

    await server.authenticateRequest(authedRequest());

    expect(db.upserts).toEqual([]);
  });

  it("refreshes lastSignedIn when the row is older than the interval", async () => {
    db.user = syntheticUser(new Date(Date.now() - 13 * 60 * 60 * 1000));
    const server = new SDKServer();
    vi.spyOn(server, "verifySession").mockResolvedValue(session as never);

    await server.authenticateRequest(authedRequest());

    expect(db.upserts).toHaveLength(1);
    expect(db.upserts[0]).toMatchObject({ openId: "user-9" });
    expect(db.upserts[0].lastSignedIn).toBeInstanceOf(Date);
  });

  it("writes when the row has never recorded a sign-in", async () => {
    db.user = syntheticUser(null);
    const server = new SDKServer();
    vi.spyOn(server, "verifySession").mockResolvedValue(session as never);

    await server.authenticateRequest(authedRequest());

    expect(db.upserts).toHaveLength(1);
  });
});
