import { sql } from "drizzle-orm";
import { CIRCLE_CATEGORY_TRIM_CHARACTERS } from "../shared/circle-categories";
import { normalizedStoredCategorySql } from "../server/circle-category-sql";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { createTRPCProxyClient, httpLink } from "@trpc/client";
import superjson from "superjson";
import {
  startCircleInvitesPostgresFixture,
  hasCircleInvitesPostgres,
} from "./helpers/circle-invites-pg-fixture";
const seam = vi.hoisted(() => ({ db: null as unknown }));
// Test-only database injection; source queries/transactions use the real restricted runtime role.
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const { socialRouter } = await import("../server/social-router");
const { circleInviteTokenHash } =
  await import("../server/social-circle-invites");
const migration = readFileSync(
  "operations/migrations/0065_circles_categories_invites.sql",
  "utf8",
);
const approval =
  "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n";

describe.skipIf(!hasCircleInvitesPostgres)(
  "real loopback HTTP → router → service → restricted PostgreSQL invites",
  () => {
    let fixture: Awaited<ReturnType<typeof startCircleInvitesPostgresFixture>>;
    let server: Server;
    let baseUrl: string;
    const client = (actor: number | null) =>
      createTRPCProxyClient<typeof socialRouter>({
        links: [
          httpLink({
            url: baseUrl,
            transformer: superjson,
            headers: actor === null ? {} : { "x-fixture-actor": String(actor) },
            fetch: (url, options) =>
              fetch(url, { ...options, signal: AbortSignal.timeout(10_000) }),
          }),
        ],
      });
    const owner = () => client(1);
    const issue = (circleId = 400, maxUses = 10) =>
      owner().createInvite.mutate({ circleId, maxUses });
    const role = async (userId: number, circleId = 400) =>
      (
        await fixture.pool.query(
          `select role from circles_app.memberships where "circleId"=$1 and "userId"=$2 limit 1`,
          [circleId, userId],
        )
      ).rows[0]?.role ?? null;
    beforeAll(async () => {
      fixture = await startCircleInvitesPostgresFixture();
      // Actual migration: unknown rows abort atomically, rather than silently choosing a default.
      await fixture.pool
        .query(`insert into circles_app.users(id,"openId",name) values(90,'category-fixture','Fixture');
      insert into circles_app.circles(id,"ownerId",name,description,category,privacy,space) values(90,90,'Legacy','plain','UnknownCategory','public','adult')`);
      await expect(fixture.pool.query(approval + migration)).rejects.toThrow(
        "Unknown circle categories",
      );
      await fixture.pool.query("ROLLBACK");
      expect(
        (
          await fixture.pool.query(
            "select category from circles_app.circles where id=90 limit 1",
          )
        ).rows[0].category,
      ).toBe("UnknownCategory");
      expect(
        (
          await fixture.pool.query(
            `select to_regclass('circles_app."circleInvites"') as relation limit 1`,
          )
        ).rows[0].relation,
      ).toBeNull();
      await fixture.pool.query(
        "update circles_app.circles set category=$1 where id=90",
        ["\u00a0 COFFEE\n"],
      );
      const before = (
        await fixture.pool.query(
          `select "updatedAt" from circles_app.circles where id=90 limit 1`,
        )
      ).rows[0].updatedAt;
      await fixture.pool.query(approval + migration);
      const legacy = (
        await fixture.pool.query(
          `select category,"updatedAt" from circles_app.circles where id=90 limit 1`,
        )
      ).rows[0];
      expect(legacy.category).toBe("Food");
      expect(legacy.updatedAt).toEqual(before);
      seam.db = fixture.db;
      const app = express();
      app.use(
        "/trpc",
        createExpressMiddleware({
          router: socialRouter,
          createContext: ({ req, res }) => {
            // Fixture authentication only: not real durable session issuance, native or provider evidence.
            const actor = req.headers["x-fixture-actor"];
            const id =
              typeof actor === "string" && /^[1-6]$/.test(actor)
                ? Number(actor)
                : null;
            return {
              req,
              res,
              user: id === null ? null : ({ id, isCron: false } as never),
            };
          },
        }),
      );
      server = await new Promise<Server>((resolve) => {
        const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
      });
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing fixture HTTP address");
      baseUrl = `http://127.0.0.1:${address.port}/trpc`;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      try {
        if (server)
          await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
      } finally {
        await fixture?.stop();
      }
    }, 30_000);
    beforeEach(async () => {
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool
        .query(`insert into circles_app.users(id,"openId",name) select i,'invite-synthetic-'||i,'Person '||i from generate_series(1,6) i;
      insert into circles_app.profiles("userId",name,handle,bio,avatar) select i,'Person '||i,'inviteperson'||i,'','' from generate_series(1,6) i;
      insert into circles_app.circles(id,"ownerId",name,description,category,privacy,space,"welcomeMessage",rules) values
      (400,1,'Private club','plain private teaser','Art','private','adult','SECRET HOME','["SECRET RULE"]'),
      (401,1,'Public club','plain public teaser','Food','public','adult','','[]');
      insert into circles_app.memberships("circleId","userId",role) values (400,1,'owner'),(400,3,'moderator'),(400,4,'member'),(401,1,'owner')`);
    });
    it("rejects replacement-actor affinity before owner, invite, membership and media work", async () => {
      const actor = owner();
      for (const request of [
        () => actor.circle.query({ id: 400, viewerScope: 2 }),
        () =>
          actor.membersPage.query({ circleId: 400, limit: 20, viewerScope: 2 }),
        () =>
          actor.updateCircle.mutate({
            circleId: 400,
            name: "Should not change",
            viewerScope: 2,
          }),
        () =>
          actor.transferCircle.mutate({
            circleId: 400,
            userId: 2,
            viewerScope: 2,
          }),
        () => actor.deleteCircle.mutate({ circleId: 400, viewerScope: 2 }),
        () =>
          actor.setMembership.mutate({
            circleId: 400,
            joined: true,
            viewerScope: 2,
          }),
        () => actor.createInvite.mutate({ circleId: 400, viewerScope: 2 }),
        () => actor.invitesPage.query({ circleId: 400, viewerScope: 2 }),
        () =>
          actor.revokeInvite.mutate({
            circleId: 400,
            inviteId: 1,
            viewerScope: 2,
          }),
        () =>
          actor.updateProfile.mutate({
            name: "Owner",
            handle: "owner",
            bio: "",
            viewerScope: 2,
          }),
        () =>
          actor.upload.mutate({
            base64: "aGVsbG8=",
            mimeType: "image/jpeg",
            viewerScope: 2,
          }),
      ])
        await expect(request()).rejects.toMatchObject({
          data: { code: "FORBIDDEN" },
        });
      expect(
        (
          await fixture.pool.query(
            'select "ownerId" from circles_app.circles where id=400 limit 1',
          )
        ).rows[0].ownerId,
      ).toBe(1);
      expect(
        (
          await fixture.pool.query(
            'select count(*)::int as count from circles_app."circleInvites" limit 1',
          )
        ).rows[0].count,
      ).toBe(0);
    });

    it("issues high entropy hash-only tokens and returns no Home/rules/owner/member data in a nonmember preview", async () => {
      const first = await issue();
      const second = await issue();
      expect(first.token).toHaveLength(43);
      expect(first.token).not.toBe(second.token);
      const row = (
        await fixture.pool.query(
          `select "tokenHash","maxUses",uses from circles_app."circleInvites" where id=$1 limit 1`,
          [first.inviteId],
        )
      ).rows[0];
      expect(row).toEqual({
        tokenHash: circleInviteTokenHash(first.token),
        maxUses: 10,
        uses: 0,
      });
      const preview = await client(2).previewInvite.query({
        token: first.token,
        viewerScope: 2,
      });
      expect(preview).toMatchObject({
        status: "ready",
        circle: {
          id: 400,
          description: "plain private teaser",
          privacy: "private",
        },
        action: "request_approval",
      });
      expect(JSON.stringify(preview)).not.toMatch(
        /SECRET|ownerId|welcomeMessage|rules|members|tokenHash|createdBy/,
      );
      expect(
        await client(null).previewInvite.query({ token: first.token }),
      ).toEqual({ status: "authentication_required" });
      expect(
        await client(null).previewInvite.query({ token: "A".repeat(43) }),
      ).toEqual({ status: "authentication_required" });
    });
    it("keeps private acceptance pending and duplicate acceptance consumes exactly once", async () => {
      const invite = await issue(400, 1);
      const accepted = await Promise.all([
        client(2).acceptInvite.mutate({ token: invite.token }),
        client(2).acceptInvite.mutate({ token: invite.token }),
      ]);
      expect(accepted).toEqual([
        { circleId: 400, role: "pending", joined: false, outcome: "pending" },
        { circleId: 400, role: "pending", joined: false, outcome: "pending" },
      ]);
      expect(await role(2)).toBe("pending");
      const usage = await fixture.pool.query(
        `select uses from circles_app."circleInvites" where id=$1 limit 1`,
        [invite.inviteId],
      );
      expect(usage.rows[0].uses).toBe(1);
      await expect(
        client(5).acceptInvite.mutate({ token: invite.token }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    });
    it("public acceptance is ordinary membership, and competing final use admits only one actor", async () => {
      const invite = await issue(401, 1);
      const results = await Promise.allSettled([
        client(2).acceptInvite.mutate({ token: invite.token }),
        client(5).acceptInvite.mutate({ token: invite.token }),
      ]);
      expect(
        results.filter((item) => item.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        [await role(2, 401), await role(5, 401)].filter(
          (value) => value === "member",
        ),
      ).toHaveLength(1);
    });
    it("revocation is manager-only, same-parent, idempotent, and invalid/revoked/expired previews are identical", async () => {
      const invite = await issue();
      await expect(
        client(4).revokeInvite.mutate({
          circleId: 400,
          inviteId: invite.inviteId,
        }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await expect(
        owner().revokeInvite.mutate({
          circleId: 401,
          inviteId: invite.inviteId,
        }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      await owner().revokeInvite.mutate({
        circleId: 400,
        inviteId: invite.inviteId,
      });
      await owner().revokeInvite.mutate({
        circleId: 400,
        inviteId: invite.inviteId,
      });
      expect(
        await client(2).previewInvite.query({ token: invite.token }),
      ).toEqual({ status: "unavailable" });
      expect(
        await client(2).previewInvite.query({ token: "A".repeat(43) }),
      ).toEqual({ status: "unavailable" });
      expect(await client(2).previewInvite.query({ token: "bad" })).toEqual({
        status: "unavailable",
      });
      const expired = await issue();
      await fixture.pool.query(
        `update circles_app."circleInvites" set "createdAt"=now()-interval '2 days',"expiresAt"=now()-interval '1 day' where id=$1`,
        [expired.inviteId],
      );
      expect(
        await client(2).previewInvite.query({ token: expired.token }),
      ).toEqual({ status: "unavailable" });
      await expect(
        client(2).acceptInvite.mutate({ token: expired.token }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    });
    it("does not resurrect a cancelled membership on retry, even after revoke", async () => {
      const invite = await issue();
      await client(2).acceptInvite.mutate({ token: invite.token });
      await client(2).leaveCircle.mutate({ circleId: 400 });
      await owner().revokeInvite.mutate({
        circleId: 400,
        inviteId: invite.inviteId,
      });
      expect(
        await client(2).acceptInvite.mutate({ token: invite.token }),
      ).toEqual({
        circleId: 400,
        role: null,
        joined: false,
        outcome: "no_longer_member",
      });
      expect(await role(2)).toBeNull();
    });
    it("rechecks creator manager authority and blocks, not token possession alone", async () => {
      const invite = await client(3).createInvite.mutate({ circleId: 400 });
      await owner().setRole.mutate({
        circleId: 400,
        userId: 3,
        role: "member",
      });
      expect(
        await client(2).previewInvite.query({ token: invite.token }),
      ).toEqual({ status: "unavailable" });
      await expect(
        client(2).acceptInvite.mutate({ token: invite.token }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      const active = await issue();
      await fixture.pool.query(
        `insert into circles_app."userBlocks"("blockerId","blockedId") values(2,1)`,
      );
      expect(
        await client(2).previewInvite.query({ token: active.token }),
      ).toEqual({ status: "unavailable" });
      await expect(
        client(2).acceptInvite.mutate({ token: active.token }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    });
    it("denies banned/suspended/other-age accounts, preserves pre-age gate and actor affinity", async () => {
      const invite = await issue();
      await fixture.pool.query(
        `insert into circles_app."circleBans"("circleId","userId","bannedBy") values(400,2,1)`,
      );
      expect(
        await client(2).previewInvite.query({ token: invite.token }),
      ).toEqual({ status: "unavailable" });
      await expect(
        client(2).acceptInvite.mutate({ token: invite.token }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      await fixture.pool.query(
        `update circles_app."userAgeRecords" set "dateOfBirth"=(current_date-interval '17 years')::date where "userId"=5`,
      );
      expect(
        await client(5).previewInvite.query({ token: invite.token }),
      ).toEqual({ status: "unavailable" });
      await fixture.pool.query(
        `delete from circles_app."userAgeRecords" where "userId"=6`,
      );
      expect(
        await client(6).previewInvite.query({ token: invite.token }),
      ).toEqual({ status: "age_required" });
      await expect(
        client(6).acceptInvite.mutate({ token: invite.token }),
      ).rejects.toMatchObject({ data: { code: "PRECONDITION_FAILED" } });
      await expect(
        client(4).previewInvite.query({ token: invite.token, viewerScope: 2 }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await expect(
        client(null).acceptInvite.mutate({ token: invite.token }),
      ).rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
    });
    it("retained transfer targets must have current age/block/suspension eligibility before role writes", async () => {
      await fixture.pool.query(
        `update circles_app."userAgeRecords" set "dateOfBirth"=(current_date-interval '17 years')::date where "userId"=4`,
      );
      await expect(
        owner().transferCircle.mutate({ circleId: 400, userId: 4 }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      expect(await role(1)).toBe("owner");
      expect(await role(4)).toBe("member");
      await fixture.pool
        .query(`update circles_app."userAgeRecords" set "dateOfBirth"='1990-01-01' where "userId"=4;
      insert into circles_app."userBlocks"("blockerId","blockedId") values(4,1)`);
      await expect(
        owner().transferCircle.mutate({ circleId: 400, userId: 4 }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      expect(await role(1)).toBe("owner");
      expect(await role(4)).toBe("member");
    });
    it("canonical filters never broaden wildcards; mutations store canonical values", async () => {
      expect(
        (await client(2).circles.query({ category: "coffee" })).map(
          (circle) => circle.id,
        ),
      ).toEqual([401]);
      await expect(
        client(2).circles.query({ category: "%" }),
      ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
      const changed = await owner().updateCircle.mutate({
        circleId: 400,
        category: " photo ",
      });
      expect(changed.category).toBe("Photography");
      expect(
        (
          await fixture.pool.query(
            "select category from circles_app.circles where id=400 limit 1",
          )
        ).rows[0].category,
      ).toBe("Photography");
    });
    it("database constraints and least privilege preserve immutable tokens/bounds and private roles", async () => {
      const invite = await issue();
      const admin = await fixture.pool.connect();
      try {
        await admin.query("SET ROLE circles_app_runtime");
        await expect(
          admin.query(
            `update circles_app."circleInvites" set "tokenHash"=$1 where id=$2`,
            ["a".repeat(64), invite.inviteId],
          ),
        ).rejects.toMatchObject({ code: "42501" });
        await expect(
          admin.query(
            `update circles_app."circleInvites" set uses=101 where id=$1`,
            [invite.inviteId],
          ),
        ).rejects.toMatchObject({ code: "23514" });
        await expect(
          admin.query(
            `delete from circles_app."circleInviteAcceptances" where "inviteId"=$1`,
            [invite.inviteId],
          ),
        ).rejects.toMatchObject({ code: "42501" });
        for (const dbRole of ["anon", "authenticated", "service_role"]) {
          await admin.query(`RESET ROLE; SET ROLE ${dbRole}`);
          await expect(
            admin.query(`select id from circles_app."circleInvites" limit 1`),
          ).rejects.toMatchObject({ code: "42501" });
        }
        await admin.query("RESET ROLE");
      } finally {
        admin.release();
      }
      const rls = await fixture.pool.query(
        `select relname,relrowsecurity,relforcerowsecurity from pg_class where oid in ('circles_app."circleInvites"'::regclass,'circles_app."circleInviteAcceptances"'::regclass) order by relname limit 2`,
      );
      expect(
        rls.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity),
      ).toBe(true);
    });
    it("fails explicitly when invitation schema is absent rather than using memory or privileged fallback", async () => {
      await fixture.pool.query(
        `alter table circles_app."circleInviteAcceptances" rename to "circleInviteAcceptancesAbsent"`,
      );
      try {
        await expect(issue()).rejects.toMatchObject({
          data: { code: "SERVICE_UNAVAILABLE" },
        });
      } finally {
        await fixture.pool.query(
          `alter table circles_app."circleInviteAcceptancesAbsent" rename to "circleInviteAcceptances"`,
        );
      }
    });
    it("bounds active invitation inventory, never returns hashes/tokens, and revoke frees an issue slot", async () => {
      await expect(
        client(4).createInvite.mutate({ circleId: 400 }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      const invites = [];
      for (let index = 0; index < 25; index += 1) invites.push(await issue());
      await expect(issue()).rejects.toMatchObject({
        data: { code: "PRECONDITION_FAILED" },
      });
      const page = await owner().invitesPage.query({ circleId: 400 });
      expect(page.items).toHaveLength(25);
      expect(page.items.map((item) => item.inviteId)).toEqual(
        invites.map((item) => item.inviteId).reverse(),
      );
      expect(JSON.stringify(page)).not.toMatch(/tokenHash|"token"|createdBy/);
      await expect(
        client(2).invitesPage.query({ circleId: 400 }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await owner().revokeInvite.mutate({
        circleId: 400,
        inviteId: invites[0]!.inviteId,
      });
      await issue();
      const bounded = await owner().invitesPage.query({ circleId: 400 });
      expect(bounded.hasMore).toBe(true);
      expect(bounded.items).toHaveLength(25);
      const next = await owner().invitesPage.query({
        circleId: 400,
        cursor: bounded.nextCursor!,
      });
      expect(next.items).toHaveLength(1);
      expect(next.hasMore).toBe(false);
    });
    it("current account and owner suspension deny token preview/acceptance and transfer without state changes", async () => {
      const invite = await issue();
      await fixture.pool.query(
        `insert into circles_app."accountSuspensions"("userId",reason,"suspendedBy") values(2,'synthetic fixture',1),(4,'synthetic fixture',1)`,
      );
      expect(
        await client(2).previewInvite.query({ token: invite.token }),
      ).toEqual({
        status: "unavailable",
      });
      await expect(
        client(2).acceptInvite.mutate({ token: invite.token }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
      await expect(
        owner().transferCircle.mutate({ circleId: 400, userId: 4 }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      expect(await role(1)).toBe("owner");
      expect(await role(4)).toBe("member");
      await fixture.pool.query(
        `insert into circles_app."accountSuspensions"("userId",reason) values(1,'synthetic fixture')`,
      );
      expect(
        await client(5).previewInvite.query({ token: invite.token }),
      ).toEqual({
        status: "unavailable",
      });
      await expect(
        client(5).acceptInvite.mutate({ token: invite.token }),
      ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
      expect(await role(5)).toBeNull();
    });
    it("actual SQL trim uses the shared ECMAScript whitespace set and canonical checks reject newline/astral unknown writes", async () => {
      for (const whitespace of CIRCLE_CATEGORY_TRIM_CHARACTERS) {
        const value = `${whitespace}pHoTo${whitespace}`;
        const result = await fixture.db.execute<{ normalized: string }>(
          sql`select ${normalizedStoredCategorySql(sql`${value}`)} as normalized limit 1`,
        );
        expect(result.rows[0]!.normalized).toBe("photo");
      }
      for (const invalid of [
        "Food\n",
        "Food😀",
        "\u200bFood",
        "%",
        "unknown",
      ]) {
        await expect(
          fixture.pool.query(
            "update circles_app.circles set category=$1 where id=400",
            [invalid],
          ),
        ).rejects.toMatchObject({ code: "23514" });
      }
    });
    it("exact optional column/RLS drift is unavailable, not a success based on table existence", async () => {
      await fixture.pool.query(
        `alter table circles_app."circleInvites" alter column "expiresAt" drop not null`,
      );
      try {
        await expect(issue()).rejects.toMatchObject({
          data: { code: "SERVICE_UNAVAILABLE" },
        });
      } finally {
        await fixture.pool.query(
          `alter table circles_app."circleInvites" alter column "expiresAt" set not null`,
        );
      }
      await fixture.pool.query(
        `alter table circles_app."circleInvites" no force row level security`,
      );
      try {
        await expect(issue()).rejects.toMatchObject({
          data: { code: "SERVICE_UNAVAILABLE" },
        });
      } finally {
        await fixture.pool.query(
          `alter table circles_app."circleInvites" force row level security`,
        );
      }
    });
  },
);
