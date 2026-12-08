import { sql, type SQL } from "drizzle-orm";

type ColumnProbe = {
  execute?: (query: SQL) => Promise<{ rows: unknown[] }>;
};

/**
 * True when the physical column exists, false when it does not, and null when the
 * caller should use the current select. Disposable runners that still apply a
 * pre-0062 catalog set CIRCLES_PRE_0062_FIXTURE=1. Every other process, including
 * production and the current-API tests, names the column so a missing badge or
 * pause column fails closed instead of publishing against an uncertified schema.
 * A catalog probe never references the column, so that fixture does not abort
 * the surrounding transaction.
 */
export async function appColumnInstalled(
  db: ColumnProbe,
  table: string,
  column: string,
): Promise<boolean | null> {
  if (process.env.CIRCLES_PRE_0062_FIXTURE !== "1") return null;
  if (typeof db.execute !== "function") return null;
  const result = await db.execute(sql`
    select exists (
      select 1
      from pg_catalog.pg_attribute attribute
      join pg_catalog.pg_class relation on relation.oid = attribute.attrelid
      join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
      where namespace.nspname = 'circles_app'
        and relation.relname = ${table}
        and attribute.attname = ${column}
        and attribute.attnum > 0
        and not attribute.attisdropped
    ) as present
  `);
  const row = result.rows[0] as { present?: unknown } | undefined;
  return row?.present === true;
}
