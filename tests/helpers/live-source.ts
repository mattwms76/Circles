import { readLocalizedSource } from "./localized-source";

/**
 * The live router was split on 19 Nov 2026: server/live-router.ts now only wires procedures to
 * handlers in server/live-handlers.ts (helpers in live-service.ts), with inputs in live-schemas.ts and limits in live-limits.ts.
 * Source-text contract tests read the concatenation so their ordering assertions still cover
 * the same code.
 */
const LIVE_SOURCE_FILES = [
  "server/live-router.ts",
  "server/live-service.ts",
  "server/live-service-rules.ts",
  "server/live-service-locks.ts",
  "server/live-service-signals.ts",
  "server/live-handlers.ts",
  "server/live-handlers-shared.ts",
  "server/live-handlers-lifecycle.ts",
  "server/live-handlers-transport.ts",
  "server/live-handlers-chat.ts",
  "server/live-schemas.ts",
  "server/live-limits.ts",
];

export function liveServerSource(): string {
  return LIVE_SOURCE_FILES.map((path) => readLocalizedSource(path)).join("\n");
}
