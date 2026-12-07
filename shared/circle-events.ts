export const CIRCLE_EVENT_TITLE_MAX = 120;
export const CIRCLE_EVENT_DESCRIPTION_MAX = 2_000;
export const CIRCLE_EVENT_LOCATION_MAX = 200;
export const CIRCLE_EVENT_MAX_UPCOMING = 20;
/** Events can be scheduled at most this far ahead. */
export const CIRCLE_EVENT_MAX_DAYS_AHEAD = 366;
/** An event stays listed this long after it starts (it may still be running). */
export const CIRCLE_EVENT_LINGER_HOURS = 3;

export const CIRCLE_EVENT_RSVP_STATUSES = ["going", "maybe", "no"] as const;
export type CircleEventRsvp = (typeof CIRCLE_EVENT_RSVP_STATUSES)[number];

export type CircleEvent = {
  id: number;
  circleId: number;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string | null;
  creatorName: string;
  going: number;
  maybe: number;
  /** The viewer's own reply, or null when they have not answered. */
  mine: CircleEventRsvp | null;
  /** The viewer may delete this event. */
  canManage: boolean;
  /** The viewer is an approved member and may reply. */
  canRsvp: boolean;
};

/**
 * Parses what a person typed into the event form, "2026-12-20 18:30" (local time) or a full ISO
 * string, into a Date. Returns null when it is not a real date.
 */
export function parseEventDateTime(value: string): Date | null {
  const text = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(text);
  const date = match
    ? new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
      )
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
          text,
        )
      ? new Date(text)
      : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  if (match) {
    // new Date rolls 2026-02-31 over to March; reject that.
    if (
      date.getMonth() !== Number(match[2]) - 1 ||
      date.getDate() !== Number(match[3])
    )
      return null;
  }
  return date;
}
