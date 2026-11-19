import { trpc } from "@/lib/trpc";

export function useAccountDataControlsData() {
  const exportData = trpc.account.exportData.useMutation();
  const deleteAccount = trpc.account.delete.useMutation();
  const utils = trpc.useUtils();
  return { exportData, deleteAccount, utils };
}
