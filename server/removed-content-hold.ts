/**
 * The 90-day hold on removed content (prepared migration 0060, docs/phase1-safety.md).
 *
 * A takedown row with "purgedAt" IS NULL means the content is held: hidden from everyone, still
 * appealable until "purgeAfter", still restorable. After "purgeAfter" (and once no appeal is
 * pending) server/removed-content-purge.ts deletes a removed post for good; held stories are
 * deleted by the database's own story purge. The takedown row stays as a tombstone.
 *
 * Code ships before the owner applies 0060, so every entry point first probes for the column and
 * behaves exactly as before (no hold, no window) until it exists. The probe runs as its own
 * statement, so a missing column never aborts the caller's transaction.
 */
import { and, eq, ne, sql } from "drizzle-orm";
import { integer, timestamp, varchar } from "drizzle-orm/pg-core";
import { circlesApp } from "../drizzle/schema";
import {
  contentTakedowns,
  type TakedownSource,
  type TakedownTargetType,
} from "../drizzle/safety-schema";
import {
  REMOVED_CONTENT_HOLD_DAYS,
  type RemovedContentHold,
} from "../shared/removed-content-hold";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";

type Db = CirclesDatabase | CirclesTransaction;

/**
 * contentTakedowns without the 0060 columns. Drizzle names every declared column in an INSERT,
 * so until 0060 is applied takedowns are written through this narrower view. Writes only; it is
 * deliberately not exported from drizzle/ so schema tooling never sees a second table.
 */
const contentTakedownsBeforeHold = circlesApp.table("contentTakedowns", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  targetType: varchar("targetType", { length: 16 })
    .$type<TakedownTargetType>()
    .notNull(),
  targetId: integer("targetId").notNull(),
  reason: varchar("reason", { length: 500 }).notNull(),
  source: varchar("source", { length: 32 })
    .$type<TakedownSource>()
    .default("admin")
    .notNull(),
  takenDownBy: integer("takenDownBy"),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const REMOVED_CONTENT_PURGED_MESSAGE =
  "This content was permanently deleted after its 90-day hold and can't be restored";
export const APPEAL_WINDOW_CLOSED_MESSAGE =
  "The appeal window for this removal has closed";

/** A missing column is re-checked after this long, so applying 0060 takes effect without a restart. */
const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

/** Test seam: forget the cached probe. */
export function resetRemovedContentHoldProbe(): void {
  readyProbe = null;
}

export async function removedContentHoldReady(db: Db): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = pg_catalog.to_regclass('circles_app."contentTakedowns"')
        and attname = 'purgedAt'
        and not attisdropped
    ) as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

/** Removal time + REMOVED_CONTENT_HOLD_DAYS, on the database clock (matches the column default). */
export function purgeAfterFromNowSql() {
  return sql`(pg_catalog.now() + pg_catalog.make_interval(days => ${REMOVED_CONTENT_HOLD_DAYS}))`;
}

type TakedownValues = {
  targetType: TakedownTargetType;
  targetId: number;
  reason: string;
  source: TakedownSource;
  takenDownBy: number | null;
};

/** Records a removal; removing something already removed changes nothing (its clock included). */
export async function insertTakedownIfAbsent(
  db: Db,
  values: TakedownValues,
): Promise<void> {
  if (await removedContentHoldReady(db)) {
    await db
      .insert(contentTakedowns)
      .values({ ...values, purgeAfter: purgeAfterFromNowSql() })
      .onConflictDoNothing({
        target: [contentTakedowns.targetType, contentTakedowns.targetId],
      });
    return;
  }
  await db
    .insert(contentTakedownsBeforeHold)
    .values(values)
    .onConflictDoNothing({
      target: [
        contentTakedownsBeforeHold.targetType,
        contentTakedownsBeforeHold.targetId,
      ],
    });
}

/**
 * An admin takedown. It takes over a circle or moderator removal (so the admin decision is what
 * stands) but keeps that removal's hold clock: the 90 days run from the first removal. Author
 * deletions and purged tombstones are left as they are.
 */
export async function upsertAdminTakedown(
  db: Db,
  values: Omit<TakedownValues, "source">,
): Promise<void> {
  const set = {
    reason: values.reason,
    source: "admin" as const,
    takenDownBy: values.takenDownBy,
  };
  if (await removedContentHoldReady(db)) {
    await db
      .insert(contentTakedowns)
      .values({
        ...values,
        source: "admin",
        purgeAfter: purgeAfterFromNowSql(),
      })
      .onConflictDoUpdate({
        target: [contentTakedowns.targetType, contentTakedowns.targetId],
        set,
        setWhere: and(
          ne(contentTakedowns.source, "author_deleted"),
          sql`${contentTakedowns.purgedAt} is null`,
        ),
      });
    return;
  }
  await db
    .insert(contentTakedownsBeforeHold)
    .values({ ...values, source: "admin" })
    .onConflictDoUpdate({
      target: [
        contentTakedownsBeforeHold.targetType,
        contentTakedownsBeforeHold.targetId,
      ],
      set,
      setWhere: ne(contentTakedownsBeforeHold.source, "author_deleted"),
    });
}

export type TakedownHoldState =
  | { ready: false }
  | {
      ready: true;
      /** Null when the content has no takedown row (not removed, or restored). */
      hold:
        | (RemovedContentHold & {
            source: TakedownSource;
            /** Held and before "purgeAfter", on the database clock. */
            appealOpen: boolean;
          })
        | null;
    };

/**
 * The hold on one piece of content. `lock` takes the takedown row FOR UPDATE so an appeal and a
 * purge of the same post are serialized.
 */
export async function loadTakedownHold(
  db: Db,
  targetType: TakedownTargetType,
  targetId: number,
  options: { lock?: boolean } = {},
): Promise<TakedownHoldState> {
  if (!(await removedContentHoldReady(db))) return { ready: false };
  const query = db
    .select({
      source: contentTakedowns.source,
      purgeAfter: contentTakedowns.purgeAfter,
      purgedAt: contentTakedowns.purgedAt,
      appealOpen: sql<boolean>`(${contentTakedowns.purgedAt} is null and pg_catalog.now() < ${contentTakedowns.purgeAfter})`,
    })
    .from(contentTakedowns)
    .where(
      and(
        eq(contentTakedowns.targetType, targetType),
        eq(contentTakedowns.targetId, targetId),
      ),
    )
    .limit(1);
  const rows = options.lock ? await query.for("update") : await query;
  const row = rows[0];
  if (!row) return { ready: true, hold: null };
  return {
    ready: true,
    hold: {
      source: row.source,
      purgeAfter: new Date(row.purgeAfter).toISOString(),
      purgedAt: row.purgedAt ? new Date(row.purgedAt).toISOString() : null,
      appealOpen: row.appealOpen === true,
    },
  };
}

/** The hold as the app sees it, or null (no takedown, or 0060 not applied yet). */
export function publicHold(
  state: TakedownHoldState,
): RemovedContentHold | null {
  if (!state.ready || !state.hold) return null;
  return { purgeAfter: state.hold.purgeAfter, purgedAt: state.hold.purgedAt };
}

/** Restores are refused once the content is gone. Locks the takedown row. */
export async function assertTakedownNotPurged(
  db: Db,
  targetType: TakedownTargetType,
  targetId: number,
): Promise<void> {
  const state = await loadTakedownHold(db, targetType, targetId, {
    lock: true,
  });
  if (state.ready && state.hold?.purgedAt) {
    apiError("CONFLICT", REMOVED_CONTENT_PURGED_MESSAGE);
  }
}
