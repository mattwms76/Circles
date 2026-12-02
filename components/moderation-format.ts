import { getFormattingLocale } from "../lib/i18n";

/** Exact grouping follows the app locale (or an explicit one); counts are never abbreviated. */
export function formatModerationReportCount(
  count: number,
  locale?: string,
): string {
  return new Intl.NumberFormat(locale ?? getFormattingLocale()).format(count);
}
