import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { sql } from "drizzle-orm";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { startAuthPostgres } from "./helpers/auth-pg-fixture";
const seam = vi.hoisted(() => {
  const previousApp = process.env.CIRCLES_APP_ID;
  const previousSigning = process.env.JWT_SECRET;
  // Real session verification needs a nonempty app and signing context. These
  // locally defined synthetic values never leave this isolated fixture worker.
  process.env.CIRCLES_APP_ID = "circles-local-auth-validation";
  process.env.JWT_SECRET =
    "synthetic-local-validation-signing-material-not-a-real-secret";
  return {
    db: null as unknown,
    restore: () => {
      if (previousApp === undefined) delete process.env.CIRCLES_APP_ID;
      else process.env.CIRCLES_APP_ID = previousApp;
      if (previousSigning === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = previousSigning;
    },
  };
});
afterAll(() => seam.restore());
vi.mock("../server/db", async (original) => {
  const actual = await original<typeof import("../server/db")>();
  return {
    ...actual,
    getDb: async () => seam.db,
    getUserByOpenId: (openId: string) =>
      actual.getUserByOpenId(
        openId,
        async () => seam.db as Awaited<ReturnType<typeof actual.getDb>>,
      ),
  };
});
const { DrizzleApplicationSessionStore } =
  await import("../server/_core/application-sessions");
const { beginSecurityChange, reconcileSecurityChanges } =
  await import("../server/_core/security-order");
const {
  captureLinkedProviderSubjects,
  assertDeletionProofSubject,
  enqueueProviderErasure,
  getProviderErasureProgress,
  reconcileProviderErasures,
} = await import("../server/provider-erasure");
const { confirmAge, getAgeStatus } = await import("../server/age-service");
const { retryAgeVerification, createAgeVerificationRequest } =
  await import("../server/age-pending");
const { resolveGoogleIdentityInTransaction } =
  await import("../server/_core/google-identity");
const { registerGoogleAuthRoutes } =
  await import("../server/_core/google-auth");
const { registerEmailAuthRoutes } = await import("../server/_core/email-auth");
const { sdk } = await import("../server/_core/sdk");
const { createHttpAgeVerifier } = await import("../server/age-verification");
const { GOOGLE_AUTH_ROUTES } = await import("../shared/auth-lifecycle");
const providerSubject = "11111111-1111-4111-8111-111111111111";
const { ENV } = await import("../server/_core/env");
const account = { openId: "legacy-synthetic-actor", appId: ENV.appId };
const capability = () => randomBytes(32).toString("base64url");
let fixture: Awaited<ReturnType<typeof startAuthPostgres>>;
let server: Server | undefined;
async function listen(app: express.Express) {
  server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function seed(
  openId = account.openId,
  email = "original@example.invalid",
) {
  const row = await fixture.owner.query(
    'INSERT INTO circles_app.users("openId",email) VALUES ($1,$2) RETURNING id',
    [openId, email],
  );
  return row.rows[0].id as number;
}
async function session(openId = account.openId, userId?: number) {
  return sdk.createSessionToken(openId, { userId });
}
const googleConfig = {
  NODE_ENV: "test" as const,
  CIRCLES_GOOGLE_AUTH_ENABLED: "true",
  CIRCLES_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
  CIRCLES_GOOGLE_CLIENT_SECRET: "synthetic-not-live",
  CIRCLES_GOOGLE_CALLBACK_URI:
    "https://auth.synthetic.invalid/api/auth/google/callback",
  CIRCLES_GOOGLE_FRONTEND_ORIGIN: "https://auth.synthetic.invalid",
};
function localGoogleApp() {
  process.env.FRONTEND_ORIGIN = googleConfig.CIRCLES_GOOGLE_FRONTEND_ORIGIN;
  const app = express();
  app.use(express.json({ limit: "12kb" }));
  // Test-only simulated HTTPS ingress; auth/session/store still use the genuine shipped code.
  app.use((req, _res, next) => {
    Object.defineProperty(req, "protocol", { value: "https" });
    req.headers.host =
      req.body?.client === "native"
        ? "api.synthetic.invalid"
        : "auth.synthetic.invalid";
    if (req.body?.client === "native") delete req.headers["sec-fetch-mode"];
    next();
  });
  return app;
}
const request = (
  base: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

describe.each([16, 17] as const)(
  "auth lifecycle actual accepted-successor PostgreSQL %s (reduced historical operations)",
  (major) => {
    beforeAll(async () => {
      fixture = await startAuthPostgres(major);
      seam.db = fixture.db;
      process.env.CIRCLES_APP_ID = account.appId;
      process.env.FRONTEND_ORIGIN = "https://web.synthetic.invalid";
    }, 90000);
    beforeEach(async () => {
      await fixture.owner.query(
        'TRUNCATE circles_app.users,circles_app."applicationSessions",circles_auth.security_authorities,circles_auth.provider_erasure_receipts CASCADE',
      );
      process.env.CIRCLES_EMAIL_AUTH_ENABLED = "true";
      process.env.SUPABASE_AUTH_URL =
        "https://aaaaaaaaaaaaaaaaaaaa.supabase.co";
      process.env.SUPABASE_AUTH_PUBLISHABLE_KEY =
        "sb_publishable_synthetic_auth_fixture_only";
      delete process.env.CIRCLES_SUPABASE_SERVICE_ROLE_KEY;
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          server!.close((error) => (error ? reject(error) : resolve())),
        );
        server = undefined;
      }
    });
    afterAll(async () => {
      seam.db = null;
      await fixture.stop();
    }, 30000);

    it("Google readiness rejects a missing write grant even when SELECT and every table remain present", async () => {
      const { getGoogleAuthStatus } =
        await import("../server/_core/google-auth");
      expect((await getGoogleAuthStatus(googleConfig)).ready).toBe(true);
      await fixture.owner.query(
        "REVOKE INSERT ON circles_auth.google_handoffs FROM circles_app_runtime",
      );
      try {
        expect(await getGoogleAuthStatus(googleConfig)).toMatchObject({
          enabled: true,
          ready: false,
          reason: "schema",
        });
      } finally {
        await fixture.owner.query(
          "GRANT INSERT ON circles_auth.google_handoffs TO circles_app_runtime",
        );
      }
    });

    it("DB order rejects a late pre-revocation login even with an ahead wall clock and permits fresh proof", async () => {
      const store = new DrizzleApplicationSessionStore();
      const order = await store.beginAuthentication();
      await store.revokeAll(account, new Date("2001-01-01"));
      const old = {
        ...account,
        sessionId: capability(),
        authOrder: order,
        createdAt: new Date("2099-01-01"),
        expiresAt: new Date("2100-01-01"),
      };
      await expect(store.create(old)).rejects.toThrow("superseded");
      const fresh = {
        ...old,
        sessionId: capability(),
        authOrder: await store.beginAuthentication(),
      };
      await store.create(fresh);
      expect(await store.findActive(fresh, new Date())).not.toBeNull();
      await store.revokeAll(account, new Date("1999-01-01"));
      expect(await store.findActive(fresh, new Date())).toBeNull();
    });

    it("settlement invalidates authentication tickets issued DURING the pending password window", async () => {
      const store = new DrizzleApplicationSessionStore();
      const intent = await beginSecurityChange(account.openId);
      const during = await store.beginAuthentication();
      const { settleSecurityChange } =
        await import("../server/_core/security-order");
      await settleSecurityChange(intent);
      await settleSecurityChange(intent);
      await expect(
        store.create({
          ...account,
          sessionId: capability(),
          authOrder: during,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 60000),
        }),
      ).rejects.toThrow("superseded");
    });

    it("durable password intent remains fail-closed after provider PUT and revocation failure, then seals idempotently", async () => {
      const userId = await seed();
      await fixture.owner.query(
        "INSERT INTO circles_identity.provider_links(provider_subject,user_id) VALUES ($1,$2)",
        [providerSubject, userId],
      );
      const bearer = await session(account.openId, userId);
      let put = false;
      const provider = vi.fn(
        async (url: RequestInfo | URL, init?: RequestInit) => {
          if (String(url).includes("grant_type=password"))
            return Response.json({
              access_token: "synthetic-provider-access-token",
            });
          if (String(url).endsWith("/user") && init?.method === "GET")
            return Response.json({
              id: providerSubject,
              email: "linked@example.invalid",
              email_confirmed_at: "2026-01-01",
            });
          if (init?.method === "PUT") {
            const pending = await fixture.owner.query(
              "SELECT intent_id FROM circles_auth.security_authorities WHERE intent_id IS NOT NULL LIMIT 1",
            );
            expect(pending.rows).toHaveLength(1);
            put = true;
            return Response.json({});
          }
          return new Response(null, { status: 204 });
        },
      );
      const app = express();
      app.use(express.json());
      app.use((req, _res, next) => {
        delete req.headers["sec-fetch-mode"];
        next();
      });
      registerEmailAuthRoutes(app, { fetchImpl: provider });
      const base = await listen(app);
      vi.spyOn(sdk, "revokeAllSessions").mockRejectedValue(
        new Error("synthetic durable outage after PUT"),
      );
      const response = await request(
        base,
        "/api/auth/email/password/change",
        {
          client: "native",
          email: "linked@example.invalid",
          currentPassword: "old-password",
          newPassword: "new-password",
        },
        { Authorization: `Bearer ${bearer}` },
      );
      expect(put).toBe(true);
      expect(response.status).toBe(503);
      expect(await sdk.verifySession(bearer)).toBeNull();
      await fixture.owner.query(
        "UPDATE circles_auth.security_authorities SET pending_until=clock_timestamp()-interval '1 second' WHERE intent_id IS NOT NULL",
      );
      expect(await reconcileSecurityChanges()).toBe(1);
      expect(await reconcileSecurityChanges()).toBe(0);
      expect(await sdk.verifySession(bearer)).toBeNull();
    });

    it("captures linked-different-email UUIDs before cascade and resumes a durable privacy-minimal erasure receipt", async () => {
      const userId = await seed();
      await fixture.owner.query(
        "INSERT INTO circles_identity.provider_links(provider_subject,user_id) VALUES ($1,$2)",
        [providerSubject, userId],
      );
      const subjects = await captureLinkedProviderSubjects(
        fixture.db,
        userId,
        account.openId,
      );
      expect(subjects).toEqual([
        {
          provider: "supabase",
          issuer: process.env.SUPABASE_AUTH_URL,
          subject: providerSubject,
        },
      ]);
      expect(() =>
        assertDeletionProofSubject(subjects, {
          ...subjects[0],
          subject: randomUUID(),
        }),
      ).toThrow();
      let receipt = "";
      await fixture.db.transaction(async (tx) => {
        receipt = await enqueueProviderErasure(tx, subjects);
        await tx.execute(sql`DELETE FROM circles_app.users WHERE id=${userId}`);
      });
      expect(
        (
          await fixture.owner.query(
            "SELECT provider_subject FROM circles_identity.provider_links LIMIT 1",
          )
        ).rows,
      ).toHaveLength(0);
      expect(await getProviderErasureProgress(receipt)).toMatchObject({
        localDeleted: true,
        upstream: "pending",
      });
      await reconcileProviderErasures({ receipt });
      expect(await getProviderErasureProgress(receipt)).toMatchObject({
        upstream: "unavailable",
      });
      await fixture.owner.query(
        "UPDATE circles_auth.provider_erasure_jobs SET next_attempt_at=clock_timestamp()-interval '1 second'",
      );
      process.env.CIRCLES_SUPABASE_SERVICE_ROLE_KEY =
        "synthetic-service-key-test-only";
      const deleteProvider = vi.fn(
        async (_input: RequestInfo | URL, _init?: RequestInit) =>
          new Response(null, { status: 204 }),
      );
      await reconcileProviderErasures({ receipt, fetchImpl: deleteProvider });
      expect(deleteProvider.mock.calls[0]?.[0]).toContain(
        `/admin/users/${providerSubject}`,
      );
      expect(await getProviderErasureProgress(receipt)).toMatchObject({
        upstream: "complete",
        retryAvailable: false,
      });
      expect(
        JSON.stringify(await getProviderErasureProgress(receipt)),
      ).not.toContain(providerSubject);
      expect(
        (
          await fixture.owner.query(
            "SELECT subject FROM circles_auth.provider_erasure_jobs LIMIT 1",
          )
        ).rows[0].subject,
      ).not.toBe(providerSubject);
      await expect(getProviderErasureProgress(capability())).rejects.toThrow(
        "Receipt unavailable",
      );
    });

    it("provider age request is durable, correlated and retriable while DOB remains immutable", async () => {
      const userId = await seed();
      let sent: Record<string, unknown> = {};
      let correct = false;
      const verifier = createHttpAgeVerifier({
        endpointUrl: "https://age.synthetic.invalid/verify",
        method: "fixture_provider",
        fetchImpl: async (_url, init) => {
          sent = JSON.parse(String(init?.body));
          return Response.json({
            status: "verified",
            requestId: correct ? sent.requestId : randomUUID(),
            userId: sent.userId,
            band: sent.band,
          });
        },
      });
      expect(
        await confirmAge(userId, "2000-01-01", { verifier }),
      ).toMatchObject({ state: "pending_verification" });
      expect(sent).toMatchObject({
        userId,
        band: "adult",
        dateOfBirth: "2000-01-01",
      });
      expect(sent.requestId).toMatch(/^[0-9a-f-]{36}$/);
      correct = true;
      await fixture.owner.query(
        "UPDATE circles_auth.age_verification_requests SET next_attempt_at=clock_timestamp()-interval '1 second'",
      );
      expect(await retryAgeVerification(userId, verifier)).toMatchObject({
        state: "verified",
      });
      expect(await getAgeStatus(userId)).toMatchObject({
        state: "accepted",
        band: "adult",
      });
      await expect(
        fixture.runtime.query(
          'UPDATE circles_app."userAgeRecords" SET "dateOfBirth"=$1 WHERE "userId"=$2',
          ["1999-01-01", userId],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        confirmAge(userId, "1999-01-01", { verifier }),
      ).rejects.toThrow("already confirmed");
    });

    it("stale leased age response cannot downgrade a newer verified completion", async () => {
      const userId = await seed();
      await fixture.owner.query(
        'INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus") VALUES ($1,\'2000-01-01\',\'accepted\',\'lease_provider\',\'pending\')',
        [userId],
      );
      await createAgeVerificationRequest(
        fixture.db,
        userId,
        "lease_provider",
        "adult",
      );
      let release!: () => void;
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const first = retryAgeVerification(userId, {
        method: "lease_provider",
        async verify() {
          entered();
          await wait;
          return { status: "rejected", message: "stale" };
        },
      });
      await started;
      await fixture.owner.query(
        "UPDATE circles_auth.age_verification_requests SET lease_until=clock_timestamp()-interval '1 second',next_attempt_at=clock_timestamp()-interval '1 second'",
      );
      expect(
        await retryAgeVerification(userId, {
          method: "lease_provider",
          async verify() {
            return { status: "verified" };
          },
        }),
      ).toMatchObject({ state: "verified" });
      release();
      await first;
      expect(await getAgeStatus(userId)).toMatchObject({ state: "accepted" });
    });

    it("legacy pending self-declaration can reconcile through the selected trusted provider without editing DOB", async () => {
      const userId = await seed();
      await fixture.owner.query(
        'INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus") VALUES ($1,\'2000-01-01\',\'accepted\',\'self_declared\',\'pending\')',
        [userId],
      );
      expect(
        await retryAgeVerification(userId, {
          method: "upgraded_provider",
          async verify(request) {
            expect(request.requestId).toBeTruthy();
            return { status: "verified" };
          },
        }),
      ).toMatchObject({ state: "verified", method: "upgraded_provider" });
      const row = await fixture.owner.query(
        'SELECT "dateOfBirth"::text AS dob,"verificationMethod" AS method FROM circles_app."userAgeRecords" WHERE "userId"=$1 LIMIT 1',
        [userId],
      );
      expect(row.rows[0]).toEqual({
        dob: "2000-01-01",
        method: "upgraded_provider",
      });
    });

    it("Google deletion proof must match captured immutable subjects and durable unavailable receipt survives actual account cascade", async () => {
      const userId = await seed("google:synthetic-account");
      await fixture.owner.query(
        "INSERT INTO circles_identity.google_subjects(issuer,subject,user_id) VALUES ('https://accounts.google.com','actual-subject',$1)",
        [userId],
      );
      const { fingerprintAuthCapability } =
        await import("../server/provider-erasure");
      const { deleteAccount } = await import("../server/account-service");
      const proof = capability();
      await fixture.owner.query(
        "INSERT INTO circles_auth.google_deletion_proofs(proof_fingerprint,user_id,issuer,subject,expires_at) VALUES ($1,$2,'https://accounts.google.com','wrong-subject',clock_timestamp()+interval '5 minutes')",
        [fingerprintAuthCapability(proof), userId],
      );
      await expect(
        deleteAccount(userId, { googleDeletionProof: proof }),
      ).rejects.toThrow("does not belong");
      expect(
        (
          await fixture.owner.query(
            "SELECT id FROM circles_app.users WHERE id=$1 LIMIT 1",
            [userId],
          )
        ).rows,
      ).toHaveLength(1);
      await fixture.owner.query(
        "UPDATE circles_auth.google_deletion_proofs SET subject='actual-subject' WHERE user_id=$1",
        [userId],
      );
      const deleted = await deleteAccount(userId, {
        googleDeletionProof: proof,
      });
      expect(deleted.deleted).toBe(true);
      expect(deleted.providerErased).toBe(false);
      expect(deleted.erasureReceipt.upstream).toBe("unavailable");
      expect(
        (
          await fixture.owner.query(
            "SELECT id FROM circles_app.users WHERE id=$1 LIMIT 1",
            [userId],
          )
        ).rows,
      ).toHaveLength(0);
      expect(
        (
          await fixture.owner.query(
            "SELECT subject FROM circles_auth.provider_erasure_jobs LIMIT 1",
          )
        ).rows[0].subject,
      ).toBe("actual-subject");
      expect(
        await getProviderErasureProgress(deleted.erasureReceipt.receipt),
      ).toMatchObject({ localDeleted: true, upstream: "unavailable" });
    });

    it("Google does not auto-link by email and explicitly linked issuer/sub stays stable when email changes", async () => {
      const userId = await seed();
      const identity = {
        issuer: "https://accounts.google.com" as const,
        subject: "google-subject-one",
        email: "original@example.invalid",
        name: null,
      };
      await expect(
        fixture.db.transaction((tx) =>
          resolveGoogleIdentityInTransaction(tx, identity),
        ),
      ).rejects.toThrow("explicit account linking");
      const bearer = await session(account.openId, userId);
      const binding = await sdk.verifyLogoutCredential(bearer);
      const { fingerprintApplicationSession } =
        await import("../server/_core/application-sessions");
      const linked = await fixture.db.transaction((tx) =>
        resolveGoogleIdentityInTransaction(tx, identity, {
          userId,
          sessionFingerprint: fingerprintApplicationSession(binding!.sessionId),
        }),
      );
      expect(linked.userId).toBe(userId);
      const unchanged = await fixture.db.transaction((tx) =>
        resolveGoogleIdentityInTransaction(tx, {
          ...identity,
          email: "changed@example.invalid",
        }),
      );
      expect(unchanged.userId).toBe(userId);
      const subjects = await captureLinkedProviderSubjects(
        fixture.db,
        userId,
        account.openId,
      );
      const receipt = await enqueueProviderErasure(fixture.db, subjects);
      expect(await getProviderErasureProgress(receipt)).toMatchObject({
        upstream: "unavailable",
        retryAvailable: false,
      });
      await expect(
        fixture.runtime.query(
          "UPDATE circles_identity.google_subjects SET subject='replacement' WHERE user_id=$1",
          [userId],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    });

    it("real HTTP Google callback requires the original host-only cookie, consumes once and mints only Circles durable sessions (provider double)", async () => {
      const app = localGoogleApp();
      let exchanges = 0;
      registerGoogleAuthRoutes(app, {
        environment: googleConfig,
        exchangeCode: async () => {
          exchanges++;
          return {
            issuer: "https://accounts.google.com",
            subject: `google-http-${major}`,
            email: `http${major}@example.invalid`,
            name: "Synthetic",
          };
        },
      });
      const base = await listen(app);
      const start = await request(
        base,
        GOOGLE_AUTH_ROUTES.start,
        { client: "web", purpose: "sign_in" },
        { Origin: "https://auth.synthetic.invalid" },
      );
      expect(start.status).toBe(200);
      const preparation = await start.json();
      const state = new URL(preparation.authorizationUrl).searchParams.get(
        "state",
      );
      const cookie = start.headers.get("set-cookie")!;
      expect(cookie).toContain("__Host-circles_google_flow=");
      expect(cookie).not.toMatch(/Domain=/i);
      const callback = `${base}${GOOGLE_AUTH_ROUTES.callback}?state=${state}&code=synthetic-code`;
      const wrong = await fetch(callback, {
        headers: { Cookie: "__Host-circles_google_flow=wrong" },
        redirect: "manual",
      });
      expect(wrong.status).toBe(503);
      expect(exchanges).toBe(0);
      const success = await fetch(callback, {
        headers: { Cookie: cookie.split(";")[0] },
        redirect: "manual",
      });
      expect(success.status).toBe(303);
      const returned = new URL(success.headers.get("location")!);
      const affinity = new URLSearchParams(returned.hash.slice(1));
      expect(returned.pathname).toBe("/oauth/google");
      expect(affinity.get("state")).toBe(state);
      expect(affinity.get("purpose")).toBe("sign_in");
      expect(affinity.get("success")).toBe("1");
      expect(Number(affinity.get("actorId"))).toBeGreaterThan(0);
      expect(exchanges).toBe(1);
      expect(success.headers.get("set-cookie")).toContain(
        "__Host-circles_session_",
      );
      const replay = await fetch(callback, {
        headers: { Cookie: cookie.split(";")[0] },
        redirect: "manual",
      });
      expect(replay.status).toBe(503);
      expect(exchanges).toBe(1);
      expect(
        (
          await fixture.owner.query(
            'SELECT "authOrder" FROM circles_app."applicationSessions" WHERE "revokedAt" IS NULL LIMIT 2',
          )
        ).rows,
      ).toHaveLength(1);
    });

    it("native Google handoff requires the separate device capability and is single-use (real HTTP/PG, provider double)", async () => {
      const app = localGoogleApp();
      registerGoogleAuthRoutes(app, {
        environment: googleConfig,
        exchangeCode: async () => ({
          issuer: "https://accounts.google.com",
          subject: `google-native-${major}`,
          email: `native${major}@example.invalid`,
          name: null,
        }),
      });
      const base = await listen(app);
      const start = await request(base, GOOGLE_AUTH_ROUTES.start, {
        client: "native",
        purpose: "sign_in",
      });
      expect(start.status).toBe(200);
      const prep = await start.json();
      const state = new URL(prep.authorizationUrl).searchParams.get("state");
      const browser = await fetch(
        `${base}${GOOGLE_AUTH_ROUTES.authorize}?state=${state}`,
        { redirect: "manual" },
      );
      expect(browser.status).toBe(303);
      const cookie = browser.headers.get("set-cookie")!.split(";")[0];
      const callback = await fetch(
        `${base}${GOOGLE_AUTH_ROUTES.callback}?state=${state}&code=synthetic-code`,
        { headers: { Cookie: cookie }, redirect: "manual" },
      );
      expect(callback.status).toBe(303);
      const ticket = new URL(
        callback.headers.get("location")!,
      ).searchParams.get("handoff");
      const bad = await request(base, GOOGLE_AUTH_ROUTES.redeem, {
        client: "native",
        handoff: ticket,
        deviceSecret: capability(),
      });
      expect(bad.status).toBe(503);
      const success = await request(base, GOOGLE_AUTH_ROUTES.redeem, {
        client: "native",
        handoff: ticket,
        deviceSecret: prep.deviceSecret,
      });
      expect(success.status).toBe(200);
      const body = await success.json();
      expect(await sdk.verifySession(body.sessionToken)).not.toBeNull();
      const replay = await request(base, GOOGLE_AUTH_ROUTES.redeem, {
        client: "native",
        handoff: ticket,
        deviceSecret: prep.deviceSecret,
      });
      expect(replay.status).toBe(503);
    });
  },
);
