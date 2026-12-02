import { readdirSync } from "node:fs";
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
  "server/social-circles-core.ts",
  "server/social-circles-home.ts",
  "server/social-circles-membership.ts",
  "server/social-circles-settings.ts",
  "server/social-feed.ts",
  "server/social-comments.ts",
  "server/social-posts.ts",
  "server/social-messages.ts",
  "server/social-messages-access.ts",
  "server/social-messages-inbox.ts",
  "server/social-messages-thread.ts",
];

export function socialServiceSource(): string {
  return SOCIAL_SOURCE_FILES.map((path) => readLocalizedSource(path)).join(
    "\n",
  );
}

/**
 * A module and the parts it was split into (server/<base>.ts plus server/<base>-*.ts), read as one
 * text so source-contract tests keep covering the same code after a split.
 */
export function moduleFamilySource(base: string): string {
  const parts = readdirSync("server")
    .filter((name) => name.startsWith(`${base}-`) && name.endsWith(".ts"))
    .sort();
  return [`${base}.ts`, ...parts]
    .map((name) => readLocalizedSource(`server/${name}`))
    .join("\n");
}
