/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, asc, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";

import {
  conversationParticipants,
  conversations,
  memberships,
  messages,
} from "../drizzle/schema";
import type { Conversation } from "../shared/social";
import {
  assertCircleInViewerSpace,
  assertUserVisibleToViewer,
  notTakenDownSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";
import type { CirclesTransaction } from "./db";
import { hasDirectMessageConsent } from "./dm-safety-service";
import { circleRowOrThrow } from "./social-circles";
import type { Database, SocialTransaction } from "./social-core";
import {
  APPROVED_ROLES,
  countValue,
  DEFAULT_AVATAR,
  displayProfileWithDb,
  isApprovedCircleRole,
  lockCircleAccessForProtectedMutation,
  lockCircleAccessForProtectedRead,
  lockCircleForProtectedMutation,
  membershipRoleWithDb,
  toIso,
} from "./social-core";
import { mutedUserIds } from "./conversation-mutes";
import { messagePreview } from "./social-message-rules";

type ConversationMutationTransaction = CirclesTransaction;

export async function ensureConversationParticipant(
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

export async function lockConversationForMessageMutation(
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
export async function assertDirectMessageConsent(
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

export async function assertConversationAccess(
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
      ...((await mutedUserIds(db, conversation.id, [userId])).has(userId)
        ? { muted: true }
        : {}),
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

/**
 * Participant rows for a conversation, plus the approved members when it belongs to a circle.
 * Sending a message and reacting to one both start from this set, so a former member is not
 * told the conversation is still active.
 */
export async function conversationRealtimeAudience(
  db: Database | SocialTransaction,
  conversationId: number,
): Promise<{
  participantIds: number[];
  approvedMemberIds: ReadonlySet<number> | null;
}> {
  const conversationRows = await db
    .select({ circleId: conversations.circleId })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);
  const circleId = conversationRows[0]?.circleId ?? null;
  const participants = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.conversationId, conversationId));
  const participantIds = participants.map((row) => row.userId);
  if (!circleId) return { participantIds, approvedMemberIds: null };
  const members = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.circleId, circleId),
        inArray(memberships.role, APPROVED_ROLES),
      ),
    );
  return {
    participantIds,
    approvedMemberIds: new Set(members.map((member) => member.userId)),
  };
}

export async function authorizedConversationOutputWithDb(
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
