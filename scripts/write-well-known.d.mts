import type { AppLinkEnvironment } from "../server/_core/app-links.mjs";

/** Writes configured verification files under outputDir; returns the served paths written. */
export function writeWellKnownFiles(
  outputDir: string,
  env?: AppLinkEnvironment,
): string[];
