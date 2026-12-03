/**
 * Removed content is held, hidden from everyone, for REMOVED_CONTENT_HOLD_DAYS after removal.
 * During the hold the author can appeal and the removal can be reversed. Afterwards (and once no
 * appeal is pending) the content and its stored media are permanently deleted; the takedown row
 * stays as a tombstone with `purgedAt` set. Migration 0060 holds the same number as its default.
 */
export const REMOVED_CONTENT_HOLD_DAYS = 90;

export const REMOVED_CONTENT_HOLD_MS = REMOVED_CONTENT_HOLD_DAYS * 86_400_000;

/** Takedown target types the purge actually deletes. Comments, messages and streams stay held. */
export const PURGEABLE_TAKEDOWN_TARGET_TYPES = ["post", "story"] as const;

/** The hold state of a removal, as the server reports it to the app. ISO timestamps. */
export type RemovedContentHold = {
  purgeAfter: string;
  purgedAt: string | null;
};

export function removedContentPurgeAfter(removedAt: Date): Date {
  return new Date(removedAt.getTime() + REMOVED_CONTENT_HOLD_MS);
}

function timeOf(value: string | Date): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/** True while the content is held and its appeal window is still open. */
export function isRemovedContentAppealOpen(
  hold: RemovedContentHold | null,
  now: Date = new Date(),
): boolean {
  if (!hold || hold.purgedAt !== null) return false;
  const deadline = timeOf(hold.purgeAfter);
  return Number.isFinite(deadline) && now.getTime() < deadline;
}

/** Whole days left in the hold, rounded up; 0 once due or purged. */
export function removedContentHoldDaysLeft(
  hold: RemovedContentHold | null,
  now: Date = new Date(),
): number {
  if (!hold || hold.purgedAt !== null) return 0;
  const deadline = timeOf(hold.purgeAfter);
  if (!Number.isFinite(deadline)) return 0;
  return Math.max(0, Math.ceil((deadline - now.getTime()) / 86_400_000));
}
