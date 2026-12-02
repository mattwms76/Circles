import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { Button, C, Heading, Input, T, s } from "@/components/circles-ui";
import { useScheduledStreams } from "@/hooks/server/use-scheduled-streams";
import { SPACE } from "@/lib/ui-scales";
import {
  formatScheduledStart,
  scheduleOptions,
} from "@/lib/stream-schedule-options";

/**
 * Lets a host plan a stream ahead. The server pushes them a reminder 15 minutes before it starts;
 * going live is still the normal "Go live" flow, so nothing here touches the camera.
 */
export function ScheduledStreamsPanel({ enabled }: { enabled: boolean }) {
  const { upcoming, schedule, cancel } = useScheduledStreams(enabled);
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
      { title: trimmed, startsAt: chosen.startsAt.toISOString() },
      {
        onSuccess: () => setTitle(""),
        onError: (failure) => setError(failure.message),
      },
    );
  };

  const items = upcoming.data ?? [];

  return (
    <View style={[s.card, { padding: SPACE[16], gap: SPACE[12] }]}>
      <Heading level={2} variant="cardTitle">
        Schedule a stream
      </Heading>
      <T variant="meta" style={{ color: C.secondary }}>
        We’ll remind you 15 minutes before it starts.
      </T>
      <Input
        label="Stream title"
        value={title}
        onChangeText={setTitle}
        placeholder="What are you streaming?"
        accessibilityLabel="Stream title"
        maxLength={160}
      />
      <View
        style={[s.row, { flexWrap: "wrap", gap: SPACE[8] }]}
        accessibilityRole="radiogroup"
        accessibilityLabel="Start time"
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
      {error ? (
        <T variant="meta" style={{ color: C.coral }} accessibilityRole="alert">
          {error}
        </T>
      ) : null}
      <Button
        title="Schedule"
        icon="calendar-outline"
        onPress={submit}
        loading={schedule.isPending}
        disabled={!trimmed || !chosen}
      />

      {items.length > 0 ? (
        <View style={{ gap: SPACE[8] }}>
          <Heading level={3} variant="label">
            Coming up
          </Heading>
          {items.map((item) => (
            <View
              key={item.id}
              style={[s.between, { gap: SPACE[12] }]}
              accessible
              accessibilityLabel={`${item.title}, ${formatScheduledStart(new Date(item.startsAt))}`}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <T numberOfLines={1}>{item.title}</T>
                <T variant="meta" style={{ color: C.secondary }}>
                  {formatScheduledStart(new Date(item.startsAt))}
                </T>
              </View>
              <Button
                title="Cancel"
                secondary
                accessibilityLabel={`Cancel ${item.title}`}
                loading={cancel.isPending && cancel.variables?.id === item.id}
                onPress={() => cancel.mutate({ id: item.id })}
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
