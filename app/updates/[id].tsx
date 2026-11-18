import { useCallback, useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { TYPE, SPACE } from "../../lib/ui-scales";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AppShell } from "@/components/app-shell";
import { PostCard } from "@/components/post-card";
import { StatusMessage } from "@/components/status-message";
import { useCircles } from "@/hooks/circles-context";
import {
  activityPostCardActionsAvailable,
  resolveActivityRouteGate,
} from "@/lib/a26-activity-repairs";
import {
  activityScopeKey,
  isCurrentActivityScope,
  isCurrentActivityTarget,
  parseActivityRouteId,
  resolveActivityResponseUiState,
} from "@/lib/activity-ui";
import { trpc } from "@/lib/trpc";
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
  };
  onChanged: () => void;
}) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitAppeal = trpc.moderation.submitAppeal.useMutation();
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
          <T variant="cardTitle">Moderation update</T>
          <T variant="body" style={{ color: C.secondary }}>
            {target.appealStatus === "pending"
              ? "Your appeal is with the circle’s moderators."
              : target.appealStatus === "upheld"
                ? "Your appeal was reviewed and the removal stands."
                : target.appealStatus === "overturned"
                  ? "Your appeal was reviewed and the removal was overturned on the record. The deleted post itself can’t be restored."
                  : "A moderator removed your post from this circle. You can appeal once; another moderator reviews it."}
          </T>
        </View>
      </View>
      {target.canAppeal ? (
        <>
          <TextInput
            accessibilityLabel="Why should this removal be reconsidered?"
            value={reason}
            onChangeText={setReason}
            editable={!submitting}
            multiline
            placeholder="Why should this removal be reconsidered?"
            placeholderTextColor={C.secondary}
            style={{
              borderWidth: 1,
              borderColor: C.border,
              borderRadius: 12,
              padding: SPACE[12],
              color: C.ink,
              minHeight: 72,
              textAlignVertical: "top",
            }}
          />
          <Button
            title={submitting ? "Sending appeal…" : "Appeal this removal"}
            loading={submitting}
            disabled={submitting || !reason.trim()}
            onPress={send}
          />
          {failed ? (
            <T variant="body" style={{ color: C.secondary }}>
              We couldn’t send your appeal. Please try again.
            </T>
          ) : null}
        </>
      ) : null}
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
  const utils = trpc.useUtils();
  const target = trpc.activity.resolveTarget.useQuery(
    { viewerScope: viewerId, id: activityId },
    {
      enabled: Number.isSafeInteger(viewerId) && viewerId > 0 && activityId > 0,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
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
  const markRead = trpc.activity.markRead.useMutation();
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
          setOutcome({ message: "Update marked as read.", tone: "success" });
        }
      } catch {
        if (isCurrent(capturedScope)) {
          setOutcome({
            message: "We couldn’t mark this update as read. Please try again.",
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
        title="We couldn’t open this update."
        text="Check your connection and try again."
        action="Try again"
        onAction={() => void target.refetch()}
      />
    );
  }

  const resolved = targetState.value?.target;
  if (!resolved) {
    return (
      <Empty
        icon="alert-circle-outline"
        title="This update is no longer available."
        text="It may have been removed or your access may have changed."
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
          <T variant="eyebrow">UPDATE</T>
          <Heading variant="sectionTitle">Here’s what’s new</Heading>
        </View>
        <Button
          title={marking ? "Marking…" : marked ? "Marked read" : "Mark as read"}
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
              <T variant="cardTitle">Your circle update</T>
              <T variant="body" style={{ color: C.secondary }}>
                Open the circle to see what’s happening now.
              </T>
            </View>
          </View>
          <Button
            title="Open circle"
            onPress={() => {
              // The only navigation ID comes from this matching fresh resolution.
              if (!targetState.isAuthorityAvailable) return;
              router.push(`/circle/${resolved.circleId}`);
            }}
            disabled={!targetState.isAuthorityAvailable}
          />
        </View>
      )}
    </View>
  );
}

export default function ActivityDetailScreen() {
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
            message="We couldn’t confirm your sign-in. Try again."
            tone="error"
            style={TYPE.body}
          />
          <Empty
            icon="alert-circle-outline"
            title="We couldn’t check your sign-in."
            text="Check your connection, then try again before opening this update."
            action="Try again"
            onAction={refresh}
          />
        </View>
      ) : routeGate === "guest" ? (
        <Empty
          icon="notifications-outline"
          title="Updates are waiting for you."
          text="Sign in to safely open your Activity."
          action="Sign in"
          onAction={showLogin}
        />
      ) : !activityId ? (
        <Empty
          icon="notifications-outline"
          title="This update link isn’t valid."
          text="Open Updates to see what’s new around your circles."
          action="Open Updates"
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
