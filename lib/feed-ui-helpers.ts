import {
  STORY_LIFETIME_MS,
  STORY_TEXT_MAX_CODE_POINTS,
  storyTextCodePoints,
  isStoryActive,
  type StoryGroup,
  type StoriesAuthorPage,
  type StoriesRail,
} from "../shared/stories";

export type CreateMode = "post" | "story" | "circle" | "live";

export const UI_COLLECTION_PAGE_SIZE = 20;
/**
 * Current social list endpoints cap their array responses at 100 items and do
 * not yet expose a continuation cursor. Never label a capped response as the
 * end of a collection.
 */
const LEGACY_COLLECTION_RESPONSE_CAP = 100;

export type AuthGateState = "checking" | "authenticated" | "guest" | "error";

export function resolveAuthGateState({
  isLoading,
  isError,
  hasUser,
}: {
  isLoading: boolean;
  isError: boolean;
  hasUser: boolean;
}): AuthGateState {
  if (isLoading) return "checking";
  if (isError) return "error";
  return hasUser ? "authenticated" : "guest";
}

export function normalizeCreateMode(value: unknown): CreateMode {
  return value === "circle" ||
    value === "live" ||
    value === "post" ||
    value === "story"
    ? value
    : "post";
}

/** Accepts only canonical positive safe-integer route identifiers. */
export function parsePositiveSafeId(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
  }

  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function isCircleCoverMime(mimeType: string): boolean {
  return (
    mimeType === "image/jpeg" ||
    mimeType === "image/png" ||
    mimeType === "image/webp"
  );
}

export function validateComposerDraft({
  mode,
  text,
  name,
  category,
  hasMedia,
}: {
  mode: CreateMode;
  text: string;
  name: string;
  category: string;
  hasMedia: boolean;
}): string | undefined {
  const trimmedText = text.trim();
  const trimmedName = name.trim();

  if (mode === "story") {
    if (!trimmedText && !hasMedia) return "Add a story or a few words first.";
    if (trimmedText.includes("\u0000"))
      return "Remove unsupported characters from your story.";
    if (storyTextCodePoints(trimmedText) > STORY_TEXT_MAX_CODE_POINTS)
      return "Keep your story within 2,000 characters.";
    return undefined;
  }

  if (mode === "post") {
    if (!trimmedText && !hasMedia) return "Add a moment or a few words first.";
    if (trimmedText.length > 10_000)
      return "Keep your moment under 10,000 characters.";
    return undefined;
  }

  if (mode === "circle") {
    if (trimmedName.length < 2)
      return "Give your circle a name with at least 2 characters.";
    if (trimmedName.length > 140)
      return "Keep your circle name under 140 characters.";
    if (!trimmedText) return "Tell people what brings your circle together.";
    if (trimmedText.length > 5_000)
      return "Keep your circle description under 5,000 characters.";
    if (!category.trim()) return "Choose a category for your circle.";
    if (category.trim().length > 80)
      return "Keep your circle category under 80 characters.";
    return undefined;
  }

  if (!trimmedName) return "Give your live session a title.";
  return undefined;
}

export function mediaUploadKey({
  uri,
  mimeType,
  fileSize,
}: {
  uri: string;
  mimeType: string;
  fileSize?: number | null;
}): string {
  return `${uri}\u0000${mimeType}\u0000${fileSize ?? "unknown"}`;
}

export type ReusableUpload = {
  key: string;
  url: string;
  /**
   * The video poster uploaded for this exact selection: a URL, null when poster creation was
   * tried and failed, or absent before it was tried. A retry reuses it so the publication
   * payload stays identical.
   */
  poster?: string | null;
};

export function reusableUploadUrl(
  upload: ReusableUpload | null,
  key: string,
): string | undefined {
  return upload?.key === key ? upload.url : undefined;
}

export type LoadedCollectionEndState =
  "more-loaded" | "continuation-unavailable" | "end";

export function getBoundedLoadedCollection<T>(
  source: readonly T[] | undefined,
  visibleCount: number,
  pageSize = UI_COLLECTION_PAGE_SIZE,
  sourceCap = LEGACY_COLLECTION_RESPONSE_CAP,
): {
  items: T[];
  canAppend: boolean;
  nextVisibleCount: number;
  endState: LoadedCollectionEndState;
} {
  const items = Array.isArray(source) ? [...source] : [];
  const safePageSize =
    Number.isSafeInteger(pageSize) && pageSize > 0
      ? pageSize
      : UI_COLLECTION_PAGE_SIZE;
  const requestedCount = Number.isFinite(visibleCount)
    ? Math.max(0, Math.floor(visibleCount))
    : safePageSize;
  const boundedCount = Math.min(items.length, requestedCount);
  const canAppend = boundedCount < items.length;

  return {
    items: items.slice(0, boundedCount),
    canAppend,
    nextVisibleCount: Math.min(items.length, boundedCount + safePageSize),
    endState: canAppend
      ? "more-loaded"
      : items.length >= sourceCap
        ? "continuation-unavailable"
        : "end",
  };
}

/** A guest, failed read, old account response, or absent schema never reveals authors. */
export function currentStoriesRailGroups({
  pages,
  viewerId,
  confirmed,
  isError,
  nowMs,
  dataUpdatedAt,
}: {
  pages: readonly StoriesRail[] | undefined;
  viewerId: number | null;
  confirmed: boolean;
  isError: boolean;
  nowMs: number;
  dataUpdatedAt: number;
}): StoryGroup[] {
  if (
    viewerId === null ||
    !confirmed ||
    isError ||
    !pages?.length ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(dataUpdatedAt) ||
    pages.some(
      (page) =>
        page.viewerId !== viewerId ||
        !page.ready ||
        !Number.isFinite(Date.parse(page.serverTime)),
    )
  )
    return [];

  // Use the freshest server clock across pages, then advance it locally so an
  // idle rail does not keep a last story after its 24-hour visibility expires.
  const serverNowMs =
    Math.max(...pages.map((page) => Date.parse(page.serverTime))) +
    Math.max(0, nowMs - dataUpdatedAt);
  const seen = new Set<number>();
  return pages
    .flatMap((page) => page.groups)
    .filter((group) => {
      const latestAt = Date.parse(group.latestAt);
      if (
        seen.has(group.author.id) ||
        group.count <= 0 ||
        !Number.isFinite(latestAt) ||
        latestAt > serverNowMs ||
        latestAt + STORY_LIFETIME_MS <= serverNowMs
      )
        return false;
      seen.add(group.author.id);
      return true;
    });
}

/** Own author content is separately bounded, so an older own story need not wait for rail pagination. */
export function currentOwnStoryGroup({
  page,
  viewerId,
  confirmed,
  isError,
  nowMs,
  dataUpdatedAt,
}: {
  page: StoriesAuthorPage | undefined;
  viewerId: number | null;
  confirmed: boolean;
  isError: boolean;
  nowMs: number;
  dataUpdatedAt: number;
}): StoryGroup | undefined {
  if (
    !page ||
    viewerId === null ||
    !confirmed ||
    isError ||
    page.viewerId !== viewerId ||
    page.author.id !== viewerId ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(dataUpdatedAt)
  )
    return undefined;
  const serverNowMs =
    Date.parse(page.serverTime) + Math.max(0, nowMs - dataUpdatedAt);
  const items = page.items.filter(
    (item) => item.authorId === viewerId && isStoryActive(item, serverNowMs),
  );
  if (!items.length) return undefined;
  const latest = items.reduce((a, b) =>
    Date.parse(a.createdAt) > Date.parse(b.createdAt) ? a : b,
  );
  const watchedCount = items.filter((item) => item.watched).length;
  return {
    author: page.author,
    count: items.length,
    watchedCount,
    hasUnwatched: watchedCount < items.length,
    latestAt: latest.createdAt,
  };
}

type FeedPagingDisplayState = {
  kind: "loading" | "error" | "empty" | "content";
  showRetainedError: boolean;
  retryMode: "next" | "refresh" | null;
};

export type FeedPagingControls = {
  /** The continuation button; hidden while a retained-page error offers its own retry. */
  showMore: boolean;
  /** End-of-collection copy; never shown while a continuation/refresh error is pending recovery. */
  showEnd: boolean;
  /** Whether the visible retry/refresh/reconnect control has its request in flight. */
  retryPending: boolean;
};

/**
 * Exactly one recovery or continuation control is offered for a paged feed,
 * and the offered control reports its own in-flight request so a repeated tap
 * cannot start a competing request.
 */
export function resolveFeedPagingControls({
  displayState,
  hasNextPage,
  isFetching,
  isFetchingNextPage,
}: {
  displayState: FeedPagingDisplayState;
  hasNextPage: boolean | undefined;
  isFetching: boolean | undefined;
  isFetchingNextPage: boolean | undefined;
}): FeedPagingControls {
  const content = displayState.kind === "content";
  const settled = content && !displayState.showRetainedError;
  const retryPending =
    displayState.retryMode === "next"
      ? !!isFetchingNextPage
      : displayState.kind === "error" || displayState.showRetainedError
        ? !!isFetching && !isFetchingNextPage
        : false;
  return {
    showMore: settled && !!hasNextPage,
    showEnd: settled && !hasNextPage,
    retryPending,
  };
}

type PagedFeedQuery = {
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage: (options?: { cancelRefetch?: boolean }) => Promise<unknown>;
  refetch: (options?: { cancelRefetch?: boolean }) => Promise<unknown>;
};

/**
 * Requests the next page at most once at a time. TanStack's default
 * `cancelRefetch: true` would abort an in-flight page (or refresh) on a second
 * tap and restart it, so a quick double tap could drop or reorder a page.
 */
export function requestNextFeedPage(query: PagedFeedQuery): boolean {
  if (!query.hasNextPage || query.isFetchingNextPage) return false;
  void query.fetchNextPage({ cancelRefetch: false }).catch(() => undefined);
  return true;
}

/** Joins an in-flight refresh instead of cancelling and restarting it. */
export function requestFeedRefresh(query: PagedFeedQuery): void {
  void query.refetch({ cancelRefetch: false }).catch(() => undefined);
}
