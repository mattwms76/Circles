import { describe, expect, it } from "vitest";
import { activityCopy } from "../lib/activity-ui";
import { routeForPushPayload } from "../lib/push-routing";
import { ACTIVITY_KINDS } from "../shared/activity";
import { readFileSync } from "node:fs";
import path from "node:path";

const item = {
  id: 1,
  createdAt: "2026-12-08T00:00:00.000Z",
  readAt: null,
  available: true,
  actorName: "Ari",
  circleName: null,
} as const;

describe("MSG-09 message request routing", () => {
  it("registers message-request activity kinds", () => {
    expect(ACTIVITY_KINDS).toContain("message_request");
    expect(ACTIVITY_KINDS).toContain("message_request_accepted");
  });

  it("copies and routes an incoming request to the sender", () => {
    const copy = activityCopy({ ...item, kind: "message_request" });
    expect(copy.title).toContain("Ari");
    expect(copy.detail.toLowerCase()).toMatch(/profile|respond/);
    expect(
      routeForPushPayload({ kind: "message_request", senderId: "3" }),
    ).toBe("/person/3");
  });

  it("copies and routes an accepted request to the conversation", () => {
    const copy = activityCopy({ ...item, kind: "message_request_accepted" });
    expect(copy.title.toLowerCase()).toMatch(/accepted/);
    expect(
      routeForPushPayload({
        kind: "message_request_accepted",
        conversationId: "12",
      }),
    ).toBe("/chat/12");
  });

  it("ships an owner-gated migration for the new activity kinds", () => {
    const sql = readFileSync(
      path.join(
        process.cwd(),
        "operations/migrations/0073_circles_message_request_activity_kinds.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("DBPOLICY_OWNER_APPROVED_V1");
    expect(sql).toContain("'message_request'");
    expect(sql).toContain("'message_request_accepted'");
    expect(sql).toMatch(/PREPARED ONLY|not applied live/i);
  });
});
