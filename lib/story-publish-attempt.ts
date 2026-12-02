import {
  STORIES_UNAVAILABLE_MESSAGE,
  STORY_TEXT_MAX_CODE_POINTS,
  storyTextCodePoints,
  type StoryCreateInput,
  type StoryCreateResult,
  type StoriesStatus,
} from "../shared/stories";
import { isDefinitivePostPublishError } from "./post-publish-attempt";
import { isCanonicalManagedSocialMediaUrl } from "../shared/media";
import { t } from "./i18n";

export const STORY_PUBLISH_PAYLOAD_VERSION = 1;
type StoryPublishPayload = Omit<StoryCreateInput, "operationId">;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function canonicalStoryPublishPayload(
  payload: StoryPublishPayload,
): StoryPublishPayload {
  const canonical = {
    viewerScope: payload.viewerScope,
    text: payload.text.trim(),
    media: payload.media?.trim() || undefined,
    mediaType: payload.mediaType,
    circleId: payload.circleId,
  };
  if (
    !Number.isSafeInteger(canonical.viewerScope) ||
    canonical.viewerScope <= 0
  )
    throw new Error("Sign in again before sharing your story.");
  if (
    canonical.circleId !== undefined &&
    (!Number.isSafeInteger(canonical.circleId) || canonical.circleId <= 0)
  )
    throw new Error("Choose an approved circle or All signed-in people.");
  if (canonical.text.includes("\u0000"))
    throw new Error("Remove unsupported characters from your story.");
  if (storyTextCodePoints(canonical.text) > STORY_TEXT_MAX_CODE_POINTS)
    throw new Error("Keep your story within 2,000 characters.");
  if (canonical.mediaType === "text") {
    if (canonical.media) throw new Error("Text stories cannot include media.");
    if (!canonical.text) throw new Error("Add a story or a few words first.");
  } else if (
    canonical.mediaType !== "photo" &&
    canonical.mediaType !== "video"
  ) {
    throw new Error("Choose a text, photo, or video story.");
  } else if (!canonical.media) {
    throw new Error("Choose a photo or video before publishing.");
  }
  if (canonical.media && !isCanonicalManagedSocialMediaUrl(canonical.media))
    throw new Error(
      "Use a managed upload for your story. Choose the media again.",
    );
  return canonical;
}

/** Account-local, immutable payload identity; the version is internal, not an API field. */
export function createStoryPublishAttemptTracker() {
  let attempt: Readonly<StoryCreateInput> | null = null;
  let payloadKey: string | null = null;
  let submitted = false;
  return {
    current: () => attempt,
    isUnsettled: () => submitted,
    prepare(
      payload: StoryPublishPayload,
      createId: () => string,
    ): Readonly<StoryCreateInput> {
      const canonical = canonicalStoryPublishPayload(payload);
      const nextKey = JSON.stringify([
        STORY_PUBLISH_PAYLOAD_VERSION,
        canonical,
      ]);
      if (attempt) {
        if (payloadKey === nextKey) return attempt;
        if (submitted)
          throw new Error(
            "Retry the pending story before changing your draft.",
          );
      }
      const operationId = createId();
      if (!uuidPattern.test(operationId))
        throw new Error(
          "Secure story publication identity is unavailable. Your draft has been kept.",
        );
      attempt = Object.freeze({ ...canonical, operationId });
      payloadKey = nextKey;
      return attempt;
    },
    markSubmitted() {
      if (!attempt) throw new Error("Prepare the story before publishing.");
      submitted = true;
    },
    reject() {
      submitted = false;
    },
    clear() {
      attempt = null;
      payloadKey = null;
      submitted = false;
    },
  };
}

/** A retry is receipt reconciliation only for this account's submitted payload. */
export function unsettledStoryPublishAttemptForViewer(
  tracker: Pick<
    ReturnType<typeof createStoryPublishAttemptTracker>,
    "current" | "isUnsettled"
  >,
  viewerId: number | null,
): Readonly<StoryCreateInput> | null {
  const attempt = tracker.current();
  return tracker.isUnsettled() &&
    viewerId !== null &&
    attempt?.viewerScope === viewerId
    ? attempt
    : null;
}

/** The Story author's rolling cap rejects before insertion, unlike an unknown response. */
export function isDefinitiveStoryPublishError(error: unknown): boolean {
  if (isDefinitivePostPublishError(error)) return true;
  if (!error || typeof error !== "object" || !("data" in error)) return false;
  const data = error.data;
  return (
    !!data &&
    typeof data === "object" &&
    "code" in data &&
    data.code === "TOO_MANY_REQUESTS"
  );
}

/** Preflight failures cannot settle a previous ambiguous create request. */
export function shouldKeepStoryPublishAttemptUnsettled({
  isStory,
  hasUnsettledAttempt,
  storyRequestStarted,
  error,
}: {
  isStory: boolean;
  hasUnsettledAttempt: boolean;
  storyRequestStarted: boolean;
  error: unknown;
}): boolean {
  return (
    isStory &&
    hasUnsettledAttempt &&
    (!storyRequestStarted || !isDefinitiveStoryPublishError(error))
  );
}

export function storyPublicationIssue({
  status,
  confirmed,
  isFetching,
  isError,
}: {
  status: StoriesStatus | undefined;
  confirmed: boolean;
  isFetching: boolean;
  isError: boolean;
}): string | null {
  if (isError) return STORIES_UNAVAILABLE_MESSAGE;
  if (!confirmed || isFetching) return t("stories.checkingStoriesAvailability");
  return status?.ready === true ? null : STORIES_UNAVAILABLE_MESSAGE;
}

/** A success receipt from another account must never navigate or invalidate this viewer. */
export function isStoryCreateResultForViewer(
  result: StoryCreateResult,
  viewerId: number | null,
): boolean {
  return (
    viewerId !== null &&
    result.viewerId === viewerId &&
    Number.isSafeInteger(result.storyId) &&
    result.storyId > 0 &&
    Number.isFinite(Date.parse(result.expiresAt))
  );
}
