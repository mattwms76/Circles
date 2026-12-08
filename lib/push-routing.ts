/**
 * Maps an incoming push notification's `data` object to a safe internal app route.
 *
 * Every push sent by the server (`server/social-messages-thread.ts`, `server/social-comments.ts`,
 * `server/moderation-service.ts`, `server/scheduled-streams.ts`, `server/teen-graduation.ts`)
 * carries a `kind` tag and, for chat messages, a `conversationId`. Unknown kinds, external URLs,
 * and non-numeric IDs return `null` so a malformed payload never navigates anywhere unexpected.
 */

export type PushNotificationPayload = {
  kind?: unknown;
  conversationId?: unknown;
  streamScheduleId?: unknown;
  postId?: unknown;
  circleId?: unknown;
  senderId?: unknown;
};

function positiveSafeIdString(value: unknown): string | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^[1-9][0-9]{0,14}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? String(parsed) : null;
}

export function routeForPushPayload(data: unknown): string | null {
  if (data === undefined) return "/updates";
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const payload = data as PushNotificationPayload;
  // Production push notifications omit `data` fields on the wire to protect account handovers,
  // telling the recipient to open Circles to check for updates. Route that empty payload to the
  // authenticated updates inbox while rejecting unknown `kind` tags or untrusted fields.
  if (payload.kind === undefined && Object.keys(payload).length === 0) {
    return "/updates";
  }
  if (typeof payload.kind !== "string") return null;

  switch (payload.kind) {
    case "message": {
      const id = positiveSafeIdString(payload.conversationId);
      return id ? `/chat/${id}` : null;
    }
    case "message_request": {
      // Open the requester's profile when named; otherwise the Messages inbox where requests live.
      const senderId = positiveSafeIdString(payload.senderId);
      return senderId ? `/person/${senderId}` : "/messages";
    }
    case "message_request_accepted": {
      const id = positiveSafeIdString(payload.conversationId);
      return id ? `/chat/${id}` : "/messages";
    }
    case "comment_on_your_post": {
      const id = positiveSafeIdString(payload.postId);
      return id ? `/post/${id}` : "/updates";
    }
    case "membership_requested":
    case "membership_approved": {
      const id = positiveSafeIdString(payload.circleId);
      return id ? `/circle/${id}` : "/updates";
    }
    case "moderation_post_removed":
    case "moderation_appeal_received":
    case "moderation_appeal_decided":
      return "/updates";
    case "scheduled_stream_reminder":
      return "/live";
    case "teen_graduation_reminder":
      return "/account/graduation";
    default:
      return null;
  }
}

/**
 * Extracts and validates the internal route from an Expo NotificationResponse-shaped object.
 * Returns both the notification identifier (for deduplicating cold-start taps) and the route.
 */
export function resolveNotificationResponseRoute(response: unknown): {
  identifier: string | null;
  route: string | null;
} {
  if (!response || typeof response !== "object") {
    return { identifier: null, route: null };
  }
  const notification = (response as { notification?: unknown }).notification;
  if (!notification || typeof notification !== "object") {
    return { identifier: null, route: null };
  }
  const request = (notification as { request?: unknown }).request;
  if (!request || typeof request !== "object") {
    return { identifier: null, route: null };
  }
  const identifier =
    typeof (request as { identifier?: unknown }).identifier === "string"
      ? (request as { identifier: string }).identifier || null
      : null;
  const content = (request as { content?: unknown }).content;
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    return { identifier, route: null };
  }
  const data = (content as { data?: unknown }).data;
  return { identifier, route: routeForPushPayload(data) };
}
