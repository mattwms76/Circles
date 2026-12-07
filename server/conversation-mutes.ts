import { and, eq, inArray } from "drizzle-orm";

import { conversationMutes } from "../drizzle/conversation-mutes-schema";
import { apiError } from "./api-error";
import { requireDb } from "./require-db";
import type { Database, SocialTransaction } from "./social-core";
import { assertConversationAccess } from "./social-messages-access";

/** The table ships in prepared migration 0066; before it is applied nobody is muted. */
function isMissingMuteTable(error: unknown): boolean {
  const code =
    (error as { code?: string; cause?: { code?: string } } | null)?.code ??
    (error as { cause?: { code?: string } } | null)?.cause?.code;
  return code === "42P01" || code === "3F000";
}

/** Which of these people have muted the conversation. Empty when muting is not set up yet. */
export async function mutedUserIds(
  db: Database | SocialTransaction,
  conversationId: number,
  userIds: number[],
): Promise<Set<number>> {
  if (!userIds.length) return new Set();
  try {
    return await db.transaction(async (savepoint) => {
      const rows = await savepoint
        .select({ userId: conversationMutes.userId })
        .from(conversationMutes)
        .where(
          and(
            eq(conversationMutes.conversationId, conversationId),
            inArray(conversationMutes.userId, userIds),
          ),
        );
      return new Set(rows.map((row) => row.userId));
    });
  } catch (error) {
    if (isMissingMuteTable(error)) return new Set();
    throw error;
  }
}

/** Mute or unmute new-message pushes for the caller. Messages themselves are unaffected. */
export async function setConversationMute(
  userId: number,
  conversationId: number,
  muted: boolean,
): Promise<{ muted: boolean }> {
  const db = await requireDb();
  try {
    await db.transaction(async (tx) => {
      await assertConversationAccess(tx, userId, conversationId);
      if (muted) {
        await tx
          .insert(conversationMutes)
          .values({ userId, conversationId })
          .onConflictDoNothing();
      } else {
        await tx
          .delete(conversationMutes)
          .where(
            and(
              eq(conversationMutes.userId, userId),
              eq(conversationMutes.conversationId, conversationId),
            ),
          );
      }
    });
  } catch (error) {
    if (isMissingMuteTable(error)) {
      apiError(
        "PRECONDITION_FAILED",
        "Muting conversations is not available yet",
      );
    }
    throw error;
  }
  return { muted };
}
