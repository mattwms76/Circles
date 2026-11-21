import { trpc } from "@/lib/trpc";

export function useCircleHomeEditorData() {
  const utils = trpc.useUtils();
  const update = trpc.circleHome.update.useMutation();
  const pin = trpc.circleHome.pin.useMutation();
  return { utils, update, pin };
}
