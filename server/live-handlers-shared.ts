import {
  assertLockedLiveStreamCircle,
  currentLivePeerAuthorityInTransaction,
  getStreamOrThrow,
  loadLiveTransport,
  lockLiveCircleAccess,
  lockLiveStream,
  streamIsReadyAndActive,
} from "./live-service";
import { type LiveMediaTransport } from "./live-transport";
import { reconcileLiveKitRoom } from "./livekit-rooms";
import { requireDb } from "./require-db";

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
  accessibleStream: Awaited<ReturnType<typeof getStreamOrThrow>>,
): Promise<void> {
  let authority: Parameters<typeof reconcileLiveKitRoom>[2] | null = null;
  try {
    authority = await db.transaction(async (tx) => {
      const circleAccess = await lockLiveCircleAccess(
        tx,
        hostId,
        accessibleStream.circleId,
      );
      const stream = await lockLiveStream(tx, accessibleStream.id);
      assertLockedLiveStreamCircle(stream, accessibleStream.circleId);
      if (stream.hostId !== hostId || !streamIsReadyAndActive(stream)) {
        return null;
      }
      const viewers = await currentLivePeerAuthorityInTransaction(
        tx,
        stream,
        circleAccess,
        Date.now(),
        transport.viewerLimit,
      );
      return {
        hostId,
        hostGeneration: stream.hostGeneration,
        viewers: new Map(
          viewers.map((viewer) => [viewer.userId, viewer.generation]),
        ),
      };
    });
  } catch {
    return;
  }
  if (authority) {
    await reconcileLiveKitRoom(
      transport.livekit,
      accessibleStream.id,
      authority,
    );
  }
}
