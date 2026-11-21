import type { WizardScreen } from "../../app/onboarding";
import React from "react";

import { isCurrentOnboardingAccount } from "@/lib/onboarding-ui";

import { trpc } from "@/lib/trpc";

export function useOnboardingWizardData({
  accountId,
  currentAccountRef,
  screen,
}: {
  accountId: number;
  currentAccountRef: React.MutableRefObject<number | null>;
  screen: WizardScreen;
}) {
  const utils = trpc.useUtils();
  const save = trpc.onboarding.save.useMutation({
    onSuccess: (saved) => {
      if (
        saved.userId !== accountId ||
        !isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      )
        return;
      // Interest persistence remains successful even if a background reader
      // cannot refresh; that reader owns its existing error/retry presentation.
      void utils.social.profilesPage.invalidate().catch(() => undefined);
    },
  });
  const finish = trpc.onboarding.finish.useMutation();
  const membership = trpc.social.setMembership.useMutation();
  const recommendations = trpc.onboarding.recommendations.useQuery(
    { limit: 6 },
    {
      enabled: screen === "circles" || screen === "first-post",
      retry: 1,
      staleTime: 0,
    },
  );
  return { utils, save, finish, membership, recommendations };
}
