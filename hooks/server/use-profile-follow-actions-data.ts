import { trpc } from "@/lib/trpc";

export function useProfileFollowActionsData() {
  const utils = trpc.useUtils();
  const follow = trpc.social.follow.useMutation();
  const direct = trpc.social.openDirect.useMutation();
  return { utils, follow, direct };
}
