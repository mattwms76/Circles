import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appRouter } from "../server/routers";

/**
 * Contracts for the audit-remediation surface: removal that sticks, recorded shares, ephemeral
 * typing, and more than one reaction kind. Each new capability is asserted where it matters —
 * registration, the guard, and the migration that backs it.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const procedures = appRouter._def.procedures as Record<string, unknown>;

describe("removal is a ban", () => {
  it("records the ban in the same transaction that deletes the membership", () => {
    const service = read("server/social-circles.ts");
    const remove = service.slice(
      service.indexOf("export async function removeMember"),
      service.indexOf("export async function unbanCircleMember"),
    );
    expect(remove).toContain("insert(circleBans)");
    expect(remove).toContain("delete(memberships)");
  });

  it("refuses a join while a ban exists", () => {
    const service = read("server/social-circles.ts");
    const start = service.indexOf("export async function setCircleMembership");
    const join = service.slice(
      start,
      service.indexOf("export async function", start + 10),
    );
    expect(join).toContain("isBannedFromCircle(tx, userId, circleId)");
    expect(join).toContain("cannot rejoin");
    // The shared check is the one that actually reads the ban table.
    const core = read("server/social-core.ts");
    const check = core.slice(
      core.indexOf("export async function isBannedFromCircle"),
    );
    expect(check).toContain("from(circleBans)");
  });

  it("lets an owner or moderator lift a ban", () => {
    expect(Boolean(procedures["social.unbanMember"])).toBe(true);
    const service = read("server/social-circles.ts");
    const unban = service.slice(
      service.indexOf("export async function unbanCircleMember"),
      service.indexOf("export async function approveMember"),
    );
    expect(unban).toContain("canModerateCircle");
  });
});

describe("shares are recorded", () => {
  it("exposes a share procedure authorized like any other post write", () => {
    expect(Boolean(procedures["social.sharePost"])).toBe(true);
    const posts = read("server/social-posts.ts");
    const share = posts.slice(
      posts.indexOf("export async function recordPostShare"),
    );
    expect(share).toContain("assertPostAccessForProtectedMutation");
    // Bounded per person per day so the count cannot be inflated by repeated taps.
    expect(share).toContain("24 * 60 * 60 * 1000");
  });

  it("only counts a share after the sheet completed", () => {
    const bar = read("components/post-card/post-card-action-bar.tsx");
    const shareBlock = bar.slice(bar.indexOf("await Share.share"));
    // recordShare comes after the await, inside the try.
    expect(shareBlock.indexOf("recordShare()")).toBeGreaterThan(0);
  });
});

describe("typing is ephemeral", () => {
  it("rides the realtime bus instead of a table", () => {
    const bus = read("server/realtime-bus.ts");
    expect(bus).toContain('type: "typing"');
    const messages = read("server/social-messages.ts");
    const typing = messages.slice(
      messages.indexOf("export async function broadcastTyping"),
    );
    expect(typing).toContain("publishRealtime");
    // Never persisted: no insert into a typing table.
    expect(typing).not.toContain(".insert(");
    // And never carries draft text.
    expect(typing).not.toContain("text:");
  });

  it("will not reveal a conversation to someone who cannot read it", () => {
    const messages = read("server/social-messages.ts");
    const typing = messages.slice(
      messages.indexOf("export async function broadcastTyping"),
    );
    expect(typing).toContain("assertConversationAccess");
  });
});

describe("reaction kinds", () => {
  it("accepts more than like and defaults to like for older callers", () => {
    const router = read("server/social-router.ts");
    expect(router).toContain(
      'z.enum(["like", "love", "celebrate", "support"]).optional()',
    );
    const posts = read("server/social-posts.ts");
    // A second reaction replaces the kind rather than stacking a row.
    expect(posts).toContain("onConflictDoUpdate");
  });

  it("declares the new kinds in a guarded, prepared migration", () => {
    const sql = read("operations/migrations/0048_circles_reaction_kinds.sql");
    expect(sql).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(sql).toContain("ADD VALUE IF NOT EXISTS 'love'");
    // ALTER TYPE cannot run inside a transaction block.
    expect(sql).not.toContain("BEGIN;");
  });

  it("declares bans and shares in a guarded, prepared migration", () => {
    const sql = read("operations/migrations/0047_circles_bans_and_shares.sql");
    expect(sql).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS circles_app."circleBans"',
    );
    expect(sql).toContain(
      'CREATE TABLE IF NOT EXISTS circles_app."postShares"',
    );
    expect(sql).toContain("GRANT");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  });
});
