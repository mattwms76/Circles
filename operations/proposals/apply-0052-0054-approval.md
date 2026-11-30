# Approval packet: apply migrations 0052 to 0054 to live

Status: NOT APPROVED. Nothing here has run against the live database. Each step needs the owner's
written go-ahead, given in the same message as the step's name.

Rehearsed on disposable PostgreSQL 17 clusters only (see `docs/database-audit-2026-11-30.md`).

## What each migration does

| File | Effect | Lock behaviour | Rollback |
|------|--------|----------------|----------|
| `0052_circles_fk_covering_indexes.sql` | Adds 16 covering indexes on foreign keys that have none | `CREATE INDEX CONCURRENTLY`, one statement per autocommit run; no write block | `DROP INDEX CONCURRENTLY <name>` for each index the file created |
| `0053_circles_validate_stream_host_fk.sql` | Validates `live_stream_host_history_fkey` | `VALIDATE CONSTRAINT`: reads and writes continue | Not reversible in place. Drop the constraint and re-add it `NOT VALID`; the row check is then gone, so only do this with cause |
| `0054_circles_health_runs_force_rls.sql` | Forces row-level security on `circles_ops.health_runs` | Brief catalog lock | `ALTER TABLE circles_ops.health_runs NO FORCE ROW LEVEL SECURITY` |

## Preflight (read-only, run first, record the output)

1. Confirm none of the 16 indexes from 0052 exists yet, so a rerun does not hide a partial state.
   The result must be empty before apply:

       select indexname from pg_indexes
       where schemaname in ('circles_app', 'circles_publish')
         and indexname = any(array['accountSuspensions_suspendedBy_idx', 'circleBans_bannedBy_idx', 'circleMemberAudit_actorId_idx', 'circlePrompts_updatedBy_idx', 'circles_pinnedPostId_idx', 'comments_authorId_idx', 'contentTakedowns_takenDownBy_idx', 'moderationAppeals_authorId_idx', 'moderationAppeals_decidedById_idx', 'moderationCases_subjectUserId_idx', 'promptPosts_circleId_idx', 'reports_reporterId_idx', 'safetyAdminActions_adminId_idx', 'safetyReports_reviewedBy_idx', 'safetyReports_subjectUserId_idx', 'streams_hostId_idx']);

2. Confirm 0053 is safe. The orphan count must be `0`. If it is not, stop: the file would refuse,
   and the rows need an owner decision first.

       select count(*) from circles_app.streams s
       where s."hostId" is not null
         and not exists (select 1 from circles_app.users u where u.id = s."hostId");

3. Confirm 0054 has its policy, and that `health_runs` is not forced yet:

       select polname from pg_policy where polrelid = 'circles_ops.health_runs'::regclass;
       select relforcerowsecurity from pg_class where oid = 'circles_ops.health_runs'::regclass;

   The policy `circles_ops_health_runs_postgres_admin_policy` must be listed, and the second query
   must return `false`.

4. Confirm no invalid indexes are present from an earlier partial run:

       select indexrelid::regclass from pg_index where not indisvalid;

   The result must be empty.

## Apply order

1. Preflight 1 to 4 recorded and reviewed by the owner.
2. Apply 0052 one statement at a time in an owner session that sets
   `circles.dbpolicy_approval`. Check `pg_index` for `indisvalid` after each index.
3. Apply 0053. Confirm `convalidated = true` for `live_stream_host_history_fkey`.
4. Apply 0054. Confirm `relforcerowsecurity = true`, then confirm the daily health job completes one
   run and writes a `circles_ops.health_runs` row.

## Verification after each step

- Application health: `/api/ready` returns the same status as before the step.
- Foreign-key deletes: a rehearsed user delete on a staging copy completes without a sequential scan
  on the referencing table (`EXPLAIN` shows an index scan).

## Stop conditions

Stop and report if any of these happens: preflight 2 returns more than `0`; an index is left
`INVALID`; the health job fails after 0054; `/api/ready` changes.
