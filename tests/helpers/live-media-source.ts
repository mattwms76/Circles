import { readLocalizedSource } from "./localized-source";

/**
 * The live-video transport is split three ways: the platform adapters own connection creation and
 * rendering, components/live-media-session.ts owns the join/signal/recovery orchestration, and
 * components/live-media-core.ts owns lifecycle, relay and host reconciliation. Contract tests read
 * the adapter plus both shared modules so assertions about the transport still hold wherever the
 * implementation moves between them.
 */
export function liveMediaSource(platform: "native" | "web"): string {
  return [
    `components/live-media.${platform}.tsx`,
    "components/live-media-session.ts",
    "components/live-media-core.ts",
    "components/live-media-shared.ts",
  ]
    .map((path) => readLocalizedSource(path))
    .join("\n");
}
