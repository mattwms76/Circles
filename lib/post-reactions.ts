import type { Post, ReactionCounts, ReactionKind } from "../shared/social";
import { t } from "./i18n";

export const POST_REACTION_KINDS = [
  "like",
  "love",
  "celebrate",
  "support",
] as const;
export const POST_REACTION_LABELS: Record<ReactionKind, string> = {
  get like() {
    return t("feed.reactionLike");
  },
  get love() {
    return t("feed.reactionLove");
  },
  get celebrate() {
    return t("feed.reactionCelebrate");
  },
  get support() {
    return t("feed.reactionSupport");
  },
};
export const POST_REACTION_ICONS = {
  like: "thumbs-up",
  love: "heart",
  celebrate: "sparkles",
  support: "hand-left",
} as const;

/** Compatibility is for old hydrated DTOs only, never a second reaction per actor. */
export function postReactionKind(post: Post): ReactionKind | null {
  return post.reactionKind === undefined
    ? post.liked
      ? "like"
      : null
    : post.reactionKind;
}
export function postReactionProjection(
  post: Post,
  selected: ReactionKind | null,
) {
  const original = postReactionKind(post);
  const counts: ReactionCounts = post.reactionCounts
    ? { ...post.reactionCounts }
    : { like: post.likes, love: 0, celebrate: 0, support: 0 };
  if (selected !== original) {
    if (original) counts[original] = Math.max(0, counts[original] - 1);
    if (selected) counts[selected] += 1;
  }
  return {
    counts,
    total: Math.max(0, post.likes + (selected ? 1 : 0) - (original ? 1 : 0)),
  };
}
