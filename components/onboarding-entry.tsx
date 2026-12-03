import { View } from "react-native";
import { useRouter } from "expo-router";
import { SPACE } from "../lib/ui-scales";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, Icon, T } from "./circles-ui";
import { useOnboardingEntryData } from "../hooks/server/use-onboarding-entry-data";
import { t } from "../lib/i18n";

/** A small, optional entry for authenticated people who have not finished setup. */
export function OnboardingEntry() {
  const router = useRouter();
  const { user, authState } = useCircles();
  const { status } = useOnboardingEntryData({ authState, user });
  const isMatchedIncomplete =
    !!user &&
    status.data?.userId === user.id &&
    status.data.step !== "complete";

  if (!isMatchedIncomplete) return null;

  return (
    <View
      style={{
        backgroundColor: C.sage,
        borderRadius: 16,
        padding: SPACE[16],
        gap: SPACE[10],
        borderWidth: 1,
        borderColor: "#D8E1D3",
      }}
    >
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: SPACE[8] }}
      >
        <Icon name="sparkles-outline" color={C.green} size={19} />
        <T style={{ fontWeight: "800", fontSize: 16 }}>
          {t("onboarding.makeCirclesALittleMoreYours")}
        </T>
      </View>
      <T style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
        {t("onboarding.optionalPickPrivateInterestsAndExplore")}
      </T>
      <Button
        title={t("onboarding.continueOptionalSetup")}
        secondary
        onPress={() => router.push("/onboarding")}
        style={{ alignSelf: "flex-start", borderColor: "#BAC6B3" }}
      />
    </View>
  );
}
