import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../server/_core/context";
vi.mock("../server/age-gate", () => import("./helpers/age-gate-test-double"));
const calls = vi.hoisted(() => ({
  action: vi.fn(async () => ({ success: true })),
}));
vi.mock("../server/social-service", () => ({
  removeMember: calls.action,
  createComment: calls.action,
  createPost: calls.action,
  deletePost: calls.action,
  getPostPublicationStatus: calls.action,
  listCommentsPage: calls.action,
  recordPostShare: calls.action,
  reportPost: calls.action,
  toggleLike: calls.action,
  toggleSave: calls.action,
}));
vi.mock("../server/content-removal", () => ({
  deleteComment: calls.action,
  deleteMessage: calls.action,
}));
vi.mock("../server/safety-service", () => ({
  submitSafetyReport: calls.action,
  listSafetyQueue: calls.action,
  resolveSafetyReport: calls.action,
  restoreContent: calls.action,
  suspendAccount: calls.action,
  takedownContent: calls.action,
  unsuspendAccount: calls.action,
}));
const { socialPostProcedures } = await import("../server/social-router-posts");
const { socialSafetyProcedures } =
  await import("../server/social-router-safety");
const { socialCircleProcedures } =
  await import("../server/social-router-circles");
const { safetyRouter } = await import("../server/safety-router");
const { router } = await import("../server/_core/trpc");
const fixtureRouter = router({
  removeMember: socialCircleProcedures.removeMember,
  ...socialPostProcedures,
  deleteComment: socialSafetyProcedures.deleteComment,
  deleteMessage: socialSafetyProcedures.deleteMessage,
  safety: safetyRouter,
});
function context(): TrpcContext {
  const now = new Date();
  return {
    user: {
      id: 7,
      openId: "synthetic-affinity",
      name: null,
      email: null,
      loginMethod: null,
      role: "user",
      createdAt: now,
      updatedAt: now,
      lastSignedIn: now,
    },
    req: {} as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}
beforeEach(() => calls.action.mockClear());
describe("scoped moderation transport affinity (router unit, fixture authentication)", () => {
  it("rejects stale initiating actors before report/delete/reaction/content service calls", async () => {
    const caller = fixtureRouter.createCaller(context());
    const requests = [
      () => caller.removeMember({ circleId: 1, userId: 2, viewerScope: 8 }),
      () =>
        caller.likePost({
          postId: 1,
          liked: true,
          kind: "support",
          viewerScope: 8,
        }),
      () => caller.deletePost({ postId: 1, viewerScope: 8 }),
      () => caller.deleteComment({ commentId: 1, viewerScope: 8 }),
      () => caller.deleteMessage({ messageId: 1, viewerScope: 8 }),
      () => caller.report({ postId: 1, reason: "Spam", viewerScope: 8 }),
      () =>
        caller.safety.report({
          targetType: "story",
          targetId: 1,
          reason: "Spam or scam",
          viewerScope: 8,
        }),
      () => caller.commentsPage({ postId: 1, viewerScope: 8 }),
    ];
    for (const request of requests)
      await expect(request()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(calls.action).not.toHaveBeenCalled();
  });
  it("forwards only the authenticated actor and chosen kind/reason, preserving legacy callers", async () => {
    const caller = fixtureRouter.createCaller(context());
    await caller.likePost({
      postId: 1,
      liked: true,
      kind: "celebrate",
      viewerScope: 7,
    });
    expect(calls.action).toHaveBeenLastCalledWith(7, 1, true, "celebrate");
    await caller.deleteMessage({ messageId: 2 });
    expect(calls.action).toHaveBeenLastCalledWith(7, 2);
  });
});
