/**
 * Start-time choices for scheduling a live stream. Presets keep the flow identical on web, iOS and
 * Android without a native date picker. Every choice sits inside the server's allowed window
 * (5 minutes to 30 days ahead), so the picker can never offer a time the server will refuse.
 */

export type ScheduleOption = { key: string; label: string; startsAt: Date };

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

/** Today at 20:00 local time, or tomorrow if that has passed or is under an hour away. */
function eveningAfter(now: Date): Date {
  const evening = new Date(now);
  evening.setHours(20, 0, 0, 0);
  if (evening.getTime() - now.getTime() < HOUR) {
    evening.setDate(evening.getDate() + 1);
  }
  return evening;
}

export function scheduleOptions(now: Date = new Date()): ScheduleOption[] {
  const evening = eveningAfter(now);
  const tomorrowSameTime = new Date(now.getTime() + 24 * HOUR);
  tomorrowSameTime.setSeconds(0, 0);
  return [
    {
      key: "30m",
      label: "In 30 minutes",
      startsAt: new Date(now.getTime() + 30 * MIN),
    },
    { key: "1h", label: "In 1 hour", startsAt: new Date(now.getTime() + HOUR) },
    {
      key: "3h",
      label: "In 3 hours",
      startsAt: new Date(now.getTime() + 3 * HOUR),
    },
    {
      key: "evening",
      label:
        evening.getDate() === now.getDate()
          ? "Tonight at 8pm"
          : "Tomorrow at 8pm",
      startsAt: evening,
    },
    {
      key: "tomorrow",
      label: "Tomorrow, same time",
      startsAt: tomorrowSameTime,
    },
  ];
}

/** "Today at 8:00 pm", "Tomorrow at 9:15 am", or "Fri 5 Dec at 7:30 pm". */
export function formatScheduledStart(
  startsAt: Date,
  now: Date = new Date(),
): string {
  const time = startsAt
    .toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    .toLowerCase();
  const day = new Date(startsAt);
  day.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / (24 * HOUR));
  if (days === 0) return `Today at ${time}`;
  if (days === 1) return `Tomorrow at ${time}`;
  const date = startsAt.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${date} at ${time}`;
}
