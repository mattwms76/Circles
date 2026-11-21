import { trpc } from "@/lib/trpc";

export function useBlockedAndMutedPeopleData({
  user,
}: {
  user: { id: number; name: string | null } | null;
}) {
  const utils = trpc.useUtils();
  const blocked = trpc.social.blockedUsers.useQuery(undefined, {
    enabled: !!user,
  });
  const muted = trpc.social.mutedUsers.useQuery(undefined, {
    enabled: !!user,
  });
  const unblock = trpc.social.unblock.useMutation();
  const unmute = trpc.social.unmute.useMutation();
  return { utils, blocked, muted, unblock, unmute };
}
