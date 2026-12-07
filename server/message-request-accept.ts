import { filterNotifiableRecipients } from "./dm-safety-service";
import { notifyUserPush } from "./push-notifications";
import { publishRealtime } from "./realtime-bus";
import { requireDb } from "./require-db";

/**
 * Tells the person whose message request was accepted that the conversation is now open: their
 * inbox refreshes at once and a (deliberately generic) push goes to their devices. Skipped when
 * the sender can no longer be notified (blocked, muted, other age space). Best effort: the
 * acceptance itself has already been stored.
 */
export async function notifyMessageRequestAccepted(input: {
  accepterId: number;
  senderId: number;
  conversationId: number;
}): Promise<void> {
  try {
    const db = await requireDb();
    const notifiable = await filterNotifiableRecipients(db, input.accepterId, [
      input.senderId,
    ]);
    if (!notifiable.includes(input.senderId)) return;
    publishRealtime(input.senderId, {
      type: "message",
      conversationId: input.conversationId,
    });
    void notifyUserPush(input.senderId, {
      title: "Message request accepted",
      body: "You can now message each other.",
      data: {
        kind: "message",
        conversationId: String(input.conversationId),
      },
    });
  } catch {
    // The nudge is an enhancement; never fail the acceptance because of it.
  }
}
