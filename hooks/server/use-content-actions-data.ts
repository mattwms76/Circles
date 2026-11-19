import { trpc } from "@/lib/trpc";

export function useContentActionsData() {
  const del = trpc.social.deleteComment.useMutation();
  const delMessage = trpc.social.deleteMessage.useMutation();
  return { del, delMessage };
}
