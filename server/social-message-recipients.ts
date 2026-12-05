import { and, asc, eq, gt, sql } from "drizzle-orm";
import { conversationParticipants, conversations } from "../drizzle/schema";
import { apiError } from "./api-error";
import { filterNotifiableRecipients } from "./dm-safety-service";
import type { Database, SocialTransaction } from "./social-core";
const PAGE_SIZE = 200;
const RESOLUTION_DEADLINE_MS = 1_500;
/** Bounded ID pagination, no silent first-1000 truncation of approved circle read sources. */
export async function conversationReadParticipants(
  db: Database | SocialTransaction,
  conversationId: number,
  circleId: number | null,
) {
  const deadline = Date.now() + RESOLUTION_DEADLINE_MS;
  const participants: {
    userId: number;
    lastReadMessageId: number;
    approved: boolean;
  }[] = [];
  let cursor = 0;
  do {
    if (Date.now() > deadline)
      apiError(
        "SERVICE_UNAVAILABLE",
        "Conversation receipts are temporarily unavailable",
      );
    const page = await db
      .select({
        userId: conversationParticipants.userId,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
        approved:
          circleId === null
            ? sql<boolean>`true`
            : sql<boolean>`exists (select 1 from circles_app.memberships as approved_member where approved_member."circleId" = ${circleId} and approved_member."userId" = circles_app."conversationParticipants"."userId" and approved_member.role in ('owner', 'moderator', 'member') limit 1)`,
      })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          gt(conversationParticipants.userId, cursor),
        ),
      )
      .orderBy(asc(conversationParticipants.userId))
      .limit(PAGE_SIZE);
    participants.push(...page);
    if (page.length < PAGE_SIZE) return participants;
    cursor = page[page.length - 1]!.userId;
  } while (true);
}
/** Current approved participants only; filtering also enforces visibility, age, suspension and mutes. */
export async function notifiableConversationRecipients(
  db: Database | SocialTransaction,
  actorId: number,
  conversationId: number,
): Promise<number[]> {
  const [conversation] = await db
    .select({ circleId: conversations.circleId, kind: conversations.kind })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);
  if (
    !conversation ||
    (conversation.kind === "circle" && conversation.circleId === null)
  )
    return [];
  const participants = await conversationReadParticipants(
    db,
    conversationId,
    conversation.kind === "circle" ? conversation.circleId : null,
  );
  const eligible = participants
    .filter((row) => row.userId !== actorId && row.approved)
    .map((row) => row.userId);
  const recipients: number[] = [];
  const deadline = Date.now() + RESOLUTION_DEADLINE_MS;
  for (let offset = 0; offset < eligible.length; offset += PAGE_SIZE) {
    if (Date.now() > deadline)
      apiError(
        "SERVICE_UNAVAILABLE",
        "Conversation notifications are temporarily unavailable",
      );
    recipients.push(
      ...(await filterNotifiableRecipients(
        db,
        actorId,
        eligible.slice(offset, offset + PAGE_SIZE),
      )),
    );
  }
  return recipients;
}
