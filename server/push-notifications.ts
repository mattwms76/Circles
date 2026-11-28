/**
 * Expo push notifications for Circles.
 *
 * Devices register their Expo push token while signed in (see the push router); the server
 * sends through Expo's push service over HTTPS with a bounded deadline. Delivery is
 * best-effort by design: a failed or unconfigured push never fails the mutation that caused
 * it, and tokens Expo reports as DeviceNotRegistered are deleted so dead devices stop
 * receiving attempts. Actual receipt still requires a physical device build — nothing here
 * claims delivery proof.
 */

import { and, eq } from "drizzle-orm";
import { devicePushTokens } from "../drizzle/schema";
import { requireDb } from "./require-db";
import { errorKind, logWarning } from "./log";
import { consumeRateLimit } from "./rate-limit";

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const PUSH_TIMEOUT_MS = 10_000;
const PUSH_CHUNK_SIZE = 100;

// Expo issues tokens as ExponentPushToken[...] (and, in newer SDKs, ExpoPushToken[...]).
const EXPO_PUSH_TOKEN_PATTERN =
  /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,160}\]$/;

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && EXPO_PUSH_TOKEN_PATTERN.test(value);
}

export type PushPayload = {
  title: string;
  body: string;
  data?: Record<string, string>;
};

export type ExpoPushTicket = {
  status: "ok" | "error";
  details?: { error?: string };
};

export type PushSendSummary = {
  attempted: number;
  accepted: number;
  invalidTokens: string[];
};

/** Pure request builder so the wire shape is testable without a network. */
export function buildExpoPushMessages(
  tokens: string[],
  payload: PushPayload,
): Record<string, unknown>[] {
  return tokens.map((to) => ({
    to,
    sound: "default",
    title: payload.title,
    body: payload.body,
    ...(payload.data ? { data: payload.data } : {}),
  }));
}

/** Maps Expo tickets back to tokens; DeviceNotRegistered tokens must be dropped. */
export function invalidTokensFromTickets(
  tokens: string[],
  tickets: ExpoPushTicket[],
): string[] {
  const invalid: string[] = [];
  tickets.forEach((ticket, index) => {
    if (
      ticket.status === "error" &&
      ticket.details?.error === "DeviceNotRegistered" &&
      tokens[index]
    ) {
      invalid.push(tokens[index]);
    }
  });
  return invalid;
}

type FetchLike = (
  url: string,
  init: Record<string, unknown>,
) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>;

export async function sendExpoPush(
  tokens: string[],
  payload: PushPayload,
  fetchImpl: FetchLike = fetch as FetchLike,
): Promise<PushSendSummary> {
  const summary: PushSendSummary = {
    attempted: 0,
    accepted: 0,
    invalidTokens: [],
  };
  for (let i = 0; i < tokens.length; i += PUSH_CHUNK_SIZE) {
    const chunk = tokens.slice(i, i + PUSH_CHUNK_SIZE);
    summary.attempted += chunk.length;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
    try {
      const response = await fetchImpl(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildExpoPushMessages(chunk, payload)),
        signal: controller.signal,
      });
      if (!response.ok) {
        // Reason only: never the token, the message text, or the response body.
        logWarning("push.send_rejected", { status: response.status ?? 0 });
        continue;
      }
      const body = (await response.json()) as { data?: ExpoPushTicket[] };
      const tickets = Array.isArray(body.data) ? body.data : [];
      summary.accepted += tickets.filter(
        (ticket) => ticket.status === "ok",
      ).length;
      summary.invalidTokens.push(...invalidTokensFromTickets(chunk, tickets));
    } catch (error) {
      // Best-effort for the caller, but never silent: one line per failed batch.
      logWarning("push.send_failed", {
        kind: errorKind(error),
        batchSize: chunk.length,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return summary;
}

export async function registerDevicePushToken(
  userId: number,
  input: { token: string; platform: string },
): Promise<{ success: true }> {
  // Fails with the typed "database unavailable" error (a 503) rather than reporting a
  // registration that never happened.
  const db = await requireDb();
  // A token belongs to exactly one account: re-registering moves it.
  await db
    .insert(devicePushTokens)
    .values({
      userId,
      expoPushToken: input.token,
      platform: input.platform,
    })
    .onConflictDoUpdate({
      target: devicePushTokens.expoPushToken,
      set: { userId, platform: input.platform, updatedAt: new Date() },
    });
  return { success: true };
}

/**
 * Removes one device token from the signed-in account. Throws when the database is
 * unavailable: a sign-out that cannot remove the token must not look clean.
 */
export async function unregisterDevicePushToken(
  userId: number,
  token: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db
    .delete(devicePushTokens)
    .where(
      and(
        eq(devicePushTokens.expoPushToken, token),
        eq(devicePushTokens.userId, userId),
      ),
    );
  return { success: true };
}

/** Removes every device token an account has registered (sign out everywhere). */
export async function removeAllPushTokensForUser(
  userId: number,
): Promise<void> {
  const db = await requireDb();
  await db.delete(devicePushTokens).where(eq(devicePushTokens.userId, userId));
}

/** Best-effort notification to every device a user has registered. Never throws. */
/** Default window in which repeat pushes for the same (recipient, subject, kind) collapse to one. */
export const PUSH_COALESCE_WINDOW_MS = 10 * 60_000;

export type PushCoalesce = {
  /** What the push is about, e.g. `post:42`. Combined with the recipient and kind. */
  subject: string;
  kind: string;
  windowMs?: number;
};

/**
 * Whether this push is the first for (recipient, subject, kind) in the window. Uses the shared
 * limiter store (database in production so every instance agrees, memory under test) with a
 * budget of one: later pushes in the window are dropped. The in-app activity row is unaffected;
 * this only stops a burst of comments from buzzing someone's phone twenty times.
 */
export async function claimPushSlot(
  userId: number,
  coalesce: PushCoalesce,
  options: { now?: number; environment?: NodeJS.ProcessEnv } = {},
): Promise<boolean> {
  const decision = await consumeRateLimit(
    {
      scope: "push-coalesce",
      key: `${userId}:${coalesce.subject}:${coalesce.kind}`,
      limit: 1,
      windowMs: coalesce.windowMs ?? PUSH_COALESCE_WINDOW_MS,
    },
    options,
  );
  return decision.allowed;
}

export async function notifyUserPush(
  userId: number,
  payload: PushPayload,
  options: {
    coalesce?: PushCoalesce;
    now?: number;
    environment?: NodeJS.ProcessEnv;
  } = {},
): Promise<void> {
  try {
    if (
      options.coalesce &&
      !(await claimPushSlot(userId, options.coalesce, options))
    )
      return;
    const db = await requireDb();
    const rows = await db
      .select({ expoPushToken: devicePushTokens.expoPushToken })
      .from(devicePushTokens)
      .where(eq(devicePushTokens.userId, userId));
    if (rows.length === 0) return;
    const summary = await sendExpoPush(
      rows.map((row) => row.expoPushToken),
      payload,
    );
    for (const token of summary.invalidTokens) {
      await db
        .delete(devicePushTokens)
        .where(eq(devicePushTokens.expoPushToken, token));
    }
  } catch (error) {
    // Push is an enhancement; the mutation that triggered it already succeeded. Log the
    // failure category so a silent outage is visible to operators.
    logWarning("push.notify_failed", { kind: errorKind(error) });
  }
}
