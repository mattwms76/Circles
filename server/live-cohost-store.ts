/**
 * Co-host rows (migration 0078). Probes for the table and no-ops until an owner
 * applies it, so unmigrated databases keep the single-host live path.
 */
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { activeHostLeases, liveCoHosts } from "../drizzle/live-schema";
import { HOST_LEASE_MS } from "./live-limits";
import type { LiveReadDatabase } from "./live-service-rules";

const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export const LIVE_COHOST_CAP = 3;
export const LIVE_COHOST_OPEN_STATUSES = ["invited", "active"] as const;

export function resetLiveCohostSchemaProbe(): void {
  readyProbe = null;
}

export async function liveCohostsReady(db: LiveReadDatabase): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS) {
    return false;
  }
  const result = await db.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regclass('circles_app."liveCoHosts"') is not null as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

export async function releaseLiveCohosts(
  db: LiveReadDatabase,
  streamIds: readonly number[],
  now = new Date(),
): Promise<void> {
  if (!streamIds.length || !(await liveCohostsReady(db))) return;
  const open = await db
    .select({ userId: liveCoHosts.userId })
    .from(liveCoHosts)
    .where(
      and(
        inArray(liveCoHosts.streamId, [...streamIds]),
        inArray(liveCoHosts.status, [...LIVE_COHOST_OPEN_STATUSES]),
      ),
    );
  await db
    .update(liveCoHosts)
    .set({ status: "left", leftAt: now })
    .where(
      and(
        inArray(liveCoHosts.streamId, [...streamIds]),
        inArray(liveCoHosts.status, [...LIVE_COHOST_OPEN_STATUSES]),
      ),
    );
  const userIds = [...new Set(open.map((row) => row.userId))];
  if (!userIds.length) return;
  await db
    .update(activeHostLeases)
    .set({ streamId: null, lastHeartbeatAt: null })
    .where(
      and(
        inArray(activeHostLeases.hostId, userIds),
        inArray(activeHostLeases.streamId, [...streamIds]),
      ),
    );
}

/** Marks one active co-host left when their LiveKit session actually left. */
export async function markCohostLeft(
  db: LiveReadDatabase,
  streamId: number,
  userId: number,
  generation: number,
  now = new Date(),
): Promise<"cohost-left" | "stale"> {
  if (!(await liveCohostsReady(db))) return "stale";
  const [row] = await db
    .update(liveCoHosts)
    .set({ status: "left", leftAt: now })
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.userId, userId),
        eq(liveCoHosts.generation, generation),
        eq(liveCoHosts.status, "active"),
        isNull(liveCoHosts.leftAt),
      ),
    )
    .returning({ userId: liveCoHosts.userId });
  if (!row) return "stale";
  await db
    .update(activeHostLeases)
    .set({ streamId: null, lastHeartbeatAt: null })
    .where(
      and(
        eq(activeHostLeases.hostId, userId),
        eq(activeHostLeases.streamId, streamId),
      ),
    );
  return "cohost-left";
}

/**
 * Binds an active co-host's generation to the viewer join generation so a
 * delayed webhook for an older session is a no-op. Returns whether this
 * person is an active co-host.
 */
export async function syncCohostOnJoin(
  db: LiveReadDatabase,
  streamId: number,
  userId: number,
  generation: number,
  now: Date,
): Promise<boolean> {
  if (!(await liveCohostsReady(db))) return false;
  const [row] = await db
    .update(liveCoHosts)
    .set({ generation, lastHeartbeatAt: now })
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.userId, userId),
        eq(liveCoHosts.status, "active"),
        isNull(liveCoHosts.leftAt),
      ),
    )
    .returning({ userId: liveCoHosts.userId });
  return row !== undefined;
}

export async function touchCohostHeartbeat(
  db: LiveReadDatabase,
  streamId: number,
  userId: number,
  generation: number,
  now: Date,
): Promise<"renewed" | "absent" | "replaced"> {
  if (!(await liveCohostsReady(db))) return "absent";
  const [row] = await db
    .select({ generation: liveCoHosts.generation })
    .from(liveCoHosts)
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.userId, userId),
        eq(liveCoHosts.status, "active"),
        isNull(liveCoHosts.leftAt),
      ),
    )
    .limit(1);
  if (!row) return "absent";
  if (row.generation !== generation) return "replaced";
  await db
    .update(liveCoHosts)
    .set({ lastHeartbeatAt: now })
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.userId, userId),
        eq(liveCoHosts.generation, generation),
        eq(liveCoHosts.status, "active"),
      ),
    );
  await db
    .update(activeHostLeases)
    .set({ streamId, lastHeartbeatAt: now })
    .where(eq(activeHostLeases.hostId, userId));
  return "renewed";
}

/** Drops co-hosts whose own lease expired. The room continues for everyone else. */
export async function expireStaleCohosts(
  db: LiveReadDatabase,
  streamId: number,
  now: Date,
): Promise<number[]> {
  if (!(await liveCohostsReady(db))) return [];
  const cutoff = new Date(now.getTime() - HOST_LEASE_MS);
  const stale = await db
    .update(liveCoHosts)
    .set({ status: "left", leftAt: now })
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.status, "active"),
        or(
          isNull(liveCoHosts.lastHeartbeatAt),
          lt(liveCoHosts.lastHeartbeatAt, cutoff),
        ),
      ),
    )
    .returning({ userId: liveCoHosts.userId });
  if (!stale.length) return [];
  const userIds = stale.map((row) => row.userId);
  await db
    .update(activeHostLeases)
    .set({ streamId: null, lastHeartbeatAt: null })
    .where(
      and(
        inArray(activeHostLeases.hostId, userIds),
        eq(activeHostLeases.streamId, streamId),
      ),
    );
  return userIds;
}

export async function activeCohostGenerations(
  db: LiveReadDatabase,
  streamId: number,
): Promise<Map<number, number>> {
  if (!(await liveCohostsReady(db))) return new Map();
  const rows = await db
    .select({
      userId: liveCoHosts.userId,
      generation: liveCoHosts.generation,
    })
    .from(liveCoHosts)
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.status, "active"),
        isNull(liveCoHosts.leftAt),
      ),
    );
  return new Map(rows.map((row) => [row.userId, row.generation]));
}

export async function activePublisherRole(
  db: LiveReadDatabase,
  streamId: number,
  hostId: number | null,
  userId: number,
): Promise<"host" | "cohost" | null> {
  if (hostId !== null && hostId === userId) return "host";
  if (!(await liveCohostsReady(db))) return null;
  const [row] = await db
    .select({ userId: liveCoHosts.userId })
    .from(liveCoHosts)
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.userId, userId),
        eq(liveCoHosts.status, "active"),
        isNull(liveCoHosts.leftAt),
      ),
    )
    .limit(1);
  return row ? "cohost" : null;
}

export async function releaseOneCohost(
  db: LiveReadDatabase,
  streamId: number,
  userId: number,
  status: "left" | "removed" | "declined",
  now = new Date(),
  from: readonly ("invited" | "active")[] = LIVE_COHOST_OPEN_STATUSES,
): Promise<boolean> {
  if (!(await liveCohostsReady(db))) return false;
  const [row] = await db
    .update(liveCoHosts)
    .set({ status, leftAt: now })
    .where(
      and(
        eq(liveCoHosts.streamId, streamId),
        eq(liveCoHosts.userId, userId),
        inArray(liveCoHosts.status, [...from]),
      ),
    )
    .returning({ userId: liveCoHosts.userId });
  if (!row) return false;
  await db
    .update(activeHostLeases)
    .set({ streamId: null, lastHeartbeatAt: null })
    .where(
      and(
        eq(activeHostLeases.hostId, userId),
        eq(activeHostLeases.streamId, streamId),
      ),
    );
  return true;
}
