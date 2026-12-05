import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCProxyClient, httpLink } from "@trpc/client";
import { TRPCError } from "@trpc/server";
import superjson from "superjson";
import {
  startSafetyPostgres,
  hasSafetyPostgres,
  SAFETY_FIXTURE_MIGRATIONS,
} from "./helpers/safety-pg-fixture";
import { LOCALE_HEADER } from "../shared/locale";
const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const { pushRouter } = await import("../server/push-router");
const { notifyUserPush } = await import("../server/push-notifications");
const { publicProcedure, router } = await import("../server/_core/trpc");
const testRouter = router({
  push: pushRouter,
  unexpected: publicProcedure.query(() => {
    throw new Error("synthetic PRIVATE driver detail");
  }),
  business: publicProcedure.query(() => {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "EMAIL_INVALID_CREDENTIALS",
    });
  }),
});
const migration = readFileSync(
  "operations/migrations/0066_circles_push_locale.sql",
  "utf8",
);
const approval =
  "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n";

describe.skipIf(!hasSafetyPostgres)(
  "real HTTP → push router → restricted local PostgreSQL locale",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    let server: Server | undefined;
    let baseUrl: string;
    const client = (actor: number | null, locale: string = "en") =>
      createTRPCProxyClient<typeof testRouter>({
        links: [
          httpLink({
            url: baseUrl,
            transformer: superjson,
            headers: {
              [LOCALE_HEADER]: locale,
              ...(actor === null ? {} : { "x-fixture-actor": String(actor) }),
            },
            fetch: (url, options) =>
              fetch(url, { ...options, signal: AbortSignal.timeout(10_000) }),
          }),
        ],
      });
    const token = "ExponentPushToken[locale-aaaa]";
    const proof = "2a".repeat(32);
    const register = (locale: "en" | "es" = "es") =>
      client(1).push.register.mutate({
        token,
        platform: "ios",
        installationSecret: proof,
        locale,
        viewerScope: 1,
      });
    const stored = async () =>
      (
        await fixture.pool.query(
          `SELECT "userId",locale,"installationSecretHash","pushEnabled",platform FROM circles_app."devicePushTokens" WHERE "expoPushToken"=$1 LIMIT 1`,
          [token],
        )
      ).rows[0];
    beforeAll(async () => {
      fixture = await startSafetyPostgres(
        SAFETY_FIXTURE_MIGRATIONS.filter(
          (file) => !file.endsWith("0066_circles_push_locale.sql"),
        ),
      );
      const owner = await fixture.pool.connect();
      try {
        await owner.query("RESET circles.dbpolicy_approval");
        // Exercise the actual migration's fail-closed owner approval, then its SQL.
        await expect(owner.query(migration)).rejects.toThrow(
          "requires explicit postgres owner approval",
        );
        await owner.query("ROLLBACK");
        await owner.query(
          `INSERT INTO circles_app.users(id,"openId",name) VALUES(1,'locale-synthetic-1','Synthetic 1'),(2,'locale-synthetic-2','Synthetic 2')`,
        );
        await owner.query(
          `INSERT INTO circles_app."devicePushTokens"("userId","expoPushToken",platform) VALUES(1,'ExponentPushToken[legacy-aaaa]','android')`,
        );
        await owner.query(approval + migration);
      } finally {
        owner.release();
      }
      seam.db = fixture.db;
      const app = express();
      app.use(
        "/trpc",
        createExpressMiddleware({
          router: testRouter,
          createContext: ({ req, res }) => {
            // Explicit harness-only authentication. No provider or durable session issuance proof.
            const actor = req.headers["x-fixture-actor"];
            const id = actor === "1" ? 1 : actor === "2" ? 2 : null;
            return {
              req,
              res,
              user: id === null ? null : ({ id, isCron: false } as never),
            };
          },
        }),
      );
      server = await new Promise<Server>((resolve) => {
        const active = app.listen(0, "127.0.0.1", () => resolve(active));
      });
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing fixture listener");
      baseUrl = `http://127.0.0.1:${address.port}/trpc`;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      try {
        if (server)
          await new Promise<void>((resolve, reject) =>
            server!.close((error) => (error ? reject(error) : resolve())),
          );
      } finally {
        await fixture?.stop();
      }
    }, 30_000);
    it("backfills generic English without enabling legacy tokens or changing grants", async () => {
      const row = (
        await fixture.pool.query(
          `SELECT locale,"pushEnabled" FROM circles_app."devicePushTokens" WHERE "expoPushToken"='ExponentPushToken[legacy-aaaa]' LIMIT 1`,
        )
      ).rows[0];
      expect(row).toEqual({ locale: "en", pushEnabled: false });
      const authority = (
        await fixture.pool.query(
          `SELECT has_column_privilege('circles_app_runtime','circles_app."devicePushTokens"','locale','UPDATE') AS runtime_update, has_table_privilege('anon','circles_app."devicePushTokens"','SELECT') AS anon_read, has_table_privilege('authenticated','circles_app."devicePushTokens"','SELECT') AS api_read LIMIT 1`,
        )
      ).rows[0];
      expect(authority).toEqual({
        runtime_update: true,
        anon_read: false,
        api_read: false,
      });
    });
    it("stores and replaces exact per-device locales under installation proof", async () => {
      await expect(register()).resolves.toEqual({ success: true });
      expect(await stored()).toMatchObject({
        userId: 1,
        locale: "es",
        pushEnabled: true,
        platform: "ios",
      });
      await register("en");
      expect((await stored()).locale).toBe("en");
      await register("es");
    });
    it("rejects locale/account/installation tampering through actual HTTP without changing the row", async () => {
      const before = await stored();
      await expect(
        client(1).push.register.mutate({
          token,
          platform: "ios",
          installationSecret: proof,
          locale: "en-XA" as "en",
        }),
      ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
      await expect(
        client(2).push.register.mutate({
          token,
          platform: "ios",
          installationSecret: proof,
          locale: "en",
          viewerScope: 1,
        }),
      ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
      await expect(
        client(2).push.register.mutate({
          token,
          platform: "ios",
          installationSecret: "3b".repeat(32),
          locale: "en",
        }),
      ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
      expect(await stored()).toEqual(before);
      await expect(
        fixture.pool.query(
          `UPDATE circles_app."devicePushTokens" SET locale='fr' WHERE "expoPushToken"=$1`,
          [token],
        ),
      ).rejects.toThrow("devicePushTokens_locale_check");
    });
    it("formats generic Spanish errors on real HTTP and preserves auth/business codes", async () => {
      await expect(
        client(null, "es").push.unregister.mutate({
          token,
          installationSecret: proof,
        }),
      ).rejects.toMatchObject({
        message: "Inicia sesión (10001)",
        data: { code: "UNAUTHORIZED" },
      });
      await expect(client(1, "es").unexpected.query()).rejects.toMatchObject({
        message: "El servicio no está disponible temporalmente.",
        data: { code: "INTERNAL_SERVER_ERROR", stack: undefined },
      });
      await expect(client(1, "en-XA").unexpected.query()).rejects.toMatchObject(
        { message: "The service is temporarily unavailable." },
      );
      await expect(client(1, "es").business.query()).rejects.toMatchObject({
        message: "EMAIL_INVALID_CREDENTIALS",
        data: { code: "BAD_REQUEST" },
      });
    });
    it("uses the real per-device DB locale but a provider double for privacy-safe outgoing wire copy", async () => {
      const englishToken = "ExponentPushToken[locale-bbbb]";
      await client(1).push.register.mutate({
        token: englishToken,
        platform: "android",
        installationSecret: proof,
        locale: "en",
        viewerScope: 1,
      });
      const wire: Record<string, unknown>[] = [];
      const localFetch = vi.fn(async (_url: string, init: RequestInit) => {
        const messages = JSON.parse(String(init.body));
        wire.push(...messages);
        return {
          ok: true,
          json: async () => ({
            data: messages.map((message: { to: string }) =>
              message.to === englishToken
                ? { status: "error", details: { error: "DeviceNotRegistered" } }
                : { status: "ok" },
            ),
          }),
        };
      });
      vi.stubGlobal("fetch", localFetch);
      try {
        await notifyUserPush(1, {
          title: "PRIVATE NAME",
          body: "PRIVATE MESSAGE",
          data: { kind: "message", conversationId: "123" },
        });
      } finally {
        vi.unstubAllGlobals();
      }
      expect(wire).toEqual([
        {
          to: englishToken,
          sound: "default",
          title: "Circles",
          body: "Open Circles to check for updates.",
        },
        {
          to: token,
          sound: "default",
          title: "Circles",
          body: "Abre Circles para consultar las novedades.",
        },
      ]);
      expect(JSON.stringify(wire)).not.toContain("PRIVATE");
      expect(JSON.stringify(wire)).not.toContain("conversationId");
      expect(
        (
          await fixture.pool.query(
            `SELECT "pushEnabled" FROM circles_app."devicePushTokens" WHERE "expoPushToken"=$1 LIMIT 1`,
            [englishToken],
          )
        ).rows[0].pushEnabled,
      ).toBe(false);
      expect((await stored()).pushEnabled).toBe(true);
    });
  },
);
