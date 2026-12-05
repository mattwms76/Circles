import { and, asc, eq, gt, isNull, lte } from "drizzle-orm";
import { scheduledStreams } from "../drizzle/live-schema";
import {
  lockLiveCircleAccess,
  assertCurrentLiveHostRole,
} from "./live-service-locks";
import {
  LIVE_SCHEDULE_MIN_AHEAD_MS,
  LIVE_SCHEDULE_MAX_AHEAD_MS,
} from "../shared/live-scheduling";
import { notifyUserPush } from "./push-notifications";
import { requireDb } from "./require-db";
import { apiError } from "./api-error";

/** The host is reminded this long before the start time. */
export const SCHEDULE_REMINDER_LEAD_MS = 15 * 60 * 1000;
/** A stream must be scheduled at least this far ahead, so a reminder can actually fire. */
export const SCHEDULE_MIN_AHEAD_MS = LIVE_SCHEDULE_MIN_AHEAD_MS;
/** Schedules further out than this are refused, so a forgotten one cannot linger for years. */
export const SCHEDULE_MAX_AHEAD_MS = LIVE_SCHEDULE_MAX_AHEAD_MS;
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
    const access = await lockLiveCircleAccess(
      tx,
      hostId,
      input.circleId ?? null,
    );
    assertCurrentLiveHostRole(access);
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
 * started live stream so it leaves the upcoming list and never sends a late reminder.
 * Missing schema/permissions must fail closed, not quietly drop the claimed linkage.
 */
export async function markScheduledStreamStarted(
  tx: Parameters<
    Parameters<Awaited<ReturnType<typeof requireDb>>["transaction"]>[0]
  >[0],
  hostId: number,
  circleId: number | null,
  streamId: number,
  now: Date = new Date(),
  selected?: { id: number; title: string },
): Promise<void> {
  const [upcoming] = await tx
    .select({ id: scheduledStreams.id })
    .from(scheduledStreams)
    .where(
      and(
        eq(scheduledStreams.hostId, hostId),
        ...(selected
          ? [
              eq(scheduledStreams.id, selected.id),
              eq(scheduledStreams.title, selected.title),
            ]
          : []),
        circleId === null
          ? isNull(scheduledStreams.circleId)
          : eq(scheduledStreams.circleId, circleId),
        isNull(scheduledStreams.cancelledAt),
        isNull(scheduledStreams.startedStreamId),
        gt(scheduledStreams.startsAt, new Date(now.getTime() - STALE_AFTER_MS)),
        lte(
          scheduledStreams.startsAt,
          new Date(now.getTime() + STALE_AFTER_MS),
        ),
      ),
    )
    .orderBy(asc(scheduledStreams.startsAt))
    .limit(1)
    .for("update");
  if (!upcoming) {
    if (selected)
      apiError(
        "PRECONDITION_FAILED",
        "This schedule is no longer available to start.",
      );
    return;
  }
  await tx
    .update(scheduledStreams)
    .set({ startedStreamId: streamId })
    .where(
      and(
        eq(scheduledStreams.id, upcoming.id),
        isNull(scheduledStreams.startedStreamId),
        isNull(scheduledStreams.cancelledAt),
      ),
    );
}
