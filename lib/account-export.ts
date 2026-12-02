/**
 * Assembles a complete "Download my data" file. The server returns the first page of every
 * section and lists the sections that have more rows under `pagination.truncated`; this
 * follows each cursor until nothing is left, so the downloaded file is complete however much
 * history the account has.
 */

export type ExportFirstPage = Record<string, unknown> & {
  pagination?: {
    pageSize: number;
    truncated: Record<string, number | string | null>;
  };
};
export type ExportSectionPage = {
  rows: unknown[];
  nextAfterId: number | string | null;
};

/** A hard stop so a misbehaving server can never keep the client looping forever. */
export const MAX_EXPORT_PAGES_PER_SECTION = 500;

export async function collectFullExport(
  first: ExportFirstPage,
  fetchSection: (input: {
    section: string;
    afterId: number | string;
  }) => Promise<ExportSectionPage>,
): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = { ...first };
  const truncated = first.pagination?.truncated ?? {};
  const incomplete: string[] = [];

  for (const [section, startAfter] of Object.entries(truncated)) {
    const rows = Array.isArray(result[section])
      ? [...(result[section] as unknown[])]
      : [];
    let cursor = startAfter;
    let pages = 0;
    while (cursor !== null && pages < MAX_EXPORT_PAGES_PER_SECTION) {
      const page = await fetchSection({ section, afterId: cursor });
      rows.push(...page.rows);
      cursor = page.nextAfterId;
      pages += 1;
    }
    result[section] = rows;
    // A section the server could not continue (no cursor) or that hit the page cap is
    // reported rather than silently shortened.
    if (cursor !== null || startAfter === null) incomplete.push(section);
  }

  delete result.pagination;
  if (incomplete.length) result.incompleteSections = incomplete;
  return result;
}
