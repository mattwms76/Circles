import { describe, expect, it, vi } from "vitest";
import {
  normalizeCreateMode,
  validateComposerDraft,
  mediaUploadKey,
  reusableUploadUrl,
} from "../lib/feed-ui-helpers";
import { platformCreationIssue } from "../lib/platform-feature-ui";
import {
  canonicalStoryPublishPayload,
  createStoryPublishAttemptTracker,
  isStoryCreateResultForViewer,
  isDefinitiveStoryPublishError,
  shouldKeepStoryPublishAttemptUnsettled,
  storyPublicationIssue,
  STORY_PUBLISH_PAYLOAD_VERSION,
  unsettledStoryPublishAttemptForViewer,
} from "../lib/story-publish-attempt";
import { shouldKeepPostPublishAttemptUnsettled } from "../lib/post-publish-attempt";
import {
  STORIES_UNAVAILABLE_MESSAGE,
  STORY_TEXT_MAX_CODE_POINTS,
} from "../shared/stories";
import { createScreenSource } from "./helpers/create-source";

const uuid = "123e4567-e89b-42d3-a456-426614174000";
const nextUuid = "123e4567-e89b-42d3-a456-426614174001";
const payload = {
  viewerScope: 71,
  text: " caption ",
  media: `/media/social-encrypted/71/${uuid}.mp4.enc`,
  mediaType: "video" as const,
  circleId: 12,
};
const source = createScreenSource();
const draft = (text: string, hasMedia = false) =>
  validateComposerDraft({
    mode: "story",
    text,
    hasMedia,
    name: "",
    category: "",
  });

describe("Stories composer validation", () => {
  it("recognizes only canonical Story route mode and leaves default Moment behavior intact", () => {
    expect(normalizeCreateMode("story")).toBe("story");
    expect(normalizeCreateMode(["story"])).toBe("post");
    expect(normalizeCreateMode("Story")).toBe("post");
    expect(normalizeCreateMode(undefined)).toBe("post");
  });
  it("permits default text-only Stories without a title or media", () => {
    expect(draft("a little of today")).toBeUndefined();
    expect(draft("  ")).toMatch(/Add a story/);
    expect(draft("", true)).toBeUndefined();
    expect(draft("words\u0000", true)).toMatch(/unsupported characters/);
  });
  it("counts Unicode code points, not UTF-16 units, at the exact 2000 limit", () => {
    expect(STORY_TEXT_MAX_CODE_POINTS).toBe(2000);
    expect(draft("😀".repeat(2000))).toBeUndefined();
    expect(draft(" 😀".repeat(1000) + " ")).toBeUndefined();
    expect(draft("😀".repeat(2001))).toMatch(/2,000/);
    expect(draft("a".repeat(2001), true)).toMatch(/2,000/);
  });
  it("does not change Moment validation limits", () => {
    expect(
      validateComposerDraft({
        mode: "post",
        text: "a".repeat(2001),
        hasMedia: false,
        name: "",
        category: "",
      }),
    ).toBeUndefined();
  });
  it("text-only Stories do not need platform media settings, while Story uploads remain gated", () => {
    expect(platformCreationIssue(undefined, "story", false)).toBeNull();
    expect(platformCreationIssue(undefined, "story", true)).toMatch(
      /Checking creation/,
    );
    expect(platformCreationIssue(undefined, "live", false)).not.toBeNull();
  });
  it("canonicalizes without silently removing the explicitly selected circle", () => {
    expect(canonicalStoryPublishPayload(payload)).toEqual({
      ...payload,
      text: "caption",
    });
    expect(
      canonicalStoryPublishPayload({
        viewerScope: 71,
        text: " words ",
        mediaType: "text",
      }),
    ).toEqual({
      viewerScope: 71,
      text: "words",
      media: undefined,
      mediaType: "text",
      circleId: undefined,
    });
  });
  it.each([0, -1, NaN, 1.2, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid viewer scope %s",
    (viewerScope) => {
      expect(() =>
        canonicalStoryPublishPayload({ ...payload, viewerScope }),
      ).toThrow(/Sign in/);
    },
  );
  it.each([0, -1, NaN, 1.5])(
    "rejects invalid selected circle without global fallback: %s",
    (circleId) => {
      expect(() =>
        canonicalStoryPublishPayload({ ...payload, circleId }),
      ).toThrow(/approved circle/);
    },
  );
  it("rejects malformed text/media combinations before assigning a publication ID", () => {
    expect(() =>
      canonicalStoryPublishPayload({ ...payload, mediaType: "text" }),
    ).toThrow(/cannot include/);
    expect(() =>
      canonicalStoryPublishPayload({ ...payload, media: undefined }),
    ).toThrow(/photo or video/);
    expect(() =>
      canonicalStoryPublishPayload({
        viewerScope: 71,
        text: "",
        mediaType: "text",
      }),
    ).toThrow(/Add a story/);
    expect(() =>
      canonicalStoryPublishPayload({ ...payload, text: "😀".repeat(2001) }),
    ).toThrow(/2,000/);
    expect(() =>
      canonicalStoryPublishPayload({ ...payload, text: "words\u0000" }),
    ).toThrow(/unsupported characters/);
    expect(() =>
      canonicalStoryPublishPayload({
        ...payload,
        media: "https://example.invalid/image.jpg",
      }),
    ).toThrow(/managed upload/);
  });
});

describe("Story attempt identity", () => {
  it("uses a versioned canonical payload and returns exactly the strict API shape", () => {
    const tracker = createStoryPublishAttemptTracker();
    expect(STORY_PUBLISH_PAYLOAD_VERSION).toBe(1);
    expect(tracker.prepare(payload, () => uuid)).toEqual({
      ...payload,
      text: "caption",
      operationId: uuid,
    });
    expect(Object.keys(tracker.current()!)).not.toContain("payloadVersion");
    expect(Object.isFrozen(tracker.current())).toBe(true);
  });
  it("retains the identical UUID and managed URL on ambiguous Retry", () => {
    const tracker = createStoryPublishAttemptTracker();
    const createId = vi.fn(() => uuid);
    const first = tracker.prepare(payload, createId);
    tracker.markSubmitted();
    expect(tracker.prepare({ ...payload, text: "caption" }, createId)).toBe(
      first,
    );
    expect(tracker.current()?.media).toBe(payload.media);
    expect(createId).toHaveBeenCalledTimes(1);
    expect(tracker.isUnsettled()).toBe(true);
    const key = mediaUploadKey({
      uri: "local.mp4",
      mimeType: "video/mp4",
      fileSize: 42,
    });
    expect(reusableUploadUrl({ key, url: payload.media }, key)).toBe(
      payload.media,
    );
  });
  it.each([
    { viewerScope: 72 },
    { text: "changed" },
    { media: `/media/social-encrypted/71/${nextUuid}.mp4.enc` },
    { mediaType: "photo" as const },
    { circleId: 13 },
    { circleId: undefined },
  ])("freezes every pending payload field %j", (change) => {
    const tracker = createStoryPublishAttemptTracker();
    tracker.prepare(payload, () => uuid);
    tracker.markSubmitted();
    expect(() =>
      tracker.prepare({ ...payload, ...change }, () => nextUuid),
    ).toThrow(/Retry/);
    expect(tracker.current()?.operationId).toBe(uuid);
  });
  it("unlocks after definitive rejection but unchanged Retry keeps its ID", () => {
    const tracker = createStoryPublishAttemptTracker();
    const first = tracker.prepare(payload, () => uuid);
    tracker.markSubmitted();
    tracker.reject();
    expect(tracker.isUnsettled()).toBe(false);
    expect(tracker.prepare(payload, () => nextUuid)).toBe(first);
    expect(
      tracker.prepare({ ...payload, text: "new" }, () => nextUuid).operationId,
    ).toBe(nextUuid);
  });
  it("separates accounts and clears settled operations without touching Post receipt identities", () => {
    const a = createStoryPublishAttemptTracker();
    const b = createStoryPublishAttemptTracker();
    a.prepare(payload, () => uuid);
    a.markSubmitted();
    expect(
      b.prepare({ ...payload, viewerScope: 72 }, () => nextUuid).operationId,
    ).toBe(nextUuid);
    a.clear();
    expect(a.isUnsettled()).toBe(false);
    expect(a.current()).toBeNull();
  });
  it.each(["", "not-a-uuid", "123e4567-e89b-42d3-0456-426614174000"])(
    "fails closed for nonsecure operation identity %s",
    (id) => {
      const tracker = createStoryPublishAttemptTracker();
      expect(() => tracker.prepare(payload, () => id)).toThrow(/identity/);
      expect(tracker.current()).toBeNull();
    },
  );
  it("never manufactures an ID if secure randomness fails", () => {
    expect(() =>
      createStoryPublishAttemptTracker().prepare(payload, () => {
        throw new Error("unavailable");
      }),
    ).toThrow("unavailable");
  });
  it("locks unknown results and preflight errors but settles definitive errors only after this create request", () => {
    const check = (storyRequestStarted: boolean, error: unknown) =>
      shouldKeepStoryPublishAttemptUnsettled({
        isStory: true,
        hasUnsettledAttempt: true,
        storyRequestStarted,
        error,
      });
    expect(check(true, new Error("timeout"))).toBe(true);
    expect(check(true, { data: { code: "INTERNAL_SERVER_ERROR" } })).toBe(true);
    expect(check(false, { data: { code: "PRECONDITION_FAILED" } })).toBe(true);
    expect(check(true, { data: { code: "PRECONDITION_FAILED" } })).toBe(false);
    expect(check(true, { data: { code: "FORBIDDEN" } })).toBe(false);
    expect(
      shouldKeepStoryPublishAttemptUnsettled({
        isStory: false,
        hasUnsettledAttempt: true,
        storyRequestStarted: true,
        error: new Error("timeout"),
      }),
    ).toBe(false);
  });
  it("treats the known Story rolling cap as definitive only after create is submitted, without changing Post classification", () => {
    const cap = { data: { code: "TOO_MANY_REQUESTS" } };
    expect(isDefinitiveStoryPublishError(cap)).toBe(true);
    expect(isDefinitiveStoryPublishError(new Error("TOO_MANY_REQUESTS"))).toBe(
      false,
    );
    const tracker = createStoryPublishAttemptTracker();
    const first = tracker.prepare(payload, () => uuid);
    tracker.markSubmitted();
    const uncertain = shouldKeepStoryPublishAttemptUnsettled({
      isStory: true,
      hasUnsettledAttempt: tracker.isUnsettled(),
      storyRequestStarted: true,
      error: cap,
    });
    expect(uncertain).toBe(false);
    if (!uncertain) tracker.reject();
    expect(tracker.isUnsettled()).toBe(false);
    expect(tracker.prepare(payload, () => nextUuid)).toBe(first);
    expect(
      tracker.prepare({ ...payload, text: "editable" }, () => nextUuid)
        .operationId,
    ).toBe(nextUuid);
    expect(
      shouldKeepPostPublishAttemptUnsettled({
        isPost: true,
        hasUnsettledAttempt: true,
        postRequestStarted: true,
        error: cap,
      }),
    ).toBe(true);
  });
  it.each(["TOO_MANY_REQUESTS", "NOT_FOUND", "PRECONDITION_FAILED"])(
    "preserves a previous unknown request when %s occurs during preflight",
    (code) => {
      const tracker = createStoryPublishAttemptTracker();
      const attempt = tracker.prepare(payload, () => uuid);
      tracker.markSubmitted();
      expect(
        shouldKeepStoryPublishAttemptUnsettled({
          isStory: true,
          hasUnsettledAttempt: tracker.isUnsettled(),
          storyRequestStarted: false,
          error: { data: { code } },
        }),
      ).toBe(true);
      expect(tracker.current()).toBe(attempt);
      expect(tracker.isUnsettled()).toBe(true);
    },
  );
  it("exposes reconciliation only for an already-submitted immutable payload belonging to the current account", () => {
    const tracker = createStoryPublishAttemptTracker();
    expect(unsettledStoryPublishAttemptForViewer(tracker, 71)).toBeNull();
    const attempt = tracker.prepare(payload, () => uuid);
    expect(unsettledStoryPublishAttemptForViewer(tracker, 71)).toBeNull();
    tracker.markSubmitted();
    expect(unsettledStoryPublishAttemptForViewer(tracker, 71)).toBe(attempt);
    expect(unsettledStoryPublishAttemptForViewer(tracker, 72)).toBeNull();
    expect(unsettledStoryPublishAttemptForViewer(tracker, null)).toBeNull();
    tracker.reject();
    expect(unsettledStoryPublishAttemptForViewer(tracker, 71)).toBeNull();
  });
  it("settles a submitted removed-circle NOT_FOUND without changing the immutable audience", () => {
    const tracker = createStoryPublishAttemptTracker();
    const attempt = tracker.prepare(payload, () => uuid);
    tracker.markSubmitted();
    expect(
      shouldKeepStoryPublishAttemptUnsettled({
        isStory: true,
        hasUnsettledAttempt: tracker.isUnsettled(),
        storyRequestStarted: true,
        error: { data: { code: "NOT_FOUND" } },
      }),
    ).toBe(false);
    tracker.reject();
    expect(tracker.isUnsettled()).toBe(false);
    expect(tracker.current()).toBe(attempt);
    expect(tracker.current()?.circleId).toBe(12);
  });
});

describe("Stories composer fail-safe readiness and UI structure", () => {
  it("never trusts cached readiness while fetching, unconfirmed, failed, or migration absent", () => {
    const issue = (
      status: { ready: boolean } | undefined,
      confirmed = true,
      isFetching = false,
      isError = false,
    ) => storyPublicationIssue({ status, confirmed, isFetching, isError });
    expect(issue({ ready: true })).toBeNull();
    expect(issue({ ready: true }, false)).toMatch(/Checking/);
    expect(issue({ ready: true }, true, true)).toMatch(/Checking/);
    expect(issue({ ready: true }, true, false, true)).toBe(
      STORIES_UNAVAILABLE_MESSAGE,
    );
    expect(issue({ ready: false })).toBe(STORIES_UNAVAILABLE_MESSAGE);
    expect(issue(undefined)).toBe(STORIES_UNAVAILABLE_MESSAGE);
  });
  it("rejects wrong-account and malformed success receipts", () => {
    const receipt = {
      viewerId: 71,
      storyId: 8,
      expiresAt: "2026-11-14T09:00:00.000Z",
    };
    expect(isStoryCreateResultForViewer(receipt, 71)).toBe(true);
    expect(isStoryCreateResultForViewer(receipt, 72)).toBe(false);
    expect(isStoryCreateResultForViewer(receipt, null)).toBe(false);
    expect(isStoryCreateResultForViewer({ ...receipt, storyId: 0 }, 71)).toBe(
      false,
    );
    expect(
      isStoryCreateResultForViewer({ ...receipt, expiresAt: "invalid" }, 71),
    ).toBe(false);
  });
  it("offers all four horizontally scrollable modes without a Story title requirement", () => {
    const modes = source.slice(
      source.indexOf('accessibilityLabel="Creation modes"'),
      source.indexOf("{creationIssue && authenticated"),
    );
    expect(modes).toContain('title="Moment"');
    expect(modes).toContain('title="Story"');
    expect(modes).toContain('title="Circle"');
    expect(modes).toContain('title="Go live"');
    expect(
      source.slice(
        source.lastIndexOf(
          "<ScrollView",
          source.indexOf('accessibilityLabel="Creation modes"'),
        ),
        source.indexOf('accessibilityLabel="Creation modes"'),
      ),
    ).toContain("horizontal");
    expect(modes).not.toContain("flexWrap");
    expect(source).toContain('(mode === "circle" || mode === "live")');
  });
  it("confirms Stories readiness and approved audience before any upload/create request", () => {
    const start = source.indexOf("async function publishAfterAuth");
    const readiness = source.indexOf("await storiesStatus.refetch()", start);
    const audience = source.indexOf("await circles.refetch()", readiness);
    const upload = source.indexOf("await uploadAsset(snapshot, scope)", start);
    expect(readiness).toBeGreaterThan(start);
    expect(audience).toBeGreaterThan(readiness);
    expect(upload).toBeGreaterThan(audience);
    expect(source).toContain("status.data?.ready !== true");
    expect(source).toContain("audience.isError");
    expect(source).toContain("item.joined");
  });
  it("keeps ambiguous drafts locked and skips extra uploads using the original pending payload", () => {
    expect(source).toContain("storyAttempt.isUnsettled()");
    expect(source).toMatch(
      /pendingStory\s*\? pendingStory.media\s*:\s*await uploadAsset/,
    );
    expect(source).toMatch(/pendingStory\s*\?\?\s*storyAttempt.prepare/);
    expect(source).toContain(
      "hasMedia: !!snapshot.asset || !!pendingStory?.media",
    );
    expect(source).toContain("shouldKeepStoryPublishAttemptUnsettled({");
    expect(source).toContain("createBatch1OperationGuard()");
    expect(source).toContain('key={`${user?.id ?? "anonymous"}:${routeKey}`}');
  });
  it("invalidates only the current Story rail and routes only a checked current-account receipt", () => {
    const success = source.slice(
      source.indexOf("const result = await story.mutateAsync(attempt)"),
      source.indexOf('} else if (snapshot.mode === "post")'),
    );
    expect(success).toContain("scopeIsCurrent()");
    expect(source).toContain(
      "credentialAdmission.isGenerationAdmitted(generation)",
    );
    expect(success).toContain(
      "isStoryCreateResultForViewer(result, scope.accountId)",
    );
    expect(success).toContain(
      "utils.stories.rail.invalidate({ viewerScope: scope.accountId })",
    );
    expect(success).toContain(
      "`/stories/${result.viewerId}?storyId=${result.storyId}`",
    );
    expect(success).not.toContain("invalidatePostFeeds");
    expect(success).not.toContain("invalidateCircleDirectories");
  });
  it("retains explicit audience, code-point counter, visibility expiry, and existing recorder/picker paths", () => {
    expect(source).toContain("All signed-in people");
    expect(source).toContain("Only approved circle members can watch.");
    expect(source).toContain("your selected audience has not changed");
    expect(source).toContain("Disappears after 24 hours");
    expect(source.replace(/\s+/g, " ")).toContain(
      "does not promise deletion of the uploaded file",
    );
    expect(source).toContain("storyTextCodePoints(text.trim())");
    expect(source).toContain("<VideoRecorder");
    expect(source).toContain("validateA26PickedComposerMedia({");
    expect(source).toContain("<RecordedVideoPreview");
    expect(source).toContain("shouldKeepPostPublishAttemptUnsettled({");
    expect(source).toContain("await settlePost(scope, attempt, generation)");
    expect(source).toContain("await adapter.reconcile(input, actor)");
    expect(source).toContain("await adapter.send(input, actor)");
  });
  it("wires immutable reconciliation around local readiness and removed-audience gates (source evidence, not mounted UI)", () => {
    expect(source).toContain(
      "unsettledStoryPublishAttemptForViewer(storyAttempt, scope.accountId)",
    );
    const start = source.indexOf("async function publishAfterAuth");
    const preflight = source.slice(
      start,
      source.indexOf("const media = pendingStory", start),
    );
    expect(preflight).toMatch(
      /if \(!pendingStory\)\s*\{\s*const currentStatus = await platformStatus.refetch/,
    );
    expect(preflight).toContain('snapshot.mode === "story" && !pendingStory');
    expect(source).toMatch(
      /!recipientAllowsPublish\s*&&\s*!canReconcileStory\s*&&\s*!postAttempt.isUnsettled\(\)/,
    );
    const controls = source.slice(source.indexOf("{visiblePublishError &&"));
    expect(controls).toContain("!canReconcileStory &&");
    expect(controls).toContain("!!storyIssue || !recipientAllowsPublish");
    expect(controls.replace(/\s+/g, " ")).toContain(
      "!!creationIssue || !!storyIssue || !recipientAllowsPublish",
    );
  });
});
