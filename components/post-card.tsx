import { usePostCard } from "../hooks/post-card/use-post-card";
import { PostCardView } from "./post-card/post-card-view";
import type { PostCardProps } from "../hooks/post-card/shared";

export function PostCard(props: PostCardProps) {
  const composer = usePostCard(props);
  return <PostCardView {...composer} />;
}
