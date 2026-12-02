import { SPACE, TYPE } from "../../lib/ui-scales";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { createSingleFlightSubmitter } from "@/lib/single-flight-submit";
import {
  createA26LiveMediaState,
  isA26LiveParticipantReady,
  transitionA26LiveMediaState,
  type A26LiveMediaPhaseChange,
} from "@/lib/live-media-state";
import { d28LiveMediaBadgeLabel } from "@/lib/live-media-badge";
import { d28LiveStatusOverlayStyles } from "@/lib/live-status-overlay";
import { openD28LiveLeaveDialog } from "@/lib/live-leave-dialog";
import { useLiveChatModeration } from "@/hooks/server/use-live-chat-moderation";
import { AdminEndStreamButton } from "@/components/live/admin-end-stream-button";
import { useCircles } from "@/hooks/circles-context";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";
import {
  createLiveOperationScope,
  isCurrentLiveOperationScope,
  type LiveOperationScope,
} from "@/lib/batch4-live-operation-scope";
import { AppShell } from "@/components/app-shell";
import { StatusMessage } from "@/components/status-message";
import { UserAvatar } from "@/components/user-avatar";
import {
  Heading,
  Avatar,
  Button,
  C,
  Empty,
  Icon,
  IconButton,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import {
  acceptCurrentLiveHostLease,
  currentLiveHostEndInput,
  type LiveHostLease,
} from "@/components/live-ui";
import LiveMedia from "@/components/live-media";
import { LiveRetryError } from "@/components/live-retry-error";
import { ReportButton } from "@/components/report-controls";
import { useLiveSessionActions } from "../../hooks/server/use-live-session-actions";
import { useLiveStreamList } from "../../hooks/server/use-live-stream-list";
import { t } from "../../lib/i18n";

export default function LiveScreen() {
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  const streamId = parsePositiveSafeId(id);

  // A new account or route owns fresh pending/error state as well as a fresh
  // effect lifecycle. This avoids showing an old account's pending mutation if
  // an account changes and later changes back.
  const { user } = useCircles();
  const liveSessionKey = `${user?.id ?? "guest"}:${String(id)}`;

  if (streamId === undefined) {
    return <InvalidLiveRoute />;
  }

  return (
    <LiveSessionScreen
      key={liveSessionKey}
      streamId={streamId}
      routeId={String(id)}
    />
  );
}

/**
 * A link that does not carry a canonical stream id is rejected as a bad link,
 * never coerced through Number() into an unrelated numeric stream, and never
 * reported as an ended moment.
 */
function InvalidLiveRoute() {
  const router = useRouter();
  return (
    <AppShell sidebar={false} scroll={false}>
      <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
        <Empty
          icon="radio-outline"
          title={t("live.thatLiveLinkDoesntLookRight")}
          text={t("live.theLinkIsMissingAValid")}
          action={t("live.findLiveStreams")}
          onAction={() => router.replace("/live")}
        />
      </View>
    </AppShell>
  );
}

function LiveSessionScreen({
  streamId,
  routeId,
}: {
  streamId: number;
  routeId: string;
}) {
  const router = useRouter();
  const { user, showLogin, notify } = useCircles();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [liveChatSubmitter] = useState(createSingleFlightSubmitter);
  const [isLiveChatSubmitting, setIsLiveChatSubmitting] = useState(false);
  const [liveReactionSubmitter] = useState(createSingleFlightSubmitter);
  const [isLiveReactionSubmitting, setIsLiveReactionSubmitting] =
    useState(false);
  const [mediaState, setMediaState] = useState(createA26LiveMediaState);
  const [mediaAttempt, setMediaAttempt] = useState(0);
  const [hostMediaSession, setHostMediaSession] =
    useState<LiveHostLease | null>(null);
  const [endConfirm, setEndConfirm] = useState(false);
  const { width, height } = useWindowDimensions();
  const wide = width >= 900;
  const { lives } = useLiveStreamList();
  const live = lives.data?.find((item) => item.id === streamId);
  const livesDisplayState = resolveFnd001QueryDisplayState({
    isLoading: lives.isLoading,
    isError: lives.isError,
    hasContent: !!lives.data,
  });
  const host = !!user && live?.host.id === user.id;
  const chatModeration = useLiveChatModeration(streamId ?? 0);
  const hostEndInput = currentLiveHostEndInput({
    host,
    streamId,
    lease: hostMediaSession,
  });
  const hostGeneration = hostEndInput?.generation ?? null;
  const ready = mediaState.phase === "ready";
  const mediaBadgeLabel = d28LiveMediaBadgeLabel(mediaState.phase);
  const mediaError = mediaState.error;
  const participantReady = isA26LiveParticipantReady(mediaState);
  const hostExitActionTitle = ready
    ? t("live.endLiveSession")
    : t("live.leaveCameraSetup2");
  const awaitingHostLease = hostGeneration === null;
  // This descriptor remains useful for source-level account/stream diagnostics,
  // but is never the completion authority on its own.
  const liveScope = `${user?.id ?? "guest"}:${streamId}`;
  const liveOperationGenerationRef = useRef(0);
  const currentLiveOperationScopeRef = useRef<LiveOperationScope | null>(null);
  const contentBottomInset = Math.max(32, insets.bottom + 16);
  const modalTopInset = Math.max(25, insets.top + 16);
  const modalBottomInset = Math.max(25, insets.bottom + 16);
  const endModalMaxHeight = Math.max(
    1,
    height - modalTopInset - modalBottomInset,
  );
  useLayoutEffect(() => {
    liveOperationGenerationRef.current += 1;
    const activeScope = createLiveOperationScope({
      accountId: user?.id ?? null,
      routeId: `${routeId}:${liveScope}`,
      generation: liveOperationGenerationRef.current,
    });
    currentLiveOperationScopeRef.current = activeScope;
    return () => {
      if (
        isCurrentLiveOperationScope(
          activeScope,
          currentLiveOperationScopeRef.current,
        )
      ) {
        currentLiveOperationScopeRef.current = null;
      }
    };
  }, [liveScope, routeId, user]);
  const captureLiveOperationScope = useCallback(
    () => currentLiveOperationScopeRef.current,
    [],
  );
  const isCurrentLiveScope = useCallback(
    (operationScope: LiveOperationScope | null) =>
      isCurrentLiveOperationScope(
        operationScope,
        currentLiveOperationScopeRef.current,
      ),
    [],
  );
  const { chat, send, react, end } = useLiveSessionActions({
    streamId,
    user,
    live,
    participantReady,
  });
  const chatDisplayState = resolveFnd001QueryDisplayState({
    isLoading: chat.isLoading,
    isError: chat.isError,
    hasContent: !!chat.data?.length,
  });
  const refetchLiveList = useCallback(
    async (
      operationScope: LiveOperationScope | null = captureLiveOperationScope(),
    ) => {
      if (!isCurrentLiveScope(operationScope)) return;
      try {
        await lives.refetch();
        if (!isCurrentLiveScope(operationScope)) return;
      } catch {
        if (!isCurrentLiveScope(operationScope)) return;
      } finally {
        if (!isCurrentLiveScope(operationScope)) return;
      }
    },
    [captureLiveOperationScope, isCurrentLiveScope, lives],
  );
  const refetchChat = useCallback(
    async (
      operationScope: LiveOperationScope | null = captureLiveOperationScope(),
    ) => {
      if (!isCurrentLiveScope(operationScope)) return;
      try {
        await chat.refetch();
        if (!isCurrentLiveScope(operationScope)) return;
      } catch {
        if (!isCurrentLiveScope(operationScope)) return;
      } finally {
        if (!isCurrentLiveScope(operationScope)) return;
      }
    },
    [captureLiveOperationScope, chat, isCurrentLiveScope],
  );
  const retryLiveList = useCallback(() => {
    void refetchLiveList();
  }, [refetchLiveList]);
  const retryChat = useCallback(() => {
    void refetchChat();
  }, [refetchChat]);
  const livesRetrying = lives.isFetching && !lives.isLoading;
  const chatRetrying = chat.isFetching && !chat.isLoading;
  const submitLiveChatMessage = useCallback(() => {
    const message = text.trim();
    if (!participantReady || !message || liveChatSubmitter.isBusy) {
      return;
    }

    const operationScope = captureLiveOperationScope();
    if (!isCurrentLiveScope(operationScope)) return;
    void liveChatSubmitter.run(async () => {
      if (!isCurrentLiveScope(operationScope)) return;
      setIsLiveChatSubmitting(true);
      try {
        await send.mutateAsync({ streamId, text: message });
        if (!isCurrentLiveScope(operationScope)) return;
        setText("");
        void refetchChat(operationScope);
      } catch {
        if (!isCurrentLiveScope(operationScope)) return;
        notify(t("live.weCouldntSendYourMessageTry"), "error");
      } finally {
        if (isCurrentLiveScope(operationScope)) {
          setIsLiveChatSubmitting(false);
        }
      }
    });
  }, [
    captureLiveOperationScope,
    isCurrentLiveScope,
    liveChatSubmitter,
    notify,
    participantReady,
    refetchChat,
    send,
    streamId,
    text,
  ]);
  const sendLiveReaction = useCallback(() => {
    if (!participantReady || liveReactionSubmitter.isBusy) return;

    const operationScope = captureLiveOperationScope();
    if (!isCurrentLiveScope(operationScope)) return;
    void liveReactionSubmitter.run(async () => {
      if (!isCurrentLiveScope(operationScope)) return;
      setIsLiveReactionSubmitting(true);
      try {
        await react.mutateAsync({ streamId });
        if (!isCurrentLiveScope(operationScope)) return;
        void refetchChat(operationScope);
      } catch {
        if (!isCurrentLiveScope(operationScope)) return;
        notify(t("live.weCouldntSendThatReactionTry"), "error");
      } finally {
        if (isCurrentLiveScope(operationScope)) {
          setIsLiveReactionSubmitting(false);
        }
      }
    });
  }, [
    captureLiveOperationScope,
    isCurrentLiveScope,
    liveReactionSubmitter,
    notify,
    participantReady,
    react,
    refetchChat,
    streamId,
  ]);
  const endLiveSession = useCallback(() => {
    if (hostGeneration === null) return;

    const operationScope = captureLiveOperationScope();
    if (!isCurrentLiveScope(operationScope)) return;
    const generation = hostGeneration;
    end.mutate(
      { streamId, generation },
      {
        onSuccess: () => {
          if (!isCurrentLiveScope(operationScope)) return;
          notify(t("live.yourLiveMomentIsComplete"), "success");
          router.replace("/live");
        },
        onError: () => {
          if (!isCurrentLiveScope(operationScope)) return;
          notify(t("live.weCouldntEndThisLiveMoment"), "error");
        },
        onSettled: () => {
          if (!isCurrentLiveScope(operationScope)) return;
        },
      },
    );
  }, [
    captureLiveOperationScope,
    end,
    hostGeneration,
    isCurrentLiveScope,
    notify,
    router,
    streamId,
  ]);
  const openEndConfirmation = useCallback(() => {
    openD28LiveLeaveDialog({
      isCurrentHost: host,
      dismissKeyboard: Keyboard.dismiss,
      openConfirmation: () => setEndConfirm(true),
    });
  }, [host]);
  const handleLiveMediaPhaseChange = useCallback(
    (change: A26LiveMediaPhaseChange) => {
      const operationScope = captureLiveOperationScope();
      if (!isCurrentLiveScope(operationScope)) return;
      setMediaState((current) => transitionA26LiveMediaState(current, change));
      if (change.phase === "ready") {
        void refetchChat(operationScope);
      }
    },
    [captureLiveOperationScope, isCurrentLiveScope, refetchChat],
  );
  const handleLiveMediaError = useCallback(
    (message: string) => {
      const operationScope = captureLiveOperationScope();
      if (!isCurrentLiveScope(operationScope)) return;
      setMediaState((current) =>
        transitionA26LiveMediaState(current, {
          phase: "error",
          generation: current.generation,
          message,
        }),
      );
    },
    [captureLiveOperationScope, isCurrentLiveScope],
  );
  const rejoinLiveMedia = useCallback(() => {
    const operationScope = captureLiveOperationScope();
    if (!isCurrentLiveScope(operationScope)) return;
    // A backgrounded adapter is intentionally terminal. A new keyed attempt is
    // created only from this user action, retaining the account/route fence.
    setHostMediaSession(null);
    setMediaState(createA26LiveMediaState());
    setMediaAttempt((attempt) => attempt + 1);
  }, [captureLiveOperationScope, isCurrentLiveScope]);
  const handleLiveHostLease = useCallback(
    (lease: LiveHostLease) => {
      const operationScope = captureLiveOperationScope();
      if (!isCurrentLiveScope(operationScope) || !host) return;
      setHostMediaSession((currentLease) =>
        acceptCurrentLiveHostLease({
          streamId,
          currentLease,
          candidate: lease,
        }),
      );
    },
    [captureLiveOperationScope, host, isCurrentLiveScope, streamId],
  );
  return (
    <AppShell sidebar={false} scroll={false}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: wide ? 30 : 20,
            paddingBottom: contentBottomInset,
          }}
        >
          <View style={[s.between, { marginBottom: 20 }]}>
            <IconButton
              icon="arrow-back"
              onPress={() =>
                host
                  ? openEndConfirmation()
                  : router.canGoBack()
                    ? router.back()
                    : router.replace("/live")
              }
              label={t("live.leaveLiveStream")}
            />
            <T style={s.eyebrow}>{t("live.aMomentTogether")}</T>
            <Icon name="radio-outline" color={C.coral} />
          </View>
          {!user ? (
            <Empty
              title={t("live.comeJoinTheMoment")}
              text={t("live.signInToWatchLiveVideo")}
              action={t("common.signIn")}
              onAction={showLogin}
            />
          ) : livesDisplayState === "loading" ? (
            <Loading />
          ) : livesDisplayState === "error" ? (
            <LiveRetryError
              title={t("live.weCouldntLoadThisLiveMoment")}
              text={t("common.checkYourConnectionAndTryAgain")}
              retrying={livesRetrying}
              onRetry={retryLiveList}
            />
          ) : !live ? (
            <Empty
              icon="radio-outline"
              title={t("live.thisLiveMomentHasEnded")}
              text={t("live.someMomentsAreBestEnjoyedAs")}
              action={t("live.findLiveStreams")}
              onAction={() => router.replace("/live")}
            />
          ) : (
            <>
              <View
                style={{
                  backgroundColor: "#20261F",
                  borderRadius: 19,
                  overflow: "hidden",
                }}
              >
                <LiveMedia
                  key={mediaAttempt}
                  streamId={streamId}
                  host={host}
                  currentUserId={user?.id ?? null}
                  onError={handleLiveMediaError}
                  onHostLease={handleLiveHostLease}
                  onMediaPhaseChange={handleLiveMediaPhaseChange}
                  errorRecoveryInRoute
                />
                <View
                  style={
                    ready
                      ? d28LiveStatusOverlayStyles.container
                      : d28LiveStatusOverlayStyles.inlineContainer
                  }
                >
                  <View
                    style={[
                      d28LiveStatusOverlayStyles.badge,
                      {
                        backgroundColor: ready ? C.action : C.secondary,
                        paddingHorizontal: SPACE[10],
                        paddingVertical: SPACE[6],
                        borderRadius: 6,
                      },
                    ]}
                  >
                    <T
                      style={[
                        d28LiveStatusOverlayStyles.text,
                        {
                          color: C.actionText,
                          ...TYPE.badge,
                        },
                      ]}
                    >
                      {/* Primitive params keep React Compiler from treating t() as a mutation of live/media state. */}
                      {t("live.watching", {
                        mediaBadgeLabel: String(mediaBadgeLabel),
                        viewers: Number(live.viewers),
                      })}
                    </T>
                  </View>
                </View>
              </View>
              <T style={{ color: C.muted, fontSize: 13, lineHeight: 19 }}>
                {t("live.thisRoomIsDirectItHolds")}
              </T>
              {mediaState.phase === "error" && (
                <View
                  style={{
                    backgroundColor: C.soft,
                    borderRadius: 12,
                    padding: SPACE[16],
                    marginTop: SPACE[16],
                    gap: SPACE[12],
                  }}
                >
                  <StatusMessage
                    message={
                      mediaError || t("live.liveVideoIsUnavailableCheckYour")
                    }
                    tone="error"
                    style={TYPE.body}
                  />
                  <Button
                    title={t("live.rejoinLiveVideo")}
                    secondary
                    onPress={rejoinLiveMedia}
                  />
                </View>
              )}
              <View style={{ gap: SPACE[12], marginVertical: SPACE[20] }}>
                <Heading
                  variant="sectionTitle"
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
                  {t("live.with", { name: String(live.host.name) })}
                </T>
                <View style={[s.between, { gap: SPACE[12] }]}>
                  <UserAvatar
                    uri={live.host.avatar}
                    name={live.host.name}
                    size={43}
                    userId={live.host.id}
                  />
                  <IconButton
                    icon="heart"
                    color={C.coral}
                    size={28}
                    onPress={sendLiveReaction}
                    disabled={!participantReady || isLiveReactionSubmitting}
                    loading={isLiveReactionSubmitting}
                    label={
                      !participantReady
                        ? t("live.liveReactionsWillBeAvailableAfter")
                        : isLiveReactionSubmitting
                          ? t("live.sendingLiveReaction")
                          : t("live.sendLiveReaction")
                    }
                    style={{
                      width: 44,
                      height: 44,
                      minWidth: 44,
                      minHeight: 44,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  />
                </View>
              </View>
              {!host && !!user && (
                <ReportButton
                  targetType="live_stream"
                  targetId={live.id}
                  targetLabel={t("live.sLiveStream", {
                    name: String(live.host.name),
                  })}
                />
              )}
              <AdminEndStreamButton
                streamId={live.id}
                hostId={live.host.id}
                hostName={live.host.name}
              />
              {host && (
                <Button
                  title={hostExitActionTitle}
                  secondary
                  icon="stop-circle-outline"
                  onPress={openEndConfirmation}
                />
              )}
              <View style={[s.card, { padding: 16, marginTop: 20, gap: 12 }]}>
                <View style={s.between}>
                  <Heading
                    level={2}
                    style={{ fontWeight: "700", fontSize: 15 }}
                  >
                    {t("live.inTheConversation")}
                  </Heading>
                  <Icon
                    name="chatbubble-ellipses-outline"
                    size={19}
                    color={C.green}
                  />
                </View>
                <ScrollView
                  showsHorizontalScrollIndicator={false}
                  style={{ maxHeight: 270 }}
                  contentContainerStyle={{ gap: 13 }}
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                >
                  {!participantReady ? (
                    <T
                      style={{
                        color: C.secondary,
                        fontSize: 14,
                        lineHeight: 21,
                        paddingVertical: 15,
                      }}
                    >
                      {mediaState.phase === "error"
                        ? t("live.liveChatWillBeAvailableAfter")
                        : t("live.joiningLiveVideoBeforeChatIs")}
                    </T>
                  ) : chatDisplayState === "loading" ? (
                    <Loading />
                  ) : chatDisplayState === "error" ? (
                    <LiveRetryError
                      title={t("live.weCouldntLoadTheConversation")}
                      text={t("common.checkYourConnectionAndTryAgain")}
                      retrying={chatRetrying}
                      onRetry={retryChat}
                    />
                  ) : chatDisplayState === "content" ? (
                    (chat.data ?? []).map((message) => (
                      <View
                        key={message.id}
                        style={[s.row, { gap: 9, alignItems: "flex-start" }]}
                      >
                        <Avatar
                          uri={message.avatar}
                          name={message.userName}
                          size={25}
                        />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <T
                            style={{
                              fontSize: 12,
                              lineHeight: 17,
                              fontWeight: "700",
                            }}
                          >
                            {message.userName}
                          </T>
                          <T
                            style={{
                              fontSize: 14,
                              lineHeight: 21,
                              color: C.secondary,
                            }}
                          >
                            {message.text}
                          </T>
                          {host && message.userId !== user?.id ? (
                            <View style={[s.row, { gap: 12, marginTop: 4 }]}>
                              <Pressable
                                onPress={() =>
                                  chatModeration.remove(message.id)
                                }
                                disabled={chatModeration.busy}
                                accessibilityState={{
                                  disabled: chatModeration.busy,
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={t(
                                  "live.removeChatMessage",
                                  {
                                    name: message.userName,
                                  },
                                )}
                                hitSlop={8}
                              >
                                <T
                                  variant="meta"
                                  style={{ color: C.secondary }}
                                >
                                  {t("live.remove")}
                                </T>
                              </Pressable>
                              <Pressable
                                onPress={() =>
                                  chatModeration.setMuted(
                                    message.userId,
                                    !message.muted,
                                  )
                                }
                                disabled={chatModeration.busy}
                                accessibilityState={{
                                  disabled: chatModeration.busy,
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={
                                  message.muted
                                    ? t("live.unmuteViewer", {
                                        name: message.userName,
                                      })
                                    : t("live.muteViewerInStream", {
                                        name: message.userName,
                                      })
                                }
                                hitSlop={8}
                              >
                                <T variant="meta" style={{ color: C.coral }}>
                                  {message.muted
                                    ? t("live.unmute")
                                    : t("live.mute")}
                                </T>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    ))
                  ) : (
                    <T
                      style={{
                        color: C.secondary,
                        fontSize: 14,
                        lineHeight: 21,
                        paddingVertical: 15,
                      }}
                    >
                      {t("live.sayHelloYourePartOfThis")}
                    </T>
                  )}
                </ScrollView>
                <View
                  style={[
                    s.row,
                    {
                      gap: 7,
                      borderTopWidth: 1,
                      borderColor: C.border,
                      paddingTop: 12,
                    },
                  ]}
                >
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    editable={participantReady && !isLiveChatSubmitting}
                    placeholder={
                      participantReady
                        ? t("live.joinTheConversation")
                        : t("live.waitingForLiveVideo")
                    }
                    placeholderTextColor={C.secondary}
                    accessibilityLabel={t("live.liveChatMessage")}
                    multiline
                    style={{
                      flex: 1,
                      minWidth: 0,
                      color: C.ink,
                      ...TYPE.body,
                      backgroundColor: C.bg,
                      borderRadius: 12,
                      minHeight: 48,
                      maxHeight: 126,
                      paddingHorizontal: SPACE[12],
                      paddingVertical: SPACE[12],
                      textAlignVertical: "top",
                    }}
                    onSubmitEditing={submitLiveChatMessage}
                  />
                  <IconButton
                    icon="arrow-up-circle"
                    size={30}
                    color={C.coral}
                    disabled={
                      !participantReady || isLiveChatSubmitting || !text.trim()
                    }
                    loading={isLiveChatSubmitting}
                    onPress={submitLiveChatMessage}
                    label={
                      !participantReady
                        ? t("live.liveChatWillBeAvailableAfter2")
                        : isLiveChatSubmitting
                          ? t("live.sendingLiveChatMessage")
                          : text.trim()
                            ? t("live.sendLiveChatMessage")
                            : t("live.enterALiveChatMessageTo")
                    }
                  />
                </View>
              </View>
            </>
          )}
        </ScrollView>
        <Modal
          accessibilityLabel={t("live.leaveLiveConversation")}
          visible={endConfirm}
          transparent
          animationType="fade"
          onRequestClose={() => setEndConfirm(false)}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: "#19201B88",
              justifyContent: "center",
              alignItems: "center",
              paddingHorizontal: 25,
              paddingTop: modalTopInset,
              paddingBottom: modalBottomInset,
            }}
          >
            <ScrollView
              style={{
                width: "100%",
                maxWidth: 360,
                maxHeight: endModalMaxHeight,
              }}
              contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View
                style={{
                  width: "100%",
                  backgroundColor: C.paper,
                  borderRadius: 22,
                  padding: 25,
                  gap: 17,
                }}
              >
                <T style={{ fontWeight: "700", fontSize: 20 }}>
                  {ready
                    ? t("live.wrapUpTheMoment")
                    : t("live.leaveCameraSetup")}
                </T>
                <T style={{ color: C.secondary }}>
                  {awaitingHostLease
                    ? t("live.wereSecuringYourLiveSessionLeave")
                    : ready
                      ? t("live.endingThisBroadcastDisconnectsYourViewers")
                      : t("live.leavingCameraSetupDisconnectsYourViewers")}
                </T>
                {awaitingHostLease ? (
                  <StatusMessage
                    message={t("live.waitingForYourSecureLiveSession")}
                    tone="info"
                    style={{ fontSize: 13, lineHeight: 19 }}
                  />
                ) : null}
                <Button
                  title={hostExitActionTitle}
                  onPress={endLiveSession}
                  disabled={end.isPending || awaitingHostLease}
                  loading={end.isPending}
                />
                <Button
                  title={t("live.keepConnecting")}
                  secondary
                  onPress={() => setEndConfirm(false)}
                />
              </View>
            </ScrollView>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </AppShell>
  );
}
