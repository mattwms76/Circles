import type { ExportSectionPage } from "@/lib/account-export";
import { trpc } from "@/lib/trpc";

export function useAccountDataControlsData() {
  const exportData = trpc.account.exportData.useMutation();
  const deleteAccount = trpc.account.delete.useMutation();
  const utils = trpc.useUtils();
  /** Follow-up pages of the data export, fetched one section at a time. */
  const fetchExportSection = (
    input: Parameters<typeof utils.client.account.exportData.mutate>[0],
  ) =>
    utils.client.account.exportData.mutate(input) as Promise<ExportSectionPage>;
  return { exportData, deleteAccount, fetchExportSection };
}
