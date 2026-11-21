/** Exact grouping follows the runtime locale; counts are never abbreviated. */
export function formatModerationReportCount(
  count: number,
  locale?: string,
): string {
  return new Intl.NumberFormat(locale).format(count);
}
