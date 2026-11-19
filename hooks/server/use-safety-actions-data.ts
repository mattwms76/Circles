import { trpc } from "@/lib/trpc";

export function useSafetyActionsData({
  user,
}: {
  user: { id: number; name: string | null } | null;
}) {
  const utils = trpc.useUtils();
  const muted = trpc.social.mutedUsers.useQuery(undefined, {
    enabled: !!user,
  });
  const block = trpc.social.block.useMutation();
  const mute = trpc.social.mute.useMutation();
  const unmute = trpc.social.unmute.useMutation();
  return { utils, muted, block, mute, unmute };
}
