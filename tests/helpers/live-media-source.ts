import { readFileSync } from "node:fs";

/**
 * The web and native live-media adapters share lifecycle logic in components/live-media-core.ts
 * (phase reporting, terminal handling, generation capture, relay refresh, host peer reconcile).
 * Source-text contract tests read adapter + core so assertions about that logic still hold.
 */
export function liveMediaSource(platform: "native" | "web"): string {
  return [
    `components/live-media.${platform}.tsx`,
    "components/live-media-core.ts",
    "components/live-media-shared.ts",
  ]
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
}
