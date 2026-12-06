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
import {
  drainMediaDeletionJobs,
  drizzleMediaDeletionStore,
} from "../server/media-deletion";
import { deletePost } from "../server/social-posts";
import { managedSocialMediaUrlForKey } from "../shared/media";

// mediaDeletionJobs ships as a prepared-only owner-approved migration (0034). The fixture
// runs unapplied schema, so the regression test provisions the exact table shape itself.
const MEDIA_DELETION_JOBS_DDL = readFileSync(
  path.join(
    import.meta.dirname,
    "../operations/migrations/0034_media_deletion_jobs.sql",
  ),
  "utf8",
);
const MEDIA_DELETION_JOBS_DDL_STATEMENTS = [
  /CREATE TABLE IF NOT EXISTS circles_app\."mediaDeletionJobs" \s?[\s\S]*?\n\);/,
  /CREATE UNIQUE INDEX IF NOT EXISTS "media_deletion_jobs_storage_key_unique"[\s\S]*?\);/,
]
  .map((pattern) => pattern.exec(MEDIA_DELETION_JOBS_DDL)?.[0])
  .concat(
    [
      ...MEDIA_DELETION_JOBS_DDL.matchAll(
        /GRANT [\s\S]*?circles_app_runtime;/g,
      ),
    ].map((match) => match[0]),
  )
  .filter((statement): statement is string => Boolean(statement));
if (MEDIA_DELETION_JOBS_DDL_STATEMENTS.length < 4) {
  throw new Error(
    "Could not extract mediaDeletionJobs fixture DDL from migration 0034",
  );
}

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
let fixture: Awaited<ReturnType<typeof startSocialPostgresFixture>>;

const STORAGE_KEY =
  "social-encrypted/7/1f0a2b3c-4d5e-6f70-8a9b-0c1d2e3f4a5b.jpg.enc";
const MEDIA_URL = managedSocialMediaUrlForKey(STORAGE_KEY);
if (!MEDIA_URL) {
  throw new Error("Test fixture storage key must be a canonical managed key");
}

async function seedSharedUpload(postRows: { id: number; media: string }[]) {
  await fixture.pool.query(
    `insert into circles_app.users (id,"openId",name) values (7,'shared-upload-user','Sharer')`,
  );
  await fixture.pool.query(
    `insert into circles_app.profiles ("userId",name,handle,bio,avatar) values (7,'Sharer','sharer7','','')`,
  );
  await fixture.pool.query(
    `insert into circles_app."socialUploads" ("userId","storageKey",url,"mimeType",bytes,"claimedAt")
     values (7,$1,$2,'image/jpeg',1024,now())`,
    [STORAGE_KEY, MEDIA_URL],
  );
  await fixture.seedAdultAges();
  for (const post of postRows) {
    await fixture.pool.query(
      `insert into circles_app.posts (id,"authorId",text,media,"mediaType") values ($1,7,'post',$2,'photo')`,
      [post.id, post.media],
    );
  }
}

async function deletionJobCount() {
  const rows = await fixture.pool.query(
    `select count(*)::int as total from circles_app."mediaDeletionJobs" where "storageKey" = $1`,
    [STORAGE_KEY],
  );
  return rows.rows[0].total as number;
}

describe.skipIf(!hasSocialPostgres17)(
  "deleting a post preserves media still referenced elsewhere",
  () => {
    beforeAll(async () => {
      fixture = await startSocialPostgresFixture();
      seam.db = fixture.db;
      //0034 is already installed; do not mutate its exact approved grants.
      void MEDIA_DELETION_JOBS_DDL_STATEMENTS;
    }, 60_000);

    afterAll(async () => {
      await fixture?.stop();
    });

    beforeEach(async () => {
      await fixture.pool.query(
        "truncate circles_app.users restart identity cascade",
      );
      await fixture.pool.query(
        'truncate circles_app."mediaDeletionJobs" restart identity',
      );
    });

    it("does not queue physical deletion while another post still references the upload", async () => {
      await seedSharedUpload([
        { id: 9001, media: MEDIA_URL },
        { id: 9002, media: MEDIA_URL },
      ]);

      await deletePost(7, 9001);

      const remaining = await fixture.pool.query(
        `select count(*)::int as total from circles_app.posts where id = 9002 and media = $1`,
        [MEDIA_URL],
      );
      expect(remaining.rows[0].total).toBe(1);
      expect(await deletionJobCount()).toBe(0);
      const upload = await fixture.pool.query(
        `select count(*)::int as total from circles_app."socialUploads" where "storageKey" = $1`,
        [STORAGE_KEY],
      );
      expect(upload.rows[0].total).toBe(1);
    });

    it("queues physical deletion when the deleted post held the last reference", async () => {
      await seedSharedUpload([{ id: 9003, media: MEDIA_URL }]);

      await deletePost(7, 9003);

      expect(await deletionJobCount()).toBe(1);
      const upload = await fixture.pool.query(
        `select count(*)::int as total from circles_app."socialUploads" where "storageKey" = $1`,
        [STORAGE_KEY],
      );
      expect(upload.rows[0].total).toBe(0);
    });

    it("does not queue a referenced object if its upload metadata is already missing", async () => {
      await seedSharedUpload([{ id: 9004, media: MEDIA_URL }]);
      await fixture.pool.query(
        `update circles_app.profiles set avatar = $1 where "userId" = 7`,
        [MEDIA_URL],
      );
      await fixture.pool.query(
        `delete from circles_app."socialUploads" where "storageKey" = $1`,
        [STORAGE_KEY],
      );

      await deletePost(7, 9004);

      expect(await deletionJobCount()).toBe(0);
    });

    it("defers a legacy queued deletion while an upload is reattached", async () => {
      await seedSharedUpload([{ id: 9005, media: MEDIA_URL }]);
      await fixture.pool.query(
        `insert into circles_app."mediaDeletionJobs" ("storageKey",reason) values ($1,'post_deleted')`,
        [STORAGE_KEY],
      );
      const deleteObject = vi.fn(async () => true);

      const result = await drainMediaDeletionJobs({
        store: drizzleMediaDeletionStore(fixture.db as never),
        available: true,
        deleteObject,
      });

      expect(deleteObject).not.toHaveBeenCalled();
      expect(result).toMatchObject({ confirmed: 0, failed: 0, retried: 0 });
      const job = await fixture.pool.query(
        `select status,attempts from circles_app."mediaDeletionJobs" where "storageKey" = $1`,
        [STORAGE_KEY],
      );
      expect(job.rows[0]).toEqual({ status: "pending", attempts: 0 });
    });
  },
);
