import { useCallback, useState } from "react";
import { trpc } from "@/lib/trpc";

import { isRemediation11CommentAuthorityDenial } from "../../lib/comment-authority";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import {
  invalidateModerationViews,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";
import { confirmAction } from "../../lib/confirm-action";
import type { ReportReason } from "../../shared/safety-reasons";
import type { usePostCardBase } from "./use-post-card-base";
import type { usePostCardCommentAccess } from "./use-post-card-comment-access";
import { t } from "../../lib/i18n";
import { createMessageCompositionRetryId } from "../../lib/message-composition";
import { getConnectivity } from "../../lib/connectivity";
import { enqueueOfflineDraft } from "../../lib/offline-draft-outbox";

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
          // Offline: keep the comment and send it when the connection returns.
          if (
            scope.accountId !== null &&
            getConnectivity() === "offline" &&
            enqueueOfflineDraft(scope.accountId, {
              id: createMessageCompositionRetryId(),
              kind: "comment",
              postId,
              text,
            })
          ) {
            setCommentText("");
            notify(t("feed.commentSavedWillSendWhenBack"));
            return;
          }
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
          notify(t("feed.weCouldntAddYourCommentTry"), "error");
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
  const [choosingReason, setChoosingReason] = useState(false);
  const [editing, setEditing] = useState(false);
  const submitReport = useCallback(
    (reason: ReportReason) => {
      if (!actionsAvailable) return;
      const operationScope = sourceScope;
      const operationPost = post;
      requireAuth(() => {
        report.mutate(
          {
            postId: operationPost.id,
            reason,
          },
          {
            onSuccess: () => {
              if (!isCurrentSource(operationScope, operationPost)) return;
              setMenu(false);
              void invalidateModerationViews(utils);
              notify(t("feed.reportReceivedThankYouForLooking"), "success");
            },
            onError: () => {
              if (!isCurrentSource(operationScope, operationPost)) return;
              notify(t("feed.weCouldntSendYourReportTry"), "error");
            },
          },
        );
      });
    },
    [
      actionsAvailable,
      isCurrentSource,
      notify,
      post,
      report,
      requireAuth,
      sourceScope,
      utils,
      setMenu,
    ],
  );
  const remove = trpc.social.deletePost.useMutation();
  const menuBusy = report.isPending || remove.isPending;
  const actionBusy = !actionsAvailable;
  const removePost = useCallback(async () => {
    if (!actionsAvailable) return;
    const confirmed = await confirmAction(
      t("feed.removeThisMomentQuestion"),
      t("feed.removeThisMomentNote"),
      t("feed.removeMyMoment"),
    );
    if (!confirmed) return;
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
            notify(t("feed.postRemoved"), "success");
          },
          onError: () => {
            if (!isCurrentSource(operationScope, operationPost)) return;
            notify(t("feed.weCouldntRemoveThisPostTry"), "error");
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
    choosingReason,
    editing,
    setEditing,
    setChoosingReason,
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
