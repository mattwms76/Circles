/** 32 cryptographically random bytes, encoded as unpadded base64url. No email authority. */
export const CIRCLE_INVITE_TOKEN_BYTES = 32;
export const CIRCLE_INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const CIRCLE_INVITE_MIN_TTL_SECONDS = 300;
export const CIRCLE_INVITE_MAX_TTL_SECONDS = 7 * 24 * 60 * 60;
export const CIRCLE_INVITE_DEFAULT_TTL_SECONDS = 24 * 60 * 60;
export const CIRCLE_INVITE_MAX_USES = 100;
export const CIRCLE_INVITE_DEFAULT_USES = 10;
export const CIRCLE_INVITE_ACTIVE_LIMIT = 25;
export function isCircleInviteToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 43 &&
    CIRCLE_INVITE_TOKEN_PATTERN.test(value)
  );
}
export function circleInvitePath(token: string): string {
  if (!isCircleInviteToken(token)) throw new Error("Invalid invitation token");
  return `/invite/${token}`;
}
export function circleInviteDeepLink(token: string): string {
  return `circles://${circleInvitePath(token).slice(1)}`;
}
export type CircleInviteCreateInput = {
  circleId: number;
  expiresInSeconds?: number;
  maxUses?: number;
};
export type CircleInviteTokenInput = {
  token: string;
  viewerScope?: number | null;
};
export type CircleInviteRevokeInput = { circleId: number; inviteId: number };
export type CircleInviteCreated = {
  inviteId: number;
  circleId: number;
  token: string;
  expiresAt: string;
  maxUses: number;
  path: string;
  deepLink: string;
};
export type CircleInvitePreview =
  | { status: "unavailable" }
  | { status: "authentication_required" | "age_required" }
  | {
      status: "ready";
      circle: {
        id: number;
        name: string;
        description: string;
        category: string;
        image: string;
        color: string;
        privacy: "public" | "private";
      };
      expiresAt: string;
      action: "join" | "request_approval" | "already_member" | "pending";
    };
export type CircleInviteAccepted = {
  circleId: number;
  role: "owner" | "moderator" | "member" | "pending" | null;
  joined: boolean;
  outcome: "joined" | "pending" | "no_longer_member";
};

/** Managers can recover IDs for revocation after navigation/ambiguous issue responses; never token plaintext. */
export type CircleInviteSummary = {
  inviteId: number;
  circleId: number;
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revokedAt: string | null;
};
export type CircleInvitesPage = {
  items: CircleInviteSummary[];
  nextCursor: number | null;
  hasMore: boolean;
};
