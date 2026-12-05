import React from "react";
import { t } from "../../lib/i18n";

import { trpc } from "@/lib/trpc";

export function useAgeStepScreenData({
  onDone,
  setMessage,
}: {
  onDone: () => void;
  setMessage: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const utils = trpc.useUtils();
  const confirm = trpc.onboarding.confirmAge.useMutation({
    onSuccess: async () => {
      await utils.invalidate();
      onDone();
    },
    onError: () => {
      setMessage(t("ageGate.d1AgeSaveError"));
      void utils.onboarding.ageStatus.invalidate();
    },
  });
  return { confirm };
}
