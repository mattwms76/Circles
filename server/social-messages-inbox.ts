/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, desc, eq, sql, type SQL } from "drizzle-orm";

import { TRPCError } from "@trpc/server";
import { createHash } from "node:crypto";
import {
  circles,
  conversationParticipants,
  conversations,
  memberships,
  profiles,
  users,
} from "../drizzle/schema";
import {
  INBOX_PAGE_DEFAULT_LIMIT,
  INBOX_PAGE_MAX_LIMIT,
  INBOX_PROJECTION_CONCURRENCY,
  isInboxSnapshot,
  mapInboxBounded,
  type InboxPage,
  type InboxPageOptions,
} from "../shared/inbox-pagination";
import type { Conversation } from "../shared/social";
import {
  assertUserVisibleToViewer,
  circleInViewerSpaceSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";
import {
  hasDirectMessageConsent,
  MESSAGE_REQUEST_SENT_MESSAGE,
  recordMessageRequest,
} from "./dm-safety-service";
import {
  ensureProfileWithDb,
  isApprovedCircleRole,
  lockCircleAccessForProtectedMutation,
  requireDb,
} from "./social-core";

import {
  authorizedConversationOutputWithDb,
  ensureConversationParticipant,
} from "./social-messages-access";

export async function listConversations(
  userId: number,
  conversationId?: number,
): Promise<Conversation[]> {
  // The legacy array shape is retained only for exact-thread consumers. Inbox callers
  // must opt into continuation rather than silently receiving a truncated array.
  if (conversationId === undefined)
    apiError("BAD_REQUEST", "Use conversationsPage to browse the inbox");
  const db = await requireDb();
  const rows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(eq(conversations.id, conversationId), inboxAccessPredicate(userId)),
    )
    .limit(1);
  if (!rows[0]) return [];
  return [await authorizedConversationOutputWithDb(db, conversationId, userId)];
}

function inboxAccessPredicate(userId: number): SQL {
  return sql`(
    (${conversations.kind} = 'direct' and exists (
      select 1 from ${conversationParticipants}
      where ${conversationParticipants.conversationId} = ${conversations.id}
        and ${conversationParticipants.userId} = ${userId}
    ) and not exists (
      select 1 from ${conversationParticipants} as other_participant
      where other_participant."conversationId" = ${conversations.id}
        and other_participant."userId" <> ${userId}
        and not ${viewerCanSeeUserSql(userId, sql`other_participant."userId"`)}
    )) or (${conversations.kind} = 'circle' and exists (
      select 1 from ${memberships}
      where ${memberships.circleId} = ${conversations.circleId}
        and ${memberships.userId} = ${userId}
        and ${memberships.role} in ('owner', 'moderator', 'member')
    ) and exists (
      select 1 from ${circles}
      where ${circles.id} = ${conversations.circleId}
        and ${circleInViewerSpaceSql(userId, circles.space)}
    ))
  )`;
}

export async function listConversationsPage(
  userId: number,
  options: InboxPageOptions = {},
): Promise<InboxPage> {
  const db = await requireDb();
  const limit = options.limit ?? INBOX_PAGE_DEFAULT_LIMIT;
  const search = options.search?.trim() ?? "";
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > INBOX_PAGE_MAX_LIMIT ||
    search.length > 120 ||
    (options.kind !== undefined &&
      options.kind !== "direct" &&
      options.kind !== "circle")
  )
    apiError("BAD_REQUEST", "Invalid inbox page");
  const scope = createHash("sha256")
    .update(
      JSON.stringify([userId, options.kind ?? null, search.toLowerCase()]),
    )
    .digest("hex");
  const cursor = options.cursor;
  if (
    cursor &&
    (!isInboxSnapshot(cursor.snapshot) ||
      cursor.scope !== scope ||
      ![
        cursor.messageCeiling,
        cursor.conversationCeiling,
        cursor.activityId,
        cursor.id,
      ].every((value) => Number.isSafeInteger(value) && value >= 0) ||
      cursor.id < 1 ||
      cursor.id > cursor.conversationCeiling ||
      cursor.activityId > cursor.messageCeiling)
  )
    apiError("BAD_REQUEST", "Inbox cursor belongs to different criteria");
  const snapshotRows = cursor
    ? []
    : await db
        .select({
          snapshot: sql<string>`pg_catalog.pg_current_snapshot()::text`,
        })
        .from(conversations)
        .limit(1);
  // Empty inboxes still need no cursor. Otherwise refuse excessive active-XID
  // lists rather than silently weakening eligibility or growing the wire DTO.
  const snapshot = cursor?.snapshot ?? snapshotRows[0]?.snapshot;
  if (!snapshot) return { items: [], nextCursor: null };
  if (!isInboxSnapshot(snapshot))
    apiError(
      "SERVICE_UNAVAILABLE",
      "Inbox snapshot is temporarily unavailable",
    );
  const conditions = [
    inboxAccessPredicate(userId),
    sql`pg_catalog.pg_visible_in_snapshot(${conversations.inboxCreatedXid}::text::pg_catalog.xid8, ${snapshot}::pg_catalog.pg_snapshot)`,
  ];
  if (options.kind) conditions.push(eq(conversations.kind, options.kind));
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(sql`(
      (${conversations.kind} = 'circle' and exists (select 1 from ${circles}
        where ${circles.id} = ${conversations.circleId} and ${circles.name} ilike ${pattern}))
      or (${conversations.kind} = 'direct' and exists (
        select 1 from ${conversationParticipants}
        join ${users} on ${users.id} = ${conversationParticipants.userId}
        left join ${profiles} on ${profiles.userId} = ${users.id}
        where ${conversationParticipants.conversationId} = ${conversations.id}
          and ${conversationParticipants.userId} <> ${userId}
          and coalesce(${profiles.name}, nullif(trim(${users.name}), ''), 'Circles member') ilike ${pattern}
      ))
    )`);
  }
  // Aggregate only authorized candidates. No conversation/participant collection is loaded.
  const ceilingRows = cursor
    ? []
    : await db
        .select({
          conversationCeiling: sql<number>`coalesce(max(${conversations.id}), 0)::integer`,
          // Drizzle strips Column qualifiers inside a single-table SELECT expression.
          // Literal static qualified names keep this correlated subquery unambiguous.
          messageCeiling: sql<number>`coalesce(max((select max(m.id) from circles_app.messages m where m."conversationId" = "circles_app"."conversations".id
            and pg_catalog.pg_visible_in_snapshot(m."inboxCreatedXid"::text::pg_catalog.xid8, ${snapshot}::pg_catalog.pg_snapshot))), 0)::integer`,
        })
        .from(conversations)
        .where(and(...conditions));
  const messageCeiling =
    cursor?.messageCeiling ?? Number(ceilingRows[0]?.messageCeiling ?? 0);
  const conversationCeiling =
    cursor?.conversationCeiling ??
    Number(ceilingRows[0]?.conversationCeiling ?? 0);
  // Full insertion XIDs exclude transactions pending at page one even if their
  // sequence allocations are below the ceiling. Immutable eligibility survives
  // later conversation updatedAt writes; DTO/access state is still current.
  const activityId = sql<number>`coalesce((select max(m.id) from circles_app.messages m
    where m."conversationId" = "circles_app"."conversations".id and m.id <= ${messageCeiling}
    and pg_catalog.pg_visible_in_snapshot(m."inboxCreatedXid"::text::pg_catalog.xid8, ${snapshot}::pg_catalog.pg_snapshot)), 0)::integer`;
  conditions.push(sql`${conversations.id} <= ${conversationCeiling}`);
  if (cursor)
    conditions.push(
      sql`(${activityId}, ${conversations.id}) < (${cursor.activityId}, ${cursor.id})`,
    );
  const candidates = await db
    .select({ id: conversations.id, activityId })
    .from(conversations)
    .where(and(...conditions))
    .orderBy(desc(activityId), desc(conversations.id))
    .limit(limit + 1);
  const consumed = candidates.slice(0, limit);
  const projected = await mapInboxBounded(
    consumed,
    INBOX_PROJECTION_CONCURRENCY,
    async (candidate) => {
      try {
        return await authorizedConversationOutputWithDb(
          db,
          candidate.id,
          userId,
        );
      } catch (error) {
        // Revocation/deletion between selection and protected projection is not content authority.
        // Consume its boundary but never swallow transient service/database failures.
        if (
          error instanceof TRPCError &&
          (error.code === "FORBIDDEN" || error.code === "NOT_FOUND")
        )
          return null;
        throw error;
      }
    },
  );
  const last = consumed.at(-1);
  return {
    items: projected.filter((item): item is Conversation => item !== null),
    nextCursor:
      candidates.length > limit && last
        ? {
            scope,
            snapshot,
            messageCeiling,
            conversationCeiling,
            activityId: Number(last.activityId),
            id: last.id,
          }
        : null,
  };
}

export async function openDirect(
  userId: number,
  targetUserId: number,
): Promise<{ id: number }> {
  if (userId === targetUserId)
    apiError("BAD_REQUEST", "You cannot message yourself");
  const db = await requireDb();
  const target = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!target.length) apiError("NOT_FOUND", "Profile not found");
  // Same space and no block in either direction.
  await assertUserVisibleToViewer(db, userId, targetUserId);
  // First contact needs consent: mutual follow, an accepted request, or an existing reply.
  if (!(await hasDirectMessageConsent(db, userId, targetUserId))) {
    await recordMessageRequest(userId, targetUserId);
    apiError("FORBIDDEN", MESSAGE_REQUEST_SENT_MESSAGE);
  }
  await Promise.all([
    ensureProfileWithDb(db, userId),
    ensureProfileWithDb(db, targetUserId),
  ]);

  const directKey = [userId, targetUserId].sort((a, b) => a - b).join(":");
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.directKey, directKey))
      .limit(1);
    const id = existing[0]?.id;
    if (id) {
      await ensureConversationParticipant(tx, id, userId);
      await ensureConversationParticipant(tx, id, targetUserId);
      return { id };
    }

    const created = await tx
      .insert(conversations)
      .values({ kind: "direct", directKey })
      .onConflictDoNothing({ target: conversations.directKey })
      .returning({ id: conversations.id });
    const createdId =
      created[0]?.id ??
      (
        await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.directKey, directKey))
          .limit(1)
      )[0]?.id;
    if (!createdId)
      apiError("INTERNAL_SERVER_ERROR", "Unable to open direct conversation");
    // Keep the two writes ordered inside this transaction so an exception after the first one
    // rolls back the conversation and its partial participant set together.
    await ensureConversationParticipant(tx, createdId, userId);
    await ensureConversationParticipant(tx, createdId, targetUserId);
    return { id: createdId };
  });
}

export async function openCircleChat(
  userId: number,
  circleId: number,
): Promise<{ id: number }> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      circleId,
    );
    if (!isApprovedCircleRole(role))
      apiError("FORBIDDEN", "Only approved members may enter circle chat");

    const existing = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.circleId, circleId))
      .limit(1);
    const id = existing[0]?.id;
    if (id) {
      await ensureConversationParticipant(tx, id, userId);
      return { id };
    }

    const created = await tx
      .insert(conversations)
      .values({ kind: "circle", circleId })
      .onConflictDoNothing({ target: conversations.circleId })
      .returning({ id: conversations.id });
    const createdId =
      created[0]?.id ??
      (
        await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.circleId, circleId))
          .limit(1)
      )[0]?.id;
    if (!createdId)
      apiError("INTERNAL_SERVER_ERROR", "Unable to open circle conversation");
    await ensureConversationParticipant(tx, createdId, userId);
    return { id: createdId };
  });
}
