# Approval packet: apply migrations 0060 to 0062 to live

Status: APPLIED on 3 Dec 2026, with the owner's approval, after the read-only preflight below.

- 0061 was applied as migration version 20261203122307.
- 0062 was applied as migration version 20261203122330.
- 0060 was not applied. The preflight found a valid index already leading on each of its 6
  columns, so it would only have built duplicates. It is now `RETIRED`, kept as a read-only check
  that changes nothing.

The rest of this packet is the plan as it was reviewed before approval.

Rehearsed on disposable PostgreSQL 17 clusters only (see `docs/database-audit-2026-11-30.md`).

These files were prepared as 0052 to 0054 on 30 Nov 2026 and renumbered on 3 Dec 2026, because main
had already used 0052 to 0059. The index file was also cut from 16 indexes to 6: main's
`0055_circles_fk_covering_indexes.sql` already covers the other 10 foreign keys on the same columns.

## What each migration does

| File                                       | Effect                                                                 | Lock behaviour                                                                | Rollback                                                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `0060_circles_fk_covering_indexes.sql`     | Adds up to 6 covering indexes on foreign keys that 0055 does not cover | `CREATE INDEX CONCURRENTLY`, one statement per autocommit run; no write block | `DROP INDEX CONCURRENTLY <name>` for each index the file created                                                               |
| `0061_circles_validate_stream_host_fk.sql` | Validates `live_stream_host_history_fkey`                              | `VALIDATE CONSTRAINT`: reads and writes continue                              | Not reversible in place. Drop the constraint and re-add it `NOT VALID`; the row check is then gone, so only do this with cause |
| `0062_circles_health_runs_force_rls.sql`   | Forces row-level security on `circles_ops.health_runs`                 | Brief catalog lock                                                            | `ALTER TABLE circles_ops.health_runs NO FORCE ROW LEVEL SECURITY`                                                              |

The 6 indexes in 0060:

| Index                               | Table and column                                  |
| ----------------------------------- | ------------------------------------------------- |
| `circles_pinnedPostId_idx`          | `circles_app.circles ("pinnedPostId")`            |
| `comments_authorId_idx`             | `circles_app.comments ("authorId")`               |
| `moderationCases_subjectUserId_idx` | `circles_app."moderationCases" ("subjectUserId")` |
| `reports_reporterId_idx`            | `circles_app.reports ("reporterId")`              |
| `circlePrompts_updatedBy_idx`       | `circles_publish."circlePrompts" ("updatedBy")`   |
| `promptPosts_circleId_idx`          | `circles_publish."promptPosts" ("circleId")`      |

## Preflight (read-only, run first, record the output)

1. Confirm 0055 is in place, so the 10 foreign keys this packet no longer covers are indexed. All
   10 names must be listed. If any is missing, stop: 0055 needs its own approval first.

       select indexname from pg_indexes
       where schemaname = 'circles_app'
         and indexname = any(array['account_suspensions_suspended_by_idx', 'circle_bans_banned_by_idx', 'circle_member_audit_actor_id_idx', 'content_takedowns_taken_down_by_idx', 'moderation_appeals_author_id_idx', 'moderation_appeals_decided_by_id_idx', 'safety_admin_actions_admin_id_idx', 'safety_reports_reviewed_by_idx', 'safety_reports_subject_user_id_idx', 'streams_host_id_idx']);

2. Confirm none of the 6 indexes from 0060 exists yet, so a rerun does not hide a partial state.
   The result must be empty before apply:

       select indexname from pg_indexes
       where schemaname in ('circles_app', 'circles_publish')
         and indexname = any(array['circles_pinnedPostId_idx', 'comments_authorId_idx', 'moderationCases_subjectUserId_idx', 'reports_reporterId_idx', 'circlePrompts_updatedBy_idx', 'promptPosts_circleId_idx']);

3. List any existing index that already leads on one of the 6 columns. Skip the 0060 statement for
   every column listed here, so no duplicate index is built. `circles."pinnedPostId"` is expected
   to appear if `0016` built `circles_pinned_post_same_circle_idx ("pinnedPostId", id)` on live.

       select c.relname as table_name, a.attname as leading_column, i.indexrelid::regclass as index_name
       from pg_index i
       join pg_class c on c.oid = i.indrelid
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
       where (n.nspname, c.relname, a.attname) in (
         ('circles_app', 'circles', 'pinnedPostId'),
         ('circles_app', 'comments', 'authorId'),
         ('circles_app', 'moderationCases', 'subjectUserId'),
         ('circles_app', 'reports', 'reporterId'),
         ('circles_publish', 'circlePrompts', 'updatedBy'),
         ('circles_publish', 'promptPosts', 'circleId')
       );

4. Confirm 0061 is safe. The orphan count must be `0`. If it is not, stop: the file would refuse,
   and the rows need an owner decision first.

       select count(*) from circles_app.streams s
       where s."hostId" is not null
         and not exists (select 1 from circles_app.users u where u.id = s."hostId");

5. Confirm 0062 has its policy, and that `health_runs` is not forced yet:

       select polname from pg_policy where polrelid = 'circles_ops.health_runs'::regclass;
       select relforcerowsecurity from pg_class where oid = 'circles_ops.health_runs'::regclass;

   The policy `circles_ops_health_runs_postgres_admin_policy` must be listed, and the second query
   must return `false`.

6. Confirm no invalid indexes are present from an earlier partial run:

       select indexrelid::regclass from pg_index where not indisvalid;

   The result must be empty.

## Apply order

1. Preflight 1 to 6 recorded and reviewed by the owner.
2. Apply 0060 one statement at a time in an owner session that sets
   `circles.dbpolicy_approval`, skipping any column listed by preflight 3. Check `pg_index` for
   `indisvalid` after each index.
3. Apply 0061. Confirm `convalidated = true` for `live_stream_host_history_fkey`.
4. Apply 0062. Confirm `relforcerowsecurity = true`, then confirm the daily health job completes one
   run and writes a `circles_ops.health_runs` row.

## Verification after each step

- Application health: `/api/ready` returns the same status as before the step.
- Foreign-key deletes: a rehearsed user delete on a staging copy completes without a sequential scan
  on the referencing table (`EXPLAIN` shows an index scan).

## Stop conditions

Stop and report if any of these happens: preflight 1 lists fewer than 10 indexes; preflight 4
returns more than `0`; an index is left `INVALID`; the health job fails after 0062; `/api/ready`
changes.
