import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { SAFETY_FIXTURE_MIGRATIONS } from "./helpers/safety-pg-fixture";
import {
  hasSocialPostgres17,
  startSocialPostgresFixture,
} from "./social-pg-fixture";

// Current API proof uses the whole approved cohort, which includes0058. A separate genuine
// pre0058 cohort proves poster-helper absence, not full compatibility with the current API.
const MIGRATION_0056 = readFileSync(
  path.join(
    import.meta.dirname,
    "../operations/migrations/0058_circles_post_video_posters.sql",
  ),
  "utf8",
);
const APPROVAL =
  "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';\n";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
vi.mock("../server/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/storage")>()),
  storageDelete: vi.fn(async () => undefined),
}));

const { getDb } = await import("../server/db");
const { createPost, deletePost } = await import("../server/social-posts");
const { isAuthorizedSocialMedia } =
  await import("../server/_core/storageProxy");
const {
  attachPostVideoPoster,
  hasPostVideoPosterReference,
  loadPostVideoPoster,
  loadPosterPostReferences,
  postVideoPostersReady,
  resetPostVideoPosterSchemaProbe,
} = await import("../server/post-video-posters");

const AUTHOR = 7;
const MEMBER = 8;
const OUTSIDER = 9;
const uuid = (n: number) =>
  `${n.toString(16).padStart(8, "0")}-4d5e-4f70-8a9b-0c1d2e3f4a5b`;
const key = (n: number, ext: string, owner = AUTHOR) =>
  `social-encrypted/${owner}/${uuid(n)}.${ext}.enc`;
const url = (n: number, ext: string, owner = AUTHOR) =>
  `/media/${key(n, ext, owner)}`;
const VIDEO = url(1, "mp4");
const POSTER = url(2, "jpg");

let fixture: Awaited<ReturnType<typeof startSocialPostgresFixture>>;

async function seed() {
  await fixture.pool.query(
    "truncate circles_app.users restart identity cascade",
  );
  await fixture.pool.query(`
    insert into circles_app.users (id,"openId",name) values
      (${AUTHOR},'poster-author','Author'),(${MEMBER},'poster-member','Member'),(${OUTSIDER},'poster-outsider','Outsider');
    insert into circles_app.profiles ("userId",name,handle,bio,avatar) values
      (${AUTHOR},'Author','author7','',''),(${MEMBER},'Member','member8','',''),(${OUTSIDER},'Outsider','outsider9','','');
    insert into circles_app.circles (id,"ownerId",name,description,category,privacy,image,color,space) values
      (40,${AUTHOR},'Private trail','fixture','design','private','','green','adult');
    insert into circles_app.memberships ("circleId","userId",role) values
      (40,${AUTHOR},'owner'),(40,${MEMBER},'member');
  `);
  await fixture.seedAdultAges();
}

async function upload(
  n: number,
  ext: string,
  mimeType: string,
  bytes: number,
  owner = AUTHOR,
) {
  await fixture.pool.query(
    `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes) values ($1,$2,$3,$4,$5)`,
    [owner, key(n, ext, owner), url(n, ext, owner), mimeType, bytes],
  );
}

async function claimed(n: number, ext: string, owner = AUTHOR) {
  const rows = await fixture.pool.query(
    `select "claimedAt" is not null as claimed from circles_app."socialUploads" where "storageKey" = $1`,
    [key(n, ext, owner)],
  );
  return rows.rows[0]?.claimed as boolean | undefined;
}

describe("0058 migration source", () => {
  it("is owner-gated, RLS-forced, deny-by-default for API roles and in the safety fixture", () => {
    expect(MIGRATION_0056).toContain("PREPARED ONLY");
    expect(MIGRATION_0056).toMatch(
      /session_user <> 'postgres' OR current_user <> 'postgres'[\s\S]*DBPOLICY_OWNER_APPROVED_V1/,
    );
    expect(MIGRATION_0056).toContain("FORCE ROW LEVEL SECURITY");
    expect(MIGRATION_0056).toContain(
      "AS RESTRICTIVE\n  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)",
    );
    expect(MIGRATION_0056).toContain(
      'REVOKE ALL ON TABLE circles_app."postVideoPosters" FROM PUBLIC, anon, authenticated, service_role',
    );
    expect(MIGRATION_0056).toContain(
      "CHECK (\"poster\" LIKE '/media/social-encrypted/%')",
    );
    expect(SAFETY_FIXTURE_MIGRATIONS).toContain(
      "operations/migrations/0058_circles_post_video_posters.sql",
    );
  });
});

describe.skipIf(!hasSocialPostgres17)("video posters with 0058 applied", () => {
  beforeAll(async () => {
    fixture = await startSocialPostgresFixture();
    seam.db = fixture.db;
    // A new saved-postgres session has no inherited approval; the real guard still runs.
    await expect(fixture.ownerQuery(MIGRATION_0056)).rejects.toThrow(
      /owner approval/,
    );
    await fixture.ownerQuery(APPROVAL + MIGRATION_0056);
    resetPostVideoPosterSchemaProbe();
  }, 60_000);

  afterAll(async () => {
    resetPostVideoPosterSchemaProbe();
    await fixture?.stop();
  });

  beforeEach(async () => {
    await seed();
    await fixture.pool.query(
      'truncate circles_app."mediaDeletionJobs" restart identity',
    );
  });

  it("creates the table with forced RLS and both policies", async () => {
    const table = await fixture.pool.query(
      `select relrowsecurity, relforcerowsecurity from pg_class where oid = 'circles_app."postVideoPosters"'::regclass`,
    );
    expect(table.rows[0]).toEqual({
      relrowsecurity: true,
      relforcerowsecurity: true,
    });
    const policies = await fixture.pool.query(
      `select policyname, permissive from pg_policies where schemaname = 'circles_app' and tablename = 'postVideoPosters' order by policyname`,
    );
    expect(policies.rows).toEqual([
      {
        policyname: "circles_app_deny_anon_authenticated",
        permissive: "RESTRICTIVE",
      },
      {
        policyname: "runtime_post_video_posters_policy",
        permissive: "PERMISSIVE",
      },
    ]);
  });

  it("links and claims a poster, returns it on the post and authorizes it like the video", async () => {
    await upload(1, "mp4", "video/mp4", 4_000_000);
    await upload(2, "jpg", "image/jpeg", 40_000);
    const post = await createPost(AUTHOR, {
      text: "Trail",
      media: VIDEO,
      mediaType: "video",
      circleId: 40,
      mediaPoster: POSTER,
    });
    expect(post.mediaPoster).toBe(POSTER);
    expect(await claimed(1, "mp4")).toBe(true);
    expect(await claimed(2, "jpg")).toBe(true);
    const linked = await fixture.pool.query(
      `select "postId", poster from circles_app."postVideoPosters"`,
    );
    expect(linked.rows).toEqual([{ postId: post.id, poster: POSTER }]);

    const allowed = async (viewer: number) =>
      (await isAuthorizedSocialMedia(
        fixture.db as never,
        key(2, "jpg"),
        viewer,
      )) !== null;
    expect(await allowed(MEMBER)).toBe(true);
    expect(await allowed(OUTSIDER)).toBe(false);

    await fixture.pool.query(
      `insert into circles_app."contentTakedowns" ("targetType","targetId",reason) values ('post',$1,'synthetic')`,
      [post.id],
    );
    expect(await allowed(MEMBER)).toBe(false);
  });

  it("rejects posters on photo posts, foreign, video, oversized or self-referencing uploads", async () => {
    await upload(1, "mp4", "video/mp4", 4_000_000);
    await upload(2, "jpg", "image/jpeg", 2 * 1024 * 1024);
    await upload(3, "mp4", "video/mp4", 40_000);
    await upload(4, "jpg", "image/jpeg", 40_000, OUTSIDER);
    await upload(5, "jpg", "image/jpeg", 40_000);
    const video = { text: "", media: VIDEO, mediaType: "video" as const };
    await expect(
      createPost(AUTHOR, { ...video, mediaPoster: POSTER }),
    ).rejects.toThrow(/1 MB or smaller/);
    await expect(
      createPost(AUTHOR, { ...video, mediaPoster: url(3, "mp4") }),
    ).rejects.toThrow(/JPEG, PNG, or WEBP/);
    await expect(
      createPost(AUTHOR, { ...video, mediaPoster: url(4, "jpg", OUTSIDER) }),
    ).rejects.toThrow();
    await expect(
      createPost(AUTHOR, { ...video, mediaPoster: VIDEO }),
    ).rejects.toThrow(/separate image upload/);
    await expect(
      createPost(AUTHOR, {
        text: "",
        media: url(5, "jpg"),
        mediaType: "photo",
        mediaPoster: POSTER,
      }),
    ).rejects.toThrow(/Only video posts/);
    expect(await claimed(1, "mp4")).toBe(false);
    expect(await claimed(5, "jpg")).toBe(false);
    const rows = await fixture.pool.query(
      `select count(*)::int as total from circles_app.posts`,
    );
    expect(rows.rows[0].total).toBe(0);
  });

  it("keeps a video post's poster when an expired story shared the same upload", async () => {
    await upload(1, "mp4", "video/mp4", 4_000_000);
    await upload(2, "jpg", "image/jpeg", 40_000);
    await createPost(AUTHOR, {
      text: "Shared poster",
      media: VIDEO,
      mediaType: "video",
      mediaPoster: POSTER,
    });
    // Current full source already installs0040 and its later0058/0059/0060 successors.
    // Do not overwrite preserved current function bodies with an older installer replay.
    await fixture.pool.query(
      `insert into circles_stories.stories ("authorId","operationId","payloadHash",text,media,"mediaType","createdAt","expiresAt")
       values ($1,$2,$3,'expired story',$4,'photo',now() - interval '9 days',now() - interval '8 days')`,
      [AUTHOR, uuid(99), "a".repeat(64), POSTER],
    );
    const purged = await fixture.pool.query(
      `select circles_stories.purge_expired_stories() as n`,
    );
    expect(purged.rows[0].n).toBe(1);
    expect(await claimed(2, "jpg")).toBe(true);
    const jobs = await fixture.pool.query(
      `select count(*)::int as total from circles_app."mediaDeletionJobs" where "storageKey" = $1`,
      [key(2, "jpg")],
    );
    expect(jobs.rows[0].total).toBe(0);
  });

  it("releases the poster with the video when the post is deleted", async () => {
    await upload(1, "mp4", "video/mp4", 4_000_000);
    await upload(2, "jpg", "image/jpeg", 40_000);
    const post = await createPost(AUTHOR, {
      text: "",
      media: VIDEO,
      mediaType: "video",
      mediaPoster: POSTER,
    });
    await deletePost(AUTHOR, post.id);
    const jobs = await fixture.pool.query(
      `select "storageKey" from circles_app."mediaDeletionJobs" order by "storageKey"`,
    );
    expect(jobs.rows.map((row) => row.storageKey).sort()).toEqual(
      [key(1, "mp4"), key(2, "jpg")].sort(),
    );
    const links = await fixture.pool.query(
      `select count(*)::int as total from circles_app."postVideoPosters"`,
    );
    expect(links.rows[0].total).toBe(0);
  });
});

describe.skipIf(!hasSocialPostgres17)(
  "video posters before 0058 is applied",
  () => {
    beforeAll(async () => {
      // Genuine immutable prefix; no0058 table, product fields or new readiness markers.
      // Current API compatibility is not certified by this legacy cohort.
      fixture = await startSocialPostgresFixture("source-b22-before-0058");
      seam.db = fixture.db;
      resetPostVideoPosterSchemaProbe();
    }, 60_000);

    afterAll(async () => {
      resetPostVideoPosterSchemaProbe();
      await fixture?.stop();
    });

    beforeEach(seed);

    it("keeps genuine absent-table poster helpers read-only and leaves uploads reclaimable", async () => {
      await upload(1, "mp4", "video/mp4", 4_000_000);
      await upload(2, "jpg", "image/jpeg", 40_000);
      const columns = await fixture.pool.query(`
        SELECT count(*)::integer AS product_fields FROM information_schema.columns
        WHERE table_schema='circles_app' AND
          ((table_name='users' AND column_name='operatorVerified') OR
           (table_name='circles' AND column_name='paused')) LIMIT 1
      `);
      expect(columns.rows).toEqual([{ product_fields: 0 }]);
      const db = await getDb();
      if (!db) throw new Error("Owned fixture database acquisition failed");
      expect(db).toBe(fixture.db);
      expect(await postVideoPostersReady(db)).toBe(false);
      expect(await loadPostVideoPoster(db, 1)).toBeNull();
      expect(await loadPosterPostReferences(db, POSTER)).toEqual([]);
      await db.transaction(async (tx) => {
        await tx.execute(sql`
          SELECT id FROM circles_app."socialUploads" WHERE url=${POSTER} LIMIT 1 FOR UPDATE
        `);
        expect(await attachPostVideoPoster(tx, 1, POSTER)).toBe(false);
        expect(await hasPostVideoPosterReference(tx, POSTER)).toBe(false);
        const healthy = await tx.execute(sql`SELECT 1 AS healthy LIMIT 1`);
        expect(healthy.rows).toEqual([{ healthy: 1 }]);
      });
      expect(await claimed(1, "mp4")).toBe(false);
      expect(await claimed(2, "jpg")).toBe(false);
      const posts = await fixture.pool.query(
        "SELECT count(*)::integer AS total FROM circles_app.posts LIMIT 1",
      );
      expect(posts.rows).toEqual([{ total: 0 }]);
    });

    it("refuses the current API's required badge-column absence without publishing or claiming uploads", async () => {
      await upload(1, "mp4", "video/mp4", 4_000_000);
      await upload(2, "jpg", "image/jpeg", 40_000);
      await expect(
        createPost(AUTHOR, {
          text: "",
          media: VIDEO,
          mediaType: "video",
          mediaPoster: POSTER,
        }),
      ).rejects.toMatchObject({ cause: { code: "42703" } });
      expect(await claimed(1, "mp4")).toBe(false);
      expect(await claimed(2, "jpg")).toBe(false);
      const posts = await fixture.pool.query(
        "SELECT count(*)::integer AS total FROM circles_app.posts LIMIT 1",
      );
      expect(posts.rows).toEqual([{ total: 0 }]);
    });
  },
);
