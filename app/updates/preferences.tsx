import { View } from "react-native";
import { useRouter } from "expo-router";
import { SPACE } from "../../lib/ui-scales";
import {
  ActivityOutcomeStatus,
  ActivityPreferencesPanel,
} from "@/components/activity-preferences";
import { AppShell } from "@/components/app-shell";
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

export default function ActivityPreferencesScreen() {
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
            title="Choose your Updates after signing in."
            text="Sign in to decide which future activity belongs in your inbox."
            action="Sign in"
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
              title="We couldn’t check your sign-in."
              text="Check your connection, then try again before changing update preferences."
              action="Try again"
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
              <T variant="eyebrow">YOUR ACTIVITY</T>
              <Heading variant="title">Update preferences</Heading>
            </View>
            <InPageBackControl>
              <IconButton
                icon="close"
                label="Back to Updates"
                onPress={() => router.replace("/updates")}
              />
            </InPageBackControl>
          </View>
          <T variant="body" style={{ color: C.secondary }}>
            Make Updates fit the way you want to keep up with your circles.
          </T>
          <ActivityPreferencesPanel
            key={activityScopeKey({ viewerId: user.id })}
            viewerId={user.id}
          />
        </View>
      )}
    </AppShell>
  );
}
