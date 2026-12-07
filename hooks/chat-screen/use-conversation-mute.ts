import { useState } from "react";

import { trpc } from "@/lib/trpc";

/** Mute or unmute new-message pushes for one conversation, then refresh the inbox metadata. */
export function useConversationMute(conversationId: number | null) {
  const utils = trpc.useUtils();
  const mutation = trpc.social.setConversationMuted.useMutation();
  const [failed, setFailed] = useState(false);
  const setMuted = async (muted: boolean) => {
    if (conversationId === null) return;
    setFailed(false);
    try {
      await mutation.mutateAsync({ conversationId, muted });
      await utils.social.conversations.invalidate();
    } catch {
      setFailed(true);
    }
  };
  return { setMuted, pending: mutation.isPending, failed };
}
