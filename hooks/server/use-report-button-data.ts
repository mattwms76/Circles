import { trpc } from "@/lib/trpc";

export function useReportButtonData() {
  const report = trpc.safety.report.useMutation();
  return { report };
}
