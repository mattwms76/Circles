import { trpc } from "@/lib/trpc";

import { getA26OwnProfileQueryInput } from "@/lib/directory-ui";

export function useProfileQuery({
  personId,
  user,
  invalidPersonRoute,
}: {
  personId: number | undefined;
  user: { id: number; name: string | null } | null;
  invalidPersonRoute: boolean;
}) {
  const profile = trpc.social.profile.useQuery(
    personId ? { id: personId } : getA26OwnProfileQueryInput(user?.id),
    {
      enabled: !invalidPersonRoute && (!!personId || !!user),
      refetchOnMount: "always",
      staleTime: 0,
      retry: false,
      queryKeyHashFn: (key) =>
        JSON.stringify(["profile", user?.id ?? null, key]),
    },
  );
  return { profile };
}
