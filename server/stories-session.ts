import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { applicationSessions } from "../drizzle/session-schema";
import type { CirclesTransaction } from "./db";
import type { TrpcContext } from "./_core/context";
import {
  fingerprintApplicationSession,
  fingerprintSessionWatermark,
  type ApplicationSessionStore,
} from "./_core/application-sessions";
import { currentSessionCookie } from "./_core/cookies";
import { SDKServer } from "./_core/sdk";

function rejectSession(): never {
  throw new TRPCError({
    code: "UNAUTHORIZED",
    message: "Your session has changed. Please sign in again.",
  });
}
/** Same persisted-session/watermark predicate as the SDK store, but on the caller's transaction.
 * No session locks, writes, extra pooled connection, credentials, or OAuth rehydration.
 */
function readOnlyStoriesSessionStore(
  tx: CirclesTransaction,
): ApplicationSessionStore {
  return {
    create: async () => rejectSession(),
    revoke: async () => rejectSession(),
    revokeAll: async () => rejectSession(),
    findActive: async (binding, now) => {
      const [row] = await tx
        .select({
          userOpenId: applicationSessions.userOpenId,
          appId: applicationSessions.appId,
          createdAt: applicationSessions.createdAt,
          expiresAt: applicationSessions.expiresAt,
          revokedAt: applicationSessions.revokedAt,
        })
        .from(applicationSessions)
        .where(
          and(
            eq(
              applicationSessions.sessionFingerprint,
              fingerprintApplicationSession(binding.sessionId),
            ),
            eq(applicationSessions.userOpenId, binding.openId),
            eq(applicationSessions.appId, binding.appId),
            isNull(applicationSessions.revokedAt),
            gt(applicationSessions.expiresAt, now),
            sql`NOT EXISTS (SELECT 1 FROM ${applicationSessions} AS watermark
          WHERE watermark."sessionFingerprint" = ${fingerprintSessionWatermark(binding)}
            AND watermark."revokedAt" >= ${applicationSessions.createdAt} LIMIT 1)`,
          ),
        )
        .limit(1);
      return row
        ? {
            ...binding,
            openId: row.userOpenId,
            appId: row.appId,
            createdAt: row.createdAt,
            expiresAt: row.expiresAt,
            revokedAt: row.revokedAt,
          }
        : null;
    },
  };
}
export async function recheckStoriesRequestSession(
  tx: CirclesTransaction,
  ctx: TrpcContext & { user: NonNullable<TrpcContext["user"]> },
): Promise<void> {
  try {
    const authHeader =
      ctx.req.headers.authorization || ctx.req.headers.Authorization;
    const bearer =
      typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice("Bearer ".length).trim()
        : undefined;
    // Reuse SDK signature/app/expiry validation with only its persistence adapter replaced.
    const verifier = new SDKServer(undefined, readOnlyStoriesSessionStore(tx));
    const session = await verifier.verifySession(
      bearer || currentSessionCookie(ctx.req),
    );
    if (
      session &&
      session.openId === ctx.user.openId &&
      (session.userId === undefined || session.userId === ctx.user.id)
    )
      return;
  } catch {
    // Fail closed without exposing credential/session/database detail.
  }
  rejectSession();
}
