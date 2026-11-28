import { apiError } from "./api-error";
import { consumeRateLimit } from "./rate-limit";

/**
 * Per-user throttles for social writes that had none. They use the shared limiter
 * (server/rate-limit.ts: database store in production, memory under test) and refuse the same
 * way DMs and stories do: TOO_MANY_REQUESTS with a plain "slow down" message.
 *
 * Budgets are generous for a person and tight for a script. Every attempt counts, including
 * retries and toggles back, so a client cannot dodge a window by flip-flopping.
 */
export type SocialAction =
  | "post"
  | "comment"
  | "reaction"
  | "share"
  | "save"
  | "membership"
  | "direct-message";

type SocialActionLimit = { limit: number; windowMs: number; message: string };

const MINUTE = 60_000;

export const SOCIAL_ACTION_LIMITS: Readonly<
  Record<SocialAction, SocialActionLimit>
> = {
  post: {
    limit: 20,
    windowMs: 10 * MINUTE,
    message: "You're posting too quickly. Wait a few minutes and try again.",
  },
  comment: {
    limit: 30,
    windowMs: 5 * MINUTE,
    message: "You're commenting too quickly. Wait a moment and try again.",
  },
  reaction: {
    limit: 120,
    windowMs: MINUTE,
    message: "You're reacting too quickly. Wait a moment and try again.",
  },
  share: {
    limit: 30,
    windowMs: 10 * MINUTE,
    message: "You're sharing too quickly. Wait a few minutes and try again.",
  },
  save: {
    limit: 120,
    windowMs: MINUTE,
    message: "You're saving posts too quickly. Wait a moment and try again.",
  },
  membership: {
    limit: 30,
    windowMs: 10 * MINUTE,
    message:
      "You're joining and leaving circles too quickly. Wait a few minutes and try again.",
  },
  // First contact is already capped by the 20-a-day message-request quota in
  // dm-safety-service, so this covers the conversation itself instead.
  "direct-message": {
    limit: 60,
    windowMs: MINUTE,
    message:
      "You're sending messages too quickly. Wait a moment and try again.",
  },
};

/** Counts one attempt for this user; throws TOO_MANY_REQUESTS once over budget. */
export async function assertSocialActionAllowed(
  userId: number,
  action: SocialAction,
  options: { now?: number; environment?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  const rule = SOCIAL_ACTION_LIMITS[action];
  const decision = await consumeRateLimit(
    {
      scope: `social-${action}`,
      key: String(userId),
      limit: rule.limit,
      windowMs: rule.windowMs,
    },
    options,
  );
  if (!decision.allowed) apiError("TOO_MANY_REQUESTS", rule.message);
}
