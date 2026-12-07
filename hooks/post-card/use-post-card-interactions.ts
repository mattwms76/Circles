import { useCallback } from "react";
import { trpc } from "@/lib/trpc";
import { compactPostActionCount } from "../../lib/post-card-action-rail";
import {
  invalidatePostFeeds,
  markPostFeedsStale,
} from "@/lib/source-query-invalidation";
import type { usePostCardBase } from "./use-post-card-base";
import type { usePostCardCommentAccess } from "./use-post-card-comment-access";
import { t } from "../../lib/i18n";

export function usePostCardInteractions(
  ctx: Pick<
    ReturnType<typeof usePostCardBase>,
    | "likeOptimism"
    | "notify"
    | "post"
    | "requireAuth"
    | "saveOptimism"
    | "setLikeOptimism"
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
    likeOptimism,
    notify,
    post,
    requireAuth,
    saveOptimism,
    setLikeOptimism,
    setSaveOptimism,
    sourceScope,
    utils,
  } = ctx;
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
  const shareRecord = trpc.social.sharePost.useMutation();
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
            void markPostFeedsStale(utils);
          },
          onError: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setLikeOptimism(null);
            notify(
              nextLiked
                ? t("feed.weCouldntLikeThisPostTry")
                : t("feed.weCouldntRemoveYourReactionTry"),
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
    setLikeOptimism,
  ]);
  // Fire-and-forget: the share sheet is the user-facing action, and a failed record must not
  // stand between them and sharing. The count simply stays where it was.
  const recordShare = useCallback(() => {
    if (!actionsAvailable) return;
    shareRecord.mutate(
      { postId: post.id },
      { onSuccess: () => void markPostFeedsStale(utils) },
    );
  }, [actionsAvailable, post, shareRecord, utils]);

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
                ? t("feed.savedToYourCollection")
                : t("feed.removedFromSavedPosts"),
              "success",
            );
            void invalidatePostFeeds(utils);
          },
          onError: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            setSaveOptimism(null);
            notify(t("feed.weCouldntUpdateYourSavedPosts"), "error");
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
    setSaveOptimism,
  ]);

  return {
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
