/** Reasons offered when reporting. The server stores the chosen label; it never trusts a client "severity". */
export const REPORT_REASONS = [
  "Harassment or bullying",
  "Sexual or inappropriate content",
  "Child safety concern",
  "Hate or violence",
  "Spam or scam",
  "Something else",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

/** What a safety report can point at. The database schema re-exports this list. */
export const REPORT_TARGET_TYPES = [
  "post",
  "comment",
  "message",
  "user",
  "live_stream",
  "story",
] as const;

export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];
