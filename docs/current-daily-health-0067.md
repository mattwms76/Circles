# Current operational daily health — prepared 0067

## Implemented source and activation boundary

`operations/migrations/0067_circles_ops_current_health.sql` is an additive, owner-approved, exact-predecessor-fingerprinted successor for `circles_ops.run_daily_migration_health()`. It is source preparation, not an applied production migration. It changes that function in place and does not install or rewrite roles, grants, policies, application data, receipt keys, health history, jobs or schedules.

The admitted immediate predecessor is the real 3 December 2026 `pg_get_functiondef` capture recovered from Git `6416148:operations/proposals/0063-rollback-run_daily_migration_health.sql`. Its exact catalog definition MD5 is `bd17fd2023d91a6610caf02d60a52ff2`; body MD5 is `cb79bdc3473cf886fc86d5d6723f9f52`. The executable captured statement carries a trailing semicolon; PostgreSQL's catalog deparser does not. The body bytes are not normalized. The original captured function statement is retained in `tests/fixtures/daily-health-2026-12-03.sql` with its provenance.

The successor definition MD5 is `2202b2b002d6160a0224a33987c967a6`; body MD5 is `a903f07ed37bb22856dbf48c63ab1916`. Preflight requires precisely one signature, `postgres` ownership, the exact definition/body, `SECURITY DEFINER`, the singleton `search_path=pg_catalog` and precisely `{postgres=X/postgres}` ACL. Explicit session owner approval is required; the migration does not set its own approval. Unknown, already-upgraded, overloaded or metadata-altered predecessors refuse. Postflight requires the same OID and all security metadata, plus the exact generated replacement definition/body.

Six uniquely anchored changes extend the expected application table names, identity names, exact ordered columns, per-table runtime DML contract, closed current application policy catalog, and accepted 0061–0066 feature fingerprint. The resulting application inventory is **52 actual relations and 38 actual identity sequences** in the source fixture. It accepts the source-owned `current_full` 137-row application policy contract, not an arbitrary count or an incomplete policy subset. It retains the complete marker check, critical helper/receipt gate, history fallback and 90-day operational-history retention byte-for-byte. It adds the accepted feature fingerprint `81e1e5aed0da0490b454dd289f08f649ca34b7b1652907a7b379248d83985853`; that fingerprint is not broadened.

## Authentic health lineage and receipt reconciliation

The focused PG16/17 test executes the actual admitted health source bodies, rather than constructing a passing wrapper:

1. Original operations health source through `0013_circles_ops_moderation_health.sql` (the existing selected feature fixture supplies 0001/0003/0007/0009/0011/0013).
2. `operations/remediation/db14_integrity_health.sql`.
3. `operations/remediation/db14_daily_health_extension.sql`.
4. `operations/remediation/db14_daily_health_policy_names.sql`.
5. `operations/remediation/db14_current_receipt_contract.sql`.
6. `operations/remediation/db14_current_receipt_daily_wrapper.sql`.
7. `0027_circles_ops_inbox_snapshot_health.sql`.
8. New `0067_circles_ops_current_health.sql`.

The replay-derived predecessor is compared against every byte of the recovered real capture. This is the admitted DB-14 branch of the health lineage; incompatible alternative `0023` policy replacement is not layered over it or falsely recorded as applied.

The actual Git source for original `0015` creates the five-column receipt with `(actorId, operationId)` named business uniqueness and no primary key. Actual `0018` adds `id bigint GENERATED ALWAYS AS IDENTITY` and retains that business UNIQUE alongside the surrogate primary key. The DB-14 current-receipt companion is the genuine source reconciliation for that state. It binds the helper to the exact six-column surrogate receipt catalog and preserves the tombstone and identity sequence. New 0067 retains this admitted helper/receipt gate and makes no receipt DDL. Historical `0022` is a conflicting **candidate**, not an instruction to erase a valid already-installed key. It remains unchanged and is actually tested to refuse the incompatible existing key. It must not be replayed as successful or have its history rewritten.

## Focused validation and preservation

`tests/current-daily-health-0067.test.ts` performs actual SQL on disposable PostgreSQL 16.15 and 17.12. It proves exact source-derived predecessor equality; one-place successor installation; unchanged relation OIDs/owners/ACLs/RLS, all policies and other private routines; retained history; refusal without approval, after reapplication, and under definition/owner/ACL/path/overload drift. Extra feature columns and widened runtime UPDATE grants fail the exact current catalog/shape/privilege gates. Reversing the six replacements restores every predecessor body byte.

Both majors produce true current shape, RLS, runtime hardening, table grants, sequence grants/identity, operations boundary, session index, critical-helper and accepted-feature-catalog checks. **Both overall daily-health results remain false** because the selected fixture lacks the original complete application-admin policy lineage and original import marker. Those false checks are asserted. No fake original policies, marker, admin routines or passing cron installation is added. The test helper owns and removes its clusters; there are no provider connections.

For local validation, use stripped synthetic settings and the existing declared Node/pnpm toolchain, then run only this test file. `scripts/build-current-daily-health.mjs --write` reproducibly generates source offline and has no database/configuration/provider API.

## Precise remaining original-lineage blocker

This does **not** close complete original admin/public/provider/cron/policy lineage replay. Investigation of all reachable historical SQL blobs finds genuine old public bootstrap files (`supabase/setup.sql` and combined `docs/new-project-setup.sql`) but no original private admin installer. The sole admin-bootstrap candidate, historical `operations/tests/fixtures/chain-replay-provider-baseline.sql` (blob `3d8b0d7f9e22040df2c233238be2612d12f4561a`, SHA256 `d8596324feca05708b011f71723fb75fadab08b421c7e2f5bdb0fe0d53d4451f`), explicitly says it fabricates provider roles/schemas/cron and installs `BEGIN RETURN NEW; END` trigger lookalikes and `SELECT 1` jobs. It is not original source and is not used here.

The missing original definitions include `circles_admin.touch_updated_at()` and `circles_admin.reject_audit_mutation()` required by 0020, full admin tables/triggers/constraints and native-helper installers. The current source catalog records nine admin tables and 24 helper signatures/hashes, but not executable installer bodies. For example:

- `circles_admin.bind_supabase_session(p_fingerprint text, p_auth_user_id uuid, p_provider_session_id uuid, p_token_expires_at timestamp with time zone)` requires captured `body_definition_md5=998fb2b9fa1034c60267bc0b3c57b67c`.
- `circles_admin.lookup_supabase_operator(p_auth_user_id uuid, p_provider_session_id uuid, p_token_expires_at timestamp with time zone)` requires `4fa35df2749d4a9b359ed91231ddf811`.
- `circles_admin.native_append_audit(p_actor_operator_id uuid, p_actor_name text, p_actor_role text, p_source_user_id integer, p_request_id uuid, p_request_digest text, p_action text, p_target_kind text, p_target_id text, p_note text, p_metadata jsonb)` requires `83b165394815def66a9a3072582eea3d`.

Those hashes, signatures and ACL metadata cannot reconstruct their bodies. The private admin rollout is expressly described by the historical fixture as outside this repository's chain. Provider-owned `auth` installation and original exact jobs 1–7 also are not supplied by that synthetic adapter; both local PG majors lack the actual `pg_cron` extension installation. Genuine public source refers to provider `auth.users` and extension objects; substituting a guessed provider catalog would not be complete original lineage. The exact original import-marker predicate is preserved and not manufactured to make the drill pass.

## Shared recovery/catalog integration

The health generator exports `CURRENT_DAILY_APPLICATION_COLUMNS`, an exact physical `attnum` inventory. It reuses `REQUIRED_APPLICATION_COLUMNS`, `REQUIRED_TABLE_DML`, `REQUIRED_IDENTITY_SEQUENCES`, `APPLICATION_POLICY_VARIANTS` and `FOUNDATION_READINESS_SQL` read-only. The parent has integrated genuine DB-14/0027/0067 replay into both owned source and target of the generalized application-content recovery engine, without editing historical SQL.

One physical-order seam is source-proven: `0039` creates takedown `takenDownBy, createdAt`; `0045` appends `source`; `0060` appends `purgeAfter, purgedAt`. The Drizzle-oriented recovery column list puts `source` earlier. Health retains the proven SQL physical order; the generalized recovery engine captures actual catalog ordinal positions. Neither reorders schema nor loosens exact comparisons.

The source recovery manifest has been regenerated with 0067, the health generator/capture and the generalized engine. Replay paths/checksums bind fresh synthetic archives; restored daily-health body equality is asserted by the dedicated recovery suite. The expanded seven-step release bundle passes on implementation commit `6bcd2c62639f5d57c24914ef34c98ed0e953db67`, including three exact-health and 27 generalized-recovery cases on both real PG majors. Full original-lineage R4/R5 acceptance remains open. Do not edit applied predecessor files, suppress 0022's refusal, replay a fabricated original installer, apply 0067 to an unknown predecessor, change jobs or claim production activation from these local results.
