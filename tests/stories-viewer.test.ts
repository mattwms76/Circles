import { describe, expect, it } from "vitest";
import {
  activeStoryItems,
  createStoryClock,
  createStoryDisplayLedger,
  currentStoriesAuthors,
  currentStoriesPage,
  currentStoryWrite,
  initialStoryId,
  navigateStory,
  observeStoryDisplay,
  storyPlaybackDuration,
  storyServerNow,
  storySwipeDirection,
  storyViewerIdentity,
  survivingStoryId,
} from "../lib/stories-viewer";
import type {
  StoriesAuthorPage,
  StoriesRail,
  StoryItem,
} from "../shared/stories";

const time = Date.parse("2026-11-13T10:00:00.000Z");
function item(id: number, watched = false, expires = time + 60_000): StoryItem {
  return {
    id,
    authorId: 8,
    circleId: null,
    text: "A test-only story",
    media: null,
    mediaType: "text",
    createdAt: new Date(time - 1_000).toISOString(),
    expiresAt: new Date(expires).toISOString(),
    watched,
  };
}
const items = [item(1, true), item(2), item(3)];
const page: StoriesAuthorPage = {
  viewerId: 7,
  serverTime: new Date(time).toISOString(),
  author: { id: 8, name: "Test author", handle: "test", avatar: null },
  items,
};
function rail(
  viewerId: number | null,
  ids: number[],
  ready = true,
): StoriesRail {
  return {
    viewerId,
    serverTime: page.serverTime,
    ready,
    nextCursor: null,
    groups: ids.map((id) => ({
      author: { id, name: "Test author", handle: "test", avatar: null },
      count: 1,
      watchedCount: 0,
      hasUnwatched: true,
      latestAt: page.serverTime,
    })),
  };
}
function observe(
  ledger: ReturnType<typeof createStoryDisplayLedger>,
  elapsed: number,
  eligible: boolean,
  expires = time + 60_000,
) {
  return observeStoryDisplay(ledger, {
    monotonicMs: elapsed,
    serverMs: time + elapsed,
    expiresAt: new Date(expires).toISOString(),
    eligible,
  });
}

describe("stories viewer server clock and account/resource affinity", () => {
  it("estimates server time from monotonic elapsed time rather than the device wall clock", () => {
    const clock = createStoryClock(page.serverTime, 100, 20);
    expect(storyServerNow(clock, 1_100)).toBe(time + 1_020);
    expect(storyServerNow(clock, 90)).toBe(time + 20);
    expect(createStoryClock("invalid", 0)).toBeNull();
    expect(Number.isNaN(storyServerNow(null, 10))).toBe(true);
  });
  it("rejects unrefreshed cached content, account mismatch, author mismatch, foreign items and invalid server dates", () => {
    expect(currentStoriesPage(page, 7, 8, true)).toBe(page);
    expect(currentStoriesPage(page, 7, 8, false)).toBeNull();
    expect(currentStoriesPage(page, 9, 8, true)).toBeNull();
    expect(currentStoriesPage(page, 7, 9, true)).toBeNull();
    expect(
      currentStoriesPage(
        { ...page, items: [{ ...items[0], authorId: 9 }] },
        7,
        8,
        true,
      ),
    ).toBeNull();
    expect(
      currentStoriesPage({ ...page, serverTime: "invalid" }, 7, 8, true),
    ).toBeNull();
    expect(storyViewerIdentity(7, 8)).not.toBe(storyViewerIdentity(9, 8));
    expect(storyViewerIdentity(7, 8)).not.toBe(storyViewerIdentity(7, 9));
  });
  it("never adopts another account's rail continuation", () => {
    expect(
      currentStoriesAuthors([rail(7, [8, 9]), rail(7, [9, 10])], 7),
    ).toEqual([8, 9, 10]);
    expect(currentStoriesAuthors([rail(7, [8]), rail(9, [10])], 7)).toEqual([]);
    expect(currentStoriesAuthors([rail(null, [8])], 7)).toEqual([]);
    expect(currentStoriesAuthors([rail(7, [8], false)], 7)).toEqual([]);
  });
  it("accepts only the matching durable write acknowledgement", () => {
    const result = { viewerId: 7, storyId: 2, success: true as const };
    expect(currentStoryWrite(result, 7, 2)).toBe(true);
    expect(currentStoryWrite(result, 9, 2)).toBe(false);
    expect(currentStoryWrite(result, 7, 3)).toBe(false);
  });
});

describe("stories viewer active-story selection and navigation", () => {
  it("filters at the server's exact expiry boundary and rejects malformed expiry", () => {
    expect(
      activeStoryItems(
        [
          item(1, false, time),
          item(2, false, time + 1),
          { ...item(3), expiresAt: "invalid" },
        ],
        time,
      ).map((story) => story.id),
    ).toEqual([2]);
    expect(activeStoryItems(items, Number.NaN)).toEqual([]);
  });
  it("starts first unwatched except an active chosen own published story", () => {
    expect(initialStoryId(items, 7, 8, 3)).toBe(2);
    expect(initialStoryId(items, 8, 8, 3)).toBe(3);
    expect(initialStoryId(items, 8, 8, 99)).toBe(2);
    expect(
      initialStoryId(
        items.map((story) => ({ ...story, watched: true })),
        7,
        8,
      ),
    ).toBe(1);
    expect(initialStoryId([], 7, 8)).toBeNull();
    expect(
      initialStoryId(
        activeStoryItems([item(1, false, time), item(2)], time),
        8,
        8,
        1,
      ),
    ).toBe(2);
  });
  it("advances after the selected story expires instead of rewinding surviving stories", () => {
    expect(survivingStoryId(items, [items[0], items[2]], 2)).toBe(3);
    expect(survivingStoryId(items, [items[0]], 3)).toBe(1);
    expect(survivingStoryId(items, [], 2)).toBeNull();
  });
  it("navigates story taps across author boundaries and keeps author swipes explicit", () => {
    expect(navigateStory(items, 2, [6, 8, 10], 8, -1)).toEqual({
      kind: "story",
      storyId: 1,
    });
    expect(navigateStory(items, 2, [6, 8, 10], 8, 1)).toEqual({
      kind: "story",
      storyId: 3,
    });
    expect(navigateStory(items, 3, [6, 8, 10], 8, 1)).toEqual({
      kind: "author",
      authorId: 10,
    });
    expect(navigateStory(items, 1, [6, 8, 10], 8, -1)).toEqual({
      kind: "author",
      authorId: 6,
    });
    expect(navigateStory(items, 2, [6, 8, 10], 8, 1, true)).toEqual({
      kind: "author",
      authorId: 10,
    });
    expect(navigateStory(items, 3, [8], 8, 1)).toEqual({ kind: "end" });
    expect(navigateStory(items, 3, [9], 8, 1)).toEqual({ kind: "end" });
  });
  it("does not interpret vertical caption/text scrolling or slight movement as author swipes", () => {
    expect(storySwipeDirection(-80, 5)).toBe(1);
    expect(storySwipeDirection(80, 5)).toBe(-1);
    expect(storySwipeDirection(54, 0)).toBeNull();
    expect(storySwipeDirection(80, 100)).toBeNull();
  });
  it("bounds video progress to the real duration or maximum and keeps still duration separate", () => {
    expect(storyPlaybackDuration("text", 1)).toBe(5_000);
    expect(storyPlaybackDuration("photo")).toBe(5_000);
    expect(storyPlaybackDuration("video", 1.25)).toBe(1_250);
    expect(storyPlaybackDuration("video", 100)).toBe(30_000);
    expect(storyPlaybackDuration("video", Number.NaN)).toBe(30_000);
  });
});

describe("stories viewer actual loaded/displayed-time qualification", () => {
  it("does not count loading, prefetch, background, blur or paused observations", () => {
    let ledger = createStoryDisplayLedger(0, time);
    for (const elapsed of [750, 5_000, 10_000])
      ledger = observe(ledger, elapsed, false);
    expect(ledger.visibleMs).toBe(0);
    expect(ledger.qualified).toBe(false);
  });
  it("requires 750ms after ready and actually laid out, not since mount", () => {
    let ledger = createStoryDisplayLedger(0, time);
    ledger = observe(ledger, 5_000, true);
    ledger = observe(ledger, 5_749, true);
    expect(ledger.qualified).toBe(false);
    ledger = observe(ledger, 5_750, true);
    expect(ledger.qualified).toBe(true);
    expect(ledger.visibleMs).toBe(750);
  });
  it("accounts only foreground intervals across hold/pause/resume boundaries", () => {
    let ledger = observe(createStoryDisplayLedger(0, time), 0, true);
    ledger = observe(ledger, 400, false);
    expect(ledger.visibleMs).toBe(400);
    ledger = observe(ledger, 10_000, false);
    expect(ledger.visibleMs).toBe(400);
    ledger = observe(ledger, 10_000, true);
    ledger = observe(ledger, 10_349, true);
    expect(ledger.qualified).toBe(false);
    ledger = observe(ledger, 10_350, false);
    expect(ledger.visibleMs).toBe(750);
    expect(ledger.qualified).toBe(true);
    ledger = observe(ledger, 20_000, false);
    expect(ledger.visibleMs).toBe(750);
    expect(ledger.qualified).toBe(true);
  });
  it("retains qualification while paused for an idempotent explicit retry, without claiming durable success", () => {
    let ledger = observe(createStoryDisplayLedger(0, time), 0, true);
    ledger = observe(ledger, 750, true);
    ledger = observe(ledger, 800, false);
    ledger = observe(ledger, 1_800, false);
    expect(ledger.qualified).toBe(true);
    expect(ledger.visibleMs).toBe(800);
    expect(ledger).not.toHaveProperty("watched");
  });
  it("never qualifies an expired story even if a timer wakes up late", () => {
    let ledger = observe(
      createStoryDisplayLedger(0, time),
      0,
      true,
      time + 700,
    );
    ledger = observe(ledger, 2_000, true, time + 700);
    expect(ledger.visibleMs).toBe(700);
    expect(ledger.qualified).toBe(false);
    expect(ledger.running).toBe(false);
    let boundary = observe(
      createStoryDisplayLedger(0, time),
      0,
      true,
      time + 750,
    );
    boundary = observe(boundary, 750, true, time + 750);
    expect(boundary.qualified).toBe(false);
  });
  it("does not carry another story's loaded display ledger into navigation", () => {
    let first = observe(createStoryDisplayLedger(0, time), 0, true);
    first = observe(first, 800, true);
    const next = observe(
      createStoryDisplayLedger(800, time + 800),
      2_000,
      false,
    );
    expect(first.qualified).toBe(true);
    expect(next.qualified).toBe(false);
    expect(next.visibleMs).toBe(0);
  });
});
