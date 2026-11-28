# Database policy migrations (B29, B37, B33, B30, B35) — summary

Branch `backlog/dbpolicy`, later merged into `the previous platform/backlog-phases-2026-11-12`. Nothing was applied to the live database; all evidence comes from a disposable local PostgreSQL 17 cluster built from the captured live catalog.

## What was prepared

| Item | File | SHA-256 |
| --- | --- | --- |
| B29 legacy `public` privacy lock-down | `operations/migrations/0028_circles_legacy_public_privacy.sql` | `cfb8a364b6d207fce6158354d8f568fb3231cb487da70fa07039b1147f4c8861` |
| B37 session/OAuth retention and bounded purge | `operations/migrations/0030_circles_security_retention.sql` | `2367c1b65db314a4ee8241b6110222c2cced74615e289360f3691652b7153b04` |
| B33 live-history relationships (seven `NOT VALID` foreign keys) | `operations/migrations/0031_circles_live_history_policy.sql` | `9c8275e3664ff0a979a7ea87b41047a67f4f3ec95fdae734d770ee1e3ac31d0a` |
| B30/B35 dedicated `circles_app_login` activation | `operations/migrations/0032_circles_app_login_activation.sql` | `a98090427252f7a03337b03492061b59d2b8f2f959ee66946c1334a785c883ef` |

Migration 0029 is reserved by the upload-reclamation branch. Supporting files: owner runbook `operations/remediation/dbpolicy-owner-runbook.md`, PG17 approval drill `operations/tests/dbpolicy-approval.pg17.py` (added to CI), captured catalog fixture `operations/tests/fixtures/dbpolicy-affected-catalog.json`, offline SCRAM verifier generator `scripts/generate-app-login-verifier.mjs` and its tests. Owner decisions are listed in [dbpolicy-decisions.md](dbpolicy-decisions.md).

Every replaced routine is guarded by a fail-closed definition SHA-256, owner, ACL and overload check, so the migrations refuse to run if the live definitions have drifted from the captured ones. Each migration carries rollback references.

## Verification

The PG17 drill passed 17 grouped checks, including 26 explicit drift-refusal cases, comparing 81 columns, 27 constraints, 25 indexes, 33 policies and 10 privilege/RLS rows against the captured catalog. The cluster and all disposable credential files were removed.

Declared gates in a credential-free pinned environment (Node 22.23.4, pnpm 9.12.0): format, check, lint, format:check, build, `test:database-remediation` (74 passed, 1 skipped) and the full Vitest suite (285 files passed, 2 skipped; 1,855 tests passed, 11 skipped) all exited 0. `lint:ci` first failed on `Buffer` being undefined in `operations/tests/app-login-verifier.node.mjs` (log `final-lint-ci.log`); after adding `import { Buffer } from "node:buffer"` it passes (`final-lint-ci-attempt-2.log`) and the helper tests pass 3/3 (`final-helper-tests-2.log`).

## Owner gates (not done)

Approval of the exact hashes above and of the privacy/legal retention policy; confirmation that no unknown external consumer reads the legacy `public` objects; fresh live metadata immediately before applying; decisions on historical orphan validation, tombstones and identity beyond the seven proposed links; observed `pg_cron` worker timing; the protected login credential and session-pooler proof; and the actual app-only cutover and rollback. Installing 0030 schedules future destructive purging, so no approval is implied by this local work.
