export const CIRCLE_INVITE_CODE_MIN = 8;
export const CIRCLE_INVITE_CODE_MAX = 32;
export const CIRCLE_INVITE_DEFAULT_MAX_USES = 50;
export const CIRCLE_INVITE_MAX_USES_CAP = 500;
/** Invites last seven days unless a shorter window is requested. */
export const CIRCLE_INVITE_DEFAULT_TTL_HOURS = 24 * 7;
export const CIRCLE_INVITE_MAX_TTL_HOURS = 24 * 30;

export type CircleInvitePreview = {
  code: string;
  circleId: number;
  circleName: string;
  privacy: "public" | "private";
  expiresAt: string;
  remainingUses: number;
  /** True when the viewer is already an approved member. */
  alreadyJoined: boolean;
};

export type CircleInviteCreated = {
  code: string;
  circleId: number;
  expiresAt: string;
  maxUses: number;
  /** Absolute path the app opens for this invite. */
  path: string;
};

export function circleInvitePath(code: string): string {
  return `/invite/${encodeURIComponent(code)}`;
}
