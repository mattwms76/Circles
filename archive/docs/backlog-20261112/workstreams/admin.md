# App/admin interoperability (B18, B24) — summary

Repository `mattwms76/Circles-Admin`, branch `the previous platform/admin-interop-2026-11-12`, commit `c23dbdb99aaab9b6dd4ada151c92d1fc4e48a2b0` (8 files; pushed to GitHub on 12 Nov 2026). No production database, provider or deployment was touched.

## Delivered

`integration/run-shared-db-drill.py` with `shared-db-app.mjs` and `shared-db-provider.mjs` builds a disposable PostgreSQL 17 database, applies every Circles app migration (0000–0027) plus the admin schema, and drives the real app and admin servers against it. `integration/test-shared-db-drill.py` adds eight safety tests (explicit opt-in, refusal of inherited credentials, DSN/URL inputs and unknown inputs, an allow-listed child environment, pinned source and clean-checkout guards). `docs/admin-deployment-runbook.md` covers deployment, credentials, bootstrap, MFA, release windows and the intentional feature-edit lock. `server/admin/current-schema-contract.test.ts`, `shared/mobile-schema-current.ts` and `server/admin/parity-service.ts` keep the admin's view of the app schema strictly source-derived.

## Verification

The final-source drill (`drill-06`) passed all 7 checks: migrations and admin install; owner sign-in with synthetic password/TOTP/AAL2 and the anonymous, AAL1, bad-TOTP and unlinked negatives; source and metadata readiness (deployment parity correctly reported as unverified); an app report reaching the admin queue without reporter identity; admin removal changing the app feed with origin, scope and idempotent-retry checks; feature edits rejected with 409 while the app keeps working; and durable logout. The HTTP processes and database were stopped and the cluster deleted.

Credential-free gates (Node 22.23.4, pnpm 10.34.5) passed: `check:all`, `test:all` (418 Vitest tests in 55 files plus the Python suites), `format:check`, `build` and the eight drill-safety tests. A default-parallel run first had four saved-view timeouts under sandbox load; those tests pass alone and the full bounded-worker rerun passed. Failed attempt logs are kept alongside.

## Owner gates

Synthetic provider transport is not real Supabase enrolment or MFA certification, and metadata readiness is not deployment parity. B18 and B24 stay open until the owner deploys the admin app, verifies real MFA and parity, and approves lifting the feature-edit lock.
