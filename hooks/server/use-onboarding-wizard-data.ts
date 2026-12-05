import type { WizardScreen } from "../../app/onboarding";
import React from "react";

import { trpc } from "@/lib/trpc";

export function useOnboardingWizardData({
  accountId,
  screen,
}: {
  accountId: number;
  currentAccountRef: React.MutableRefObject<number | null>;
  screen: WizardScreen;
}) {
  const utils = trpc.useUtils();
  const save = trpc.onboarding.save.useMutation();
  const finish = trpc.onboarding.finish.useMutation();
  const membership = trpc.social.setMembership.useMutation();
  const recommendations = trpc.onboarding.recommendations.useQuery(
    { limit: 6, viewerScope: accountId },
    {
      enabled: screen === "circles" || screen === "first-post",
      queryKeyHashFn: (key) => JSON.stringify(["onboarding", accountId, key]),
      retry: 1,
      staleTime: 0,
    },
  );
  return { utils, save, finish, membership, recommendations };
}
