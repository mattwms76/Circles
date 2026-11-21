import React from "react";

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
    onError: (error) => {
      setMessage(error.message);
      void utils.onboarding.ageStatus.invalidate();
    },
  });
  return { confirm };
}
