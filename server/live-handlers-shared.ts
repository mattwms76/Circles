import { loadLiveTransport } from "./live-service-rules";
import { type LiveMediaTransport } from "./live-transport";
import { requireDb } from "./require-db";
import type { Stream } from "../drizzle/live-schema";
import { reconcileOneLiveStream } from "./live-maintenance";

export const LIVE_LIST_CONCURRENCY = 4;

/** Best-effort post-commit work must never turn a committed write into an error. */
export function loadLiveTransportOrNull(): LiveMediaTransport | null {
  try {
    return loadLiveTransport();
  } catch {
    return null;
  }
}

export async function reconcileLiveKitAuthority(
  db: Awaited<ReturnType<typeof requireDb>>,
  transport: Extract<LiveMediaTransport, { kind: "sfu" }>,
  hostId: number,
  accessibleStream: Stream,
): Promise<void> {
  if (accessibleStream.hostId !== hostId) return;
  try {
    await reconcileOneLiveStream(db, accessibleStream, transport.livekit);
  } catch {
    /* Independent maintenance retries; a committed heartbeat stays successful. */
  }
}
