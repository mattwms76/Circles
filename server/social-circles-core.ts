/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { circles, memberships } from "../drizzle/schema";
import {
  circleCategoryStoredValues,
  normalizeCircleCategory,
} from "../shared/circle-categories";
import {
  CIRCLE_HOME_ID_MAX,
  CIRCLE_HOME_RULE_MAX,
  CIRCLE_HOME_RULES_MAX,
  CIRCLE_HOME_WELCOME_MAX,
  circleHomeRuleKey,
  circleHomeTextLength,
  type CircleHomePinInput,
  type CircleHomeTextInput,
} from "../shared/circle-home";
import type { Circle } from "../shared/social";
import { assertCircleInViewerSpace, circleInViewerSpaceSql } from "./age-space";
import { apiError } from "./api-error";
import type {
  CircleDateIdCursor,
  CursorPage,
  Database,
  SocialTransaction,
} from "./social-core";
import {
  countValue,
  escapeSearchLikePattern,
  isApprovedCircleRole,
  membershipRoleWithDb,
  readCircleById,
  requireDb,
  socialPageLimit,
} from "./social-core";

export function normalizeCircleHomeId(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > CIRCLE_HOME_ID_MAX
  ) {
    apiError("BAD_REQUEST", "Invalid circle home identifier");
  }
  return value;
}

export function normalizeCircleHomeTextInput(
  input: CircleHomeTextInput,
): CircleHomeTextInput {
  const circleId = normalizeCircleHomeId(input.circleId);
  if (typeof input.welcomeMessage !== "string") {
    apiError("BAD_REQUEST", "Welcome message must be plain text");
  }
  const welcomeMessage = input.welcomeMessage.trim();
  if (circleHomeTextLength(welcomeMessage) > CIRCLE_HOME_WELCOME_MAX) {
    apiError("BAD_REQUEST", "Welcome message is too long");
  }
  if (
    !Array.isArray(input.rules) ||
    input.rules.length > CIRCLE_HOME_RULES_MAX
  ) {
    apiError("BAD_REQUEST", "Too many circle rules");
  }

  const seenRules = new Set<string>();
  const rules = input.rules.map((rule) => {
    if (typeof rule !== "string") {
      apiError("BAD_REQUEST", "Circle rules must be plain text");
    }
    if (/[\r\n]/.test(rule)) {
      apiError("BAD_REQUEST", "Circle rules must be single-line");
    }
    const normalized = rule.trim();
    if (
      !normalized ||
      circleHomeTextLength(normalized) > CIRCLE_HOME_RULE_MAX
    ) {
      apiError("BAD_REQUEST", "Circle rule is blank or too long");
    }
    const duplicateKey = circleHomeRuleKey(normalized);
    if (seenRules.has(duplicateKey)) {
      apiError("BAD_REQUEST", "Circle rules must be unique");
    }
    seenRules.add(duplicateKey);
    return normalized;
  });

  return { circleId, welcomeMessage, rules };
}

export function normalizeCircleHomePinInput(
  input: CircleHomePinInput,
): CircleHomePinInput {
  const circleId = normalizeCircleHomeId(input.circleId);
  if (input.postId === null) return { circleId, postId: null };
  return { circleId, postId: normalizeCircleHomeId(input.postId) };
}

export async function circleRowOrThrow(
  db: Database | SocialTransaction,
  circleId: number,
) {
  return readCircleById(db, circleId);
}

export async function circleOutputWithDb(
  db: Database,
  circleId: number,
  viewerId: number | null = null,
): Promise<Circle> {
  const circle = await circleRowOrThrow(db, circleId);
  await assertCircleInViewerSpace(db, viewerId, circle);
  const [membershipRole, memberCount] = await Promise.all([
    membershipRoleWithDb(db, viewerId, circle.id),
    db
      .select({ total: sql<number>`count(*)` })
      .from(memberships)
      .where(
        and(
          eq(memberships.circleId, circle.id),
          inArray(memberships.role, ["owner", "moderator", "member"]),
        ),
      ),
  ]);

  return {
    id: circle.id,
    name: circle.name,
    description: circle.description,
    category: circle.category,
    image: circle.image,
    color: circle.color,
    memberCount: countValue(memberCount[0]?.total),
    ownerId: circle.ownerId,
    privacy: circle.privacy,
    paused: circle.paused,
    ...(viewerId
      ? { role: membershipRole, joined: isApprovedCircleRole(membershipRole) }
      : {}),
  };
}

/**
 * Exact category match. A known category also matches its older stored spellings; anything
 * else is compared as given, never as a LIKE pattern, so `%` or `_` cannot widen the filter.
 */
export function circleCategoryFilterSql(value: string): SQL {
  const category = normalizeCircleCategory(value);
  return category
    ? inArray(circles.category, circleCategoryStoredValues(category))
    : eq(circles.category, value.trim());
}

export async function listCircles(
  viewerId: number | null,
  filters: { search?: string; category?: string },
): Promise<Circle[]> {
  const db = await requireDb();
  const clauses: SQL[] = [];
  if (filters.search?.trim()) {
    const needle = `%${escapeSearchLikePattern(filters.search.trim())}%`;
    clauses.push(
      or(ilike(circles.name, needle), ilike(circles.description, needle))!,
    );
  }
  if (filters.category?.trim())
    clauses.push(circleCategoryFilterSql(filters.category));
  clauses.push(circleInViewerSpaceSql(viewerId, circles.space));
  const rows = await db
    .select({ id: circles.id })
    .from(circles)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(circles.createdAt), asc(circles.name))
    .limit(100);
  return Promise.all(
    rows.map((circle) => circleOutputWithDb(db, circle.id, viewerId)),
  );
}

export async function getCircle(
  viewerId: number | null,
  circleId: number,
): Promise<Circle> {
  const db = await requireDb();
  return circleOutputWithDb(db, circleId, viewerId);
}

export async function listCirclesPage(
  viewerId: number | null,
  filters: {
    search?: string;
    category?: string;
    /** Limits the directory to the authenticated viewer's approved memberships. */
    joinedOnly?: boolean;
    cursor?: CircleDateIdCursor;
    limit?: number;
  },
): Promise<CursorPage<Circle, CircleDateIdCursor>> {
  if (filters.joinedOnly && !viewerId) {
    return { items: [], nextCursor: null, hasMore: false };
  }
  const db = await requireDb();
  const clauses: SQL[] = [];
  if (filters.search?.trim()) {
    const needle = `%${escapeSearchLikePattern(filters.search.trim())}%`;
    clauses.push(
      or(ilike(circles.name, needle), ilike(circles.description, needle))!,
    );
  }
  if (filters.category?.trim()) {
    clauses.push(circleCategoryFilterSql(filters.category));
  }
  clauses.push(circleInViewerSpaceSql(viewerId, circles.space));
  if (filters.joinedOnly) {
    // `viewerId` comes only from the request context. A pending application remains a
    // discoverable private-circle teaser in the unfiltered directory, but is not a joined circle.
    clauses.push(
      sql`exists (
        select 1 from ${memberships}
        where ${memberships.circleId} = ${circles.id}
          and ${memberships.userId} = ${viewerId}
          and ${memberships.role} in ('owner', 'moderator', 'member')
      )`,
    );
  }
  if (filters.cursor) {
    const cursorCreatedAt = filters.cursor.createdAtExact
      ? sql`${filters.cursor.createdAtExact}::timestamptz`
      : filters.cursor.createdAt;
    clauses.push(
      or(
        lt(circles.createdAt, cursorCreatedAt),
        and(
          eq(circles.createdAt, cursorCreatedAt),
          lt(circles.id, filters.cursor.id),
        ),
      )!,
    );
  }
  const limit = socialPageLimit(filters.limit);
  // The page key does not need the 0062 pause flag. Selecting it would fail on fixtures
  // that predate that column; circleOutput reloads the row and supplies paused.
  const { paused: _pauseColumn, ...circlePageColumns } =
    getTableColumns(circles);
  const rows = await db
    .select({
      ...circlePageColumns,
      preciseCreatedAt: sql<string>`to_char(${circles.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(circles)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(circles.createdAt), desc(circles.id))
    .limit(limit + 1);
  const pageRows = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const last = pageRows[pageRows.length - 1];
  return {
    items: await Promise.all(
      pageRows.map((circle) => circleOutputWithDb(db, circle.id, viewerId)),
    ),
    nextCursor:
      hasMore && last
        ? {
            createdAt: last.createdAt,
            id: last.id,
            ...(last.preciseCreatedAt
              ? { createdAtExact: last.preciseCreatedAt }
              : {}),
          }
        : null,
    hasMore,
  };
}
