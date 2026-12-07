import { useEffect } from "react";

import { isDefinitiveMessageApplicationError } from "../lib/messaging-state";
import { flushOfflineDraftOutbox } from "../lib/offline-draft-outbox";
import { trpc } from "../lib/trpc";
import { useConnectivity } from "./use-connectivity";

/**
 * Sends messages, posts and comments that were saved while offline once the API is reachable
 * again. One the server definitively refuses (for example the person blocked you meanwhile) is
 * dropped rather than retried forever; a transport failure keeps it queued for the next
 * reconnect. Messages and posts carry an idempotency id, so a replay never duplicates them.
 */
export function useOfflineMessageFlush(userId: number | undefined) {
  const connectivity = useConnectivity();
  const utils = trpc.useUtils();
  useEffect(() => {
    if (!userId || connectivity === "offline") return;
    void flushOfflineDraftOutbox(userId, async (item) => {
      try {
        if (item.kind === "message") {
          await utils.client.social.sendMessage.mutate({
            conversationId: item.conversationId,
            text: item.text,
            clientMessageId: item.id,
            replyToMessageId: item.replyToMessageId,
          });
        } else if (item.kind === "post") {
          // The draft id is the retry-safe publish id, so a replay never posts twice.
          await utils.client.social.createPost.mutate({
            text: item.text,
            mediaType: "text",
            ...(item.circleId ? { circleId: item.circleId } : {}),
            clientPublishId: item.id,
          });
        } else {
          await utils.client.social.comment.mutate({
            postId: item.postId,
            text: item.text,
          });
        }
      } catch (error) {
        if (!isDefinitiveMessageApplicationError(error)) throw error;
      }
    }).then(({ sent }) => {
      if (sent > 0) {
        void utils.social.conversations.invalidate();
        void utils.social.conversationsPage.invalidate();
        void utils.social.feedPage.invalidate();
        void utils.social.commentsPage.invalidate();
      }
    });
  }, [connectivity, userId, utils]);
}
