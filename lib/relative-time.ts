/**
 * Compact relative timestamps for feed rows, chat bubbles and moderation history.
 *
 * Sub-minute and future timestamps both render as "now". A future timestamp can
 * only come from clock skew between this device and the server; rendering the
 * absolute delta would show a message aging backwards once the clock catches up,
 * so ahead-of-now is clamped instead.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function formatRelativeTime(
  date: string | number | Date,
  now = Date.now(),
): string {
  const value = new Date(date).getTime();
  if (!Number.isFinite(value)) return "now";

  const elapsed = Math.max(0, now - value);
  if (elapsed < MINUTE_MS) return "now";
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}m`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)}h`;
  return `${Math.floor(elapsed / DAY_MS)}d`;
}
