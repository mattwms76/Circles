import { SPACE } from "../../lib/ui-scales";
import { Platform, Pressable, View, type TextStyle } from "react-native";
import { Image } from "@/components/media-image";
import { useRouter } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { AppShell } from "@/components/app-shell";
import { LiveRetryError } from "@/components/live-retry-error";
import { CircleScheduledStreams } from "@/components/live/circle-scheduled-streams";
import { ScheduledStreamsPanel } from "@/components/live/scheduled-streams-panel";
import { UserAvatar } from "@/components/user-avatar";
import { resolveA26LiveCreationAvailability } from "@/lib/live-lobby-state";
import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import { useLiveLobbyData } from "../../hooks/server/use-live-lobby-data";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function LiveLobby() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const router = useRouter();
  const { requireAuth, user } = useCircles();
  const { lives, platformStatus } = useLiveLobbyData();
  const creationAvailability = resolveA26LiveCreationAvailability({
    isLoading: platformStatus.isLoading,
    isError: platformStatus.isError,
    status: platformStatus.data,
  });
  const liveRetrying = lives.isFetching && !lives.isLoading;
  return (
    <AppShell>
      <View style={{ gap: 17 }}>
        <View style={[s.between, { flexWrap: "wrap", gap: SPACE[8] }]}>
          <T style={s.eyebrow}>{t("live.inTheMomentTogether")}</T>
          <View
            style={[
              s.row,
              {
                gap: 5,
                backgroundColor: C.soft,
                paddingHorizontal: 9,
                paddingVertical: 3,
                borderRadius: 6,
              },
            ]}
          >
            <View
              style={{
                width: 5,
                height: 5,
                backgroundColor: C.coral,
                borderRadius: 3,
              }}
            />
            <T variant="badge" style={{ color: C.secondary }}>
              {t("live.live")}
            </T>
          </View>
        </View>
        <Heading style={s.title}>{t("live.beHereRightNow")}</Heading>
        <T style={{ color: C.secondary, fontSize: 13 }}>
          {t("live.aFrontRowSeatToThe")}
        </T>
        <Button
          title={t("live.startALiveConversation")}
          icon="radio-outline"
          disabled={creationAvailability.kind !== "available"}
          onPress={() => requireAuth(() => router.push("/create?mode=live"))}
        />
        {creationAvailability.message && (
          <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
            <T style={{ color: C.secondary }}>{creationAvailability.message}</T>
            <Button
              title={t("common.checkAvailability")}
              secondary
              loading={platformStatus.isFetching}
              onPress={() => {
                void platformStatus.refetch();
              }}
            />
          </View>
        )}
      </View>
      <ScheduledStreamsPanel
        enabled={Boolean(user) && creationAvailability.kind === "available"}
      />
      <CircleScheduledStreams enabled={Boolean(user)} />
      <View style={{ marginTop: 16 }}>
        {lives.isLoading ? (
          <Loading />
        ) : lives.error ? (
          <LiveRetryError
            title={t("live.liveConnectionsAreUnavailable")}
            text={lives.error.message}
            retrying={liveRetrying}
            onRetry={() => {
              void lives.refetch();
            }}
          />
        ) : !lives.data?.length ? (
          <Empty
            headingLevel={2}
            icon="radio-outline"
            title={t("live.aLittleQuietForNow")}
            text={t("live.noActiveBroadcastsYetGoLive")}
          />
        ) : (
          lives.data.map((live) => {
            const preparing = live.liveReady === false;
            const actionLabel = preparing
              ? t("live.continueCameraSetup2", { title: live.title })
              : t("live.openLiveConversation", { title: live.title });
            const actionHint = preparing
              ? t("live.yourStreamWillBeVisibleAfter")
              : t("live.hostedBy", { name: live.host.name });

            return (
              <Pressable
                key={live.id}
                onPress={() =>
                  requireAuth(() => router.push(`/live/${live.id}`))
                }
                accessibilityRole="button"
                accessibilityLabel={actionLabel}
                accessibilityHint={actionHint}
                style={[s.card, { overflow: "hidden", marginBottom: 19 }]}
              >
                <Image
                  accessible={false}
                  source={{ uri: live.thumbnail }}
                  style={{ width: "100%", aspectRatio: 16 / 9 }}
                  contentFit="cover"
                />
                <View
                  style={{
                    position: "absolute",
                    top: 13,
                    left: 13,
                    backgroundColor: preparing ? C.secondary : C.action,
                    paddingHorizontal: 9,
                    paddingVertical: 5,
                    borderRadius: 6,
                  }}
                >
                  <T
                    style={{
                      color: C.actionText,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    {preparing
                      ? t("live.cameraSetup")
                      : t("live.liveWatching", { viewers: live.viewers })}
                  </T>
                </View>
                <View style={{ padding: SPACE[16], gap: SPACE[12] }}>
                  <Heading
                    level={2}
                    variant="cardTitle"
                    style={{ width: "100%", minWidth: 0 }}
                  >
                    {live.title}
                  </Heading>
                  <T
                    variant="meta"
                    style={[
                      { color: C.secondary },
                      Platform.OS === "web" &&
                        ({ overflowWrap: "anywhere" } as TextStyle),
                    ]}
                  >
                    {preparing ? t("live.continueCameraSetup") : live.host.name}
                  </T>
                  <View style={[s.between, { gap: SPACE[12] }]}>
                    <UserAvatar
                      uri={live.host.avatar}
                      name={live.host.name}
                      size={39}
                      userId={live.host.id}
                    />
                    <Icon name="arrow-forward" color={C.coral} size={20} />
                  </View>
                </View>
              </Pressable>
            );
          })
        )}
      </View>
      <View
        style={{
          backgroundColor: C.sage,
          borderRadius: 16,
          padding: 18,
          gap: 7,
        }}
      >
        <Heading
          level={2}
          style={{ fontSize: 13, fontWeight: "700", color: C.secondary }}
        >
          {t("live.realPeopleRealTimeVideo")}
        </Heading>
        <T style={{ fontSize: 12, color: C.secondary, lineHeight: 19 }}>
          {t("live.toBroadcastAllowCameraAndMicrophone")}
        </T>
      </View>
    </AppShell>
  );
}
