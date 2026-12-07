# Immutable offline safety source fixture

`circles-source-b22afaf8-schema.sql` and `circles-source-b22afaf8-provenance.json` are unchanged copies of the verified actual-source local cohort. App tests need only these in-repository files; no sibling Admin checkout is required.

- Source commit: `b22afaf8b0908afa7be2590e61d212f2cab58e0e`.
- Source tree: `70f6be10ffef1f3db10e42d8b5d78113ffd8d7be`.
- SQL SHA-256: `3e1c8a3dcdd704da0857ac449547890f272449da84ecc120359393e8a1d3fbfa`.
- Provenance JSON SHA-256: `7cb0c8e79c2a6d9a2fcef4299736dc0058170badc9a4602d921cb5ace41e5925`.
- Before-0060 unchanged prefix SHA-256: `ffc993147d7aa66b64024252d7f29a91b418bc146c25b99460f6f90cf201bc0e`.

The SQL combines the original unchanged source migration bytes and recorded prerequisite bytes with explicitly synthetic local platform seams: NOLOGIN platform roles, minimal synthetic Auth structures, inert catalog-only cron fixtures, and the fixture-only owner-approval/timezone settings. It contains no real accounts, passwords, sessions, provider tokens, or scheduler execution. The accompanying provenance records execution order, component hashes, catalog counts, and unsupported external boundaries. It is **not a production migration** and must never be installed in a shared database. It does not claim full external-platform, deployed, OAuth, native, or provider equivalence.

`tests/helpers/safety-source-cohort.ts` verifies the complete immutable SQL hash and its provenance before allocating any database. `tests/helpers/safety-pg-fixture.ts` uses actual `initdb`, `pg_ctl`, `psql`, and PostgreSQL, replaying with original statement/transaction boundaries rather than combining enum additions into an implicit transaction. Application queries run as `circles_app_runtime`; fixture seeding uses only the disposable owner connection.

## Explicit cohorts

`source-b22-hold` replays the entire immutable source through 0060. The six hold-consuming suites (`phase1-removal`, `phase1-platform-safety`, `moderator-post-removal-real-postgres`, `removed-content-hold-real-postgres`, `stories-moderation-real-postgres`, and `live-realtime-real-postgres`) select this cohort explicitly. The actual production strict gate must prove the exact catalog before hold operations; it is neither mocked nor weakened.

`source-b22-before-0060`, used only by the before-0060 block in `removed-content-hold-real-postgres`, replays the original prefix ending after 0059 and before the first 0060 statement. The tests prove zero hold columns and no due index, hold constraint, or purge-action residue. No installed successor is dismantled to simulate legacy behavior.

The historical `SAFETY_FIXTURE_MIGRATIONS` default remains a narrow migration-test cohort for unrelated tests, including the pre-0048 reaction migration test. It must not be treated as certification of the strict hold capability. The cleanup regressions in `removed-content-hold-real-postgres` explicitly use only the unchanged 0000 bootstrap, exercise a real failed assertion with an unreleased owner lease and a real migration-loading failure, and verify exact owned-root removal.

Strict execution uses `CIRCLES_REQUIRE_POSTGRES=1` with actual tool paths, runtime credentials removed, finite exclusively owned clusters, and verified process/data/PID ownership before teardown. PostgreSQL 17 installations must use their matching `libpq`; a raw PostgreSQL 16 tool installation may require its explicit private `LD_LIBRARY_PATH`. The helper prioritizes the selected installation's own library directory for `psql`.

The actual-source bootstrap matches the verified source rehearsal: fresh `initdb -U fixture_superuser`, then `CREATE ROLE postgres LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS; ALTER DATABASE postgres OWNER TO postgres;`. The unchanged source SQL executes as that synthetic non-superuser `postgres` owner. Only the exclusively owned fixture seeding/cleanup pool uses `fixture_superuser`; application queries still use `circles_app_runtime`. This satisfies the original owner guard rather than editing or disabling it.
