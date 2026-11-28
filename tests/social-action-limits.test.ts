import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  assertSocialActionAllowed,
  SOCIAL_ACTION_LIMITS,
  type SocialAction,
} from "../server/social-action-limits";
import { resetRateLimitsForTests } from "../server/rate-limit";

// The real limiter with its in-memory store (RATE_LIMIT_STORE=memory under vitest); nothing mocked.
const memory = {
  environment: {
    RATE_LIMIT_STORE: "memory",
    NODE_ENV: "test",
  } as NodeJS.ProcessEnv,
};
const actions = Object.keys(SOCIAL_ACTION_LIMITS) as SocialAction[];

beforeEach(() => resetRateLimitsForTests());

describe.each(actions)("%s throttle", (action) => {
  const rule = SOCIAL_ACTION_LIMITS[action];

  it("allows the budget, then refuses with TOO_MANY_REQUESTS and its message", async () => {
    const now = 1_000_000;
    for (let i = 0; i < rule.limit; i++)
      await assertSocialActionAllowed(7, action, { ...memory, now });
    await expect(
      assertSocialActionAllowed(7, action, { ...memory, now }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: rule.message,
    });
  });

  it("is per user and per action, and recovers after the window", async () => {
    const now = 2_000_000;
    for (let i = 0; i <= rule.limit; i++)
      await assertSocialActionAllowed(8, action, { ...memory, now }).catch(
        () => undefined,
      );
    await expect(
      assertSocialActionAllowed(9, action, { ...memory, now }),
    ).resolves.toBeUndefined();
    const other = actions.find((a) => a !== action)!;
    await expect(
      assertSocialActionAllowed(8, other, { ...memory, now }),
    ).resolves.toBeUndefined();
    await expect(
      assertSocialActionAllowed(8, action, {
        ...memory,
        now: now + rule.windowMs,
      }),
    ).resolves.toBeUndefined();
  });
});

describe("social router wiring", () => {
  const source = readFileSync("server/social-router.ts", "utf8");
  const procedureBody = (name: string) => {
    const start = source.indexOf(`\n  ${name}: spaceProcedure`);
    expect(start, name).toBeGreaterThan(-1);
    const next = source.indexOf(": spaceProcedure", start + name.length + 20);
    return source.slice(start, next);
  };
  it.each([
    ["comment", "comment"],
    ["createPost", "post"],
    ["likePost", "reaction"],
    ["sharePost", "share"],
    ["savePost", "save"],
    ["joinCircle", "membership"],
    ["leaveCircle", "membership"],
    ["setMembership", "membership"],
    ["openDirect", "open-direct"],
  ])("%s is throttled as %s before it writes", (procedure, action) => {
    expect(procedureBody(procedure)).toContain(
      `await assertSocialActionAllowed(ctx.user.id, "${action}")`,
    );
  });
});
