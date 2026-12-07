import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("post media descriptions", () => {
  it("defines a guarded table that mirrors the applied migration", () => {
    const migration = read(
      "operations/migrations/0068_circles_post_media_alts.sql",
    );
    expect(migration).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(migration).toContain(
      'CREATE TABLE IF NOT EXISTS circles_app."postMediaAlts"',
    );
    expect(migration).toContain("FORCE ROW LEVEL SECURITY");
    expect(migration).toContain("circles_app_deny_anon_authenticated");
  });

  it("is only written by the author through editPost, and only for a post with media", () => {
    const posts = read("server/social-posts.ts");
    const body = posts.slice(posts.indexOf("export async function editPost"));
    expect(body.indexOf("post.authorId !== userId")).toBeLessThan(
      body.indexOf("savePostMediaAlt(tx"),
    );
    expect(body).toContain("Only a post with a photo or video has one");
  });

  it("probes for the table so code can ship before the migration", () => {
    const service = read("server/post-media-alts.ts");
    expect(service).toContain("to_regclass");
    expect(service).toContain(
      "if (!(await postMediaAltsReady(db))) return null;",
    );
  });

  it("prefers the author's description over the generic label", () => {
    const hook = read("hooks/post-card/use-post-card-comment-access.ts");
    expect(hook).toContain("post.mediaAlt ||");
  });
});
