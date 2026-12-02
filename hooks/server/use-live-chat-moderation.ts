import { trpc } from "@/lib/trpc";

/** Host-only chat controls for one stream: remove a line, mute or unmute its sender. */
export function useLiveChatModeration(streamId: number) {
  const utils = trpc.useUtils();
  const refresh = () => utils.live.chat.invalidate();
  const removeChat = trpc.live.removeChat.useMutation({ onSuccess: refresh });
  const mute = trpc.live.muteViewer.useMutation({ onSuccess: refresh });
  const unmute = trpc.live.unmuteViewer.useMutation({ onSuccess: refresh });
  return {
    remove: (chatId: number) => removeChat.mutate({ streamId, chatId }),
    setMuted: (userId: number, muted: boolean) =>
      muted
        ? mute.mutate({ streamId, userId })
        : unmute.mutate({ streamId, userId }),
    busy: removeChat.isPending || mute.isPending || unmute.isPending,
    error: removeChat.error ?? mute.error ?? unmute.error,
  };
}
