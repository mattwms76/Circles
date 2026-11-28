# Circles application/database parity report

**11 November 2026 · Supabase project `vvclcsqletcxzoaayqzq` · Author: the previous platform AI**

## Verdict

**Every database object the application source declares or queries now matches the live Circles database.** The database was missing two columns, two triggers, a trigger function and a health-check extension that the fixed inbox code needs. Those were added by the owner-approved migration (0026 + 0027). The source models were also corrected in 41 places so they describe the deployed constraint names, unique constraints, index order and defaults exactly. After both changes, the source-defined readiness checks pass against the live database under the restricted runtime role.

This covers the five application schemas (`circles_app`, `circles_auth`, `circles_ops`, `circles_media`, `circles_publish`), plus the optional `circles_identity` and `circles_admin` dependencies the code calls. It does not cover Supabase-managed provider configuration, account records, physical devices or authenticated write journeys. Those are listed below.

## What changed

| Change                                                                                                                                                                                                      | Where                                                                                                   | Result                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Approved additive migration: `inboxCreatedXid` on `conversations` and `messages`, immutable stamp triggers, restricted trigger function, two-column extension of `circles_ops.run_daily_migration_health()` | Live database, 15:29:59 UTC, payload SHA-256 `74422c01…2f44`                                            | Applied atomically, acknowledged `success: true`. Rehearsed first on disposable PostgreSQL 17 (61 assertions, including rollback of the whole pair when the health step fails). |
| Source model alignment: 41 constraint/index names, 13 UNIQUE constraints that were declared as unique indexes, six descending indexes, publication receipt default and column order                         | Six Drizzle modules in `drizzle/` plus regression `tests/source-schema-alignment.test.ts` | 15/15 regression tests; no query, policy or runtime behavior changed.                                                                                                           |

No rows were inserted, updated or deleted. No passwords, signing keys or media keys were changed. Existing IDs, timestamps, encrypted uploads, RLS, grants, function owners, search paths and the daily cron job (`circles-app-daily-migration-health`, `15 3 * * *`) are preserved.

## Live checks after the migration

All of these ran in `BEGIN READ ONLY` transactions as `circles_app_runtime` and selected zero application records.

| Check                                                                                                                                                          | Result                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Runtime role is restricted (no login, inherit, superuser or RLS bypass)                                                                                        | Pass                                                       |
| Source `DATABASE_READINESS_SQL` (27 app tables, critical contract, OAuth store)                                                                                | Pass                                                       |
| Source `EMAIL_IDENTITY_READINESS_SQL` (`circles_identity.provider_links`)                                                                                      | Pass                                                       |
| Source media upload ledger exact contract `cba06_circles_media_v1`                                                                                             | Pass                                                       |
| Source post-publication receipt exact contract                                                                                                                 | Pass                                                       |
| All 86 `circles_app` RLS policies, including roles and predicates                                                                                              | Exactly match source variant `post_db09_keep_legacy_names` |
| Every column of all 30 Drizzle tables compiles as a `LIMIT 0` projection                                                                                       | 30/30 tables                                               |
| New columns: `bigint NOT NULL`, default is the built-in `pg_catalog.pg_current_xact_id()` (verified by function OID)                                           | Pass                                                       |
| Both stamp triggers enabled (`BEFORE INSERT OR UPDATE`) with restricted function                                                                               | Pass                                                       |
| Daily health body equals captured pre-migration body plus exactly the two approved column extensions (MD5 `cb79bdc3…6f52`)                                     | Pass, recomputed independently                             |
| Optional `circles_admin.read_mobile_feature_settings()` — security definer, fixed search path, runtime may execute, browser roles may not                      | Pass                                                       |
| `circles_auth`, `circles_media`, `circles_publish` policy tables force RLS; `circles_ops.health_runs` enables RLS without forcing, as in source migration 0001 | Matches source                                             |
| Preview API `/api/ready` on the patched source, local and same-origin                                                                                          | HTTP 200, database and media upload ready                  |
| Guest reads through Preview: feed, circle directory, people                                                                                                    | HTTP 200 with data                                         |

## Offline structural comparison (fresh catalog vs final source)

| Category                                       | Matched         | Notes                                                                                                                              |
| ---------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Tables                                         | 30/30           |                                                                                                                                    |
| Columns (type, nullability, default, identity) | 205/205         | Two defaults differ only in display: PostgreSQL always prints built-in functions without `pg_catalog.`; verified identical by OID. |
| Column order                                   | 30/30 tables    |                                                                                                                                    |
| Primary keys / foreign keys / checks           | 30 / 37 / 19    |                                                                                                                                    |
| Constraint names / unique constraints          | 113 / 16        |                                                                                                                                    |
| Declared indexes                               | 34/34           |                                                                                                                                    |
| Enums                                          | 8/8             |                                                                                                                                    |
| Raw-SQL tables, columns, constraints, indexes  | 2 / 14 / 11 / 3 |                                                                                                                                    |
| Runtime select boundary (36 tables)            | 36/36           |                                                                                                                                    |
| Inbox triggers/function                        | 3/3             |                                                                                                                                    |

The offline comparator also reports two "rollout" and "readiness" mismatches. Those come from its pre-migration preflight input and an old health-hash literal, so they are out of date. The live checks above replace them.

## Database objects without app code (preserved intentionally)

These exist in the database but the application does not use them. They were left alone because removing them would be destructive, and modeling unused tables in the app would add no behavior.

- **Four unwired tables** in `circles_publish`: `circlePrompts`, `promptPosts`, `devicePushTokens`, `mediaObjects`. The feature audit treats these as half-built scaffolding (prompts, push, stories).
- **65 extra indexes and 15 extra constraints** created by SQL migrations, such as foreign-key covering indexes and the message authorization trigger. They protect performance and authorization.
- **SQL-owned RLS settings on 30 tables.** These are managed by migrations rather than Drizzle, and they were verified through the exact policy and readiness checks above.

## Not covered

- Supabase Auth provider settings, email templates and real sign-in journeys
- Authenticated create/update/delete journeys against production data (deliberately not exercised, because Preview and production share one database)
- Original signing-key and media-key continuity
- TURN/live relay (`liveReady: false` because no relay is configured)
- Physical iOS/Android behavior and signed builds
- Other Supabase schemas (`auth`, `storage`, `public` and so on) not referenced by app source

## Follow-up

Rotate the database password that was shared in chat, then update the `SUPABASE_DATABASE_URL` Preview secret. Older app builds that call the inbox without IDs must move to `conversationsPage`, because the fixed API rejects unpaged requests instead of truncating them.
