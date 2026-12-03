# Backend database audit, 30 Nov 2026

Scope: the repository's migrations (`drizzle/postgres/0000_circles_app.sql` plus
`operations/migrations/*.sql`) and Drizzle models. Method: a disposable PostgreSQL 17 cluster with
Supabase's built-in roles and the admin roles created, then the baseline and migrations replayed in
order. Live production was not read, because no approved read-only credential exists.

Migration `0022` (prepared, not applied) and `0051` (awaiting owner approval) were excluded from the
replay. The catalog checks below cover the schema that did build.

## Findings

| #   | Severity | Finding                                                                                                                                                                                                                                                    | Recommended fix                                                                                                                                                                                     |
| --- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | High     | `0016_audit_remediation.sql` does not parse. Inside the `$drop_receipt_pkey$` block it uses a dotted alias, `AS ordinality.key(attnum, ord)`, which PostgreSQL rejects. (An earlier version of this report blamed a stray `$`; that was wrong.)            | Installed history must not be rewritten. See `operations/proposals/0016-ordinality-alias-repair.md`: a live check needs the owner's deploy record, because the database cannot show which text ran. |
| 2   | High     | Prepared `0022` refused to run on a fresh build. Migrations `0015` and `0018` create `post_publish_receipts_pkey` on `id`, and `0022`'s guard rejects that key. `0016`'s own comment says the `id` key is the correct later state.                         | Decide the canonical receipt key. Likely retire `0022`, or rewrite it as a new migration that matches the `id` key.                                                                                 |
| 3   | High     | Server code writes `devicePushTokens.installationSecretHash` and `pushEnabled` on every push registration (`server/push-notifications.ts`). Those columns exist only after `0051`. Deploying the server first breaks push registration.                    | Make "apply `0051`, then deploy" an enforced gate, not just a runbook step.                                                                                                                         |
| 4   | Medium   | Two migration numbers are used twice: `0016_audit_remediation` and `0016_circles_validate_constraints`, and `0017_circles_dedicated_app_login` and `0017_member_features`. Ordering depends on filename sort.                                              | Renumber only in new, future migrations. Document the existing order in the manifest.                                                                                                               |
| 5   | Medium   | 16 foreign keys have no index leading on their column, including `reports.reporterId`, `comments.authorId`, `circleBans.bannedBy`, `moderationCases.subjectUserId`, and `safetyReports.subjectUserId`. User deletes cascade through these with full scans. | An additive index migration, prepared and rehearsed on a disposable cluster.                                                                                                                        |
| 6   | Medium   | `streams.hostId` is created `NOT VALID` on a fresh build.                                                                                                                                                                                                  | Confirm on live that a later migration validated it.                                                                                                                                                |
| 7   | Low      | `circles_ops.health_runs` has RLS enabled but not forced, so the table owner bypasses it.                                                                                                                                                                  | Confirm this is intended for an operations table owned by the migration role.                                                                                                                       |
| 8   | Info     | A fresh replay can't fully reproduce production. It needs `pg_cron`, a database named `postgres`, and prior live state for several guards (`DB-02`, `DB-08`, `DB-09`, legacy contract checks).                                                             | Live catalog comparison needs read-only access, which is the Phase 3 blocker.                                                                                                                       |

## What passed

- Every `circles_*` table has RLS enabled and at least one policy.
- No table grants anything to `PUBLIC`, `anon`, or `authenticated`.
- No `SECURITY DEFINER` function in a `circles*` schema lacks a pinned `search_path`.
- Every Drizzle model column exists in the built database, except the two `0051` columns (finding 3).
- The extra tables are intentional: private helper schemas (`circles_auth`, `circles_identity`,
  `circles_ops`, `circles_retention`) and the legacy `circles_publish.devicePushTokens`, documented
  in `drizzle/member-features-schema.ts`.

## Not done

- No live database was read or changed.
- No migration was applied, edited, or renumbered.

## Resolutions (branch `fix/db-audit-findings`)

| #   | Resolution                                                                                                                                                               | Status                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| 1   | Corrected alias verified; proposal written. `0016` left unedited (installed).                                                                                            | Verified; owner decision                         |
| 2   | `0022` rewritten as a retired guard that changes nothing. The `id` key and the unique constraint are checked, and the file refuses if either is missing.                 | Verified twice on the rehearsal cluster          |
| 3   | Push registration and unregistration return a retryable `SERVICE_UNAVAILABLE` when the `0051` columns are missing, instead of a raw SQL error.                           | Tested (push suites, 14 passing)                 |
| 4   | `operations/migrations/SEQUENCE.md` documents the two duplicate pairs and the rules for new files. A test fails on any new duplicate.                                    | Tested                                           |
| 5   | `0052_circles_fk_covering_indexes.sql` adds 16 indexes with `CREATE INDEX CONCURRENTLY IF NOT EXISTS`.                                                                   | Prepared; rehearsed twice; 0 keys left unindexed |
| 6   | `0053_circles_validate_stream_host_fk.sql` validates the constraint only after an orphan check. `NOT VALID` was deliberate in `0044`, and new rows are already enforced. | Prepared; rehearsed; orphan refusal exercised    |
| 7   | `0054_circles_health_runs_force_rls.sql` forces RLS. The health job still writes after forcing (row count 1 to 2).                                                       | Prepared; rehearsed twice                        |

The orphan refusal branch in `0053` was exercised: with one orphan row, it stopped and changed nothing,
and the rolled-back test left no residue. Live application of `0052` to `0054` needs owner approval.

## Renumbering, 3 Dec 2026

Main had already used `0052` to `0059` by the time this branch was rebased, so the prepared files
were renumbered before any of them ran:

| Prepared as                                | Now                                        | Change                                                                                                                                                                               |
| ------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0052_circles_fk_covering_indexes.sql`     | `0060_circles_fk_covering_indexes.sql`     | Cut from 16 indexes to 6. Main's `0055_circles_fk_covering_indexes.sql` already covers the other 10 foreign keys on the same columns, so keeping them would build duplicate indexes. |
| `0053_circles_validate_stream_host_fk.sql` | `0061_circles_validate_stream_host_fk.sql` | Renumbered only                                                                                                                                                                      |
| `0054_circles_health_runs_force_rls.sql`   | `0062_circles_health_runs_force_rls.sql`   | Renumbered only                                                                                                                                                                      |

The rehearsal could not build `0016`, so it could not see `circles_pinned_post_same_circle_idx`
(`"pinnedPostId", id`). If that index exists on live, it already covers `circles."pinnedPostId"`.
The approval packet, `operations/proposals/apply-0060-0062-approval.md`, has a read-only preflight
that lists any index already leading on each of the 6 columns, and that statement is skipped.

On 3 Dec 2026 that preflight found a valid index already leading on all 6 columns, so `0060` was
retired without being applied. It is kept as a read-only check. `0061` and `0062` were applied.
