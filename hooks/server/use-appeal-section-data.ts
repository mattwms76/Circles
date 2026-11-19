import { trpc } from "@/lib/trpc";

export function useAppealSectionData() {
  const decide = trpc.moderation.decideAppeal.useMutation();
  return { decide };
}
