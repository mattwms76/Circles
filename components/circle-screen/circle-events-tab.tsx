import { useState } from "react";
import { Platform, View } from "react-native";

import {
  Button,
  C,
  Empty,
  Input,
  Loading,
  T,
  s,
} from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { trpc } from "@/lib/trpc";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { confirmAction } from "../../lib/confirm-action";
import { errorReasonMessage } from "../../lib/error-reason";
import { t } from "../../lib/i18n";
import { SPACE } from "../../lib/ui-scales";
import {
  CIRCLE_EVENT_DESCRIPTION_MAX,
  CIRCLE_EVENT_LOCATION_MAX,
  CIRCLE_EVENT_TITLE_MAX,
  parseEventDateTime,
  type CircleEvent,
  type CircleEventRsvp,
} from "../../shared/circle-events";

function scrollFocusedFieldIntoView(event: { target?: unknown }) {
  if (Platform.OS !== "web") return;
  const target = event.target as {
    scrollIntoView?: (options?: ScrollIntoViewOptions) => void;
  } | null;
  target?.scrollIntoView?.({ block: "center", behavior: "smooth" });
}

function formatEventWhen(startsAt: string, endsAt: string | null): string {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return startsAt;
  const startText = start.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  if (!endsAt) return startText;
  const end = new Date(endsAt);
  if (Number.isNaN(end.getTime())) return startText;
  return `${startText} – ${end.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

function replyLabel(status: CircleEventRsvp, selected: boolean): string {
  const reply =
    status === "going"
      ? t("circle.going")
      : status === "maybe"
        ? t("circle.maybe")
        : t("circle.notGoing");
  return selected ? t("circle.replySelected", { reply }) : reply;
}

export function CircleEventsTab({
  circleId,
  group,
  isAdmin,
  tab,
}: Pick<CircleScreenModel, "circleId" | "isAdmin" | "tab"> & {
  group: NonNullable<CircleScreenModel["group"]>;
}) {
  const readable = group.privacy === "public" || !!group.joined;
  const events = trpc.social.circleEvents.useQuery(
    { circleId },
    { enabled: tab === "Events" && readable },
  );
  const create = trpc.social.createCircleEvent.useMutation();
  const remove = trpc.social.deleteCircleEvent.useMutation();
  const rsvp = trpc.social.rsvpCircleEvent.useMutation();
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [ends, setEnds] = useState("");
  const [where, setWhere] = useState("");
  const [details, setDetails] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (tab !== "Events") return null;

  const refresh = () => events.refetch();

  const schedule = () => {
    const startsAt = parseEventDateTime(when);
    const endsAt = ends.trim() ? parseEventDateTime(ends) : undefined;
    if (!title.trim()) {
      setFormError(t("circle.eventTitleRequired"));
      return;
    }
    if (!startsAt) {
      setFormError(t("circle.chooseStart"));
      return;
    }
    if (ends.trim() && !endsAt) {
      setFormError(t("circle.chooseEnd"));
      return;
    }
    setFormError(null);
    void create
      .mutateAsync({
        circleId,
        title: title.trim(),
        description: details.trim() || undefined,
        location: where.trim() || undefined,
        startsAt,
        endsAt,
      })
      .then(() => {
        setTitle("");
        setWhen("");
        setEnds("");
        setWhere("");
        setDetails("");
        return refresh();
      })
      .catch((error: unknown) =>
        setFormError(errorReasonMessage(error, t("circle.eventFailed"))),
      );
  };

  const reply = (event: CircleEvent, status: CircleEventRsvp) => {
    setActionError(null);
    void rsvp
      .mutateAsync({
        eventId: event.id,
        status: event.mine === status ? null : status,
      })
      .then(() => refresh())
      .catch((error: unknown) =>
        setActionError(errorReasonMessage(error, t("circle.rsvpFailed"))),
      );
  };

  const deleteEvent = (event: CircleEvent) => {
    void confirmAction(
      t("circle.deleteEventQuestion"),
      t("circle.deleteEventNote"),
      t("circle.deleteEvent"),
    ).then((confirmed) => {
      if (!confirmed) return;
      setActionError(null);
      void remove
        .mutateAsync({ eventId: event.id })
        .then(() => refresh())
        .catch((error: unknown) =>
          setActionError(errorReasonMessage(error, t("circle.eventFailed"))),
        );
    });
  };

  const list = !readable ? (
    <Empty
      headingLevel={2}
      icon="lock-closed-outline"
      title={t("circle.aLittleSpaceJustForMembers")}
      text={t("circle.requestToJoinThisCircleTo")}
    />
  ) : events.isLoading ? (
    <Loading />
  ) : events.isError ? (
    <Empty
      headingLevel={2}
      icon="calendar-outline"
      title={t("circle.eventsFailed")}
      text={t("common.checkYourConnectionAndTryAgain")}
      action={t("common.tryAgain")}
      actionLoading={events.isFetching}
      onAction={() => void refresh()}
    />
  ) : !events.data?.length ? (
    <Empty
      headingLevel={2}
      icon="calendar-outline"
      title={t("circle.noEvents")}
      text={t("circle.noEventsYet")}
    />
  ) : (
    events.data.map((event) => (
      <View
        key={event.id}
        style={[s.card, { padding: SPACE[16], gap: SPACE[8] }]}
      >
        <T style={{ fontSize: 18, lineHeight: 24, fontWeight: "700" }}>
          {event.title}
        </T>
        <T style={{ color: C.muted }}>
          {formatEventWhen(event.startsAt, event.endsAt)}
        </T>
        {event.location ? <T>{event.location}</T> : null}
        {event.description ? (
          <T style={{ color: C.secondary }}>{event.description}</T>
        ) : null}
        <T style={{ color: C.muted }}>
          {t("circle.hostedBy", { name: event.creatorName })}
        </T>
        <T style={{ color: C.muted }}>
          {t("circle.goingCount", { count: event.going })}
          {" · "}
          {t("circle.maybeCount", { count: event.maybe })}
        </T>
        {event.mine ? (
          <T style={{ color: C.secondary }}>
            {t("circle.replySelected", {
              reply:
                event.mine === "going"
                  ? t("circle.going")
                  : event.mine === "maybe"
                    ? t("circle.maybe")
                    : t("circle.notGoing"),
            })}
          </T>
        ) : null}
        {event.canRsvp ? (
          <View style={[s.row, { flexWrap: "wrap", gap: SPACE[8] }]}>
            {(["going", "maybe", "no"] as const).map((status) => (
              <Button
                key={status}
                title={
                  status === "going"
                    ? t("circle.going")
                    : status === "maybe"
                      ? t("circle.maybe")
                      : t("circle.notGoing")
                }
                accessibilityLabel={replyLabel(status, event.mine === status)}
                secondary={event.mine !== status}
                disabled={rsvp.isPending}
                onPress={() => reply(event, status)}
              />
            ))}
          </View>
        ) : null}
        {event.canManage ? (
          <Button
            title={t("circle.deleteEvent")}
            secondary
            loading={remove.isPending}
            disabled={remove.isPending}
            onPress={() => deleteEvent(event)}
          />
        ) : null}
      </View>
    ))
  );

  return (
    <View style={{ gap: SPACE[16] }}>
      {isAdmin && readable ? (
        <View style={[s.card, { padding: SPACE[16], gap: SPACE[12] }]}>
          <Input
            label={t("circle.eventTitle")}
            value={title}
            onChangeText={setTitle}
            maxLength={CIRCLE_EVENT_TITLE_MAX}
            onFocus={scrollFocusedFieldIntoView}
          />
          <Input
            label={t("circle.eventWhen")}
            value={when}
            onChangeText={setWhen}
            placeholder={t("circle.eventWhenHint")}
            autoCapitalize="none"
            autoCorrect={false}
            onFocus={scrollFocusedFieldIntoView}
          />
          <Input
            label={t("circle.eventEnds")}
            value={ends}
            onChangeText={setEnds}
            placeholder={t("circle.eventWhenHint")}
            autoCapitalize="none"
            autoCorrect={false}
            onFocus={scrollFocusedFieldIntoView}
          />
          <Input
            label={t("circle.eventWhere")}
            value={where}
            onChangeText={setWhere}
            maxLength={CIRCLE_EVENT_LOCATION_MAX}
            onFocus={scrollFocusedFieldIntoView}
          />
          <Input
            label={t("circle.eventDetails")}
            value={details}
            onChangeText={setDetails}
            maxLength={CIRCLE_EVENT_DESCRIPTION_MAX}
            multiline
            onFocus={scrollFocusedFieldIntoView}
          />
          {formError ? (
            <StatusMessage tone="error" message={formError} />
          ) : null}
          <Button
            title={
              create.isPending
                ? t("circle.schedulingEvent")
                : t("circle.scheduleEvent")
            }
            loading={create.isPending}
            disabled={create.isPending}
            onPress={schedule}
          />
        </View>
      ) : null}
      {actionError ? (
        <StatusMessage tone="error" message={actionError} />
      ) : null}
      {list}
    </View>
  );
}
