import { recordMessageRequestAcceptedActivity } from "./activity-events";
import { filterNotifiableRecipients } from "./dm-safety-service";
import { notifyUserPush } from "./push-notifications";
import { publishRealtime } from "./realtime-bus";
import { requireDb } from "./require-db";

/**
 * Tells the person whose message request was accepted that the conversation is now open: their
 * Updates inbox gets a durable row, their message inbox refreshes at once, and a (deliberately
 * generic) push goes to their devices. Skipped when the sender can no longer be notified
 * (blocked, muted, other age space). Best effort for the push/realtime nudge: the acceptance
 * itself has already been stored. The activity row is written in the same best-effort path so a
 * missing owner-approved kind migration never fails the accept mutation.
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
    try {
      await db.transaction(async (tx) => {
        await recordMessageRequestAcceptedActivity(tx, {
          recipientId: input.senderId,
          actorId: input.accepterId,
          conversationId: input.conversationId,
        });
      });
    } catch {
      // Activity kinds need migration 0073; never block acceptance on that.
    }
    publishRealtime(input.senderId, {
      type: "message",
      conversationId: input.conversationId,
    });
    publishRealtime(input.senderId, { type: "activity" });
    void notifyUserPush(input.senderId, {
      title: "Message request accepted",
      body: "You can now message each other.",
      data: {
        kind: "message_request_accepted",
        conversationId: String(input.conversationId),
      },
    });
  } catch {
    // The nudge is an enhancement; never fail the acceptance because of it.
  }
}
