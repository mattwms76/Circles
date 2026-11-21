import { trpc } from "@/lib/trpc";

export function useModerationTargetCardData() {
  const submitAppeal = trpc.moderation.submitAppeal.useMutation();
  return { submitAppeal };
}
