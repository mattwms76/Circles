import { TRPCError } from "@trpc/server";
import { fetchWithDeadline } from "./runtimeSecurity";

export type NotificationPayload = {
  title: string;
  content: string;
};

export type NotificationRequestOptions = {
  /** A handler-owned cancellation signal, if the caller has one. */
  signal?: AbortSignal;
};

const TITLE_MAX_LENGTH = 1200;
const CONTENT_MAX_LENGTH = 20000;

const trimValue = (value: string): string => value.trim();
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const buildEndpointUrl = (baseUrl: string): string | null => {
  try {
    const url = new URL(baseUrl);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
};

const validatePayload = (input: NotificationPayload): NotificationPayload => {
  if (!isNonEmptyString(input.title)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Notification title is required.",
    });
  }
  if (!isNonEmptyString(input.content)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Notification content is required.",
    });
  }

  const title = trimValue(input.title);
  const content = trimValue(input.content);

  if (title.length > TITLE_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification title must be at most ${TITLE_MAX_LENGTH} characters.`,
    });
  }

  if (content.length > CONTENT_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification content must be at most ${CONTENT_MAX_LENGTH} characters.`,
    });
  }

  return { title, content };
};

/**
 * Optional owner webhook. Returns `true` when CIRCLES_OWNER_NOTIFY_URL accepts
 * the JSON payload, and `false` when the webhook is unset or unreachable.
 * Validation errors bubble up as TRPC errors so callers can fix the payload.
 */
export async function notifyOwner(
  payload: NotificationPayload,
  options: NotificationRequestOptions = {},
): Promise<boolean> {
  const { title, content } = validatePayload(payload);
  const endpoint = buildEndpointUrl(process.env.CIRCLES_OWNER_NOTIFY_URL ?? "");
  const token = process.env.CIRCLES_OWNER_NOTIFY_TOKEN ?? "";

  if (!endpoint) return false;

  try {
    const response = await fetchWithDeadline(endpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "content-type": "application/json",
      },
      body: JSON.stringify({ title, content }),
      signal: options.signal,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      console.warn("[Notification] Failed to notify owner");
      return false;
    }

    await response.body?.cancel().catch(() => undefined);
    return true;
  } catch {
    console.warn("[Notification] Error calling notification service");
    return false;
  }
}
