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
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge } = await import("../server/age-service");
const { accountRouter } = await import("../server/account-router");
const { safetyRouter } = await import("../server/safety-router");
const { socialRouter } = await import("../server/social-router");
const { resetAccountExportLimiter, EXPORTS_PER_HOUR, exportAccountData } =
  await import("../server/account-service");
const { emailIdentityStore } = await import("../server/_core/email-identity");
const { shellScrubPlan } = await import("../server/account-data-registry");

function dobYearsAgo(years: number): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
}

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("account deletion and export wiring (static)", () => {
  it("mounts the account router for signed-in users only, with an explicit confirmation word", () => {
    expect(readFileSync("server/routers.ts", "utf8")).toContain(
      "account: accountRouter",
    );
    const source = readFileSync("server/account-router.ts", "utf8");
    expect(source).toMatch(/exportData: protectedProcedure/);
    expect(source).toMatch(/delete: protectedProcedure/);
    expect(source).toMatch(/z\.literal\("DELETE"\)/);
    // Receipt capabilities reveal progress only; account export/deletion stay protected.
    expect(source).toMatch(/erasureStatus: publicProcedure/);
    expect(source).toMatch(/retryErasure: publicProcedure/);
    expect(source).toContain(
      "receipt: z.string().regex(AUTH_CAPABILITY_PATTERN)",
    );
  });

  it("offers download and delete from the profile and the age screens, with a confirm and a credential proof", () => {
    const controls = sourceWithDataHooks(
      "components/account-data-controls.tsx",
    );
    expect(controls).toMatch(/account\.exportData/);
    expect(controls).toMatch(/account\.delete/);
    // One confirmation dialog, then a typed proof the server verifies. A second dialog asking
    // for the same click was replaced: it proved nothing a stolen session could not also click.
    expect((controls.match(/confirmAction\(/g) ?? []).length).toBe(1);
    expect(controls).toContain("password: proof");
    expect(sourceWithDataHooks("components/profile-screen.tsx")).toMatch(
      /own && profileEditorScope/,
    );
    expect(sourceWithDataHooks("components/profile-screen.tsx")).toContain(
      "{settingsOpen && (",
    );
    expect(sourceWithDataHooks("components/profile-screen.tsx")).toContain(
      "<AccountDataControls />",
    );
    const gate = sourceWithDataHooks("components/age-gate.tsx");
    expect(gate).toMatch(/accountData \? <AccountDataControls/);
    // The signed-out welcome is its own screen and never offers account data controls.
    expect(gate).toContain("<SignedOutWelcome onSignIn={showLogin} />");
    expect(
      sourceWithDataHooks("components/signed-out-welcome.tsx"),
    ).not.toContain("AccountDataControls");
  });

  it("ships a guarded migration that purges stories and keeps filed reports", () => {
    const sql = readFileSync(
      "operations/migrations/0040_circles_account_deletion.sql",
      "utf8",
    );
    expect(sql).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(sql).toContain("purge_expired_stories");
    expect(sql).toContain("cron.schedule");
    expect(sql).toMatch(/"reporterId" DROP NOT NULL/);
    expect(sql).toMatch(/ON DELETE SET NULL/);
  });
});

describe.skipIf(!hasSafetyPostgres)(
  "Account deletion and data export against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const ctx = (id: number, role: "user" | "admin" = "user") => ({
      user: { id, role, openId: `synthetic-${id}` } as never,
      req: { headers: {}, protocol: "https" } as never,
      res: { clearCookie: () => undefined, cookie: () => undefined } as never,
    });
    const account = (id: number) => accountRouter.createCaller(ctx(id));
    const safety = (id: number, role: "user" | "admin" = "user") =>
      safetyRouter.createCaller(ctx(id, role));
    const social = (id: number) => socialRouter.createCaller(ctx(id));

    const LEAVER = 1;
    const FRIEND = 2;
    const MOD = 3;
    const KID = 4;
    const NO_AGE = 5;
    const ADMIN = 9;
    const q = (text: string, values: unknown[] = []) =>
      fixture.pool.query(text, values);
    const count = async (table: string, where: string) =>
      Number(
        (await q(`select count(*)::int n from ${table} where ${where}`)).rows[0]
          .n,
      );

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      resetAccountExportLimiter();
      await q('truncate circles_app."applicationSessions"');
      await q('truncate circles_app."rateLimitBuckets"');
      await q(
        'truncate circles_app.users, circles_app.streams, circles_app."mediaDeletionJobs" restart identity cascade',
      );
      await q(
        `insert into circles_app.users (id,"openId",name,email) select i,'synthetic-'||i,'Person '||i,'p'||i||'@example.test' from generate_series(1,9) i`,
      );
      await q(`update circles_app.users set role='admin' where id=${ADMIN}`);
      await q(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'about '||i,'' from generate_series(1,9) i`,
      );
      for (const adult of [LEAVER, FRIEND, MOD, ADMIN]) {
        await confirmAge(adult, dobYearsAgo(30));
      }
      await confirmAge(KID, dobYearsAgo(12)).catch(() => undefined);
    }, 60_000);

    async function seedLeaverContent() {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (700,${LEAVER},'leaver post'),(701,${FRIEND},'friend post')`,
      );
      await q(
        `insert into circles_app.comments ("postId","authorId",text) values (701,${LEAVER},'leaver comment on friend'),(700,${FRIEND},'friend comment on leaver')`,
      );
      await q(
        `insert into circles_app.follows ("followerId","followingId") values (${LEAVER},${FRIEND}),(${FRIEND},${LEAVER})`,
      );
      const thread = await social(LEAVER).openDirect({ userId: FRIEND });
      await social(LEAVER).sendMessage({
        conversationId: thread.id,
        text: "leaver dm",
      });
      await social(LEAVER).block({ userId: MOD });
      await q(
        `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes) values (${LEAVER},'social-encrypted/${LEAVER}/${uuid(1)}.jpg.enc','/media/social-encrypted/${LEAVER}/${uuid(1)}.jpg.enc','image/jpeg',100)`,
      );
      await q(
        `insert into circles_stories.stories ("authorId","operationId","payloadHash",text,"mediaType") values (${LEAVER},'${uuid(2)}','${"a".repeat(64)}','my story','text')`,
      );
      await q(
        `insert into circles_app."applicationSessions" ("sessionFingerprint","userOpenId","appId","expiresAt") values ('${"b".repeat(64)}','synthetic-${LEAVER}','app',now()+interval '1 day')`,
      );
      return thread.id;
    }

    it("exports the person's own data and nothing about anyone else's content", async () => {
      await seedLeaverContent();
      const data = await account(LEAVER).exportData();
      expect(data.exportVersion).toBe(2);
      expect(data.pagination.truncated).toEqual({});
      expect(data).not.toHaveProperty("unavailableSections");
      expect(data.account).toMatchObject({
        id: LEAVER,
        email: "p1@example.test",
      });
      expect(data.ageRecord?.dateOfBirth).toBe(dobYearsAgo(30));
      expect(data.posts.map((p: { text: string }) => p.text)).toEqual([
        "leaver post",
      ]);
      expect(data.comments.map((c: { text: string }) => c.text)).toEqual([
        "leaver comment on friend",
      ]);
      expect(data.messagesSent.map((m: { text: string }) => m.text)).toEqual([
        "leaver dm",
      ]);
      expect(data.blockedPeople).toHaveLength(1);
      expect(data.uploads).toHaveLength(1);
      expect(data.stories).toHaveLength(1);
      const json = JSON.stringify(data);
      expect(json).not.toContain("friend post");
      expect(json).not.toContain("friend comment on leaver");
      expect(json).not.toMatch(/"token"/);
    });

    it("pages large sections instead of loading everything, and the pages add up to every row", async () => {
      await seedLeaverContent();
      await q(
        `insert into circles_app.posts ("authorId",text) select ${LEAVER}, 'bulk ' || g from generate_series(1,5) g`,
      );
      const first = await exportAccountData(LEAVER, {}, 2);
      const cursor = first.pagination.truncated.posts;
      expect(first.posts).toHaveLength(2);
      expect(cursor).toEqual(expect.any(Number));
      const seen = [...first.posts.map((p: { id: number }) => p.id)];
      let after: number | null = cursor as number;
      while (after !== null) {
        const page = (await exportAccountData(
          LEAVER,
          { section: "posts", afterId: after },
          2,
        )) as { rows: { id: number }[]; nextAfterId: number | null };
        seen.push(...page.rows.map((r) => r.id));
        after = page.nextAfterId;
      }
      const total = await count("circles_app.posts", `"authorId"=${LEAVER}`);
      expect(total).toBeGreaterThanOrEqual(6);
      expect(new Set(seen).size).toBe(total);
    });

    it("limits how often data can be exported", async () => {
      for (let i = 0; i < EXPORTS_PER_HOUR; i += 1) {
        await account(LEAVER).exportData();
      }
      await expect(account(LEAVER).exportData()).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
      });
      await expect(account(FRIEND).exportData()).resolves.toBeTruthy();
    });

    it("only serves section pages as continuations, so they cannot bypass the full-export limit", async () => {
      await expect(
        account(LEAVER).exportData({ section: "posts" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        exportAccountData(LEAVER, { section: "posts" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        account(LEAVER).exportData({ section: "posts", afterId: 0 }),
      ).resolves.toMatchObject({ section: "posts" });
    });

    it("lets an OAuth-only account delete with confirmEmail despite email auth being configured", async () => {
      // The gap this covers: with email auth configured, every account holding a
      // provider email used to enter the password-only branch. OAuth registration
      // stores an email but never a Supabase password identity, so those people
      // could never satisfy it and never reached the confirm-email fallback -
      // which blocked their right to erasure entirely.
      const oauthOnly = await q(
        `insert into circles_app.users (id,"openId",name,email,"loginMethod")
         values (940,'oauth-only','OAuth Only','oauth.only@example.test','oauth')
         returning id`,
      );
      expect(oauthOnly.rows).toHaveLength(1);

      const saved = {
        enabled: process.env.CIRCLES_EMAIL_AUTH_ENABLED,
        url: process.env.SUPABASE_AUTH_URL,
        key: process.env.SUPABASE_AUTH_PUBLISHABLE_KEY,
      };
      process.env.CIRCLES_EMAIL_AUTH_ENABLED = "true";
      process.env.SUPABASE_AUTH_URL =
        "https://vvclcsqletcxzoaayqzq.supabase.co";
      process.env.SUPABASE_AUTH_PUBLISHABLE_KEY =
        "sb_publishable_abcdefghijklmnop1234";
      const lookup = vi
        .spyOn(emailIdentityStore, "listSubjectsForUser")
        .mockResolvedValue([]);
      try {
        // Reaching the fallback at all is the fix; without a linked provider
        // subject the password branch must not be demanded.
        await expect(
          account(940).delete({
            confirm: "DELETE",
            confirmEmail: "oauth.only@example.test",
          }),
        ).resolves.toMatchObject({ deleted: true });
        expect(await count("circles_app.users", `id=940`)).toBe(0);
      } finally {
        lookup.mockRestore();
        for (const [name, value] of [
          ["CIRCLES_EMAIL_AUTH_ENABLED", saved.enabled],
          ["SUPABASE_AUTH_URL", saved.url],
          ["SUPABASE_AUTH_PUBLISHABLE_KEY", saved.key],
        ] as const) {
          if (value === undefined) delete process.env[name];
          else process.env[name] = value;
        }
      }
    });

    it.each(["unavailable", "unexpected"])(
      "rejects email confirmation without mutating account data when identity lookup is %s",
      async (failure) => {
        vi.stubEnv("CIRCLES_EMAIL_AUTH_ENABLED", "true");
        vi.stubEnv(
          "SUPABASE_AUTH_URL",
          "https://vvclcsqletcxzoaayqzq.supabase.co",
        );
        vi.stubEnv(
          "SUPABASE_AUTH_PUBLISHABLE_KEY",
          "sb_publishable_abcdefghijklmnop1234",
        );
        const { EmailIdentityUnavailableError } =
          await import("../server/_core/email-identity");
        const lookup = vi
          .spyOn(emailIdentityStore, "listSubjectsForUser")
          .mockRejectedValue(
            failure === "unavailable"
              ? new EmailIdentityUnavailableError()
              : new Error("lookup failed"),
          );
        const provider = vi.spyOn(globalThis, "fetch");
        try {
          await expect(
            account(LEAVER).delete({
              confirm: "DELETE",
              confirmEmail: "p1@example.test",
            }),
          ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
          expect(lookup).toHaveBeenCalledWith(LEAVER);
          expect(provider).not.toHaveBeenCalled();
          expect(await count("circles_app.users", "id=1")).toBe(1);
          expect(await count("circles_app.profiles", '\"userId\"=1')).toBe(1);
          expect(await count('circles_app."mediaDeletionJobs"', "true")).toBe(
            0,
          );
        } finally {
          lookup.mockRestore();
          provider.mockRestore();
          vi.unstubAllEnvs();
        }
      },
    );

    it("requires the explicit confirmation word", async () => {
      await expect(
        account(LEAVER).delete({ confirm: "yes" } as never),
      ).rejects.toBeTruthy();
      expect(await count("circles_app.users", `id=${LEAVER}`)).toBe(1);
    });

    it("erases the account and everything hanging off it, and queues stored files for deletion", async () => {
      const threadId = await seedLeaverContent();
      const result = await account(LEAVER).delete({
        confirm: "DELETE",
        confirmEmail: "p1@example.test",
      });
      expect(result).toMatchObject({
        deleted: true,
        retainedAgeRefusal: false,
      });

      for (const [table, where] of [
        ["circles_app.users", `id=${LEAVER}`],
        ["circles_app.profiles", `"userId"=${LEAVER}`],
        ["circles_app.posts", `"authorId"=${LEAVER}`],
        ["circles_app.comments", `"authorId"=${LEAVER}`],
        ["circles_app.messages", `"authorId"=${LEAVER}`],
        [
          "circles_app.follows",
          `"followerId"=${LEAVER} or "followingId"=${LEAVER}`,
        ],
        ['circles_app."userBlocks"', `"blockerId"=${LEAVER}`],
        ['circles_app."userAgeRecords"', `"userId"=${LEAVER}`],
        ['circles_app."socialUploads"', `"userId"=${LEAVER}`],
        ["circles_stories.stories", `"authorId"=${LEAVER}`],
        [
          'circles_app."applicationSessions"',
          `"userOpenId"='synthetic-${LEAVER}'`,
        ],
      ] as const) {
        expect(await count(table, where), `${table} should be empty`).toBe(0);
      }
      // Other people's own content survives; comments on the leaver's post go with the post.
      expect(await count("circles_app.posts", `id=701`)).toBe(1);
      expect(
        await count("circles_app.comments", `text='friend comment on leaver'`),
      ).toBe(0);
      // The two-person thread has no participants left to show it to... only the friend remains.
      expect(await count("circles_app.conversations", `id=${threadId}`)).toBe(
        1,
      );
      const jobs = await q(
        `select "storageKey", reason from circles_app."mediaDeletionJobs"`,
      );
      expect(jobs.rows).toEqual([
        {
          storageKey: `social-encrypted/${LEAVER}/${uuid(1)}.jpg.enc`,
          reason: "account_deleted",
        },
      ]);
      // Later calls as that person cannot see anything; the account is gone.
      await expect(account(LEAVER).exportData()).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });

    it("hands owned circles to the longest-standing moderator, else member, and removes empty ones", async () => {
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (90,${LEAVER},'Has people','x','Art','public','adult'),(91,${LEAVER},'Only me','x','Art','public','adult'),(92,${LEAVER},'Members only','x','Art','public','adult')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role,"createdAt") values
          (90,${LEAVER},'owner',now()-interval '9 days'),(90,${FRIEND},'member',now()-interval '8 days'),(90,${MOD},'moderator',now()-interval '1 day'),
          (91,${LEAVER},'owner',now()),
          (92,${LEAVER},'owner',now()-interval '9 days'),(92,${FRIEND},'member',now()-interval '2 days'),(92,${MOD},'member',now()-interval '5 days')`,
      );
      await q(
        `insert into circles_publish."circlePrompts" ("circleId",body,"updatedBy") values (90,'hello',${LEAVER}),(92,'hi',${LEAVER})`,
      );
      // A prompt the leaver edited in someone else's circle must not block deletion either.
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (93,${FRIEND},'Friends','x','Art','public','adult')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values (93,${FRIEND},'owner'),(93,${LEAVER},'moderator')`,
      );
      await q(
        `insert into circles_publish."circlePrompts" ("circleId",body,"updatedBy") values (93,'prompt',${LEAVER})`,
      );

      const result = await account(LEAVER).delete({
        confirm: "DELETE",
        confirmEmail: "p1@example.test",
      });
      expect(result).toMatchObject({
        circlesTransferred: 2,
        circlesDeleted: 1,
      });
      const owners = await q(
        `select id,"ownerId" from circles_app.circles order by id`,
      );
      expect(owners.rows).toEqual([
        { id: 90, ownerId: MOD },
        { id: 92, ownerId: MOD },
        { id: 93, ownerId: FRIEND },
      ]);
      const roles = await q(
        `select "circleId","userId",role from circles_app.memberships where role='owner' order by "circleId"`,
      );
      expect(roles.rows).toEqual([
        { circleId: 90, userId: MOD, role: "owner" },
        { circleId: 92, userId: MOD, role: "owner" },
        { circleId: 93, userId: FRIEND, role: "owner" },
      ]);
      const prompts = await q(
        `select "circleId","updatedBy" from circles_publish."circlePrompts" order by "circleId"`,
      );
      expect(prompts.rows).toEqual([
        { circleId: 90, updatedBy: MOD },
        { circleId: 92, updatedBy: MOD },
        { circleId: 93, updatedBy: FRIEND },
      ]);
    });

    it("only hands a circle to someone with an accepted age record in its space who is not in a block with the owner", async () => {
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values
          (94,${LEAVER},'No age','x','Art','public','adult'),
          (95,${LEAVER},'Wrong band','x','Art','public','adult'),
          (96,${LEAVER},'Blocked','x','Art','public','adult'),
          (97,${LEAVER},'Eligible','x','Art','public','adult'),
          (98,${LEAVER},'No space','x','Art','public',null)`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values
          (94,${LEAVER},'owner'),(94,${NO_AGE},'moderator'),
          (95,${LEAVER},'owner'),(95,${KID},'moderator'),
          (96,${LEAVER},'owner'),(96,${MOD},'moderator'),
          (97,${LEAVER},'owner'),(97,${FRIEND},'member'),
          (98,${LEAVER},'owner'),(98,${FRIEND},'member')`,
      );
      // KID gets an accepted teen record so the band check (not the status check) is what refuses.
      await q(
        `update circles_app."userAgeRecords" set status='accepted', "verificationStatus"='self_declared', "emailHash"=null, "dateOfBirth"='${dobYearsAgo(16)}' where "userId"=${KID}`,
      );
      await q(
        `insert into circles_app."userBlocks" ("blockerId","blockedId") values (${MOD},${LEAVER})`,
      );
      const result = await account(LEAVER).delete({
        confirm: "DELETE",
        confirmEmail: "p1@example.test",
      });
      expect(result).toMatchObject({
        circlesTransferred: 1,
        circlesDeleted: 4,
      });
      const left = await q(
        `select id,"ownerId" from circles_app.circles where id between 94 and 98 order by id`,
      );
      expect(left.rows).toEqual([{ id: 97, ownerId: FRIEND }]);
    });

    it("refuses to delete while the account is suspended or has an open safety report, then allows it", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (710,${LEAVER},'reported')`,
      );
      await social(FRIEND).report({ postId: 710, reason: "bad" });
      await expect(
        account(LEAVER).delete({
          confirm: "DELETE",
          confirmEmail: "p1@example.test",
        }),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      expect(await count("circles_app.users", `id=${LEAVER}`)).toBe(1);

      const queue = await safety(ADMIN, "admin").adminQueue();
      await safety(ADMIN, "admin").adminResolve({
        reportId: queue.items[0]!.id,
        action: "dismiss",
      });
      await safety(ADMIN, "admin").adminSuspend({
        userId: LEAVER,
        reason: "under review",
      });
      await expect(
        account(LEAVER).delete({
          confirm: "DELETE",
          confirmEmail: "p1@example.test",
        }),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      // They can still download their data while suspended.
      await expect(account(LEAVER).exportData()).resolves.toBeTruthy();

      await safety(ADMIN, "admin").adminUnsuspend({ userId: LEAVER });
      await expect(
        account(LEAVER).delete({
          confirm: "DELETE",
          confirmEmail: "p1@example.test",
        }),
      ).resolves.toMatchObject({
        deleted: true,
      });
    });

    it("keeps an actioned report after a lifted suspension lets its subject delete their account", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (730,${LEAVER},'harmful')`,
      );
      await social(FRIEND).report({ postId: 730, reason: "harmful" });
      const open = await safety(ADMIN, "admin").adminQueue();
      await safety(ADMIN, "admin").adminResolve({
        reportId: open.items[0]!.id,
        action: "suspend",
      });
      await safety(ADMIN, "admin").adminUnsuspend({ userId: LEAVER });
      await expect(
        account(LEAVER).delete({
          confirm: "DELETE",
          confirmEmail: "p1@example.test",
        }),
      ).resolves.toMatchObject({ deleted: true });

      const rows = await q(
        `select "reporterId","subjectUserId",status,reason from circles_app."safetyReports"`,
      );
      expect(rows.rows).toEqual([
        {
          reporterId: FRIEND,
          subjectUserId: null,
          status: "actioned",
          reason: "harmful",
        },
      ]);
      const actioned = await safety(ADMIN, "admin").adminQueue({
        status: "actioned",
      });
      expect(actioned.items).toHaveLength(1);
      expect(actioned.items[0]).toMatchObject({
        subjectUserId: null,
        subjectSuspended: false,
      });
    });

    it("keeps a report someone filed after they delete their account, without their identity", async () => {
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (720,${MOD},'harmful')`,
      );
      await social(FRIEND).report({ postId: 720, reason: "harmful" });
      await account(FRIEND).delete({
        confirm: "DELETE",
        confirmEmail: "p2@example.test",
      });
      const rows = await q(
        `select "reporterId","subjectUserId",status from circles_app."safetyReports"`,
      );
      expect(rows.rows).toEqual([
        { reporterId: null, subjectUserId: MOD, status: "open" },
      ]);
      const queue = await safety(ADMIN, "admin").adminQueue();
      expect(queue.items).toHaveLength(1);
      expect(queue.items[0]?.reporterId).toBeNull();
    });

    it("lets people without a finished age step, and refused under-16s, erase their data", async () => {
      await expect(
        account(NO_AGE).delete({
          confirm: "DELETE",
          confirmEmail: "p5@example.test",
        }),
      ).resolves.toMatchObject({ deleted: true, retainedAgeRefusal: false });
      expect(await count("circles_app.users", `id=${NO_AGE}`)).toBe(0);
    });

    it("scrubs a refused under-16 but keeps the refusal so a new birth date cannot be entered", async () => {
      const record = await q(
        `select status from circles_app."userAgeRecords" where "userId"=${KID}`,
      );
      expect(record.rows[0]?.status).toBe("refused_under_minimum");
      const result = await account(KID).delete({
        confirm: "DELETE",
        confirmEmail: "p4@example.test",
      });
      expect(result).toMatchObject({ deleted: true, retainedAgeRefusal: true });
      const shell = await q(
        `select name,email,"loginMethod" from circles_app.users where id=${KID}`,
      );
      expect(shell.rows).toEqual([
        { name: null, email: null, loginMethod: null },
      ]);
      expect(await count("circles_app.profiles", `"userId"=${KID}`)).toBe(0);
      await expect(confirmAge(KID, dobYearsAgo(30))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("deletes someone who once hosted a live stream, keeping the stream history without them", async () => {
      await q(
        `insert into circles_app.streams (id,"hostId",title,status,"endedAt") values (50,${LEAVER},'old stream','ended',now()),(51,${LEAVER},'on air','live',null)`,
      );
      await q(
        `insert into circles_app."activeHostLeases" ("hostId","streamId") values (${LEAVER},null)`,
      );
      await q(
        `insert into circles_app."liveViewers" ("streamId","userId") values (50,${LEAVER}),(50,${FRIEND})`,
      );
      await q(
        `insert into circles_app."liveChat" ("streamId","userId","userName",text) values (50,${LEAVER},'Leaver','bye'),(50,${FRIEND},'Friend','stay')`,
      );
      await q(
        `insert into circles_app."liveSignals" ("streamId","fromId","toId",kind,payload) values (50,${LEAVER},${FRIEND},'offer','{}')`,
      );
      await q(
        `insert into circles_app."userBlockCutoffs" ("blockerId","blockedId","blockedAt") values (${LEAVER},${FRIEND},now())`,
      );
      await account(LEAVER).delete({
        confirm: "DELETE",
        confirmEmail: "p1@example.test",
      });
      expect(
        await count('circles_app."liveViewers"', `"userId"=${LEAVER}`),
      ).toBe(0);
      expect(await count('circles_app."liveChat"', `"userId"=${LEAVER}`)).toBe(
        0,
      );
      expect(await count('circles_app."liveSignals"', `"streamId"=50`)).toBe(0);
      expect(
        await count('circles_app."userBlockCutoffs"', `"blockerId"=${LEAVER}`),
      ).toBe(0);
      expect(await count("circles_app.users", `id=${LEAVER}`)).toBe(0);
      const stream = await q(
        `select id,"hostId",status from circles_app.streams order by id`,
      );
      expect(stream.rows).toEqual([
        { id: 50, hostId: null, status: "ended" },
        { id: 51, hostId: null, status: "ended" },
      ]);
      expect(
        await count('circles_app."activeHostLeases"', `"hostId"=${LEAVER}`),
      ).toBe(0);
    });

    it("keeps purged story media that something else still uses", async () => {
      const media = (n: number) =>
        `/media/social-encrypted/${FRIEND}/${uuid(n)}.jpg.enc`;
      for (const n of [30, 31, 32, 33, 34]) {
        await q(
          `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes) values (${FRIEND},'social-encrypted/${FRIEND}/${uuid(n)}.jpg.enc','${media(n)}','image/jpeg',10)`,
        );
      }
      // 30: also in a live story. 31: avatar. 32: circle image. 33: stream thumbnail. 34: unused.
      const old = (n: number, op: number) =>
        `(${FRIEND},'${uuid(op)}','${"e".repeat(64)}','old','${media(n)}','photo',now()-interval '9 days',now()-interval '8 days')`;
      await q(
        `insert into circles_stories.stories ("authorId","operationId","payloadHash",text,media,"mediaType","createdAt","expiresAt") values
          ${[30, 31, 32, 33, 34].map((n) => old(n, n + 100)).join(",")},
          (${FRIEND},'${uuid(140)}','${"f".repeat(64)}','live','${media(30)}','photo',now(),now()+interval '1 day')`,
      );
      await q(
        `update circles_app.profiles set avatar='${media(31)}' where "userId"=${FRIEND}`,
      );
      await q(
        `insert into circles_app.circles (name,"ownerId",description,category,image) values ('shared',${FRIEND},'','Lifestyle','${media(32)}')`,
      );
      await q(
        `insert into circles_app.streams ("hostId",title,thumbnail) values (${FRIEND},'s','${media(33)}')`,
      );
      expect(
        (await q(`select circles_stories.purge_expired_stories() n`)).rows[0].n,
      ).toBe(5);
      const jobs = await q(
        `select "storageKey" from circles_app."mediaDeletionJobs"`,
      );
      expect(jobs.rows).toEqual([
        { storageKey: `social-encrypted/${FRIEND}/${uuid(34)}.jpg.enc` },
      ]);
      const uploads = await q(
        `select url from circles_app."socialUploads" order by url`,
      );
      expect(uploads.rows.map((r) => r.url)).toEqual(
        [30, 31, 32, 33].map(media),
      );
    });

    it("scrubs every registry table that refers to a refused under-16, keeping only the shell", async () => {
      // Something about the child in every kind of table the export registry lists.
      await q(
        `insert into circles_app.posts (id,"authorId",text) values (800,${KID},'kid post'),(801,${FRIEND},'friend post')`,
      );
      await q(
        `insert into circles_app.comments ("postId","authorId",text) values (801,${KID},'kid comment')`,
      );
      await q(
        `insert into circles_app.reactions ("postId","userId",type) values (801,${KID},'like')`,
      );
      await q(
        `insert into circles_app.bookmarks ("postId","userId") values (801,${KID})`,
      );
      await q(
        `insert into circles_app.reports ("postId","reporterId",reason) values (801,${KID},'spam')`,
      );
      await q(
        `insert into circles_app.follows ("followerId","followingId") values (${KID},${FRIEND}),(${FRIEND},${KID})`,
      );
      await q(
        `insert into circles_app."userBlocks" ("blockerId","blockedId") values (${KID},${MOD}),(${MOD},${KID})`,
      );
      await q(
        `insert into circles_app."userMutes" ("muterId","mutedId") values (${KID},${MOD}),(${FRIEND},${KID})`,
      );
      await q(
        `insert into circles_app."directMessageRequests" ("senderId","recipientId") values (${KID},${FRIEND}),(${MOD},${KID})`,
      );
      await q(
        `insert into circles_app.conversations (id,kind,"directKey") values (900,'direct','${KID}:${FRIEND}')`,
      );
      await q(
        `insert into circles_app."conversationParticipants" ("conversationId","userId") values (900,${KID}),(900,${FRIEND})`,
      );
      await q(
        `insert into circles_app.messages ("conversationId","authorId",text) values (900,${KID},'hi')`,
      );
      await q(
        `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes) values (${KID},'social-encrypted/${KID}/${uuid(9)}.jpg.enc','/media/social-encrypted/${KID}/${uuid(9)}.jpg.enc','image/jpeg',100)`,
      );
      await q(
        `insert into circles_app."devicePushTokens" ("userId","expoPushToken",platform) values (${KID},'ExponentPushToken[kid_token-1234]','ios')`,
      );
      await q(
        `insert into circles_app."activityItems" ("recipientId","actorId",kind,"sourceId") values (${KID},${FRIEND},'comment_on_your_post',1),(${FRIEND},${KID},'comment_on_your_post',2)`,
      );
      await q(
        `insert into circles_app."activityPreferences" ("recipientId") values (${KID})`,
      );
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy) values (950,${FRIEND},'c','','Lifestyle','public')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values (950,${KID},'member')`,
      );
      await q(
        `insert into circles_app."activityCirclePreferences" ("recipientId","circleId") values (${KID},950)`,
      );
      await q(
        `insert into circles_stories.stories (id,"authorId","operationId","payloadHash",text,"mediaType") overriding system value values (960,${KID},'${uuid(3)}','${"c".repeat(64)}','kid story','text'),(961,${FRIEND},'${uuid(4)}','${"d".repeat(64)}','friend story','text')`,
      );
      await q(
        `insert into circles_stories.story_views ("storyId","viewerId") values (961,${KID})`,
      );
      await q(
        `insert into circles_app.streams (id,"hostId",title,status) values (970,${KID},'kid live','ended'),(971,${FRIEND},'friend live','ended')`,
      );
      await q(
        `insert into circles_app."liveViewers" ("streamId","userId") values (970,${FRIEND}),(971,${KID})`,
      );
      await q(
        `insert into circles_app."liveChat" ("streamId","userId","userName",text) values (971,${KID},'kid','hello'),(970,${FRIEND},'friend','hey')`,
      );
      await q(
        `insert into circles_app."safetyReports" ("reporterId","targetType","targetId","subjectUserId",reason,status) values (${KID},'user',${FRIEND},${FRIEND},'spam','dismissed')`,
      );
      await q(
        `insert into circles_app."moderationCases" (id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount") values (980,950,800,800,${KID},'removed',1)`,
      );
      await q(
        `insert into circles_app."moderationAppeals" ("caseId","authorId",reason) values (980,${KID},'please')`,
      );

      const plan = shellScrubPlan();
      const references = async () => {
        const counts: Record<string, number> = {};
        for (const step of plan) {
          const { schema, name } = getTableConfig(step.table);
          const label = `${schema}.${name}.${step.column.name}`;
          counts[label] = await count(
            `"${schema}"."${name}"`,
            `"${step.column.name}"=${KID}`,
          );
        }
        return counts;
      };
      const before = await references();
      const seeded = Object.keys(before).filter((key) => before[key]! > 0);
      // Every table named in the review finding has a row before deletion.
      for (const table of [
        "circles_stories.stories",
        "circles_stories.story_views",
        "circles_app.reactions",
        "circles_app.bookmarks",
        "circles_app.userBlocks",
        "circles_app.userMutes",
        "circles_app.directMessageRequests",
        "circles_app.activityItems",
        "circles_app.activityPreferences",
        "circles_app.devicePushTokens",
        "circles_app.conversationParticipants",
        "circles_app.liveChat",
        "circles_app.liveViewers",
        "circles_app.reports",
        "circles_app.safetyReports",
        "circles_app.moderationAppeals",
      ]) {
        expect(
          seeded.some((key) => key.startsWith(`${table}.`)),
          table,
        ).toBe(true);
      }

      await expect(
        account(KID).delete({
          confirm: "DELETE",
          confirmEmail: "p4@example.test",
        }),
      ).resolves.toMatchObject({ retainedAgeRefusal: true });

      const after = await references();
      expect(
        Object.fromEntries(Object.entries(after).filter(([, n]) => n > 0)),
      ).toEqual({});
      expect(await count("circles_app.users", `id=${KID}`)).toBe(1);
      expect(
        await count('circles_app."userAgeRecords"', `"userId"=${KID}`),
      ).toBe(1);
      // Other people's content stays.
      expect(await count("circles_app.posts", "id=801")).toBe(1);
      expect(await count("circles_stories.stories", "id=961")).toBe(1);
    });

    it("purges stories seven days after they expire and queues their media, never touching newer ones", async () => {
      const media = (n: number) =>
        `/media/social-encrypted/${FRIEND}/${uuid(n)}.jpg.enc`;
      for (const n of [10, 11]) {
        await q(
          `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes) values (${FRIEND},'social-encrypted/${FRIEND}/${uuid(n)}.jpg.enc','${media(n)}','image/jpeg',10)`,
        );
      }
      // Old: expired 8 days ago. Recent: expired 2 days ago.
      await q(
        `insert into circles_stories.stories ("authorId","operationId","payloadHash",text,media,"mediaType","createdAt","expiresAt") values
          (${FRIEND},'${uuid(20)}','${"c".repeat(64)}','old','${media(10)}','photo',now()-interval '9 days',now()-interval '8 days'),
          (${FRIEND},'${uuid(21)}','${"d".repeat(64)}','recent','${media(11)}','photo',now()-interval '3 days',now()-interval '2 days')`,
      );
      await q(
        `insert into circles_stories.story_views ("storyId","viewerId") select id,${MOD} from circles_stories.stories`,
      );
      const purged = await q(
        `select circles_stories.purge_expired_stories() n`,
      );
      expect(purged.rows[0].n).toBe(1);
      const left = await q(`select text from circles_stories.stories`);
      expect(left.rows).toEqual([{ text: "recent" }]);
      expect(await count("circles_stories.story_views", "true")).toBe(1);
      const jobs = await q(
        `select "storageKey",reason from circles_app."mediaDeletionJobs"`,
      );
      expect(jobs.rows).toEqual([
        {
          storageKey: `social-encrypted/${FRIEND}/${uuid(10)}.jpg.enc`,
          reason: "story_expired",
        },
      ]);
      // Re-running is a no-op.
      expect(
        (await q(`select circles_stories.purge_expired_stories() n`)).rows[0].n,
      ).toBe(0);
      // The application's runtime role cannot call it.
      await expect(
        fixture.db.execute(
          (await import("drizzle-orm"))
            .sql`select circles_stories.purge_expired_stories()`,
        ),
      ).rejects.toBeTruthy();
    });
  },
);
