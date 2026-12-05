import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVITY_KINDS } from "../shared/activity";
import { moderationInternals } from "../server/moderation-service";
import { moderationWorkspaceSource } from "./helpers/moderation-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("moderation appeal validation", () => {
  const base = { circleId: 42, viewerScope: 7, caseId: 9 };

  it("requires a non-blank reason within the limit", () => {
    expect(
      moderationInternals.normalizeAppeal({ ...base, reason: "  Not spam  " }),
    ).toEqual({ circleId: 42, caseId: 9, reason: "Not spam" });
    expect(() =>
      moderationInternals.normalizeAppeal({ ...base, reason: "   " }),
    ).toThrow(/required/i);
    expect(() =>
      moderationInternals.normalizeAppeal({
        ...base,
        reason: "x".repeat(501),
      }),
    ).toThrow(/too long/i);
  });

  it("accepts only uphold/overturn appeal decisions", () => {
    expect(
      moderationInternals.normalizeAppealDecision({
        ...base,
        decision: "overturn",
        note: "",
      }),
    ).toEqual({ circleId: 42, caseId: 9, decision: "overturn", note: "" });
    expect(() =>
      moderationInternals.normalizeAppealDecision({
        ...base,
        decision: "remove" as never,
        note: "",
      }),
    ).toThrow(/Invalid appeal decision/);
  });
});

describe("moderation v2 wiring", () => {
  it("adds the three moderation activity kinds", () => {
    expect(ACTIVITY_KINDS).toContain("moderation_post_removed");
    expect(ACTIVITY_KINDS).toContain("moderation_appeal_received");
    expect(ACTIVITY_KINDS).toContain("moderation_appeal_decided");
  });

  it("notifies the author on removal and routes appeals through the workspace", () => {
    const service = read("server/moderation-service.ts");
    expect(service).toContain("recordModerationRemovalActivity");
    expect(service).toContain("recordModerationAppealReceivedActivity");
    expect(service).toContain("recordModerationAppealDecidedActivity");
    expect(service).toContain("Only the removed post's author can appeal");
    const router = read("server/moderation-router.ts");
    expect(router).toContain("submitAppeal");
    expect(router).toContain("decideAppeal");
    const migration = read("operations/migrations/0035_moderation_appeals.sql");
    expect(migration).toContain("PREPARED ONLY");
    expect(migration).toContain('"moderationAppeals"');
    const workspace = moderationWorkspaceSource();
    expect(workspace).toContain("AppealSection");
    const updatesDetail = sourceWithDataHooks("app/updates/[id].tsx");
    expect(updatesDetail).toContain("ModerationTargetCard");
  });
});

describe("D6 safe current ordinary-content outcome derivation", () => {
  it("requires a current authorized post read, never just an overturned status", async () => {
    const { readAppealContentOutcome } =
      await import("../server/content-removal");
    const post = { id: 9401 } as import("../shared/social").Post;
    expect(await readAppealContentOutcome(async () => post)).toEqual({
      post,
      contentOutcome: "restored",
    });
    expect(await readAppealContentOutcome(async () => null)).toEqual({
      post: null,
      contentOutcome: "unavailable",
    });
    expect(
      await readAppealContentOutcome(async () => {
        throw new Error("private operational diagnostic");
      }),
    ).toEqual({ post: null, contentOutcome: "unknown" });
  });
  it("both role DTOs reuse the safe read boundary without adding private content to author activity", () => {
    const service = read("server/moderation-service.ts");
    const activity = read("server/activity-service.ts");
    expect(service).toContain("readAppealContentOutcome(readPost)");
    expect(service).toContain(
      "getModerationPostTarget(tx, viewerId, row.postId, row.circleId)",
    );
    expect(activity).toContain(
      "getActivityPostTarget(viewerId, modCase.postId, item.circleId)",
    );
    expect(activity).toContain("contentOutcome: availability.contentOutcome");
    expect(activity).not.toContain("post: availability.post");
  });
  it("author and reviewer service normalization uses trim and Unicode code points identically", () => {
    const base = { circleId: 42, viewerScope: 7, caseId: 9 };
    const valid = ` \n${"😀".repeat(500)} \r\n`;
    expect(
      moderationInternals.normalizeAppeal({ ...base, reason: valid }).reason,
    ).toBe("😀".repeat(500));
    expect(
      moderationInternals.normalizeAppealDecision({
        ...base,
        decision: "overturn",
        note: valid,
      }).note,
    ).toBe("😀".repeat(500));
    expect(() =>
      moderationInternals.normalizeAppealDecision({
        ...base,
        decision: "overturn",
        note: "😀".repeat(501),
      }),
    ).toThrow(/too long/);
    const combining = "e\u0301".repeat(250);
    expect(
      moderationInternals.normalizeAppeal({ ...base, reason: combining })
        .reason,
    ).toBe(combining);
  });
});
