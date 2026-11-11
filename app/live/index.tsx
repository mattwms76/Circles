import { SPACE } from "../../lib/ui-scales";
import { Platform, Pressable, View, type TextStyle } from "react-native";
import { Image } from "@/components/media-image";
import { useRouter } from "expo-router";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { AppShell } from "@/components/app-shell";
import { UserAvatar } from "@/components/user-avatar";
import { resolveA26LiveCreationAvailability } from "@/lib/a26-live-lobby-state";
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

export default function LiveLobby() {
  const router = useRouter();
  const { requireAuth } = useCircles();
  const lives = trpc.live.list.useQuery({}, { refetchInterval: 5000 });
  const platformStatus = trpc.platform.status.useQuery(undefined, {
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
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
          <T style={s.eyebrow}>IN THE MOMENT. TOGETHER.</T>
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
              LIVE
            </T>
          </View>
        </View>
        <Heading style={s.title}>Be here, right now.</Heading>
        <T style={{ color: C.secondary, fontSize: 13 }}>
          A front-row seat to the people and passions you love.
        </T>
        <Button
          title="Start a live conversation"
          icon="radio-outline"
          disabled={creationAvailability.kind !== "available"}
          onPress={() => requireAuth(() => router.push("/create?mode=live"))}
        />
        {creationAvailability.message && (
          <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
            <T style={{ color: C.secondary }}>{creationAvailability.message}</T>
            <Button
              title="Check availability"
              secondary
              loading={platformStatus.isFetching}
              onPress={() => {
                void platformStatus.refetch();
              }}
            />
          </View>
        )}
      </View>
      <View style={{ marginTop: 16 }}>
        {lives.isLoading ? (
          <Loading />
        ) : lives.error ? (
          <View
            accessibilityLiveRegion="polite"
            style={{ alignItems: "center", paddingVertical: 32, gap: 12 }}
          >
            <View
              style={{
                width: 66,
                height: 66,
                borderRadius: 33,
                backgroundColor: C.soft,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="radio-outline" size={28} color={C.action} />
            </View>
            <T style={{ fontSize: 19, fontWeight: "700", textAlign: "center" }}>
              Live connections are unavailable.
            </T>
            <T
              style={{ color: C.secondary, textAlign: "center", maxWidth: 330 }}
            >
              {lives.error.message}
            </T>
            <Button
              title="Try again"
              secondary
              loading={liveRetrying}
              onPress={() => {
                void lives.refetch();
              }}
            />
          </View>
        ) : !lives.data?.length ? (
          <Empty
            headingLevel={2}
            icon="radio-outline"
            title="A little quiet, for now."
            text="No active broadcasts yet. Go live, share a skill, or just spend a little time with your people."
          />
        ) : (
          lives.data.map((live) => {
            const preparing = live.liveReady === false;
            const actionLabel = preparing
              ? `Continue camera setup: ${live.title}`
              : `Open live conversation: ${live.title}`;
            const actionHint = preparing
              ? "Your stream will be visible after camera setup is complete."
              : `Hosted by ${live.host.name}.`;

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
                  source={{ uri: live.thumbnail }}
                  style={{ width: "100%", aspectRatio: 16 / 9 }}
                  contentFit="cover"
                />
                <View
                  style={{
                    position: "absolute",
                    top: 13,
                    left: 13,
                    backgroundColor: preparing ? C.sage : C.action,
                    paddingHorizontal: 9,
                    paddingVertical: 5,
                    borderRadius: 6,
                  }}
                >
                  <T
                    style={{
                      color: preparing ? C.secondary : C.actionText,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    {preparing
                      ? "CAMERA SETUP"
                      : `LIVE · ${live.viewers} watching`}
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
                    {preparing ? "Continue camera setup" : live.host.name}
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
          Real people. Real-time video.
        </Heading>
        <T style={{ fontSize: 12, color: C.secondary, lineHeight: 19 }}>
          To broadcast, allow camera and microphone access when asked. Join from
          the Circles app or a supported browser. If the video won’t connect,
          check your connection and try again.
        </T>
      </View>
    </AppShell>
  );
}
