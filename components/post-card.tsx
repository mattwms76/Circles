import { controlAccessibilityProps } from "../lib/control-accessibility";
import {
  Image,
  MediaPlaceholder,
  useMediaSource,
} from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVideoPlayer, VideoView } from "expo-video";
import { trpc } from "@/lib/trpc";
import type { Post } from "@/shared/social";
import {
  batch1OperationIdentityMatches,
  createBatch1OperationGuard,
  type Batch1OperationScope,
} from "../lib/batch1-mutation-feedback";
import {
  createRemediation11CommentOperationInstance,
  isRemediation11CommentAuthorityDenial,
} from "../lib/remediation11-comment-authority";
import { useCircles } from "@/hooks/circles-context";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import { compactPostActionCount } from "../lib/d28-021-post-card-action-rail";
import {
  invalidateModerationViews,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";
import { UserAvatar } from "./user-avatar";
import {
  Heading,
  ago,
  Button,
  C,
  Empty,
  Icon,
  IconButton,
  Loading,
  s,
  T,
} from "./circles-ui";
import { SPACE, TYPE } from "../lib/ui-scales";
import type { TextStyle } from "react-native";
import { ContentActions } from "@/components/report-controls";

// Web min-content sizing must allow unbroken identities to wrap; native Text wraps naturally.
const identityTextStyle: TextStyle = {
  minWidth: 0,
  maxWidth: "100%",
  ...(Platform.OS === "web" ? ({ overflowWrap: "anywhere" } as TextStyle) : {}),
};

function PostVideo({
  uri,
  accessibilityLabel,
}: {
  uri: string;
  accessibilityLabel: string;
}) {
  const [retryAttempt, setRetryAttempt] = useState(0);
  return (
    <PostVideoSource
      key={`${uri}:${retryAttempt}`}
      uri={uri}
      accessibilityLabel={accessibilityLabel}
      onRetry={
        retryAttempt === 0
          ? () => setRetryAttempt((attempt) => attempt + 1)
          : undefined
      }
    />
  );
}

function PostVideoSource({
  uri,
  accessibilityLabel,
  onRetry,
}: {
  uri: string;
  accessibilityLabel: string;
  onRetry?: () => void;
}) {
  const source = useMediaSource(uri);
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
  });
  const [failed, setFailed] = useState(() => player.status === "error");

  useEffect(() => {
    const subscription = player.addListener("statusChange", ({ status }) => {
      if (status === "error") setFailed(true);
    });
    return () => subscription.remove();
  }, [player]);

  if (source === null) {
    return (
      <MediaPlaceholder
        label={`${accessibilityLabel} loading`}
        style={{ width: "100%", aspectRatio: 1.38 }}
      />
    );
  }

  if (failed) {
    return (
      <MediaPlaceholder
        label="Video unavailable"
        style={{ width: "100%", aspectRatio: 1.38 }}
        retryLabel="Retry video"
        onRetry={onRetry}
      >
        <StatusMessage
          message="Video unavailable."
          tone="error"
          style={{ fontSize: 14, fontWeight: "700", textAlign: "center" }}
        />
      </MediaPlaceholder>
    );
  }

  return (
    <VideoView
      player={player}
      style={{ width: "100%", aspectRatio: 1.38 }}
      nativeControls
      contentFit="cover"
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    />
  );
}

type ScopedInteractionOptimism = {
  scope: string;
  source: Post;
  value: boolean;
};

type ActivePostSource = {
  scope: string;
  post: Post;
};

export function PostCard({
  post,
  /** Defaults to preserve action availability for all existing non-Activity callers. */
  actionsAvailable: parentActionsAvailable = true,
  /**
   * Set when the card sits inside another padded section (moderation case,
   * circle home editor/pinned slot, update detail). The parent then owns the
   * outer spacing, so the feed's 20px bottom margin is dropped (DS-16).
   */
  embedded = false,
}: {
  post: Post;
  actionsAvailable?: boolean;
  embedded?: boolean;
}) {
  const router = useRouter();
  const { user, requireAuth, notify } = useCircles();
  const insets = useSafeAreaInsets();
  const utils = trpc.useUtils();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [pendingComment, setPendingComment] = useState<{
    scope: Batch1OperationScope;
    token: symbol;
  } | null>(null);
  const [likeOptimism, setLikeOptimism] =
    useState<ScopedInteractionOptimism | null>(null);
  const [saveOptimism, setSaveOptimism] =
    useState<ScopedInteractionOptimism | null>(null);
  const sourceScope = `${user?.id ?? "guest"}:${post.id}`;
  const [commentSubmitter] = useState(() => createBatch1OperationGuard());
  const [commentOperationInstance] = useState(() =>
    createRemediation11CommentOperationInstance(),
  );
  const commentOperationScopeRef = useRef<Batch1OperationScope | null>(null);
  const [commentResource, setCommentResource] = useState(() => ({
    sourceScope,
    identity: commentOperationInstance.createIdentity(
      user?.id ?? null,
      `post:${post.id}`,
    ),
  }));
  const commentIdentity = commentResource.identity;
  const isCommentSubmitting =
    pendingComment !== null &&
    batch1OperationIdentityMatches(pendingComment.scope, commentIdentity);
  if (commentResource.sourceScope !== sourceScope) {
    setCommentResource({
      sourceScope,
      identity: commentOperationInstance.createIdentity(
        user?.id ?? null,
        `post:${post.id}`,
      ),
    });
    setCommentsOpen(false);
    setMenu(false);
    setCommentText("");
  }

  const comments = trpc.social.commentsPage.useInfiniteQuery(
    { postId: post.id, limit: 20 },
    {
      enabled: commentsOpen && parentActionsAvailable,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const [commentAuthority, setCommentAuthority] = useState<{
    scope: string;
    denial: unknown;
  }>({ scope: sourceScope, denial: null });
  const queryDeniesComments =
    (comments.isError ||
      comments.isRefetchError ||
      comments.isFetchNextPageError) &&
    isRemediation11CommentAuthorityDenial(comments.error);
  // A guarded same-component transition latches denial before any retained
  // transcript can render. Clearing an error or changing a DTO is not recovery.
  if (
    commentAuthority.scope !== sourceScope ||
    (queryDeniesComments && commentAuthority.denial !== comments.error)
  ) {
    setCommentAuthority({
      scope: sourceScope,
      denial: queryDeniesComments ? comments.error : null,
    });
  }
  const commentsAuthorityLost =
    queryDeniesComments ||
    (commentAuthority.scope === sourceScope &&
      commentAuthority.denial !== null);
  const actionsAvailable = parentActionsAvailable && !commentsAuthorityLost;
  const [accessRecheckGuard] = useState(() => createBatch1OperationGuard());
  const [accessRecheckScope, setAccessRecheckScope] =
    useState<Batch1OperationScope | null>(null);
  const checkingCommentAccess =
    accessRecheckScope !== null &&
    batch1OperationIdentityMatches(accessRecheckScope, commentIdentity);
  const recheckCommentAccess = () => {
    const scope = commentOperationScopeRef.current;
    const deniedAuthority = commentAuthority;
    if (!parentActionsAvailable || !scope) return;
    void accessRecheckGuard.run(scope, async () => {
      if (!commentOperationInstance.isCurrent(scope)) return;
      setAccessRecheckScope(scope);
      try {
        // This is a new server read, not admission from retained cache data.
        const result = await comments.refetch();
        if (!commentOperationInstance.isCurrent(scope)) return;
        if (result.isSuccess && !result.error && result.data) {
          setCommentAuthority((current) =>
            current === deniedAuthority
              ? { scope: sourceScope, denial: null }
              : current,
          );
        }
      } catch {
        // A transient failure cannot release the definitive-denial latch.
      } finally {
        if (commentOperationInstance.isCurrent(scope)) {
          setAccessRecheckScope((current) =>
            current === scope ? null : current,
          );
        }
      }
    });
  };
  const mediaAccessibilityLabel = `${post.mediaType === "video" ? "Video" : "Photo"} shared by ${post.author.name}`;
  const currentSourceScope = useRef<ActivePostSource | null>(null);
  const [previousActionsAvailable, setPreviousActionsAvailable] =
    useState(actionsAvailable);

  // A retained Activity target remains readable while its exact authorization
  // refreshes, but it cannot start a resource action. Closing target-bound
  // sheets keeps drafts in state without allowing a stale modal to submit.
  if (previousActionsAvailable !== actionsAvailable) {
    setPreviousActionsAvailable(actionsAvailable);
    if (!actionsAvailable) {
      setCommentsOpen(false);
      setMenu(false);
    }
  }

  // Stable mounted actor/post activation: a display DTO refresh does not retire
  // a pending comment, but replacement, unmount and Strict Mode cleanup do.
  useEffect(() => {
    const scope = commentOperationInstance.activate(commentIdentity);
    commentOperationScopeRef.current = scope;
    return () => {
      commentOperationInstance.deactivate(scope);
      if (commentOperationScopeRef.current === scope) {
        commentOperationScopeRef.current = null;
      }
    };
  }, [commentIdentity, commentOperationInstance]);

  // Setup/cleanup keeps late completion checks current across source changes and Strict Mode.
  useEffect(() => {
    const activeSource = { scope: sourceScope, post };
    currentSourceScope.current = activeSource;
    return () => {
      if (currentSourceScope.current === activeSource) {
        currentSourceScope.current = null;
      }
    };
  }, [post, sourceScope]);

  const isCurrentSource = useCallback(
    (operationScope: string, operationPost: Post) => {
      const activeSource = currentSourceScope.current;
      return (
        activeSource?.scope === operationScope &&
        activeSource.post === operationPost
      );
    },
    [],
  );

  // A new DTO, account, or post identity structurally displaces obsolete interaction state.
  const liked =
    likeOptimism?.source === post && likeOptimism.scope === sourceScope
      ? likeOptimism.value
      : post.liked;
  const saved =
    saveOptimism?.source === post && saveOptimism.scope === sourceScope
      ? saveOptimism.value
      : post.saved;
  const likeCount = post.likes + (liked !== post.liked ? (liked ? 1 : -1) : 0);
  const compactLikeCount = compactPostActionCount(likeCount);
  const compactCommentCount = compactPostActionCount(post.comments);
  const like = trpc.social.likePost.useMutation();
  const save = trpc.social.savePost.useMutation();
  const toggleLike = useCallback(() => {
    if (!actionsAvailable) return;
    requireAuth(() => {
      const operationScope = sourceScope;
      const operationPost = post;
      const nextLiked = !liked;
      setLikeOptimism({
        scope: operationScope,
        source: operationPost,
        value: nextLiked,
      });
      like.mutate(
        { postId: post.id, liked: nextLiked },
        {
          onSuccess: (result) => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setLikeOptimism({
              scope: operationScope,
              source: operationPost,
              value: result.liked,
            });
            void invalidatePostFeeds(utils);
          },
          onError: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setLikeOptimism(null);
            notify(
              nextLiked
                ? "We couldn’t like this post. Try again."
                : "We couldn’t remove your reaction. Try again.",
              "error",
            );
          },
        },
      );
    });
  }, [
    actionsAvailable,
    isCurrentSource,
    like,
    liked,
    notify,
    post,
    requireAuth,
    sourceScope,
    utils,
  ]);
  const toggleSave = useCallback(() => {
    if (!actionsAvailable) return;
    requireAuth(() => {
      const operationScope = sourceScope;
      const operationPost = post;
      const nextSaved = !saved;
      setSaveOptimism({
        scope: operationScope,
        source: operationPost,
        value: nextSaved,
      });
      save.mutate(
        { postId: post.id, saved: nextSaved },
        {
          onSuccess: (result) => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setSaveOptimism({
              scope: operationScope,
              source: operationPost,
              value: result.saved,
            });
            notify(
              result.saved
                ? "Saved to your collection."
                : "Removed from saved posts.",
              "success",
            );
            void invalidatePostFeeds(utils);
          },
          onError: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setSaveOptimism(null);
            notify("We couldn’t update your saved posts. Try again.", "error");
          },
        },
      );
    });
  }, [
    actionsAvailable,
    isCurrentSource,
    notify,
    post,
    requireAuth,
    save,
    saved,
    sourceScope,
    utils,
  ]);
  const commentItems = commentsAuthorityLost
    ? []
    : (comments.data?.pages.flatMap((page) => page.items) ?? []);
  const commentsDisplayState = resolveFnd001QueryDisplayState({
    isLoading: !commentsAuthorityLost && comments.isLoading,
    // A continuation failure must retain the comments already loaded instead of replacing them
    // with a full-sheet error. The explicit continuation control below offers the retry.
    isError:
      commentsAuthorityLost || (comments.isError && commentItems.length === 0),
    hasContent: commentItems.length > 0 || !!comments.hasNextPage,
  });
  const addComment = trpc.social.comment.useMutation();
  const submitComment = useCallback(() => {
    const text = commentText.trim();
    if (!actionsAvailable || !text) {
      return;
    }

    const scope = commentOperationScopeRef.current;
    const postId = post.id;
    requireAuth(() => {
      if (!scope || !commentOperationInstance.isCurrent(scope)) return;
      void commentSubmitter.run(scope, async () => {
        const operation = { scope, token: Symbol("comment") };
        setPendingComment(operation);
        try {
          await addComment.mutateAsync({ postId, text });
          if (!commentOperationInstance.isCurrent(scope)) return;
          setCommentText("");
          void comments.refetch();
          void invalidatePostFeeds(utils);
        } catch (error) {
          if (!commentOperationInstance.isCurrent(scope)) return;
          if (isRemediation11CommentAuthorityDenial(error)) {
            setCommentAuthority({ scope: sourceScope, denial: error });
          }
          notify("We couldn’t add your comment. Try again.", "error");
        } finally {
          if (commentOperationInstance.isCurrent(scope)) {
            setPendingComment((current) =>
              current?.token === operation.token ? null : current,
            );
          }
        }
      });
    });
  }, [
    addComment,
    actionsAvailable,
    commentOperationInstance,
    commentSubmitter,
    commentText,
    comments,
    notify,
    post.id,
    requireAuth,
    sourceScope,
    utils,
  ]);
  const report = trpc.social.report.useMutation();
  const submitReport = useCallback(() => {
    if (!actionsAvailable) return;
    const operationScope = sourceScope;
    const operationPost = post;
    requireAuth(() => {
      report.mutate(
        {
          postId: operationPost.id,
          reason: "Inappropriate or harmful content",
        },
        {
          onSuccess: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setMenu(false);
            void invalidateModerationViews(utils);
            notify(
              "Report received. Thank you for looking out for your circle.",
              "success",
            );
          },
          onError: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            notify("We couldn’t send your report. Try again.", "error");
          },
        },
      );
    });
  }, [
    actionsAvailable,
    isCurrentSource,
    notify,
    post,
    report,
    requireAuth,
    sourceScope,
    utils,
  ]);
  const remove = trpc.social.deletePost.useMutation();
  const menuBusy = report.isPending || remove.isPending;
  const actionBusy = !actionsAvailable;
  const removePost = useCallback(() => {
    if (!actionsAvailable) return;
    const operationScope = sourceScope;
    const operationPost = post;
    requireAuth(() => {
      remove.mutate(
        { postId: operationPost.id },
        {
          onSuccess: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setMenu(false);
            void invalidatePostFeeds(utils);
            void invalidateModerationViews(utils);
            notify("Post removed.", "success");
          },
          onError: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            notify("We couldn’t remove this post. Try again.", "error");
          },
        },
      );
    });
  }, [
    actionsAvailable,
    isCurrentSource,
    notify,
    post,
    remove,
    requireAuth,
    sourceScope,
    utils,
  ]);
  return (
    <View
      style={[
        s.card,
        { marginBottom: embedded ? 0 : SPACE[20], overflow: "hidden" },
      ]}
    >
      <View
        testID="post-card-author-header"
        style={[
          s.between,
          { padding: SPACE[16], gap: SPACE[10], alignItems: "flex-start" },
        ]}
      >
        <Pressable
          disabled={actionBusy}
          onPress={() => {
            if (actionsAvailable) router.push(`/person/${post.author.id}`);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Open ${post.author.name}'s profile`}
          {...controlAccessibilityProps({
            disabled: actionBusy,
            busy: actionBusy,
          })}
          style={[
            s.row,
            {
              gap: SPACE[10],
              flex: 1,
              minWidth: 0,
              maxWidth: "100%",
              minHeight: 44,
              alignItems: "flex-start",
            },
            actionBusy && { opacity: 0.55 },
          ]}
        >
          <UserAvatar
            uri={post.author.avatar}
            name={post.author.name}
            size={37}
            userId={post.author.id}
          />
          <View style={{ flex: 1, minWidth: 0, maxWidth: "100%" }}>
            <T
              testID="post-card-author-name"
              variant="bodyStrong"
              style={identityTextStyle}
            >
              {post.author.name}
            </T>
            <View style={[s.row, { gap: SPACE[6], flexWrap: "wrap" }]}>
              <Icon name="checkmark-circle" color={C.green} size={12} />
              <T variant="meta" style={{ color: C.secondary }}>
                {ago(post.createdAt)}
              </T>
            </View>
            <T
              variant="meta"
              style={[identityTextStyle, { color: C.secondary }]}
            >
              @{post.author.handle}
            </T>
          </View>
        </Pressable>
        <IconButton
          icon="ellipsis-horizontal"
          size={20}
          onPress={() => {
            if (actionsAvailable) setMenu(true);
          }}
          label="Moment options"
          style={{ alignSelf: "flex-start", flexShrink: 0 }}
          disabled={actionBusy}
          loading={actionBusy}
        />
      </View>
      {post.circleName && (
        <Pressable
          disabled={actionBusy}
          onPress={() => {
            if (actionsAvailable) router.push(`/circle/${post.circleId}`);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Open ${post.circleName} circle`}
          {...controlAccessibilityProps({
            disabled: actionBusy,
            busy: actionBusy,
          })}
          style={[
            {
              alignSelf: "flex-start",
              maxWidth: "90%",
              minWidth: 0,
              flexShrink: 1,
              marginHorizontal: 15,
              marginBottom: 13,
              paddingHorizontal: 10,
              paddingVertical: 4,
              minHeight: 44,
              borderRadius: 7,
              backgroundColor: C.sage,
              flexDirection: "row",
              gap: 5,
              alignItems: "center",
            },
            actionBusy && { opacity: 0.55 },
          ]}
        >
          <Icon name="ellipse-outline" size={11} color={C.green} />
          <T
            numberOfLines={2}
            ellipsizeMode="tail"
            style={{
              color: C.secondary,
              flexShrink: 1,
              fontSize: 12,
              lineHeight: 17,
              fontWeight: "600",
            }}
          >
            {post.circleName}
          </T>
        </Pressable>
      )}
      {post.media &&
        (post.mediaType === "video" ? (
          <PostVideo
            uri={post.media}
            accessibilityLabel={mediaAccessibilityLabel}
          />
        ) : (
          <Image
            source={{ uri: post.media }}
            style={{ width: "100%", aspectRatio: 1.38 }}
            contentFit="cover"
            transition={180}
            accessible
            accessibilityRole="image"
            accessibilityLabel={mediaAccessibilityLabel}
            unavailableLabel="Photo unavailable"
            retryLabel="Retry photo"
            unavailableContent={
              <StatusMessage
                message="Photo unavailable."
                tone="error"
                style={{ fontSize: 14, fontWeight: "700", textAlign: "center" }}
              />
            }
          />
        ))}
      <View
        style={{
          paddingHorizontal: 15,
          paddingTop: 10,
          paddingBottom: 15,
          gap: 9,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Pressable
            disabled={actionBusy || like.isPending}
            onPress={toggleLike}
            accessibilityRole="button"
            accessibilityLabel={liked ? "Unlike moment" : "Like moment"}
            accessibilityValue={{ text: `${likeCount} likes` }}
            {...controlAccessibilityProps({
              disabled: actionBusy || like.isPending,
              busy: actionBusy || like.isPending,
              selected: liked,
            })}
            style={[
              s.row,
              {
                gap: 5,
                paddingVertical: 5,
                minWidth: 44,
                minHeight: 44,
                opacity: actionBusy || like.isPending ? 0.55 : 1,
              },
            ]}
          >
            <Icon
              name={liked ? "heart" : "heart-outline"}
              size={23}
              color={liked ? C.coral : C.ink}
            />
            <T style={{ fontSize: 12, fontWeight: "600" }}>
              {compactLikeCount}
            </T>
          </Pressable>
          <Pressable
            disabled={actionBusy}
            onPress={() => {
              if (actionsAvailable) setCommentsOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Open ${post.comments} comments`}
            accessibilityValue={{ text: `${post.comments} comments` }}
            {...controlAccessibilityProps({
              disabled: actionBusy,
              busy: actionBusy,
              selected: commentsOpen,
            })}
            style={[
              s.row,
              {
                gap: 5,
                paddingVertical: 5,
                minWidth: 44,
                minHeight: 44,
                opacity: actionBusy ? 0.55 : 1,
              },
            ]}
          >
            <Icon name="chatbubble-outline" size={21} />
            <T style={{ fontSize: 12 }}>{compactCommentCount}</T>
          </Pressable>
          <IconButton
            icon="paper-plane-outline"
            size={20}
            onPress={async () => {
              if (!actionsAvailable) return;
              try {
                await Share.share({
                  message: `${post.author.name} on Circles: ${post.text}${post.media ? `\n${post.media}` : ""}`,
                });
              } catch {
                notify("Sharing could not open.", "error");
              }
            }}
            label="Share moment"
            disabled={actionBusy}
            loading={actionBusy}
          />
          <IconButton
            icon={saved ? "bookmark" : "bookmark-outline"}
            color={saved ? C.coral : C.ink}
            size={20}
            onPress={toggleSave}
            label={saved ? "Remove saved post" : "Save moment"}
            disabled={actionBusy || save.isPending}
            loading={actionBusy || save.isPending}
          />
        </View>
        <T style={{ fontSize: 14, lineHeight: 21 }}>
          <T style={{ fontSize: 14, lineHeight: 21, fontWeight: "700" }}>
            {post.author.name.split(" ")[0]}{" "}
          </T>
          {post.text}
        </T>
        {post.comments > 0 && (
          <Pressable
            disabled={actionBusy}
            onPress={() => {
              if (actionsAvailable) setCommentsOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Open all ${post.comments} comments`}
            {...controlAccessibilityProps({
              disabled: actionBusy,
              busy: actionBusy,
            })}
            style={[
              {
                minWidth: 44,
                minHeight: 44,
                justifyContent: "center",
                alignSelf: "flex-start",
              },
              actionBusy && { opacity: 0.55 },
            ]}
          >
            <T style={{ fontSize: 12, color: C.muted }}>
              View all {post.comments} comments
            </T>
          </Pressable>
        )}
      </View>
      {commentsAuthorityLost && (
        <View style={{ paddingHorizontal: 15, paddingBottom: 15, gap: 8 }}>
          <StatusMessage
            message="Comments and actions are unavailable. Check access to try again."
            tone="error"
          />
          <Button
            title="Check comment access"
            secondary
            disabled={!parentActionsAvailable || checkingCommentAccess}
            loading={checkingCommentAccess}
            onPress={recheckCommentAccess}
          />
        </View>
      )}
      <Modal
        accessibilityLabel="Comments"
        visible={commentsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCommentsOpen(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: "#19201B88",
              justifyContent: "flex-end",
              alignItems: "center",
            }}
          >
            <View
              style={{
                width: "100%",
                maxWidth: 570,
                backgroundColor: C.paper,
                borderTopLeftRadius: 25,
                borderTopRightRadius: 25,
                maxHeight: "85%",
                flexShrink: 1,
                minHeight: 0,
                overflow: "hidden",
              }}
            >
              <ScrollView
                showsHorizontalScrollIndicator={false}
                style={{ flexShrink: 1, minHeight: 0 }}
                contentContainerStyle={{
                  gap: 16,
                  paddingHorizontal: 20,
                  paddingTop: 20,
                  paddingBottom: Math.max(20, insets.bottom + 12),
                }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                showsVerticalScrollIndicator={false}
              >
                <View style={s.between}>
                  <Heading style={{ fontSize: 19, fontWeight: "700" }}>
                    The conversation
                  </Heading>
                  <IconButton
                    icon="close"
                    label="Close comments"
                    onPress={() => setCommentsOpen(false)}
                  />
                </View>
                {commentsDisplayState === "loading" ? (
                  <Loading />
                ) : commentsDisplayState === "error" ? (
                  <Empty
                    icon="chatbubble-ellipses-outline"
                    title={
                      commentsAuthorityLost
                        ? "Comments are unavailable."
                        : "We couldn’t load the comments."
                    }
                    text={
                      commentsAuthorityLost
                        ? "Your access could not be confirmed. Check access before reopening."
                        : "Check your connection and try again."
                    }
                    action={actionsAvailable ? "Try again" : undefined}
                    onAction={
                      actionsAvailable
                        ? () => void comments.refetch()
                        : undefined
                    }
                  />
                ) : commentsDisplayState === "empty" ? (
                  <T
                    style={{
                      color: C.muted,
                      paddingVertical: 30,
                      textAlign: "center",
                    }}
                  >
                    Be the first to say something kind.
                  </T>
                ) : (
                  <View style={{ gap: 16 }}>
                    {commentItems.map((comment) => (
                      <View
                        key={comment.id}
                        style={[s.row, { alignItems: "flex-start", gap: 12 }]}
                      >
                        <UserAvatar
                          uri={comment.author.avatar}
                          name={comment.author.name}
                          size={30}
                          userId={comment.author.id}
                        />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <T variant="bodyStrong" style={identityTextStyle}>
                            {comment.author.name}
                          </T>
                          <T
                            testID="comment-timestamp"
                            variant="meta"
                            style={{
                              color: C.secondary,
                              fontWeight: "400",
                              flexShrink: 0,
                            }}
                          >
                            {ago(comment.createdAt)}
                          </T>
                          <T variant="body" style={identityTextStyle}>
                            {comment.text}
                          </T>
                          {!!user && (
                            <ContentActions
                              targetType="comment"
                              targetId={comment.id}
                              own={user.id === comment.author.id}
                              onRemoved={() => void comments.refetch()}
                            />
                          )}
                        </View>
                      </View>
                    ))}
                    {comments.hasNextPage && (
                      <View style={{ alignItems: "center", gap: 8 }}>
                        {comments.isFetchNextPageError && (
                          <StatusMessage
                            message="We couldn’t load more comments. Try again."
                            tone="error"
                          />
                        )}
                        <Button
                          title="Load more comments"
                          secondary
                          loading={comments.isFetchingNextPage}
                          disabled={
                            !actionsAvailable || comments.isFetchingNextPage
                          }
                          onPress={() => void comments.fetchNextPage()}
                        />
                      </View>
                    )}
                  </View>
                )}
                <View
                  style={[
                    s.row,
                    {
                      gap: 10,
                      borderTopWidth: 1,
                      borderColor: C.border,
                      paddingTop: 15,
                    },
                  ]}
                >
                  <TextInput
                    value={commentText}
                    onChangeText={setCommentText}
                    editable={actionsAvailable && !isCommentSubmitting}
                    placeholder="Add to the conversation…"
                    placeholderTextColor={C.muted}
                    accessibilityLabel="Comment text"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      minHeight: 44,
                      paddingHorizontal: 12,
                      paddingVertical: 11,
                      backgroundColor: C.bg,
                      borderRadius: 12,
                      ...TYPE.body,
                      color: C.ink,
                    }}
                  />
                  <IconButton
                    icon="arrow-up-circle"
                    color={C.coral}
                    size={32}
                    disabled={
                      actionBusy || isCommentSubmitting || !commentText.trim()
                    }
                    loading={actionBusy || isCommentSubmitting}
                    onPress={submitComment}
                    label={
                      isCommentSubmitting
                        ? "Sending comment"
                        : commentText.trim()
                          ? "Send comment"
                          : "Enter a comment to send"
                    }
                  />
                </View>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal
        accessibilityLabel="Moment options"
        visible={menu}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!menuBusy) setMenu(false);
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#19201B88",
            justifyContent: "center",
            alignItems: "center",
            paddingHorizontal: 30,
            paddingTop: Math.max(30, insets.top + 16),
            paddingBottom: Math.max(30, insets.bottom + 16),
          }}
        >
          <Pressable
            accessible={false}
            importantForAccessibility="no"
            disabled={menuBusy}
            onPress={() => setMenu(false)}
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
            }}
          />
          <View
            style={{
              width: "100%",
              maxWidth: 350,
              maxHeight: "100%",
              minHeight: 0,
              backgroundColor: C.paper,
              borderRadius: 20,
              overflow: "hidden",
              zIndex: 1,
            }}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={{ flexShrink: 1, minHeight: 0 }}
              contentContainerStyle={{ padding: 22, gap: 12 }}
            >
              <Heading
                style={{ fontSize: 18, fontWeight: "700", marginBottom: 5 }}
              >
                Keep your circle kind.
              </Heading>
              {user?.id !== post.author.id && (
                <Button
                  title="Report inappropriate content"
                  icon="flag-outline"
                  secondary
                  disabled={actionBusy || remove.isPending}
                  loading={actionBusy || report.isPending}
                  onPress={submitReport}
                />
              )}
              {user?.id === post.author.id && (
                <Button
                  title="Remove my moment"
                  icon="trash-outline"
                  secondary
                  disabled={actionBusy || report.isPending}
                  loading={actionBusy || remove.isPending}
                  onPress={removePost}
                />
              )}
              <Button
                title="Close"
                secondary
                disabled={menuBusy}
                onPress={() => setMenu(false)}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
