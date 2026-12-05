/**
 * Permissive stand-in for server/age-space.ts, used ONLY by pre-existing fake-database unit tests
 * whose subject is something else (locks, pagination, upload lifecycle...). Those fakes cannot
 * answer the age-space queries. Teen/Adult separation, blocking and suspension are tested against
 * the real implementation and real PostgreSQL in tests/phase1-*.test.ts, which never use this.
 */
import { sql, type SQL } from "drizzle-orm";

export const ageBandSql = (): SQL => sql`'adult'`;
export const viewerCanSeeUserSql = (): SQL => sql`true`;
export const circleInViewerSpaceSql = (): SQL => sql`true`;
export const contentInViewerSpaceSql = (): SQL => sql`true`;
export const viewerSharesAgeSpace = async () => true;
export const readViewerAgeState = async () => ({
  status: "accepted" as const,
  band: "adult" as const,
});
export const viewerRefCanSeeUserSql = (): SQL => sql`true`;
export const circleInViewerRefSpaceSql = (): SQL => sql`true`;
export const viewerAgeBand = async () => "adult" as const;
export const isUserVisibleToViewer = async () => true;
export const assertContentInViewerSpace = async () => undefined;
export const assertUserVisibleToViewer = async () => undefined;
export const isCircleSpaceVisibleToViewer = async () => true;
export const assertCircleInViewerSpace = async () => undefined;
export const notTakenDownSql = (): SQL => sql`true`;
export const isTakenDown = async () => false;

/** Mirrors the combined read API for legacy permissive unit fixtures only, never shipped code. */
export const readViewerAccess = async () => ({
  status: "accepted" as const,
  band: "adult" as const,
  suspended: false,
});
