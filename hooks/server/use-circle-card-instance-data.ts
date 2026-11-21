import { trpc } from "@/lib/trpc";

export function useCircleCardInstanceData() {
  const utils = trpc.useUtils();
  const join = trpc.social.joinCircle.useMutation();
  return { utils, join };
}
