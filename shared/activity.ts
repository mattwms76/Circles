import type { RemovedContentHold } from "./removed-content-hold";
import type { ModerationAction, ModerationAppeal } from "./moderation";
import type { Post } from "./social";

export const ACTIVITY_ID_MAX = 2_147_483_647;
export const ACTIVITY_PAGE_DEFAULT = 20;
export const ACTIVITY_PAGE_MAX = 40;
export const ACTIVITY_KINDS = [
  "comment_on_your_post",
  "membership_requested",
  "membership_approved",
  "moderation_post_removed",
  "moderation_appeal_received",
  "moderation_appeal_decided",
  "message_request",
  "message_request_accepted",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export type ActivityCursor = { beforeId: number };
export type ActivityItem = {
  id: number;
  kind: ActivityKind;
  createdAt: string;
  readAt: string | null;
  available: boolean;
  actorName: string | null;
  circleName: string | null;
};
export type ActivityPage = {
  viewerId: number;
  items: ActivityItem[];
  nextCursor: ActivityCursor | null;
};
export type ActivityUnread = {
  viewerId: number;
  count: number;
  throughId: number;
};
export type ActivityPreferences = {
  viewerId: number;
  commentsEnabled: boolean;
  membershipApprovalsEnabled: boolean;
  circle: { id: number; name: string; muted: boolean } | null;
};
export type ActivityTarget = {
  viewerId: number;
  activityId: number;
  target:
    | { type: "post"; post: Post }
    | { type: "circle"; circleId: number; section?: "Manage" }
    | {
        type: "moderation";
        caseId: number;
        circleId: number;
        canAppeal: boolean;
        appealStatus: "pending" | "upheld" | "overturned" | null;
        /** Author-visible appeal row; null when none has been filed. */
        appeal: ModerationAppeal | null;
        /** Case decisions the author may see (reviewer identity stripped). */
        history: ModerationAction[];
        /** The 90-day hold on the removed post; null when not tracked. */
        hold: RemovedContentHold | null;
      }
    | { type: "person"; userId: number }
    | { type: "conversation"; conversationId: number }
    | null;
};
export type ActivityWriteResult = { viewerId: number; success: true };

/** Scope is an affinity check; actual identity always comes from the protected context. */
export type ActivityScope = { viewerScope?: number };
export type ActivityListInput = ActivityScope & {
  limit?: number;
  cursor?: ActivityCursor;
};
export type ActivityPreferencesInput = ActivityScope & { circleId?: number };
export type ActivityCategoryPatch = ActivityScope & {
  commentsEnabled?: boolean;
  membershipApprovalsEnabled?: boolean;
};
export type ActivityCirclePatch = ActivityScope & {
  circleId: number;
  muted: boolean;
};
