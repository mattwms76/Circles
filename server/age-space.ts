import { TRPCError } from "@trpc/server";
import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import {
  accountSuspensions,
  contentTakedowns,
  userAgeRecords,
  userBlocks,
  type TakedownTargetType,
} from "../drizzle/safety-schema";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { ADULT_AGE, MINIMUM_ACCOUNT_AGE, type AgeBand } from "../shared/age";
import { securityControlsArmed } from "./_core/strict-runtime";

type Db = CirclesDatabase | CirclesTransaction;

/**
 * The SQL twin of `ageBandForAge(completedYears(...))` in shared/age.ts. Bands are derived on every
 * read from the stored date of birth, so nobody needs to run a job when a teen turns 18.
 * `current_date` is evaluated in the database session time zone (UTC on Supabase).
 */
export function ageBandSql(dateOfBirth: SQLWrapper | SQL): SQL<AgeBand | null> {
  return sql<AgeBand | null>`(case
    when ${dateOfBirth} is null then null
    when ${dateOfBirth} <= (current_date - make_interval(years => ${sql.raw(String(ADULT_AGE))}))::date then 'adult'
    when ${dateOfBirth} <= (current_date - make_interval(years => ${sql.raw(String(MINIMUM_ACCOUNT_AGE))}))::date then 'teen'
    else null
  end)`;
}

/**
 * Self-declared ages open Teen and Adult Space only on a local process with no
 * verifier configured. Requiring a verified age, configuring an age-verifier
 * URL, or arming security controls grants access only for a verified record.
 * Armed controls are production, and any process pointed at Supabase cloud.
 */
export function selfDeclaredAgeAccessEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  // The compared flag value is a boolean switch, not a credential.
  if (env.CIRCLES_REQUIRE_VERIFIED_AGE === "true") return false; // pragma: allowlist secret
  if (env.CIRCLES_AGE_VERIFIER_URL?.trim()) return false;
  return !securityControlsArmed(env);
}

/** Age records that grant social access. Verified always counts; self-declared only in the opt-in. */
export function eligibleAgeRecord(
  alias: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): SQL {
  const a = sql.raw(alias);
  const statuses = selfDeclaredAgeAccessEnabled(env)
    ? sql`'self_declared', 'verified'`
    : sql`'verified'`;
  return sql`${a}."status" = 'accepted'
    and ${a}."verificationStatus" in (${statuses})
    and ${a}."dateOfBirth" is not null`;
}

/**
 * The author's age band on the UTC calendar date `at`, not their band today.
 * Teen-era posts, stories and uploads stay out of Adult Space after a birthday.
 */
export function ageBandAtSql(
  dateOfBirth: SQLWrapper | SQL,
  at: SQLWrapper | SQL,
): SQL<AgeBand | null> {
  return sql<AgeBand | null>`(case
    when ${dateOfBirth} is null then null
    when ${dateOfBirth} <= ((${at} at time zone 'UTC')::date - make_interval(years => ${sql.raw(String(ADULT_AGE))}))::date then 'adult'
    when ${dateOfBirth} <= ((${at} at time zone 'UTC')::date - make_interval(years => ${sql.raw(String(MINIMUM_ACCOUNT_AGE))}))::date then 'teen'
    else null
  end)`;
}

/**
 * True when this object belongs in the viewer's current space. A stored creation
 * space wins. A NULL space (not yet backfilled) uses the author's date of birth
 * on the day the object was created, and fails closed when that band is unknown.
 */
export function contentInViewerSpaceSql(
  viewerId: number | null,
  authorId: SQLWrapper | SQL,
  createdAt: SQLWrapper | SQL,
  storedSpace: SQLWrapper | SQL,
): SQL {
  if (viewerId === null) return sql`false`;
  return sql`(case
    when (${storedSpace})::varchar is not null then (${storedSpace})::varchar = ${viewerAgeBandSql(viewerId)}
    else (
      select ${ageBandAtSql(sql.raw('creation_age."dateOfBirth"'), createdAt)} = ${viewerAgeBandSql(viewerId)}
      from ${userAgeRecords} as creation_age
      where creation_age."userId" = ${authorId}
        and creation_age."dateOfBirth" is not null
    )
  end)`;
}

function ageBandOfAlias(alias: string): SQL {
  return ageBandSql(sql.raw(`${alias}."dateOfBirth"`));
}

/**
 * The viewer's current band as a scalar subquery (null when they have no eligible record). The
 * viewer is given as a SQL reference (for example a column of a candidate-recipient set), so
 * batch audience checks share this one definition.
 */
function viewerRefAgeBandSql(viewerRef: SQL): SQL<AgeBand | null> {
  return sql<AgeBand | null>`(
    select ${ageBandOfAlias("viewer_age")}
    from ${userAgeRecords} as viewer_age
    where viewer_age."userId" = ${viewerRef}
      and ${eligibleAgeRecord("viewer_age")}
      and not exists (
        select 1 from ${accountSuspensions} as viewer_suspension
        where viewer_suspension."userId" = ${viewerRef}
      )
  )`;
}

/** The viewer's current band for a bound viewer id (null when anonymous or ineligible). */
export function viewerAgeBandSql(viewerId: number | null): SQL<AgeBand | null> {
  if (viewerId === null) return sql<AgeBand | null>`null::text`;
  return viewerRefAgeBandSql(sql`${viewerId}::integer`);
}

/**
 * True when `userId` belongs to the same age space as the viewer, neither has blocked the other
 * and `userId` is not suspended. Anonymous viewers, suspended viewers and anyone without an
 * eligible age record see nobody (fail closed).
 * This is the one predicate every people-, post-, comment-, message- and live-reading query uses.
 */
export function viewerCanSeeUserSql(
  viewerId: number | null,
  userId: SQLWrapper | SQL,
): SQL {
  if (viewerId === null) return sql`false`;
  return viewerRefCanSeeUserSql(sql`${viewerId}::integer`, userId);
}

/** `viewerCanSeeUserSql` for a viewer given as a SQL reference rather than a bound id. */
export function viewerRefCanSeeUserSql(
  viewerRef: SQL,
  userId: SQLWrapper | SQL,
): SQL {
  return sql`(exists (
    select 1
    from ${userAgeRecords} as target_age
    where target_age."userId" = ${userId}
      and ${eligibleAgeRecord("target_age")}
      and ${ageBandOfAlias("target_age")} = ${viewerRefAgeBandSql(viewerRef)}
  ) and not exists (
    select 1
    from ${userBlocks} as block_pair
    where (block_pair."blockerId" = ${viewerRef} and block_pair."blockedId" = ${userId})
       or (block_pair."blockerId" = ${userId} and block_pair."blockedId" = ${viewerRef})
  ) and not exists (
    select 1 from ${accountSuspensions} as target_suspension
    where target_suspension."userId" = ${userId}
  ))`;
}

/** True unless a platform admin has taken this content down. Applies to everyone, authors too. */
export function notTakenDownSql(
  targetType: TakedownTargetType,
  targetId: SQLWrapper | SQL,
): SQL {
  return sql`not exists (
    select 1 from ${contentTakedowns} as takedown
    where takedown."targetType" = ${targetType} and takedown."targetId" = ${targetId}
  )`;
}

export async function isTakenDown(
  db: Db,
  targetType: TakedownTargetType,
  targetId: number,
): Promise<boolean> {
  const rows = await db
    .select({ id: contentTakedowns.id })
    .from(contentTakedowns)
    .where(
      and(
        eq(contentTakedowns.targetType, targetType),
        eq(contentTakedowns.targetId, targetId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** True when a circle belongs to the viewer's space. Circles without a space are never visible. */
export function circleInViewerSpaceSql(
  viewerId: number | null,
  circleSpace: SQLWrapper | SQL,
): SQL {
  if (viewerId === null) return sql`false`;
  return circleInViewerRefSpaceSql(sql`${viewerId}::integer`, circleSpace);
}

/** `circleInViewerSpaceSql` for a viewer given as a SQL reference rather than a bound id. */
export function circleInViewerRefSpaceSql(
  viewerRef: SQL,
  circleSpace: SQLWrapper | SQL,
): SQL {
  return sql`(${circleSpace} is not null and ${circleSpace} = ${viewerRefAgeBandSql(viewerRef)})`;
}

type ViewerAgeState = {
  status: "required" | "pending_verification" | "refused" | "accepted";
  band: AgeBand | null;
};

type AgeStateRow = {
  status: string | null;
  verificationStatus: string | null;
  band: string | null;
};

/** Pure mapping from an age-record row to the viewer's state; fails closed on bad data. */
export function ageStateFromRow(
  row: AgeStateRow | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): ViewerAgeState {
  if (!row || row.status === null) return { status: "required", band: null };
  if (row.status !== "accepted") return { status: "refused", band: null };
  if (row.verificationStatus === "pending") {
    return { status: "pending_verification", band: null };
  }
  const grantsAccess =
    row.verificationStatus === "verified" ||
    (row.verificationStatus === "self_declared" &&
      selfDeclaredAgeAccessEnabled(env));
  if (!grantsAccess) return { status: "pending_verification", band: null };
  // A stored date of birth that no longer yields a band can only mean bad data; fail closed.
  if (row.band !== "teen" && row.band !== "adult") {
    return { status: "refused", band: null };
  }
  return { status: "accepted", band: row.band };
}

/** Reads the viewer's age state with the band derived in SQL (same clock as every filter). */
async function readViewerAgeState(
  db: Db,
  userId: number,
): Promise<ViewerAgeState> {
  const rows = await db
    .select({
      status: userAgeRecords.status,
      verificationStatus: userAgeRecords.verificationStatus,
      band: ageBandSql(userAgeRecords.dateOfBirth),
    })
    .from(userAgeRecords)
    .where(eq(userAgeRecords.userId, userId))
    .limit(1);
  return ageStateFromRow(rows[0]);
}

/**
 * Suspension and age state in ONE round trip. Every signed-in social request needs both before
 * it can do anything, and they used to be two separate queries.
 */
export async function readViewerAccess(
  db: Db,
  userId: number,
): Promise<ViewerAgeState & { suspended: boolean }> {
  const result = await db.execute(sql`
    select
      exists (select 1 from ${accountSuspensions} as access_suspension
              where access_suspension."userId" = ${userId}::integer) as suspended,
      access_age."status" as "status",
      access_age."verificationStatus" as "verificationStatus",
      ${ageBandOfAlias("access_age")} as band
    from (select ${userId}::integer as id) as access_user
    left join ${userAgeRecords} as access_age on access_age."userId" = access_user.id
  `);
  const row = result.rows[0] as
    (AgeStateRow & { suspended: boolean }) | undefined;
  return { ...ageStateFromRow(row), suspended: row?.suspended === true };
}

export async function viewerAgeBand(
  db: Db,
  userId: number,
): Promise<AgeBand | null> {
  return (await readViewerAgeState(db, userId)).band;
}

function hidden(message: string): never {
  // NOT_FOUND rather than FORBIDDEN: a person in the other space must not learn the target exists.
  throw new TRPCError({ code: "NOT_FOUND", message });
}

/** Single-target check used by writes (follow, DM, live join) and exact-id reads. */
export async function isUserVisibleToViewer(
  db: Db,
  viewerId: number | null,
  targetUserId: number,
): Promise<boolean> {
  if (viewerId === null) return false;
  const rows = await db.execute(
    sql`select ${viewerCanSeeUserSql(viewerId, sql`${targetUserId}::integer`)} as visible`,
  );
  return (rows.rows[0] as { visible?: boolean } | undefined)?.visible === true;
}

/**
 * Same current age band, ignoring blocks. Block and mute lists must not use
 * viewerCanSeeUserSql: that predicate treats every block as invisible, which
 * would hide the list of people you blocked. A block in the other space is
 * not the same band, so those names stay hidden.
 */
export async function viewerSharesAgeSpace(
  db: Db,
  viewerId: number,
  targetUserId: number,
): Promise<boolean> {
  const rows = await db.execute(sql`
    select exists (
      select 1
      from ${userAgeRecords} as target_age
      where target_age."userId" = ${targetUserId}::integer
        and ${eligibleAgeRecord("target_age")}
        and ${ageBandOfAlias("target_age")} = ${viewerAgeBandSql(viewerId)}
    ) as shares
  `);
  return (rows.rows[0] as { shares?: boolean } | undefined)?.shares === true;
}

/**
 * Batch form of `isUserVisibleToViewer` for one target and many viewers, in a single round trip
 * (used to decide who may be notified about something `targetUserId` wrote). Returns the ids of
 * the viewers who can see the target; anyone not returned cannot.
 */
export async function viewersWhoCanSeeUser(
  db: Db,
  viewerIds: number[],
  targetUserId: number,
): Promise<Set<number>> {
  const unique = [...new Set(viewerIds)];
  if (!unique.length) return new Set();
  const perViewer = unique.map(
    (viewerId) =>
      sql`select ${viewerId}::integer as "viewerId", ${viewerCanSeeUserSql(viewerId, sql`${targetUserId}::integer`)} as visible`,
  );
  const result = await db.execute(sql.join(perViewer, sql` union all `));
  const visible = new Set<number>();
  for (const row of result.rows as { viewerId: number; visible: boolean }[]) {
    if (row.visible === true) visible.add(Number(row.viewerId));
  }
  return visible;
}

/** Hides an object created in the other age space, including from its own author. */
export async function assertContentInViewerSpace(
  db: Db,
  viewerId: number | null,
  content: { authorId: number; createdAt: Date; space: string | null },
  message: string,
): Promise<void> {
  const result = await db.execute<{ ok: boolean | null }>(sql`
    select ${contentInViewerSpaceSql(
      viewerId,
      sql`${content.authorId}::integer`,
      sql`${content.createdAt}::timestamptz`,
      sql`${content.space}::varchar`,
    )} as ok
  `);
  if (result.rows[0]?.ok !== true) hidden(message);
}

export async function assertUserVisibleToViewer(
  db: Db,
  viewerId: number | null,
  targetUserId: number,
  message = "Profile not found",
): Promise<void> {
  if (viewerId !== null && viewerId === targetUserId) return;
  if (!(await isUserVisibleToViewer(db, viewerId, targetUserId)))
    hidden(message);
}

export async function isCircleSpaceVisibleToViewer(
  db: Db,
  viewerId: number | null,
  circleSpace: string | null,
): Promise<boolean> {
  if (viewerId === null || circleSpace === null) return false;
  const band = await viewerAgeBand(db, viewerId);
  return band !== null && band === circleSpace;
}

export async function assertCircleInViewerSpace(
  db: Db,
  viewerId: number | null,
  circle: { space: string | null },
  message = "Circle not found",
): Promise<void> {
  if (!(await isCircleSpaceVisibleToViewer(db, viewerId, circle.space))) {
    hidden(message);
  }
}
