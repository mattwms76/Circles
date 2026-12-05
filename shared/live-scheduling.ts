/** Inputs stay compatible with live.schedule/create; the API remains scope authority. */
export type LiveScheduleScope = Readonly<{ circleId: number | null }>;
export type OwnLiveSchedule = Readonly<{
  id: number;
  title: string;
  startsAt: Date | string;
  circleId: number | null;
}>;
export const LIVE_SCHEDULE_MIN_AHEAD_MS = 5 * 60_000;
export const LIVE_SCHEDULE_MAX_AHEAD_MS = 30 * 24 * 60 * 60_000;

export function liveScheduleScopeInput(scope: LiveScheduleScope): {
  circleId?: number;
} {
  if (scope.circleId === null) return {};
  if (!Number.isSafeInteger(scope.circleId) || scope.circleId <= 0)
    throw new Error("Invalid live schedule scope.");
  return { circleId: scope.circleId };
}

/** A selected own schedule cannot silently start in a newly selected circle/global scope. */
export function liveScheduledStartInput(
  schedule: OwnLiveSchedule,
  selectedScope: LiveScheduleScope,
): { title: string; circleId?: number; scheduledStreamId: number } {
  if (schedule.circleId !== selectedScope.circleId)
    throw new Error("Live schedule scope changed.");
  if (!Number.isSafeInteger(schedule.id) || schedule.id <= 0)
    throw new Error("Invalid live schedule.");
  return {
    title: schedule.title,
    ...liveScheduleScopeInput(selectedScope),
    scheduledStreamId: schedule.id,
  };
}
