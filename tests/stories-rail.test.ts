import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  currentOwnStoryGroup,
  currentStoriesRailGroups,
} from "../lib/feed-ui-helpers";
import {
  STORY_LIFETIME_MS,
  STORY_RAIL_PAGE_SIZE,
  type StoryGroup,
  type StoriesRail,
} from "../shared/stories";

const serverTime = "2026-11-13T09:00:00.000Z";
const nowMs = Date.parse(serverTime);
const group = (
  id: number,
  latestAt = "2026-11-13T08:00:00.000Z",
  hasUnwatched = true,
): StoryGroup => ({
  author: { id, name: `Person ${id}`, handle: `person${id}`, avatar: null },
  count: 2,
  watchedCount: hasUnwatched ? 1 : 2,
  hasUnwatched,
  latestAt,
});
const page = (
  groups = [group(1)],
  viewerId: number | null = 71,
): StoriesRail => ({
  viewerId,
  serverTime,
  ready: true,
  groups,
  nextCursor: null,
});
const project = (
  overrides: Partial<Parameters<typeof currentStoriesRailGroups>[0]> = {},
) =>
  currentStoriesRailGroups({
    pages: [page()],
    viewerId: 71,
    confirmed: true,
    isError: false,
    nowMs,
    dataUpdatedAt: nowMs,
    ...overrides,
  });
const source = readFileSync(
  new URL("../components/stories-rail.tsx", import.meta.url),
  "utf8",
);
const home = readFileSync(
  new URL("../app/(tabs)/index.tsx", import.meta.url),
  "utf8",
);

describe("Stories rail current-account and expiry projection", () => {
  it("uses only real current-viewer groups and preserves watched state", () => {
    const groups = [group(1), group(71, undefined, false)];
    expect(project({ pages: [page(groups)] })).toEqual(groups);
    expect(project({ pages: [page(groups)] })[1].hasUnwatched).toBe(false);
  });
  it("guests see no groups even if a cache has signed-in content", () => {
    expect(project({ viewerId: null })).toEqual([]);
    expect(
      project({ viewerId: null, pages: [page([group(1)], null)] }),
    ).toEqual([]);
  });
  it("hides any old account page, including appended pages", () => {
    expect(project({ pages: [page([group(1)], 72)] })).toEqual([]);
    expect(project({ pages: [page(), page([group(2)], 72)] })).toEqual([]);
  });
  it("fails closed for cached errors, unconfirmed refresh, or absent schema", () => {
    expect(project({ isError: true })).toEqual([]);
    expect(project({ confirmed: false })).toEqual([]);
    expect(project({ pages: [{ ...page(), ready: false }] })).toEqual([]);
    expect(project({ pages: undefined })).toEqual([]);
  });
  it("excludes exact-expiry, expired, empty and invalid-date groups", () => {
    const expiryAtNow = new Date(nowMs - STORY_LIFETIME_MS).toISOString();
    expect(
      project({
        pages: [
          page([
            group(1, expiryAtNow),
            group(2, "2026-11-12T08:59:59.000Z"),
            group(3, "invalid"),
            { ...group(4), count: 0 },
            group(5),
          ]),
        ],
      }).map((item) => item.author.id),
    ).toEqual([5]);
  });
  it("advances the server clock to stop showing idle Stories after 24 hours", () => {
    const nearExpiry = group(
      1,
      new Date(nowMs - STORY_LIFETIME_MS + 1000).toISOString(),
    );
    expect(project({ pages: [page([nearExpiry])] })).toHaveLength(1);
    expect(
      project({ pages: [page([nearExpiry])], nowMs: nowMs + 1000 }),
    ).toEqual([]);
  });
  it("uses the freshest page clock, not an old first-page timestamp after load more", () => {
    const nearExpiry = group(
      1,
      new Date(nowMs - STORY_LIFETIME_MS + 1000).toISOString(),
    );
    const newerPage = {
      ...page([group(2)]),
      serverTime: new Date(nowMs + 2000).toISOString(),
    };
    expect(
      project({
        pages: [page([nearExpiry]), newerPage],
        dataUpdatedAt: nowMs + 2000,
        nowMs: nowMs + 2000,
      }).map((item) => item.author.id),
    ).toEqual([2]);
  });
  it("does not trust invalid clocks or future author activity", () => {
    expect(project({ pages: [{ ...page(), serverTime: "invalid" }] })).toEqual(
      [],
    );
    expect(project({ nowMs: NaN })).toEqual([]);
    expect(project({ dataUpdatedAt: NaN })).toEqual([]);
    expect(
      project({ pages: [page([group(1, new Date(nowMs + 1).toISOString())])] }),
    ).toEqual([]);
  });
  it("deduplicates paginated author groups without fabricated content", () => {
    expect(
      project({
        pages: [page([group(1), group(2)]), page([group(2), group(3)])],
      }).map((item) => item.author.id),
    ).toEqual([1, 2, 3]);
    expect(project({ pages: [page([])] })).toEqual([]);
  });
});

describe("bounded own-author rail entry", () => {
  const page = {
    viewerId: 71,
    serverTime,
    author: { id: 71, name: "You", handle: "you", avatar: null },
    items: [
      {
        id: 8,
        authorId: 71,
        circleId: null,
        text: "today",
        media: null,
        mediaType: "text" as const,
        createdAt: new Date(nowMs - 1000).toISOString(),
        expiresAt: new Date(nowMs + 1000).toISOString(),
        watched: true,
      },
    ],
  };
  const own = (
    overrides: Partial<Parameters<typeof currentOwnStoryGroup>[0]> = {},
  ) =>
    currentOwnStoryGroup({
      page,
      viewerId: 71,
      confirmed: true,
      isError: false,
      nowMs,
      dataUpdatedAt: nowMs,
      ...overrides,
    });
  it("provides a real own-author entry independently of the first paginated rail page", () => {
    expect(own()).toEqual({
      author: page.author,
      count: 1,
      watchedCount: 1,
      hasUnwatched: false,
      latestAt: page.items[0].createdAt,
    });
  });
  it("does not show expired, empty, guest, old-account, error or unconfirmed own content", () => {
    expect(own({ nowMs: nowMs + 1000 })).toBeUndefined();
    expect(own({ page: { ...page, items: [] } })).toBeUndefined();
    expect(own({ viewerId: null })).toBeUndefined();
    expect(own({ viewerId: 72 })).toBeUndefined();
    expect(
      own({ page: { ...page, author: { ...page.author, id: 72 } } }),
    ).toBeUndefined();
    expect(own({ isError: true })).toBeUndefined();
    expect(own({ confirmed: false })).toBeUndefined();
  });
});

describe("Stories rail and Home UI structure", () => {
  it("replaces the suggestions rail and retains Home profile and feed queries that remain in use", () => {
    expect(home).toContain("<StoriesRail");
    expect(home).not.toContain("trpc.social.profilesPage");
    expect(home).not.toContain("getA26MomentsRailState");
    expect(home).toContain("trpc.social.profile.useQuery(ownProfileInput");
    expect(home).toContain("trpc.social.feedPage.useInfiniteQuery");
    expect(home).toContain("trpc.live.list.useQuery");
  });
  it("keys the rail by signed-in account, and gates Add story and author viewer routes", () => {
    expect(home).toContain('authState === "authenticated"');
    expect(home).toContain('key={storyViewerId ?? "guest"}');
    expect(home).toContain(
      'requireAuth(() => router.push("/create?mode=story"))',
    );
    expect(home).toContain(
      "requireAuth(() => router.push(`/stories/${authorId}`))",
    );
    expect(home).toContain("myProfile.isError ? undefined : myProfile.data");
  });
  it("uses bounded network pages, current viewerScope affinity, and cursor-controlled Load more", () => {
    expect(STORY_RAIL_PAGE_SIZE).toBeLessThanOrEqual(50);
    expect(source).toContain("trpc.stories.rail.useInfiniteQuery");
    expect(source).toContain(
      "{ viewerScope: viewerId, limit: STORY_RAIL_PAGE_SIZE }",
    );
    expect(source).toContain("lastPage.viewerId === viewerId");
    expect(source).toContain("lastPage.nextCursor ?? undefined");
    expect(source).toContain("{rail.hasNextPage && (");
    expect(source).toContain("rail.fetchNextPage()");
    expect(source).not.toContain("profilesPage");
  });
  it("keeps Add story separate from the current author entry and guards guest content", () => {
    expect(source).toContain('testID="home-add-story"');
    expect(source).toContain(
      "groups.find((group) => group.author.id === viewerId)",
    );
    expect(source).toContain("[ownGroup, ...groups.filter");
    expect(source).toContain('"Your story"');
    expect(source).toContain('testID="home-stories-guest"');
    expect(source).toContain("enabled: viewerId !== null");
    expect(
      source.indexOf(
        "viewerId === null ? (",
        source.indexOf('testID="home-add-story"'),
      ),
    ).toBeLessThan(source.indexOf("orderedGroups.map"));
  });
  it("uses a coral unread and muted watched outer ring without removing live avatars or overlays", () => {
    expect(source).toContain('"story-ring-unwatched"');
    expect(source).toContain('"story-ring-watched"');
    expect(source).toContain("group.hasUnwatched ? C.coral : C.controlBorder");
    expect(source).toContain("<UserAvatar");
    expect(source).toContain("userId={group.author.id}");
    expect(source).not.toContain("live={false}");
    expect(source).not.toContain("<Avatar");
  });
  it("requires fresh settled reads and hides groups on query errors with retry", () => {
    expect(source).toContain("rail.isFetchedAfterMount");
    expect(source).toContain('refetchOnMount: "always"');
    expect(source).toContain("!rail.isError");
    expect(source).toContain('testID="home-stories-error"');
    expect(source).toContain('testID="home-stories-unavailable"');
    expect(source).toContain('title="Retry Stories"');
    expect(source).toContain("rail.refetch()");
  });
  it("refreshes bounded reads and removes expired idle groups without demo data", () => {
    expect(source).toContain("refetchInterval: foreground ? 30_000 : false");
    expect(source).toContain("clearInterval(timer)");
    expect(source).toContain("currentStoriesRailGroups({");
    expect(source).not.toMatch(/photo\.|mock|demo|fixture/);
  });
});
