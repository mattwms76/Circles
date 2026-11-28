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
  gt,
  inArray,
  lt,
  ne,
  sql,
  type SQL,
} from "drizzle-orm";

import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  circles,
  comments,
  conversationParticipants,
  conversations,
  memberships,
  messages,
  profiles,
  users,
} from "../drizzle/schema";
import type { Conversation, Message } from "../shared/social";
import {
  INBOX_PAGE_DEFAULT_LIMIT,
  INBOX_PAGE_MAX_LIMIT,
  INBOX_PROJECTION_CONCURRENCY,
  isInboxSnapshot,
  mapInboxBounded,
  type InboxPage,
  type InboxPageOptions,
} from "../shared/inbox-pagination";
import {
  MESSAGE_PAGE_DEFAULT_LIMIT,
  MESSAGE_PAGE_MAX_LIMIT,
} from "../shared/message-pagination";
import { publishRealtime } from "./realtime-bus";
import { notifyUserPush } from "./push-notifications";
import { circleRowOrThrow } from "./social-circles";
import {
  lockCircleForProtectedMutation,
  isApprovedCircleRole,
  APPROVED_ROLES,
  membershipRoleWithDb,
  lockCircleAccessForProtectedMutation,
  lockCircleAccessForProtectedRead,
  DEFAULT_AVATAR,
  countValue,
  toIso,
  displayProfileWithDb,
  requireDb,
  ensureProfileWithDb,
  assertMediaOwnership,
} from "./social-core";
import type { Database, SocialTransaction } from "./social-core";
import { assertPostAccess, claimMediaOwnership } from "./social-posts";
import type { CirclesTransaction } from "./db";
import {
  assertCircleInViewerSpace,
  assertUserVisibleToViewer,
  circleInViewerSpaceSql,
  isTakenDown,
  isUserVisibleToViewer,
  notTakenDownSql,
  viewerCanSeeUserSql,
} from "./age-space";
import {
  assertMessageRateLimit,
  filterNotifiableRecipients,
  hasDirectMessageConsent,
  isBlockedEitherWay,
  MESSAGE_REQUEST_SENT_MESSAGE,
  recordMessageRequest,
} from "./dm-safety-service";
import { apiError } from "./api-error";

type ConversationMutationTransaction = CirclesTransaction;

async function ensureConversationParticipant(
  db: Database | SocialTransaction,
  conversationId: number,
  userId: number,
) {
  await db
    .insert(conversationParticipants)
    .values({ conversationId, userId })
    .onConflictDoNothing({
      target: [
        conversationParticipants.conversationId,
        conversationParticipants.userId,
      ],
    });
}

async function conversationRowOrThrow(
  db: Database | SocialTransaction,
  conversationId: number,
) {
  const rows = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);
  if (!rows[0]) apiError("NOT_FOUND", "Conversation not found");
  return rows[0];
}

async function lockConversationForMessageMutation(
  tx: ConversationMutationTransaction,
  conversationId: number,
): Promise<void> {
  const candidate = await conversationRowOrThrow(tx, conversationId);
  if (candidate.kind === "circle") {
    if (!candidate.circleId)
      apiError(
        "INTERNAL_SERVER_ERROR",
        "Circle conversation is missing its circle",
      );
    await lockCircleForProtectedMutation(tx, candidate.circleId);
  }
  const rows = await tx
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1)
    .for("update");
  if (!rows[0]) apiError("NOT_FOUND", "Conversation not found");
  const locked = await conversationRowOrThrow(tx, conversationId);
  if (locked.kind !== candidate.kind || locked.circleId !== candidate.circleId)
    apiError("CONFLICT", "Conversation changed; try again");
}

const MAX_DIRECT_COUNTERPARTS = 8;

/**
 * A direct conversation stays usable only while every other participant is visible to the viewer
 * (same age space; later also not blocked and not suspended).
 */
async function assertDirectCounterpartsVisible(
  db: Database | SocialTransaction,
  userId: number,
  conversationId: number,
): Promise<void> {
  const others = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        ne(conversationParticipants.userId, userId),
      ),
    )
    // A direct thread has two people; the bound keeps a malformed row set from fanning out.
    .limit(MAX_DIRECT_COUNTERPARTS);
  await Promise.all(
    others.map((other) =>
      assertUserVisibleToViewer(
        db,
        userId,
        other.userId,
        "Conversation not found",
      ),
    ),
  );
}

/** Sending in a direct thread needs consent with every other participant (see dm-safety-service). */
async function assertDirectMessageConsent(
  db: Database | SocialTransaction,
  userId: number,
  conversationId: number,
): Promise<void> {
  const conversation = await conversationRowOrThrow(db, conversationId);
  if (conversation.kind !== "direct") return;
  const others = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        ne(conversationParticipants.userId, userId),
      ),
    )
    // A direct thread has two people; the bound keeps a malformed row set from fanning out.
    .limit(MAX_DIRECT_COUNTERPARTS);
  const consents = await Promise.all(
    others.map((other) => hasDirectMessageConsent(db, userId, other.userId)),
  );
  if (consents.some((consented) => !consented)) {
    apiError(
      "FORBIDDEN",
      "You can message them once they accept your message request.",
    );
  }
}

async function assertConversationAccess(
  db: Database | SocialTransaction,
  userId: number,
  conversationId: number,
  options: {
    ensureCircleParticipant?: boolean;
    lockCircleForProtectedMutation?: boolean;
    lockCircleForProtectedRead?: boolean;
  } = {},
) {
  const conversation = await conversationRowOrThrow(db, conversationId);
  if (conversation.kind === "direct") {
    const participant = await db
      .select({ id: conversationParticipants.id })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);
    if (!participant.length)
      apiError("FORBIDDEN", "You are not a participant in this conversation");
    await assertDirectCounterpartsVisible(db, userId, conversationId);
    return conversation;
  }

  if (!conversation.circleId)
    apiError(
      "INTERNAL_SERVER_ERROR",
      "Circle conversation is missing its circle",
    );
  const role = options.lockCircleForProtectedMutation
    ? (
        await lockCircleAccessForProtectedMutation(
          db as SocialTransaction,
          userId,
          conversation.circleId,
        )
      ).role
    : options.lockCircleForProtectedRead
      ? (
          await lockCircleAccessForProtectedRead(
            db as SocialTransaction,
            userId,
            conversation.circleId,
          )
        ).role
      : await membershipRoleWithDb(db, userId, conversation.circleId);
  if (
    !options.lockCircleForProtectedMutation &&
    !options.lockCircleForProtectedRead
  ) {
    await assertCircleInViewerSpace(
      db,
      userId,
      await circleRowOrThrow(db, conversation.circleId),
      "Conversation not found",
    );
  }
  if (!isApprovedCircleRole(role)) {
    apiError(
      "FORBIDDEN",
      "You must be an approved circle member to access this conversation",
    );
  }
  if (options.ensureCircleParticipant) {
    await ensureConversationParticipant(db, conversation.id, userId);
  }
  return conversation;
}

async function conversationOutputWithDb(
  db: Database | SocialTransaction,
  conversationId: number,
  userId: number,
): Promise<Conversation> {
  const conversation = await conversationRowOrThrow(db, conversationId);
  const [lastRows, participantRows] = await Promise.all([
    db
      .select({ text: messages.text, media: messages.media })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversation.id),
          viewerCanSeeUserSql(userId, messages.authorId),
          notTakenDownSql("message", messages.id),
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(1),
    db
      .select({
        userId: conversationParticipants.userId,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
      })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversation.id),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1),
  ]);
  const currentParticipant = participantRows.find(
    (participant) => participant.userId === userId,
  );
  const unreadWhere = [
    eq(messages.conversationId, conversation.id),
    ne(messages.authorId, userId),
    viewerCanSeeUserSql(userId, messages.authorId),
    notTakenDownSql("message", messages.id),
  ];
  unreadWhere.push(gt(messages.id, currentParticipant?.lastReadMessageId ?? 0));
  const unreadRows = await db
    .select({ total: sql<number>`count(*)` })
    .from(messages)
    .where(and(...unreadWhere));

  if (conversation.kind === "circle") {
    if (!conversation.circleId)
      apiError(
        "INTERNAL_SERVER_ERROR",
        "Circle conversation is missing its circle",
      );
    const circle = await circleRowOrThrow(db, conversation.circleId);
    return {
      id: conversation.id,
      name: circle.name,
      avatar: circle.image,
      kind: "circle",
      circleId: circle.id,
      lastMessage: messagePreview(lastRows[0]),
      updatedAt: toIso(conversation.updatedAt),
      unread: countValue(unreadRows[0]?.total),
    };
  }

  const otherParticipants = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conversation.id),
        ne(conversationParticipants.userId, userId),
      ),
    )
    .orderBy(asc(conversationParticipants.userId))
    .limit(1);
  const otherParticipant = otherParticipants[0];
  const other = otherParticipant
    ? await displayProfileWithDb(db, otherParticipant.userId, userId)
    : null;
  return {
    id: conversation.id,
    name: other?.name ?? "Direct message",
    avatar: other?.avatar ?? DEFAULT_AVATAR,
    kind: "direct",
    circleId: null,
    otherUserId: otherParticipant?.userId ?? null,
    lastMessage: messagePreview(lastRows[0]),
    updatedAt: toIso(conversation.updatedAt),
    unread: countValue(unreadRows[0]?.total),
  };
}

async function authorizedConversationOutputWithDb(
  db: Database,
  conversationId: number,
  userId: number,
): Promise<Conversation> {
  return db.transaction(async (tx) => {
    await assertConversationAccess(tx, userId, conversationId, {
      lockCircleForProtectedRead: true,
    });
    return conversationOutputWithDb(tx, conversationId, userId);
  });
}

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

export type ReadReceiptParticipant = {
  userId: number;
  lastReadMessageId: number;
  /** For circle conversations, only a currently approved member is an active receipt source. */
  approved?: boolean;
};

function normalizedMessageReadWatermark(
  value: number | null | undefined,
): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;
}

export function advanceMessageReadWatermark(
  currentMessageId: number | null | undefined,
  throughMessageId: number,
): number {
  return Math.max(
    normalizedMessageReadWatermark(currentMessageId),
    normalizedMessageReadWatermark(throughMessageId),
  );
}

export function messageIsReadThroughWatermark(
  messageId: number,
  lastReadMessageId: number | null | undefined,
): boolean {
  return (
    Number.isSafeInteger(messageId) &&
    messageId > 0 &&
    messageId <= normalizedMessageReadWatermark(lastReadMessageId)
  );
}

export function messageReadForViewer(input: {
  authorId: number;
  viewerId: number;
  kind: "direct" | "circle";
  messageId: number;
  viewerLastReadMessageId: number;
  participants: ReadReceiptParticipant[];
}): boolean {
  if (input.authorId !== input.viewerId) {
    return messageIsReadThroughWatermark(
      input.messageId,
      input.viewerLastReadMessageId,
    );
  }
  if (input.kind === "direct") {
    return input.participants.some(
      (participant) =>
        participant.userId !== input.authorId &&
        messageIsReadThroughWatermark(
          input.messageId,
          participant.lastReadMessageId,
        ),
    );
  }
  return input.participants.some(
    (participant) =>
      participant.userId !== input.authorId &&
      participant.approved === true &&
      messageIsReadThroughWatermark(
        input.messageId,
        participant.lastReadMessageId,
      ),
  );
}

export function hasMessageContent(
  text: string,
  media?: string | null,
): boolean {
  return Boolean(text.trim() || media?.trim());
}

const CLIENT_MESSAGE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$/;

export function isValidClientMessageId(value: string): boolean {
  return CLIENT_MESSAGE_ID.test(value);
}

export function messagePreview(
  message: { text: string; media: string | null } | undefined,
): string {
  if (!message) return "No messages yet";
  return (
    message.text.trim() || (message.media ? "Attachment" : "No messages yet")
  );
}

export type MessagePageOptions = {
  /** Exclusive older-than message ID. Omit it to receive the newest live page. */
  cursor?: number;
  /** Bounded page size; router validation rejects values outside the public contract. */
  limit?: number;
};

export async function listMessages(
  userId: number,
  conversationId: number,
  options: MessagePageOptions = {},
): Promise<Message[]> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const conversation = await assertConversationAccess(
      tx,
      userId,
      conversationId,
      { lockCircleForProtectedMutation: true },
    );
    const pageLimit = Math.min(
      Math.max(Math.floor(options.limit ?? MESSAGE_PAGE_DEFAULT_LIMIT), 1),
      MESSAGE_PAGE_MAX_LIMIT,
    );
    const participantRows = await tx
      .select({ lastReadMessageId: conversationParticipants.lastReadMessageId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);
    const allParticipants = await tx
      .select({
        userId: conversationParticipants.userId,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
      })
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, conversationId));
    const activeCircleMemberIds = new Set<number>();
    if (conversation.kind === "circle" && conversation.circleId) {
      const activeMembers = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(
          and(
            eq(memberships.circleId, conversation.circleId),
            inArray(memberships.role, ["owner", "moderator", "member"]),
          ),
        );
      activeMembers.forEach((member) =>
        activeCircleMemberIds.add(member.userId),
      );
    }
    const viewerLastReadMessageId = participantRows[0]?.lastReadMessageId ?? 0;
    const rows = await tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          options.cursor ? lt(messages.id, options.cursor) : undefined,
          viewerCanSeeUserSql(userId, messages.authorId),
          notTakenDownSql("message", messages.id),
        ),
      )
      .orderBy(desc(messages.id))
      .limit(pageLimit);
    // The database reads newest-first so the exclusive ID cursor is efficient. Existing callers
    // and renderers receive an ascending page, with ID resolving tied database timestamps.
    rows.reverse();
    // One profile lookup per distinct author rather than one per message.
    const authorIds = [...new Set(rows.map((row) => row.authorId))];
    const authors = new Map(
      await Promise.all(
        authorIds.map(
          async (authorId) =>
            [
              authorId,
              await displayProfileWithDb(tx, authorId, userId),
            ] as const,
        ),
      ),
    );
    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        conversationId: row.conversationId,
        author: authors.get(row.authorId)!,
        text: row.text,
        media: row.media,
        createdAt: toIso(row.createdAt),
        read: messageReadForViewer({
          authorId: row.authorId,
          viewerId: userId,
          kind: conversation.kind,
          messageId: row.id,
          viewerLastReadMessageId,
          participants: allParticipants.map((participant) => ({
            ...participant,
            approved:
              conversation.kind === "direct" ||
              activeCircleMemberIds.has(participant.userId),
          })),
        }),
      })),
    );
  });
}

export async function sendMessage(
  userId: number,
  conversationId: number,
  input: { text: string; media?: string; clientMessageId?: string },
): Promise<Message> {
  const text = input.text.trim();
  const media = input.media?.trim() || undefined;
  const clientMessageId = input.clientMessageId?.trim() || undefined;
  if (!hasMessageContent(text, media))
    apiError("BAD_REQUEST", "A message needs text or media");
  if (clientMessageId && !isValidClientMessageId(clientMessageId)) {
    apiError("BAD_REQUEST", "Invalid client message ID");
  }
  const db = await requireDb();
  const { row, createdNew } = await db.transaction(async (tx) => {
    await lockConversationForMessageMutation(tx, conversationId);
    await assertConversationAccess(tx, userId, conversationId, {
      ensureCircleParticipant: true,
      lockCircleForProtectedMutation: true,
    });
    await assertDirectMessageConsent(tx, userId, conversationId);
    if (clientMessageId) {
      const existing = await tx
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.authorId, userId),
            eq(messages.clientMessageId, clientMessageId),
          ),
        )
        .limit(1);
      if (existing[0]) {
        if (
          existing[0].text !== text ||
          existing[0].media !== (media ?? null)
        ) {
          apiError(
            "CONFLICT",
            "A client message ID cannot be reused with different content",
          );
        }
        return { row: existing[0], createdNew: false };
      }
    }
    // The attachment check and ownership claim live with message insertion. A failed insert
    // cannot consume an upload, and a nonce retry rejects changed payload before new media work.
    // A retried message (same client id) returned above; only new messages count.
    await assertMessageRateLimit(tx, userId);
    const upload = await assertMediaOwnership(tx, userId, media);
    const created = await tx
      .insert(messages)
      .values({
        conversationId,
        authorId: userId,
        text,
        media: media ?? null,
        clientMessageId: clientMessageId ?? null,
      })
      .returning();
    const message = created[0];
    if (!message) apiError("INTERNAL_SERVER_ERROR", "Unable to send message");
    await claimMediaOwnership(tx, upload);
    // Keep message allocation and list recency in the same transaction and conversation lock.
    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));
    return { row: message, createdNew: true };
  });
  if (createdNew) {
    // Realtime first (instant for connected clients), push for the rest. Both are
    // best-effort enhancements; the message is already durably stored.
    // Recipients must be people who can still read the conversation. Circle-chat
    // participant rows persist after a member is removed or leaves (membership
    // removal deletes only the memberships row), so circle-conversation
    // recipients are resolved from current approved memberships instead of
    // participant rows; message text would otherwise leak to ex-members on
    // their lock screen. Direct conversations still use their participant rows.
    const conversationRows = await db
      .select({ circleId: conversations.circleId })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    const circleId = conversationRows[0]?.circleId ?? null;
    const others = circleId
      ? await db
          .select({ userId: conversationParticipants.userId })
          .from(conversationParticipants)
          .innerJoin(
            memberships,
            and(
              eq(memberships.userId, conversationParticipants.userId),
              eq(memberships.circleId, circleId),
              inArray(memberships.role, APPROVED_ROLES),
            ),
          )
          .where(eq(conversationParticipants.conversationId, conversationId))
      : await db
          .select({ userId: conversationParticipants.userId })
          .from(conversationParticipants)
          .where(eq(conversationParticipants.conversationId, conversationId));
    // Nobody is notified who has muted the sender, blocked them, or is in the other age space.
    const notifiable = new Set(
      await filterNotifiableRecipients(
        db,
        userId,
        others.map((other) => other.userId).filter((id) => id !== userId),
      ),
    );
    for (const other of others) {
      if (other.userId === userId || !notifiable.has(other.userId)) continue;
      publishRealtime(other.userId, {
        type: "message",
        conversationId,
        messageId: row.id,
      });
      void notifyUserPush(other.userId, {
        title: "New message",
        body: text ? text.slice(0, 120) : "You have a new message.",
        data: { kind: "message", conversationId: String(conversationId) },
      });
    }
  }
  return {
    id: row.id,
    conversationId,
    author: await ensureProfileWithDb(db, userId),
    text: row.text,
    media: row.media,
    createdAt: toIso(row.createdAt),
    // The existing response contract has no per-recipient receipt in this mutation result.
    read: false,
  };
}

export async function markConversationRead(
  userId: number,
  conversationId: number,
  throughMessageId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    await lockConversationForMessageMutation(tx, conversationId);
    await assertConversationAccess(tx, userId, conversationId, {
      ensureCircleParticipant: true,
      lockCircleForProtectedMutation: true,
    });
    const delivered = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.id, throughMessageId),
        ),
      )
      .limit(1);
    if (!delivered[0]) {
      apiError(
        "BAD_REQUEST",
        "Delivered message does not belong to this conversation",
      );
    }

    const existing = await tx
      .select({
        id: conversationParticipants.id,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
      })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);
    const now = new Date();
    const nextMessageId = advanceMessageReadWatermark(
      existing[0]?.lastReadMessageId,
      throughMessageId,
    );
    if (existing[0]) {
      if (nextMessageId > existing[0].lastReadMessageId) {
        await tx
          .update(conversationParticipants)
          .set({
            lastReadMessageId: nextMessageId,
            lastReadAt: now,
            updatedAt: now,
          })
          .where(eq(conversationParticipants.id, existing[0].id));
      }
    } else {
      await tx.insert(conversationParticipants).values({
        conversationId,
        userId,
        lastReadMessageId: nextMessageId,
        lastReadAt: now,
      });
    }
  });
  return { success: true };
}

/**
 * Checks the reporter may see what they are reporting and returns who is responsible for it.
 * Hidden or missing targets are NOT_FOUND. People can report someone they have blocked (or who
 * blocked them), and a participant can report a message in their own conversation even after
 * the other person blocked them, so blocking never gets in the way of reporting.
 */
export async function reportableTargetSubject(
  userId: number,
  targetType: "post" | "comment" | "message" | "user",
  targetId: number,
): Promise<number> {
  const db = await requireDb();
  if (targetType === "post") {
    const { post } = await assertPostAccess(db, userId, targetId);
    return post.authorId;
  }
  if (targetType === "comment") {
    const rows = await db
      .select({ postId: comments.postId, authorId: comments.authorId })
      .from(comments)
      .where(eq(comments.id, targetId))
      .limit(1);
    const comment = rows[0];
    if (!comment || (await isTakenDown(db, "comment", targetId))) {
      apiError("NOT_FOUND", "Comment not found");
    }
    await assertPostAccess(db, userId, comment.postId);
    await assertReportableUser(
      db,
      userId,
      comment.authorId,
      "Comment not found",
    );
    return comment.authorId;
  }
  if (targetType === "message") {
    const rows = await db
      .select({
        conversationId: messages.conversationId,
        authorId: messages.authorId,
        kind: conversations.kind,
      })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(eq(messages.id, targetId))
      .limit(1);
    const message = rows[0];
    if (!message || (await isTakenDown(db, "message", targetId))) {
      apiError("NOT_FOUND", "Message not found");
    }
    if (message.kind === "direct") {
      const participant = await db
        .select({ userId: conversationParticipants.userId })
        .from(conversationParticipants)
        .where(
          and(
            eq(conversationParticipants.conversationId, message.conversationId),
            eq(conversationParticipants.userId, userId),
          ),
        )
        .limit(1);
      if (!participant[0]) apiError("NOT_FOUND", "Message not found");
    } else {
      await assertConversationAccess(db, userId, message.conversationId);
      await assertReportableUser(
        db,
        userId,
        message.authorId,
        "Message not found",
      );
    }
    return message.authorId;
  }
  await assertReportableUser(db, userId, targetId, "Profile not found");
  return targetId;
}

async function assertReportableUser(
  db: Database,
  userId: number,
  targetUserId: number,
  message: string,
): Promise<void> {
  if (userId === targetUserId)
    apiError("BAD_REQUEST", "You cannot report yourself");
  if (await isUserVisibleToViewer(db, userId, targetUserId)) return;
  if (await isBlockedEitherWay(db, userId, targetUserId)) return;
  apiError("NOT_FOUND", message);
}

/**
 * Broadcasts "is composing" to the other participants of a conversation. Ephemeral by design: it
 * is published on the realtime bus, never stored, and carries no draft text. Access is checked
 * the same way a send is, so typing cannot be used to probe a conversation you cannot read.
 */
const TYPING_TTL_MS = 6_000;

export async function broadcastTyping(
  userId: number,
  conversationId: number,
): Promise<{ typing: true }> {
  const db = await requireDb();
  // Typing must not reveal that a conversation exists to anyone who cannot read it.
  await assertConversationAccess(db, userId, conversationId, {
    ensureCircleParticipant: true,
  });
  const others = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.conversationId, conversationId));
  // Only participants who could actually receive the message are told about it.
  const recipients = others
    .map((other) => other.userId)
    .filter((id) => id !== userId);
  const notifiable = new Set(
    await filterNotifiableRecipients(db, userId, recipients),
  );
  const expiresAt = Date.now() + TYPING_TTL_MS;
  for (const recipient of recipients) {
    if (!notifiable.has(recipient)) continue;
    publishRealtime(recipient, {
      type: "typing",
      conversationId,
      userId,
      expiresAt,
    });
  }
  return { typing: true as const };
}
