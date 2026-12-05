import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  ADULT_AGE,
  ageBandForAge,
  assessDateOfBirth,
  completedYears,
  parseDateOfBirth,
} from "../shared/age";
import {
  getAgeVerifier,
  selfDeclaredAgeVerifier,
  setAgeVerifier,
} from "../server/age-verification";
import { repairCircleGovernance } from "../server/circle-governance";
import { getActivityPostTarget } from "../server/social-posts";
import {
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

const { confirmAge, getAgeStatus } = await import("../server/age-service");
const { socialRouter } = await import("../server/social-router");
const { onboardingRouter } = await import("../server/onboarding-router");
const { liveRouter } = await import("../server/live-router");
const { ageBandSql } = await import("../server/age-space");
const { sql } = await import("drizzle-orm");

async function databaseError(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    const cause = (error as { cause?: { message?: string } }).cause;
    return String(cause?.message ?? (error as Error).message);
  }
  return "no error";
}

/** YYYY-MM-DD for "today minus N years plus D days", computed in UTC like the server. */
function dobYearsAgo(years: number, plusDays = 0, now = new Date()): string {
  const date = new Date(
    Date.UTC(
      now.getUTCFullYear() - years,
      now.getUTCMonth(),
      now.getUTCDate() + plusDays,
    ),
  );
  return date.toISOString().slice(0, 10);
}

describe("age rules (pure)", () => {
  const now = new Date("2026-11-14T10:00:00Z");

  it("parses only real calendar dates", () => {
    expect(parseDateOfBirth("2008-02-29")).toEqual({
      year: 2008,
      month: 2,
      day: 29,
    });
    expect(parseDateOfBirth("2009-02-29")).toBeNull();
    expect(parseDateOfBirth("2009-13-01")).toBeNull();
    expect(parseDateOfBirth("14/11/2008")).toBeNull();
  });

  it("puts 16-17 in Teen Space, 18+ in Adult Space and refuses under-16s", () => {
    expect(assessDateOfBirth("2010-11-14", now)).toEqual({
      kind: "band",
      band: "teen",
      age: 16,
    });
    expect(assessDateOfBirth("2010-11-15", now)).toEqual({
      kind: "under_minimum",
      age: 15,
    });
    expect(assessDateOfBirth("2008-11-15", now)).toEqual({
      kind: "band",
      band: "teen",
      age: 17,
    });
    expect(assessDateOfBirth("2008-11-14", now)).toEqual({
      kind: "band",
      band: "adult",
      age: 18,
    });
    expect(assessDateOfBirth("2015-01-01", now).kind).toBe("under_minimum");
    expect(assessDateOfBirth("2030-01-01", now).kind).toBe("invalid");
    expect(assessDateOfBirth("1890-01-01", now).kind).toBe("invalid");
    expect(ageBandForAge(15)).toBeNull();
    expect(ageBandForAge(ADULT_AGE)).toBe("adult");
  });

  it("moves a 29 February birthday up on 1 March in non-leap years", () => {
    const dob = { year: 2008, month: 2, day: 29 };
    expect(completedYears(dob, { year: 2026, month: 2, day: 28 })).toBe(17);
    expect(completedYears(dob, { year: 2026, month: 3, day: 1 })).toBe(18);
  });

  it("uses a pluggable verifier that defaults to self-declaration", async () => {
    expect(getAgeVerifier().method).toBe("self_declared");
    const previous = setAgeVerifier({
      method: "test_provider",
      async verify() {
        return { status: "pending" };
      },
    });
    expect(getAgeVerifier().method).toBe("test_provider");
    setAgeVerifier(previous);
    expect(getAgeVerifier()).toBe(selfDeclaredAgeVerifier);
    expect(() =>
      setAgeVerifier({
        method: "Bad Method",
        verify: async () => ({ status: "verified" }),
      }),
    ).toThrow();
  });
});

describe("age gate wiring (static)", () => {
  it("routes every social, live, activity, moderation and circle-home procedure through spaceProcedure", () => {
    for (const file of [
      // The social router is split across server/social-router*.ts; every part is checked,
      // including any added later.
      ...readdirSync("server")
        .filter((name) => /^social-router.*\.ts$/.test(name))
        .map((name) => `server/${name}`),
      "server/live-router.ts",
      "server/activity-router.ts",
      "server/moderation-router.ts",
      "server/circle-home-router.ts",
    ]) {
      const source = readFileSync(file, "utf8");
      const code = source
        .split("\n")
        .filter(
          (line) =>
            !/^\s*(\*|\/\/|\/\*)/.test(line) && !line.startsWith("import"),
        )
        .join("\n");
      if (file === "server/social-router-messages.ts") {
        expect(code).toContain("sendMessage: protectedProcedure");
        expect(
          code.replace(
            "sendMessage: protectedProcedure",
            "sendMessage: receiptProcedure",
          ),
        ).not.toMatch(/\bprotectedProcedure\b/);
      } else if (file === "server/social-router-posts.ts") {
        expect(code).toContain("createPost: protectedProcedure");
        expect(code).toContain("comment: protectedProcedure");
        expect(
          code
            .replace(
              "createPost: protectedProcedure",
              "createPost: receiptProcedure",
            )
            .replace(
              "comment: protectedProcedure",
              "comment: receiptProcedure",
            ),
        ).not.toMatch(/\bprotectedProcedure\b/);
      } else if (file === "server/social-router-writes.ts") {
        expect(code).not.toContain(".query(");
        for (const name of [
          "reconcileOperation",
          "publishOperation",
          "commentOperation",
          "sendMessageOperation",
        ])
          expect(code).toContain(`${name}: protectedProcedure`);
        expect(
          code.match(/assertAffinity\(ctx.user.id, input.viewerScope\)/g),
        ).toHaveLength(4);
      } else expect(code, file).not.toMatch(/\bprotectedProcedure\b/);
    }
  });
});

describe.skipIf(!hasSafetyPostgres)(
  "Teen/Adult separation against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const caller = (id: number) =>
      socialRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    const onboarding = (id: number) =>
      onboardingRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    const live = (id: number) =>
      liveRouter.createCaller({
        user: { id } as never,
        req: {} as never,
        res: {} as never,
      });
    // 1,2 teens; 3,4 adults; 5 no age record yet; 6 under-16 attempt.
    const TEEN_A = 1;
    const TEEN_B = 2;
    const ADULT_A = 3;
    const ADULT_B = 4;
    const NO_AGE = 5;
    const CHILD = 6;

    beforeAll(async () => {
      fixture = await startSafetyPostgres();
      seam.db = fixture.db;
    }, 120_000);
    afterAll(async () => {
      seam.db = null;
      await fixture?.stop();
    }, 30_000);
    beforeEach(async () => {
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        `insert into circles_app.users (id,"openId",name) select i,'synthetic-'||i,'Person '||i from generate_series(1,8) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId",name,handle,bio,avatar) select i,'Person '||i,'person'||i,'','' from generate_series(1,8) i`,
      );
      await confirmAge(TEEN_A, dobYearsAgo(16, -30));
      await confirmAge(TEEN_B, dobYearsAgo(17));
      await confirmAge(ADULT_A, dobYearsAgo(30));
      await confirmAge(ADULT_B, dobYearsAgo(18));
    });

    it("derives the same band in SQL as in TypeScript around every birthday boundary", async () => {
      const cases: [string, string | null][] = [
        [dobYearsAgo(18), "adult"],
        [dobYearsAgo(18, 1), "teen"],
        [dobYearsAgo(16), "teen"],
        [dobYearsAgo(16, 1), null],
        [dobYearsAgo(40), "adult"],
      ];
      for (const [dob, expected] of cases) {
        const result = await fixture.db.execute(
          sql`select ${ageBandSql(sql`${dob}::date`)} as band`,
        );
        expect((result.rows[0] as { band: string | null }).band, dob).toBe(
          expected,
        );
        const ts = assessDateOfBirth(dob);
        expect(ts.kind === "band" ? ts.band : null, dob).toBe(expected);
      }
    });

    it("refuses under-16s, remembers the refusal and never stores the child's date of birth", async () => {
      await expect(confirmAge(CHILD, dobYearsAgo(14))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const row = (
        await fixture.pool.query(
          `select * from circles_app."userAgeRecords" where "userId"=$1`,
          [CHILD],
        )
      ).rows[0];
      expect(row.status).toBe("refused_under_minimum");
      expect(row.dateOfBirth).toBeNull();
      await expect(confirmAge(CHILD, dobYearsAgo(20))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(getAgeStatus(CHILD)).resolves.toEqual({ state: "refused" });
      await expect(caller(CHILD).conversationsPage({})).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("lets a date of birth be set once and never edited by the app", async () => {
      await expect(confirmAge(ADULT_A, dobYearsAgo(17))).rejects.toMatchObject({
        code: "CONFLICT",
      });
      expect(
        await databaseError(
          fixture.db.execute(
            sql`update circles_app."userAgeRecords" set "dateOfBirth" = '2010-01-01' where "userId" = ${ADULT_A}`,
          ),
        ),
      ).toMatch(/permission denied/);
      expect(
        await databaseError(
          fixture.db.execute(
            sql`delete from circles_app."userAgeRecords" where "userId" = ${ADULT_A}`,
          ),
        ),
      ).toMatch(/permission denied/);
    });

    it("stops existing accounts without a date of birth before any social access", async () => {
      await expect(caller(NO_AGE).conversationsPage({})).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
      });
      await expect(
        caller(NO_AGE).follow({ userId: ADULT_A }),
      ).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
      });
      await expect(
        caller(NO_AGE).openDirect({ userId: ADULT_A }),
      ).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
      });
      // Phase 1.6: every read is gated too, so someone without a band is stopped, not shown nothing.
      await fixture.pool.query(
        `insert into circles_app.posts ("authorId",text) values (${ADULT_A},'adult global')`,
      );
      await expect(caller(NO_AGE).profilesPage({})).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
      });
      await expect(
        caller(NO_AGE).feedPage({ filter: "for-you" }),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(live(NO_AGE).list()).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
      });
      await expect(onboarding(NO_AGE).ageStatus()).resolves.toEqual({
        state: "required",
      });
      await expect(
        onboarding(NO_AGE).confirmAge({ dateOfBirth: dobYearsAgo(25) }),
      ).resolves.toEqual({ state: "accepted", band: "adult" });
      await expect(caller(NO_AGE).conversationsPage({})).resolves.toBeTruthy();
      expect(
        (await caller(NO_AGE).feedPage({ filter: "for-you" })).items,
      ).toHaveLength(1);
    });

    it("holds pending provider verification back from social access", async () => {
      const previous = setAgeVerifier({
        method: "test_provider",
        async verify() {
          return { status: "pending" };
        },
      });
      try {
        await expect(confirmAge(NO_AGE, dobYearsAgo(30))).resolves.toEqual({
          state: "pending_verification",
        });
        await expect(
          caller(NO_AGE).conversationsPage({}),
        ).rejects.toMatchObject({
          code: "PRECONDITION_FAILED",
        });
      } finally {
        setAgeVerifier(previous);
      }
    });

    it("keeps the people directory, exact profiles and follows inside each space", async () => {
      const teenView = await caller(TEEN_A).profilesPage({});
      expect(teenView.items.map((p) => p.id)).toEqual([TEEN_B]);
      const adultView = (await caller(ADULT_A).profilesPage({})).items;
      // The paged people directory excludes the viewer's own profile; the
      // separation contract under test is that no teen appears in it.
      expect(adultView.map((p) => p.id).sort()).toEqual([ADULT_B]);
      await expect(caller(ADULT_A).profile({ id: TEEN_A })).resolves.toBeNull();
      await expect(caller(TEEN_A).profile({ id: ADULT_A })).resolves.toBeNull();
      await expect(
        caller(ADULT_A).follow({ userId: TEEN_A }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(caller(TEEN_A).follow({ userId: TEEN_B })).resolves.toEqual({
        following: true,
      });
    });

    it("keeps posts, comments and circles inside each space", async () => {
      const teenCircle = await caller(TEEN_A).createCircle({
        name: "Teen art",
        description: "fixture",
        category: "Art",
        privacy: "public",
      });
      const stored = await fixture.pool.query(
        `select space from circles_app.circles where id=$1`,
        [teenCircle.id],
      );
      expect(stored.rows[0].space).toBe("teen");
      await expect(
        caller(ADULT_A).circle({ id: teenCircle.id }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        caller(ADULT_A).joinCircle({ circleId: teenCircle.id }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      expect((await caller(ADULT_A).circlesPage({})).items).toHaveLength(0);
      expect(
        (await caller(TEEN_B).circlesPage({})).items.map((c) => c.id),
      ).toEqual([teenCircle.id]);

      await fixture.pool.query(
        `insert into circles_app.posts (id,"authorId",text) values (100,${TEEN_A},'teen global'),(101,${ADULT_A},'adult global')`,
      );
      const teenFeed = await caller(TEEN_B).feedPage({ filter: "for-you" });
      expect(teenFeed.items.map((p) => p.id)).toEqual([100]);
      const adultFeed = (await caller(ADULT_B).feedPage({ filter: "for-you" }))
        .items;
      expect(adultFeed.map((p) => p.id)).toEqual([101]);
      await expect(
        caller(ADULT_A).likePost({ postId: 100 }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        caller(ADULT_A).comment({ postId: 100, text: "hi" }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        caller(ADULT_A).commentsPage({ postId: 100 }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      // A legacy cross-space comment (from before this change) stays hidden.
      await fixture.pool.query(
        `insert into circles_app.comments ("postId","authorId",text) values (100,${ADULT_A},'legacy'),(100,${TEEN_B},'ok')`,
      );
      const comments = (await caller(TEEN_A).commentsPage({ postId: 100 }))
        .items;
      expect(comments.map((c) => c.author.id)).toEqual([TEEN_B]);
      expect(
        (await caller(TEEN_A).feedPage({ filter: "for-you" })).items[0]
          ?.comments,
      ).toBe(1);
    });

    it("keeps circle member management inside the circle's space and between people who can see each other", async () => {
      const q = (text: string) => fixture.pool.query(text);
      // Legacy cross-space memberships: a teen pending and a teen moderator in an adult circle.
      await q(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy,space) values (300,${ADULT_A},'Adult club','x','Art','private','adult')`,
      );
      await q(
        `insert into circles_app.memberships ("circleId","userId",role) values
          (300,${ADULT_A},'owner'),(300,${TEEN_A},'pending'),(300,${TEEN_B},'moderator'),(300,${ADULT_B},'pending')`,
      );
      const roleOf = async (userId: number) =>
        (
          await q(
            `select role from circles_app.memberships where "circleId"=300 and "userId"=${userId}`,
          )
        ).rows[0]?.role;

      // Owner in band, target out of band.
      await expect(
        caller(ADULT_A).approveMember({ circleId: 300, userId: TEEN_A }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(ADULT_A).setRole({
          circleId: 300,
          userId: TEEN_B,
          role: "member",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(ADULT_A).removeMember({ circleId: 300, userId: TEEN_A }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      // Actor out of band: the teen moderator cannot approve anyone in the adult circle,
      // so no approval activity is ever attributed to them.
      await expect(
        caller(TEEN_B).approveMember({ circleId: 300, userId: ADULT_B }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(TEEN_B).removeMember({ circleId: 300, userId: TEEN_A }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await roleOf(TEEN_A)).toBe("pending");
      expect(await roleOf(TEEN_B)).toBe("moderator");
      expect(await roleOf(ADULT_B)).toBe("pending");
      const activity = await q(
        `select count(*)::int n from circles_app."activityItems" where "actorId"=${TEEN_B}`,
      );
      expect(activity.rows[0].n).toBe(0);

      // A block between owner and target hides the target too.
      await caller(ADULT_B).block({ userId: ADULT_A });
      await expect(
        caller(ADULT_A).approveMember({ circleId: 300, userId: ADULT_B }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await caller(ADULT_B).unblock({ userId: ADULT_A });
      await expect(
        caller(ADULT_A).approveMember({ circleId: 300, userId: ADULT_B }),
      ).resolves.toEqual({ success: true });
      expect(await roleOf(ADULT_B)).toBe("member");
      await expect(
        caller(ADULT_A).setRole({
          circleId: 300,
          userId: ADULT_B,
          role: "moderator",
        }),
      ).resolves.toEqual({ success: true });
      expect(await roleOf(ADULT_B)).toBe("moderator");
    });

    it("refuses cross-space DMs and hides legacy cross-space threads", async () => {
      await expect(
        caller(ADULT_A).openDirect({ userId: TEEN_A }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await fixture.pool.query(`
      insert into circles_app.conversations (id,kind,"directKey") values (50,'direct','${TEEN_A}:${ADULT_A}');
      insert into circles_app."conversationParticipants" ("conversationId","userId") values (50,${TEEN_A}),(50,${ADULT_A});
      insert into circles_app.messages ("conversationId","authorId",text) values (50,${ADULT_A},'legacy');
    `);
      const inbox = await caller(TEEN_A).conversationsPage({});
      expect(inbox.items.map((c) => c.id)).not.toContain(50);
      await expect(
        caller(TEEN_A).messages({ conversationId: 50 }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        caller(ADULT_A).sendMessage({
          conversationId: 50,
          text: "still there?",
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("hides legacy circles until their owner completes the age step, then files them in that space", async () => {
      await fixture.pool.query(
        `insert into circles_app.circles (id,"ownerId",name,description,category,privacy) values (70,${NO_AGE},'Old circle','x','Art','public')`,
      );
      await fixture.pool.query(
        `insert into circles_app.memberships ("circleId","userId",role) values (70,${NO_AGE},'owner')`,
      );
      expect((await caller(ADULT_A).circlesPage({})).items).toHaveLength(0);
      await confirmAge(NO_AGE, dobYearsAgo(40));
      expect(
        (await caller(ADULT_A).circlesPage({})).items.map((c) => c.id),
      ).toEqual([70]);
      expect((await caller(TEEN_A).circlesPage({})).items).toHaveLength(0);
      await expect(
        fixture.pool.query(
          `update circles_app.circles set space='teen' where id=70`,
        ),
      ).rejects.toThrow(/cannot be changed/);
    });

    it("moves a teen to Adult Space on their 18th birthday with no job to run", async () => {
      // Insert as the database owner to simulate records declared a year ago.
      await fixture.pool.query(
        `insert into circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus","declaredAt")
       values (7, $1, 'accepted', 'self_declared', 'self_declared', now() - interval '1 year'),
              (8, $2, 'accepted', 'self_declared', 'self_declared', now() - interval '1 year')`,
        [dobYearsAgo(18), dobYearsAgo(18, 1)],
      );
      await expect(getAgeStatus(7)).resolves.toEqual({
        state: "accepted",
        band: "adult",
      });
      await expect(getAgeStatus(8)).resolves.toEqual({
        state: "accepted",
        band: "teen",
      });
      const adultDirectory = (await caller(ADULT_A).profilesPage({})).items.map(
        (p) => p.id,
      );
      expect(adultDirectory).toContain(7);
      expect(adultDirectory).not.toContain(8);
      const teenDirectory = (await caller(TEEN_A).profilesPage({})).items.map(
        (p) => p.id,
      );
      expect(teenDirectory).toContain(8);
      expect(teenDirectory).not.toContain(7);
    });

    it("hides a global post written before the author's 18th birthday from Adult Space", async () => {
      await fixture.pool.query(
        `insert into circles_app."userAgeRecords" ("userId","dateOfBirth",status,"verificationMethod","verificationStatus")
         values (7, $1, 'accepted', 'self_declared', 'self_declared')`,
        [dobYearsAgo(19)],
      );
      await fixture.pool.query(
        `insert into circles_app.posts (id,"authorId",text,"createdAt")
         values (910, 7, 'written at 17', now() - interval '2 years')`,
      );
      // main removed the unbounded feed reader; feedPage is the one feed read path.
      const adultFeed = await caller(ADULT_A).feedPage({ filter: "for-you" });
      expect(adultFeed.items.map((post) => post.text)).not.toContain(
        "written at 17",
      );
      const ownFeed = await caller(7).feedPage({ filter: "for-you" });
      expect(ownFeed.items.map((post) => post.text)).not.toContain(
        "written at 17",
      );
      await expect(
        caller(ADULT_A).likePost({ postId: 910 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(ADULT_A).commentsPage({ postId: 910 }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(7).comment({ postId: 910, text: "still mine" }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await getActivityPostTarget(ADULT_A, 910, null)).toBeNull();
    });

    it("hands a teen circle to an eligible member when the owner ages out, and the last member cannot leave", async () => {
      const circle = await caller(TEEN_A).createCircle({
        name: "Teen room",
        description: "fixture",
        category: "Art",
        privacy: "public",
      });
      await caller(TEEN_B).joinCircle({ circleId: circle.id });
      await fixture.pool.query(
        `update circles_app."userAgeRecords" set "dateOfBirth" = $1 where "userId" = $2`,
        [dobYearsAgo(30), TEEN_A],
      );
      await expect(
        caller(TEEN_B).leaveCircle({ circleId: circle.id }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await fixture.db.transaction(async (tx) => {
        await repairCircleGovernance(tx as never, circle.id, {
          freezeWrites: true,
        });
      });
      const owner = await fixture.pool.query(
        `select "ownerId" from circles_app.circles where id = $1`,
        [circle.id],
      );
      expect(owner.rows[0]?.ownerId).toBe(TEEN_B);
    });

    it("lists live streams only from hosts in the viewer's space", async () => {
      await fixture.pool.query(`
      insert into circles_app.streams ("hostId",title,status,"lastHeartbeatAt","readyAt")
      values (${TEEN_A},'teen live','live',now(),now()), (${ADULT_A},'adult live','live',now(),now());
    `);
      const teenLive = await live(TEEN_B).list();
      expect(teenLive.map((s) => s.title)).toEqual(["teen live"]);
      const adultLive = await live(ADULT_B).list();
      expect(adultLive.map((s) => s.title)).toEqual(["adult live"]);
    });
  },
);
