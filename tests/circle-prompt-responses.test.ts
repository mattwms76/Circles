import { readFileSync } from "node:fs";
import path from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  hasSocialPostgres17,
  startSocialPostgresFixture,
} from "./social-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
let fixture: Awaited<ReturnType<typeof startSocialPostgresFixture>>;

// circlePrompts/promptPosts ship in the prepared-only member-features migration (0017),
// which the fixture does not apply. Provision the exact table shapes the service uses.
const memberFeaturesDdl = readFileSync(
  path.join(
    import.meta.dirname,
    "../operations/migrations/0017_member_features.sql",
  ),
  "utf8",
);
const promptDdl = [
  "CREATE SCHEMA IF NOT EXISTS circles_publish AUTHORIZATION postgres;",
  "GRANT USAGE ON SCHEMA circles_publish TO circles_app_runtime",
  `CREATE TABLE IF NOT EXISTS circles_publish."circlePrompts" (
    "circleId" integer PRIMARY KEY
      REFERENCES circles_app.circles(id) ON DELETE CASCADE,
    body varchar(180) NOT NULL,
    "updatedBy" integer NOT NULL
      REFERENCES circles_app.users(id) ON DELETE RESTRICT,
    "updatedAt" timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    CONSTRAINT circle_prompts_body_check
      CHECK (char_length(btrim(body)) BETWEEN 1 AND 180)
  )`,
  `CREATE TABLE IF NOT EXISTS circles_publish."promptPosts" (
    "postId" integer PRIMARY KEY
      REFERENCES circles_app.posts(id) ON DELETE CASCADE,
    "circleId" integer NOT NULL
      REFERENCES circles_app.circles(id) ON DELETE CASCADE,
    "promptBody" varchar(180) NOT NULL
  )`,
  'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_publish."circlePrompts" TO circles_app_runtime',
  'GRANT SELECT, INSERT ON TABLE circles_publish."promptPosts" TO circles_app_runtime',
].join(";\n");
void memberFeaturesDdl;

describe.skipIf(!hasSocialPostgres17)(
  "circle prompt responses are recorded when members post",
  () => {
    beforeAll(async () => {
      fixture = await startSocialPostgresFixture();
      seam.db = fixture.db;
      //0017 is already installed by the whole approved source fixture.
      void promptDdl;
    }, 60_000);

    afterAll(async () => {
      await fixture?.stop();
    });

    beforeEach(async () => {
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        'truncate circles_publish."promptPosts", circles_publish."circlePrompts" cascade',
      );
      await fixture.pool.query(`
        insert into circles_app.users (id,"openId",name) values (1,'owner-1','Owner'),(2,'member-2','Member');
        insert into circles_app.profiles ("userId",name,handle,bio,avatar) values (1,'Owner','owner1','',''),(2,'Member','member2','','');
        insert into circles_app.circles (id,"ownerId",name,description,category,privacy,image,color,space) values (10,1,'Prompt circle','fixture','design','public','','green','adult');
        insert into circles_app.memberships ("circleId","userId",role) values (10,1,'owner'),(10,2,'member');
      `);
      await fixture.seedAdultAges();
    });

    it("links a member's circle post to the current prompt", async () => {
      const { setCirclePrompt } = await import("../server/social-circles");
      const { createPost } = await import("../server/social-posts");
      const { getCirclePrompt } = await import("../server/social-circles");

      await setCirclePrompt(1, 10, "What are you building this week?");
      await createPost(2, {
        text: "A tiny habit tracker",
        mediaType: "text",
        circleId: 10,
        promptResponse: true,
      });

      const prompt = await getCirclePrompt(2, 10);
      expect(prompt.posts).toHaveLength(1);
      expect(prompt.posts[0].text).toBe("A tiny habit tracker");
    });

    it("does not link posts to a circle whose prompt was cleared", async () => {
      const { setCirclePrompt, getCirclePrompt } =
        await import("../server/social-circles");
      const { createPost } = await import("../server/social-posts");

      await setCirclePrompt(1, 10, "What are you building this week?");
      await setCirclePrompt(1, 10, "");
      await createPost(2, {
        text: "No prompt active",
        mediaType: "text",
        circleId: 10,
        promptResponse: true,
      });

      const prompt = await getCirclePrompt(2, 10);
      expect(prompt.posts).toHaveLength(0);
    });

    it("hides responses from blocked authors and filters removed responses", async () => {
      const { setCirclePrompt, getCirclePrompt } =
        await import("../server/social-circles");
      const { createPost } = await import("../server/social-posts");
      const { softDeleteContent } = await import("../server/content-removal");

      await setCirclePrompt(1, 10, "What are you building this week?");
      await createPost(1, {
        text: "Owner response",
        mediaType: "text",
        circleId: 10,
        promptResponse: true,
      });
      const memberResponse = await createPost(2, {
        text: "Member response",
        mediaType: "text",
        circleId: 10,
        promptResponse: true,
      });
      await fixture.pool.query(
        `insert into circles_app."userBlocks" ("blockerId","blockedId") values (2,1)`,
      );

      const afterBlock = await getCirclePrompt(2, 10);
      expect(afterBlock.posts.map((post) => post.text)).toEqual([
        "Member response",
      ]);

      await softDeleteContent(fixture.db as never, {
        targetType: "post",
        targetId: memberResponse.id,
        removedBy: 1,
        reason: "moderator_removed",
      });
      const afterRemoval = await getCirclePrompt(2, 10);
      expect(afterRemoval.posts).toEqual([]);
    });
  },
);
