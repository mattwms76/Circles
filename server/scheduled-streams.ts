import { and, asc, eq, gt, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { scheduledStreams } from "../drizzle/live-schema";
import { circles, memberships, profiles } from "../drizzle/schema";
import {
  assertCircleInViewerSpace,
  circleInViewerSpaceSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { notifyUserPush } from "./push-notifications";
import { requireDb } from "./require-db";
import { isLiveCircleParticipantRole } from "../shared/live-peer-authority";
import { apiError } from "./api-error";

/** The host is reminded this long before the start time. */
export const SCHEDULE_REMINDER_LEAD_MS = 15 * 60 * 1000;
/** A stream must be scheduled at least this far ahead, so a reminder can actually fire. */
export const SCHEDULE_MIN_AHEAD_MS = 5 * 60 * 1000;
/** Schedules further out than this are refused, so a forgotten one cannot linger for years. */
export const SCHEDULE_MAX_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
/** A reminder for a start time more than a day past is never sent late. */
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export type ScheduleInput = {
  title: string;
  startsAt: string;
  circleId?: number | null;
};

/** Pure: the start time must sit inside the allowed window from now. */
export function scheduleStartIsAllowed(startsAt: Date, now: Date): boolean {
  const ahead = startsAt.getTime() - now.getTime();
  return ahead >= SCHEDULE_MIN_AHEAD_MS && ahead <= SCHEDULE_MAX_AHEAD_MS;
}

/** Pure: a schedule is due for its reminder inside the lead window, and not if it is stale. */
export function scheduleReminderIsDue(startsAt: Date, now: Date): boolean {
  const start = startsAt.getTime();
  const t = now.getTime();
  return t >= start - SCHEDULE_REMINDER_LEAD_MS && t < start + STALE_AFTER_MS;
}

export async function scheduleStream(
  hostId: number,
  input: ScheduleInput,
  now: Date = new Date(),
) {
  const title = input.title.trim();
  if (!title) apiError("BAD_REQUEST", "Give the stream a title.");
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) {
    apiError("BAD_REQUEST", "Pick a valid start time.");
  }
  if (!scheduleStartIsAllowed(startsAt, now)) {
    apiError(
      "BAD_REQUEST",
      "Schedule a stream at least 5 minutes and at most 30 days ahead.",
    );
  }

  const db = await requireDb();
  return db.transaction(async (tx) => {
    if (input.circleId != null) {
      const [circle] = await tx
        .select({ id: circles.id, space: circles.space })
        .from(circles)
        .where(eq(circles.id, input.circleId))
        .limit(1);
      if (!circle) apiError("NOT_FOUND", "Circle not found.");
      // The host must be in the circle's age space, the same rule every circle read uses.
      await assertCircleInViewerSpace(tx, hostId, circle);
      const [membership] = await tx
        .select({ role: memberships.role })
        .from(memberships)
        .where(
          and(
            eq(memberships.circleId, input.circleId),
            eq(memberships.userId, hostId),
          ),
        )
        .limit(1);
      if (!isLiveCircleParticipantRole(membership?.role)) {
        apiError("FORBIDDEN", "Only circle members can host there.");
      }
    }
    const [row] = await tx
      .insert(scheduledStreams)
      .values({
        hostId,
        circleId: input.circleId ?? null,
        title,
        startsAt,
      })
      .returning();
    return row;
  });
}

/** Host-only: cancel an upcoming schedule. A stream already started cannot be cancelled here. */
export async function cancelScheduledStream(hostId: number, id: number) {
  const db = await requireDb();
  const [row] = await db
    .update(scheduledStreams)
    .set({ cancelledAt: new Date() })
    .where(
      and(
        eq(scheduledStreams.id, id),
        eq(scheduledStreams.hostId, hostId),
        isNull(scheduledStreams.cancelledAt),
        isNull(scheduledStreams.startedStreamId),
      ),
    )
    .returning({ id: scheduledStreams.id });
  if (!row) apiError("NOT_FOUND", "Scheduled stream not found.");
  return { success: true } as const;
}

/** The host's own upcoming schedules, soonest first. */
export async function listUpcomingScheduledStreams(
  hostId: number,
  now: Date = new Date(),
) {
  const db = await requireDb();
  return db
    .select()
    .from(scheduledStreams)
    .where(
      and(
        eq(scheduledStreams.hostId, hostId),
        isNull(scheduledStreams.cancelledAt),
        isNull(scheduledStreams.startedStreamId),
        gt(scheduledStreams.startsAt, new Date(now.getTime() - STALE_AFTER_MS)),
      ),
    )
    .orderBy(asc(scheduledStreams.startsAt))
    .limit(50);
}

/**
 * Upcoming streams other people scheduled in circles the viewer belongs to, soonest first, so an
 * audience can see what is coming. Hosts the viewer cannot see (blocked either way) are left out.
 */
export async function listCircleScheduledStreams(
  viewerId: number,
  now: Date = new Date(),
) {
  const db = await requireDb();
  return db
    .select({
      id: scheduledStreams.id,
      title: scheduledStreams.title,
      startsAt: scheduledStreams.startsAt,
      circleId: scheduledStreams.circleId,
      circleName: circles.name,
      hostId: scheduledStreams.hostId,
      hostName: profiles.name,
    })
    .from(scheduledStreams)
    .innerJoin(
      memberships,
      and(
        eq(memberships.circleId, scheduledStreams.circleId),
        eq(memberships.userId, viewerId),
        inArray(memberships.role, ["owner", "moderator", "member"]),
      ),
    )
    .innerJoin(circles, eq(circles.id, scheduledStreams.circleId))
    .innerJoin(profiles, eq(profiles.userId, scheduledStreams.hostId))
    .where(
      and(
        ne(scheduledStreams.hostId, viewerId),
        isNull(scheduledStreams.cancelledAt),
        isNull(scheduledStreams.startedStreamId),
        gt(scheduledStreams.startsAt, new Date(now.getTime() - 60 * 60 * 1000)),
        circleInViewerSpaceSql(viewerId, circles.space),
        viewerCanSeeUserSql(viewerId, scheduledStreams.hostId),
      ),
    )
    .orderBy(asc(scheduledStreams.startsAt))
    .limit(20);
}

/**
 * The reminder job. Each due schedule is claimed by setting reminderSentAt in one conditional
 * update, and only the run that wins the claim sends the push. Overlapping runs, retries, and
 * restarts therefore cannot remind the host twice.
 */
export async function sendDueScheduleReminders(now: Date = new Date()) {
  const db = await requireDb();
  const due = await db
    .select({
      id: scheduledStreams.id,
      startsAt: scheduledStreams.startsAt,
    })
    .from(scheduledStreams)
    .where(
      and(
        isNull(scheduledStreams.reminderSentAt),
        isNull(scheduledStreams.cancelledAt),
        isNull(scheduledStreams.startedStreamId),
        lte(
          scheduledStreams.startsAt,
          new Date(now.getTime() + SCHEDULE_REMINDER_LEAD_MS),
        ),
        gt(scheduledStreams.startsAt, new Date(now.getTime() - STALE_AFTER_MS)),
      ),
    )
    .limit(100);

  let sent = 0;
  for (const candidate of due) {
    if (!scheduleReminderIsDue(candidate.startsAt, now)) continue;
    const [claimed] = await db
      .update(scheduledStreams)
      .set({ reminderSentAt: now })
      .where(
        and(
          eq(scheduledStreams.id, candidate.id),
          isNull(scheduledStreams.reminderSentAt),
          isNull(scheduledStreams.cancelledAt),
          isNull(scheduledStreams.startedStreamId),
        ),
      )
      .returning({
        id: scheduledStreams.id,
        hostId: scheduledStreams.hostId,
        title: scheduledStreams.title,
      });
    if (!claimed) continue;
    await notifyUserPush(claimed.hostId, {
      title: "Your live stream starts soon",
      body: `"${claimed.title}" starts in 15 minutes. Go live when you're ready.`,
      data: {
        kind: "scheduled_stream_reminder",
        streamScheduleId: String(claimed.id),
      },
    });
    sent += 1;
  }
  return { sent } as const;
}

/**
 * Links the host's soonest unstarted schedule (in the same circle or global scope) to the newly
 * started live stream so it leaves the upcoming list and never sends a late reminder. Runs in a
 * savepoint so fixtures without migration 0052 are unaffected.
 */
export async function markScheduledStreamStarted(
  tx: Parameters<
    Parameters<Awaited<ReturnType<typeof requireDb>>["transaction"]>[0]
  >[0],
  hostId: number,
  circleId: number | null,
  streamId: number,
  now: Date = new Date(),
): Promise<void> {
  try {
    await tx.transaction(async (savepoint) => {
      const [upcoming] = await savepoint
        .select({ id: scheduledStreams.id })
        .from(scheduledStreams)
        .where(
          and(
            eq(scheduledStreams.hostId, hostId),
            // A schedule with no circle is open scope, so it also links to a stream the host
            // starts inside a circle; a circle schedule only links to its own circle.
            circleId === null
              ? isNull(scheduledStreams.circleId)
              : or(
                  isNull(scheduledStreams.circleId),
                  eq(scheduledStreams.circleId, circleId),
                ),
            isNull(scheduledStreams.cancelledAt),
            isNull(scheduledStreams.startedStreamId),
            gt(
              scheduledStreams.startsAt,
              new Date(now.getTime() - STALE_AFTER_MS),
            ),
            lte(
              scheduledStreams.startsAt,
              new Date(now.getTime() + STALE_AFTER_MS),
            ),
          ),
        )
        .orderBy(asc(scheduledStreams.startsAt))
        .limit(1);
      if (!upcoming) return;
      await savepoint
        .update(scheduledStreams)
        .set({ startedStreamId: streamId })
        .where(
          and(
            eq(scheduledStreams.id, upcoming.id),
            isNull(scheduledStreams.startedStreamId),
          ),
        );
    });
  } catch {
    // Optional table (0052) in minimal test fixtures.
  }
}
