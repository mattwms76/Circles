# Backend database audit, 30 Nov 2026

Scope: the repository's migrations (`drizzle/postgres/0000_circles_app.sql` plus
`operations/migrations/*.sql`) and Drizzle models. Method: a disposable PostgreSQL 17 cluster with
Supabase's built-in roles and the admin roles created, then the baseline and migrations replayed in
order. Live production was not read, because no approved read-only credential exists.

Migration `0022` (prepared, not applied) and `0051` (awaiting owner approval) were excluded from the
replay. The catalog checks below cover the schema that did build.

## Findings

| # | Severity | Finding | Recommended fix |
|---|----------|---------|-----------------|
| 1 | High | `0016_audit_remediation.sql` does not parse. Line 24 opens the dollar-quoted block as `$drop_receipt_pkey$$`, with a stray `$`, so a fresh replay fails there. | Installed history must not be rewritten. Add a corrective migration after owner review, and confirm the live checksum for `0016` first. |
| 2 | High | Prepared `0022` refuses to run on a fresh build. Migrations `0015` and `0018` create `post_publish_receipts_pkey` on `id`, and `0022`'s guard rejects that key. `0016`'s own comment says the `id` key is the correct later state. | Decide the canonical receipt key. Likely retire `0022`, or rewrite it as a new migration that matches the `id` key. |
| 3 | High | Server code writes `devicePushTokens.installationSecretHash` and `pushEnabled` on every push registration (`server/push-notifications.ts`). Those columns exist only after `0051`. Deploying the server first breaks push registration. | Make "apply `0051`, then deploy" an enforced gate, not just a runbook step. |
| 4 | Medium | Two migration numbers are used twice: `0016_audit_remediation` and `0016_circles_validate_constraints`, and `0017_circles_dedicated_app_login` and `0017_member_features`. Ordering depends on filename sort. | Renumber only in new, future migrations. Document the existing order in the manifest. |
| 5 | Medium | 16 foreign keys have no index leading on their column, including `reports.reporterId`, `comments.authorId`, `circleBans.bannedBy`, `moderationCases.subjectUserId`, and `safetyReports.subjectUserId`. User deletes cascade through these with full scans. | An additive index migration, prepared and rehearsed on a disposable cluster. |
| 6 | Medium | `streams.hostId` is created `NOT VALID` on a fresh build. | Confirm on live that a later migration validated it. |
| 7 | Low | `circles_ops.health_runs` has RLS enabled but not forced, so the table owner bypasses it. | Confirm this is intended for an operations table owned by the migration role. |
| 8 | Info | A fresh replay can't fully reproduce production. It needs `pg_cron`, a database named `postgres`, and prior live state for several guards (`DB-02`, `DB-08`, `DB-09`, legacy contract checks). | Live catalog comparison needs read-only access, which is the Phase 3 blocker. |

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
