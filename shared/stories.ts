// Stories are separate from feed moments. The server owns publication and expiry times.
export const STORY_LIFETIME_HOURS = 24;
export const STORY_LIFETIME_MS = 24 * 60 * 60 * 1_000;
export const STORY_TEXT_MAX_CODE_POINTS = 2_000;
export const STORY_AUTHOR_LIMIT = 30;
export const STORY_RAIL_PAGE_SIZE = 30;
export const STORY_RAIL_MAX_PAGE_SIZE = 50;
export const STORY_STILL_DURATION_MS = 5_000;
export const STORY_VIDEO_MAX_PLAYBACK_MS = 30_000;
export const STORY_WATCH_VISIBLE_MS = 750;
export type StoryMediaType = "text" | "photo" | "video";
export type StoryAuthor = {
  id: number;
  name: string;
  handle: string;
  avatar: string | null;
};
export type StoryItem = {
  id: number;
  authorId: number;
  circleId: number | null;
  text: string;
  media: string | null;
  mediaType: StoryMediaType;
  createdAt: string;
  expiresAt: string;
  watched: boolean;
};
export type StoryGroup = {
  author: StoryAuthor;
  count: number;
  watchedCount: number;
  hasUnwatched: boolean;
  latestAt: string;
};
export type StoriesCursor = { latestAt: string; authorId: number };
export type StoriesStatus = { ready: boolean };
export type StoriesRail = {
  viewerId: number | null;
  serverTime: string;
  ready: boolean;
  groups: StoryGroup[];
  nextCursor: StoriesCursor | null;
};
export type StoriesAuthorPage = {
  viewerId: number;
  serverTime: string;
  author: StoryAuthor;
  items: StoryItem[];
};
export type StoryCreateInput = {
  viewerScope: number;
  operationId: string;
  text: string;
  media?: string;
  mediaType: StoryMediaType;
  circleId?: number;
};
export type StoryCreateResult = {
  viewerId: number;
  storyId: number;
  expiresAt: string;
};
export type StoryWriteResult = {
  viewerId: number;
  storyId: number;
  success: true;
};
export const STORIES_UNAVAILABLE_MESSAGE =
  "Stories are not available yet. Your draft has been kept.";
export function storyTextCodePoints(text: string): number {
  return Array.from(text).length;
}
export function isStoryActive(
  story: Pick<StoryItem, "expiresAt">,
  serverNowMs: number,
): boolean {
  const expiry = Date.parse(story.expiresAt);
  return (
    Number.isFinite(expiry) &&
    Number.isFinite(serverNowMs) &&
    expiry > serverNowMs
  );
}
