import { EventEmitter } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express, { type Express, type Request, type Response } from "express";
import { decodeJwt } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionCookieName } from "../server/_core/cookies";
import { registerRealtimeRoutes } from "../server/_core/realtime";
import { sdk } from "../server/_core/sdk";
import type {
  ActiveApplicationSession,
  ApplicationSessionAccount,
  ApplicationSessionBinding,
  NewApplicationSession,
} from "../server/_core/application-sessions";
import type { RealtimeEvent } from "../server/realtime-bus";

const fixture = vi.hoisted(() => {
  process.env.CIRCLES_APP_ID = "realtime-session-test";
  process.env.CIRCLES_SESSION_SECRET =
    "synthetic-realtime-session-signing-key-not-a-real-secret";
  process.env.CIRCLES_OAUTH_API_URL = "https://oauth.synthetic.invalid";

  const rows = new Map<string, ActiveApplicationSession>();
  const users = new Map<
    string,
    { id: number; openId: string; lastSignedIn: Date }
  >();
  const listeners = new Map<number, Set<(event: RealtimeEvent) => void>>();
  return {
    rows,
    users,
    listeners,
    getUserByOpenId: vi.fn(async (openId: string) => users.get(openId)),
    store: {
      create: vi.fn(async (session: NewApplicationSession) => {
        rows.set(session.sessionId, { ...session, revokedAt: null });
      }),
      findActive: vi.fn(
        async (binding: ApplicationSessionBinding, now: Date) => {
          const row = rows.get(binding.sessionId);
          return row &&
            row.openId === binding.openId &&
            row.appId === binding.appId &&
            row.revokedAt === null &&
            row.expiresAt > now
            ? { ...row }
            : null;
        },
      ),
      revoke: vi.fn(async (binding: ApplicationSessionBinding, when: Date) => {
        const row = rows.get(binding.sessionId);
        if (
          row &&
          row.openId === binding.openId &&
          row.appId === binding.appId
        ) {
          row.revokedAt = when;
        }
      }),
      revokeAll: vi.fn(
        async (account: ApplicationSessionAccount, when: Date) => {
          for (const row of rows.values()) {
            if (row.openId === account.openId && row.appId === account.appId) {
              row.revokedAt = when;
            }
          }
        },
      ),
    },
    subscribe: vi.fn(
      (userId: number, listener: (event: RealtimeEvent) => void) => {
        const subscriptions = listeners.get(userId) ?? new Set();
        subscriptions.add(listener);
        listeners.set(userId, subscriptions);
        return vi.fn(() => {
          subscriptions.delete(listener);
          if (!subscriptions.size) listeners.delete(userId);
        });
      },
    ),
    publish: (userId: number, event: RealtimeEvent) => {
      for (const listener of fixture.listeners.get(userId) ?? [])
        listener(event);
    },
  };
});

vi.mock("../server/db", () => ({
  getUserByOpenId: fixture.getUserByOpenId,
  upsertUser: vi.fn(),
}));
vi.mock("../server/_core/application-sessions", () => ({
  applicationSessionStore: fixture.store,
}));
vi.mock("../server/realtime-bus", () => ({
  subscribeRealtime: fixture.subscribe,
  publishRealtime: fixture.publish,
}));

const HEARTBEAT_MS = 25_000;
const userId = 71;
const openId = "realtime-session-actor";

class StreamResponse extends EventEmitter {
  frames: string[] = [];
  destroyed = false;
  writableEnded = false;
  writeHead = vi.fn(
    (_status: number, _headers: Record<string, string>) => this,
  );
  write = vi.fn((frame: string) => {
    this.frames.push(frame);
    return true;
  });
  end = vi.fn(() => {
    this.writableEnded = true;
    this.emit("finish");
    return this;
  });
  status = vi.fn((_status: number) => this);
  json = vi.fn((_body: unknown) => this.end());
}

function request(token: string, credential: "bearer" | "cookie" = "bearer") {
  const req = Object.assign(new EventEmitter(), {
    headers: {} as Record<string, string>,
    protocol: "https",
    hostname: "api.synthetic.invalid",
    aborted: false,
  });
  if (credential === "cookie") {
    req.headers.cookie = `${getSessionCookieName(req as unknown as Request)}=${token}`;
  } else {
    req.headers.authorization = `Bearer ${token}`;
  }
  return req;
}

type Stream = { req: ReturnType<typeof request>; res: StreamResponse };
let streams: Stream[] = [];
let server: Server | undefined;

async function token(options: { expiresInMs?: number; userId?: number } = {}) {
  return sdk.createSessionToken(openId, { userId, ...options });
}

async function openStream(
  bearer: string,
  credential: "bearer" | "cookie" = "bearer",
  res = new StreamResponse(),
  viewerMayContinue: () => Promise<boolean> = async () => true,
) {
  const get = vi.fn();
  registerRealtimeRoutes({ get } as unknown as Express, {
    viewerMayContinue,
  });
  expect(get.mock.calls[0][0]).toBe("/api/realtime/events");
  const handler = get.mock.calls[0][1] as (
    req: Request,
    res: Response,
  ) => Promise<void>;
  const req = request(bearer, credential);
  const stream = { req, res };
  streams.push(stream);
  await handler(req as unknown as Request, res as unknown as Response);
  return stream;
}

function expectClosed({ req, res }: Stream) {
  expect(res.end).toHaveBeenCalledTimes(1);
  expect(fixture.listeners.size).toBe(0);
  expect(req.eventNames()).toEqual([]);
  expect(res.eventNames()).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
}

function expectNoMoreEvents(stream: Stream) {
  const frames = [...stream.res.frames];
  fixture.publish(userId, { type: "message", conversationId: 9 });
  expect(stream.res.frames).toEqual(frames);
}

async function advanceHeartbeat() {
  // JWT verification uses real async crypto, which fake timer advancement alone
  // does not drain. Await the actual checks before asserting stream state.
  const authenticate = vi.spyOn(sdk, "authenticateRequest");
  const previousCalls = authenticate.mock.results.length;
  await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
  await Promise.all(
    authenticate.mock.results
      .slice(previousCalls)
      .map((result) =>
        result.type === "return"
          ? result.value.catch(() => undefined)
          : undefined,
      ),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  vi.clearAllMocks();
  fixture.rows.clear();
  fixture.users.clear();
  fixture.listeners.clear();
  fixture.users.set(openId, { id: userId, openId, lastSignedIn: new Date() });
});

afterEach(async () => {
  for (const stream of streams) stream.req.emit("close");
  streams = [];
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server!.close((error) => (error ? reject(error) : resolve())),
    );
    server = undefined;
  }
  vi.restoreAllMocks();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("realtime session authority", () => {
  it("preserves authorized frames, user targeting and heartbeat behavior", async () => {
    const bearer = await token();
    const authenticate = vi.spyOn(sdk, "authenticateRequest");
    const stream = await openStream(bearer);
    expect(stream.res.writeHead).toHaveBeenCalledWith(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    fixture.publish(userId + 1, { type: "activity" });
    fixture.publish(userId, { type: "activity" });
    await advanceHeartbeat();
    fixture.publish(userId, { type: "message", conversationId: 3 });
    expect(stream.res.frames).toEqual([
      ": connected\n\n",
      'data: {"type":"activity"}\n\n',
      ": heartbeat\n\n",
      'data: {"type":"message","conversationId":3}\n\n',
    ]);
    expect(authenticate).toHaveBeenCalledTimes(2);
    expect(authenticate.mock.calls.every(([req]) => req === stream.req)).toBe(
      true,
    );
    expect(stream.res.end).not.toHaveBeenCalled();
  });

  it("closes the stream on the next heartbeat when the viewer is suspended", async () => {
    // A durable session stays valid across a suspension, so the stream must
    // re-check viewer access rather than trusting the session alone.
    // Permitted when the stream opens, suspended before the next heartbeat.
    const stream = await openStream(
      await token(),
      "bearer",
      new StreamResponse(),
      vi
        .fn<() => Promise<boolean>>()
        .mockResolvedValueOnce(true)
        .mockResolvedValue(false),
    );
    expect(stream.res.end).not.toHaveBeenCalled();
    await advanceHeartbeat();
    expectClosed(stream);
    expectNoMoreEvents(stream);
    // Only the connect frame was ever written; the heartbeat that noticed the
    // suspension does not queue a frame of its own.
    expect(stream.res.frames).toEqual([": connected\n\n"]);
  });

  it("refuses a suspended or un-aged viewer before the stream opens", async () => {
    const stream = await openStream(
      await token(),
      "bearer",
      new StreamResponse(),
      async () => false,
    );
    expect(stream.res.status).toHaveBeenCalledWith(403);
    expect(stream.res.frames).toEqual([]);
  });

  it("keeps streaming while the viewer remains permitted", async () => {
    const checks = vi.fn(async () => true);
    const stream = await openStream(
      await token(),
      "bearer",
      new StreamResponse(),
      checks,
    );
    await advanceHeartbeat();
    await advanceHeartbeat();
    // Once at admission, then once per heartbeat.
    expect(checks).toHaveBeenCalledTimes(3);
    expect(checks).toHaveBeenCalledWith(userId);
    expect(stream.res.frames).toEqual([
      ": connected\n\n",
      ": heartbeat\n\n",
      ": heartbeat\n\n",
    ]);
    expect(stream.res.end).not.toHaveBeenCalled();
  });

  it("closes when the viewer-access check itself fails", async () => {
    // Fail closed: an access-store outage must not leave a stream running.
    const stream = await openStream(
      await token(),
      "bearer",
      new StreamResponse(),
      async () => {
        throw new Error("access store unavailable");
      },
    );
    await advanceHeartbeat();
    expectClosed(stream);
    expectNoMoreEvents(stream);
  });

  it.each(["bearer", "cookie"] as const)(
    "closes a logged-out %s session even while a different session for the same account remains active",
    async (credential) => {
      const bearer = await token();
      const otherSession = await token();
      const stream = await openStream(bearer, credential);
      fixture.publish(userId, { type: "activity" });
      await sdk.revokeRequestSessions(stream.req as unknown as Request);
      await expect(sdk.verifySession(otherSession)).resolves.not.toBeNull();
      await advanceHeartbeat();
      expectClosed(stream);
      expectNoMoreEvents(stream);
      expect(stream.res.frames).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
      expectNoMoreEvents(stream);
    },
  );

  it("closes after account-wide session revocation", async () => {
    const stream = await openStream(await token());
    await sdk.revokeAllSessions(openId);
    await advanceHeartbeat();
    expectClosed(stream);
    expectNoMoreEvents(stream);
    expect(stream.res.frames).toEqual([": connected\n\n"]);
  });

  it("closes when the signed credential expires even if its durable row is still active", async () => {
    const bearer = await token({ expiresInMs: HEARTBEAT_MS });
    fixture.rows.get(decodeJwt(bearer).jti!)!.expiresAt = new Date(
      Date.now() + 60_000,
    );
    const stream = await openStream(bearer);
    await advanceHeartbeat();
    expectClosed(stream);
    expectNoMoreEvents(stream);
  });

  it("closes when durable session authority expires before the signed credential", async () => {
    const bearer = await token();
    const stream = await openStream(bearer);
    fixture.rows.get(decodeJwt(bearer).jti!)!.expiresAt = new Date(
      Date.now() + 1,
    );
    await advanceHeartbeat();
    expectClosed(stream);
    expectNoMoreEvents(stream);
  });

  it.each(["id", "openId"] as const)(
    "closes on a changed authenticated %s",
    async (field) => {
      const stream = await openStream(await token());
      const current = fixture.users.get(openId)!;
      // The legacy/no-numeric-claim path can resolve a replacement local actor;
      // the stream must still stay pinned to its original numeric and openId pair.
      vi.spyOn(sdk, "authenticateRequest").mockResolvedValue({
        ...current,
        [field]: field === "id" ? userId + 1 : "another-actor",
      } as Awaited<ReturnType<typeof sdk.authenticateRequest>>);
      await advanceHeartbeat();
      expectClosed(stream);
      expectNoMoreEvents(stream);
    },
  );

  it("fails closed on a session-store outage after admission", async () => {
    const stream = await openStream(await token());
    fixture.store.findActive.mockRejectedValueOnce(
      new Error("synthetic store outage"),
    );
    await advanceHeartbeat();
    expectClosed(stream);
    expectNoMoreEvents(stream);
    expect(stream.res.status).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)(
    "never overlaps checks or writes after disconnect when a pending check later %ss",
    async (settlement) => {
      const stream = await openStream(await token());
      let resolve!: (
        user: Awaited<ReturnType<typeof sdk.authenticateRequest>>,
      ) => void;
      let reject!: (error: Error) => void;
      const pending = new Promise<
        Awaited<ReturnType<typeof sdk.authenticateRequest>>
      >((yes, no) => {
        resolve = yes;
        reject = no;
      });
      const authenticate = vi
        .spyOn(sdk, "authenticateRequest")
        .mockReturnValue(pending);
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 4);
      expect(authenticate).toHaveBeenCalledTimes(1);
      stream.req.emit("close");
      expectClosed(stream);
      if (settlement === "resolve") {
        resolve(
          fixture.users.get(openId)! as Awaited<
            ReturnType<typeof sdk.authenticateRequest>
          >,
        );
      } else {
        reject(new Error("session revoked while disconnecting"));
      }
      await pending.catch(() => undefined);
      await Promise.resolve();
      expect(stream.res.frames).toEqual([": connected\n\n"]);
      expectClosed(stream);
      expectNoMoreEvents(stream);
    },
  );

  it("ends a real HTTP SSE response after logout revokes its exact session", async () => {
    const bearer = await token();
    const app = express();
    registerRealtimeRoutes(app, { viewerMayContinue: async () => true });
    server = await new Promise<Server>((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const { port } = server.address() as AddressInfo;
    const response = await fetch(
      `http://127.0.0.1:${port}/api/realtime/events`,
      {
        headers: { Authorization: `Bearer ${bearer}` },
        signal: AbortSignal.timeout(2000),
      },
    );
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe(": connected\n\n");
    await sdk.revokeRequestSessions(request(bearer) as unknown as Request);
    await advanceHeartbeat();
    expect(await reader.read()).toMatchObject({ done: true });
    expect(fixture.listeners.size).toBe(0);
    fixture.publish(userId, { type: "activity" });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("realtime lifecycle cleanup", () => {
  it.each([
    ["request", "close"],
    ["request", "aborted"],
    ["request", "error"],
    ["response", "close"],
    ["response", "error"],
  ])("cleans intervals and listeners on %s %s", async (target, event) => {
    const stream = await openStream(await token());
    (target === "request" ? stream.req : stream.res).emit(
      event,
      new Error("synthetic close"),
    );
    expectClosed(stream);
    expectNoMoreEvents(stream);
    stream.req.emit("close");
    stream.res.emit("close");
    expectClosed(stream);
  });

  it("cleans up when the response finishes independently", async () => {
    const stream = await openStream(await token());
    stream.res.end();
    expectClosed(stream);
    expectNoMoreEvents(stream);
  });

  it.each(["connected", "event", "heartbeat"])(
    "cleans up on a failed %s write",
    async (frame) => {
      const res = new StreamResponse();
      if (frame === "connected")
        res.write.mockImplementationOnce(() => {
          throw new Error("broken stream");
        });
      const stream = await openStream(await token(), "bearer", res);
      if (frame !== "connected") {
        res.write.mockImplementationOnce(() => {
          throw new Error("broken stream");
        });
        if (frame === "event") fixture.publish(userId, { type: "activity" });
        else await advanceHeartbeat();
      }
      expectClosed(stream);
      expectNoMoreEvents(stream);
    },
  );

  it("does not open resources when the client disconnects during initial authentication", async () => {
    const bearer = await token();
    const authenticate = sdk.authenticateRequest.bind(sdk);
    vi.spyOn(sdk, "authenticateRequest").mockImplementation(async (req) => {
      const user = await authenticate(req);
      (req as unknown as ReturnType<typeof request>).aborted = true;
      return user;
    });
    const stream = await openStream(bearer);
    expect(stream.res.writeHead).not.toHaveBeenCalled();
    expect(fixture.subscribe).not.toHaveBeenCalled();
    expect(stream.req.eventNames()).toEqual([]);
    expect(stream.res.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
