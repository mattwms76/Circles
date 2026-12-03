import { readLocalizedSource } from "./localized-source";

/**
 * PostCard is a thin shell: state lives in hooks/post-card/* (composed by use-post-card.ts) and
 * markup in components/post-card/*. Source-text contract tests that read the one big component
 * file read this concatenation (state first, then the view top-down) instead.
 */
export const POST_CARD_SOURCE_FILES = [
  "hooks/post-card/shared.ts",
  "hooks/post-card/use-post-card-base.ts",
  "hooks/post-card/use-post-card-comment-access.ts",
  "hooks/post-card/use-post-card-interactions.ts",
  "hooks/post-card/use-post-card-actions.ts",
  "hooks/post-card/use-post-card.ts",
  "components/post-card/post-card-view.tsx",
  "components/post-card/post-card-header.tsx",
  "components/post-card/post-card-circle-chip.tsx",
  "components/post-card/post-card-media.tsx",
  "components/post-card/post-card-action-bar.tsx",
  "components/post-card/post-card-access-notice.tsx",
  "components/post-card/post-card-comments-modal.tsx",
  "components/post-card/post-card-menu-modal.tsx",
  "components/post-card.tsx",
];

export function postCardSource(): string {
  return POST_CARD_SOURCE_FILES.map((path) => readLocalizedSource(path)).join(
    "\n",
  );
}
