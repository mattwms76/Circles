/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  ilike,
  inArray,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { TRPCError } from "@trpc/server";
import { circles, memberships, posts } from "../drizzle/schema";
import { circleBans, circleMemberAudit } from "../drizzle/safety-schema";
import type { Circle, Member, Post } from "../shared/social";
import {
  CIRCLE_HOME_ID_MAX,
  CIRCLE_HOME_RULE_MAX,
  CIRCLE_HOME_RULES_MAX,
  CIRCLE_HOME_WELCOME_MAX,
  circleHomeRuleKey,
  circleHomeTextLength,
  type CircleHome,
  type CircleHomePinInput,
  type CircleHomeTextInput,
} from "../shared/circle-home";
import { assertPlatformFeature } from "./platform-settings";
import { recordMembershipApprovalActivity } from "./activity-events";
import {
  countValue,
  isApprovedCircleRole,
  membershipRoleWithDb,
  requireDb,
  socialPageLimit,
  toIso,
  canModerateCircle,
  canReadCircleContent,
  lockCircleAccessForProtectedRead,
  postOutputWithDb,
  lockCircleAccessForProtectedMutation,
  assertMediaOwnership,
  ensureProfileWithDb,
  lockCircleForProtectedMutation,
  SOCIAL_LEGACY_LIST_MAX_LIMIT,
  canViewPendingMembers,
  displayProfileWithDb,
  mapBoundedDateIdPage,
  canSetCircleRole,
  canRemoveCircleMember,
  escapeSearchLikePattern,
} from "./social-core";
import type {
  Database,
  SocialTransaction,
  CircleDateIdCursor,
  CursorPage,
  LockedManagedUpload,
  CircleRole,
} from "./social-core";
import { claimMediaOwnership } from "./social-posts";
import {
  normalizeCirclePrompt,
  readCirclePrompt,
  writeCirclePrompt,
} from "./circle-prompt";
import {
  assertCircleInViewerSpace,
  assertUserVisibleToViewer,
  circleInViewerSpaceSql,
  viewerAgeBand,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";

function normalizeCircleHomeId(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > CIRCLE_HOME_ID_MAX
  ) {
    apiError("BAD_REQUEST", "Invalid circle home identifier");
  }
  return value;
}

export function normalizeCircleHomeTextInput(
  input: CircleHomeTextInput,
): CircleHomeTextInput {
  const circleId = normalizeCircleHomeId(input.circleId);
  if (typeof input.welcomeMessage !== "string") {
    apiError("BAD_REQUEST", "Welcome message must be plain text");
  }
  const welcomeMessage = input.welcomeMessage.trim();
  if (circleHomeTextLength(welcomeMessage) > CIRCLE_HOME_WELCOME_MAX) {
    apiError("BAD_REQUEST", "Welcome message is too long");
  }
  if (
    !Array.isArray(input.rules) ||
    input.rules.length > CIRCLE_HOME_RULES_MAX
  ) {
    apiError("BAD_REQUEST", "Too many circle rules");
  }

  const seenRules = new Set<string>();
  const rules = input.rules.map((rule) => {
    if (typeof rule !== "string") {
      apiError("BAD_REQUEST", "Circle rules must be plain text");
    }
    if (/[\r\n]/.test(rule)) {
      apiError("BAD_REQUEST", "Circle rules must be single-line");
    }
    const normalized = rule.trim();
    if (
      !normalized ||
      circleHomeTextLength(normalized) > CIRCLE_HOME_RULE_MAX
    ) {
      apiError("BAD_REQUEST", "Circle rule is blank or too long");
    }
    const duplicateKey = circleHomeRuleKey(normalized);
    if (seenRules.has(duplicateKey)) {
      apiError("BAD_REQUEST", "Circle rules must be unique");
    }
    seenRules.add(duplicateKey);
    return normalized;
  });

  return { circleId, welcomeMessage, rules };
}

export function normalizeCircleHomePinInput(
  input: CircleHomePinInput,
): CircleHomePinInput {
  const circleId = normalizeCircleHomeId(input.circleId);
  if (input.postId === null) return { circleId, postId: null };
  return { circleId, postId: normalizeCircleHomeId(input.postId) };
}

export async function circleRowOrThrow(
  db: Database | SocialTransaction,
  circleId: number,
) {
  const rows = await db
    .select()
    .from(circles)
    .where(eq(circles.id, circleId))
    .limit(1);
  if (!rows[0]) apiError("NOT_FOUND", "Circle not found");
  return rows[0];
}

async function circleOutputWithDb(
  db: Database,
  circleId: number,
  viewerId: number | null = null,
): Promise<Circle> {
  const circle = await circleRowOrThrow(db, circleId);
  await assertCircleInViewerSpace(db, viewerId, circle);
  const [membershipRole, memberCount] = await Promise.all([
    membershipRoleWithDb(db, viewerId, circle.id),
    db
      .select({ total: sql<number>`count(*)` })
      .from(memberships)
      .where(
        and(
          eq(memberships.circleId, circle.id),
          inArray(memberships.role, ["owner", "moderator", "member"]),
        ),
      ),
  ]);

  return {
    id: circle.id,
    name: circle.name,
    description: circle.description,
    category: circle.category,
    image: circle.image,
    color: circle.color,
    memberCount: countValue(memberCount[0]?.total),
    ownerId: circle.ownerId,
    privacy: circle.privacy,
    ...(viewerId
      ? { role: membershipRole, joined: isApprovedCircleRole(membershipRole) }
      : {}),
  };
}

export async function listCircles(
  viewerId: number | null,
  filters: { search?: string; category?: string },
): Promise<Circle[]> {
  const db = await requireDb();
  const clauses: SQL[] = [];
  if (filters.search?.trim()) {
    const needle = `%${escapeSearchLikePattern(filters.search.trim())}%`;
    clauses.push(
      or(ilike(circles.name, needle), ilike(circles.description, needle))!,
    );
  }
  if (filters.category?.trim())
    clauses.push(ilike(circles.category, filters.category.trim()));
  clauses.push(circleInViewerSpaceSql(viewerId, circles.space));
  const rows = await db
    .select()
    .from(circles)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(circles.createdAt), asc(circles.name))
    .limit(100);
  return Promise.all(
    rows.map((circle) => circleOutputWithDb(db, circle.id, viewerId)),
  );
}

export async function getCircle(
  viewerId: number | null,
  circleId: number,
): Promise<Circle> {
  const db = await requireDb();
  return circleOutputWithDb(db, circleId, viewerId);
}

export async function listCirclesPage(
  viewerId: number | null,
  filters: {
    search?: string;
    category?: string;
    /** Limits the directory to the authenticated viewer's approved memberships. */
    joinedOnly?: boolean;
    cursor?: CircleDateIdCursor;
    limit?: number;
  },
): Promise<CursorPage<Circle, CircleDateIdCursor>> {
  if (filters.joinedOnly && !viewerId) {
    return { items: [], nextCursor: null, hasMore: false };
  }
  const db = await requireDb();
  const clauses: SQL[] = [];
  if (filters.search?.trim()) {
    const needle = `%${escapeSearchLikePattern(filters.search.trim())}%`;
    clauses.push(
      or(ilike(circles.name, needle), ilike(circles.description, needle))!,
    );
  }
  if (filters.category?.trim()) {
    clauses.push(ilike(circles.category, filters.category.trim()));
  }
  clauses.push(circleInViewerSpaceSql(viewerId, circles.space));
  if (filters.joinedOnly) {
    // `viewerId` comes only from the request context. A pending application remains a
    // discoverable private-circle teaser in the unfiltered directory, but is not a joined circle.
    clauses.push(
      sql`exists (
        select 1 from ${memberships}
        where ${memberships.circleId} = ${circles.id}
          and ${memberships.userId} = ${viewerId}
          and ${memberships.role} in ('owner', 'moderator', 'member')
      )`,
    );
  }
  if (filters.cursor) {
    const cursorCreatedAt = filters.cursor.createdAtExact
      ? sql`${filters.cursor.createdAtExact}::timestamptz`
      : filters.cursor.createdAt;
    clauses.push(
      or(
        lt(circles.createdAt, cursorCreatedAt),
        and(
          eq(circles.createdAt, cursorCreatedAt),
          lt(circles.id, filters.cursor.id),
        ),
      )!,
    );
  }
  const limit = socialPageLimit(filters.limit);
  const rows = await db
    .select({
      ...getTableColumns(circles),
      preciseCreatedAt: sql<string>`to_char(${circles.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(circles)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(circles.createdAt), desc(circles.id))
    .limit(limit + 1);
  const pageRows = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const last = pageRows[pageRows.length - 1];
  return {
    items: await Promise.all(
      pageRows.map((circle) => circleOutputWithDb(db, circle.id, viewerId)),
    ),
    nextCursor:
      hasMore && last
        ? {
            createdAt: last.createdAt,
            id: last.id,
            ...(last.preciseCreatedAt
              ? { createdAtExact: last.preciseCreatedAt }
              : {}),
          }
        : null,
    hasMore,
  };
}

async function circleHomeOutputWithDb(
  db: SocialTransaction,
  viewerId: number | null,
  circleId: number,
): Promise<CircleHome> {
  const { circle, role } = await lockCircleAccessForProtectedRead(
    db,
    viewerId,
    circleId,
  );
  if (!canReadCircleContent(circle.privacy, role)) {
    apiError(
      "FORBIDDEN",
      "You must be an approved member to access this private circle",
    );
  }

  let pinnedPost: Post | null = null;
  if (circle.pinnedPostId) {
    // Bind the target lookup to this circle before mapping. This safely hides legacy/corrupt
    // foreign metadata even before the FK has been validated against historic rows.
    const pinnedRows = await db
      .select({ id: posts.id, circleId: posts.circleId })
      .from(posts)
      .where(
        and(eq(posts.id, circle.pinnedPostId), eq(posts.circleId, circle.id)),
      )
      .limit(1);
    if (pinnedRows[0]?.circleId === circle.id) {
      try {
        pinnedPost = await postOutputWithDb(db, pinnedRows[0].id, viewerId);
      } catch (error) {
        // A post deletion may commit between the verified lookup and DTO mapper on a read path.
        // The FK clears metadata; meanwhile, omit the no-longer-current pinned item safely.
        if (!(error instanceof TRPCError) || error.code !== "NOT_FOUND")
          throw error;
      }
    }
  }

  return {
    circleId: circle.id,
    viewerId,
    welcomeMessage: circle.welcomeMessage,
    rules: [...circle.rules],
    pinnedPost,
    canManage: canModerateCircle(role),
    updatedAt: toIso(circle.updatedAt),
  };
}

export async function getCircleHome(
  viewerId: number | null,
  circleId: number,
): Promise<CircleHome> {
  const normalizedCircleId = normalizeCircleHomeId(circleId);
  const db = await requireDb();
  // Keep the visibility decision, pinned-target verification, and display mapping on the runtime
  // role connection without materializing a social profile or mutating home metadata.
  return db.transaction((tx) =>
    circleHomeOutputWithDb(tx, viewerId, normalizedCircleId),
  );
}

export async function updateCircleHome(
  userId: number,
  input: CircleHomeTextInput,
): Promise<{ success: true }> {
  const normalized = normalizeCircleHomeTextInput(input);
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { circle, role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      normalized.circleId,
    );
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may manage circle home content",
      );
    }
    const sameRules =
      circle.rules.length === normalized.rules.length &&
      circle.rules.every((rule, index) => rule === normalized.rules[index]);
    if (circle.welcomeMessage === normalized.welcomeMessage && sameRules)
      return;
    await tx
      .update(circles)
      .set({
        welcomeMessage: normalized.welcomeMessage,
        rules: normalized.rules,
        updatedAt: new Date(),
      })
      .where(eq(circles.id, normalized.circleId));
  });
  return { success: true };
}

export async function setCirclePinnedPost(
  userId: number,
  input: CircleHomePinInput,
): Promise<{ success: true }> {
  const normalized = normalizeCircleHomePinInput(input);
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { circle, role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      normalized.circleId,
    );
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may manage circle home content",
      );
    }

    if (normalized.postId !== null) {
      // The existing parent-row lock serializes this target read with deletePost's circle lock.
      const postRows = await tx
        .select({ id: posts.id, circleId: posts.circleId })
        .from(posts)
        .where(
          and(eq(posts.id, normalized.postId), eq(posts.circleId, circle.id)),
        )
        .limit(1);
      const post = postRows[0];
      // The predicate suppresses foreign posts; retain this defensive check for non-SQL mocks.
      if (!post || post.circleId !== circle.id) {
        apiError("NOT_FOUND", "Post is unavailable for this circle");
      }
    }

    if (circle.pinnedPostId === normalized.postId) return;
    await tx
      .update(circles)
      .set({ pinnedPostId: normalized.postId, updatedAt: new Date() })
      .where(eq(circles.id, normalized.circleId));
  });
  return { success: true };
}

const CIRCLE_COVER_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function isCircleCoverImageMime(mimeType: string): boolean {
  return CIRCLE_COVER_IMAGE_MIME_TYPES.has(mimeType);
}

export async function assertCircleCoverImageOwnership(
  db: SocialTransaction,
  userId: number,
  media?: string,
): Promise<LockedManagedUpload | undefined> {
  const upload = await assertMediaOwnership(db, userId, media);
  // Starter assets are an explicit trusted allowlist and have no socialUploads metadata row.
  if (!upload) return;
  if (!isCircleCoverImageMime(upload.mimeType)) {
    apiError(
      "BAD_REQUEST",
      "A circle cover must be a JPEG, PNG, or WEBP image",
    );
  }
  return upload;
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
  const circleId = await db.transaction(async (tx) => {
    await assertPlatformFeature(tx, "circleCreationEnabled");
    const space = await viewerAgeBand(tx, userId);
    if (!space)
      apiError("PRECONDITION_FAILED", "Confirm your date of birth first");
    await ensureProfileWithDb(tx, userId);
    const upload = await assertCircleCoverImageOwnership(
      tx,
      userId,
      input.image,
    );
    const created = await tx
      .insert(circles)
      .values({
        ownerId: userId,
        name: input.name.trim(),
        description: input.description.trim(),
        category: input.category.trim(),
        privacy: input.privacy,
        image: input.image?.trim() || "",
        color: input.color?.trim() || "#ED604A",
        space,
      })
      .returning({ id: circles.id });
    const id = created[0]?.id;
    if (!id) apiError("INTERNAL_SERVER_ERROR", "Unable to create circle");
    await tx
      .insert(memberships)
      .values({ circleId: id, userId, role: "owner" });
    await claimMediaOwnership(tx, upload);
    return id;
  });
  return circleOutputWithDb(db, circleId, userId);
}

export async function joinCircle(
  userId: number,
  circleId: number,
): Promise<{ role: string | null }> {
  const result = await setCircleMembership(userId, circleId, true);
  return { role: result.role };
}

export type CircleMembershipState = {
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
  return db.transaction(async (tx) => {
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
          );
        }
        const requestedRole: CircleRole =
          circle.privacy === "private" ? "pending" : "member";
        await tx
          .insert(memberships)
          .values({ circleId, userId, role: requestedRole })
          .onConflictDoNothing({
            target: [memberships.circleId, memberships.userId],
          });
      }
    } else if (role) {
      if (role === "owner") {
        apiError("FORBIDDEN", "The circle owner cannot leave their circle");
      }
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
    return {
      role: persistedRole,
      joined: isApprovedCircleRole(persistedRole),
    };
  });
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

export async function listMembers(
  userId: number | null,
  circleId: number,
): Promise<Member[]> {
  // Keep the legacy array response for staged clients, while sharing the bounded reader with the
  // cursor-first API. Callers needing the full roster must continue via membersPage.
  const page = await listMembersPage(userId, circleId, {
    limit: SOCIAL_LEGACY_LIST_MAX_LIMIT,
  });
  return page.items;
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

async function getActorAndTargetRoles(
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

export async function approveMember(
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
    await recordMembershipApprovalActivity(tx, {
      recipientId: targetUserId,
      actorId,
      sourceId: membershipId,
      circleId,
    });
  });
  return { success: true };
}

/** One active prompt per circle. An empty body clears it. Responses keep the prompt text they answered. */
export async function getCirclePrompt(
  viewerId: number | null,
  circleId: number,
) {
  const normalizedCircleId = normalizeCircleHomeId(circleId);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { circle, role } = await lockCircleAccessForProtectedRead(
      tx,
      viewerId,
      normalizedCircleId,
    );
    if (!canReadCircleContent(circle.privacy, role)) {
      apiError(
        "FORBIDDEN",
        "You must be an approved member to access this private circle",
      );
    }
    return readCirclePrompt(tx, normalizedCircleId, viewerId);
  });
}

export async function setCirclePrompt(
  userId: number,
  circleId: number,
  rawBody: string,
): Promise<{ success: true }> {
  let body: string;
  try {
    body = normalizeCirclePrompt(rawBody);
  } catch {
    apiError("BAD_REQUEST", "Circle prompt is too long");
  }
  const normalizedCircleId = normalizeCircleHomeId(circleId);
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      normalizedCircleId,
    );
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may manage the circle prompt",
      );
    }
    await writeCirclePrompt(tx, normalizedCircleId, userId, body);
  });
  return { success: true };
}

/**
 * Owner-only circle settings. Rename, description and privacy are the properties a creator could
 * previously only choose once, at creation, with no way back. Every field is optional so a caller
 * can change one thing without resending the rest.
 */
export async function updateCircle(
  actorId: number,
  circleId: number,
  input: {
    name?: string;
    description?: string;
    category?: string;
    privacy?: "public" | "private";
  },
): Promise<Circle> {
  const db = await requireDb();
  const next = {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.description !== undefined
      ? { description: input.description.trim() }
      : {}),
    ...(input.category !== undefined
      ? { category: input.category.trim() }
      : {}),
    ...(input.privacy !== undefined ? { privacy: input.privacy } : {}),
  };
  if (Object.keys(next).length === 0) {
    apiError("BAD_REQUEST", "No circle changes were supplied");
  }
  await db.transaction(async (tx) => {
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, actorId, circle);
    if (circle.ownerId !== actorId) {
      apiError("FORBIDDEN", "Only the circle owner may change its settings");
    }
    await tx
      .update(circles)
      .set({ ...next, updatedAt: new Date() })
      .where(eq(circles.id, circleId));
  });
  return circleOutputWithDb(db, circleId, actorId);
}

/**
 * Hands the circle to another approved member. The owner becomes a moderator so they keep a
 * presence but no authority; a circle can never be left without exactly one owner.
 */
export async function transferCircleOwnership(
  actorId: number,
  circleId: number,
  targetUserId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, actorId, circle);
    if (circle.ownerId !== actorId) {
      apiError("FORBIDDEN", "Only the circle owner may transfer it");
    }
    if (targetUserId === actorId) {
      apiError("BAD_REQUEST", "You already own this circle");
    }
    const { targetRole } = await getActorAndTargetRoles(
      tx,
      actorId,
      circleId,
      targetUserId,
    );
    if (targetRole !== "member" && targetRole !== "moderator") {
      apiError(
        "PRECONDITION_FAILED",
        "Only an approved member can take ownership",
      );
    }
    await tx
      .update(memberships)
      .set({ role: "moderator", updatedAt: new Date() })
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, actorId),
        ),
      );
    await tx
      .update(memberships)
      .set({ role: "owner", updatedAt: new Date() })
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, targetUserId),
        ),
      );
    await tx
      .update(circles)
      .set({ ownerId: targetUserId, updatedAt: new Date() })
      .where(eq(circles.id, circleId));
  });
  return { success: true };
}

/**
 * Deletes a circle and everything hanging off it. Owner-only, and deliberately unambiguous: the
 * rows cascade, so this is offered only for a circle the owner actually wants gone.
 */
export async function deleteCircle(
  actorId: number,
  circleId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, actorId, circle);
    if (circle.ownerId !== actorId) {
      apiError("FORBIDDEN", "Only the circle owner may delete it");
    }
    await tx.delete(circles).where(eq(circles.id, circleId));
  });
  return { success: true };
}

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
