import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import {
  circleInvites,
  circleInviteAcceptances,
} from "../drizzle/circle-invite-schema";
import { circleBans } from "../drizzle/safety-schema";
import { circles, memberships } from "../drizzle/schema";
import {
  CIRCLE_INVITE_ACTIVE_LIMIT,
  CIRCLE_INVITE_DEFAULT_TTL_SECONDS,
  CIRCLE_INVITE_DEFAULT_USES,
  CIRCLE_INVITE_MIN_TTL_SECONDS,
  CIRCLE_INVITE_MAX_TTL_SECONDS,
  CIRCLE_INVITE_MAX_USES,
  CIRCLE_INVITE_TOKEN_BYTES,
  isCircleInviteToken,
  circleInvitePath,
  circleInviteDeepLink,
  type CircleInviteCreateInput,
  type CircleInviteCreated,
  type CircleInvitePreview,
  type CircleInviteAccepted,
  type CircleInvitesPage,
} from "../shared/circle-invites";
import { normalizeCircleCategory } from "../shared/circle-categories";
import {
  readViewerAccess,
  circleInViewerSpaceSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";
import {
  canModerateCircle,
  isApprovedCircleRole,
  lockCircleForProtectedMutation,
  membershipRoleWithDb,
  requireDb,
  type SocialTransaction,
} from "./social-core";
import { requireCircleInviteSchema } from "./circle-invite-readiness";
import { setCircleMembershipInTransaction } from "./social-circles-membership";

const unavailable = (): never =>
  apiError("NOT_FOUND", "Invitation unavailable");
export function circleInviteTokenHash(token: string): string {
  if (!isCircleInviteToken(token)) unavailable();
  return createHash("sha256").update(token, "ascii").digest("hex");
}

async function dbNow(tx: SocialTransaction): Promise<Date> {
  const result = await tx.execute<{ now: Date }>(
    sql`select clock_timestamp() as now limit 1`,
  );
  return new Date(result.rows[0]!.now);
}
function createLimits(input: CircleInviteCreateInput) {
  const expiresInSeconds =
    input.expiresInSeconds ?? CIRCLE_INVITE_DEFAULT_TTL_SECONDS;
  const maxUses = input.maxUses ?? CIRCLE_INVITE_DEFAULT_USES;
  if (
    !Number.isSafeInteger(expiresInSeconds) ||
    expiresInSeconds < CIRCLE_INVITE_MIN_TTL_SECONDS ||
    expiresInSeconds > CIRCLE_INVITE_MAX_TTL_SECONDS ||
    !Number.isSafeInteger(maxUses) ||
    maxUses < 1 ||
    maxUses > CIRCLE_INVITE_MAX_USES
  ) {
    apiError("BAD_REQUEST", "Invalid invitation limits");
  }
  return { expiresInSeconds, maxUses };
}

/** Current actor/owner/issuer age, suspension, block, manager membership and ban authority. */
async function visibleInviteCircle(
  tx: SocialTransaction,
  actorId: number,
  circleId: number,
  issuerId?: number,
) {
  const [circle] = await tx
    .select({
      id: circles.id,
      ownerId: circles.ownerId,
      name: circles.name,
      description: circles.description,
      category: circles.category,
      image: circles.image,
      color: circles.color,
      privacy: circles.privacy,
      space: circles.space,
    })
    .from(circles)
    .where(
      and(
        eq(circles.id, circleId),
        circleInViewerSpaceSql(actorId, circles.space),
        viewerCanSeeUserSql(actorId, circles.ownerId),
        ...(issuerId === undefined
          ? []
          : [viewerCanSeeUserSql(actorId, sql`${issuerId}::integer`)]),
      ),
    )
    .limit(1);
  if (!circle) unavailable();
  if ((await membershipRoleWithDb(tx, circle.ownerId, circleId)) !== "owner")
    unavailable();
  if (
    issuerId !== undefined &&
    !canModerateCircle(await membershipRoleWithDb(tx, issuerId, circleId))
  )
    unavailable();
  const banned = await tx
    .select({ userId: circleBans.userId })
    .from(circleBans)
    .where(
      and(eq(circleBans.circleId, circleId), eq(circleBans.userId, actorId)),
    )
    .limit(1);
  if (banned.length) unavailable();
  return circle;
}
async function requireManager(
  tx: SocialTransaction,
  actorId: number,
  circleId: number,
) {
  await lockCircleForProtectedMutation(tx, circleId);
  await visibleInviteCircle(tx, actorId, circleId);
  if (!canModerateCircle(await membershipRoleWithDb(tx, actorId, circleId))) {
    apiError(
      "FORBIDDEN",
      "Only a circle owner or moderator may manage invitations",
    );
  }
}

export async function createCircleInvite(
  actorId: number,
  input: CircleInviteCreateInput,
): Promise<CircleInviteCreated> {
  const limits = createLimits(input);
  const db = await requireDb();
  await requireCircleInviteSchema(db);
  return db.transaction(async (tx) => {
    await requireManager(tx, actorId, input.circleId);
    const now = await dbNow(tx);
    const active = await tx
      .select({ id: circleInvites.id })
      .from(circleInvites)
      .where(
        and(
          eq(circleInvites.circleId, input.circleId),
          isNull(circleInvites.revokedAt),
          gt(circleInvites.expiresAt, now),
          sql`${circleInvites.uses} < ${circleInvites.maxUses}`,
        ),
      )
      .limit(CIRCLE_INVITE_ACTIVE_LIMIT);
    if (active.length >= CIRCLE_INVITE_ACTIVE_LIMIT)
      apiError(
        "PRECONDITION_FAILED",
        "Revoke an active invitation before creating another",
      );
    const token = randomBytes(CIRCLE_INVITE_TOKEN_BYTES).toString("base64url");
    const expiresAt = new Date(now.getTime() + limits.expiresInSeconds * 1000);
    const [created] = await tx
      .insert(circleInvites)
      .values({
        circleId: input.circleId,
        createdBy: actorId,
        tokenHash: circleInviteTokenHash(token),
        createdAt: now,
        expiresAt,
        maxUses: limits.maxUses,
      })
      .returning({ id: circleInvites.id });
    if (!created)
      apiError("INTERNAL_SERVER_ERROR", "Unable to create invitation");
    return {
      inviteId: created.id,
      circleId: input.circleId,
      token,
      expiresAt: expiresAt.toISOString(),
      maxUses: limits.maxUses,
      path: circleInvitePath(token),
      deepLink: circleInviteDeepLink(token),
    };
  });
}

/** Guests/pre-age accounts get a uniform gate with no metadata, even for guessed tokens. */
export async function previewCircleInvite(
  actorId: number | null,
  token: string,
): Promise<CircleInvitePreview> {
  if (!isCircleInviteToken(token)) return { status: "unavailable" };
  if (actorId === null) return { status: "authentication_required" };
  const db = await requireDb();
  const access = await readViewerAccess(db, actorId);
  if (access.suspended || access.status === "refused")
    return { status: "unavailable" };
  if (access.status !== "accepted" || !access.band)
    return { status: "age_required" };
  await requireCircleInviteSchema(db);
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .select({ circleId: circleInvites.circleId })
      .from(circleInvites)
      .where(eq(circleInvites.tokenHash, circleInviteTokenHash(token)))
      .limit(1);
    if (!invite) return { status: "unavailable" };
    // Read-only preview shares the same parent serialization, without consuming or repairing anything.
    const [parent] = await tx
      .select({ id: circles.id })
      .from(circles)
      .where(eq(circles.id, invite.circleId))
      .limit(1)
      .for("share");
    if (!parent) return { status: "unavailable" };
    const [current] = await tx
      .select()
      .from(circleInvites)
      .where(eq(circleInvites.tokenHash, circleInviteTokenHash(token)))
      .limit(1);
    const now = await dbNow(tx);
    if (
      !current ||
      current.revokedAt ||
      current.expiresAt <= now ||
      current.uses >= current.maxUses
    )
      return { status: "unavailable" };
    try {
      const circle = await visibleInviteCircle(
        tx,
        actorId,
        current.circleId,
        current.createdBy,
      );
      const role = await membershipRoleWithDb(tx, actorId, circle.id);
      const { space: _space, ownerId: _ownerId, ...teaser } = circle;
      return {
        status: "ready",
        circle: {
          ...teaser,
          category: normalizeCircleCategory(teaser.category) ?? teaser.category,
        },
        expiresAt: current.expiresAt.toISOString(),
        action: isApprovedCircleRole(role)
          ? "already_member"
          : role === "pending"
            ? "pending"
            : circle.privacy === "private"
              ? "request_approval"
              : "join",
      };
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "NOT_FOUND"
      )
        return { status: "unavailable" };
      throw error;
    }
  });
}

export async function acceptCircleInvite(
  actorId: number,
  token: string,
): Promise<CircleInviteAccepted> {
  const tokenHash = circleInviteTokenHash(token);
  const db = await requireDb();
  await requireCircleInviteSchema(db);
  return db.transaction(async (tx) => {
    // Initial bounded lookup only locates the parent; parent always precedes invite/membership locks.
    const [lookup] = await tx
      .select({ circleId: circleInvites.circleId })
      .from(circleInvites)
      .where(eq(circleInvites.tokenHash, tokenHash))
      .limit(1);
    if (!lookup) unavailable();
    await lockCircleForProtectedMutation(tx, lookup.circleId);
    const [invite] = await tx
      .select()
      .from(circleInvites)
      .where(eq(circleInvites.tokenHash, tokenHash))
      .limit(1)
      .for("update");
    if (!invite) unavailable();
    await visibleInviteCircle(tx, actorId, invite.circleId, invite.createdBy);
    const [receipt] = await tx
      .select({ membershipId: circleInviteAcceptances.membershipId })
      .from(circleInviteAcceptances)
      .where(
        and(
          eq(circleInviteAcceptances.inviteId, invite.id),
          eq(circleInviteAcceptances.userId, actorId),
        ),
      )
      .limit(1);
    if (receipt) {
      const [membership] =
        receipt.membershipId === null
          ? []
          : await tx
              .select({ role: memberships.role })
              .from(memberships)
              .where(
                and(
                  eq(memberships.id, receipt.membershipId),
                  eq(memberships.circleId, invite.circleId),
                  eq(memberships.userId, actorId),
                ),
              )
              .limit(1);
      const role = membership?.role ?? null;
      return {
        circleId: invite.circleId,
        role,
        joined: isApprovedCircleRole(role),
        outcome:
          role === null
            ? "no_longer_member"
            : role === "pending"
              ? "pending"
              : "joined",
      };
    }
    const now = await dbNow(tx);
    if (
      invite.revokedAt ||
      invite.expiresAt <= now ||
      invite.uses >= invite.maxUses
    )
      unavailable();
    const state = await setCircleMembershipInTransaction(
      tx,
      actorId,
      invite.circleId,
      true,
    );
    const [membership] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.circleId, invite.circleId),
          eq(memberships.userId, actorId),
        ),
      )
      .limit(1);
    if (!membership)
      apiError(
        "INTERNAL_SERVER_ERROR",
        "Unable to confirm invitation acceptance",
      );
    await tx.insert(circleInviteAcceptances).values({
      inviteId: invite.id,
      userId: actorId,
      membershipId: membership.id,
    });
    await tx
      .update(circleInvites)
      .set({ uses: invite.uses + 1 })
      .where(eq(circleInvites.id, invite.id));
    return {
      circleId: invite.circleId,
      ...state,
      outcome: state.role === "pending" ? "pending" : "joined",
    };
  });
}

export async function revokeCircleInvite(
  actorId: number,
  circleId: number,
  inviteId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await requireCircleInviteSchema(db);
  await db.transaction(async (tx) => {
    await requireManager(tx, actorId, circleId);
    const [invite] = await tx
      .select({ id: circleInvites.id })
      .from(circleInvites)
      .where(
        and(
          eq(circleInvites.id, inviteId),
          eq(circleInvites.circleId, circleId),
        ),
      )
      .limit(1)
      .for("update");
    if (!invite) unavailable();
    await tx
      .update(circleInvites)
      .set({ revokedAt: await dbNow(tx) })
      .where(
        and(eq(circleInvites.id, inviteId), isNull(circleInvites.revokedAt)),
      );
  });
  return { success: true };
}

/** Read-only manager inventory supports revoking a token whose plaintext response was lost. */
export async function listCircleInvitesPage(
  actorId: number,
  circleId: number,
  cursor?: number,
): Promise<CircleInvitesPage> {
  const db = await requireDb();
  await requireCircleInviteSchema(db);
  return db.transaction(async (tx) => {
    const [parent] = await tx
      .select({ id: circles.id })
      .from(circles)
      .where(eq(circles.id, circleId))
      .limit(1)
      .for("share");
    if (!parent) unavailable();
    await visibleInviteCircle(tx, actorId, circleId);
    if (!canModerateCircle(await membershipRoleWithDb(tx, actorId, circleId)))
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may manage invitations",
      );
    const rows = await tx
      .select({
        id: circleInvites.id,
        circleId: circleInvites.circleId,
        createdAt: circleInvites.createdAt,
        expiresAt: circleInvites.expiresAt,
        maxUses: circleInvites.maxUses,
        uses: circleInvites.uses,
        revokedAt: circleInvites.revokedAt,
      })
      .from(circleInvites)
      .where(
        and(
          eq(circleInvites.circleId, circleId),
          ...(cursor === undefined ? [] : [lt(circleInvites.id, cursor)]),
        ),
      )
      .orderBy(desc(circleInvites.id))
      .limit(CIRCLE_INVITE_ACTIVE_LIMIT + 1);
    const page = rows.slice(0, CIRCLE_INVITE_ACTIVE_LIMIT);
    const hasMore = rows.length > CIRCLE_INVITE_ACTIVE_LIMIT;
    return {
      items: page.map((row) => ({
        inviteId: row.id,
        circleId: row.circleId,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        maxUses: row.maxUses,
        uses: row.uses,
        revokedAt: row.revokedAt?.toISOString() ?? null,
      })),
      hasMore,
      nextCursor: hasMore ? page[page.length - 1]!.id : null,
    };
  });
}
