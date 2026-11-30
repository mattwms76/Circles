import { randomUUID } from "node:crypto";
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
  hasSafetyPostgres,
  startSafetyPostgres,
} from "./helpers/safety-pg-fixture";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));

// Keep the real age-space predicates and router access gate: permissive test doubles
// would hide the metadata leak even though the story-content query is already scoped.
const { storiesRouter } = await import("../server/stories-router");
const { getStoriesAuthor } = await import("../server/stories-service");

const TEEN = 1;
const ADULT = 2;
const OTHER_ADULT = 3;
const NO_AGE = 4;
const PENDING_AGE = 5;
const REFUSED_AGE = 6;
const MISSING = 999;
const unavailable = {
  code: "NOT_FOUND",
  message: "Story author is unavailable",
};

describe.skipIf(!hasSafetyPostgres)(
  "Stories author metadata privacy against real PostgreSQL",
  () => {
    let fixture: Awaited<ReturnType<typeof startSafetyPostgres>>;
    const author = (viewerId: number, authorId: number) =>
      storiesRouter
        .createCaller({
          user: { id: viewerId } as never,
          req: {} as never,
          res: {} as never,
        })
        .author({ viewerScope: viewerId, authorId });
    const addStory = async (
      authorId: number,
      circleId: number | null = null,
    ) => {
      await fixture.pool.query(
        `insert into circles_stories.stories
          ("authorId", "circleId", "operationId", "payloadHash", text, "mediaType")
         values ($1, $2, $3, $4, 'A private story', 'text')`,
        [authorId, circleId, randomUUID(), "a".repeat(64)],
      );
    };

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
        `insert into circles_app.users (id, "openId", name)
         select i, 'story-author-' || i, '  Account ' || i || '  '
         from generate_series(1, 6) i`,
      );
      await fixture.pool.query(
        `insert into circles_app.profiles ("userId", name, handle, bio, avatar)
         select i, '  Profile ' || i || '  ', 'author-' || i, '', '/avatar-' || i
         from generate_series(1, 6) i`,
      );
      await fixture.pool.query(
        `insert into circles_app."userAgeRecords"
          ("userId", "dateOfBirth", status, "verificationMethod", "verificationStatus")
         values
          ($1, (current_date - interval '17 years')::date, 'accepted', 'self_declared', 'self_declared'),
          ($2, (current_date - interval '30 years')::date, 'accepted', 'self_declared', 'self_declared'),
          ($3, (current_date - interval '25 years')::date, 'accepted', 'test', 'verified'),
          ($4, (current_date - interval '25 years')::date, 'accepted', 'test', 'pending'),
          ($5, null, 'refused_under_minimum', 'self_declared', 'self_declared')`,
        [TEEN, ADULT, OTHER_ADULT, PENDING_AGE, REFUSED_AGE],
      );
    });

    it.each([
      [TEEN, ADULT],
      [ADULT, TEEN],
    ])(
      "hides cross-age author metadata from viewer %i for target %i even with no stories",
      async (viewerId, authorId) => {
        await expect(author(viewerId, authorId)).rejects.toMatchObject(
          unavailable,
        );
        await addStory(authorId);
        await expect(author(viewerId, authorId)).rejects.toMatchObject(
          unavailable,
        );
      },
    );

    it.each([
      [ADULT, OTHER_ADULT],
      [OTHER_ADULT, ADULT],
    ])(
      "hides metadata in both directions when %i blocks %i, including a storyless target",
      async (blockerId, blockedId) => {
        await fixture.pool.query(
          `insert into circles_app."userBlocks" ("blockerId", "blockedId") values ($1, $2)`,
          [blockerId, blockedId],
        );
        await expect(author(ADULT, OTHER_ADULT)).rejects.toMatchObject(
          unavailable,
        );
        await expect(author(OTHER_ADULT, ADULT)).rejects.toMatchObject(
          unavailable,
        );
        await addStory(OTHER_ADULT);
        await expect(author(ADULT, OTHER_ADULT)).rejects.toMatchObject(
          unavailable,
        );
      },
    );

    it("rechecks current blocks on a previously readable author and restores metadata on unblock", async () => {
      expect((await author(ADULT, OTHER_ADULT)).author.id).toBe(OTHER_ADULT);
      await fixture.pool.query(
        `insert into circles_app."userBlocks" ("blockerId", "blockedId") values ($1, $2)`,
        [OTHER_ADULT, ADULT],
      );
      await expect(author(ADULT, OTHER_ADULT)).rejects.toMatchObject(
        unavailable,
      );
      await fixture.pool.query('delete from circles_app."userBlocks"');
      expect((await author(ADULT, OTHER_ADULT)).author.id).toBe(OTHER_ADULT);
    });

    it("hides a suspended author's metadata with and without active stories", async () => {
      await fixture.pool.query(
        `insert into circles_app."accountSuspensions" ("userId", reason) values ($1, 'test')`,
        [OTHER_ADULT],
      );
      await expect(author(ADULT, OTHER_ADULT)).rejects.toMatchObject(
        unavailable,
      );
      await addStory(OTHER_ADULT);
      await expect(author(ADULT, OTHER_ADULT)).rejects.toMatchObject(
        unavailable,
      );
      // Trusted service callers also cannot bypass current viewer suspension visibility.
      await expect(
        getStoriesAuthor(OTHER_ADULT, {
          viewerScope: OTHER_ADULT,
          authorId: ADULT,
        }),
      ).rejects.toMatchObject(unavailable);
    });

    it.each([NO_AGE, PENDING_AGE, REFUSED_AGE, MISSING])(
      "returns the same non-identifying unavailable result for ineligible or missing author %i",
      async (authorId) => {
        await expect(author(ADULT, authorId)).rejects.toMatchObject(
          unavailable,
        );
      },
    );

    it("preserves allowed profile metadata without stories and with stories hidden by circle membership", async () => {
      const metadata = {
        id: OTHER_ADULT,
        name: "Profile 3",
        handle: "author-3",
        avatar: "/avatar-3",
      };
      await expect(author(ADULT, OTHER_ADULT)).resolves.toMatchObject({
        viewerId: ADULT,
        author: metadata,
        items: [],
      });
      await fixture.pool.query(
        `insert into circles_app.circles
          (id, "ownerId", name, description, category, privacy, space)
         values (11, $1, 'Author circle', 'Private', 'Art', 'private', 'adult')`,
        [OTHER_ADULT],
      );
      await addStory(OTHER_ADULT, 11);
      await expect(author(ADULT, OTHER_ADULT)).resolves.toMatchObject({
        author: metadata,
        items: [],
      });
      await addStory(OTHER_ADULT);
      const page = await author(ADULT, OTHER_ADULT);
      expect(page.author).toEqual(metadata);
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        authorId: OTHER_ADULT,
        circleId: null,
      });
    });

    it("preserves self metadata and read-only account-name fallback for an allowed author without a profile", async () => {
      expect((await author(ADULT, ADULT)).author).toEqual({
        id: ADULT,
        name: "Profile 2",
        handle: "author-2",
        avatar: "/avatar-2",
      });
      await fixture.pool.query(
        'delete from circles_app.profiles where "userId" = $1',
        [OTHER_ADULT],
      );
      await expect(author(ADULT, OTHER_ADULT)).resolves.toMatchObject({
        author: {
          id: OTHER_ADULT,
          name: "Account 3",
          handle: "member-3",
          avatar: null,
        },
        items: [],
      });
      expect(
        (
          await fixture.pool.query(
            'select "userId" from circles_app.profiles where "userId" = $1 limit 1',
            [OTHER_ADULT],
          )
        ).rows,
      ).toEqual([]);
    });
  },
);
