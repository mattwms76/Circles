import { isApiErrorReason, type ApiErrorReason } from "../shared/error-reasons";
import { t } from "./i18n";

/** The stable reason the server attached to a failed call, or null for network and unknown errors. */
export function errorReasonOf(error: unknown): ApiErrorReason | null {
  if (!error || typeof error !== "object") return null;
  const data = (error as { data?: { reason?: unknown } }).data;
  return isApiErrorReason(data?.reason) ? data.reason : null;
}

const REASON_MESSAGE_KEYS = {
  banned_from_circle: "errorReasons.bannedFromCircle",
  owner_cannot_leave: "errorReasons.ownerCannotLeave",
  needs_moderator: "errorReasons.needsModerator",
  muted_by_host: "errorReasons.mutedByHost",
  rate_limited: "errorReasons.rateLimited",
  message_request_limit: "errorReasons.messageRequestLimit",
  date_of_birth_required: "errorReasons.dateOfBirthRequired",
  unsupported_media: "errorReasons.unsupportedMedia",
  media_too_large: "errorReasons.mediaTooLarge",
  post_under_review: "errorReasons.postUnderReview",
} as const satisfies Record<ApiErrorReason, `errorReasons.${string}`>;

/** Translated copy for a server reason, or `fallback` when the error carries none. */
export function errorReasonMessage(error: unknown, fallback: string): string {
  const reason = errorReasonOf(error);
  return reason ? t(REASON_MESSAGE_KEYS[reason]) : fallback;
}
