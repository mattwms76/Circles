import { and, eq, gt, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { liveViewers, streams } from "../drizzle/live-schema";
import { circles, memberships } from "../drizzle/schema";
import {
  circleInViewerRefSpaceSql,
  notTakenDownSql,
  viewerRefCanSeeUserSql,
} from "./age-space";
import { VIEWER_LEASE_MS } from "./live-limits";
import type { RealtimeAudience } from "./realtime-bus";
import { requireDb } from "./require-db";
import { APPROVED_ROLES } from "./social-core";

/**
 * Upper bound on recipients one audience resolution may return. Candidates are this instance's
 * connected subscribers, which the SSE admission caps at MAX_REALTIME_STREAMS_TOTAL per process;
 * this limit fails closed if that ever changes.
 */
export const MAX_LIVE_REALTIME_RECIPIENTS = 2_000;

/** Only positive safe integers are ever interpolated into the candidate array literal. */
export function normalizeRealtimeCandidates(
  candidateUserIds: readonly number[],
): number[] {
  const unique = new Set<number>();
  for (const id of candidateUserIds) {
    if (Number.isSafeInteger(id) && id > 0) unique.add(id);
    if (unique.size >= MAX_LIVE_REALTIME_RECIPIENTS) break;
  }
  return [...unique];
}

const candidate = sql`candidate.id`;

/** Viewer may read the stream's circle: same space, and public or an approved member. */
function candidateCanReadStreamCircleSql(): SQL {
  return sql`(${streams.circleId} is null or exists (
    select 1 from ${circles}
    where ${circles.id} = ${streams.circleId}
      and ${circleInViewerRefSpaceSql(candidate, circles.space)}
      and (${circles.privacy} = 'public' or exists (
        select 1 from ${memberships}
        where ${memberships.circleId} = ${circles.id}
          and ${memberships.userId} = ${candidate}
          and ${inArray(memberships.role, [...APPROVED_ROLES])}
      ))
  ))`;
}

/**
 * Who of `candidateUserIds` may hear about this audience. This is the authorization boundary for
 * realtime live hints, built from the same predicates the live queries use:
 *
 *  - live_stream: the host, plus viewers holding a current lease (not left, seen within the
 *    viewer lease window) who can still see the host and read the stream's circle. With an
 *    `actorId`, recipients who cannot see the actor (blocks, space, suspension) are dropped.
 *  - live_discovery: the host, plus anyone who can see the host and read the stream's circle,
 *    for streams that have been ready (an unready stream was never discoverable).
 *
 * Taken-down streams reach nobody. The event itself carries no content, so a stale or racing
 * decision can at worst trigger a refetch that the authorized query answers correctly.
 */
export async function resolveLiveRealtimeAudience(
  audience: RealtimeAudience,
  candidateUserIds: readonly number[],
  now = Date.now(),
): Promise<number[]> {
  const candidates = normalizeRealtimeCandidates(candidateUserIds);
  if (candidates.length === 0) return [];
  const db = await requireDb();
  const candidateArray = `{${candidates.join(",")}}`;

  const audienceCondition =
    audience.type === "live_stream"
      ? sql`(${candidate} = ${streams.hostId} or (
          exists (
            select 1 from ${liveViewers}
            where ${and(
              eq(liveViewers.streamId, streams.id),
              isNull(liveViewers.leftAt),
              gt(liveViewers.lastSeenAt, new Date(now - VIEWER_LEASE_MS)),
            )}
              and ${liveViewers.userId} = ${candidate}
          )
          and ${viewerRefCanSeeUserSql(candidate, streams.hostId)}
          and ${candidateCanReadStreamCircleSql()}
        ))`
      : sql`(${candidate} = ${streams.hostId} or (
          ${streams.readyAt} is not null
          and ${viewerRefCanSeeUserSql(candidate, streams.hostId)}
          and ${candidateCanReadStreamCircleSql()}
        ))`;

  const actorId =
    audience.type === "live_stream" && audience.actorId !== undefined
      ? audience.actorId
      : null;
  const actorCondition =
    actorId === null
      ? sql`true`
      : sql`(${candidate} = ${actorId}::integer or ${viewerRefCanSeeUserSql(
          candidate,
          sql`${actorId}::integer`,
        )})`;

  const result = await db.execute<{ userId: number }>(sql`
    select candidate.id as "userId"
    from unnest(${candidateArray}::integer[]) as candidate(id)
    cross join ${streams}
    where ${streams.id} = ${audience.streamId}
      and ${streams.hostId} is not null
      and ${notTakenDownSql("live_stream", streams.id)}
      and ${audienceCondition}
      and ${actorCondition}
    order by candidate.id
    limit ${MAX_LIVE_REALTIME_RECIPIENTS}
  `);
  return result.rows
    .map((row) => Number(row.userId))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}
