# Approval packet: apply migration 0063 to live

Status: APPLIED on 3 Dec 2026, with the owner's approval, as migration version 20261203133355.

- Preflight 1 to 4 passed again just before applying.
- The body md5 after applying was `52a69359c08e179fd19e85c3a63a87e7`, with owner, grant, config and
  `SECURITY DEFINER` unchanged.
- The verification runs (health runs 53 and 54) returned `healthy = true`, with every check true.

The rest of this packet is the plan as it was reviewed before approval.

## Why

Every run of the daily health job since 30 Nov 2026 has recorded `drift_detected`. Two checks fail:

- `required_table_column_shape`
- `sequence_privileges_restricted`

The job, `circles_ops.run_daily_migration_health()` (cron job 7, `circles-app-daily-migration-health`,
03:15), still expects the 27 tables and 20 identity sequences it was written for. Migrations 0034 to
0059 added these:

- 22 tables: accountSuspensions, circleBans, circleMemberAudit, contentTakedowns, devicePushTokens,
  directMessageRequests, liveViewerMutes, mediaDeletionJobs, moderationAppeals, postShares,
  postVideoPosters, rateLimitBuckets, safetyAdminActions, safetyReportAttempts, safetyReports,
  scheduledStreams, teenGraduationChoices, teenGraduationReminders, userAgeRecords,
  userBlockCutoffs, userBlocks, userMutes
- 16 identity sequences
- a `space` column on `circles`, `posts` and `socialUploads` (0037 age spaces)

Nothing is actually wrong. On 3 Dec, read-only checks on live found:

- The runtime role has `USAGE` and `SELECT` on all 36 sequences, and no `UPDATE`.
- anon, authenticated and service_role have no access to any sequence, and nothing is granted to
  PUBLIC.
- The other health checks pass.

## What 0063 changes

It edits the installed function in place, like 0027, rather than replacing it, so it keeps the DB-14
policy contract, marker check, history fallback and cron identity.

| Check key                                                | Before                                        | After                                                                                                 |
| -------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `required_table_column_shape`                            | 27 tables, exact ordered columns, 27 in total | 49 tables, exact ordered columns, 49 in total, and the expected table set must be exact               |
| `sequence_privileges_restricted`                         | exactly 20 sequences                          | exactly 36 sequences (same privilege rules)                                                           |
| identity sequences                                       | 20 `id` identity columns                      | 36 `id` identity columns                                                                              |
| `rls_enabled`                                            | 27 tables                                     | all 49 tables                                                                                         |
| `table_privileges_restricted`                            | 27 tables                                     | also the 22 new tables: exact runtime grants, nothing for anon, authenticated, service_role or PUBLIC |
| `backend_policies_restricted`                            | 27 tables                                     | unchanged, see Known gap                                                                              |
| `expected_app_table_count` (reported value, not a check) | 27                                            | 49                                                                                                    |

The runtime grants it expects for the new tables are the ones the migrations wrote:

- `SELECT, INSERT` only: circleMemberAudit, safetyAdminActions, safetyReportAttempts, userAgeRecords
- `SELECT, INSERT, DELETE`: accountSuspensions, postShares
- `SELECT, INSERT, UPDATE`: safetyReports
- `SELECT, INSERT, UPDATE, DELETE`: the other 15

The check keys and their names are unchanged, so health history and anything that reads it keeps
working.

Safety rails in the file:

- It runs only as `postgres` with `circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'`.
- It refuses unless the installed body is the reviewed live body (md5
  `cb79bdc3473cf886fc86d5d6723f9f52`).
- Every one of its 9 anchors must appear exactly once.
- The new body must hash to `52a69359c08e179fd19e85c3a63a87e7`.
- Afterwards, the owner, `postgres=X/postgres` grant, `SECURITY DEFINER` and `search_path=pg_catalog`
  must be unchanged.
- It writes no application data, and its locks time out after 2s.

## Evidence

The disposable cluster used PostgreSQL 18, because 17 can't be installed on this sandbox's Ubuntu
26.04. CI still uses 17.

**Rehearsal on a disposable cluster:**

1. The exact live function definition was loaded, then 0063 was applied.
2. The resulting body md5 was `52a69359…`, with owner, grants, `SECURITY DEFINER` and `search_path`
   unchanged.
3. A second run refused ("baseline body is not the reviewed live body").
4. A run without the approval setting refused.
5. The rollback file restored md5 `cb79bdc3…` with the same metadata, and 0063 then applied again
   cleanly.

**Read-only checks against the live catalog:** each changed check was run as a plain `SELECT`, with
no function call and no writes.

| Check               | Old logic on live             | New logic on live |
| ------------------- | ----------------------------- | ----------------- |
| shape               | `false` (the current failure) | `true`            |
| sequence privileges | `false` (the current failure) | `true`            |
| RLS                 | `true`                        | `true`            |
| table privileges    | `true`                        | `true`            |
| identity sequences  | `true`                        | `true`            |

The four preflight queries below were also run read-only on live on 3 Dec 2026, at about 12:45.
Each returned the expected result, and the last three job runs (1 to 3 Dec) failed on shape and
sequences only.

As negative controls, removing one column from a shape row turned shape `false`, and changing one
expected grant turned table privileges `false`.

**Static tests:**

- `tests/daily-health-contract-0063.test.ts` checks the 49-table set and ordered columns against
  `scripts/recover-api.mjs` and the Drizzle schemas. contentTakedowns.source is a documented
  exception: 0045 added it with `ALTER TABLE`, so it is physically last.
- The same test checks the 36 identity sequences against the Drizzle identity columns, and the
  runtime grants against every `GRANT` and `REVOKE` in migrations 0000 to 0062.
- `operations/tests/apply-0063-approval.node.mjs` checks this packet.

## Preflight (read-only, run first, record the output)

1. The installed body is the reviewed one. It must return `cb79bdc3473cf886fc86d5d6723f9f52`,
   `postgres=X/postgres`, `{search_path=pg_catalog}` and `true`. If the md5 differs, stop: someone
   changed the function, and 0063 has to be regenerated.

       select md5(prosrc), array_to_string(proacl, ','), proconfig, prosecdef
       from pg_proc where oid = 'circles_ops.run_daily_migration_health()'::regprocedure;

2. The catalog still has 49 application tables and 36 sequences:

       select count(*) filter (where relkind in ('r','p')) as tables,
              count(*) filter (where relkind = 'S') as sequences
       from pg_class where relnamespace = 'circles_app'::regnamespace;

3. The latest runs still fail only on the two expected checks:

       select ran_at, healthy, error_code,
              checks->>'required_table_column_shape' as shape,
              checks->>'sequence_privileges_restricted' as sequences
       from circles_ops.health_runs order by ran_at desc limit 3;

4. The cron job is in place and not running right now (avoid 03:10 to 03:20):

       select jobid, jobname, schedule, active from cron.job where jobid = 7;

## Apply

1. Preflight 1 to 4 recorded and reviewed by the owner.
2. Apply `operations/migrations/0063_circles_ops_health_contract_refresh.sql` as one file in a
   postgres session. It sets the approval flag and runs in a single transaction.
3. Repeat preflight 1. The md5 must now be `52a69359c08e179fd19e85c3a63a87e7`, with the same grant,
   config and `true`.

## Verification

- Either run `select * from circles_ops.run_daily_migration_health();` once as postgres, which writes
  one `health_runs` row, or wait for the 03:15 run. It must return `healthy = true` and no
  `error_code`.
- `/api/ready` returns the same status as before.

## Rollback

`operations/proposals/0063-rollback-run_daily_migration_health.sql` restores the exact pre-0063
definition captured from live on 3 Dec 2026. It has been rehearsed. After a rollback, the job reports
`drift_detected` again.

## Known gap (follow-up, not in this packet)

`backend_policies_restricted` still compares policies for the original 27 tables only. Live has a
deny policy for anon and authenticated, plus a runtime policy, on each of the 22 new tables. Adding
them needs `POLICY_CONTRACT_VARIANTS` in `scripts/circles-database-security-contract.mjs` extended
first, because the DB-14 check is generated from it.

## Stop conditions

Stop and report if any of these happens:

- Preflight 1 returns a different md5 or metadata.
- Preflight 2 is not 49 and 36.
- The file raises any exception.
- The verification run is not healthy.
- `/api/ready` changes.

A raised exception rolls the whole transaction back, so nothing is left half-applied.
