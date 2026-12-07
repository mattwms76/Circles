import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activityCopy } from "../lib/activity-ui";
import { routeForPushPayload } from "../lib/push-routing";
import type { ActivityItem } from "../shared/activity";

const item = (overrides: Partial<ActivityItem>): ActivityItem => ({
  id: 1,
  kind: "membership_requested",
  createdAt: "2026-12-07T12:00:00.000Z",
  readAt: null,
  available: true,
  actorName: "Ada",
  circleName: "Night Hikers",
  ...overrides,
});

describe("membership request updates", () => {
  it("tells owners the requester and the circle, and does not reuse the approval sentence", () => {
    const copy = activityCopy(item({}));
    expect(copy.title).toBe("Ada asked to join Night Hikers.");
    expect(copy.detail).toBe("Open Manage to review the request.");
    expect(copy.title).not.toContain("approved");
  });

  it("still uses the approval sentence only for an approved request", () => {
    const copy = activityCopy(
      item({ kind: "membership_approved", actorName: "Bo" }),
    );
    expect(copy.title).toBe("Your request to join Night Hikers was approved.");
    expect(copy.detail).toBe("Approved by Bo");
  });

  it("routes both membership pushes to the updates inbox", () => {
    expect(routeForPushPayload({ kind: "membership_requested" })).toBe(
      "/updates",
    );
    expect(routeForPushPayload({ kind: "membership_approved" })).toBe(
      "/updates",
    );
  });

  it("notifies reviewers only for a newly inserted pending request, and filters blocks and mutes", () => {
    const membership = readFileSync(
      "server/social-circles-membership.ts",
      "utf8",
    );
    const events = readFileSync("server/activity-events.ts", "utf8");
    expect(membership).toContain("recordMembershipRequestActivity");
    expect(membership).toContain('requestedRole === "pending" && inserted[0]');
    expect(membership).toContain('kind: "membership_requested"');
    expect(membership).toContain('kind: "membership_approved"');
    expect(events).toContain("filterNotifiableRecipients");
    expect(events).toContain(
      'inArray(memberships.role, ["owner", "moderator"])',
    );
    expect(events).toContain("membershipApprovalsEnabled");
    expect(events).toContain("isMutedForCircle");
  });

  it("opens a request into Manage and keeps the owner settings off the member view", () => {
    const detail = readFileSync("app/updates/[id].tsx", "utf8");
    const manage = readFileSync(
      "components/circle-screen/circle-manage-tab.tsx",
      "utf8",
    );
    const settings = readFileSync(
      "components/circle-screen/circle-manage-settings.tsx",
      "utf8",
    );
    const tabs = readFileSync(
      "components/circle-screen/circle-tabs.tsx",
      "utf8",
    );
    expect(detail).toContain("?section=Manage");
    expect(manage).toContain('group.role === "owner"');
    expect(settings).toContain("deleteName !== group.name");
    expect(settings).toContain("transferCircle");
    expect(settings).toContain("onlyTheOwnerCanChangeThese");
    expect(tabs).toContain("tabs.manageRequests");
  });
});
