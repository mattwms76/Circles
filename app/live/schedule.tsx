import { useLocalSearchParams, useRouter } from "expo-router";
import { AppShell } from "@/components/app-shell";
import { Button, Empty, Heading, T } from "@/components/circles-ui";
import { ScheduledStreamsPanel } from "@/components/live/scheduled-streams-panel";
import { useCircles } from "@/hooks/circles-context";
import { useLiveLobbyData } from "@/hooks/server/use-live-lobby-data";
import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";
import { resolveA26LiveCreationAvailability } from "@/lib/live-lobby-state";
import { liveScheduleCopy as copy } from "@/lib/live-schedule-copy";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/use-locale";

export default function ScheduleLiveScreen() {
  useLocale();
  const params = useLocalSearchParams<{ circleId?: string | string[] }>();
  const circleId =
    params.circleId === undefined
      ? undefined
      : parsePositiveSafeId(params.circleId);
  const { user, showLogin } = useCircles();
  const router = useRouter();
  const { platformStatus } = useLiveLobbyData();
  const availability = resolveA26LiveCreationAvailability({
    isLoading: platformStatus.isLoading,
    isError: platformStatus.isError,
    status: platformStatus.data,
  });
  return (
    <AppShell>
      <Button
        title={t("live.findLiveStreams")}
        secondary
        onPress={() => router.push("/live")}
      />
      <Heading>{copy("context")}</Heading>
      {params.circleId !== undefined && circleId === undefined ? (
        <T accessibilityRole="alert">{copy("invalidContext")}</T>
      ) : !user ? (
        <Empty
          title={t("common.signIn")}
          text={t("live.signInToWatchLiveVideo")}
          action={t("common.signIn")}
          onAction={showLogin}
        />
      ) : (
        <ScheduledStreamsPanel
          enabled
          circleId={circleId}
          creationEnabled={availability.kind === "available"}
        />
      )}
      {availability.message ? <T>{availability.message}</T> : null}
    </AppShell>
  );
}
