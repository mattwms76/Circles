import { readFileSync } from "node:fs";
import path from "node:path";
import { moduleFamilySource } from "./helpers/social-source";
import { describe, expect, it } from "vitest";
import { appRouter } from "../server/routers";

/** Phase 2 correctness items: appeal reconciliation, live chat moderation, member audit trail. */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const procedures = appRouter._def.procedures as Record<string, unknown>;

describe("live chat can be moderated", () => {
  it("exposes a removal procedure", () => {
    expect(Boolean(procedures["live.removeChat"])).toBe(true);
  });

  it("restricts removal to the host or a circle moderator", () => {
    const handlers = read("server/live-handlers-chat.ts");
    const remove = handlers.slice(
      handlers.indexOf("export async function handleLiveRemoveChat"),
    );
    expect(remove).toContain("stream.hostId === ctx.user.id");
    expect(remove).toContain("canModerateCircle");
    expect(remove).toContain("forbidden(");
  });

  it("deletes the row so the text stops being served", () => {
    const handlers = read("server/live-handlers-chat.ts");
    const remove = handlers.slice(
      handlers.indexOf("export async function handleLiveRemoveChat"),
    );
    expect(remove).toContain("delete(liveChat)");
    // Scoped to the stream, so a chat id from another stream cannot be removed.
    expect(remove).toContain("eq(liveChat.streamId, input.streamId)");
  });
});

describe("member management leaves an audit trail", () => {
  it("records role changes, removals and lifted bans", () => {
    const service = moduleFamilySource("social-circles");
    expect(service).toContain(
      'action: role === "moderator" ? "role_granted" : "role_revoked"',
    );
    expect(service).toContain('action: "member_removed"');
    expect(service).toContain('action: "ban_lifted"');
  });

  it("is optional schema, so deploying before 0049 cannot fail a role change", () => {
    const service = moduleFamilySource("social-circles");
    const recorder = service.slice(
      service.indexOf("async function recordMemberAudit"),
    );
    expect(recorder).toContain("to_regclass");
    expect(recorder).toContain("return;");
  });

  it("declares the table in a guarded, prepared migration", () => {
    const sql = read("operations/migrations/0049_circles_member_audit.sql");
    expect(sql).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS circles_app."circleMemberAudit"',
    );
    // Append-only: no UPDATE or DELETE grant.
    expect(sql).toContain("GRANT SELECT, INSERT ON TABLE");
    expect(sql).not.toContain(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."circleMemberAudit"',
    );
  });
});
