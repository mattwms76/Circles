import { trpc } from "@/lib/trpc";

export function useOwnProfileActionsData() {
  const utils = trpc.useUtils();
  const updateMutation = trpc.social.updateProfile.useMutation();
  return { utils, updateMutation };
}
