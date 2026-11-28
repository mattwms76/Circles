import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  invalidateCircleMembershipViews,
  type CircleMembershipQueryUtils,
} from "../lib/source-query-invalidation";

function makeUtils(rejected = new Set<string>()) {
  const calls: string[] = [];
  const p = (name: string) => ({
    invalidate: async () => {
      calls.push(name);
      if (rejected.has(name)) throw new Error(`synthetic ${name}`);
    },
  });
  const utils: CircleMembershipQueryUtils = {
    social: {
      feed: p("social.feed"),
      feedPage: p("social.feedPage"),
      circle: p("social.circle"),
      circles: p("social.circles"),
      circlesPage: p("social.circlesPage"),
      members: p("social.members"),
      membersPage: p("social.membersPage"),
      profile: p("social.profile"),
      profiles: p("social.profiles"),
      profilesPage: p("social.profilesPage"),
      conversations: p("social.conversations"),
      conversationsPage: p("social.conversationsPage"),
    },
    circleHome: { get: p("circleHome.get") },
    moderation: { list: p("moderation.list"), detail: p("moderation.detail") },
  };
  return { calls, utils };
}

describe("join/leave invalidation", () => {
  it("refreshes feeds and circle detail, not only directories", async () => {
    const { calls, utils } = makeUtils();
    await invalidateCircleMembershipViews(utils);
    expect(calls.sort()).toEqual(
      [
        "circleHome.get",
        "social.circle",
        "social.circles",
        "social.circlesPage",
        "social.feed",
        "social.feedPage",
        "social.members",
        "social.membersPage",
      ].sort(),
    );
  });

  it("still runs every invalidation when one rejects", async () => {
    const { calls, utils } = makeUtils(new Set(["social.circles"]));
    await expect(
      invalidateCircleMembershipViews(utils),
    ).resolves.toBeUndefined();
    expect(calls).toContain("social.feedPage");
  });

  it.each([
    "components/circle-card.tsx",
    "components/app-shell.tsx",
    "hooks/circle-screen/use-circle-membership.ts",
    "app/onboarding.tsx",
  ])("%s uses the membership invalidation policy", (file) => {
    const source = readFileSync(file, "utf8");
    expect(source).toContain("invalidateCircleMembershipViews(utils)");
    expect(source).not.toMatch(/invalidateCircleDirectories\(utils\)/);
  });

  it("mute/unmute invalidates both feed generations", () => {
    const source = readFileSync("components/safety-actions.tsx", "utf8");
    expect(source).toContain("invalidatePostFeeds(utils)");
    expect(source).not.toContain("utils.social.feedPage.invalidate()");
  });
});
