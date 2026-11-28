import { describe, expect, it } from "vitest";
import {
  invalidateCircleDirectories,
  invalidateModerationViews,
  invalidatePostFeeds,
  invalidateProfileViews,
  type SourceQueryUtils,
} from "../lib/source-query-invalidation";
import { isCurrentModerationScope } from "../lib/moderation-ui";
import { circleScreenSource } from "./helpers/circle-source";
import { postCardSource } from "./helpers/post-card-source";
import { moderationWorkspaceSource } from "./helpers/moderation-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

type InvalidationCalls = {
  calls: string[];
  utils: SourceQueryUtils;
};

function makeSourceUtils(): InvalidationCalls {
  const calls: string[] = [];
  const procedure = (name: string) => ({
    invalidate: async () => {
      calls.push(name);
    },
  });

  return {
    calls,
    utils: {
      social: {
        feed: procedure("social.feed"),
        feedPage: procedure("social.feedPage"),
        circles: procedure("social.circles"),
        circlesPage: procedure("social.circlesPage"),
        profile: procedure("social.profile"),
        profiles: procedure("social.profiles"),
        profilesPage: procedure("social.profilesPage"),
        conversations: procedure("social.conversations"),
        conversationsPage: procedure("social.conversationsPage"),
      },
      moderation: {
        list: procedure("moderation.list"),
        detail: procedure("moderation.detail"),
      },
    },
  };
}

describe("local cache parity invalidation helpers", () => {
  it("invalidates every paired paged and legacy source reader", async () => {
    const post = makeSourceUtils();
    await invalidatePostFeeds(post.utils);
    expect(post.calls.sort()).toEqual(["social.feed", "social.feedPage"]);

    const circles = makeSourceUtils();
    await invalidateCircleDirectories(circles.utils);
    expect(circles.calls.sort()).toEqual([
      "social.circles",
      "social.circlesPage",
    ]);

    const profile = makeSourceUtils();
    await invalidateProfileViews(profile.utils);
    expect(profile.calls.sort()).toEqual([
      "social.conversations",
      "social.conversationsPage",
      "social.feed",
      "social.feedPage",
      "social.profile",
      "social.profiles",
      "social.profilesPage",
    ]);

    const moderation = makeSourceUtils();
    await invalidateModerationViews(moderation.utils);
    expect(moderation.calls.sort()).toEqual([
      "moderation.detail",
      "moderation.list",
    ]);
  });

  it("wires owned mutation handlers to the matching parity helpers", () => {
    const profile = sourceWithDataHooks("components/profile-screen.tsx");
    const circleCard = sourceWithDataHooks("components/circle-card.tsx");
    const circleScreen = circleScreenSource();
    const postCard = postCardSource();

    expect(profile).toContain("invalidateProfileViews(utils)");
    expect(profile).toContain(
      "requireAuth(() => saveOwnProfile(draft, submittedEditor))",
    );
    expect(profile).toContain("editorOwnership.capture(editSession)");
    expect(profile).toContain("editorOwnership.isCurrent(submittedEditor)");
    expect(profile).toContain("await updateMutation.mutateAsync(draft)");
    expect(profile).toContain(
      "if (!profileUpdateScopeIsCurrent(scope)) return;",
    );
    expect(circleCard).toContain("invalidateCircleMembershipViews(utils)");
    expect(circleScreen).toContain("invalidateCircleMembershipViews(utils)");

    const sidebar = sourceWithDataHooks("components/app-shell.tsx");
    const discover = sourceWithDataHooks("app/(tabs)/discover.tsx");
    expect(sidebar).toContain("invalidateCircleMembershipViews(utils)");
    expect(discover).toContain("invalidateProfileViews(utils)");
    expect(profile.match(/invalidateProfileViews\(utils\)/g)).toHaveLength(2);

    // like, save, share, comment and delete each refresh the feeds they change.
    expect(postCard.match(/invalidatePostFeeds\(utils\)/g)).toHaveLength(5);
    expect(postCard.match(/invalidateModerationViews\(utils\)/g)).toHaveLength(
      2,
    );
    expect(postCard).toContain("post.author.id");
    expect(postCard).toContain("const operationPost = post;");
    const removeHandler = postCard.slice(
      postCard.indexOf("const removePost ="),
      postCard.indexOf("  return (", postCard.indexOf("const removePost =")),
    );
    expect(removeHandler).toContain("requireAuth(() => {");
    expect(removeHandler).toContain("{ postId: operationPost.id }");
    expect(removeHandler).toContain(
      "if (!isCurrentSource(operationScope, operationPost)) return;",
    );
    expect(removeHandler).toContain("invalidatePostFeeds(utils)");
    expect(removeHandler).toContain("invalidateModerationViews(utils)");
  });

  it("derives optimistic post state from the active source/account boundary", () => {
    const postCard = postCardSource();
    const activeSourceBinding = postCard.indexOf(
      "const activeSource = { scope: sourceScope, post }",
    );
    expect(activeSourceBinding).toBeGreaterThan(0);
    const sourceLifecycleStart = postCard.lastIndexOf(
      "useEffect(() => {",
      activeSourceBinding,
    );
    // The source lifecycle ends where the comment-access state hook returns.
    const sourceLifecycleEnd = postCard.indexOf(
      "\n  return {",
      sourceLifecycleStart,
    );
    const sourceLifecycle = postCard.slice(
      sourceLifecycleStart,
      sourceLifecycleEnd,
    );

    expect(postCard).toContain(
      'const sourceScope = `${user?.id ?? "guest"}:${post.id}`',
    );
    expect(postCard).toContain("likeOptimism?.source === post");
    expect(postCard).toContain("saveOptimism?.source === post");
    expect(postCard).toContain("likeOptimism.scope === sourceScope");
    expect(postCard).toContain("saveOptimism.scope === sourceScope");
    expect(sourceLifecycle).toContain(
      "const activeSource = { scope: sourceScope, post }",
    );
    expect(sourceLifecycle).toContain(
      "currentSourceScope.current = activeSource",
    );
    expect(sourceLifecycle).toContain(
      "currentSourceScope.current === activeSource",
    );
    expect(sourceLifecycle).not.toContain("setLikeOptimism");
    expect(sourceLifecycle).not.toContain("setSaveOptimism");
    expect(
      postCard.match(/isCurrentSource\(operationScope, operationPost\)/g),
    ).toHaveLength(8);
    // The other eight DTO-bound interaction guards remain intact. Comments
    // instead own a mounted actor/post activation and exact submission token.
    const commentHandler = postCard.slice(
      postCard.indexOf("const submitComment ="),
      postCard.indexOf("const report ="),
    );
    expect(commentHandler).not.toContain("isCurrentSource");
    expect(commentHandler).toContain("commentSubmitter.run(scope");
    expect(commentHandler).toContain(
      "commentOperationInstance.isCurrent(scope)",
    );
    expect(commentHandler).toContain("current?.token === operation.token");
    expect(commentHandler).toContain("invalidatePostFeeds(utils)");
    expect(commentHandler).toContain("comments.refetch()");
  });
});

describe("moderation conflict and account scope lifecycle", () => {
  it("rejects stale account, case, and unmounted completion scopes", () => {
    const active = "moderation:42:7:case:11";
    expect(isCurrentModerationScope(active, active, true)).toBe(true);
    expect(
      isCurrentModerationScope(active, "moderation:42:8:case:11", true),
    ).toBe(false);
    expect(
      isCurrentModerationScope(active, "moderation:42:7:case:12", true),
    ).toBe(false);
    expect(isCurrentModerationScope(active, active, false)).toBe(false);
  });

  it("refreshes matching moderation detail and queue before releasing conflict controls", () => {
    const workspace = moderationWorkspaceSource();
    const refreshStart = workspace.indexOf("const refreshResolvedCase");
    const submitStart = workspace.indexOf("const submitResolution");
    const submitEnd = workspace.indexOf("const requestRemoval");
    const refresh = workspace.slice(refreshStart, submitStart);
    const submit = workspace.slice(submitStart, submitEnd);

    expect(refresh).toContain("await invalidateModerationViews(utils)");
    expect(refresh).toMatch(
      /await Promise\.all\(\[\s*detail\.refetch\(\),\s*queue\.refetch\(\)/,
    );
    expect(refresh).toContain("detailResult.error");
    expect(refresh).toContain("queueResult.error");
    expect(refresh).toContain("await invalidatePostFeeds(utils)");
    expect(
      refresh.match(
        /isCurrentCase\(capturedScope, caseId, capturedAuthorityEpoch\)/g,
      ),
    ).toHaveLength(4);

    const conflict = submit.slice(
      submit.indexOf("if (isModerationConflict(caught))"),
      submit.indexOf("if (isConfirmedModerationAuthorityLoss(caught))"),
    );
    expect(conflict).toContain("await refreshResolvedCase(");
    expect(conflict.replace(/\s+/g, "")).toContain(
      "capturedScope,caseId,capturedAuthorityEpoch",
    );
    expect(conflict.replace(/\s+/g, "")).toContain(
      "if(!isCurrentCase(capturedScope,caseId,capturedAuthorityEpoch)){return;",
    );
    const normalizedSubmit = submit.replace(/\s+/g, "").replace(/,\)/g, ")");
    const refreshIndex = normalizedSubmit.indexOf(
      "awaitrefreshResolvedCase(capturedScope,caseId,capturedAuthorityEpoch)",
    );
    expect(refreshIndex).toBeGreaterThan(-1);
    expect(refreshIndex).toBeLessThan(
      normalizedSubmit.indexOf("setPendingDecision(null)"),
    );
    expect(workspace).not.toContain("confirmedNoLongerResolvable");
    expect(workspace).not.toMatch(/reporterId|reporterName/);
  });
});
