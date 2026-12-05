import { createHash } from "node:crypto";
import { request as httpRequest, type Server } from "node:http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notifyUserPush } from "../server/push-notifications";
import {
  EMAIL_AUTH_ROUTES,
  EMAIL_AUTH_RETURN_PATHS,
  EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH,
} from "../shared/email-auth-contract";
import {
  registerEmailAuthRoutes,
  EMAIL_AUTH_JSON_BODY_LIMIT,
  type EmailAuthRouteDependencies,
} from "../server/_core/email-auth";
import { EmailIdentityUnavailableError } from "../server/_core/email-identity";

/** Tokens still able to receive previews. Disabled rows keep proof and are not deliveries. */
function enabledPushTokens() {
  return pushStorage.tokens
    .filter((row) => row.enabled !== false)
    .map(({ enabled: _enabled, ...rest }) => rest);
}

const pushStorage = vi.hoisted(() => ({
  available: true,
  deleteFails: false,
  tokens: [] as { userId: number; expoPushToken: string; enabled?: boolean }[],
  order: [] as string[],
}));
// Existing provider/push fixtures are mocked unit checks, not PostgreSQL persistence proof.
// The separate auth-lifecycle-pg suite exercises the genuine durable intent and settlement.
vi.mock("../server/_core/security-order", () => ({
  beginSecurityChange: vi.fn(async (openId: string) => {
    pushStorage.order.push("begin-security");
    return { accountFingerprint: openId, intentId: "synthetic-intent" };
  }),
  settleSecurityChange: vi.fn(async () => {
    pushStorage.order.push("settle-security");
  }),
}));
vi.mock("../server/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("../server/db")>();
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const { devicePushTokens } = await import("../drizzle/schema");
  const dialect = new PgDialect();
  function scopedUserId(predicate: Parameters<typeof dialect.sqlToQuery>[0]) {
    const query = dialect.sqlToQuery(predicate);
    expect(query.sql).toBe('"circles_app"."devicePushTokens"."userId" = $1');
    expect(query.params).toHaveLength(1);
    return query.params[0];
  }
  // Keep the real push service, including its user-scoped Drizzle predicate. Only
  // storage is replaced, so failing to invoke deletion leaves live registrations.
  const db = {
    update: (table: unknown) => ({
      set: (values: { pushEnabled: boolean }) => ({
        where: async (predicate: Parameters<typeof dialect.sqlToQuery>[0]) => {
          expect(table).toBe(devicePushTokens);
          expect(values).toEqual({
            pushEnabled: false,
            updatedAt: expect.any(Date),
          });
          const userId = scopedUserId(predicate);
          pushStorage.order.push("remove-push");
          if (pushStorage.deleteFails)
            throw new Error("private cleanup failure");
          // Disable, do not delete: the row keeps its installation proof for a later handover.
          pushStorage.tokens = pushStorage.tokens.map((row) =>
            row.userId === userId ? { ...row, enabled: false } : row,
          );
        },
      }),
    }),
    select: () => ({
      from: (table: unknown) => {
        expect(table).toBe(devicePushTokens);
        return {
          where: (predicate: Parameters<typeof dialect.sqlToQuery>[0]) => {
            // The send path adds pushEnabled and installation-proof conditions; the user scope
            // is the one this mock must match. Anything else in the predicate is the real filter.
            const { sql: text, params } = dialect.sqlToQuery(predicate);
            expect(text).toContain(
              '"circles_app"."devicePushTokens"."userId" = $1',
            );
            const userId = params[0];
            // Mirror the real query: a device only receives pushes while pushEnabled is true.
            const rows = pushStorage.tokens.filter(
              (row) => row.userId === userId && row.enabled !== false,
            );
            const page = { orderBy: () => page, limit: async () => rows };
            return page;
          },
        };
      },
    }),
  };
  return {
    ...original,
    getDb: async () => (pushStorage.available ? db : null),
  };
});

const subject = "4a8b4821-a2bf-4a84-8dd7-e9f2723e5eb1";
const otherSubject = "7f9ad046-2ba1-48b2-bb14-d649015c80a7";
const email = "member@example.test";
const token = "synthetic-provider-access-token-not-a-circles-session";
const origin = "https://web.synthetic.invalid";
const password = "synthetic-new-password";
const linked = { userId: 19, openId: "oauth:original-account", name: "Member" };
const SUPABASE_AUTH_URL = "https://exampleprojectref000.supabase.co";
const registeredTokens = [
  {
    id: 1,
    locale: "en",
    userId: linked.userId,
    expoPushToken: "ExponentPushToken[old-device-one]",
  },
  {
    id: 2,
    locale: "en",
    userId: linked.userId,
    expoPushToken: "ExpoPushToken[old-device-two]",
  },
  {
    id: 3,
    locale: "en",
    userId: 29,
    expoPushToken: "ExponentPushToken[other-account]",
  },
];
const environment: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CIRCLES_EMAIL_AUTH_ENABLED: "true",
  CIRCLES_SUPABASE_PROJECT_REF: "exampleprojectref000",
  SUPABASE_AUTH_URL,
  SUPABASE_AUTH_PUBLISHABLE_KEY:
    "sb_publishable_synthetic_email_auth_v1_fixture_only",
  FRONTEND_ORIGIN: origin,
};
function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status });
}
function fixture() {
  const order: string[] = [];
  pushStorage.order = order;
  pushStorage.tokens = registeredTokens.map((row) => ({ ...row }));
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      expect(url.origin).toBe(SUPABASE_AUTH_URL);
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("apikey")).toBe(
        environment.SUPABASE_AUTH_PUBLISHABLE_KEY,
      );
      order.push(`${init?.method} ${url.pathname}`);
      if (url.pathname.endsWith("/token")) return json({ access_token: token });
      if (url.pathname.endsWith("/user")) {
        expect(new Headers(init?.headers).get("authorization")).toBe(
          `Bearer ${token}`,
        );
        if (init?.method === "PUT")
          expect(JSON.parse(String(init.body))).toEqual({ password });
        return json({
          id: subject,
          email,
          email_confirmed_at: "2026-11-11T00:00:00Z",
          identities: [{ provider: "email" }],
        });
      }
      if (url.pathname.endsWith("/logout")) {
        expect(url.searchParams.get("scope")).toBe("global");
        return new Response(null, { status: 204 });
      }
      return json({});
    },
  );
  const sdkServer = {
    authenticateRequest: vi.fn(async () => ({
      id: linked.userId,
      openId: linked.openId,
      name: linked.name,
    })),
    createSessionToken: vi.fn(async () => "synthetic-circles-session"),
    revokeAllSessions: vi.fn(async () => {
      order.push("revoke-all");
    }),
  };
  const identityStore = {
    isReady: vi.fn(async () => true),
    resolveForSignIn: vi.fn(async () => linked),
    linkToExistingUser: vi.fn(async () => linked),
    findLinkedUserBySubject: vi.fn(async (): Promise<typeof linked | null> => {
      order.push("find-linked");
      return linked;
    }),
    listSubjectsForUser: vi.fn(async () => [subject]),
  };
  const throttle = { checkAndRecordAdmission: vi.fn(() => true) };
  return {
    order,
    fetchImpl,
    sdkServer,
    identityStore,
    throttle,
    environment: { ...environment },
    assertRegistrationsOpen: vi.fn(async () => undefined),
  };
}
const servers: Server[] = [];
async function start(dependencies: EmailAuthRouteDependencies) {
  const app = express();
  app.use(express.json({ limit: EMAIL_AUTH_JSON_BODY_LIMIT }));
  registerEmailAuthRoutes(app, dependencies);
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Synthetic listener unavailable");
  expect([3000, 8081]).not.toContain(address.port);
  return `http://127.0.0.1:${address.port}`;
}
async function post(
  base: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const payload = JSON.stringify(body);
  return new Promise<{
    status: number;
    data: unknown;
    cache: string | undefined;
    cookies: string[] | undefined;
  }>((resolve, reject) => {
    const request = httpRequest(
      new URL(path, base),
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(payload),
          ...headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.once("error", reject);
        response.once("end", () => {
          try {
            resolve({
              status: response.statusCode ?? 0,
              data: JSON.parse(Buffer.concat(chunks).toString()),
              cache: response.headers["cache-control"],
              cookies: response.headers["set-cookie"],
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.setTimeout(3000, () =>
      request.destroy(new Error("Synthetic HTTP deadline")),
    );
    request.once("error", reject);
    request.end(payload);
  });
}
const deliveryRoutes = [
  EMAIL_AUTH_ROUTES.resendConfirmation,
  EMAIL_AUTH_ROUTES.requestPasswordReset,
] as const;
const resetBody = { accessToken: token, password, client: "native" };
const changeBody = {
  email,
  currentPassword: "synthetic-current-password",
  newPassword: password,
  client: "native",
};
function bodyFor(route: string) {
  return route === EMAIL_AUTH_ROUTES.completePasswordReset
    ? resetBody
    : route === EMAIL_AUTH_ROUTES.changePassword
      ? changeBody
      : { email, client: "native" };
}
const newRoutes = [
  ...deliveryRoutes,
  EMAIL_AUTH_ROUTES.completePasswordReset,
  EMAIL_AUTH_ROUTES.changePassword,
];
beforeEach(() => {
  pushStorage.available = true;
  pushStorage.deleteFails = false;
  vi.stubEnv("FRONTEND_ORIGIN", origin);
  vi.stubEnv("EXPO_PACKAGER_PROXY_URL", "");
  vi.stubEnv("EXPO_WEB_PREVIEW_URL", "");
});
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("email auth v1 enumeration-safe delivery", () => {
  it.each(deliveryRoutes)(
    "returns identical delivery responses for unknown, unconfirmed and confirmed email at %s",
    async (route) => {
      const f = fixture();
      const replies = [
        json({ error_code: "user_not_found" }, 404),
        json({ error_code: "email_not_confirmed" }, 400),
        json({}),
      ];
      f.fetchImpl.mockImplementation(async () => replies.shift() ?? json({}));
      const base = await start(f);
      const responses = [];
      for (const address of [
        "unknown@example.test",
        "unconfirmed@example.test",
        "confirmed@example.test",
      ]) {
        responses.push(
          await post(base, route, { email: address, client: "native" }),
        );
      }
      for (const response of responses)
        expect(response).toEqual({
          status: 200,
          data: { success: true, delivery: "requested" },
          cache: "no-store",
          cookies: undefined,
        });
      expect(f.identityStore.resolveForSignIn).not.toHaveBeenCalled();
      expect(f.sdkServer.createSessionToken).not.toHaveBeenCalled();
    },
  );
  it.each(deliveryRoutes)(
    "uses exact provider body and confirmed/reset redirect at %s",
    async (route) => {
      const f = fixture();
      const base = await start(f);
      expect(
        (
          await post(
            base,
            route,
            { email: " MEMBER@EXAMPLE.TEST ", client: "web" },
            { origin, "sec-fetch-site": "same-site" },
          )
        ).status,
      ).toBe(200);
      const [input, init] = f.fetchImpl.mock.calls[0]!;
      const url = new URL(String(input));
      const confirmation = route === EMAIL_AUTH_ROUTES.resendConfirmation;
      expect(url.pathname).toBe(
        confirmation ? "/auth/v1/resend" : "/auth/v1/recover",
      );
      expect(url.searchParams.get("redirect_to")).toBe(
        origin +
          (confirmation
            ? EMAIL_AUTH_RETURN_PATHS.confirmed
            : EMAIL_AUTH_RETURN_PATHS.reset),
      );
      expect(JSON.parse(String(init?.body))).toEqual(
        confirmation ? { type: "signup", email } : { email },
      );
    },
  );
  it.each(deliveryRoutes)(
    "keeps malformed/empty ordinary 4xx generic at %s",
    async (route) => {
      const f = fixture();
      const replies = [
        new Response("not-json", { status: 400 }),
        new Response(null, { status: 403 }),
      ];
      f.fetchImpl.mockImplementation(async () => replies.shift() ?? json({}));
      const base = await start(f);
      for (let i = 0; i < 2; i += 1)
        expect((await post(base, route, bodyFor(route))).data).toEqual({
          success: true,
          delivery: "requested",
        });
    },
  );
});

describe("email auth v1 route admission", () => {
  it.each(newRoutes)(
    "rejects foreign browser origin and browser metadata on native at %s",
    async (route) => {
      const f = fixture();
      const base = await start(f);
      const forbiddenHeaders: Record<string, string>[] = [
        { origin: "https://foreign.invalid" },
        { "sec-fetch-mode": "cors" },
      ];
      for (const headers of forbiddenHeaders) {
        expect(await post(base, route, bodyFor(route), headers)).toMatchObject({
          status: 403,
          data: { code: "REQUEST_NOT_ACCEPTED" },
          cache: "no-store",
        });
      }
      expect(f.fetchImpl).not.toHaveBeenCalled();
    },
  );
  it.each(newRoutes)(
    "uses admission throttle with hashed account/network keys at %s",
    async (route) => {
      const f = fixture();
      f.throttle.checkAndRecordAdmission.mockReturnValue(false);
      const base = await start(f);
      expect(await post(base, route, bodyFor(route))).toMatchObject({
        status: 429,
        data: { code: "RATE_LIMITED" },
      });
      const account =
        route === EMAIL_AUTH_ROUTES.completePasswordReset
          ? token
          : route === EMAIL_AUTH_ROUTES.changePassword
            ? "user:19"
            : email;
      expect(f.throttle.checkAndRecordAdmission).toHaveBeenCalledWith(
        {
          accountKey: createHash("sha256").update(account).digest("hex"),
          networkKey: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
        expect.any(Number),
      );
      expect(f.fetchImpl).not.toHaveBeenCalled();
    },
  );
  it.each(newRoutes)(
    "maps provider 429 and transport/5xx failures without exposing details at %s",
    async (route) => {
      for (const [status, code] of [
        [429, "RATE_LIMITED"],
        [503, "UNAVAILABLE"],
      ] as const) {
        const f = fixture();
        f.fetchImpl.mockImplementation(async () =>
          json({ msg: "private-provider-detail" }, status),
        );
        const base = await start(f);
        const result = await post(base, route, bodyFor(route));
        expect(result).toMatchObject({
          status,
          data: { code },
          cache: "no-store",
        });
        expect(JSON.stringify(result)).not.toContain("private-provider-detail");
      }
      const f = fixture();
      f.fetchImpl.mockRejectedValue(new Error("private-provider-detail"));
      expect(await post(await start(f), route, bodyFor(route))).toMatchObject({
        status: 503,
        data: { code: "UNAVAILABLE" },
      });
    },
  );
  it.each(deliveryRoutes)(
    "maps error_code over_email_send_rate_limit even with numeric code at %s",
    async (route) => {
      const f = fixture();
      f.fetchImpl.mockImplementation(async () =>
        json(
          {
            code: 422,
            error_code: "over_email_send_rate_limit",
            msg: "private",
          },
          422,
        ),
      );
      expect(await post(await start(f), route, bodyFor(route))).toMatchObject({
        status: 429,
        data: { code: "RATE_LIMITED" },
      });
    },
  );
});

describe("email link redirect selection and sign-up", () => {
  it.each([
    [
      "explicit",
      { CIRCLES_EMAIL_REDIRECT_ORIGIN: "https://links.example.test" },
      "web",
      "https://links.example.test",
    ],
    ["web Origin", {}, "web", origin],
    ["single native web origin", {}, "native", origin],
    [
      "ambiguous native origins",
      { WEB_ORIGIN: "https://other.example.test" },
      "native",
      null,
    ],
    [
      "loopback only",
      { FRONTEND_ORIGIN: "http://localhost:8081" },
      "native",
      null,
    ],
    ["no configured web origin", { FRONTEND_ORIGIN: "" }, "native", null],
  ] as const)(
    "selects %s and never uses Host",
    async (_label, overrides, client, expected) => {
      const f = fixture();
      Object.assign(f.environment, overrides);
      const base = await start(f);
      const result = await post(
        base,
        EMAIL_AUTH_ROUTES.requestPasswordReset,
        { email, client },
        {
          host: "attacker.example.test",
          ...(client === "web" ? { origin } : {}),
        },
      );
      expect(result.status).toBe(200);
      const url = new URL(String(f.fetchImpl.mock.calls[0]![0]));
      expect(url.searchParams.get("redirect_to")).toBe(
        expected ? expected + EMAIL_AUTH_RETURN_PATHS.reset : null,
      );
      expect(url.toString()).not.toContain("attacker");
    },
  );
  it("rejects a malformed explicit redirect instead of silently falling back", async () => {
    const f = fixture();
    f.environment.CIRCLES_EMAIL_REDIRECT_ORIGIN = origin + "/";
    expect(
      await post(await start(f), EMAIL_AUTH_ROUTES.requestPasswordReset, {
        email,
        client: "native",
      }),
    ).toMatchObject({ status: 503, data: { code: "UNAVAILABLE" } });
    expect(f.fetchImpl).not.toHaveBeenCalled();
  });
  it("adds confirmation redirect to sign-up without issuing a session", async () => {
    const f = fixture();
    expect(
      await post(await start(f), EMAIL_AUTH_ROUTES.signUp, {
        email,
        password,
        client: "native",
      }),
    ).toMatchObject({
      status: 200,
      data: { success: true, confirmationRequired: true },
    });
    expect(
      new URL(String(f.fetchImpl.mock.calls[0]![0])).searchParams.get(
        "redirect_to",
      ),
    ).toBe(origin + EMAIL_AUTH_RETURN_PATHS.confirmed);
    expect(f.assertRegistrationsOpen).toHaveBeenCalledOnce();
    expect(f.sdkServer.createSessionToken).not.toHaveBeenCalled();
  });
  it("fails closed before provider calls when registration gate refuses", async () => {
    const f = fixture();
    // Exercise the default authoritative reader via a dedicated mocked-reader suite;
    // this injected gate verifies the route ordering independently of DB machinery.
    f.assertRegistrationsOpen.mockRejectedValue(
      new Error("synthetic gate unavailable"),
    );
    expect(
      await post(await start(f), EMAIL_AUTH_ROUTES.signUp, {
        email,
        password,
        client: "native",
      }),
    ).toMatchObject({ status: 503, data: { code: "UNAVAILABLE" } });
    expect(f.fetchImpl).not.toHaveBeenCalled();
  });
  it.each(["error_code", "code", "error"])(
    "maps unconfirmed password-grant errors from %s",
    async (field) => {
      const f = fixture();
      f.fetchImpl.mockImplementation(async () =>
        json(
          {
            code: 400,
            [field]: "email_not_confirmed",
            error_description: "private",
          },
          400,
        ),
      );
      expect(
        await post(await start(f), EMAIL_AUTH_ROUTES.signIn, {
          email,
          password,
          client: "native",
        }),
      ).toMatchObject({ status: 403, data: { code: "EMAIL_NOT_CONFIRMED" } });
    },
  );
  it("captures pre-password-check time for sign-in and connect and never sends provider tokens to storage", async () => {
    for (const route of [EMAIL_AUTH_ROUTES.signIn, EMAIL_AUTH_ROUTES.connect]) {
      const f = fixture();
      const now = vi.fn().mockReturnValueOnce(1000).mockReturnValue(1100);
      expect(
        (
          await post(await start({ ...f, now }), route, {
            email,
            password,
            client: "native",
          })
        ).status,
      ).toBe(200);
      expect(f.sdkServer.createSessionToken).toHaveBeenCalledWith(
        linked.openId,
        expect.objectContaining({ authenticatedAt: 1100 }),
      );
      const argument =
        route === EMAIL_AUTH_ROUTES.signIn
          ? f.identityStore.resolveForSignIn.mock.calls[0]
          : f.identityStore.linkToExistingUser.mock.calls[0];
      expect(JSON.stringify(argument)).not.toContain(token);
    }
  });
});

describe("email auth v1 password reset completion", () => {
  it("accepts confirmed inbox proof without a recovery claim, updates first, revokes all, and issues no session", async () => {
    const f = fixture();
    expect(
      await post(
        await start(f),
        EMAIL_AUTH_ROUTES.completePasswordReset,
        resetBody,
      ),
    ).toMatchObject({
      status: 200,
      data: { success: true, signInRequired: true, sessionsRevoked: true },
    });
    expect(f.order).toEqual([
      "GET /auth/v1/user",
      "find-linked",
      "begin-security",
      "PUT /auth/v1/user",
      "POST /auth/v1/logout",
      "revoke-all",
      "remove-push",
      "settle-security",
    ]);
    expect(f.identityStore.findLinkedUserBySubject).toHaveBeenCalledWith(
      subject,
    );
    expect(f.sdkServer.revokeAllSessions).toHaveBeenCalledWith(linked.openId);
    expect(f.sdkServer.createSessionToken).not.toHaveBeenCalled();
    expect(f.identityStore.resolveForSignIn).not.toHaveBeenCalled();
  });
  it.each([
    "unlinked",
    "revocation failure",
    "lookup failure",
    "provider logout failure",
  ])(
    "preserves truthful result after password update: %s",
    async (scenario) => {
      const f = fixture();
      if (scenario === "unlinked")
        f.identityStore.findLinkedUserBySubject.mockResolvedValue(null);
      if (scenario === "revocation failure")
        f.sdkServer.revokeAllSessions.mockRejectedValue(new Error("synthetic"));
      if (scenario === "lookup failure")
        f.identityStore.findLinkedUserBySubject.mockRejectedValue(
          new EmailIdentityUnavailableError(),
        );
      if (scenario === "provider logout failure") {
        const original = f.fetchImpl.getMockImplementation()!;
        f.fetchImpl.mockImplementation(async (input, init) =>
          String(input).includes("/logout?")
            ? json({}, 503)
            : original(input, init),
        );
      }
      const result = await post(
        await start(f),
        EMAIL_AUTH_ROUTES.completePasswordReset,
        resetBody,
      );
      const failed =
        scenario === "revocation failure" || scenario === "lookup failure";
      expect(result).toMatchObject({
        status: failed ? 503 : 200,
        data: failed
          ? { code: "UNAVAILABLE" }
          : { success: true, sessionsRevoked: true, signInRequired: true },
      });
      if (failed) expect(result.data).not.toHaveProperty("success");
      if (scenario === "unlinked") {
        expect(f.sdkServer.revokeAllSessions).not.toHaveBeenCalled();
        expect(pushStorage.tokens).toEqual(registeredTokens);
      }
      if (scenario === "revocation failure")
        expect(enabledPushTokens()).toEqual([registeredTokens[2]]);
      expect(f.sdkServer.createSessionToken).not.toHaveBeenCalled();
    },
  );
  it.each([401, 403])(
    "rejects provider GET/PUT %s as invalid reset link without revocation",
    async (status) => {
      for (const stage of ["GET", "PUT"]) {
        const f = fixture();
        const original = f.fetchImpl.getMockImplementation()!;
        f.fetchImpl.mockImplementation(async (input, init) =>
          init?.method === stage
            ? json({ code: status }, status)
            : original(input, init),
        );
        expect(
          await post(
            await start(f),
            EMAIL_AUTH_ROUTES.completePasswordReset,
            resetBody,
          ),
        ).toMatchObject({ status: 401, data: { code: "RESET_LINK_INVALID" } });
        expect(f.sdkServer.revokeAllSessions).not.toHaveBeenCalled();
      }
    },
  );
  it.each(["weak_password", "same_password", "reauthentication_needed"])(
    "maps provider PUT %s",
    async (errorCode) => {
      const f = fixture();
      const original = f.fetchImpl.getMockImplementation()!;
      f.fetchImpl.mockImplementation(async (input, init) =>
        init?.method === "PUT"
          ? json({ code: 422, error_code: errorCode }, 422)
          : original(input, init),
      );
      const expected = {
        weak_password: "WEAK_PASSWORD",
        same_password: "SAME_PASSWORD",
        reauthentication_needed: "REQUEST_NOT_ACCEPTED",
      }[errorCode];
      expect(
        await post(
          await start(f),
          EMAIL_AUTH_ROUTES.completePasswordReset,
          resetBody,
        ),
      ).toMatchObject({ data: { code: expected } });
      expect(f.sdkServer.revokeAllSessions).not.toHaveBeenCalled();
    },
  );
  it.each([
    { id: "not-a-uuid", email, email_confirmed_at: "now" },
    { id: subject, email },
    { id: subject, email: null, email_confirmed_at: "now" },
  ])(
    "rejects invalid/unconfirmed provider user without password update",
    async (user) => {
      const f = fixture();
      f.fetchImpl.mockImplementation(async () => json(user));
      expect(
        await post(
          await start(f),
          EMAIL_AUTH_ROUTES.completePasswordReset,
          resetBody,
        ),
      ).toMatchObject({ status: 401, data: { code: "RESET_LINK_INVALID" } });
      expect(f.fetchImpl).toHaveBeenCalledOnce();
    },
  );
  it("admits the shared maximum token within the small JSON parser", async () => {
    const f = fixture();
    f.fetchImpl.mockImplementation(async () => json({}, 401));
    expect(
      await post(await start(f), EMAIL_AUTH_ROUTES.completePasswordReset, {
        ...resetBody,
        accessToken: "t".repeat(EMAIL_AUTH_MAX_RESET_TOKEN_LENGTH),
      }),
    ).toMatchObject({ status: 401, data: { code: "RESET_LINK_INVALID" } });
    expect(f.fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("email auth v1 signed-in password change", () => {
  it("verifies the linked subject, updates first, ends all sessions and clears accepted browser cookies", async () => {
    const f = fixture();
    const result = await post(
      await start(f),
      EMAIL_AUTH_ROUTES.changePassword,
      { ...changeBody, client: "web" },
      { origin, "sec-fetch-site": "same-site" },
    );
    expect(result).toMatchObject({
      status: 200,
      data: { success: true, signInRequired: true, sessionsRevoked: true },
    });
    expect(f.order).toEqual([
      "POST /auth/v1/token",
      "GET /auth/v1/user",
      "begin-security",
      "PUT /auth/v1/user",
      "POST /auth/v1/logout",
      "revoke-all",
      "remove-push",
      "settle-security",
    ]);
    expect(f.identityStore.listSubjectsForUser).toHaveBeenCalledWith(19);
    expect(f.sdkServer.revokeAllSessions).toHaveBeenCalledWith(linked.openId);
    expect(result.cookies?.join("\n")).toContain("circles_local_session_");
    expect(result.cookies?.join("\n")).toContain("Expires=Thu, 01 Jan 1970");
    expect(f.sdkServer.createSessionToken).not.toHaveBeenCalled();
  });
  it("rejects provider subject mismatch as invalid credentials before updating any password", async () => {
    const f = fixture();
    f.identityStore.listSubjectsForUser.mockResolvedValue([otherSubject]);
    expect(
      await post(await start(f), EMAIL_AUTH_ROUTES.changePassword, changeBody),
    ).toMatchObject({ status: 401, data: { code: "INVALID_CREDENTIALS" } });
    expect(f.fetchImpl).toHaveBeenCalledTimes(2);
    expect(f.sdkServer.revokeAllSessions).not.toHaveBeenCalled();
  });
  it.each(["guest", "unlinked", "same password"])(
    "rejects %s before any provider call",
    async (scenario) => {
      const f = fixture();
      if (scenario === "guest")
        f.sdkServer.authenticateRequest.mockRejectedValue(
          new Error("synthetic"),
        );
      if (scenario === "unlinked")
        f.identityStore.listSubjectsForUser.mockResolvedValue([]);
      const body =
        scenario === "same password"
          ? { ...changeBody, newPassword: changeBody.currentPassword }
          : changeBody;
      const code =
        scenario === "guest"
          ? "NOT_AUTHENTICATED"
          : scenario === "unlinked"
            ? "EMAIL_NOT_LINKED"
            : "SAME_PASSWORD";
      expect(
        await post(await start(f), EMAIL_AUTH_ROUTES.changePassword, body),
      ).toMatchObject({ data: { code } });
      expect(f.fetchImpl).not.toHaveBeenCalled();
    },
  );
  it("fails closed on session revocation failure, still removes push tokens and clears current browser cookies", async () => {
    const f = fixture();
    f.sdkServer.revokeAllSessions.mockRejectedValue(new Error("synthetic"));
    expect(
      await post(
        await start(f),
        EMAIL_AUTH_ROUTES.changePassword,
        { ...changeBody, client: "web" },
        { origin },
      ),
    ).toMatchObject({
      status: 503,
      data: { code: "UNAVAILABLE" },
      cookies: expect.arrayContaining([
        expect.stringContaining("circles_local_session_"),
      ]),
    });
    expect(enabledPushTokens()).toEqual([registeredTokens[2]]);
  });
});

describe("password update push revocation", () => {
  const routes = [
    EMAIL_AUTH_ROUTES.completePasswordReset,
    EMAIL_AUTH_ROUTES.changePassword,
  ];
  it.each(routes)(
    "removes all existing devices, preserves other accounts and stops previews after %s",
    async (route) => {
      const f = fixture();
      expect(await post(await start(f), route, bodyFor(route))).toMatchObject({
        status: 200,
        data: { success: true, sessionsRevoked: true },
      });
      expect(enabledPushTokens()).toEqual([registeredTokens[2]]);
      const send = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(json({ data: [{ status: "ok" }] }));
      await notifyUserPush(linked.userId, {
        title: "Message",
        body: "private preview",
      });
      expect(send).not.toHaveBeenCalled();
      await notifyUserPush(29, {
        title: "Message",
        body: "other account's preview",
      });
      expect(send).toHaveBeenCalledOnce();
      const messages = JSON.parse(String(send.mock.calls[0]?.[1]?.body));
      expect(messages.map((message: { to: string }) => message.to)).toEqual([
        registeredTokens[2].expoPushToken,
      ]);
    },
  );
  it.each(routes)(
    "does not report success on failed or unavailable push storage after %s",
    async (route) => {
      for (const failure of ["delete", "database"] as const) {
        const f = fixture();
        pushStorage.deleteFails = failure === "delete";
        pushStorage.available = failure !== "database";
        const result = await post(
          await start(f),
          route,
          { ...bodyFor(route), client: "web" },
          { origin },
        );
        expect(result).toMatchObject({
          status: 503,
          cache: "no-store",
          data: { code: "UNAVAILABLE" },
          cookies: expect.arrayContaining([
            expect.stringContaining("Expires=Thu, 01 Jan 1970"),
          ]),
        });
        expect(result.data).not.toHaveProperty("success");
        expect(JSON.stringify(result.data)).not.toContain(
          "private cleanup failure",
        );
        expect(f.sdkServer.revokeAllSessions).toHaveBeenCalledWith(
          linked.openId,
        );
        expect(f.sdkServer.createSessionToken).not.toHaveBeenCalled();
        expect(pushStorage.tokens).toEqual(registeredTokens);
      }
    },
  );
});
