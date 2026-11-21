import { usePostCardBase } from "./use-post-card-base";
import { usePostCardCommentAccess } from "./use-post-card-comment-access";
import { usePostCardInteractions } from "./use-post-card-interactions";
import { usePostCardActions } from "./use-post-card-actions";
import type { PostCardProps } from "./shared";

export function usePostCard(props: PostCardProps) {
  const g0 = usePostCardBase(props);
  const g1 = usePostCardCommentAccess(g0);
  const g2 = usePostCardInteractions({ ...g0, ...g1 });
  const g3 = usePostCardActions({ ...g0, ...g1 });
  return { ...g0, ...g1, ...g2, ...g3 };
}

export type PostCardModel = ReturnType<typeof usePostCard>;
