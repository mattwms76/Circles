/**
 * Stable reasons a server call can be refused for. The server sends one of these beside the
 * English message so the app can show translated, specific copy instead of "check your
 * connection". Add a reason here, a message in `errorReasons`, and a throw site.
 */
export const API_ERROR_REASONS = [
  "banned_from_circle",
  "owner_cannot_leave",
  "needs_moderator",
  "muted_by_host",
  "rate_limited",
  "message_request_limit",
  "date_of_birth_required",
  "unsupported_media",
  "media_too_large",
  "post_under_review",
] as const;

export type ApiErrorReason = (typeof API_ERROR_REASONS)[number];

export function isApiErrorReason(value: unknown): value is ApiErrorReason {
  return (
    typeof value === "string" &&
    (API_ERROR_REASONS as readonly string[]).includes(value)
  );
}
