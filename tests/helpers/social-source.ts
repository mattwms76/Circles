import { readLocalizedSource } from "./localized-source";

/**
 * The social service was split from a single server/social-service.ts into
 * domain modules on 13 Nov 2026 (social-service.ts is now a re-export
 * barrel). Source-text contract tests read the concatenated implementation
 * so their section and ordering assertions keep covering the same code.
 */
const SOCIAL_SOURCE_FILES = [
  "server/social-service.ts",
  "server/social-core.ts",
  "server/social-profiles.ts",
  "server/social-circles.ts",
  "server/social-feed.ts",
  "server/social-comments.ts",
  "server/social-posts.ts",
  "server/social-messages.ts",
];

export function socialServiceSource(): string {
  return SOCIAL_SOURCE_FILES.map((path) => readLocalizedSource(path)).join(
    "\n",
  );
}
