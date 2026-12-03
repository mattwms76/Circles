import { useEffect } from "react";
import { usePathname, useRootNavigationState, useRouter } from "expo-router";
import { useCircles } from "@/hooks/circles-context-core";

import { useAgeGateData } from "../hooks/server/use-age-gate-data";
import { useOnboardingNavigationData } from "../hooks/server/use-onboarding-navigation-data";

/** Only the settled home route offers first-run onboarding; never hijack a deep link. */
export function OnboardingNavigation() {
  const { user, authState } = useCircles();
  const pathname = usePathname();
  const navigation = useRootNavigationState();
  const router = useRouter();
  const enabled = authState === "authenticated" && !!user && pathname === "/";
  const { status: ageStatus } = useAgeGateData({ signedIn: enabled });
  const canOfferOnboarding = enabled && ageStatus.data?.state === "accepted";
  const { status } = useOnboardingNavigationData({
    enabled: canOfferOnboarding,
  });
  useEffect(() => {
    if (
      !navigation?.key ||
      !canOfferOnboarding ||
      status.isFetching ||
      status.isError ||
      !status.isFetchedAfterMount ||
      !status.data ||
      status.data.userId !== user?.id ||
      status.data.completedAt !== null
    )
      return;
    router.replace("/onboarding");
  }, [
    canOfferOnboarding,
    navigation?.key,
    router,
    status.data,
    status.isError,
    status.isFetchedAfterMount,
    status.isFetching,
    user?.id,
  ]);
  return null;
}
