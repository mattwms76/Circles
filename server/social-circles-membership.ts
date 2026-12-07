/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import {
  assertDepartureKeepsEligibleModerator,
  repairCircleGovernance,
} from "./circle-governance";
import { and, asc, desc, eq, gt, lt, ne, or, sql, type SQL } from "drizzle-orm";

import { circleBans, circleMemberAudit } from "../drizzle/safety-schema";
import { memberships } from "../drizzle/schema";
import type { Circle, Member, Profile } from "../shared/social";
import {
  recordMembershipApprovalActivity,
  recordMembershipRequestActivity,
} from "./activity-events";
import { notifyUserPush } from "./push-notifications";
import { publishRealtime } from "./realtime-bus";
import {
  assertCircleInViewerSpace,
  assertUserVisibleToViewer,
  viewerAgeBand,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";
import { assertPlatformFeature } from "./platform-settings";
import type {
  CircleDateIdCursor,
  CircleRole,
  CursorPage,
  Database,
  SocialTransaction,
} from "./social-core";
import {
  canModerateCircle,
  canReadCircleContent,
  canRemoveCircleMember,
  canSetCircleRole,
  canViewPendingMembers,
  displayProfileWithDb,
  ensureProfileWithDb,
  isApprovedCircleRole,
  lockCircleAccessForProtectedRead,
  lockCircleForProtectedMutation,
  mapBoundedDateIdPage,
  membershipRoleWithDb,
  requireDb,
  socialPageLimit,
} from "./social-core";
import { claimMediaOwnership } from "./social-posts";

import { circleOutputWithDb } from "./social-circles-core";
import { assertCircleCoverImageOwnership } from "./social-circles-home";

/**
 * Records one member-management decision. Optional schema (0049): before it is provisioned this is
 * a no-op, so deploying ahead of the migration cannot fail a role change or a removal.
 */
async function recordMemberAudit(
  tx: SocialTransaction,
  entry: {
    circleId: number;
    actorId: number;
    subjectId: number;
    action: "role_granted" | "role_revoked" | "member_removed" | "ban_lifted";
    detail?: string;
  },
): Promise<void> {
  const ready = await tx.execute(
    sql`select pg_catalog.to_regclass('circles_app."circleMemberAudit"') is not null as present`,
  );
  if ((ready.rows[0] as { present?: boolean } | undefined)?.present !== true) {
    return;
  }
  await tx.insert(circleMemberAudit).values({
    circleId: entry.circleId,
    actorId: entry.actorId,
    subjectId: entry.subjectId,
    action: entry.action,
    detail: entry.detail ?? "",
  });
}

export async function createCircleInTransaction(
  tx: SocialTransaction,
  userId: number,
  input: {
    name: string;
    description: string;
    category: string;
    privacy: "public" | "private";
    image?: string;
    color?: string;
  },
): Promise<number> {
  await assertPlatformFeature(tx, "circleCreationEnabled");
  const space = await viewerAgeBand(tx, userId);
  if (!space)
    apiError("PRECONDITION_FAILED", "Confirm your date of birth first");
  await ensureProfileWithDb(tx, userId);
  const upload = await assertCircleCoverImageOwnership(tx, userId, input.image);
  // A DEFAULT target still needs INSERT privilege. Omit the protected paused
  // column entirely, while keeping every existing explicit value/default.
  const created = await tx.execute(sql`
    INSERT INTO circles_app.circles
      ("ownerId", name, description, category, privacy, image, color, space)
    VALUES (
      ${userId}, ${input.name.trim()}, ${input.description.trim()},
      ${input.category.trim()}, ${input.privacy},
      ${input.image?.trim() || ""}, ${input.color?.trim() || "#ED604A"}, ${space}
    )
    RETURNING id
  `);
  const id: unknown = created.rows[0]?.id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    apiError("INTERNAL_SERVER_ERROR", "Unable to create circle");
  }
  await tx.insert(memberships).values({ circleId: id, userId, role: "owner" });
  await claimMediaOwnership(tx, upload);
  return id;
}

export async function createCircle(
  userId: number,
  input: {
    name: string;
    description: string;
    category: string;
    privacy: "public" | "private";
    image?: string;
    color?: string;
  },
): Promise<Circle> {
  const db = await requireDb();
  const circleId = await db.transaction((tx) =>
    createCircleInTransaction(tx, userId, input),
  );
  return circleOutputWithDb(db, circleId, userId);
}

export async function joinCircle(
  userId: number,
  circleId: number,
): Promise<{ role: string | null }> {
  const result = await setCircleMembership(userId, circleId, true);
  return { role: result.role };
}

type CircleMembershipState = {
  role: CircleRole | null;
  joined: boolean;
};

export async function setCircleMembership(
  userId: number,
  circleId: number,
  desiredJoined: boolean,
  options: { requireExistingWhenLeaving?: boolean } = {},
): Promise<CircleMembershipState> {
  const db = await requireDb();
  const result = await db.transaction(async (tx) => {
    let requestRecipients: number[] = [];
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, userId, circle);
    const role = await membershipRoleWithDb(tx, userId, circleId);
    if (desiredJoined) {
      if (!role) {
        // A removed member stays removed. Without this the deleted membership row was simply
        // recreated on the next join tap, so removal from a public circle lasted one refresh.
        // Optional schema (0047): until it is provisioned, joins keep their previous
        // behaviour instead of failing on a missing table.
        const bansReady = await tx.execute(
          sql`select pg_catalog.to_regclass('circles_app."circleBans"') is not null as present`,
        );
        const banned =
          (bansReady.rows[0] as { present?: boolean } | undefined)?.present ===
          true
            ? await tx
                .select({ one: sql`1` })
                .from(circleBans)
                .where(
                  and(
                    eq(circleBans.circleId, circleId),
                    eq(circleBans.userId, userId),
                  ),
                )
                .limit(1)
            : [];
        if (banned[0]) {
          apiError(
            "FORBIDDEN",
            "You were removed from this circle and cannot rejoin",
            "banned_from_circle",
          );
        }
        const requestedRole: CircleRole =
          circle.privacy === "private" ? "pending" : "member";
        const inserted = await tx
          .insert(memberships)
          .values({ circleId, userId, role: requestedRole })
          .onConflictDoNothing({
            target: [memberships.circleId, memberships.userId],
          })
          .returning({ id: memberships.id });
        if (requestedRole === "pending" && inserted[0]) {
          requestRecipients = await recordMembershipRequestActivity(tx, {
            actorId: userId,
            sourceId: inserted[0].id,
            circleId,
          });
        }
      }
    } else if (role) {
      if (role === "owner") {
        apiError(
          "FORBIDDEN",
          "The circle owner cannot leave their circle",
          "owner_cannot_leave",
        );
      }
      await assertDepartureKeepsEligibleModerator(tx, circle, userId);
      await tx
        .delete(memberships)
        .where(
          and(
            eq(memberships.circleId, circleId),
            eq(memberships.userId, userId),
          ),
        );
    } else if (options.requireExistingWhenLeaving) {
      apiError("NOT_FOUND", "You are not a member of this circle");
    }
    const persistedRole = desiredJoined
      ? await membershipRoleWithDb(tx, userId, circleId)
      : null;
    if (desiredJoined && !persistedRole) {
      apiError("INTERNAL_SERVER_ERROR", "Unable to confirm circle membership");
    }
    if (desiredJoined && isApprovedCircleRole(persistedRole)) {
      await repairCircleGovernance(tx, circleId, { freezeWrites: false });
    }
    return {
      role: persistedRole,
      joined: isApprovedCircleRole(persistedRole),
      requestRecipients,
    };
  });
  for (const recipientId of result.requestRecipients) {
    publishRealtime(recipientId, { type: "activity" });
    void notifyUserPush(recipientId, {
      title: "Circles",
      body: "Open Circles to check for updates.",
      data: { kind: "membership_requested", circleId: String(circleId) },
    });
  }
  return { role: result.role, joined: result.joined };
}

export async function leaveCircle(
  userId: number,
  circleId: number,
): Promise<{ success: true }> {
  await setCircleMembership(userId, circleId, false, {
    requireExistingWhenLeaving: true,
  });
  return { success: true };
}

export async function listMembersPage(
  userId: number | null,
  circleId: number,
  options: { cursor?: CircleDateIdCursor; limit?: number } = {},
): Promise<CursorPage<Member, CircleDateIdCursor>> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { circle, role: viewerRole } = await lockCircleAccessForProtectedRead(
      tx,
      userId,
      circleId,
    );
    if (!canReadCircleContent(circle.privacy, viewerRole)) {
      apiError(
        "FORBIDDEN",
        "You must be an approved member to access this private circle",
      );
    }
    const clauses: SQL[] = [
      eq(memberships.circleId, circleId),
      viewerCanSeeUserSql(userId, memberships.userId),
    ];
    if (!canViewPendingMembers(viewerRole)) {
      clauses.push(ne(memberships.role, "pending"));
    }
    if (options.cursor) {
      const cursorCreatedAt = options.cursor.createdAtExact
        ? sql`${options.cursor.createdAtExact}::timestamptz`
        : options.cursor.createdAt;
      clauses.push(
        or(
          gt(memberships.createdAt, cursorCreatedAt),
          and(
            eq(memberships.createdAt, cursorCreatedAt),
            gt(memberships.id, options.cursor.id),
          ),
        )!,
      );
    }
    const limit = socialPageLimit(options.limit);
    const rows = await tx
      .select({
        id: memberships.id,
        userId: memberships.userId,
        role: memberships.role,
        createdAt: memberships.createdAt,
        preciseCreatedAt: sql<string>`to_char(${memberships.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(memberships)
      .where(and(...clauses))
      .orderBy(asc(memberships.createdAt), asc(memberships.id))
      .limit(limit + 1);
    return mapBoundedDateIdPage(rows, limit, async (row) => ({
      user: await displayProfileWithDb(tx, row.userId, userId),
      role: row.role as CircleRole,
    }));
  });
}

/**
 * Locks the circle and loads both roles for a member-management write. The actor must be in the
 * circle's age space and able to see the target (same space, no block, not suspended); anything
 * else looks like a missing circle or member so nothing leaks across spaces.
 */
async function lockForMemberManagement(
  tx: SocialTransaction,
  actorId: number,
  circleId: number,
  targetUserId: number,
) {
  const circle = await lockCircleForProtectedMutation(tx, circleId);
  await assertCircleInViewerSpace(tx, actorId, circle);
  const roles = await getActorAndTargetRoles(
    tx,
    actorId,
    circleId,
    targetUserId,
  );
  await assertUserVisibleToViewer(
    tx,
    actorId,
    targetUserId,
    "Circle member not found",
  );
  return roles;
}

export async function getActorAndTargetRoles(
  db: Database | SocialTransaction,
  actorId: number,
  circleId: number,
  targetUserId: number,
) {
  const [actorRole, targetRole] = await Promise.all([
    membershipRoleWithDb(db, actorId, circleId),
    membershipRoleWithDb(db, targetUserId, circleId),
  ]);
  if (!actorRole) apiError("FORBIDDEN", "You are not a member of this circle");
  if (!targetRole) apiError("NOT_FOUND", "Circle member not found");
  return { actorRole, targetRole };
}

export async function setMemberRole(
  actorId: number,
  circleId: number,
  targetUserId: number,
  role: "moderator" | "member",
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { actorRole, targetRole } = await lockForMemberManagement(
      tx,
      actorId,
      circleId,
      targetUserId,
    );
    if (!canSetCircleRole(actorRole, targetRole) || targetRole === "pending") {
      apiError(
        "FORBIDDEN",
        "Only the owner may change a non-owner member’s role",
      );
    }
    await tx
      .update(memberships)
      .set({ role, updatedAt: new Date() })
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, targetUserId),
        ),
      );
    await recordMemberAudit(tx, {
      circleId,
      actorId,
      subjectId: targetUserId,
      action: role === "moderator" ? "role_granted" : "role_revoked",
      detail: role,
    });
  });
  return { success: true };
}

export async function removeMember(
  actorId: number,
  circleId: number,
  targetUserId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { actorRole, targetRole } = await lockForMemberManagement(
      tx,
      actorId,
      circleId,
      targetUserId,
    );
    if (!canRemoveCircleMember(actorRole, targetRole)) {
      apiError("FORBIDDEN", "You cannot remove this circle member");
    }
    await tx
      .delete(memberships)
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, targetUserId),
        ),
      );
    await recordMemberAudit(tx, {
      circleId,
      actorId,
      subjectId: targetUserId,
      action: "member_removed",
    });
    // Removal is a ban: record it so the deleted row cannot be recreated by a fresh join.
    // Optional schema (0047): before it is provisioned, removal behaves as it always did.
    const bansReady = await tx.execute(
      sql`select pg_catalog.to_regclass('circles_app."circleBans"') is not null as present`,
    );
    if (
      (bansReady.rows[0] as { present?: boolean } | undefined)?.present === true
    ) {
      await tx
        .insert(circleBans)
        .values({ circleId, userId: targetUserId, bannedBy: actorId })
        .onConflictDoNothing({
          target: [circleBans.circleId, circleBans.userId],
        });
    }
  });
  return { success: true };
}

/** Lifts a ban so a removed member may join again. Owner or moderator only, same lock order. */
export async function unbanCircleMember(
  actorId: number,
  circleId: number,
  targetUserId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    // A banned person has no membership left and is usually not visible to the moderator, so the
    // member-management lock (which requires the target to be visible) cannot be used here. The
    // checks that matter for lifting a ban are: the circle is in the actor's space, the actor can
    // moderate it, and a ban actually exists.
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, actorId, circle);
    const actorRole = await membershipRoleWithDb(tx, actorId, circleId);
    if (!canModerateCircle(actorRole)) {
      apiError("FORBIDDEN", "Only an owner or moderator may lift a ban");
    }
    const lifted = await tx
      .delete(circleBans)
      .where(
        and(
          eq(circleBans.circleId, circleId),
          eq(circleBans.userId, targetUserId),
        ),
      )
      .returning({ userId: circleBans.userId });
    if (lifted.length === 0) {
      apiError("NOT_FOUND", "That member is not banned from this circle");
    }
    await recordMemberAudit(tx, {
      circleId,
      actorId,
      subjectId: targetUserId,
      action: "ban_lifted",
    });
  });
  return { success: true };
}

/**
 * Declines a pending join request. Owner or moderator only, the same authority as approving one.
 * Only a still-pending row is deleted, and no ban is recorded: the person may ask again later.
 * The audit entry reuses the 0049 action vocabulary (member_removed, detail request_declined), so
 * no CHECK change is needed before this can be deployed.
 */
export async function declineJoinRequest(
  actorId: number,
  circleId: number,
  targetUserId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { actorRole, targetRole } = await lockForMemberManagement(
      tx,
      actorId,
      circleId,
      targetUserId,
    );
    if (!canModerateCircle(actorRole) || targetRole !== "pending") {
      apiError(
        "FORBIDDEN",
        "Only an owner or moderator may decline a pending join request",
      );
    }
    const declined = await tx
      .delete(memberships)
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, targetUserId),
          eq(memberships.role, "pending"),
        ),
      )
      .returning({ id: memberships.id });
    if (declined.length === 0) {
      apiError("NOT_FOUND", "That join request is no longer pending");
    }
    await recordMemberAudit(tx, {
      circleId,
      actorId,
      subjectId: targetUserId,
      action: "member_removed",
      detail: "request_declined",
    });
  });
  return { success: true };
}

export type CircleBan = { user: Profile; bannedAt: string };

/**
 * The people banned from a circle, newest ban first, so an owner or moderator can lift one.
 * Bans on people the viewer cannot currently see (other age space, a block either way, a
 * suspension) are left out, matching the member list. Before the optional 0050 bans table is
 * provisioned there is nothing to list.
 */
export async function listCircleBansPage(
  actorId: number,
  circleId: number,
  options: { cursor?: CircleDateIdCursor; limit?: number } = {},
): Promise<CursorPage<CircleBan, CircleDateIdCursor>> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { role } = await lockCircleAccessForProtectedRead(
      tx,
      actorId,
      circleId,
    );
    if (!canModerateCircle(role)) {
      apiError("FORBIDDEN", "Only an owner or moderator may view bans");
    }
    const bansReady = await tx.execute(
      sql`select pg_catalog.to_regclass('circles_app."circleBans"') is not null as present`,
    );
    if (
      (bansReady.rows[0] as { present?: boolean } | undefined)?.present !== true
    ) {
      return { items: [], nextCursor: null, hasMore: false };
    }
    const clauses: SQL[] = [
      eq(circleBans.circleId, circleId),
      viewerCanSeeUserSql(actorId, circleBans.userId),
    ];
    if (options.cursor) {
      const cursorCreatedAt = options.cursor.createdAtExact
        ? sql`${options.cursor.createdAtExact}::timestamptz`
        : options.cursor.createdAt;
      clauses.push(
        or(
          lt(circleBans.createdAt, cursorCreatedAt),
          and(
            eq(circleBans.createdAt, cursorCreatedAt),
            lt(circleBans.id, options.cursor.id),
          ),
        )!,
      );
    }
    const limit = socialPageLimit(options.limit);
    const rows = await tx
      .select({
        id: circleBans.id,
        userId: circleBans.userId,
        createdAt: circleBans.createdAt,
        preciseCreatedAt: sql<string>`to_char(${circleBans.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(circleBans)
      .where(and(...clauses))
      .orderBy(desc(circleBans.createdAt), desc(circleBans.id))
      .limit(limit + 1);
    return mapBoundedDateIdPage(rows, limit, async (row) => ({
      user: await displayProfileWithDb(tx, row.userId, actorId),
      bannedAt: row.createdAt.toISOString(),
    }));
  });
}

export async function approveMember(
  actorId: number,
  circleId: number,
  targetUserId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  const recorded = await db.transaction(async (tx) => {
    const { actorRole, targetRole } = await lockForMemberManagement(
      tx,
      actorId,
      circleId,
      targetUserId,
    );
    if (!canModerateCircle(actorRole) || targetRole !== "pending") {
      apiError(
        "FORBIDDEN",
        "Only an owner or moderator may approve a pending member",
      );
    }
    const approved = await tx
      .update(memberships)
      .set({ role: "member", updatedAt: new Date() })
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, targetUserId),
        ),
      )
      .returning({ id: memberships.id });
    const membershipId = approved[0]?.id;
    if (!membershipId) {
      apiError("INTERNAL_SERVER_ERROR", "Unable to approve the pending member");
    }
    return recordMembershipApprovalActivity(tx, {
      recipientId: targetUserId,
      actorId,
      sourceId: membershipId,
      circleId,
    });
  });
  if (recorded) {
    publishRealtime(targetUserId, { type: "activity" });
    void notifyUserPush(targetUserId, {
      title: "Circles",
      body: "Open Circles to check for updates.",
      data: { kind: "membership_approved", circleId: String(circleId) },
    });
  }
  return { success: true };
}
