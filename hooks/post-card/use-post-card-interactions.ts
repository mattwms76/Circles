import { useCallback, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { compactPostActionCount } from "../../lib/post-card-action-rail";
import { invalidatePostFeeds } from "@/lib/source-query-invalidation";
import type { usePostCardBase } from "./use-post-card-base";
import type { usePostCardCommentAccess } from "./use-post-card-comment-access";
import { useSafetyActionScope } from "../use-safety-action-scope";
import {
  postReactionKind,
  postReactionProjection,
} from "../../lib/post-reactions";
import type { ReactionKind } from "../../shared/social";
import { t } from "../../lib/i18n";

export function usePostCardInteractions(
  ctx: Pick<
    ReturnType<typeof usePostCardBase>,
    | "reactionOptimism"
    | "setReactionOptimism"
    | "user"
    | "notify"
    | "post"
    | "requireAuth"
    | "saveOptimism"
    | "setSaveOptimism"
    | "sourceScope"
    | "utils"
  > &
    Pick<
      ReturnType<typeof usePostCardCommentAccess>,
      "actionsAvailable" | "isCurrentSource"
    >,
) {
  const {
    actionsAvailable,
    isCurrentSource,
    reactionOptimism,
    setReactionOptimism,
    user,
    notify,
    post,
    requireAuth,
    saveOptimism,
    setSaveOptimism,
    sourceScope,
    utils,
  } = ctx;
  // A new DTO, account, or post identity structurally displaces obsolete interaction state.
  const safetyScope = useSafetyActionScope(
    user?.id ?? null,
    `post:${post.id}`,
    actionsAvailable,
  );
  const reactionKind =
    reactionOptimism?.source === post && reactionOptimism.scope === sourceScope
      ? reactionOptimism.value
      : postReactionKind(post);
  const liked = reactionKind !== null;
  const { counts: reactionCounts, total: likeCount } = postReactionProjection(
    post,
    reactionKind,
  );
  const saved =
    saveOptimism?.source === post && saveOptimism.scope === sourceScope
      ? saveOptimism.value
      : post.saved;
  const compactLikeCount = compactPostActionCount(likeCount);
  const compactCommentCount = compactPostActionCount(post.comments);
  const like = trpc.social.likePost.useMutation();
  const save = trpc.social.savePost.useMutation();
  const shareRecord = trpc.social.sharePost.useMutation();
  const reactionFlight = useRef<symbol | null>(null);
  const selectReaction = useCallback(
    (kind: ReactionKind | null) => {
      if (!actionsAvailable || like.isPending || reactionFlight.current) return;
      const boundary = safetyScope.capture();
      if (!boundary) return;
      requireAuth(() => {
        if (!safetyScope.isCurrent(boundary)) return;
        const flight = Symbol("reaction");
        reactionFlight.current = flight;
        const operationScope = sourceScope;
        const operationPost = post;
        setReactionOptimism({
          scope: operationScope,
          source: operationPost,
          value: kind,
        });
        like.mutate(
          {
            postId: post.id,
            viewerScope: boundary.actorId,
            liked: kind !== null,
            kind: kind ?? reactionKind ?? "like",
          },
          {
            onSuccess: (result) => {
              if (
                !safetyScope.isCurrent(boundary) ||
                !isCurrentSource(operationScope, operationPost)
              )
                return;
              setReactionOptimism({
                scope: operationScope,
                source: operationPost,
                value: result.liked ? result.kind : null,
              });
              void invalidatePostFeeds(utils);
            },
            onSettled: () => {
              if (reactionFlight.current === flight)
                reactionFlight.current = null;
            },
            onError: () => {
              if (
                !safetyScope.isCurrent(boundary) ||
                !isCurrentSource(operationScope, operationPost)
              )
                return;
              setReactionOptimism(null);
              notify(t("feed.weCouldntRemoveYourReactionTry"), "error");
            },
          },
        );
      });
    },
    [
      actionsAvailable,
      like,
      safetyScope,
      requireAuth,
      sourceScope,
      post,
      setReactionOptimism,
      reactionKind,
      isCurrentSource,
      utils,
      notify,
    ],
  );
  const toggleLike = useCallback(
    () => selectReaction(liked ? null : "like"),
    [liked, selectReaction],
  );
  // Fire-and-forget: the share sheet is the user-facing action, and a failed record must not
  // stand between them and sharing. The count simply stays where it was.
  const recordShare = useCallback(() => {
    const boundary = safetyScope.capture();
    if (!actionsAvailable || !boundary) return;
    shareRecord.mutate(
      { postId: post.id, viewerScope: boundary.actorId },
      {
        onSuccess: () => {
          if (safetyScope.isCurrent(boundary)) void invalidatePostFeeds(utils);
        },
      },
    );
  }, [actionsAvailable, post, shareRecord, utils, safetyScope]);

  const toggleSave = useCallback(() => {
    const boundary = safetyScope.capture();
    if (!actionsAvailable || !boundary) return;
    requireAuth(() => {
      if (!safetyScope.isCurrent(boundary)) return;
      const operationScope = sourceScope;
      const operationPost = post;
      const nextSaved = !saved;
      setSaveOptimism({
        scope: operationScope,
        source: operationPost,
        value: nextSaved,
      });
      save.mutate(
        { postId: post.id, saved: nextSaved, viewerScope: boundary.actorId },
        {
          onSuccess: (result) => {
            if (
              !safetyScope.isCurrent(boundary) ||
              !isCurrentSource(operationScope, operationPost)
            )
              return;
            setSaveOptimism({
              scope: operationScope,
              source: operationPost,
              value: result.saved,
            });
            notify(
              result.saved
                ? t("feed.savedToYourCollection")
                : t("feed.removedFromSavedPosts"),
              "success",
            );
            void invalidatePostFeeds(utils);
          },
          onError: () => {
            if (
              !safetyScope.isCurrent(boundary) ||
              !isCurrentSource(operationScope, operationPost)
            )
              return;
            setSaveOptimism(null);
            notify(t("feed.weCouldntUpdateYourSavedPosts"), "error");
          },
        },
      );
    });
  }, [
    actionsAvailable,
    safetyScope,
    isCurrentSource,
    notify,
    post,
    requireAuth,
    save,
    saved,
    sourceScope,
    utils,
    setSaveOptimism,
  ]);

  return {
    reactionKind,
    reactionCounts,
    selectReaction,
    compactCommentCount,
    compactLikeCount,
    like,
    likeCount,
    liked,
    save,
    saved,
    toggleLike,
    toggleSave,
    recordShare,
  };
}
