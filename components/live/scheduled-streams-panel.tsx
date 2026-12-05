import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";

import {
  Button,
  C,
  Heading,
  Input,
  Loading,
  T,
  s,
} from "@/components/circles-ui";
import { useCircles } from "@/hooks/circles-context";
import { useScheduledStreams } from "@/hooks/server/use-scheduled-streams";
import { useLiveCredentialGeneration } from "@/hooks/use-live-credential-generation";
import { credentialAdmission } from "@/lib/credential-admission";
import { liveScheduleCopy as copy } from "@/lib/live-schedule-copy";
import { SPACE } from "@/lib/ui-scales";
import {
  formatScheduledStart,
  scheduleOptions,
} from "@/lib/stream-schedule-options";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/use-locale";
import {
  liveScheduleScopeInput,
  liveScheduledStartInput,
} from "@/shared/live-scheduling";

/** A fixed circle context never silently becomes global; selection is explicit in the lobby. */
export function ScheduledStreamsPanel({
  enabled,
  creationEnabled = enabled,
  circleId,
}: {
  enabled: boolean;
  creationEnabled?: boolean;
  circleId?: number;
}) {
  useLocale();
  const { user } = useCircles();
  const generation = useLiveCredentialGeneration();
  if (!enabled || !user) return null;
  return (
    <OwnedSchedules
      key={`${user.id}:${generation}:${circleId ?? "picker"}`}
      actorId={user.id}
      credentialGeneration={generation}
      fixedCircleId={circleId}
      creationEnabled={creationEnabled}
    />
  );
}

function OwnedSchedules({
  actorId,
  credentialGeneration,
  fixedCircleId,
  creationEnabled,
}: {
  actorId: number;
  credentialGeneration: number;
  fixedCircleId?: number;
  creationEnabled: boolean;
}) {
  const router = useRouter();
  const [circleId, setCircleId] = useState<number | null>(
    fixedCircleId ?? null,
  );
  const [pickingCircle, setPickingCircle] = useState(false);
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [choice, setChoice] = useState("1h");
  const [confirmation, setConfirmation] = useState<{
    kind: "start" | "cancel";
    id: number;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [ambiguous, setAmbiguous] = useState<"write" | "start" | null>(null);
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const busy = useRef(false);
  const lifecycle = useRef<object | null>(null);
  useLayoutEffect(() => {
    const owned = {};
    lifecycle.current = owned;
    return () => {
      if (lifecycle.current === owned) lifecycle.current = null;
    };
  }, [actorId, credentialGeneration, circleId]);
  const capture = () => lifecycle.current;
  const current = (owned: object | null) =>
    owned !== null &&
    lifecycle.current === owned &&
    credentialAdmission.isGenerationAdmitted(credentialGeneration);
  const data = useScheduledStreams({
    actorId,
    credentialGeneration,
    circleId,
    search,
    enabled: true,
  });
  const { upcoming, circles, circle } = data;
  const scheduleFresh =
    upcoming.isFetchedAfterMount && !upcoming.isFetching && !upcoming.isError;
  const circleFresh =
    circle.isFetchedAfterMount &&
    !circle.isFetching &&
    !circle.isError &&
    circle.data?.id === circleId;
  const canHostCircle =
    circleFresh &&
    circle.data?.joined &&
    (circle.data.role === "owner" ||
      circle.data.role === "moderator" ||
      circle.data.role === "member");
  const scopeAvailable = !pickingCircle && (circleId === null || canHostCircle);
  const canCreate =
    creationEnabled &&
    scopeAvailable &&
    scheduleFresh &&
    !pending &&
    !ambiguous;
  const items = scheduleFresh
    ? (upcoming.data ?? []).filter(
        (item) =>
          item.hostId === actorId &&
          (fixedCircleId === undefined || item.circleId === circleId) &&
          !item.cancelledAt &&
          !item.startedStreamId,
      )
    : [];
  const confirmed = confirmation
    ? items.find((item) => item.id === confirmation.id)
    : undefined;
  const options = scheduleOptions(now); // Submit recomputes presets too; a long-open panel cannot send stale times.
  const audience =
    circleId === null
      ? copy("global")
      : circleFresh
        ? circle.data?.name
        : copy("circle");

  const changeAudience = (id: number | null, picking = false) => {
    if (busy.current) return;
    setCircleId(id);
    setPickingCircle(picking);
    setConfirmation(null);
    setFeedback(null);
  };
  const refresh = async () => {
    const owned = capture();
    if (!current(owned) || busy.current) return;
    setConfirmation(null);
    const result = await upcoming.refetch();
    if (!current(owned)) return;
    if (!result.isError) {
      setAmbiguous(null);
      setFeedback(null);
    }
    if (circleId !== null && current(owned)) await circle.refetch();
  };
  const run = async (kind: "schedule" | "cancel" | "start") => {
    const owned = capture();
    if (!current(owned) || busy.current || !scheduleFresh) return;
    const selected = confirmed;
    if (kind === "schedule" && (!canCreate || !title.trim())) return;
    if (kind !== "schedule" && !selected) return;
    if (kind === "start" && !canCreate) return;
    busy.current = true;
    setPending(true);
    setFeedback(null);
    try {
      if (kind === "schedule") {
        const option = scheduleOptions().find((item) => item.key === choice);
        if (!option) return;
        const result = await data.schedule.mutateAsync({
          title: title.trim(),
          startsAt: option.startsAt.toISOString(),
          ...liveScheduleScopeInput({ circleId }),
          viewerScope: actorId,
        });
        if (!current(owned)) return;
        if (result.hostId !== actorId || result.circleId !== circleId)
          throw new Error("Schedule response scope changed.");
        setTitle("");
        setFeedback(copy("saved"));
      } else if (kind === "cancel" && selected) {
        await data.cancel.mutateAsync({
          id: selected.id,
          viewerScope: actorId,
        });
        if (!current(owned)) return;
        setFeedback(copy("cancelled"));
      } else if (selected) {
        const stream = await data.start.mutateAsync({
          ...liveScheduledStartInput(selected, { circleId }),
          viewerScope: actorId,
        });
        if (!current(owned)) return;
        if (stream.host.id !== actorId || stream.circleId !== selected.circleId)
          throw new Error("Live start response scope changed.");
        router.push(`/live/${stream.id}`);
      }
      if (!current(owned)) return;
      setConfirmation(null);
      await upcoming.refetch();
    } catch {
      if (!current(owned)) return;
      setAmbiguous(kind === "start" ? "start" : "write");
      setFeedback(copy(kind === "start" ? "startError" : "writeError"));
      setConfirmation(null);
    } finally {
      busy.current = false;
      if (current(owned)) setPending(false);
    }
  };

  return (
    <View style={[s.card, { padding: SPACE[16], gap: SPACE[12] }]}>
      <Heading level={2} variant="cardTitle">
        {t("live.scheduleAStream")}
      </Heading>
      <T variant="meta" style={{ color: C.secondary }}>
        {copy("currentAudience")}: {audience}
      </T>
      {fixedCircleId === undefined ? (
        <>
          <View
            style={[s.row, { flexWrap: "wrap", gap: SPACE[8] }]}
            accessibilityRole="radiogroup"
            accessibilityLabel={copy("audience")}
          >
            <Pressable
              onPress={() => changeAudience(null)}
              disabled={pending}
              accessibilityRole="radio"
              accessibilityState={{
                selected: circleId === null && !pickingCircle,
                disabled: pending,
              }}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 18,
                backgroundColor:
                  circleId === null && !pickingCircle ? C.action : C.soft,
              }}
            >
              <T
                variant="meta"
                style={{
                  color:
                    circleId === null && !pickingCircle
                      ? C.actionText
                      : C.secondary,
                }}
              >
                {copy("global")}
              </T>
            </Pressable>
            <Pressable
              onPress={() => changeAudience(circleId, true)}
              disabled={pending}
              accessibilityRole="radio"
              accessibilityState={{
                selected: pickingCircle || circleId !== null,
                disabled: pending,
              }}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 18,
                backgroundColor:
                  pickingCircle || circleId !== null ? C.action : C.soft,
              }}
            >
              <T
                variant="meta"
                style={{
                  color:
                    pickingCircle || circleId !== null
                      ? C.actionText
                      : C.secondary,
                }}
              >
                {copy("selectCircle")}
              </T>
            </Pressable>
          </View>
          {pickingCircle ? (
            <View style={{ gap: SPACE[8] }}>
              <Input
                label={copy("searchCircles")}
                value={search}
                onChangeText={setSearch}
                maxLength={120}
                editable={!pending}
              />
              {circles.isLoading ? (
                <Loading />
              ) : circles.isError ? (
                <>
                  <T accessibilityRole="alert">{copy("unavailableCircle")}</T>
                  <Button
                    title={t("common.tryAgain")}
                    secondary
                    onPress={() => {
                      void circles.refetch();
                    }}
                  />
                </>
              ) : (
                <>
                  {(circles.data?.pages.flatMap((page) => page.items) ?? [])
                    .filter((item) => item.joined && item.role !== "pending")
                    .map((item) => (
                      <Button
                        key={item.id}
                        title={item.name}
                        secondary
                        disabled={pending || circles.isFetching}
                        onPress={() => changeAudience(item.id)}
                      />
                    ))}
                  {!circles.data?.pages.some(
                    (page) => page.items.length > 0,
                  ) ? (
                    <T>{copy("noCircles")}</T>
                  ) : null}
                  {circles.hasNextPage ? (
                    <Button
                      title={copy("moreCircles")}
                      secondary
                      loading={circles.isFetchingNextPage}
                      onPress={() => {
                        void circles.fetchNextPage();
                      }}
                    />
                  ) : null}
                </>
              )}
            </View>
          ) : null}
        </>
      ) : null}
      {circleId !== null && !scopeAvailable && !pickingCircle ? (
        <>
          <T accessibilityRole={circle.isError ? "alert" : undefined}>
            {circle.isFetching
              ? copy("accessChecking")
              : copy("unavailableCircle")}
          </T>
          <Button
            title={t("common.tryAgain")}
            secondary
            loading={circle.isFetching}
            onPress={() => {
              void circle.refetch();
            }}
          />
        </>
      ) : null}
      <T variant="meta" style={{ color: C.secondary }}>
        {copy("reminderNote")}
      </T>
      <Input
        label={t("live.streamTitle")}
        value={title}
        onChangeText={setTitle}
        placeholder={t("live.whatAreYouStreaming")}
        accessibilityLabel={t("live.streamTitle")}
        maxLength={160}
        editable={!pending}
      />
      <View
        style={[s.row, { flexWrap: "wrap", gap: SPACE[8] }]}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("live.startTime")}
      >
        {options.map((option) => (
          <Pressable
            key={option.key}
            onPress={() => setChoice(option.key)}
            disabled={pending}
            accessibilityRole="radio"
            accessibilityState={{
              selected: option.key === choice,
              disabled: pending,
            }}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderRadius: 18,
              backgroundColor: option.key === choice ? C.action : C.soft,
            }}
          >
            <T
              variant="meta"
              style={{
                color: option.key === choice ? C.actionText : C.secondary,
              }}
            >
              {option.label}
            </T>
          </Pressable>
        ))}
      </View>
      {feedback ? (
        <T variant="meta" accessibilityLiveRegion="polite">
          {feedback}
        </T>
      ) : null}
      {ambiguous === "start" ? (
        <Button
          title={copy("checkLobby")}
          secondary
          onPress={() => router.push("/live")}
        />
      ) : null}
      <Button
        title={t("live.schedule")}
        icon="calendar-outline"
        onPress={() => {
          void run("schedule");
        }}
        loading={data.schedule.isPending}
        disabled={!canCreate || !title.trim()}
      />
      <Heading level={3} variant="label">
        {t("live.comingUp")}
      </Heading>
      {upcoming.isLoading ? (
        <Loading />
      ) : upcoming.isError ? (
        <T accessibilityRole="alert">{copy("loadError")}</T>
      ) : scheduleFresh && !items.length ? (
        <T variant="meta">{copy("noUpcoming")}</T>
      ) : null}
      <Button
        title={copy("refresh")}
        secondary
        loading={upcoming.isFetching}
        disabled={pending}
        onPress={() => {
          void refresh();
        }}
      />
      {items.map((item) => {
        const withinWindow =
          Math.abs(new Date(item.startsAt).getTime() - now.getTime()) <=
          24 * 60 * 60_000;
        const matchingAudience = item.circleId === circleId && !pickingCircle;
        return (
          <View key={item.id} style={{ gap: SPACE[8] }}>
            <T>{item.title}</T>
            <T variant="meta">
              {item.circleId === null
                ? copy("global")
                : `${copy("circle")} · ${item.circleId}`}
            </T>
            <T variant="meta" style={{ color: C.secondary }}>
              {formatScheduledStart(new Date(item.startsAt), now)}
            </T>
            <T variant="meta">
              {item.reminderSentAt
                ? copy("reminderAttempted")
                : copy("reminderPending")}
            </T>
            {!withinWindow ? (
              <T variant="meta">{copy("outsideWindow")}</T>
            ) : null}
            <View style={[s.row, { flexWrap: "wrap", gap: SPACE[8] }]}>
              {!matchingAudience ? (
                <Button
                  title={copy("openAudience")}
                  secondary
                  disabled={pending}
                  onPress={() =>
                    router.push(
                      item.circleId === null
                        ? "/live/schedule"
                        : `/live/schedule?circleId=${item.circleId}`,
                    )
                  }
                />
              ) : null}
              <Button
                title={copy("start")}
                secondary
                disabled={!canCreate || !withinWindow || !matchingAudience}
                onPress={() => setConfirmation({ kind: "start", id: item.id })}
              />
              <Button
                title={t("common.cancel")}
                secondary
                disabled={pending || !!ambiguous}
                accessibilityLabel={t("live.cancelScheduledStream", {
                  title: item.title,
                })}
                onPress={() => setConfirmation({ kind: "cancel", id: item.id })}
              />
            </View>
            {confirmed?.id === item.id && confirmation ? (
              <View style={{ gap: SPACE[8] }} accessibilityLiveRegion="polite">
                <T>
                  {copy(
                    confirmation.kind === "start"
                      ? "startConfirm"
                      : "cancelConfirm",
                  )}
                </T>
                <Button
                  title={copy(
                    confirmation.kind === "start" ? "start" : "confirmCancel",
                  )}
                  loading={pending}
                  disabled={
                    pending || (confirmation.kind === "start" && !canCreate)
                  }
                  onPress={() => {
                    void run(confirmation.kind);
                  }}
                />
                <Button
                  title={copy("keep")}
                  secondary
                  disabled={pending}
                  onPress={() => setConfirmation(null)}
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
