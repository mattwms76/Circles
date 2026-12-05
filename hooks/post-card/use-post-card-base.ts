import { useRef, useState } from "react";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { trpc } from "@/lib/trpc";
import {
  batch1OperationIdentityMatches,
  createBatch1OperationGuard,
  type Batch1OperationScope,
} from "../../lib/batch1-mutation-feedback";
import { createRemediation11CommentOperationInstance } from "../../lib/comment-authority";
import { useCircles } from "@/hooks/circles-context";

import type { ReactionKind } from "../../shared/social";
import { ScopedInteractionOptimism } from "./shared";
import type { PostCardProps } from "./shared";

export function usePostCardBase(props: PostCardProps) {
  const {
    post,
    /** Defaults to preserve action availability for all existing non-Activity callers. */
    actionsAvailable: parentActionsAvailable = true,
    /**
     * Set when the card sits inside another padded section (moderation case,
     * circle home editor/pinned slot, update detail). The parent then owns the
     * outer spacing, so the feed's 20px bottom margin is dropped (DS-16).
     */
    embedded = false,
  } = props;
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
  const [reactionOptimism, setReactionOptimism] = useState<{
    scope: string;
    source: typeof post;
    value: ReactionKind | null;
  } | null>(null);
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

  return {
    commentIdentity,
    commentOperationInstance,
    commentOperationScopeRef,
    commentResource,
    commentSubmitter,
    commentText,
    commentsOpen,
    embedded,
    insets,
    isCommentSubmitting,
    likeOptimism,
    reactionOptimism,
    setReactionOptimism,
    menu,
    notify,
    parentActionsAvailable,
    post,
    requireAuth,
    router,
    saveOptimism,
    setCommentResource,
    setCommentText,
    setCommentsOpen,
    setLikeOptimism,
    setMenu,
    setPendingComment,
    setSaveOptimism,
    sourceScope,
    user,
    utils,
  };
}
