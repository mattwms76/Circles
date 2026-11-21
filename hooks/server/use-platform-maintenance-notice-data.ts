import { trpc } from "@/lib/trpc";

export function usePlatformMaintenanceNoticeData() {
  const status = trpc.platform.status.useQuery(undefined, {
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  return { status };
}
