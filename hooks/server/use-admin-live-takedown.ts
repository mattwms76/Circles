import { trpc } from "@/lib/trpc";

/** Platform admins only: take a live stream down, which ends it for everyone. */
export function useAdminLiveTakedown() {
  const utils = trpc.useUtils();
  const takedown = trpc.safety.adminTakedown.useMutation({
    onSuccess: () => {
      void utils.live.list.invalidate();
      void utils.live.chat.invalidate();
    },
  });
  return takedown;
}
