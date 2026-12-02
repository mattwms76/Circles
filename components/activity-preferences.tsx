import { controlAccessibilityProps } from "../lib/control-accessibility";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { TYPE, SPACE } from "../lib/ui-scales";
import {
  activityScopeKey,
  isCurrentActivityPreferences,
  isCurrentActivityScope,
  resolveActivityResponseUiState,
} from "@/lib/activity-ui";
import { ACTIVITY_PREFERENCES_LOAD_ERROR } from "@/lib/activity-repairs";
import { StatusMessage } from "@/components/status-message";
import { Heading, Button, C, Empty, T } from "./circles-ui";
import { useCircleActivityPreferenceData } from "../hooks/server/use-circle-activity-preference-data";
import { useActivityPreferencesPanelData } from "../hooks/server/use-activity-preferences-panel-data";
import { t } from "../lib/i18n";

type CategoryKey = "commentsEnabled" | "membershipApprovalsEnabled";
type CategoryState = Record<CategoryKey, boolean>;

type ActivityToggleProps = {
  label: string;
  description: string;
  value: boolean;
  disabled: boolean;
  pending: boolean;
  onPress: () => void;
};

function ActivityToggle({
  label,
  description,
  value,
  disabled,
  pending,
  onPress,
}: ActivityToggleProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      {...controlAccessibilityProps(
        { checked: value, disabled, busy: pending },
        "switch",
      )}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.toggle,
        disabled && styles.toggleDisabled,
        pressed && !disabled && styles.togglePressed,
      ]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: SPACE[4] }}>
        <T style={styles.toggleLabel}>{label}</T>
        <T style={styles.toggleDescription}>{description}</T>
      </View>
      <View
        accessible={false}
        style={[styles.track, value ? styles.trackOn : styles.trackOff]}
      >
        {pending ? (
          <ActivityIndicator
            size="small"
            color={value ? C.actionText : C.secondary}
          />
        ) : (
          <View style={[styles.knob, value ? styles.knobOn : styles.knobOff]} />
        )}
      </View>
    </Pressable>
  );
}

function preferencesError(): string {
  return t("activity.weCouldntSaveThatPreferencePlease");
}

export function ActivityOutcomeStatus({
  message,
  tone,
  testID,
}: {
  message: string | null | undefined;
  tone: "info" | "success" | "error";
  testID?: string;
}) {
  return (
    <StatusMessage
      message={message}
      tone={tone}
      style={styles.outcome}
      testID={testID}
    />
  );
}

/** Global future-event categories. Existing inbox records deliberately remain unchanged. */
export function ActivityPreferencesPanel({ viewerId }: { viewerId: number }) {
  const scope = { viewerId };
  const scopeKey = activityScopeKey(scope);
  const { preferences, updateCategories } = useActivityPreferencesPanelData({
    viewerId,
  });
  const state = resolveActivityResponseUiState({
    value: preferences.data,
    scope,
    queryEnabled: true,
    isError: preferences.isError,
    isFetchedAfterMount: preferences.isFetchedAfterMount,
    isFetching: preferences.isFetching,
  });
  const mounted = useRef(false);
  const mountedScope = useRef(scopeKey);
  const [desired, setDesired] = useState<CategoryState | null>(null);
  const [pendingKey, setPendingKey] = useState<CategoryKey | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    // Strict Mode replays setup/cleanup, so setup must always restore this flag.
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
  // `desired` exists only while a deliberate write is in flight. Fresh server data is
  // otherwise rendered directly, so a background response never overwrites an active choice.
  const currentValues = useMemo<CategoryState | undefined>(
    () =>
      desired ??
      (state.value
        ? {
            commentsEnabled: state.value.commentsEnabled,
            membershipApprovalsEnabled: state.value.membershipApprovalsEnabled,
          }
        : undefined),
    [desired, state.value],
  );

  const changeCategory = useCallback(
    (key: CategoryKey) => {
      if (!state.isAuthorityAvailable || !currentValues || pendingKey) return;
      const capturedScope = scopeKey;
      const nextValue = !currentValues[key];
      setDesired({ ...currentValues, [key]: nextValue });
      setPendingKey(key);
      setWriteError(null);
      setSavedMessage(null);

      void (async () => {
        try {
          await updateCategories.mutateAsync({
            viewerScope: viewerId,
            [key]: nextValue,
          });
          if (!isCurrent(capturedScope)) return;
          await preferences.refetch();
          if (!isCurrent(capturedScope)) return;
          setDesired(null);
          setSavedMessage(t("activity.updatePreferencesSaved"));
        } catch {
          if (isCurrent(capturedScope)) {
            setDesired(null);
            setWriteError(preferencesError());
          }
        } finally {
          if (isCurrent(capturedScope)) setPendingKey(null);
        }
      })();
    },
    [
      currentValues,
      isCurrent,
      pendingKey,
      preferences,
      scopeKey,
      state.isAuthorityAvailable,
      updateCategories,
      viewerId,
    ],
  );

  if (state.isLoading) {
    return (
      <View style={styles.inlineLoading}>
        <ActivityIndicator color={C.action} />
        <ActivityOutcomeStatus
          message={t("activity.checkingYourUpdatePreferences")}
          tone="info"
        />
      </View>
    );
  }

  if (state.isError || !state.value || !currentValues) {
    return (
      <View style={styles.loadError}>
        <ActivityOutcomeStatus
          message={ACTIVITY_PREFERENCES_LOAD_ERROR}
          tone="error"
        />
        <Empty
          icon="options-outline"
          title={t("activity.weCouldntLoadUpdatePreferences")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          onAction={() => void preferences.refetch()}
        />
      </View>
    );
  }

  const controlsDisabled = !state.isAuthorityAvailable || !!pendingKey;
  return (
    <View style={styles.panel}>
      <View style={{ gap: 5 }}>
        <Heading level={2} style={styles.panelTitle}>
          {t("activity.chooseWhatsNew")}
        </Heading>
        <T style={styles.muted}>
          {t("activity.theseChoicesAffectFutureUpdatesAnything")}
        </T>
      </View>
      <ActivityToggle
        label={t("activity.commentsOnYourMoments")}
        description={t("activity.showAnUpdateWhenSomeoneComments")}
        value={currentValues.commentsEnabled}
        disabled={controlsDisabled}
        pending={pendingKey === "commentsEnabled"}
        onPress={() => changeCategory("commentsEnabled")}
      />
      <ActivityToggle
        label={t("activity.membershipApprovals")}
        description={t("activity.showAnUpdateWhenACircle")}
        value={currentValues.membershipApprovalsEnabled}
        disabled={controlsDisabled}
        pending={pendingKey === "membershipApprovalsEnabled"}
        onPress={() => changeCategory("membershipApprovalsEnabled")}
      />
      <ActivityOutcomeStatus message={writeError} tone="error" />
      <ActivityOutcomeStatus message={savedMessage} tone="success" />
    </View>
  );
}

/**
 * The server remains the source of membership authority. This component uses the screen's
 * membership signal only to avoid asking for a preference panel for a visitor who cannot use it.
 */
export function CircleActivityPreference({
  viewerId,
  circleId,
}: {
  viewerId: number;
  circleId: number;
}) {
  const scope = { viewerId };
  const scopeKey = `${activityScopeKey(scope)}:circle:${circleId}`;
  const { preferences, setCircleMuted } = useCircleActivityPreferenceData({
    viewerId,
    circleId,
  });
  const state = resolveActivityResponseUiState({
    value: preferences.data,
    scope,
    queryEnabled: true,
    isError: preferences.isError,
    isFetchedAfterMount: preferences.isFetchedAfterMount,
    isFetching: preferences.isFetching,
    isCurrent: (value, currentScope) =>
      isCurrentActivityPreferences(value, currentScope, circleId),
  });
  const mounted = useRef(false);
  const mountedScope = useRef(scopeKey);
  const [desiredMuted, setDesiredMuted] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);

  useEffect(() => {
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
  const muted = desiredMuted ?? state.value?.circle?.muted;

  const toggleMuted = useCallback(() => {
    if (!state.isAuthorityAvailable || typeof muted !== "boolean" || pending)
      return;
    const capturedScope = scopeKey;
    const nextMuted = !muted;
    setDesiredMuted(nextMuted);
    setPending(true);
    setWriteError(null);

    void (async () => {
      try {
        await setCircleMuted.mutateAsync({
          viewerScope: viewerId,
          circleId,
          muted: nextMuted,
        });
        if (!isCurrent(capturedScope)) return;
        await preferences.refetch();
        if (!isCurrent(capturedScope)) return;
        setDesiredMuted(null);
      } catch {
        if (isCurrent(capturedScope)) {
          setDesiredMuted(null);
          setWriteError(preferencesError());
        }
      } finally {
        if (isCurrent(capturedScope)) setPending(false);
      }
    })();
  }, [
    circleId,
    isCurrent,
    muted,
    pending,
    preferences,
    scopeKey,
    setCircleMuted,
    state.isAuthorityAvailable,
    viewerId,
  ]);

  if (state.isLoading) {
    return (
      <View style={styles.circleLoading}>
        <ActivityIndicator color={C.action} />
        <ActivityOutcomeStatus
          message={t("activity.checkingUpdatePreferences")}
          tone="info"
        />
      </View>
    );
  }

  if (state.isError || typeof muted !== "boolean") {
    return (
      <View style={styles.circleError}>
        <ActivityOutcomeStatus
          message={t("activity.weCouldntLoadUpdatePreferences")}
          tone="error"
        />
        <Button
          title={t("common.tryAgain")}
          secondary
          onPress={() => void preferences.refetch()}
          style={{ alignSelf: "flex-start" }}
        />
      </View>
    );
  }

  return (
    <View style={styles.circlePanel}>
      <ActivityToggle
        label={t("activity.muteUpdatesFromThisCircle")}
        description={t("activity.mutingChangesFutureUpdatesFromThis")}
        value={muted}
        disabled={!state.isAuthorityAvailable || pending}
        pending={pending}
        onPress={toggleMuted}
      />
      <ActivityOutcomeStatus message={writeError} tone="error" />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 13 },
  panelTitle: { fontSize: 19, fontWeight: "700" },
  muted: { color: C.secondary, fontSize: 14, lineHeight: 21 },
  outcome: { fontSize: 13, lineHeight: 19 },
  inlineLoading: { paddingVertical: 24, alignItems: "center", gap: 10 },
  toggle: {
    minHeight: 76,
    borderRadius: 15,
    paddingHorizontal: SPACE[16],
    paddingVertical: SPACE[14],
    gap: SPACE[14],
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.paper,
    borderWidth: 1,
    borderColor: C.controlBorder,
  },
  toggleDisabled: { opacity: 0.62 },
  togglePressed: { opacity: 0.72 },
  toggleLabel: { ...TYPE.bodyStrong, fontSize: 16, lineHeight: 22 },
  toggleDescription: { ...TYPE.body, color: C.secondary },
  track: {
    width: 48,
    height: 29,
    borderRadius: 15,
    padding: 3,
    justifyContent: "center",
    flexShrink: 0,
  },
  trackOn: { backgroundColor: C.action, alignItems: "flex-end" },
  trackOff: { backgroundColor: C.sage, alignItems: "flex-start" },
  knob: {
    width: 23,
    height: 23,
    borderRadius: 12,
    backgroundColor: C.actionText,
  },
  knobOn: {},
  knobOff: { backgroundColor: C.secondary },
  circlePanel: {
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingTop: 14,
    gap: 9,
  },
  circleLoading: { paddingVertical: 12, gap: 9, alignItems: "center" },
  circleError: { gap: 10, paddingTop: 8 },
  loadError: { gap: 10 },
});
