import { View } from "react-native";
import { useRouter } from "expo-router";
import { SPACE } from "../../lib/ui-scales";
import {
  ActivityOutcomeStatus,
  ActivityPreferencesPanel,
} from "@/components/activity-preferences";
import { AppShell } from "@/components/app-shell";
import { PushPermissionCard } from "@/components/push-permission-card";
import { useCircles } from "@/hooks/circles-context";
import { InPageBackControl } from "../../hooks/use-shell-back-control";
import { ACTIVITY_PREFERENCES_LOAD_ERROR } from "@/lib/activity-repairs";
import { activityScopeKey } from "@/lib/activity-ui";
import {
  Heading,
  C,
  Empty,
  IconButton,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function ActivityPreferencesScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const router = useRouter();
  const { authState, refresh, showLogin, user } = useCircles();
  // Exactly one way back: the shell header on narrow layouts, this close button on wide ones.

  return (
    <AppShell>
      {authState === "checking" ? (
        <Loading />
      ) : authState === "error" || !user ? (
        authState === "guest" ? (
          <Empty
            icon="options-outline"
            title={t("activity.chooseYourUpdatesAfterSigningIn")}
            text={t("activity.signInToDecideWhichFuture")}
            action={t("common.signIn")}
            onAction={showLogin}
          />
        ) : (
          <View style={{ gap: SPACE[10] }}>
            <ActivityOutcomeStatus
              message={ACTIVITY_PREFERENCES_LOAD_ERROR}
              tone="error"
            />
            <Empty
              icon="alert-circle-outline"
              title={t("activity.weCouldntCheckYourSignIn")}
              text={t("activity.checkYourConnectionThenTryAgain3")}
              action={t("common.tryAgain")}
              onAction={refresh}
            />
          </View>
        )
      ) : (
        <View style={{ gap: SPACE[16] }}>
          <View
            style={[s.between, { gap: SPACE[12], alignItems: "flex-start" }]}
          >
            <View style={{ flex: 1, minWidth: 0, gap: SPACE[6] }}>
              <T variant="eyebrow">{t("activity.yourActivity")}</T>
              <Heading variant="title">
                {t("activity.updatePreferences")}
              </Heading>
            </View>
            <InPageBackControl>
              <IconButton
                icon="close"
                label={t("activity.backToUpdates")}
                onPress={() => router.replace("/updates")}
              />
            </InPageBackControl>
          </View>
          <T variant="body" style={{ color: C.secondary }}>
            {t("activity.makeUpdatesFitTheWayYou")}
          </T>
          <PushPermissionCard viewerId={user.id} />
          <ActivityPreferencesPanel
            key={activityScopeKey({ viewerId: user.id })}
            viewerId={user.id}
          />
        </View>
      )}
    </AppShell>
  );
}
