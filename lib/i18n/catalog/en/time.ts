/** Compact relative timestamps (lib/relative-time.ts); `{value}` is the locale-formatted `count`. */
export const time = {
  now: "now",
  minutesAgo: { one: "{value}m", other: "{value}m" },
  hoursAgo: { one: "{value}h", other: "{value}h" },
  daysAgo: { one: "{value}d", other: "{value}d" },
} as const;
