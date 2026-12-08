import { trpc } from "@/lib/trpc";

export function useMemberTotpData({ enabled }: { enabled: boolean }) {
  const status = trpc.social.memberTotpStatus.useQuery(undefined, {
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  const begin = trpc.social.beginMemberTotp.useMutation();
  const verify = trpc.social.verifyMemberTotp.useMutation();
  const disable = trpc.social.disableMemberTotp.useMutation();
  return { status, begin, verify, disable };
}
