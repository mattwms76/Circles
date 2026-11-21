import { accountSecurityQueryHash } from "@/lib/email-auth-recovery";
import { trpc } from "@/lib/trpc";

export function useAccountSecurityContentData({
  authenticated,
  accountId,
}: {
  authenticated: boolean;
  accountId: number;
}) {
  const status = trpc.auth.security.useQuery(undefined, {
    enabled: authenticated,
    queryKeyHashFn: (key) => accountSecurityQueryHash(accountId, key),
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  return { status };
}
