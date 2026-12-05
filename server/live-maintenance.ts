import { and, asc, eq, gt, lte, or, isNull, sql } from "drizzle-orm";
import { activeHostLeases, streams, type Stream } from "../drizzle/live-schema";
import { circles, memberships } from "../drizzle/schema";
import {
  viewerCanSeeUserSql,
  notTakenDownSql,
  circleInViewerSpaceSql,
} from "./age-space";
import type { CirclesDatabase } from "./db";
import {
  enqueueLiveCleanupInTransaction,
  drainLiveCleanup,
  purgeCompletedLiveCleanup,
  rearmRecentLiveCleanup,
} from "./live-cleanup";
import { HOST_SETUP_DEADLINE_MS, HOST_LEASE_MS } from "./live-limits";
import { canHostCircleRole } from "./live-service-rules";
import {
  streamHasActiveHostLease,
  type LockedLiveCircleAccess,
} from "./live-service-locks";
import { currentLivePeerAuthorityInTransaction } from "./live-service-signals";
import {
  endLiveStreamsInTransaction,
  finalizeEndedStreamsPostCommit,
  type EndedStreamNotice,
} from "./live-stream-ending";
import {
  listLiveKitParticipants,
  liveKitIdentitiesToRemove,
  type LiveKitParticipantSnapshot,
} from "./livekit-rooms";
import {
  loadLiveKitConfiguration,
  type LiveKitConfiguration,
} from "./livekit-config";

export const LIVE_MAINTENANCE_STREAM_BATCH = 8;
export const LIVE_MAINTENANCE_INTERVAL_MS = 15_000;
const maintenanceColumns = {
  id: streams.id,
  hostId: streams.hostId,
  circleId: streams.circleId,
  status: streams.status,
  hostGeneration: streams.hostGeneration,
  lastHeartbeatAt: streams.lastHeartbeatAt,
  readyAt: streams.readyAt,
  createdAt: streams.createdAt,
};
type MaintenanceStream = Pick<Stream, keyof typeof maintenanceColumns>;

/** Listing precedes the locked current decision. I/O never holds circle, lease, or stream locks. */
export async function reconcileOneLiveStream(
  db: CirclesDatabase,
  candidate: MaintenanceStream,
  config: LiveKitConfiguration | null,
): Promise<{ ended: number; queued: number; providerFailures: number }> {
  let participants: LiveKitParticipantSnapshot[] | null = null;
  let providerFailures = 0;
  if (config && candidate.status === "live") {
    try {
      participants = await listLiveKitParticipants(
        config,
        candidate.id,
        candidate.hostGeneration,
      );
    } catch {
      providerFailures = 1;
    }
  }
  const result = await db.transaction(async (tx) => {
    // The common order is parent -> host lease -> stream. No authorization helper is
    // allowed to acquire the parent after the stream is locked, including denial paths.
    let circleAccess: LockedLiveCircleAccess | null = null;
    let circleEligible = candidate.circleId === null;
    if (candidate.circleId !== null) {
      const [circle] = await tx
        .select({
          privacy: circles.privacy,
          eligible: circleInViewerSpaceSql(candidate.hostId, circles.space),
        })
        .from(circles)
        .where(eq(circles.id, candidate.circleId))
        .limit(1)
        .for("update");
      const [membership] =
        candidate.hostId === null
          ? []
          : await tx
              .select({ role: memberships.role })
              .from(memberships)
              .where(
                and(
                  eq(memberships.circleId, candidate.circleId),
                  eq(memberships.userId, candidate.hostId),
                ),
              )
              .limit(1);
      circleEligible =
        circle?.eligible === true && canHostCircleRole(membership?.role);
      circleAccess = circle
        ? { privacy: circle.privacy, role: membership?.role ?? null }
        : null;
    }
    if (candidate.hostId !== null)
      await tx
        .select({ hostId: activeHostLeases.hostId })
        .from(activeHostLeases)
        .where(eq(activeHostLeases.hostId, candidate.hostId))
        .limit(1)
        .for("update");
    const [stream] = await tx
      .select(maintenanceColumns)
      .from(streams)
      .where(eq(streams.id, candidate.id))
      .limit(1)
      .for("update");
    if (
      !stream ||
      stream.circleId !== candidate.circleId ||
      stream.hostId !== candidate.hostId
    )
      return { notices: [] as EndedStreamNotice[], queued: 0 };
    const now = Date.now();
    const [eligibility] = await tx
      .select({
        eligible: sql<boolean>`${viewerCanSeeUserSql(stream.hostId, sql`${stream.hostId}::integer`)} and ${notTakenDownSql("live_stream", streams.id)}`,
      })
      .from(streams)
      .where(eq(streams.id, stream.id))
      .limit(1);
    const expired =
      !streamHasActiveHostLease(stream, now) ||
      (stream.readyAt === null &&
        now - stream.createdAt.getTime() >= HOST_SETUP_DEADLINE_MS);
    if (
      stream.status === "ended" ||
      expired ||
      !circleEligible ||
      eligibility?.eligible !== true
    ) {
      const notices = await endLiveStreamsInTransaction(tx, [stream.id]);
      // Backfill old lazy-ended rows, whose previous code never recorded cleanup.
      await enqueueLiveCleanupInTransaction(tx, {
        streamId: stream.id,
        identity: null,
      });
      await enqueueLiveCleanupInTransaction(tx, {
        streamId: stream.id,
        hostGeneration: stream.hostGeneration,
        identity: null,
      });
      await tx
        .update(streams)
        .set({ cleanupQueuedAt: new Date() })
        .where(eq(streams.id, stream.id));
      return { notices, queued: 2 };
    }
    // A host reload moved the room while listing was in flight. That join recorded
    // old-room deletion; NEVER apply the old list to the new room's participant identities.
    if (
      !participants ||
      stream.hostGeneration !== candidate.hostGeneration ||
      stream.hostId === null
    )
      return { notices: [] as EndedStreamNotice[], queued: 0 };
    const viewers =
      stream.readyAt === null
        ? []
        : await currentLivePeerAuthorityInTransaction(
            tx,
            stream,
            circleAccess,
            now,
            config!.viewerLimit,
          );
    const remove = liveKitIdentitiesToRemove(participants, {
      streamId: stream.id,
      hostId: stream.hostId,
      hostGeneration: stream.hostGeneration,
      viewers: new Map(
        viewers.map((viewer) => [viewer.userId, viewer.generation]),
      ),
    }).slice(0, 50);
    for (const identity of remove)
      await enqueueLiveCleanupInTransaction(tx, {
        streamId: stream.id,
        hostGeneration: stream.hostGeneration,
        identity,
      });
    return { notices: [] as EndedStreamNotice[], queued: remove.length };
  });
  // Do not drain provider work here; the independent leased runner owns retries.
  // Realtime finalization is bounded and durable cleanup remains committed even if it fails.
  if (result.notices.length)
    await finalizeEndedStreamsPostCommit(result.notices, { drain: false });
  return {
    ended: result.notices.length,
    queued: result.queued,
    providerFailures,
  };
}

/** Expiry has its own priority page: no historical backlog or provider outage can postpone it. */
export async function expireLiveStreams(db: CirclesDatabase, now = new Date()) {
  const candidates = await db
    .select(maintenanceColumns)
    .from(streams)
    .where(
      and(
        eq(streams.status, "live"),
        or(
          lte(streams.lastHeartbeatAt, new Date(now.getTime() - HOST_LEASE_MS)),
          and(
            isNull(streams.readyAt),
            lte(
              streams.createdAt,
              new Date(now.getTime() - HOST_SETUP_DEADLINE_MS),
            ),
          ),
        ),
      ),
    )
    .orderBy(asc(streams.lastHeartbeatAt), asc(streams.id))
    .limit(25);
  let ended = 0;
  const deadline = Date.now() + 60_000;
  let examined = 0;
  for (const candidate of candidates) {
    if (Date.now() >= deadline) break;
    ended += (await reconcileOneLiveStream(db, candidate, null)).ended;
    examined++;
  }
  return { examined, ended };
}

export async function reconcileLiveStreams(
  db: CirclesDatabase,
  options: {
    afterStreamId?: number;
    limit?: number;
    configuration?: LiveKitConfiguration | null;
  } = {},
) {
  const after = options.afterStreamId ?? 0;
  if (!Number.isSafeInteger(after) || after < 0)
    throw new Error("Invalid live maintenance cursor.");
  const limit = Math.min(
    LIVE_MAINTENANCE_STREAM_BATCH,
    Math.max(1, Math.floor(options.limit ?? LIVE_MAINTENANCE_STREAM_BATCH)),
  );
  if (!Number.isSafeInteger(limit))
    throw new Error("Invalid live maintenance limit.");
  let config: LiveKitConfiguration | null;
  try {
    config =
      options.configuration === undefined
        ? loadLiveKitConfiguration()
        : options.configuration;
  } catch {
    config = null;
  }
  const candidates = await db
    .select(maintenanceColumns)
    .from(streams)
    .where(
      and(
        gt(streams.id, after),
        or(eq(streams.status, "live"), isNull(streams.cleanupQueuedAt)),
      ),
    )
    .orderBy(asc(streams.id))
    .limit(limit);
  const counts = {
    examined: 0,
    ended: 0,
    queued: 0,
    providerFailures: 0,
    nextCursor: 0,
  };
  const deadline = Date.now() + 60_000;
  for (const candidate of candidates) {
    if (Date.now() >= deadline) break;
    const result = await reconcileOneLiveStream(db, candidate, config);
    counts.examined++;
    counts.ended += result.ended;
    counts.queued += result.queued;
    counts.providerFailures += result.providerFailures;
    counts.nextCursor = candidate.id;
  }
  if (counts.examined === candidates.length && candidates.length < limit)
    counts.nextCursor = 0;
  return counts;
}

/** Parent merges this registry with auth/media jobs; no storage operator capability is needed. */
export function liveMaintenanceJobs() {
  let cursor = 0;
  return [
    {
      name: "liveExpiry" as const,
      intervalMs: LIVE_MAINTENANCE_INTERVAL_MS,
      initialDelayMs: 1_000,
      requiresDeletion: false,
      lockKey: "circles.maintenance.live-expiry.v1",
      async run(db: CirclesDatabase): Promise<Record<string, number | string>> {
        return expireLiveStreams(db);
      },
    },
    {
      name: "liveReconciliation" as const,
      intervalMs: LIVE_MAINTENANCE_INTERVAL_MS,
      initialDelayMs: 1_000,
      requiresDeletion: false,
      lockKey: "circles.maintenance.live-reconciliation.v1",
      async run(db: CirclesDatabase): Promise<Record<string, number | string>> {
        const result = await reconcileLiveStreams(db, {
          afterStreamId: cursor,
        });
        cursor = result.nextCursor;
        return result;
      },
    },
    {
      name: "liveCleanup" as const,
      intervalMs: LIVE_MAINTENANCE_INTERVAL_MS,
      initialDelayMs: 1_000,
      requiresDeletion: false,
      lockKey: "circles.maintenance.live-cleanup.v1",
      async run(db: CirclesDatabase): Promise<Record<string, number | string>> {
        const rearmed = await rearmRecentLiveCleanup(db);
        const result = await drainLiveCleanup(db);
        return {
          ...result,
          rearmed,
          purged: await purgeCompletedLiveCleanup(db),
        };
      },
    },
  ];
}
