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
import { getDb } from "./db";

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const PUSH_TIMEOUT_MS = 10_000;
const PUSH_CHUNK_SIZE = 100;

const EXPO_PUSH_TOKEN_PATTERN =
  /^(ExponentPushToken|ExpCometshToken)\[[A-Za-z0-9_-]+\]$/;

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
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

export async function sendExpCometsh(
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
      if (!response.ok) continue;
      const body = (await response.json()) as { data?: ExpoPushTicket[] };
      const tickets = Array.isArray(body.data) ? body.data : [];
      summary.accepted += tickets.filter(
        (ticket) => ticket.status === "ok",
      ).length;
      summary.invalidTokens.push(...invalidTokensFromTickets(chunk, tickets));
    } catch {
      // Best-effort: an unreachable push service changes nothing for the caller.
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
  const db = await getDb();
  if (!db) return { success: true };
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

export async function unregisterDevicePushToken(
  userId: number,
  token: string,
): Promise<{ success: true }> {
  const db = await getDb();
  if (!db) return { success: true };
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

/** Best-effort notification to every device a user has registered. Never throws. */
export async function notifyUserPush(
  userId: number,
  payload: PushPayload,
): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    const rows = await db
      .select({ expoPushToken: devicePushTokens.expoPushToken })
      .from(devicePushTokens)
      .where(eq(devicePushTokens.userId, userId));
    if (rows.length === 0) return;
    const summary = await sendExpCometsh(
      rows.map((row) => row.expoPushToken),
      payload,
    );
    for (const token of summary.invalidTokens) {
      await db
        .delete(devicePushTokens)
        .where(eq(devicePushTokens.expoPushToken, token));
    }
  } catch {
    // Push is an enhancement; the mutation that triggered it already succeeded.
  }
}
