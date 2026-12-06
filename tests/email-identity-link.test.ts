import { createHash } from "node:crypto";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";
import { resetRateLimitsForTests } from "../server/rate-limit";

const memory = vi.hoisted(() => {
  process.env.CIRCLES_APP_ID = "remediation11-email-synthetic-app";
  process.env.CIRCLES_SESSION_SECRET =
    "remediation11-email-synthetic-signing-key-never-production";
  process.env.CIRCLES_OAUTH_API_URL = "https://oauth.synthetic.invalid";
  type Session = {
    sessionId: string;
    openId: string;
    appId: string;
    createdAt: Date;
    expiresAt: Date;
    revokedAt: Date | null;
  };
  const users = new Map<number, User>();
  const links = new Map<string, number>();
  const records = new Map<string, Session>();
  const fingerprint = (sessionId: string) =>
    createHash("sha256").update(sessionId).digest("hex");
  const watermarks = new Map<string, Date>();
  return {
    users,
    links,
    records,
    fingerprint,
    store: {
      async create(session: Omit<Session, "revokedAt">) {
        records.set(fingerprint(session.sessionId), {
          ...session,
          revokedAt: null,
        });
      },
      async findActive(
        binding: Pick<Session, "sessionId" | "openId" | "appId">,
        now: Date,
      ) {
        const row = records.get(fingerprint(binding.sessionId));
        return row &&
          !(
            watermarks.get(`${binding.openId}\0${binding.appId}`)! >=
            row.createdAt
          ) &&
          !row.revokedAt &&
          row.expiresAt > now &&
          row.openId === binding.openId &&
          row.appId === binding.appId
          ? { ...row }
          : null;
      },
      async revokeAll(account: { openId: string; appId: string }, when: Date) {
        const key = `${account.openId}\0${account.appId}`;
        const previous = watermarks.get(key);
        watermarks.set(key, previous && previous > when ? previous : when);
        for (const row of records.values()) {
          if (
            row.openId === account.openId &&
            row.appId === account.appId &&
            !row.revokedAt
          )
            row.revokedAt = when;
        }
      },
      async revoke(
        binding: Pick<Session, "sessionId" | "openId" | "appId">,
        when: Date,
      ) {
        const row = records.get(fingerprint(binding.sessionId));
        if (row && row.openId === binding.openId && row.appId === binding.appId)
          row.revokedAt = when;
      },
    },
  };
});

vi.mock("../server/_core/application-sessions", () => ({
  applicationSessionStore: memory.store,
  fingerprintApplicationSession: memory.fingerprint,
}));
vi.mock("../server/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/db")>()),
  getDb: async () => {
    throw new Error(
      "No database connections are permitted in this memory-only test",
    );
  },
  getUserByOpenId: async (openId: string) =>
    [...memory.users.values()].find((user) => user.openId === openId),
  upsertUser: async (input: { openId: string; lastSignedIn?: Date }) => {
    const user = [...memory.users.values()].find(
      (row) => row.openId === input.openId,
    );
    if (!user)
      throw new Error("No provider rehydration is permitted in this fixture");
    if (input.lastSignedIn) user.lastSignedIn = input.lastSignedIn;
  },
}));

const {
  EmailIdentityStore,
  EmailIdentityLinkRequiredError,
  EmailIdentityUnavailableError,
} = await import("../server/_core/email-identity");
const { registerEmailAuthRoutes, EMAIL_AUTH_JSON_BODY_LIMIT } =
  await import("../server/_core/email-auth");
const SUPABASE_AUTH_URL = "https://exampleprojectref000.supabase.co";
const { registerOAuthRoutes } = await import("../server/_core/oauth");
const { sdk } = await import("../server/_core/sdk");
const subject = "4a8b4821-a2bf-4a84-8dd7-e9f2723e5eb1";
const otherSubject = "7f9ad046-2ba1-48b2-bb14-d649015c80a7";
const identity = {
  subject,
  email: "linked@example.test",
  name: "Verified Name",
};
const actor = {
  id: 19,
  openId: "oauth:immutable-original-actor",
  name: "Original OAuth Name",
};
const environment = {
  NODE_ENV: "test" as const,
  CIRCLES_EMAIL_AUTH_ENABLED: "true",
  CIRCLES_SUPABASE_PROJECT_REF: "exampleprojectref000",
  SUPABASE_AUTH_URL,
  SUPABASE_AUTH_PUBLISHABLE_KEY:
    "sb_publishable_synthetic_email_identity_fixture_only",
};
const dialect = new PgDialect();

function user(id: number, openId: string, email = identity.email): User {
  return {
    id,
    openId,
    email,
    name: "Original OAuth Name",
    loginMethod: "email",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    operatorVerified: false,
    lastSignedIn: new Date(),
  };
}

function identityDatabase() {
  const execute = vi.fn(async (query: SQL) => {
    const { sql, params } = dialect.sqlToQuery(query);
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (sql.includes("JOIN circles_app.users")) {
      const userId = memory.links.get(String(params[0]));
      const actor = userId === undefined ? undefined : memory.users.get(userId);
      return {
        rows: actor
          ? [{ userId: actor.id, openId: actor.openId, name: actor.name }]
          : [],
      };
    }
    if (sql.includes("SELECT provider_subject::text")) {
      const linked = [...memory.links].find(
        ([, userId]) => userId === params[0],
      );
      return { rows: linked ? [{ subject: linked[0] }] : [] };
    }
    if (sql.includes("INSERT INTO circles_identity.provider_links")) {
      const [subject, userId] = params as [string, number];
      if (
        memory.links.has(subject) ||
        [...memory.links.values()].includes(userId)
      )
        throw Object.assign(new Error("immutable link conflict"), {
          code: "23505",
        });
      if (!memory.users.has(userId))
        throw Object.assign(new Error("missing actor"), { code: "23503" });
      memory.links.set(subject, userId);
      return { rows: [] };
    }
    if (sql.includes('WHERE "openId" =')) {
      return {
        rows: [...memory.users.values()]
          .filter((row) => row.openId === params[0])
          .map((row) => ({ id: row.id, openId: row.openId, name: row.name })),
      };
    }
    if (sql.includes('WHERE lower("email")')) {
      return {
        rows: [...memory.users.values()]
          .filter(
            (row) =>
              row.email?.toLowerCase() === params[0] && row.id !== params[1],
          )
          .map((row) => ({ id: row.id }))
          .slice(0, 1),
      };
    }
    if (sql.includes("WHERE id =")) {
      const actor = memory.users.get(Number(params[0]));
      return {
        rows: actor
          ? [{ id: actor.id, openId: actor.openId, name: actor.name }]
          : [],
      };
    }
    throw new Error(`Unsupported test SQL: ${sql}`);
  });
  const database = {
    execute,
    transaction: vi.fn(
      async <T>(work: (transaction: unknown) => Promise<T>) => {
        const users = new Map(memory.users);
        const links = new Map(memory.links);
        try {
          return await work(database);
        } catch (error) {
          memory.users.clear();
          users.forEach((value, key) => memory.users.set(key, value));
          memory.links.clear();
          links.forEach((value, key) => memory.links.set(key, value));
          throw error;
        }
      },
    ),
  };
  const upsert = vi.fn(async (_transaction, input) => {
    expect(input.openId).toBe(`supabase:${identity.subject}`);
    expect(input).not.toHaveProperty("role");
    memory.users.set(71, user(71, input.openId, input.email));
  });
  const store = new EmailIdentityStore({
    getDatabase: async () => database as never,
    upsertSourceUserInTransaction: upsert,
  });
  return { database, store, upsert };
}

function providerFetch() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(new URL(String(input)).origin).toBe(SUPABASE_AUTH_URL);
    expect(init?.redirect).toBe("error");
    if (String(input).includes("/token?"))
      return new Response(
        JSON.stringify({
          access_token: "synthetic-provider-token-not-an-app-session",
        }),
      );
    if (String(input).endsWith("/user"))
      return new Response(
        JSON.stringify({
          id: subject,
          email: identity.email,
          email_confirmed_at: "2026-11-11T00:00:00Z",
          identities: [{ provider: "email" }],
        }),
      );
    if (String(input).endsWith("/settings"))
      return new Response(JSON.stringify({ external: { email: true } }));
    throw new Error("Unexpected provider fixture path");
  });
}

async function start(
  store: InstanceType<typeof EmailIdentityStore>,
  fetchImpl = providerFetch(),
) {
  // Named, finite loopback fixture only; never the app/Preview listening ports.
  const remediation11EmailLoopback = express();
  remediation11EmailLoopback.use(
    express.json({ limit: EMAIL_AUTH_JSON_BODY_LIMIT }),
  );
  registerOAuthRoutes(remediation11EmailLoopback);
  registerEmailAuthRoutes(remediation11EmailLoopback, {
    identityStore: store,
    fetchImpl,
    environment,
  });
  const server = remediation11EmailLoopback.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const port = (server.address() as AddressInfo).port;
  expect([3000, 8081]).not.toContain(port);
  return { server, base: `http://127.0.0.1:${port}` };
}

async function call(
  base: string,
  path: string,
  body?: unknown,
  bearer?: string,
) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise<{ status: number; data: Record<string, unknown> }>(
    (resolve, reject) => {
      const request = httpRequest(
        new URL(path, base),
        {
          method: payload ? "POST" : "GET",
          headers: {
            ...(payload
              ? {
                  "content-type": "application/json",
                  "content-length": String(Buffer.byteLength(payload)),
                }
              : {}),
            ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.once("error", reject);
          response.once("end", () => {
            try {
              resolve({
                status: response.statusCode!,
                data: JSON.parse(Buffer.concat(chunks).toString()),
              });
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      request.setTimeout(2_000, () =>
        request.destroy(new Error("Finite fixture request timeout")),
      );
      request.once("error", reject);
      request.end(payload);
    },
  );
}

async function close(server: Awaited<ReturnType<typeof start>>["server"]) {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

async function fixtureEvent<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("Finite fixture event timeout")),
          2_000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

describe("AUTH-01 linked OAuth actor email entry", () => {
  beforeEach(() => {
    resetRateLimitsForTests();
    memory.users.clear();
    memory.links.clear();
    memory.records.clear();
    memory.users.set(actor.id, user(actor.id, actor.openId));
  });
  afterEach(() => vi.restoreAllMocks());

  it("connects a nonnamespaced actor, actually logs out, and later signs in as the same immutable numeric actor", async () => {
    const { store, upsert } = identityDatabase();
    const { server, base } = await start(store);
    try {
      const original = await sdk.createSessionToken(actor.openId, {
        userId: actor.id,
      });
      const body = {
        email: identity.email,
        password: "synthetic-password",
        client: "native",
      };
      const connected = await call(
        base,
        "/api/auth/email/connect",
        body,
        original,
      );
      expect(connected.status).toBe(200);
      const connectedBearer = String(connected.data.sessionToken);
      expect(await sdk.verifySession(connectedBearer)).toMatchObject({
        openId: actor.openId,
        userId: actor.id,
      });
      expect(memory.links.get(subject)).toBe(actor.id);
      expect(
        (await call(base, "/api/auth/logout", {}, connectedBearer)).status,
      ).toBe(200);
      expect(await sdk.verifySession(connectedBearer)).toBeNull();
      expect(
        (await call(base, "/api/auth/me", undefined, connectedBearer)).status,
      ).toBe(401);
      const signedIn = await call(base, "/api/auth/email/sign-in", body);
      expect(signedIn.status).toBe(200);
      const signedInBearer = String(signedIn.data.sessionToken);
      expect(signedInBearer).not.toBe(connectedBearer);
      expect(await sdk.verifySession(signedInBearer)).toMatchObject({
        openId: actor.openId,
        userId: actor.id,
      });
      const me = await call(base, "/api/auth/me", undefined, signedInBearer);
      expect(me.status).toBe(200);
      expect(me.data.user).toMatchObject({
        id: actor.id,
        openId: actor.openId,
      });
      expect(memory.users.get(actor.id)?.openId).toBe(actor.openId);
      expect(upsert).not.toHaveBeenCalled();
      expect(memory.users.size).toBe(1);
    } finally {
      await close(server);
    }
  });

  it("never auto-links an unmapped same-email OAuth account", async () => {
    const { store, upsert } = identityDatabase();
    await expect(store.resolveForSignIn(identity)).rejects.toBeInstanceOf(
      EmailIdentityLinkRequiredError,
    );
    expect(upsert).not.toHaveBeenCalled();
    expect(memory.links.size).toBe(0);
  });

  it("retains namespaced initial creation when there is no account/email collision", async () => {
    memory.users.clear();
    const { store, upsert } = identityDatabase();
    await expect(store.resolveForSignIn(identity)).resolves.toMatchObject({
      userId: 71,
      openId: `supabase:${subject}`,
    });
    expect(upsert).toHaveBeenCalledOnce();
    expect(memory.links.get(subject)).toBe(71);
  });

  it("preserves both immutable conflict directions and same-actor idempotent connection", async () => {
    const { store } = identityDatabase();
    await store.linkToExistingUser(identity, actor.id);
    await expect(
      store.linkToExistingUser(identity, actor.id),
    ).resolves.toMatchObject({ userId: actor.id, openId: actor.openId });
    memory.users.set(20, user(20, "oauth:other-actor", "other@example.test"));
    await expect(store.linkToExistingUser(identity, 20)).rejects.toBeInstanceOf(
      EmailIdentityLinkRequiredError,
    );
    await expect(
      store.linkToExistingUser(
        { ...identity, subject: otherSubject },
        actor.id,
      ),
    ).rejects.toBeInstanceOf(EmailIdentityLinkRequiredError);
    expect([...memory.links]).toEqual([[subject, actor.id]]);
  });

  it("accepts an explicit nonnamespaced concurrent mapping only in a fresh transaction after a unique conflict", async () => {
    const { store, database } = identityDatabase();
    memory.users.set(
      71,
      user(71, `supabase:${subject}`, "separate@example.test"),
    );
    memory.users.get(actor.id)!.email = "changed@example.test";
    const originalExecute = database.execute.getMockImplementation()!;
    database.execute.mockImplementation(async (query) => {
      const statement = dialect.sqlToQuery(query).sql;
      if (statement.includes("INSERT INTO circles_identity.provider_links")) {
        throw Object.assign(new Error("simulated unique allocation race"), {
          code: "23505",
        });
      }
      return originalExecute(query);
    });
    const originalTransaction = database.transaction.getMockImplementation()!;
    let attempt = 0;
    database.transaction.mockImplementation(async (work) => {
      if (++attempt === 2) memory.links.set(subject, actor.id);
      return originalTransaction(work);
    });
    await expect(store.resolveForSignIn(identity)).resolves.toMatchObject({
      userId: actor.id,
      openId: actor.openId,
    });
    expect(database.transaction).toHaveBeenCalledTimes(2);
  });

  it("does not transfer a deleted actor's mapping to a replacement with the same OAuth openId", async () => {
    const { store } = identityDatabase();
    const bearer = await sdk.createSessionToken(actor.openId, {
      userId: actor.id,
    });
    await store.linkToExistingUser(identity, actor.id);
    memory.users.delete(actor.id);
    memory.links.delete(subject); // Source-declared ON DELETE CASCADE.
    memory.users.set(20, user(20, actor.openId));
    await expect(store.resolveForSignIn(identity)).rejects.toBeInstanceOf(
      EmailIdentityLinkRequiredError,
    );
    await expect(
      sdk.authenticateRequest({
        headers: { authorization: `Bearer ${bearer}` },
      } as never),
    ).rejects.toThrow("Session actor binding is no longer valid");
    expect(memory.links.size).toBe(0);
    await expect(
      store.linkToExistingUser(identity, actor.id),
    ).rejects.toBeInstanceOf(EmailIdentityUnavailableError);
  });

  it("cancels actual outbound reading when a completed incoming request disconnects before the response", async () => {
    const { store } = identityDatabase();
    let started!: () => void;
    let canceled!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve;
    });
    const canceledPromise = new Promise<void>((resolve) => {
      canceled = resolve;
    });
    const cancellation = vi.fn(() => canceled());
    let signal: AbortSignal | undefined;
    const stalled = new Response(new ReadableStream({ cancel: cancellation }));
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        signal = init?.signal as AbortSignal;
        started();
        return stalled;
      },
    );
    const { server, base } = await start(store, fetchImpl);
    let request: ReturnType<typeof httpRequest> | undefined;
    try {
      const payload = JSON.stringify({
        email: identity.email,
        password: "synthetic-password",
        client: "native",
      });
      request = httpRequest(`${base}/api/auth/email/sign-in`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(payload)),
        },
      });
      request.on("error", () => undefined);
      request.setTimeout(2_000, () => request?.destroy());
      request.end(payload);
      await fixtureEvent(startedPromise);
      expect(signal?.aborted).toBe(false); // Normal incoming completion is not disconnect.
      request.destroy();
      await fixtureEvent(canceledPromise);
      expect(signal?.aborted).toBe(true);
      expect(cancellation).toHaveBeenCalledOnce();
      expect(memory.links.size).toBe(0);
      expect(memory.records.size).toBe(0);
    } finally {
      request?.destroy();
      await close(server);
    }
  });
});
