import { d6Copy } from "../../lib/design-d6-copy";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { TYPE, SPACE } from "../../lib/ui-scales";

import { useCircles } from "@/hooks/circles-context";
import {
  resolveActivityRouteGate,
  resolveActivityUnreadControls,
} from "@/lib/activity-repairs";
import { AppShell } from "@/components/app-shell";
import { StatusMessage } from "@/components/status-message";
import {
  activityCopy,
  activityScopeKey,
  capturedUnreadThroughId,
  isCurrentActivityScope,
  resolveActivityPagesUiState,
  resolveActivityResponseUiState,
} from "@/lib/activity-ui";
import type { ActivityItem } from "@/shared/activity";
import {
  Heading,
  ago,
  Button,
  C,
  Empty,
  Icon,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import { useActivityInboxData } from "../../hooks/server/use-activity-inbox-data";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

const ACTIVITY_LABEL_PART_MAX = 120;

function boundedActivityLabelPart(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  const characters = Array.from(normalized);
  return characters.length > ACTIVITY_LABEL_PART_MAX
    ? `${characters.slice(0, ACTIVITY_LABEL_PART_MAX - 1).join("")}…`
    : normalized;
}

export function activityRowLabels(item: ActivityItem): {
  open: string;
  markRead: string;
} {
  const copy = activityCopy(item);
  const context = [
    boundedActivityLabelPart(copy.title),
    boundedActivityLabelPart(copy.detail),
    boundedActivityLabelPart(ago(item.createdAt)),
    item.readAt ? null : "unread",
  ]
    .filter((part): part is string => !!part)
    .join(" — ");

  return {
    open: t("activity.openUpdate", { context }),
    markRead: t("activity.markUpdateAsRead", { context }),
  };
}

export function ActivityRow({
  item,
  disabled,
  marking,
  onOpen,
  onMarkRead,
}: {
  item: ActivityItem;
  disabled: boolean;
  marking: boolean;
  onOpen: () => void;
  onMarkRead: () => void;
}) {
  const copy = activityCopy(item);
  const labels = activityRowLabels(item);
  const readControl = !item.readAt ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={labels.markRead}
      {...controlAccessibilityProps({
        disabled: disabled || marking,
        busy: marking,
      })}
      disabled={disabled || marking}
      onPress={onMarkRead}
      style={({ pressed }) => [
        styles.readButton,
        (disabled || marking) && styles.disabled,
        pressed && !disabled && !marking && styles.pressed,
      ]}
    >
      <T style={styles.readButtonText}>
        {marking ? t("activity.marking") : t("activity.markRead")}
      </T>
    </Pressable>
  ) : null;

  if (!item.available) {
    return (
      <View
        style={[
          s.card,
          styles.rowCard,
          item.readAt ? styles.readCard : styles.unreadCard,
        ]}
      >
        <View style={styles.unavailableCard}>
          <View style={styles.unavailableIcon} accessible={false}>
            <Icon name="alert-circle-outline" size={21} color={C.secondary} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <T style={styles.rowTitle}>{copy.title}</T>
            <T style={styles.rowDetail}>{copy.detail}</T>
            <T style={styles.rowTime}>{ago(item.createdAt)}</T>
          </View>
        </View>
        {readControl}
      </View>
    );
  }

  return (
    <View
      style={[
        s.card,
        styles.rowCard,
        item.readAt ? styles.readCard : styles.unreadCard,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={labels.open}
        accessibilityHint={t("activity.opensTheCurrentUpdateDestination")}
        {...controlAccessibilityProps({ disabled, busy: marking })}
        disabled={disabled}
        onPress={onOpen}
        style={({ pressed }) => [
          styles.rowOpen,
          disabled && styles.disabled,
          pressed && !disabled && styles.pressed,
        ]}
      >
        <View style={styles.kindIcon} accessible={false}>
          <Icon
            name={
              item.kind === "comment_on_your_post"
                ? "chatbubble-outline"
                : item.kind.startsWith("moderation_")
                  ? "shield-outline"
                  : "checkmark-circle-outline"
            }
            size={20}
            color={item.readAt ? C.secondary : C.action}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <T style={styles.rowTitle}>{copy.title}</T>
          <T style={styles.rowDetail}>{copy.detail}</T>
          <T style={styles.rowTime}>{ago(item.createdAt)}</T>
        </View>
        {!item.readAt && <View accessible={false} style={styles.unreadDot} />}
      </Pressable>
      {readControl}
    </View>
  );
}

export function ActivityInbox({ viewerId }: { viewerId: number }) {
  const router = useRouter();
  const scope = useMemo(() => ({ viewerId }), [viewerId]);
  const scopeKey = activityScopeKey(scope);
  const { utils, list, unread, markRead, markAllRead } = useActivityInboxData({
    viewerId,
  });
  const listState = resolveActivityPagesUiState({
    pages: list.data?.pages,
    scope,
    queryEnabled: true,
    isError: list.isError,
    isFetchedAfterMount: list.isFetchedAfterMount,
    isFetching: list.isFetching,
  });
  const unreadState = resolveActivityResponseUiState({
    value: unread.data,
    scope,
    queryEnabled: true,
    isError: unread.isError,
    isFetchedAfterMount: unread.isFetchedAfterMount,
    isFetching: unread.isFetching,
  });
  const mounted = useRef(false);
  const mountedScope = useRef(scopeKey);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [outcome, setOutcome] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);

  useEffect(() => {
    // This setup runs again after the development Strict Mode cleanup.
    mounted.current = true;
    mountedScope.current = scopeKey;
    return () => {
      mounted.current = false;
    };
  }, [scopeKey]);

  const isCurrent = useCallback(
    (capturedScope: string) =>
      isCurrentActivityScope(capturedScope, scopeKey, mounted.current) &&
      mountedScope.current === scopeKey,
    [scopeKey],
  );

  const refreshActivity = useCallback(async () => {
    await Promise.all([list.refetch(), unread.refetch()]);
  }, [list, unread]);

  const intentionalMarkRead = useCallback(
    (id: number) => {
      if (!listState.isAuthorityAvailable || pendingId !== null || markingAll)
        return;
      const capturedScope = scopeKey;
      setPendingId(id);
      setOutcome(null);
      void (async () => {
        try {
          await markRead.mutateAsync({ viewerScope: viewerId, id });
          if (!isCurrent(capturedScope)) return;
          await refreshActivity();
          if (!isCurrent(capturedScope)) return;
          await utils.activity.list.invalidate({ viewerScope: viewerId });
          await utils.activity.unreadCount.invalidate({
            viewerScope: viewerId,
          });
          if (isCurrent(capturedScope)) {
            setOutcome({
              message: t("activity.updateMarkedAsRead"),
              tone: "success",
            });
          }
        } catch {
          if (isCurrent(capturedScope)) {
            setOutcome({
              message: t("activity.weCouldntMarkThatUpdateAs"),
              tone: "error",
            });
          }
        } finally {
          if (isCurrent(capturedScope)) setPendingId(null);
        }
      })();
    },
    [
      isCurrent,
      listState.isAuthorityAvailable,
      markRead,
      markingAll,
      pendingId,
      refreshActivity,
      scopeKey,
      utils.activity.list,
      utils.activity.unreadCount,
      viewerId,
    ],
  );

  const intentionalMarkAllRead = useCallback(() => {
    const throughId = capturedUnreadThroughId(unreadState.value, scope);
    if (
      !listState.isAuthorityAvailable ||
      !unreadState.isAuthorityAvailable ||
      !throughId ||
      pendingId !== null ||
      markingAll
    ) {
      return;
    }
    const capturedScope = scopeKey;
    setMarkingAll(true);
    setOutcome(null);
    void (async () => {
      try {
        // throughId is captured from the matching durable unread watermark, never derived
        // from the currently rendered page or a client-side maximum.
        await markAllRead.mutateAsync({ viewerScope: viewerId, throughId });
        if (!isCurrent(capturedScope)) return;
        await refreshActivity();
        if (!isCurrent(capturedScope)) return;
        await utils.activity.list.invalidate({ viewerScope: viewerId });
        await utils.activity.unreadCount.invalidate({ viewerScope: viewerId });
        if (isCurrent(capturedScope)) {
          setOutcome({
            message: t("activity.allUpdatesMarkedAsRead"),
            tone: "success",
          });
        }
      } catch {
        if (isCurrent(capturedScope)) {
          setOutcome({
            message: t("activity.weCouldntMarkThoseUpdatesAs"),
            tone: "error",
          });
        }
      } finally {
        if (isCurrent(capturedScope)) setMarkingAll(false);
      }
    })();
  }, [
    isCurrent,
    listState.isAuthorityAvailable,
    markAllRead,
    markingAll,
    pendingId,
    refreshActivity,
    scope,
    scopeKey,
    unreadState.isAuthorityAvailable,
    unreadState.value,
    utils.activity.list,
    utils.activity.unreadCount,
    viewerId,
  ]);

  const nextCursor = useMemo(
    () => listState.pages.at(-1)?.nextCursor ?? null,
    [listState.pages],
  );
  const interactionsDisabled = !listState.isAuthorityAvailable || markingAll;
  const throughId = capturedUnreadThroughId(unreadState.value, scope);
  const unreadControls = resolveActivityUnreadControls({
    hasItems: listState.items.length > 0,
    unreadIsError: unreadState.isError,
    unreadAuthorityAvailable: unreadState.isAuthorityAvailable,
    throughId,
  });

  return (
    <View style={{ gap: SPACE[16] }}>
      <View style={{ gap: SPACE[6] }}>
        <T variant="eyebrow">{t("activity.yourActivity")}</T>
        <View style={[s.between, { gap: SPACE[12], alignItems: "flex-start" }]}>
          <Heading variant="title" style={{ flex: 1, minWidth: 0 }}>
            {t("activity.updates")}
          </Heading>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("activity.updatePreferences")}
            onPress={() => router.push("/updates/preferences")}
            style={({ pressed }) => [
              styles.preferencesLink,
              pressed && styles.pressed,
            ]}
          >
            <Icon name="options-outline" size={20} color={C.action} />
            <T style={styles.preferencesLinkText}>
              {t("activity.preferences")}
            </T>
          </Pressable>
        </View>
        <T style={styles.headingCopy}>
          {t("activity.aQuietPlaceForNewMoments")}
        </T>
      </View>

      <StatusMessage
        message={outcome?.message}
        tone={outcome?.tone}
        style={styles.outcome}
      />

      {listState.isLoading ? (
        <Loading />
      ) : listState.isError ? (
        <Empty
          headingLevel={2}
          icon="notifications-outline"
          title={t("activity.weCouldntLoadYourUpdates")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          onAction={() => void refreshActivity()}
        />
      ) : listState.items.length === 0 ? (
        <Empty
          headingLevel={2}
          icon="notifications-outline"
          title={t("activity.nothingNewYet")}
          text={t("activity.whenSomeoneCommentsOnOneOf")}
        />
      ) : (
        <View style={{ gap: 10 }}>
          {unreadControls.showRecovery ? (
            <View style={styles.unreadRecovery}>
              <StatusMessage
                message={t("activity.weCouldntCheckUnreadUpdatesMark")}
                tone="error"
                style={styles.outcome}
              />
              <Button
                title={t("common.tryAgain")}
                accessibilityLabel={t("activity.tryCheckingUnreadUpdatesAgain")}
                secondary
                disabled={unread.isFetching}
                loading={unread.isFetching}
                onPress={() => void unread.refetch()}
                style={{ alignSelf: "flex-start" }}
              />
            </View>
          ) : unreadControls.showMarkAll ? (
            <Button
              title={
                markingAll
                  ? t("activity.markingUpdates")
                  : t("activity.markAllRead")
              }
              secondary
              disabled={interactionsDisabled || pendingId !== null}
              loading={markingAll}
              onPress={intentionalMarkAllRead}
              style={{ alignSelf: "flex-start" }}
            />
          ) : null}
          {listState.items.map((item) => (
            <ActivityRow
              key={item.id}
              item={item}
              disabled={interactionsDisabled || pendingId !== null}
              marking={pendingId === item.id}
              onOpen={() => {
                if (!listState.isAuthorityAvailable) return;
                router.push(`/updates/${item.id}`);
              }}
              onMarkRead={() => intentionalMarkRead(item.id)}
            />
          ))}
          {nextCursor ? (
            <Button
              title={t("activity.showMoreUpdates")}
              secondary
              disabled={
                !listState.isAuthorityAvailable || list.isFetchingNextPage
              }
              loading={list.isFetchingNextPage}
              onPress={() => void list.fetchNextPage()}
              style={{ alignSelf: "center", marginTop: 4 }}
            />
          ) : (
            <View>
              <T style={styles.endCopy}>{d6Copy("endUpdates")}</T>
              {unreadState.isAuthorityAvailable &&
              unreadState.value?.count === 0 ? (
                <T style={styles.endCopy}>{t("activity.youreAllCaughtUp")}</T>
              ) : null}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

export default function UpdatesScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { authState, refresh, showLogin, user } = useCircles();
  const routeGate = resolveActivityRouteGate({
    authState,
    viewerId: user?.id,
  });

  return (
    <AppShell>
      {routeGate === "checking" ? (
        <Loading />
      ) : routeGate === "auth-error" ? (
        <View style={{ gap: 10 }}>
          <StatusMessage
            message={t("activity.weCouldntConfirmYourSignIn")}
            tone="error"
            style={styles.outcome}
          />
          <Empty
            headingLevel={2}
            icon="alert-circle-outline"
            title={t("activity.weCouldntCheckYourSignIn")}
            text={t("activity.checkYourConnectionThenTryAgain2")}
            action={t("common.tryAgain")}
            onAction={refresh}
          />
        </View>
      ) : routeGate === "guest" ? (
        <Empty
          headingLevel={2}
          icon="notifications-outline"
          title={t("activity.updatesAreWaitingForYou")}
          text={t("activity.signInToSeeActivityAround")}
          action={t("common.signIn")}
          onAction={showLogin}
        />
      ) : (
        <ActivityInbox
          key={activityScopeKey({ viewerId: user!.id })}
          viewerId={user!.id}
        />
      )}
    </AppShell>
  );
}

const styles = StyleSheet.create({
  headingCopy: { ...TYPE.body, color: C.secondary },
  preferencesLink: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    backgroundColor: C.sage,
  },
  preferencesLinkText: { color: C.action, fontSize: 12, fontWeight: "700" },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.56 },
  rowCard: { overflow: "hidden" },
  unreadCard: { borderColor: "#EFCFC7" },
  readCard: { backgroundColor: C.paper },
  rowOpen: {
    minHeight: 79,
    paddingHorizontal: SPACE[16],
    paddingVertical: SPACE[14],
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE[12],
  },
  kindIcon: {
    width: 39,
    height: 39,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.soft,
    flexShrink: 0,
  },
  rowTitle: { ...TYPE.bodyStrong, fontSize: 16, lineHeight: 22 },
  rowDetail: { ...TYPE.body, color: C.secondary },
  rowTime: { ...TYPE.meta, color: C.secondary },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.action,
    flexShrink: 0,
  },
  readButton: {
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: C.controlBorder,
    paddingHorizontal: SPACE[16],
    alignItems: "flex-start",
    justifyContent: "center",
  },
  readButtonText: { ...TYPE.bodyStrong, color: C.action },
  unavailableCard: {
    paddingHorizontal: SPACE[16],
    paddingVertical: SPACE[16],
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE[12],
    backgroundColor: "#F4F4F0",
  },
  unavailableIcon: {
    width: 39,
    height: 39,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.border,
    flexShrink: 0,
  },
  outcome: { fontSize: 13, lineHeight: 19 },
  unreadRecovery: {
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    backgroundColor: C.soft,
  },
  endCopy: {
    paddingVertical: SPACE[14],
    color: C.secondary,
    textAlign: "center",
    fontSize: 12,
  },
});
