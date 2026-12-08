import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { Button, C, Empty, Heading, Input, Loading, T, s } from "@/components/circles-ui";
import { useScheduledStreams } from "@/hooks/server/use-scheduled-streams";
import { SPACE } from "@/lib/ui-scales";
import {
  formatScheduledStart,
  scheduleOptions,
} from "@/lib/stream-schedule-options";
import { confirmAction } from "@/lib/confirm-action";
import { t } from "@/lib/i18n";

/**
 * Lets a host plan a stream ahead. The server pushes them a reminder 15 minutes before it starts;
 * going live is still the normal "Go live" flow, so nothing here touches the camera.
 */
export function ScheduledStreamsPanel({ enabled }: { enabled: boolean }) {
  const { upcoming, schedule, cancel, circles } = useScheduledStreams(enabled);
  const [circleId, setCircleId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const options = useMemo(() => scheduleOptions(), []);
  const [choice, setChoice] = useState(options[1]?.key ?? "1h");
  const [error, setError] = useState<string | null>(null);

  if (!enabled) return null;

  const chosen = options.find((option) => option.key === choice);
  const trimmed = title.trim();

  const submit = () => {
    if (!chosen || !trimmed) return;
    setError(null);
    schedule.mutate(
      { title: trimmed, startsAt: chosen.startsAt.toISOString(), circleId },
      {
        onSuccess: () => {
          setTitle("");
          setCircleId(null);
        },
        onError: (failure) => setError(failure.message),
      },
    );
  };

  const items = upcoming.data ?? [];
  const joinedCircles = (circles.data ?? []).filter((item) => item.joined);

  return (
    <View style={[s.card, { padding: SPACE[16], gap: SPACE[12] }]}>
      <Heading level={2} variant="cardTitle">
        {t("live.scheduleAStream")}
      </Heading>
      <T variant="meta" style={{ color: C.secondary }}>
        {t("live.scheduleReminderNote")}
      </T>
      <Input
        label={t("live.streamTitle")}
        value={title}
        onChangeText={setTitle}
        placeholder={t("live.whatAreYouStreaming")}
        accessibilityLabel={t("live.streamTitle")}
        maxLength={160}
      />
      <View
        style={[s.row, { flexWrap: "wrap", gap: SPACE[8] }]}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("live.startTime")}
      >
        {options.map((option) => {
          const selected = option.key === choice;
          return (
            <Pressable
              key={option.key}
              onPress={() => setChoice(option.key)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label}
              style={{
                minHeight: 44,
                justifyContent: "center",
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 18,
                backgroundColor: selected ? C.action : C.soft,
              }}
            >
              <T
                variant="meta"
                style={{ color: selected ? C.actionText : C.secondary }}
              >
                {option.label}
              </T>
            </Pressable>
          );
        })}
      </View>
      {joinedCircles.length > 0 ? (
        <View
          style={[s.row, { flexWrap: "wrap", gap: SPACE[8] }]}
          accessibilityRole="radiogroup"
          accessibilityLabel={t("live.whoCanSeeThis")}
        >
          {[{ id: null, name: t("live.justMe") }, ...joinedCircles].map(
            (option) => {
              const selected = option.id === circleId;
              return (
                <Pressable
                  key={option.id ?? "me"}
                  onPress={() => setCircleId(option.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={option.name}
                  style={{
                    minHeight: 44,
                    justifyContent: "center",
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 18,
                    backgroundColor: selected ? C.action : C.soft,
                  }}
                >
                  <T
                    variant="meta"
                    numberOfLines={1}
                    style={{ color: selected ? C.actionText : C.secondary }}
                  >
                    {option.name}
                  </T>
                </Pressable>
              );
            },
          )}
        </View>
      ) : null}
      {error ? (
        <T variant="meta" style={{ color: C.coral }} accessibilityRole="alert">
          {error}
        </T>
      ) : null}
      <Button
        title={t("live.schedule")}
        icon="calendar-outline"
        onPress={submit}
        loading={schedule.isPending}
        disabled={!trimmed || !chosen}
      />

      {upcoming.isLoading ? (
        <Loading />
      ) : upcoming.isError ? (
        <Empty
          headingLevel={3}
          icon="calendar-outline"
          title={t("live.weCouldntLoadYourScheduledStreams")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          actionLoading={upcoming.isFetching}
          onAction={() => void upcoming.refetch()}
        />
      ) : items.length > 0 ? (
        <View style={{ gap: SPACE[8] }}>
          <Heading level={3} variant="label">
            {t("live.comingUp")}
          </Heading>
          {items.map((item) => (
            <View
              key={item.id}
              style={[s.between, { gap: SPACE[12] }]}
              accessible
              accessibilityLabel={t("live.scheduledStreamLabel", {
                title: item.title,
                startsAt: formatScheduledStart(new Date(item.startsAt)),
              })}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <T numberOfLines={1}>{item.title}</T>
                <T variant="meta" style={{ color: C.secondary }}>
                  {formatScheduledStart(new Date(item.startsAt))}
                </T>
              </View>
              <Button
                title={t("common.cancel")}
                secondary
                accessibilityLabel={t("live.cancelScheduledStream", {
                  title: item.title,
                })}
                loading={cancel.isPending && cancel.variables?.id === item.id}
                onPress={() => {
                  void confirmAction(
                    t("live.cancelThisScheduledStreamQuestion"),
                    t("live.cancelThisScheduledStreamNote", {
                      title: item.title,
                    }),
                    t("live.cancelStream"),
                  ).then((confirmed) => {
                    if (!confirmed) return;
                    cancel.mutate(
                      { id: item.id },
                      {
                        onError: () =>
                          setError(t("live.weCouldntCancelThatStreamTry")),
                      },
                    );
                  });
                }}
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
