/**
 * Circle invite tokens for deep-link landing pages (migration 0074). Probes for the table and
 * reports "not available yet" until the owner-approved migration is applied.
 */
import { randomBytes } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";

import { circleInviteTokens } from "../drizzle/circle-invite-tokens-schema";
import { circles } from "../drizzle/schema";
import {
  CIRCLE_INVITE_CODE_MAX,
  CIRCLE_INVITE_CODE_MIN,
  CIRCLE_INVITE_DEFAULT_MAX_USES,
  CIRCLE_INVITE_DEFAULT_TTL_HOURS,
  CIRCLE_INVITE_MAX_TTL_HOURS,
  CIRCLE_INVITE_MAX_USES_CAP,
  circleInvitePath,
  type CircleInviteCreated,
  type CircleInvitePreview,
} from "../shared/circle-invites";
import { assertCircleInViewerSpace } from "./age-space";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import {
  canModerateCircle,
  isApprovedCircleRole,
  lockCircleAccessForProtectedMutation,
  membershipRoleWithDb,
  requireDb,
} from "./social-core";
import { joinCircle } from "./social-circles-membership";

type InviteDatabase = CirclesDatabase | CirclesTransaction;

const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetCircleInviteSchemaProbe(): void {
  readyProbe = null;
}

export async function circleInvitesReady(db: InviteDatabase): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regclass('circles_app."circleInviteTokens"') is not null as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

const NOT_AVAILABLE = "Circle invites are not available yet";

function assertInviteCodeShape(code: string): string {
  const trimmed = code.trim();
  if (
    trimmed.length < CIRCLE_INVITE_CODE_MIN ||
    trimmed.length > CIRCLE_INVITE_CODE_MAX ||
    !/^[A-Za-z0-9_-]+$/.test(trimmed)
  ) {
    apiError("NOT_FOUND", "Invite not found");
  }
  return trimmed;
}

function newInviteCode(): string {
  return randomBytes(12).toString("base64url").slice(0, 16);
}

export async function createCircleInvite(
  userId: number,
  circleId: number,
  options: { maxUses?: number; ttlHours?: number } = {},
): Promise<CircleInviteCreated> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      circleId,
    );
    if (!canModerateCircle(role)) {
      apiError("FORBIDDEN", "Only owners and moderators can create invites");
    }
    if (!(await circleInvitesReady(tx))) {
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    }

    const maxUses = Math.min(
      Math.max(
        Math.floor(options.maxUses ?? CIRCLE_INVITE_DEFAULT_MAX_USES),
        1,
      ),
      CIRCLE_INVITE_MAX_USES_CAP,
    );
    const ttlHours = Math.min(
      Math.max(
        Math.floor(options.ttlHours ?? CIRCLE_INVITE_DEFAULT_TTL_HOURS),
        1,
      ),
      CIRCLE_INVITE_MAX_TTL_HOURS,
    );
    const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
    let code = newInviteCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await tx.insert(circleInviteTokens).values({
          circleId,
          createdBy: userId,
          code,
          maxUses,
          useCount: 0,
          expiresAt,
        });
        return {
          code,
          circleId,
          expiresAt: expiresAt.toISOString(),
          maxUses,
          path: circleInvitePath(code),
        };
      } catch (error) {
        if ((error as { code?: string }).code === "23505") {
          code = newInviteCode();
          continue;
        }
        throw error;
      }
    }
    apiError("INTERNAL_SERVER_ERROR", "Unable to create invite");
  });
}

/**
 * Landing preview for an invite code. Discloses only the circle name and privacy — never
 * private home content, members or posts — so a leaked code cannot enumerate a private circle.
 */
export async function previewCircleInvite(
  viewerId: number | null,
  code: string,
): Promise<CircleInvitePreview> {
  const trimmed = assertInviteCodeShape(code);
  const db = await requireDb();
  if (!(await circleInvitesReady(db))) {
    apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
  }
  const rows = await db
    .select({
      code: circleInviteTokens.code,
      circleId: circleInviteTokens.circleId,
      maxUses: circleInviteTokens.maxUses,
      useCount: circleInviteTokens.useCount,
      expiresAt: circleInviteTokens.expiresAt,
      name: circles.name,
      privacy: circles.privacy,
      space: circles.space,
    })
    .from(circleInviteTokens)
    .innerJoin(circles, eq(circles.id, circleInviteTokens.circleId))
    .where(
      and(
        eq(circleInviteTokens.code, trimmed),
        gt(circleInviteTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  const token = rows[0];
  if (!token || token.useCount >= token.maxUses) {
    apiError("NOT_FOUND", "Invite not found");
  }
  await assertCircleInViewerSpace(db, viewerId, token, "Invite not found");
  const role = await membershipRoleWithDb(db, viewerId, token.circleId);
  return {
    code: token.code,
    circleId: token.circleId,
    circleName: token.name,
    privacy: token.privacy,
    expiresAt: token.expiresAt.toISOString(),
    remainingUses: Math.max(0, token.maxUses - token.useCount),
    alreadyJoined: isApprovedCircleRole(role),
  };
}

/**
 * Redeems an invite. A use is reserved only for someone who is not already a member, and
 * it is returned if the normal join path rejects them (ban, age space, pause). An existing
 * member can open the link again without burning a single-use invite.
 */
export async function redeemCircleInvite(
  userId: number,
  code: string,
): Promise<{ circleId: number; joined: boolean; pending: boolean }> {
  const trimmed = assertInviteCodeShape(code);
  const db = await requireDb();
  const reserved = await db.transaction(async (tx) => {
    if (!(await circleInvitesReady(tx))) {
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    }
    const rows = await tx
      .select()
      .from(circleInviteTokens)
      .where(eq(circleInviteTokens.code, trimmed))
      .limit(1)
      .for("update");
    const token = rows[0];
    if (
      !token ||
      token.expiresAt.getTime() <= Date.now() ||
      token.useCount >= token.maxUses
    ) {
      apiError("NOT_FOUND", "Invite not found");
    }
    const circleRows = await tx
      .select({ id: circles.id, space: circles.space })
      .from(circles)
      .where(eq(circles.id, token.circleId))
      .limit(1);
    const circle = circleRows[0];
    if (!circle) apiError("NOT_FOUND", "Invite not found");
    await assertCircleInViewerSpace(tx, userId, circle, "Invite not found");
    const role = await membershipRoleWithDb(tx, userId, token.circleId);
    if (role) {
      return {
        circleId: token.circleId,
        tokenId: token.id,
        reserved: false,
        role,
      };
    }
    await tx
      .update(circleInviteTokens)
      .set({ useCount: token.useCount + 1 })
      .where(eq(circleInviteTokens.id, token.id));
    return {
      circleId: token.circleId,
      tokenId: token.id,
      reserved: true,
      role: null,
    };
  });

  if (!reserved.reserved) {
    return {
      circleId: reserved.circleId,
      joined: isApprovedCircleRole(reserved.role),
      pending: reserved.role === "pending",
    };
  }

  try {
    const membership = await joinCircle(userId, reserved.circleId);
    return {
      circleId: reserved.circleId,
      joined:
        membership.role === "member" ||
        membership.role === "moderator" ||
        membership.role === "owner",
      pending: membership.role === "pending",
    };
  } catch (error) {
    try {
      await db
        .update(circleInviteTokens)
        .set({ useCount: sql`${circleInviteTokens.useCount} - 1` })
        .where(
          and(
            eq(circleInviteTokens.id, reserved.tokenId),
            gt(circleInviteTokens.useCount, 0),
          ),
        );
    } catch {
      // The join rejection is the result the caller needs. A missed refund
      // leaves the use consumed rather than hiding that rejection.
    }
    throw error;
  }
}
