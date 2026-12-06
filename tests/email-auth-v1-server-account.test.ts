import { request as httpRequest, type Server } from "node:http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";
import { resetRateLimitsForTests } from "../server/rate-limit";
import { EMAIL_AUTH_ROUTES } from "../shared/email-auth-contract";

const database = vi.hoisted(() => ({
  getDb: vi.fn(),
  execute: vi.fn(),
}));
vi.mock("../server/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/db")>()),
  getDb: database.getDb,
}));
const { appRouter } = await import("../server/routers");
const { sdk } = await import("../server/_core/sdk");
const { emailIdentityStore, EmailIdentityUnavailableError } =
  await import("../server/_core/email-identity");
const emailAuth = await import("../server/_core/email-auth");
const origin = "https://web.synthetic.invalid";
const subject = "4a8b4821-a2bf-4a84-8dd7-e9f2723e5eb1";
const user: User = {
  id: 19,
  openId: "oauth:original-account",
  name: "Original",
  email: "own-stored@example.test",
  loginMethod: "email",
  role: "user",
  createdAt: new Date(),
  updatedAt: new Date(),
  operatorVerified: false,
  lastSignedIn: new Date(),
};
const servers: Server[] = [];
async function listen(app: express.Express) {
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Synthetic listener unavailable");
  expect([3000, 8081]).not.toContain(address.port);
  return `http://127.0.0.1:${address.port}`;
}
async function call(
  base: string,
  path: string,
  headers: Record<string, string> = {},
  body?: unknown,
) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise<{
    status: number;
    data: unknown;
    cookies: string[] | undefined;
  }>((resolve, reject) => {
    const request = httpRequest(
      new URL(path, base),
      {
        method: path === "/security" ? "GET" : "POST",
        headers: {
          ...headers,
          ...(payload
            ? {
                "content-type": "application/json",
                "content-length": Buffer.byteLength(payload),
              }
            : {}),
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
              cookies: response.headers["set-cookie"],
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.setTimeout(3000, () =>
      request.destroy(new Error("Synthetic deadline")),
    );
    request.once("error", reject);
    request.end(payload);
  });
}
async function routerFixture(actor: User | null = user) {
  const app = express();
  app.get("/security", async (req, res) => {
    try {
      res.json(
        await appRouter.createCaller({ req, res, user: actor }).auth.security(),
      );
    } catch {
      res.status(401).json({ code: "UNAUTHORIZED" });
    }
  });
  app.post("/logout-all", async (req, res) => {
    try {
      res.json(
        await appRouter
          .createCaller({ req, res, user: actor })
          .auth.logoutAll(),
      );
    } catch (error) {
      res
        .status(
          error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "FORBIDDEN"
            ? 403
            : actor
              ? 503
              : 401,
        )
        .json({ success: false });
    }
  });
  return listen(app);
}
beforeEach(() => {
  resetRateLimitsForTests();
  vi.stubEnv("FRONTEND_ORIGIN", origin);
  vi.stubEnv("CIRCLES_EMAIL_AUTH_ENABLED", "false");
  database.getDb.mockReset().mockResolvedValue({ execute: database.execute });
  database.execute.mockReset();
});
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("email auth v1 protected account procedures", () => {
  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])(
    "returns own-account security status for availability=%s linked=%s",
    async (available, linked) => {
      const subjects = vi
        .spyOn(emailIdentityStore, "listSubjectsForUser")
        .mockResolvedValue(linked ? [subject] : []);
      vi.spyOn(emailAuth, "getEmailAuthStatus").mockResolvedValue({
        enabled: available,
        ready: available,
        emailEnabled: available,
        googleEnabled: false,
        confirmationRequired: true,
      });
      const result = await call(await routerFixture(), "/security");
      expect(result).toMatchObject({
        status: 200,
        data: {
          emailSignInLinked: linked,
          accountEmail: user.email,
          emailAuthAvailable: available,
          canChangePassword: available && linked,
          sessionLifetimeHours: 12,
        },
      });
      expect(subjects).toHaveBeenCalledWith(user.id);
    },
  );
  it("uses null for the actor's missing stored email", async () => {
    vi.spyOn(emailIdentityStore, "listSubjectsForUser").mockResolvedValue([]);
    expect(
      await call(await routerFixture({ ...user, email: null }), "/security"),
    ).toMatchObject({ status: 200, data: { accountEmail: null } });
  });
  it("keeps security status available when email sign-in is disabled and the optional identity schema is absent", async () => {
    // Real store and real status: CIRCLES_EMAIL_AUTH_ENABLED is "false" and the
    // circles_identity schema does not exist (SQLSTATE 3F000).
    database.execute.mockRejectedValue(
      Object.assign(new Error('schema "circles_identity" does not exist'), {
        code: "3F000",
      }),
    );
    expect(await call(await routerFixture(), "/security")).toMatchObject({
      status: 200,
      data: {
        emailSignInLinked: false,
        accountEmail: user.email,
        emailAuthAvailable: false,
        canChangePassword: false,
        sessionLifetimeHours: 12,
      },
    });
    expect(database.execute).toHaveBeenCalledOnce();
  });
  it("degrades only the email details when enabled email sign-in is not ready and the store is unavailable", async () => {
    vi.spyOn(emailIdentityStore, "listSubjectsForUser").mockRejectedValue(
      new EmailIdentityUnavailableError(),
    );
    vi.spyOn(emailAuth, "getEmailAuthStatus").mockResolvedValue({
      enabled: true,
      ready: false,
      emailEnabled: false,
      googleEnabled: false,
      confirmationRequired: true,
    });
    expect(await call(await routerFixture(), "/security")).toMatchObject({
      status: 200,
      data: {
        emailSignInLinked: false,
        emailAuthAvailable: false,
        canChangePassword: false,
      },
    });
  });
  it.each([
    ["ready email sign-in with an unavailable store", true, "unavailable"],
    ["an unexpected lookup error", false, "unexpected"],
  ] as const)(
    "still fails the security query for %s",
    async (_label, ready, failure) => {
      vi.spyOn(emailIdentityStore, "listSubjectsForUser").mockRejectedValue(
        failure === "unavailable"
          ? new EmailIdentityUnavailableError()
          : new Error("synthetic unexpected failure"),
      );
      vi.spyOn(emailAuth, "getEmailAuthStatus").mockResolvedValue({
        enabled: ready,
        ready,
        emailEnabled: ready,
        googleEnabled: false,
        confirmationRequired: true,
      });
      // The fixture maps every procedure failure to 401.
      expect((await call(await routerFixture(), "/security")).status).toBe(401);
    },
  );
  it("protects both account procedures against guests", async () => {
    const base = await routerFixture(null);
    expect((await call(base, "/security")).status).toBe(401);
    expect((await call(base, "/logout-all", { origin })).status).toBe(401);
  });
  it("logoutAll passes origin authorization, revokes the actor and clears accepted cookies", async () => {
    const revoke = vi.spyOn(sdk, "revokeAllSessions").mockResolvedValue();
    expect(
      await call(await routerFixture(), "/logout-all", { origin }),
    ).toMatchObject({
      status: 200,
      data: { success: true },
      cookies: expect.arrayContaining([
        expect.stringContaining("circles_local_session_"),
      ]),
    });
    expect(revoke).toHaveBeenCalledWith(user.openId);
  });
  const rejectedHeaders: Record<string, string>[] = [
    {},
    { origin: "https://foreign.example.test" },
  ];
  it.each(rejectedHeaders)(
    "logoutAll rejects disallowed request headers without revocation and still clears cookies",
    async (headers) => {
      const revoke = vi.spyOn(sdk, "revokeAllSessions").mockResolvedValue();
      expect(
        await call(await routerFixture(), "/logout-all", headers),
      ).toMatchObject({
        status: 403,
        cookies: expect.arrayContaining([
          expect.stringContaining("circles_local_session_"),
        ]),
      });
      expect(revoke).not.toHaveBeenCalled();
    },
  );
  it("logoutAll admits only a verified native bearer, and clears cookies even if revocation fails", async () => {
    const verify = vi.spyOn(sdk, "verifyLogoutCredential").mockResolvedValue({
      sessionId: "s".repeat(43),
      openId: user.openId,
      appId: "synthetic",
    });
    const revoke = vi
      .spyOn(sdk, "revokeAllSessions")
      .mockRejectedValue(new Error("synthetic"));
    expect(
      await call(await routerFixture(), "/logout-all", {
        authorization: "Bearer synthetic-logout-proof",
      }),
    ).toMatchObject({
      status: 503,
      cookies: expect.arrayContaining([
        expect.stringContaining("circles_local_session_"),
      ]),
    });
    expect(verify).toHaveBeenCalledWith("synthetic-logout-proof");
    expect(revoke).toHaveBeenCalledWith(user.openId);
  });
});

async function signupFixture() {
  const fetchImpl = vi.fn(async () => new Response("{}"));
  const app = express();
  app.use(express.json({ limit: emailAuth.EMAIL_AUTH_JSON_BODY_LIMIT }));
  emailAuth.registerEmailAuthRoutes(app, {
    fetchImpl,
    environment: {
      NODE_ENV: "test",
      CIRCLES_EMAIL_AUTH_ENABLED: "true",
      CIRCLES_SUPABASE_PROJECT_REF: "exampleprojectref000",
      SUPABASE_AUTH_URL: "https://exampleprojectref000.supabase.co",
      SUPABASE_AUTH_PUBLISHABLE_KEY:
        "sb_publishable_synthetic_registration_fixture_only",
    },
  });
  return { base: await listen(app), fetchImpl };
}
const settings = {
  registrationsOpen: true,
  circleCreationEnabled: true,
  liveStreamingEnabled: true,
  maintenanceMode: false,
  maxUploadMb: 20,
};
const signupBody = {
  email: "synthetic@example.test",
  password: "synthetic-password",
  client: "native",
};
describe("email auth v1 authoritative registration gate", () => {
  it("rejects REGISTRATION_CLOSED before any provider call", async () => {
    vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
    database.execute.mockResolvedValue({
      rows: [{ settings: { ...settings, registrationsOpen: false } }],
    });
    const f = await signupFixture();
    expect(
      await call(f.base, EMAIL_AUTH_ROUTES.signUp, {}, signupBody),
    ).toMatchObject({ status: 403, data: { code: "REGISTRATION_CLOSED" } });
    expect(f.fetchImpl).not.toHaveBeenCalled();
    expect(database.execute).toHaveBeenCalledOnce();
  });
  it("preserves inactive integration admission even without a database/settings function", async () => {
    vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "false");
    database.getDb.mockResolvedValue(null);
    const f = await signupFixture();
    expect(
      (await call(f.base, EMAIL_AUTH_ROUTES.signUp, {}, signupBody)).status,
    ).toBe(200);
    expect(database.getDb).not.toHaveBeenCalled();
    expect(f.fetchImpl).toHaveBeenCalledOnce();
  });
  it.each(["no database", "missing function", "malformed settings"])(
    "fails closed with UNAVAILABLE when active integration has %s",
    async (scenario) => {
      vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
      if (scenario === "no database") database.getDb.mockResolvedValue(null);
      if (scenario === "missing function")
        database.execute.mockRejectedValue(
          new Error("synthetic missing optional function"),
        );
      if (scenario === "malformed settings")
        database.execute.mockResolvedValue({ rows: [{ settings: {} }] });
      const f = await signupFixture();
      expect(
        await call(f.base, EMAIL_AUTH_ROUTES.signUp, {}, signupBody),
      ).toMatchObject({ status: 503, data: { code: "UNAVAILABLE" } });
      expect(f.fetchImpl).not.toHaveBeenCalled();
    },
  );
  it("admits open registrations using the same bounded platform settings DTO", async () => {
    vi.stubEnv("CIRCLES_PLATFORM_SETTINGS_ENABLED", "true");
    database.execute.mockResolvedValue({ rows: [{ settings }] });
    const f = await signupFixture();
    expect(
      (await call(f.base, EMAIL_AUTH_ROUTES.signUp, {}, signupBody)).status,
    ).toBe(200);
    expect(database.execute).toHaveBeenCalledOnce();
    expect(f.fetchImpl).toHaveBeenCalledOnce();
  });
});
