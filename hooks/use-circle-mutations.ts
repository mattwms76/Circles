import { trpc } from "@/lib/trpc";

/** The server mutations the circle screen can run, kept out of the screen body. */
export function useCircleMutations() {
  const membership = trpc.social.setMembership.useMutation();
  const chat = trpc.social.openCircleChat.useMutation();
  const role = trpc.social.setRole.useMutation();
  const remove = trpc.social.removeMember.useMutation();
  const approve = trpc.social.approveMember.useMutation();
  // Declining a join request is not a removal: it must never record a ban.
  const decline = trpc.social.declineJoinRequest.useMutation();
  const deletePost = trpc.social.deletePost.useMutation();
  return { membership, chat, role, remove, approve, decline, deletePost };
}
