import { useCallback, useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import type { Post } from "@/shared/social";
import {
  batch1OperationIdentityMatches,
  createBatch1OperationGuard,
  type Batch1OperationScope,
} from "../../lib/batch1-mutation-feedback";
import { isRemediation11CommentAuthorityDenial } from "../../lib/comment-authority";
import type { usePostCardBase } from "./use-post-card-base";
import { ActivePostSource } from "./shared";
import { t } from "../../lib/i18n";

export function usePostCardCommentAccess(
  ctx: Pick<
    ReturnType<typeof usePostCardBase>,
    | "commentIdentity"
    | "commentOperationInstance"
    | "commentOperationScopeRef"
    | "commentResource"
    | "commentsOpen"
    | "parentActionsAvailable"
    | "post"
    | "setCommentResource"
    | "setCommentText"
    | "setCommentsOpen"
    | "setMenu"
    | "sourceScope"
    | "user"
  >,
) {
  const {
    commentIdentity,
    commentOperationInstance,
    commentOperationScopeRef,
    commentResource,
    commentsOpen,
    parentActionsAvailable,
    post,
    setCommentResource,
    setCommentText,
    setCommentsOpen,
    setMenu,
    sourceScope,
    user,
  } = ctx;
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
    { postId: post.id, limit: 20, viewerScope: user?.id },
    {
      enabled: commentsOpen && parentActionsAvailable,
      staleTime: 0,
      refetchOnMount: "always",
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
  const mediaAccessibilityLabel =
    post.mediaType === "video"
      ? t("feed.videoSharedBy", { name: post.author.name })
      : t("feed.photoSharedBy", { name: post.author.name });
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
  }, [commentIdentity, commentOperationInstance, commentOperationScopeRef]);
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

  return {
    actionsAvailable,
    checkingCommentAccess,
    comments,
    commentsAuthorityLost,
    isCurrentSource,
    mediaAccessibilityLabel,
    recheckCommentAccess,
    setCommentAuthority,
  };
}
