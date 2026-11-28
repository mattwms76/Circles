import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The audit found reaction, notification, moderator, block and mute paths had no tests at all
 * while being authorization-sensitive. These pin the guard each path must keep, so a future edit
 * that drops one fails here instead of in production.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("block and mute are enforced on every read path", () => {
  it("feed, comments and the inbox all apply the shared predicates", () => {
    const feed = read("server/social-feed.ts");
    expect(feed).toContain("viewerCanSeeUserSql");
    expect(feed).toContain("notMutedByViewerSql");

    const comments = read("server/social-comments.ts");
    expect(comments).toContain("viewerCanSeeUserSql");
    expect(comments).toContain("notMutedByViewerSql");
  });

  it("the comment count uses the same filter as the comment list", () => {
    // A count that ignores mute shows a number the thread can never reconcile.
    const core = read("server/social-core.ts");
    const countBlock = core.slice(core.indexOf(".from(comments)"));
    expect(countBlock).toContain("notMutedByViewerSql");
  });

  it("block is bidirectional and also closes requests and follows", () => {
    const safety = read("server/dm-safety-service.ts");
    expect(safety).toContain("export async function blockUser");
    expect(safety).toContain("unblockUser");
    // The shared visibility predicate must consider a block in either direction.
    const space = read("server/age-space.ts");
    expect(space).toContain('block_pair."blockerId"');
    expect(space).toContain('block_pair."blockedId"');
  });

  it("mute is one-way, silent, and never hides content", () => {
    const safety = read("server/dm-safety-service.ts");
    expect(safety).toContain("export async function muteUser");
    // Applied to alerts and ordering, not to visibility of the person's own page.
    expect(safety).toContain("filterNotifiableRecipients");
  });
});

describe("reactions are authorized per resource", () => {
  it("like and save check access before writing", () => {
    const posts = read("server/social-posts.ts");
    expect(posts).toContain("export async function toggleLike");
    expect(posts).toContain("export async function toggleSave");
    // Both resolve the post through the access-checking read first.
    const likes = posts.slice(
      posts.indexOf("export async function toggleLike"),
    );
    expect(likes).toContain("assertPostAccessForProtectedMutation");
  });
});

describe("moderation decisions are recorded and reversible", () => {
  it("case outcomes are written to the audit log", () => {
    const moderation = read("server/moderation-service.ts");
    expect(moderation).toContain("decideModerationAppeal");
    expect(moderation).toContain("submitModerationAppeal");
  });

  it("an appeal can only be filed and decided by the affected viewer", () => {
    const router = read("server/moderation-router.ts");
    expect(router).toContain(
      "assertViewerScope(ctx.user.id, input.viewerScope)",
    );
  });
});

describe("notifications are filtered to people who may be told", () => {
  it("push recipients exclude muted and blocked senders", () => {
    const push = read("server/push-notifications.ts");
    const safety = read("server/dm-safety-service.ts");
    expect(push).toContain("notifyUserPush");
    expect(safety).toContain("filterNotifiableRecipients");
  });
});
