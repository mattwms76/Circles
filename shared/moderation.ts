import type { RemovedContentHold } from "./removed-content-hold";
import type { Post } from "./social";

export const MODERATION_PAGE_DEFAULT = 20;
export const MODERATION_PAGE_MAX = 50;
export const MODERATION_NOTE_MAX = 500;
export const MODERATION_REASONS_MAX = 20;
export const MODERATION_HISTORY_MAX = 20;
export type ModerationDecision = "keep" | "remove";
/** Current ordinary-content availability, not a promise inferred from appeal status. */
export type ModerationContentOutcome = "restored" | "unavailable" | "unknown";
export type ModerationStatus = "open" | "kept" | "removed";
export type ModerationFilter = "open" | "resolved" | "pending_appeals";
export type ModerationScope = { circleId: number; viewerScope: number };
export type ModerationCursor = { id: number };
export type ModerationReason = { reason: string; count: number };
export type ModerationReviewer = { id: number; name: string };
export type ModerationAction = {
  id: number;
  decision: ModerationDecision;
  note: string;
  reviewer: ModerationReviewer | null;
  createdAt: string;
};
export type ModerationCase = {
  id: number;
  circleId: number;
  postId: number | null;
  status: ModerationStatus;
  reportCount: number;
  createdAt: string;
  lastReportedAt: string;
  resolvedAt: string | null;
  /** Optional for legacy DTOs; server supplies the persisted appeal status. */
  appealStatus?: ModerationAppealStatus | null;
  canResolve: boolean;
  blockedReason: "self_review" | "resolved" | null;
};
export type ModerationPage = ModerationScope & {
  items: ModerationCase[];
  nextCursor: ModerationCursor | null;
};
export type ModerationDetail = ModerationScope & {
  item: ModerationCase;
  post: Post | null;
  reasons: ModerationReason[];
  history: ModerationAction[];
  appeal: ModerationAppeal | null;
  /** The 90-day hold on a removed post; null when not removed or not yet tracked. */
  hold: RemovedContentHold | null;
  /** Optional for legacy DTOs. Only supplied for an overturned appeal. */
  contentOutcome?: ModerationContentOutcome;
};
export type ModerationResolution = ModerationScope & {
  caseId: number;
  decision: ModerationDecision;
  note: string;
};
export const MODERATION_APPEAL_REASON_MAX = 500;
export const MODERATION_APPEAL_NOTE_MAX = 500;
export type ModerationAppealStatus = "pending" | "upheld" | "overturned";
export type ModerationAppealDecision = "uphold" | "overturn";
export type ModerationAppeal = {
  id: number;
  caseId: number;
  status: ModerationAppealStatus;
  reason: string;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
};
export type ModerationAppealInput = ModerationScope & {
  caseId: number;
  reason: string;
};
export type ModerationAppealDecisionInput = ModerationScope & {
  caseId: number;
  decision: ModerationAppealDecision;
  note: string;
};

/** Notes use Unicode code-point length; blank optional notes normalize to empty. */
export function moderationNote(value: string): string {
  return value.trim();
}
export function moderationTextLength(value: string): number {
  return Array.from(value).length;
}
