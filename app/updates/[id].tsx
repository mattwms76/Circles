import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AppShell } from "@/components/app-shell";
import { PostCard } from "@/components/post-card";
import { StatusMessage } from "@/components/status-message";
import { useCircles } from "@/hooks/circles-context";
import {
  activityPostCardActionsAvailable,
  resolveActivityRouteGate,
} from "@/lib/activity-repairs";
import {
  activityScopeKey,
  isCurrentActivityScope,
  isCurrentActivityTarget,
  parseActivityRouteId,
  resolveActivityResponseUiState,
} from "@/lib/activity-ui";

import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  Input,
  Loading,
  ago,
  s,
  T,
} from "@/components/circles-ui";
import { useActivityDetailData } from "../../hooks/server/use-activity-detail-data";
import { useModerationTargetCardData } from "../../hooks/server/use-moderation-target-card-data";
import { getFormattingLocale, t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";
import {
  isRemovedContentAppealOpen,
  type RemovedContentHold,
} from "../../shared/removed-content-hold";
import type {
  ModerationAction,
  ModerationAppeal,
} from "../../shared/moderation";
import { ReviewHistory } from "../../components/moderation-workspace-parts";

function holdDateLabel(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return date.toLocaleDateString(getFormattingLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** One line about the 90-day hold on the author's removed post, or null when there is none. */
function removedPostHoldLine(
  hold: RemovedContentHold | null,
  appealStatus: "pending" | "upheld" | "overturned" | null,
): string | null {
  if (!hold || appealStatus === "overturned") return null;
  if (hold.purgedAt) return t("activity.removedPostPermanentlyDeleted");
  const date = holdDateLabel(hold.purgeAfter);
  if (isRemovedContentAppealOpen(hold)) {
    return appealStatus === null
      ? t("activity.removedPostHeldUntil", { date })
      : null;
  }
  if (appealStatus === "pending") return t("activity.removedPostHeldForAppeal");
  return appealStatus === null
    ? t("activity.removedPostAppealWindowClosed", { date })
    : null;
}

function ModerationTargetCard({
  viewerId,
  target,
  onChanged,
}: {
  viewerId: number;
  target: {
    caseId: number;
    circleId: number;
    canAppeal: boolean;
    appealStatus: "pending" | "upheld" | "overturned" | null;
    appeal: ModerationAppeal | null;
    history: ModerationAction[];
    hold: RemovedContentHold | null;
  };
  onChanged: () => void;
}) {
  const holdLine = removedPostHoldLine(target.hold, target.appealStatus);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const { submitAppeal } = useModerationTargetCardData();
  const send = () => {
    if (!reason.trim() || submitting) return;
    setSubmitting(true);
    setFailed(false);
    submitAppeal.mutate(
      {
        circleId: target.circleId,
        viewerScope: viewerId,
        caseId: target.caseId,
        reason,
      },
      {
        onSuccess: () => {
          setSubmitting(false);
          onChanged();
        },
        onError: () => {
          setSubmitting(false);
          setFailed(true);
        },
      },
    );
  };
  return (
    <View style={[s.card, { padding: SPACE[20], gap: SPACE[14] }]}>
      <View style={[s.row, { gap: SPACE[10], alignItems: "flex-start" }]}>
        <View
          accessible={false}
          style={{
            width: 42,
            height: 42,
            borderRadius: 21,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: C.sage,
          }}
        >
          <Icon name="shield-outline" color={C.secondary} size={22} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="cardTitle">{t("activity.moderationUpdate")}</T>
          <T variant="body" style={{ color: C.secondary }}>
            {target.appealStatus === "pending"
              ? t("activity.yourAppealIsWithTheCircles")
              : target.appealStatus === "upheld"
                ? t("activity.yourAppealWasReviewedAndThe")
                : target.appealStatus === "overturned"
                  ? t("activity.yourAppealWasReviewedAndThe2")
                  : t("activity.aModeratorRemovedYourPostFrom")}
          </T>
          {holdLine ? (
            <T variant="body" style={{ color: C.secondary }}>
              {holdLine}
            </T>
          ) : null}
        </View>
      </View>
      {target.canAppeal &&
      (target.hold === null || isRemovedContentAppealOpen(target.hold)) ? (
        <>
          <Input
            accessibilityLabel={t(
              "activity.whyShouldThisRemovalBeReconsidered",
            )}
            label={t("activity.whyShouldThisRemovalBeReconsidered")}
            value={reason}
            onChangeText={setReason}
            editable={!submitting}
            multiline
            placeholder={t("activity.whyShouldThisRemovalBeReconsidered")}
          />
          <Button
            title={
              submitting
                ? t("activity.sendingAppeal")
                : t("activity.appealThisRemoval")
            }
            loading={submitting}
            disabled={submitting || !reason.trim()}
            onPress={send}
          />
          {failed ? (
            <StatusMessage
              tone="error"
              message={t("activity.weCouldntSendYourAppealPlease")}
            />
          ) : null}
        </>
      ) : null}
      {target.appeal ? (
        <View style={{ gap: SPACE[6] }}>
          <T variant="cardTitle">{t("activity.yourAppeal")}</T>
          <T variant="meta" style={{ color: C.secondary }}>
            {t("moderation.appealFiled", {
              when: ago(target.appeal.createdAt),
            })}
          </T>
          <T variant="body">{target.appeal.reason}</T>
          {target.appeal.decidedAt ? (
            <T variant="meta" style={{ color: C.secondary }}>
              {t("moderation.appealDecided", {
                when: ago(target.appeal.decidedAt),
              })}
            </T>
          ) : null}
          {target.appeal.decisionNote ? (
            <T variant="meta" style={{ color: C.secondary }}>
              {t("moderation.reviewerNote", {
                decisionNote: target.appeal.decisionNote,
              })}
            </T>
          ) : null}
        </View>
      ) : null}
      <View style={{ gap: SPACE[8] }}>
        <T variant="cardTitle">{t("activity.caseHistory")}</T>
        <ReviewHistory actions={target.history} />
      </View>
    </View>
  );
}

export function ActivityDetail({
  viewerId,
  activityId,
}: {
  viewerId: number;
  activityId: number;
}) {
  const router = useRouter();
  const scope = { viewerId };
  const scopeKey = `${activityScopeKey(scope)}:detail:${activityId}`;
  const { utils, target, markRead } = useActivityDetailData({
    viewerId,
    activityId,
  });
  const targetState = resolveActivityResponseUiState({
    value: target.data,
    scope,
    queryEnabled: true,
    isError: target.isError,
    isFetchedAfterMount: target.isFetchedAfterMount,
    isFetching: target.isFetching,
    isCurrent: (value, currentScope) =>
      isCurrentActivityTarget(value, currentScope, activityId),
  });
  const mounted = useRef(false);
  const mountedScope = useRef(scopeKey);
  const [marking, setMarking] = useState(false);
  const [outcome, setOutcome] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);
  const [marked, setMarked] = useState(false);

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

  const intentionallyMarkRead = useCallback(() => {
    if (!targetState.isAuthorityAvailable || marking) return;
    const capturedScope = scopeKey;
    setMarking(true);
    setOutcome(null);
    void (async () => {
      try {
        await markRead.mutateAsync({ viewerScope: viewerId, id: activityId });
        if (!isCurrent(capturedScope)) return;
        await Promise.all([
          utils.activity.list.invalidate({ viewerScope: viewerId }),
          utils.activity.unreadCount.invalidate({ viewerScope: viewerId }),
        ]);
        if (isCurrent(capturedScope)) {
          setMarked(true);
          setOutcome({
            message: t("activity.updateMarkedAsRead"),
            tone: "success",
          });
        }
      } catch {
        if (isCurrent(capturedScope)) {
          setOutcome({
            message: t("activity.weCouldntMarkThisUpdateAs"),
            tone: "error",
          });
        }
      } finally {
        if (isCurrent(capturedScope)) setMarking(false);
      }
    })();
  }, [
    activityId,
    isCurrent,
    markRead,
    marking,
    scopeKey,
    targetState.isAuthorityAvailable,
    utils.activity.list,
    utils.activity.unreadCount,
    viewerId,
  ]);

  if (targetState.isLoading) return <Loading />;
  if (targetState.isError) {
    return (
      <Empty
        icon="notifications-outline"
        title={t("activity.weCouldntOpenThisUpdate")}
        text={t("common.checkYourConnectionAndTryAgain")}
        action={t("common.tryAgain")}
        onAction={() => void target.refetch()}
      />
    );
  }

  const resolved = targetState.value?.target;
  if (!resolved) {
    return (
      <Empty
        icon="alert-circle-outline"
        title={t("activity.thisUpdateIsNoLongerAvailable")}
        text={t("activity.itMayHaveBeenRemovedOr")}
      />
    );
  }

  return (
    <View style={{ gap: SPACE[16] }}>
      <View
        style={[
          s.between,
          { gap: SPACE[12], flexWrap: "wrap", alignItems: "flex-start" },
        ]}
      >
        <View style={{ flex: 1, flexBasis: 180, minWidth: 0, gap: SPACE[4] }}>
          <T variant="eyebrow">{t("activity.update")}</T>
          <Heading variant="sectionTitle">
            {t("activity.heresWhatsNew")}
          </Heading>
        </View>
        <Button
          title={
            marking
              ? t("activity.marking")
              : marked
                ? t("activity.markedRead")
                : t("activity.markAsRead")
          }
          secondary
          disabled={!targetState.isAuthorityAvailable || marking || marked}
          loading={marking}
          onPress={intentionallyMarkRead}
          style={{ minWidth: 128 }}
        />
      </View>
      <StatusMessage
        message={outcome?.message}
        tone={outcome?.tone}
        style={TYPE.body}
      />
      {resolved.type === "moderation" ? (
        <ModerationTargetCard
          viewerId={viewerId}
          target={resolved}
          onChanged={() => void target.refetch()}
        />
      ) : resolved.type === "post" ? (
        <PostCard
          embedded
          post={resolved.post}
          actionsAvailable={activityPostCardActionsAvailable(
            targetState.isAuthorityAvailable,
          )}
        />
      ) : resolved.type === "person" ? (
        <View style={[s.card, { padding: SPACE[20], gap: SPACE[14] }]}>
          <View style={[s.row, { gap: SPACE[10], alignItems: "flex-start" }]}>
            <View
              accessible={false}
              style={{
                width: 42,
                height: 42,
                borderRadius: 21,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: C.sage,
              }}
            >
              <Icon name="mail-outline" color={C.secondary} size={22} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="cardTitle">{t("activity.messageRequestUpdate")}</T>
              <T variant="body" style={{ color: C.secondary }}>
                {t("activity.openToSeeTheirProfileAndRespond")}
              </T>
            </View>
          </View>
          <Button
            title={t("activity.openProfile")}
            onPress={() => {
              if (!targetState.isAuthorityAvailable) return;
              router.push(`/person/${resolved.userId}`);
            }}
            disabled={!targetState.isAuthorityAvailable}
          />
        </View>
      ) : resolved.type === "conversation" ? (
        <View style={[s.card, { padding: SPACE[20], gap: SPACE[14] }]}>
          <View style={[s.row, { gap: SPACE[10], alignItems: "flex-start" }]}>
            <View
              accessible={false}
              style={{
                width: 42,
                height: 42,
                borderRadius: 21,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: C.sage,
              }}
            >
              <Icon name="chatbubble-outline" color={C.secondary} size={22} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="cardTitle">{t("activity.messageRequestUpdate")}</T>
              <T variant="body" style={{ color: C.secondary }}>
                {t("activity.openTheConversation")}
              </T>
            </View>
          </View>
          <Button
            title={t("activity.openConversation")}
            onPress={() => {
              if (!targetState.isAuthorityAvailable) return;
              router.push(`/chat/${resolved.conversationId}`);
            }}
            disabled={!targetState.isAuthorityAvailable}
          />
        </View>
      ) : (
        <View style={[s.card, { padding: SPACE[20], gap: SPACE[14] }]}>
          <View style={[s.row, { gap: SPACE[10], alignItems: "flex-start" }]}>
            <View
              accessible={false}
              style={{
                width: 42,
                height: 42,
                borderRadius: 21,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: C.sage,
              }}
            >
              <Icon name="ellipse-outline" color={C.secondary} size={22} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="cardTitle">{t("activity.yourCircleUpdate")}</T>
              <T variant="body" style={{ color: C.secondary }}>
                {t("activity.openTheCircleToSeeWhats")}
              </T>
            </View>
          </View>
          <Button
            title={t("activity.openCircle")}
            onPress={() => {
              // The only navigation ID comes from this matching fresh resolution.
              if (!targetState.isAuthorityAvailable) return;
              router.push(
                resolved.section === "Manage"
                  ? `/circle/${resolved.circleId}?section=Manage`
                  : `/circle/${resolved.circleId}`,
              );
            }}
            disabled={!targetState.isAuthorityAvailable}
          />
        </View>
      )}
    </View>
  );
}

export default function ActivityDetailScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const activityId = parseActivityRouteId(Array.isArray(id) ? undefined : id);
  const router = useRouter();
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
            style={TYPE.body}
          />
          <Empty
            icon="alert-circle-outline"
            title={t("activity.weCouldntCheckYourSignIn")}
            text={t("activity.checkYourConnectionThenTryAgain")}
            action={t("common.tryAgain")}
            onAction={refresh}
          />
        </View>
      ) : routeGate === "guest" ? (
        <Empty
          icon="notifications-outline"
          title={t("activity.updatesAreWaitingForYou")}
          text={t("activity.signInToSafelyOpenYour")}
          action={t("common.signIn")}
          onAction={showLogin}
        />
      ) : !activityId ? (
        <Empty
          icon="notifications-outline"
          title={t("activity.thisUpdateLinkIsntValid")}
          text={t("activity.openUpdatesToSeeWhatsNew")}
          action={t("activity.openUpdates")}
          onAction={() => router.replace("/updates")}
        />
      ) : (
        <ActivityDetail
          key={`${activityScopeKey({ viewerId: user!.id })}:${activityId}`}
          viewerId={user!.id}
          activityId={activityId}
        />
      )}
    </AppShell>
  );
}
