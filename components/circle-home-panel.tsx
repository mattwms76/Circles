import { CIRCLE_PROMPT_MAX } from "../shared/limits";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TextInput, useWindowDimensions, View } from "react-native";

import { createSingleFlightSubmitter } from "@/lib/single-flight-submit";
import { SPACE, TYPE } from "../lib/ui-scales";
import {
  boundCircleHomeRulesText,
  CIRCLE_HOME_RULE_MAX,
  CIRCLE_HOME_RULES_MAX,
  CIRCLE_HOME_RULES_TEXT_MAX,
  CIRCLE_HOME_WELCOME_MAX,
  circleHomeRulesToText,
  getCircleHomeRuleMetrics,
  getReadableCircleHomeError,
  isCurrentCircleHomeScope,
  serializeCircleHomeDraft,
  validateCircleHomeDraft,
} from "@/lib/circle-home-ui";
import {
  boundCircleHomeText,
  circleHomeTextLength,
  type CircleHome,
} from "@/shared/circle-home";
import type { Post } from "@/shared/social";
import { PostCard } from "@/components/post-card";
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
import { StatusMessage } from "@/components/status-message";
import { useCirclePromptSectionData } from "../hooks/server/use-circle-prompt-section-data";
import { useCircleHomeEditorData } from "../hooks/server/use-circle-home-editor-data";
import { formatNumber, t } from "../lib/i18n";
import { d4Copy } from "../lib/design-d4-copy";
import {
  d4PromptMoments,
  D4_RESPONSE_PREVIEW_COUNT,
  D4_RESPONSE_PREVIEW_LINES,
} from "../lib/design-d4-content-preview";

type CircleHomePanelProps = {
  canRead: boolean;
  home?: CircleHome;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  showSetupHints?: boolean;
  onOpenFeed?: () => void;
};

/** The read-only Home tab. Its caller passes only response data bound to the active account. */
export function CircleHomePanel({
  canRead,
  home,
  isLoading,
  isError,
  onRetry,
  showSetupHints = false,
  onOpenFeed,
}: CircleHomePanelProps) {
  if (!canRead) {
    return (
      <Empty
        headingLevel={2}
        icon="lock-closed-outline"
        title={t("circle.aLittleSpaceJustForMembers")}
        text={t("circle.joinThisCircleToSeeIts")}
      />
    );
  }

  // An errored fresh read must never fall through to cached Home content.
  if (isError) {
    return (
      <Empty
        headingLevel={2}
        icon="home-outline"
        title={t("circle.weCouldntLoadThisCirclesHome")}
        text={t("common.checkYourConnectionAndTryAgain")}
        action={t("common.tryAgain")}
        onAction={onRetry}
      />
    );
  }

  if (!home && isLoading) return <Loading />;

  if (!home) {
    return (
      <Empty
        headingLevel={2}
        icon="home-outline"
        title={t("circle.homeIsGettingReady")}
        text={t("circle.theCirclesWelcomeAndGuidelinesWill")}
      />
    );
  }

  if (
    !showSetupHints &&
    !home.welcomeMessage &&
    !home.rules.length &&
    !home.pinnedPost
  ) {
    return (
      <View style={{ gap: 16 }}>
        <Empty
          headingLevel={2}
          icon="people-outline"
          title={t("circle.getToKnowThisCircle")}
          text={t("circle.exploreSharedMomentsAndMeetThe")}
          action={onOpenFeed ? t("circle.exploreMoments") : undefined}
          onAction={onOpenFeed}
        />
        <CirclePromptSection home={home} />
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      <CirclePromptSection home={home} />

      {(home.welcomeMessage || showSetupHints) && (
        <View style={[s.card, { padding: 20, gap: 10 }]}>
          <Heading level={2} style={s.eyebrow}>
            {t("circle.aNoteFromYourCircle")}
          </Heading>
          {home.welcomeMessage ? (
            <T style={{ color: C.muted, fontSize: 15, lineHeight: 23 }}>
              {home.welcomeMessage}
            </T>
          ) : (
            <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
              {t("circle.noWelcomeMessageHasBeenSet")}
            </T>
          )}
        </View>
      )}

      {(home.rules.length > 0 || showSetupHints) && (
        <View style={[s.card, { padding: 20, gap: 13 }]}>
          <Heading level={2} style={s.eyebrow}>
            {t("circle.circleGuidelines")}
          </Heading>
          {home.rules.length ? (
            home.rules.map((rule, index) => (
              <View
                key={`${index}:${rule}`}
                style={[s.row, { alignItems: "flex-start", gap: 9 }]}
              >
                <Icon
                  name="checkmark-circle-outline"
                  size={18}
                  color={C.green}
                />
                <T
                  style={{
                    flex: 1,
                    color: C.muted,
                    fontSize: 14,
                    lineHeight: 21,
                  }}
                >
                  {rule}
                </T>
              </View>
            ))
          ) : (
            <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
              {t("circle.thisCircleHasntConfiguredAnyCircle")}
            </T>
          )}
        </View>
      )}

      {(home.pinnedPost || showSetupHints) && (
        <View style={{ gap: 8 }}>
          <View style={[s.row, { gap: 7, paddingHorizontal: 2 }]}>
            <Icon name="pin-outline" color={C.coral} size={17} />
            <Heading level={2} style={s.eyebrow}>
              {t("circle.pinnedMoment")}
            </Heading>
          </View>
          {home.pinnedPost ? (
            <PostCard post={home.pinnedPost} embedded />
          ) : (
            <View style={[s.card, { padding: 20 }]}>
              <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
                {t("circle.noMomentIsPinnedRightNow")}
              </T>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

type CircleHomeEditorProps = {
  scopeKey: string;
  circleId: number;
  /** Undefined only while an already-open editor waits for a trusted response. */
  home?: CircleHome;
  /** Server-confirmed edit authority for the active, fully fresh account scope. */
  canEdit: boolean;
  isAuthorityAvailable: boolean;
  feedItems: Post[];
  hasNextFeedPage: boolean;
  isFetchingNextFeedPage: boolean;
  onLoadMoreFeedItems: () => void;
  onClose: () => void;
};

/**
 * The editor is intentionally mounted only after an explicit Edit Home press and keyed by
 * account/route scope. Initial values therefore never overwrite an active draft on refetch.
 */
export function CircleHomeEditor({
  scopeKey,
  circleId,
  home,
  canEdit,
  isAuthorityAvailable,
  feedItems,
  hasNextFeedPage,
  isFetchingNextFeedPage,
  onLoadMoreFeedItems,
  onClose,
}: CircleHomeEditorProps) {
  const { width, fontScale } = useWindowDimensions();
  const stackFieldCounts = width <= 360 || fontScale >= 1.2;
  const fieldHeaderStyle = {
    flexDirection: stackFieldCounts ? "column" : "row",
    alignItems: stackFieldCounts ? "flex-start" : "center",
    justifyContent: "space-between",
    gap: SPACE[8],
  } as const;
  const { utils, update, pin } = useCircleHomeEditorData();
  const [welcomeMessage, setWelcomeMessage] = useState(
    () => home?.welcomeMessage ?? "",
  );
  const [rulesText, setRulesText] = useState(() =>
    circleHomeRulesToText(home?.rules ?? []),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [isTextSubmitting, setIsTextSubmitting] = useState(false);
  const [isPinSubmitting, setIsPinSubmitting] = useState(false);
  const [desiredPostId, setDesiredPostId] = useState<number | null | undefined>(
    undefined,
  );
  const mounted = useRef(false);
  const mountedScope = useRef(scopeKey);
  const [textSubmitter] = useState(() => createSingleFlightSubmitter());
  const [pinSubmitter] = useState(() => createSingleFlightSubmitter());

  useEffect(() => {
    // Setup must set true because React Strict Mode replays setup/cleanup in development.
    mounted.current = true;
    mountedScope.current = scopeKey;
    return () => {
      mounted.current = false;
    };
  }, [scopeKey]);

  const isMountedForScope = useCallback(
    () =>
      mounted.current &&
      isCurrentCircleHomeScope(mountedScope.current, scopeKey),
    [scopeKey],
  );

  const draft = { welcomeMessage, rulesText };
  const validationError = validateCircleHomeDraft(draft);
  const editorError = validationError ?? saveError;
  const ruleMetrics = getCircleHomeRuleMetrics(rulesText);
  const isSavingText = update.isPending || isTextSubmitting;
  const isSavingPin = pin.isPending || isPinSubmitting;

  const refreshCircleHome = useCallback(() => {
    void utils.circleHome.get.invalidate({ circleId });
    void utils.social.feedPage.invalidate({
      filter: "for-you",
      circleId,
      limit: 20,
    });
  }, [circleId, utils]);

  const saveText = useCallback(() => {
    const error = validateCircleHomeDraft({ welcomeMessage, rulesText });
    if (error || !canEdit || !home) {
      setSaveError(
        error ?? t("circle.homeEditingIsUnavailableWhilePermissions"),
      );
      return;
    }

    void textSubmitter.run(async () => {
      setIsTextSubmitting(true);
      setSaveError(null);
      setSaveMessage(null);
      try {
        await update.mutateAsync({
          circleId,
          viewerScope: home.viewerId,
          ...serializeCircleHomeDraft({ welcomeMessage, rulesText }),
        });
      } catch (caught) {
        if (isMountedForScope())
          setSaveError(getReadableCircleHomeError(caught));
        return;
      } finally {
        if (isMountedForScope()) setIsTextSubmitting(false);
      }

      if (!isMountedForScope()) return;
      setSaveMessage(t("circle.homeDetailsSaved"));
      refreshCircleHome();
    });
  }, [
    canEdit,
    circleId,
    home,
    isMountedForScope,
    refreshCircleHome,
    rulesText,
    textSubmitter,
    update,
    welcomeMessage,
  ]);

  const changePinnedPost = useCallback(
    (postId: number | null) => {
      if (!canEdit || !home) {
        setPinError(t("circle.pinnedPostChangesAreUnavailableWhile"));
        return;
      }

      void pinSubmitter.run(async () => {
        let didPinChange = false;
        setIsPinSubmitting(true);
        setDesiredPostId(postId);
        setPinError(null);
        try {
          await pin.mutateAsync({
            circleId,
            viewerScope: home.viewerId,
            postId,
          });
          didPinChange = true;
        } catch (caught) {
          if (isMountedForScope())
            setPinError(getReadableCircleHomeError(caught));
          return;
        } finally {
          if (isMountedForScope()) {
            setIsPinSubmitting(false);
            if (didPinChange) setDesiredPostId(undefined);
          }
        }

        if (isMountedForScope()) refreshCircleHome();
      });
    },
    [
      canEdit,
      circleId,
      home,
      isMountedForScope,
      pin,
      pinSubmitter,
      refreshCircleHome,
    ],
  );

  const uniqueFeedItems = useMemo(
    () =>
      feedItems.filter(
        (post, index, items) =>
          post.id !== home?.pinnedPost?.id &&
          items.findIndex((item) => item.id === post.id) === index,
      ),
    [feedItems, home?.pinnedPost?.id],
  );
  const pinActionTitle = home?.pinnedPost
    ? t("circle.replacePinnedPost")
    : t("circle.pinThisPost");

  // A fresh, explicit server refusal is final; the parent’s render gate unmounts this editor.
  if (isAuthorityAvailable && home && !home.canManage) return null;

  return (
    <View style={[s.card, { padding: SPACE[16], gap: SPACE[16] }]}>
      <View style={{ gap: SPACE[4] }}>
        <T variant="cardTitle">{t("circle.editCircleHome")}</T>
        <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
          {t("circle.theseDetailsAppearToPeopleWho")}
        </T>
      </View>

      <View style={{ gap: SPACE[8] }}>
        <View testID="circle-welcome-label-count" style={fieldHeaderStyle}>
          <T variant="eyebrow" style={{ color: C.muted }}>
            {t("circle.welcomeMessage")}
          </T>
          <T variant="meta" style={{ color: C.muted }}>
            {circleHomeTextLength(welcomeMessage)}/
            {formatNumber(CIRCLE_HOME_WELCOME_MAX)}
          </T>
        </View>
        <TextInput
          accessibilityLabel={t("circle.welcomeMessage2")}
          editable={canEdit && !isSavingText}
          multiline
          maxLength={CIRCLE_HOME_WELCOME_MAX * 2}
          onChangeText={(value) => {
            setWelcomeMessage(
              boundCircleHomeText(value, CIRCLE_HOME_WELCOME_MAX),
            );
            setSaveError(null);
            setSaveMessage(null);
          }}
          placeholder={t("circle.writeAWelcomeForYourCircle")}
          placeholderTextColor={C.secondary}
          textAlignVertical="top"
          value={welcomeMessage}
          style={editorStyles.input}
        />
      </View>

      <View style={{ gap: SPACE[8] }}>
        <View testID="circle-rules-label-count" style={fieldHeaderStyle}>
          <T variant="eyebrow" style={{ color: C.muted }}>
            {t("circle.rulesOnePerLine")}
          </T>
          <T
            variant="meta"
            style={{
              color: C.muted,
              textAlign: stackFieldCounts ? "left" : "right",
            }}
          >
            {t("circle.rules", {
              ruleCount: ruleMetrics.ruleCount,
              CIRCLE_HOME_RULES_MAX,
              longestRuleLength: ruleMetrics.longestRuleLength,
              CIRCLE_HOME_RULE_MAX,
            })}
          </T>
        </View>
        <TextInput
          accessibilityLabel={t("circle.circleRulesOnePerLine")}
          editable={canEdit && !isSavingText}
          multiline
          maxLength={CIRCLE_HOME_RULES_TEXT_MAX * 2}
          onChangeText={(value) => {
            setRulesText(boundCircleHomeRulesText(value));
            setSaveError(null);
            setSaveMessage(null);
          }}
          placeholder={t("circle.beKindAndMakeRoomFor")}
          placeholderTextColor={C.secondary}
          textAlignVertical="top"
          value={rulesText}
          style={editorStyles.input}
        />
      </View>

      {editorError && (
        <StatusMessage
          message={editorError}
          tone="error"
          style={editorStyles.error}
        />
      )}
      {saveMessage && (
        <StatusMessage
          message={saveMessage}
          tone="success"
          style={editorStyles.success}
        />
      )}

      <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
        <Button
          title={
            isSavingText ? t("circle.savingHome") : t("circle.saveHomeDetails")
          }
          loading={isSavingText}
          disabled={!canEdit || !!validationError}
          onPress={saveText}
          style={{ flexGrow: 1, flexBasis: 170 }}
        />
        <Button
          title={t("common.cancel")}
          secondary
          disabled={isSavingText}
          onPress={onClose}
          style={{ flexGrow: 1, flexBasis: 108 }}
        />
      </View>
      {saveError && !isSavingText && canEdit && (
        <Button
          title={t("circle.retrySavingHome")}
          secondary
          onPress={saveText}
          style={{ alignSelf: "flex-start" }}
        />
      )}

      <View style={[s.divider, { marginVertical: 2 }]} />
      {!isAuthorityAvailable || !home ? (
        <View style={[s.card, { padding: 14 }]}>
          <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
            {t("circle.wereRefreshingHomePermissionsYourWelcome")}
          </T>
        </View>
      ) : (
        <>
          <View style={{ gap: 5 }}>
            <T style={{ fontSize: 17, fontWeight: "700" }}>
              {t("circle.pinnedPost")}
            </T>
            <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
              {t("circle.pinOneExistingMomentChoosingA")}
            </T>
          </View>

          {home.pinnedPost ? (
            <View style={{ gap: 8 }}>
              <Heading level={2} style={s.eyebrow}>
                {t("circle.currentlyPinned")}
              </Heading>
              <PostCard post={home.pinnedPost} embedded />
              <Button
                title={
                  desiredPostId === null && isSavingPin
                    ? t("circle.unpinning")
                    : t("circle.unpinThisPost")
                }
                secondary
                loading={desiredPostId === null && isSavingPin}
                disabled={!canEdit || isSavingPin}
                onPress={() => changePinnedPost(null)}
              />
            </View>
          ) : (
            <View style={[s.card, { padding: 14 }]}>
              <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
                {t("circle.nothingIsPinnedYetChooseAn")}
              </T>
            </View>
          )}

          <View style={{ gap: 10 }}>
            <T style={s.eyebrow}>
              {home.pinnedPost
                ? t("circle.chooseAReplacement")
                : t("circle.chooseAPostToPin")}
            </T>
            {uniqueFeedItems.length ? (
              uniqueFeedItems.map((post) => (
                <View key={post.id} style={{ gap: 7 }}>
                  <PostCard post={post} embedded />
                  <Button
                    title={
                      desiredPostId === post.id && isSavingPin
                        ? t("circle.updatingPinnedPost")
                        : pinActionTitle
                    }
                    secondary
                    loading={desiredPostId === post.id && isSavingPin}
                    disabled={!canEdit || isSavingPin}
                    onPress={() => changePinnedPost(post.id)}
                  />
                </View>
              ))
            ) : (
              <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
                {t("circle.noLoadedCirclePostsAreAvailable")}
              </T>
            )}
            {hasNextFeedPage && (
              <Button
                title={t("circle.showMoreCirclePosts")}
                secondary
                loading={isFetchingNextFeedPage}
                disabled={!canEdit || isSavingPin}
                onPress={onLoadMoreFeedItems}
                style={{ alignSelf: "flex-start" }}
              />
            )}
          </View>

          {pinError && (
            <View style={{ gap: 9 }}>
              <StatusMessage
                message={pinError}
                tone="error"
                style={editorStyles.error}
              />
              <Button
                title={t("circle.retryPinnedPostChange")}
                secondary
                disabled={
                  !canEdit || desiredPostId === undefined || isSavingPin
                }
                onPress={() =>
                  desiredPostId === undefined
                    ? undefined
                    : changePinnedPost(desiredPostId)
                }
                style={{ alignSelf: "flex-start" }}
              />
            </View>
          )}
        </>
      )}
    </View>
  );
}

const editorStyles = {
  input: {
    backgroundColor: C.bg,
    borderColor: C.controlBorder,
    borderRadius: 12,
    borderWidth: 1,
    color: C.ink,
    ...TYPE.body,
    minHeight: 116,
    padding: SPACE[16],
  },
  error: { fontSize: 13, lineHeight: 20 },
  success: { fontSize: 13, lineHeight: 20 },
} as const;

function CirclePromptSection({ home }: { home: CircleHome }) {
  const { utils, prompt, responseFeed, setPrompt } = useCirclePromptSectionData(
    { home },
  );
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncedBody, setSyncedBody] = useState<string | null>(null);
  const [syncedEditing, setSyncedEditing] = useState(true);
  const [responsesOpen, setResponsesOpen] = useState(false);
  const [openPostId, setOpenPostId] = useState<number | null>(null);
  const promptCurrent =
    home.viewerId !== null &&
    prompt.isFetchedAfterMount &&
    !prompt.isError &&
    prompt.data?.circleId === home.circleId;
  const feedCurrent =
    home.viewerId !== null &&
    responseFeed.isFetchedAfterMount &&
    !responseFeed.isError &&
    !responseFeed.isFetchNextPageError &&
    !responseFeed.isRefetchError;
  const readsCurrent = promptCurrent && feedCurrent;
  const body = readsCurrent ? (prompt.data?.body ?? "") : "";
  const posts = readsCurrent ? (prompt.data?.posts ?? []) : [];
  const moments = d4PromptMoments(
    home.circleId,
    posts,
    readsCurrent
      ? (responseFeed.data?.pages.flatMap((page) => page.items) ?? [])
      : [],
  );
  const previewMoments = moments.slice(0, D4_RESPONSE_PREVIEW_COUNT);
  const openMoment = moments.find((post) => post.id === openPostId);
  const refreshing = prompt.isFetching || responseFeed.isFetching;
  const readError =
    prompt.isError ||
    responseFeed.isError ||
    responseFeed.isFetchNextPageError ||
    responseFeed.isRefetchError;
  const retryReads = () => {
    void prompt.refetch();
    void responseFeed.refetch();
  };

  // Render-phase sync of the server prompt body into the editor draft while
  // the section is not being edited; replaces a setState-in-effect.
  if (syncedBody !== body || syncedEditing !== editing) {
    setSyncedBody(body);
    setSyncedEditing(editing);
    if (!editing) setDraft(body);
  }

  if (home.viewerId === null) return null;
  if (readError) {
    return (
      <View style={[s.card, { padding: 20, gap: 12 }]}>
        <StatusMessage message={d4Copy("responsesError")} tone="error" />
        <Button
          title={d4Copy("responsesRetry")}
          secondary
          loading={refreshing}
          onPress={retryReads}
        />
      </View>
    );
  }
  if (!readsCurrent)
    return (
      <View style={{ gap: 8 }}>
        <Loading />
        <T>{d4Copy("responsesLoading")}</T>
      </View>
    );

  if (!body && !home.canManage && !prompt.isLoading && !prompt.isError) {
    return null;
  }

  const save = (nextBody: string) => {
    if (refreshing || !home.canManage || setPrompt.isPending) return;
    setError(null);
    setPrompt.mutate(
      { circleId: home.circleId, viewerScope: home.viewerId, body: nextBody },
      {
        onSuccess: async () => {
          setEditing(false);
          await utils.circleHome.prompt.invalidate({ circleId: home.circleId });
        },
        onError: () => {
          setError(t("circle.theCirclePromptCouldNotBe"));
        },
      },
    );
  };

  return (
    <View style={[s.card, { padding: 20, gap: 12 }]}>
      <T style={s.eyebrow}>{t("circle.thisWeeksPrompt")}</T>
      {body ? (
        <T style={{ color: C.ink, fontSize: 16, lineHeight: 23 }}>{body}</T>
      ) : (
        <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
          {home.canManage
            ? t("circle.setOnePromptNewPostsIn")
            : t("circle.noPromptIsActiveRightNow")}
        </T>
      )}
      {posts.length > 0 && (
        <View style={{ gap: 8 }}>
          {previewMoments.map((post) => (
            <View key={post.id} testID="d4-prompt-excerpt" style={{ gap: 4 }}>
              <T variant="bodyStrong">
                {post.author.name} · @{post.author.handle}
              </T>
              <T
                numberOfLines={D4_RESPONSE_PREVIEW_LINES}
                ellipsizeMode="tail"
                style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}
              >
                {post.text.trim() ||
                  d4Copy(
                    post.mediaType === "photo"
                      ? "responsePhoto"
                      : post.mediaType === "video"
                        ? "responseVideo"
                        : "responseText",
                    { id: post.id },
                  )}
              </T>
              <Button
                title={d4Copy("openMoment")}
                accessibilityLabel={d4Copy("openResponse", {
                  id: post.id,
                  name: post.author.name,
                  handle: post.author.handle,
                })}
                secondary
                onPress={() => {
                  setOpenPostId(post.id);
                  setResponsesOpen(false);
                }}
              />
            </View>
          ))}
          <Button
            title={d4Copy(responsesOpen ? "closeResponses" : "viewResponses")}
            expanded={responsesOpen}
            secondary
            onPress={() => {
              setResponsesOpen((value) => !value);
              setOpenPostId(null);
            }}
          />
          {openMoment && (
            <View testID="d4-open-moment" style={{ gap: 8 }}>
              <Button
                title={d4Copy("closeMoment")}
                secondary
                onPress={() => setOpenPostId(null)}
              />
              <PostCard
                key={openMoment.id}
                post={openMoment}
                embedded
                actionsAvailable={!refreshing}
              />
            </View>
          )}
          {responsesOpen && (
            <View testID="d4-full-responses" style={{ gap: 8 }}>
              {moments.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  embedded
                  actionsAvailable={!refreshing}
                />
              ))}
              {posts
                .filter(
                  (response) =>
                    !moments.some((post) => post.id === response.id),
                )
                .map((response) => (
                  <T key={response.id}>
                    {d4Copy("responseUnavailable", { id: response.id })}
                  </T>
                ))}
            </View>
          )}
          {moments.length < posts.length && responseFeed.hasNextPage && (
            <Button
              title={d4Copy("loadResponseMoments")}
              secondary
              loading={responseFeed.isFetchingNextPage}
              disabled={refreshing}
              onPress={() => {
                if (!responseFeed.isFetching)
                  void responseFeed.fetchNextPage({ cancelRefetch: false });
              }}
            />
          )}
        </View>
      )}
      {home.canManage &&
        (editing ? (
          <View style={{ gap: 10 }}>
            <TextInput
              accessibilityLabel={t("circle.circlePrompt")}
              maxLength={CIRCLE_PROMPT_MAX}
              multiline
              onChangeText={setDraft}
              placeholder={t("circle.askTheCircleSomething")}
              value={draft}
              style={{
                color: C.ink,
                fontSize: 15,
                lineHeight: 22,
                minHeight: 72,
              }}
            />
            {error && <StatusMessage message={error} tone="error" />}
            <View style={[s.row, { gap: 8 }]}>
              <Button
                title={t("circle.savePrompt")}
                loading={setPrompt.isPending}
                disabled={refreshing}
                onPress={() => save(draft)}
              />
              <Button
                title={t("common.cancel")}
                secondary
                onPress={() => {
                  setEditing(false);
                  setDraft(body);
                  setError(null);
                }}
              />
            </View>
          </View>
        ) : (
          <View style={[s.row, { gap: 8 }]}>
            <Button
              title={body ? t("circle.changePrompt") : t("circle.setPrompt")}
              secondary
              disabled={refreshing}
              onPress={() => setEditing(true)}
            />
            {body ? (
              <Button
                title={t("circle.clearPrompt")}
                secondary
                loading={setPrompt.isPending}
                disabled={refreshing}
                onPress={() => save("")}
              />
            ) : null}
          </View>
        ))}
    </View>
  );
}
