import { View } from "react-native";

import { C, Empty, Heading, Loading, T, s } from "@/components/circles-ui";
import { useCircleScheduledStreams } from "@/hooks/server/use-circle-scheduled-streams";
import { t } from "@/lib/i18n";
import { formatScheduledStart } from "@/lib/stream-schedule-options";
import { SPACE } from "@/lib/ui-scales";

/** What other hosts have planned in the viewer's circles, so people can plan to be there. */
export function CircleScheduledStreams({ enabled }: { enabled: boolean }) {
  const upcoming = useCircleScheduledStreams(enabled);
  const items = upcoming.data ?? [];
  if (!enabled) return null;
  if (upcoming.isLoading) {
    return (
      <View
        style={[
          s.card,
          { padding: SPACE[16], gap: SPACE[8], marginTop: SPACE[16] },
        ]}
      >
        <Heading level={2} variant="cardTitle">
          {t("live.scheduledByYourCircles")}
        </Heading>
        <Loading />
      </View>
    );
  }
  if (upcoming.isError) {
    return (
      <View
        style={[
          s.card,
          { padding: SPACE[16], gap: SPACE[8], marginTop: SPACE[16] },
        ]}
      >
        <Heading level={2} variant="cardTitle">
          {t("live.scheduledByYourCircles")}
        </Heading>
        <Empty
          headingLevel={3}
          icon="calendar-outline"
          title={t("live.weCouldntLoadCircleSchedules")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          actionLoading={upcoming.isFetching}
          onAction={() => void upcoming.refetch()}
        />
      </View>
    );
  }
  if (items.length === 0) return null;
  return (
    <View
      style={[
        s.card,
        { padding: SPACE[16], gap: SPACE[8], marginTop: SPACE[16] },
      ]}
    >
      <Heading level={2} variant="cardTitle">
        {t("live.scheduledByYourCircles")}
      </Heading>
      {items.map((item) => (
        <View
          key={item.id}
          accessible
          accessibilityLabel={t("live.scheduledStreamLabel", {
            title: item.title,
            startsAt: formatScheduledStart(new Date(item.startsAt)),
          })}
        >
          <T numberOfLines={1}>{item.title}</T>
          <T variant="meta" style={{ color: C.secondary }}>
            {formatScheduledStart(new Date(item.startsAt))}
          </T>
          <T variant="meta" style={{ color: C.secondary }}>
            {t("live.scheduledInCircleBy", {
              host: item.hostName,
              circle: item.circleName,
            })}
          </T>
        </View>
      ))}
    </View>
  );
}
