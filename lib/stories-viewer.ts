import {
  isStoryActive,
  STORY_STILL_DURATION_MS,
  STORY_VIDEO_MAX_PLAYBACK_MS,
  STORY_WATCH_VISIBLE_MS,
  type StoriesAuthorPage,
  type StoriesRail,
  type StoryItem,
  type StoryWriteResult,
} from "../shared/stories";

export type StoryClock = { serverMs: number; monotonicMs: number };
/** Use a monotonic elapsed clock; changing the device's wall clock cannot extend a story. */
export function createStoryClock(
  serverTime: string,
  monotonicMs: number,
  receivedAgeMs = 0,
): StoryClock | null {
  const serverMs = Date.parse(serverTime);
  if (!Number.isFinite(serverMs) || !Number.isFinite(monotonicMs)) return null;
  return { serverMs: serverMs + Math.max(0, receivedAgeMs), monotonicMs };
}
export function storyServerNow(
  clock: StoryClock | null,
  monotonicMs: number,
): number {
  if (!clock || !Number.isFinite(monotonicMs)) return Number.NaN;
  return clock.serverMs + Math.max(0, monotonicMs - clock.monotonicMs);
}
export function storyMonotonicNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
export function storyViewerIdentity(
  viewerId: number | null,
  authorId: number,
): string {
  return `${viewerId ?? "guest"}:stories:${authorId}`;
}
export function currentStoriesPage(
  page: StoriesAuthorPage | undefined,
  viewerId: number,
  authorId: number,
  fresh: boolean,
): StoriesAuthorPage | null {
  return fresh &&
    page?.viewerId === viewerId &&
    page.author.id === authorId &&
    page.items.every((story) => story.authorId === authorId) &&
    Number.isFinite(Date.parse(page.serverTime))
    ? page
    : null;
}
export function currentStoriesAuthors(
  pages: StoriesRail[] | undefined,
  viewerId: number,
): number[] {
  if (!pages || pages.some((page) => page.viewerId !== viewerId || !page.ready))
    return [];
  return [
    ...new Set(
      pages.flatMap((page) =>
        page.groups
          .filter((group) => group.count > 0)
          .map((group) => group.author.id),
      ),
    ),
  ];
}
export function activeStoryItems(
  items: StoryItem[],
  serverNowMs: number,
): StoryItem[] {
  return items.filter((story) => isStoryActive(story, serverNowMs));
}
/** Deep links may select an own published story, not skip another author's unwatched stories. */
export function initialStoryId(
  items: StoryItem[],
  viewerId: number,
  authorId: number,
  requestedId?: number | null,
): number | null {
  if (
    viewerId === authorId &&
    requestedId &&
    items.some((story) => story.id === requestedId)
  )
    return requestedId;
  return (items.find((story) => !story.watched) ?? items[0])?.id ?? null;
}
export function survivingStoryId(
  allItems: StoryItem[],
  activeItems: StoryItem[],
  selectedId: number | null,
): number | null {
  if (activeItems.some((story) => story.id === selectedId)) return selectedId;
  const selectedIndex = allItems.findIndex((story) => story.id === selectedId);
  const next = allItems
    .slice(selectedIndex + 1)
    .find((story) => activeItems.some((active) => active.id === story.id));
  return (next ?? activeItems[0])?.id ?? null;
}
export type StoryNavigation =
  | { kind: "story"; storyId: number }
  | { kind: "author"; authorId: number }
  | { kind: "end" };
export function navigateStory(
  items: StoryItem[],
  currentId: number,
  authorIds: number[],
  authorId: number,
  direction: -1 | 1,
  authorsOnly = false,
): StoryNavigation {
  const index = items.findIndex((story) => story.id === currentId);
  const next =
    !authorsOnly && index >= 0 ? items[index + direction] : undefined;
  if (next) return { kind: "story", storyId: next.id };
  const authorIndex = authorIds.indexOf(authorId);
  const adjacent =
    authorIndex >= 0 ? authorIds[authorIndex + direction] : undefined;
  return adjacent ? { kind: "author", authorId: adjacent } : { kind: "end" };
}
export function storySwipeDirection(dx: number, dy: number): -1 | 1 | null {
  return Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.3
    ? dx < 0
      ? 1
      : -1
    : null;
}
export function storyPlaybackDuration(
  mediaType: StoryItem["mediaType"],
  durationSeconds?: number,
): number {
  if (mediaType !== "video") return STORY_STILL_DURATION_MS;
  return durationSeconds &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
    ? Math.min(STORY_VIDEO_MAX_PLAYBACK_MS, durationSeconds * 1_000)
    : STORY_VIDEO_MAX_PLAYBACK_MS;
}
export type StoryDisplayLedger = {
  visibleMs: number;
  lastMonotonicMs: number;
  lastServerMs: number;
  running: boolean;
  qualified: boolean;
};
export function createStoryDisplayLedger(
  monotonicMs: number,
  serverMs: number,
): StoryDisplayLedger {
  return {
    visibleMs: 0,
    lastMonotonicMs: monotonicMs,
    lastServerMs: serverMs,
    running: false,
    qualified: false,
  };
}
/** The boundary call accounts for the interval that *was* displayed before a pause. */
export function observeStoryDisplay(
  ledger: StoryDisplayLedger,
  observation: {
    monotonicMs: number;
    serverMs: number;
    expiresAt: string;
    eligible: boolean;
  },
): StoryDisplayLedger {
  const expiry = Date.parse(observation.expiresAt);
  const valid =
    Number.isFinite(expiry) &&
    Number.isFinite(observation.monotonicMs) &&
    Number.isFinite(observation.serverMs);
  const elapsed =
    valid && ledger.running
      ? Math.min(
          Math.max(0, observation.monotonicMs - ledger.lastMonotonicMs),
          Math.max(0, expiry - ledger.lastServerMs),
        )
      : 0;
  const visibleMs = ledger.visibleMs + elapsed;
  // Qualification must actually be observed while the story is still active.
  const qualified =
    ledger.qualified ||
    (valid &&
      observation.serverMs < expiry &&
      visibleMs >= STORY_WATCH_VISIBLE_MS);
  return {
    visibleMs,
    lastMonotonicMs: observation.monotonicMs,
    lastServerMs: observation.serverMs,
    running: valid && observation.serverMs < expiry && observation.eligible,
    qualified,
  };
}
export function currentStoryWrite(
  result: StoryWriteResult,
  viewerId: number,
  storyId: number,
): boolean {
  return (
    result.success === true &&
    result.viewerId === viewerId &&
    result.storyId === storyId
  );
}
