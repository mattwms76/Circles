import { useCallback } from "react";
import { trpc } from "@/lib/trpc";

import { isRemediation11CommentAuthorityDenial } from "../../lib/comment-authority";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import {
  invalidateModerationViews,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";
import type { usePostCardBase } from "./use-post-card-base";
import type { usePostCardCommentAccess } from "./use-post-card-comment-access";

export function usePostCardActions(
  ctx: Pick<
    ReturnType<typeof usePostCardBase>,
    | "commentOperationInstance"
    | "commentOperationScopeRef"
    | "commentSubmitter"
    | "commentText"
    | "notify"
    | "post"
    | "requireAuth"
    | "setCommentText"
    | "setMenu"
    | "setPendingComment"
    | "sourceScope"
    | "utils"
  > &
    Pick<
      ReturnType<typeof usePostCardCommentAccess>,
      | "actionsAvailable"
      | "comments"
      | "commentsAuthorityLost"
      | "isCurrentSource"
      | "setCommentAuthority"
    >,
) {
  const {
    actionsAvailable,
    commentOperationInstance,
    commentOperationScopeRef,
    commentSubmitter,
    commentText,
    comments,
    commentsAuthorityLost,
    isCurrentSource,
    notify,
    post,
    requireAuth,
    setCommentAuthority,
    setCommentText,
    setMenu,
    setPendingComment,
    sourceScope,
    utils,
  } = ctx;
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
    commentOperationScopeRef,
    setCommentAuthority,
    setCommentText,
    setPendingComment,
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
    setMenu,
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
    setMenu,
  ]);

  return {
    actionBusy,
    commentItems,
    commentsDisplayState,
    menuBusy,
    remove,
    removePost,
    report,
    submitComment,
    submitReport,
  };
}
