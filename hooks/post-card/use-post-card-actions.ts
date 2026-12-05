import { useCallback, useMemo, useState } from "react";
import { useSafetyActionScope } from "../use-safety-action-scope";
import { confirmAction } from "../../components/safety-actions";
import type { ReportReason } from "../../shared/safety-reasons";
import { offlineText } from "../../lib/text-outbox-copy";
import { trpc } from "@/lib/trpc";
import {
  createReceiptWriteController,
  createTextReplayAdapter,
  operationIdOf,
  textPayloadOf,
} from "../../lib/receipt-write-client";
import { useTextOutbox } from "../text-outbox-context";
import { useWriteActor } from "../use-write-actor";

import { isRemediation11CommentAuthorityDenial } from "../../lib/comment-authority";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import {
  invalidateModerationViews,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";
import type { usePostCardBase } from "./use-post-card-base";
import type { usePostCardCommentAccess } from "./use-post-card-comment-access";
import { t } from "../../lib/i18n";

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
    | "user"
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
    user,
  } = ctx;
  const safetyScope = useSafetyActionScope(
    user?.id ?? null,
    `post:${post.id}`,
    actionsAvailable,
  );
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
  const box = useTextOutbox();
  const fence = useWriteActor(user?.id);
  const writerActivation = useMemo(
    () => ({
      actorId: user?.id,
      postId: post.id,
      credentialGeneration: fence.generation,
      controller: createReceiptWriteController(),
    }),
    [user?.id, post.id, fence.generation],
  );
  const writer = writerActivation.controller;
  const [uncertainWriter, setUncertainWriter] = useState<ReturnType<
    typeof createReceiptWriteController
  > | null>(null);
  const commentUncertain = uncertainWriter === writer;
  const setCommentUncertain = useCallback(
    (value: boolean) => setUncertainWriter(value ? writer : null),
    [writer],
  );
  const commentWriteAuthority =
    actionsAvailable &&
    comments.isFetchedAfterMount &&
    !comments.isFetching &&
    !commentsAuthorityLost &&
    (!comments.isError || commentItems.length > 0);
  const submitComment = useCallback(() => {
    const text = commentText.trim();
    if ((!commentWriteAuthority && !commentUncertain) || !text) return;
    const scope = commentOperationScopeRef.current;
    const actor = fence.capture();
    const postId = post.id;
    requireAuth(() => {
      if (!actor || !scope || !commentOperationInstance.isCurrent(scope))
        return;
      const current = () =>
        fence.isCurrent(actor) && commentOperationInstance.isCurrent(scope);
      void commentSubmitter.run(scope, async () => {
        const operation = { scope, token: Symbol("comment") };
        setPendingComment(operation);
        try {
          const receipt = await writer.execute(
            { kind: "comment", postId, text },
            createTextReplayAdapter(utils.client.social),
            actor,
            current,
          );
          if (!current()) return;
          setCommentUncertain(false);
          setCommentText("");
          if (receipt.status === "removed")
            notify(offlineText("commentRemoved"), "info");
          void comments.refetch();
          void invalidatePostFeeds(utils);
        } catch (error) {
          if (!current()) return;
          setCommentUncertain(true);
          if (isRemediation11CommentAuthorityDenial(error))
            setCommentAuthority({ scope: sourceScope, denial: error });
          notify(offlineText("commentUnconfirmed"), "error");
        } finally {
          if (current())
            setPendingComment((value) =>
              value?.token === operation.token ? null : value,
            );
        }
      });
    });
  }, [
    commentWriteAuthority,
    commentUncertain,
    setCommentUncertain,
    commentText,
    commentOperationScopeRef,
    fence,
    post.id,
    requireAuth,
    commentOperationInstance,
    commentSubmitter,
    setPendingComment,
    writer,
    utils,
    setCommentText,
    notify,
    comments,
    setCommentAuthority,
    sourceScope,
  ]);
  async function queueComment() {
    const actor = fence.capture();
    const scope = commentOperationScopeRef.current;
    if (
      !box ||
      !actor ||
      !scope ||
      !commentOperationInstance.isCurrent(scope) ||
      commentSubmitter.isActive(scope)
    )
      throw new Error("Comment queue is unavailable");
    if (!commentText.trim() || commentText.trim().length > 5_000)
      throw new Error("Queued text must be within 5,000 characters");
    const current = () =>
      fence.isCurrent(actor) && commentOperationInstance.isCurrent(scope);
    await commentSubmitter.run(scope, async () => {
      const operation = { scope, token: Symbol("queued-comment") };
      setPendingComment(operation);
      try {
        const original = writer.prepare({
          kind: "comment",
          postId: post.id,
          text: commentText,
        });
        await box.enqueue(operationIdOf(original), textPayloadOf(original));
        if (!current()) return;
        writer.clear();
        setCommentUncertain(false);
        setCommentText("");
        notify(offlineText("safelyQueued"), "success");
      } catch (error) {
        if (current() && writer.current()) setCommentUncertain(true);
        throw error;
      } finally {
        if (current())
          setPendingComment((value) =>
            value?.token === operation.token ? null : value,
          );
      }
    });
  }
  const report = trpc.social.report.useMutation();
  const submitReport = useCallback(
    (reason: ReportReason) => {
      if (!actionsAvailable) return;
      const boundary = safetyScope.capture();
      if (!boundary) return;
      const operationScope = sourceScope;
      const operationPost = post;
      requireAuth(() => {
        if (
          !safetyScope.isCurrent(boundary) ||
          !isCurrentSource(operationScope, operationPost)
        )
          return;
        report.mutate(
          {
            postId: operationPost.id,
            reason,
            viewerScope: boundary.actorId,
          },
          {
            onSuccess: () => {
              if (
                !safetyScope.isCurrent(boundary) ||
                !isCurrentSource(operationScope, operationPost)
              )
                return;
              setMenu(false);
              void invalidateModerationViews(utils);
              notify(t("feed.reportReceivedThankYouForLooking"), "success");
            },
            onError: () => {
              if (
                !safetyScope.isCurrent(boundary) ||
                !isCurrentSource(operationScope, operationPost)
              )
                return;
              notify(t("feed.weCouldntSendYourReportTry"), "error");
            },
          },
        );
      });
    },
    [
      actionsAvailable,
      safetyScope,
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
  const removePost = useCallback(() => {
    if (!actionsAvailable) return;
    const boundary = safetyScope.capture();
    if (!boundary) return;
    const operationScope = sourceScope;
    const operationPost = post;
    requireAuth(() => {
      void (async () => {
        const ok = await confirmAction(
          t("moderation.removeThisMoment"),
          t("safety.itWillDisappearForEveryone"),
          t("moderation.remove"),
        );
        if (
          !ok ||
          !safetyScope.isCurrent(boundary) ||
          !isCurrentSource(operationScope, operationPost)
        )
          return;
        remove.mutate(
          { postId: operationPost.id, viewerScope: boundary.actorId },
          {
            onSuccess: () => {
              if (
                !safetyScope.isCurrent(boundary) ||
                !isCurrentSource(operationScope, operationPost)
              )
                return;
              setMenu(false);
              void invalidatePostFeeds(utils);
              void invalidateModerationViews(utils);
              notify(t("feed.postRemoved"), "success");
            },
            onError: () => {
              if (
                !safetyScope.isCurrent(boundary) ||
                !isCurrentSource(operationScope, operationPost)
              )
                return;
              notify(t("feed.weCouldntRemoveThisPostTry"), "error");
            },
          },
        );
      })();
    });
  }, [
    actionsAvailable,
    safetyScope,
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
    queueComment,
    commentUncertain,
    commentWriteAuthority,
    submitReport,
  };
}
