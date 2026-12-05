import type { ModerationContentOutcome } from "../shared/moderation";
import { moderationNote, moderationTextLength } from "../shared/moderation";
import { d6Copy } from "./design-d6-copy";

/** Status alone never proves restoration, purge, membership or read authority. */
export function overturnedAppealCopy(
  outcome?: ModerationContentOutcome,
  confirmedPurged = false,
): string {
  if (confirmedPurged) return d6Copy("appealPurged");
  if (outcome === "restored") return d6Copy("appealRestored");
  if (outcome === "unavailable") return d6Copy("appealUnavailable");
  return d6Copy("appealUnknown");
}

export function appealDraftState(value: string, max: number) {
  const normalized = moderationNote(value);
  const count = moderationTextLength(normalized);
  return {
    normalized,
    count,
    overLimit: count > max,
    excess: Math.max(0, count - max),
  };
}
