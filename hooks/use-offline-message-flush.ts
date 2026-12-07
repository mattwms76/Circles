import { useEffect } from "react";

import { isDefinitiveMessageApplicationError } from "../lib/messaging-state";
import { flushOfflineDraftOutbox } from "../lib/offline-draft-outbox";
import { trpc } from "../lib/trpc";
import { useConnectivity } from "./use-connectivity";

/**
 * Sends messages that were saved while offline once the API is reachable again. A message the
 * server definitively refuses (for example the person blocked you meanwhile) is dropped rather
 * than retried forever; a transport failure keeps it queued for the next reconnect.
 */
export function useOfflineMessageFlush(userId: number | undefined) {
  const connectivity = useConnectivity();
  const utils = trpc.useUtils();
  useEffect(() => {
    if (!userId || connectivity === "offline") return;
    void flushOfflineDraftOutbox(userId, async (item) => {
      if (item.kind !== "message") return;
      try {
        await utils.client.social.sendMessage.mutate({
          conversationId: item.conversationId,
          text: item.text,
          clientMessageId: item.id,
          replyToMessageId: item.replyToMessageId,
        });
      } catch (error) {
        if (!isDefinitiveMessageApplicationError(error)) throw error;
      }
    }).then(({ sent }) => {
      if (sent > 0) {
        void utils.social.conversations.invalidate();
        void utils.social.conversationsPage.invalidate();
      }
    });
  }, [connectivity, userId, utils]);
}
