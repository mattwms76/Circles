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

import { createHash } from "node:crypto";
import { apiError } from "./api-error";
import { and, eq, isNull, or, isNotNull, asc, gt } from "drizzle-orm";
import { devicePushTokens } from "../drizzle/schema";
import { requireDb } from "./require-db";
import { genericPushCopy } from "./locale-copy";
import { productionLocale, type ProductionLocale } from "../shared/locale";
import { errorKind, logWarning } from "./log";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const PUSH_TIMEOUT_MS = 10_000;
const PUSH_CHUNK_SIZE = 100;

// Expo issues tokens as ExponentPushToken[...] (and, in newer SDKs, ExpoPushToken[...]).
const EXPO_PUSH_TOKEN_PATTERN =
  /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,160}\]$/;

/** Direct-message pushes do not include message text unless an operator opts in. */
export function pushNotificationBody(
  text: string | null | undefined,
  env: {
    NODE_ENV?: string;
    CIRCLES_PUSH_MESSAGE_PREVIEWS?: string;
  } = process.env,
): string {
  if (env.CIRCLES_PUSH_MESSAGE_PREVIEWS === "true" && text) {
    return text.slice(0, 120);
  }
  return "You have a new message.";
}

export function isExpoPushToken(value: unknown): value is string {
  return typeof value === "string" && EXPO_PUSH_TOKEN_PATTERN.test(value);
}

type PushPayload = {
  title: string;
  body: string;
  data?: Record<string, string>;
};

type ExpoPushTicket = {
  status: "ok" | "error";
  details?: { error?: string };
};

type PushSendSummary = {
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

/** Installation credential is a bearer proof, never a push token or account secret. */
function installationSecretHash(secret: string): string {
  if (!/^[a-f0-9]{64}$/.test(secret))
    apiError("BAD_REQUEST", "Invalid push installation credential");
  return createHash("sha256")
    .update("circles-push-installation-v1:")
    .update(secret)
    .digest("hex");
}
export async function registerDevicePushToken(
  userId: number,
  input: {
    token: string;
    platform: string;
    locale?: ProductionLocale;
    installationSecret?: string;
    previousUserId?: number | null;
  },
): Promise<{ success: true }> {
  const db = await requireDb();
  if (!input.installationSecret)
    apiError(
      "PRECONDITION_FAILED",
      "Update this app to register push notifications securely",
    );
  const hash = installationSecretHash(input.installationSecret);
  // Proof plus atomic owner comparison protects account handover and stale requests.
  // Only the authenticated existing owner can bootstrap a legacy unproven row.
  const rows = await db
    .insert(devicePushTokens)
    .values({
      userId,
      expoPushToken: input.token,
      platform: input.platform,
      locale: productionLocale(input.locale),
      installationSecretHash: hash,
      pushEnabled: true,
    })
    .onConflictDoUpdate({
      target: devicePushTokens.expoPushToken,
      set: {
        userId,
        platform: input.platform,
        locale: productionLocale(input.locale),
        installationSecretHash: hash,
        pushEnabled: true,
        updatedAt: new Date(),
      },
      setWhere: or(
        and(
          eq(devicePushTokens.installationSecretHash, hash),
          or(
            eq(devicePushTokens.userId, userId),
            eq(devicePushTokens.userId, input.previousUserId ?? -1),
          ),
        ),
        and(
          isNull(devicePushTokens.installationSecretHash),
          eq(devicePushTokens.userId, userId),
        ),
      ),
    })
    .returning({ id: devicePushTokens.id });
  if (rows.length !== 1)
    apiError("CONFLICT", "Push installation ownership could not be verified");
  return { success: true };
}
/** Disable instead of delete, retaining proof across sign-out. */
export async function unregisterDevicePushToken(
  userId: number,
  token: string,
  installationSecret?: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  if (!installationSecret)
    apiError("PRECONDITION_FAILED", "Push installation credential required");
  const hash = installationSecretHash(installationSecret);
  const rows = await db
    .update(devicePushTokens)
    .set({ pushEnabled: false, updatedAt: new Date() })
    .where(
      and(
        eq(devicePushTokens.expoPushToken, token),
        eq(devicePushTokens.userId, userId),
        eq(devicePushTokens.installationSecretHash, hash),
      ),
    )
    .returning({ id: devicePushTokens.id });
  if (rows.length !== 1)
    apiError("CONFLICT", "Push installation ownership could not be verified");
  return { success: true };
}

/**
 * Disables every device token an account has registered (password recovery or sign out
 * everywhere), keeping installation proof so a later handover stays verifiable. Unlike
 * delivery, revocation is not best-effort: callers must handle a rejected cleanup and must
 * not claim that the account's push authority was removed.
 */
export async function removeAllPushTokensForUser(
  userId: number,
): Promise<void> {
  const db = await requireDb();
  await db
    .update(devicePushTokens)
    .set({ pushEnabled: false, updatedAt: new Date() })
    .where(eq(devicePushTokens.userId, userId));
}

/** Best-effort notification to every device a user has registered. Never throws. */
export async function notifyUserPush(
  userId: number,
  _payload: PushPayload,
): Promise<void> {
  try {
    const db = await requireDb();
    let cursor = 0;
    // Ten bounded pages per attempt; no unbounded select or private wire metadata.
    for (let page = 0; page < 10; page += 1) {
      const rows = await db
        .select({
          id: devicePushTokens.id,
          expoPushToken: devicePushTokens.expoPushToken,
          locale: devicePushTokens.locale,
        })
        .from(devicePushTokens)
        .where(
          and(
            eq(devicePushTokens.userId, userId),
            eq(devicePushTokens.pushEnabled, true),
            isNotNull(devicePushTokens.installationSecretHash),
            gt(devicePushTokens.id, cursor),
          ),
        )
        .orderBy(asc(devicePushTokens.id))
        .limit(PUSH_CHUNK_SIZE);
      if (rows.length === 0) break;
      for (const locale of ["en", "es"] as const) {
        const tokens = rows
          .filter((row) => productionLocale(row.locale) === locale)
          .map((row) => row.expoPushToken);
        if (!tokens.length) continue;
        const summary = await sendExpoPush(tokens, genericPushCopy(locale));
        for (const token of summary.invalidTokens) {
          await db
            .update(devicePushTokens)
            .set({ pushEnabled: false })
            .where(
              and(
                eq(devicePushTokens.expoPushToken, token),
                eq(devicePushTokens.userId, userId),
              ),
            );
        }
      }
      cursor = rows[rows.length - 1].id;
      if (rows.length < PUSH_CHUNK_SIZE) break;
    }
  } catch (error) {
    // Push is an enhancement; the mutation that triggered it already succeeded. Log the
    // failure category so a silent outage is visible to operators.
    logWarning("push.notify_failed", { kind: errorKind(error) });
  }
}
