import { trpc } from "@/lib/trpc";

export function useAppShellData({
  ownProfileInput,
}: {
  ownProfileInput: { id: number } | undefined;
}) {
  const myProfile = trpc.social.profile.useQuery(ownProfileInput, {
    enabled: ownProfileInput !== undefined,
  });
  return { myProfile };
}
