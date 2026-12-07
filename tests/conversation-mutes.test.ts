import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");
const migration = read(
  "operations/migrations/0066_circles_conversation_mutes.sql",
);
const thread = read("server/social-messages-thread.ts");
const service = read("server/conversation-mutes.ts");

describe("conversation mutes", () => {
  it("defines an owner-approved table with row security and runtime grants", () => {
    expect(migration).toContain("APPLIED live on 7 Dec 2026");
    expect(migration).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(migration).toContain(
      'CREATE TABLE IF NOT EXISTS circles_app."conversationMutes"',
    );
    expect(migration).toContain("FORCE ROW LEVEL SECURITY");
    expect(migration).toContain("TO circles_app_runtime");
  });

  it("skips only the push, never the realtime update, for muted people", () => {
    const loop = thread.slice(
      thread.indexOf("const muted = await mutedUserIds"),
    );
    expect(loop.indexOf("publishRealtime")).toBeLessThan(
      loop.indexOf("muted.has(other.userId)"),
    );
    expect(loop.indexOf("muted.has(other.userId)")).toBeLessThan(
      loop.indexOf("notifyUserPush"),
    );
  });

  it("treats a missing table as nobody muted, and refuses to mute", () => {
    expect(service).toContain('"42P01"');
    expect(service).toContain("return new Set()");
    expect(service).toContain("PRECONDITION_FAILED");
  });
});
