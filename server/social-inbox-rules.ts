/** Inbox request validation has no dependency on database access or projection. */
import { createHash } from "node:crypto";
import {
  INBOX_PAGE_DEFAULT_LIMIT,
  INBOX_PAGE_MAX_LIMIT,
  isInboxSnapshot,
  type InboxPageOptions,
} from "../shared/inbox-pagination";
import { apiError } from "./api-error";

export function normalizeInboxPageOptions(
  userId: number,
  options: InboxPageOptions = {},
) {
  const limit = options.limit ?? INBOX_PAGE_DEFAULT_LIMIT;
  const search = options.search?.trim() ?? "";
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > INBOX_PAGE_MAX_LIMIT ||
    search.length > 120 ||
    (options.kind !== undefined &&
      options.kind !== "direct" &&
      options.kind !== "circle")
  )
    apiError("BAD_REQUEST", "Invalid inbox page");
  const scope = createHash("sha256")
    .update(
      JSON.stringify([userId, options.kind ?? null, search.toLowerCase()]),
    )
    .digest("hex");
  const cursor = options.cursor;
  if (
    cursor &&
    (!isInboxSnapshot(cursor.snapshot) ||
      cursor.scope !== scope ||
      ![
        cursor.messageCeiling,
        cursor.conversationCeiling,
        cursor.activityId,
        cursor.id,
      ].every((value) => Number.isSafeInteger(value) && value >= 0) ||
      cursor.id < 1 ||
      cursor.id > cursor.conversationCeiling ||
      cursor.activityId > cursor.messageCeiling)
  )
    apiError("BAD_REQUEST", "Inbox cursor belongs to different criteria");
  return { limit, search, scope, cursor };
}
