import { trpc } from "@/lib/trpc";

export function useCommunitySidebarData() {
  const circles = trpc.social.circles.useQuery({});
  return { circles };
}
