/**
 * Compact relative timestamps for feed rows, chat bubbles and moderation history.
 *
 * Sub-minute and future timestamps both render as "now". A future timestamp can
 * only come from clock skew between this device and the server; rendering the
 * absolute delta would show a message aging backwards once the clock catches up,
 * so ahead-of-now is clamped instead.
 */

import { formatNumber, t } from "./i18n";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function formatRelativeTime(
  date: string | number | Date,
  now = Date.now(),
): string {
  const value = new Date(date).getTime();
  if (!Number.isFinite(value)) return t("time.now");

  const elapsed = Math.max(0, now - value);
  if (elapsed < MINUTE_MS) return t("time.now");
  if (elapsed < HOUR_MS) return ago("time.minutesAgo", elapsed / MINUTE_MS);
  if (elapsed < DAY_MS) return ago("time.hoursAgo", elapsed / HOUR_MS);
  return ago("time.daysAgo", elapsed / DAY_MS);
}

function ago(
  key: "time.minutesAgo" | "time.hoursAgo" | "time.daysAgo",
  units: number,
): string {
  const count = Math.floor(units);
  return t(key, { count, value: formatNumber(count) });
}
