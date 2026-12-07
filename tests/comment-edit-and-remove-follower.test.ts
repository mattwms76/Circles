import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");
const comments = read("server/social-comments.ts");
const profiles = read("server/social-profiles.ts");
const router = read("server/social-router-posts.ts");
const peopleRouter = read("server/social-router-people.ts");
const connections = read("app/connections/[id].tsx");
const modal = read("components/post-card/post-card-comments-modal.tsx");

describe("comment editing", () => {
  it("lets only the author edit, and not while the comment is reported", () => {
    const body = comments.slice(
      comments.indexOf("export async function editComment"),
    );
    expect(body).toContain('apiError("FORBIDDEN"');
    expect(body.indexOf("row.authorId !== userId")).toBeLessThan(
      body.indexOf("assertPostAccessForProtectedMutation"),
    );
    expect(body).toContain('eq(safetyReports.targetType, "comment")');
    expect(body).toContain('eq(safetyReports.status, "open")');
    expect(body).toContain("post_under_review");
  });

  it("is a mutation, and only the author sees the editor", () => {
    expect(router).toContain("editComment: spaceProcedure");
    expect(modal).toContain("user.id === comment.author.id");
    expect(modal).toContain("CommentEditControls");
  });
});

describe("remove follower", () => {
  it("deletes only the row where the target follows the caller", () => {
    const body = profiles.slice(
      profiles.indexOf("export async function removeFollower"),
    );
    expect(body).toContain("eq(follows.followerId, followerId)");
    expect(body).toContain("eq(follows.followingId, userId)");
    expect(peopleRouter).toContain("removeFollower: spaceProcedure");
  });

  it("is offered only on your own followers list", () => {
    expect(connections).toContain(
      'listKind === "followers" && !!user && user.id === userId',
    );
  });
});
