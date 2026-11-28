# Upload lifecycle completion — B61 / B15

## Commit and scope

Committed on branch `backlog/uploads`, later merged into `the previous platform/backlog-phases-2026-11-12`:

**`35884042ff2dd953de45fa13724464066d25f1b9` — Add owner-gated abandoned upload reclamation**

Author and committer: `the previous platform <dev-agent@the previous platform.ai>`. The commit contains exactly one `Co-authored-by: the previous platform <dev-agent@the previous platform.ai>` trailer. All 15 changed files are committed; the worktree is clean. No push, PR, publishing, production/provider access, live migration, or Preview service restart occurred.

### What the backlog items now satisfy

**B61 (CBA-06): prepared/gated source implementation and isolated evidence.** Desired-state discard returns identical success for missing, foreign, and repeated canonical URLs without foreign writes. Shared attachment checks and sticky live-thumbnail claims protect attached content. Bounded, paginated reconciliation expires abandoned metadata while retaining charged reservations; only an owner-key-gated, approved deletion plugin's explicit physical-absence confirmation can atomically release quota and retain a deleted tombstone. Failed, ambiguous, cancelled, and unavailable deletion remains charged and retryable. Readiness accepts only the exact reviewed v1/v2 ledger catalogs; reclamation requires v2. PostgreSQL microseconds are preserved in continuation cursors.

**B15: the upload retry/cleanup portion is prepared and tested.** This continuation does not claim to complete or re-prove every other feed/composer/native-device requirement in the broader item. No visual/navigation redesign was introduced. Real provider/native-device and deployment evidence remains outside this isolated run.

The interrupted full-suite failure was corrected in the application environment contract: `CIRCLES_STORAGE_OPERATOR_KEY` is declared in both inventories and explicitly classified as an **optional server-only secret**, not a required runtime/CI value or browser setting. Added regression coverage verifies this classification and value-free results. Existing tests were not weakened.

## Changed files

| File | Purpose |
| --- | --- |
| `.env.example` | Blank owner-issued storage operator key and security guidance |
| `docs/cba06-media-lifecycle.md` | Lifecycle, migration gates, rollback, operator/plugin requirements, rehearsal limits |
| `drizzle/media-upload-budget-schema.ts` | Expired/deleted ledger state domain |
| `e2e/cba06-media-upload-budget.e2e.ts` | Expanded 17-case disposable PostgreSQL lifecycle suite |
| `operations/migrations/0029_circles_upload_reclamation.sql` | New prepared, fail-closed, replayable state-domain migration and rollback note |
| `scripts/check-env.mjs` | Optional server-secret classification and exact source/template inventories |
| `server/live-router.ts` | Sticky claim after live thumbnail publication |
| `server/media-upload-attachments.ts` | Shared checks for profile, circle, post, message, and stream references |
| `server/media-upload-budget-contract.ts` | Exact v1/v2 readiness and v2 reclamation gate |
| `server/media-upload-budget.ts` | Bounded reconciliation inventory and microsecond-safe cursors |
| `server/media-upload-reclamation.ts` | Private finite expiry/retry/confirmed-deletion accounting orchestration |
| `server/social-service.ts` | Retry-safe discard and shared claim/attachment handling |
| `server/storage.ts` | Owner-key-gated pluggable deletion; no invented provider endpoint |
| `tests/env-config.test.ts` | Optional server-secret regression; original inventory assertion retained |
| `tests/upload-reclamation.test.ts` | Discard, attachment, deletion authority/confirmation/cancellation regressions |

Historical migrations `0000`–`0027` were not rewritten.

## Migration 0029 identity and status

File: `operations/migrations/0029_circles_upload_reclamation.sql`

SHA256 of the final committed/rehearsed bytes:

```text
c3e8d7808c6efc5764ff7b217eeeeb8a39844bccdf828f303f9f2f189191502c
```

The checksum was recorded before validation and verified unchanged afterward and after commit. **Never live-applied during this task.** The dedicated PG17 suite applied and replayed these final bytes only in its fresh synthetic fixture. The new preflight requires the exact reviewed v1 or v2 state CHECK before replacement; the migration changes no grants, RLS policies, jobs, stored-object bytes, or quota balances.

## Final validation

Every final check ran from the assigned worktree through `env -i`, with an explicit non-credential allowlist. No inherited `DATABASE_URL`, `SUPABASE_*`, or `CIRCLES_*` settings were forwarded. Root `.env` variants were absent. Dedicated fixture variables and owner keys in tests were synthetic only. Toolchain: **Node 22.23.4; pnpm 9.12.0**, with a pinned pnpm 9.12.0 shim first on PATH. Existing `node_modules` was reused; no install was run.

All new files were staged before the formatter inventory and final checks. `pnpm format` made no source changes. All final commands exited 0.

| Check | Passed | Failed | Skipped | Evidence / detail |
| --- | ---: | ---: | ---: | --- |
| `pnpm format` | 1 command | 0 | 0 | `format-final.log`; all files unchanged |
| Focused Vitest regressions | 45 cases | 0 | 0 | `focused-final.log`; 4 files passed: environment 21, upload reclamation 14, storage transfer 8, lifecycle 2 |
| Dedicated disposable PG17 runner | **17 cases** | **0** | **0** | `pg17-final.log`; 1 file passed against final 0029 bytes |
| `pnpm format:check` | 1 command | 0 | 0 | `format-check-final.log` |
| `pnpm check` (`tsc --noEmit`) | 1 command | 0 | 0 | `check-final.log`; no diagnostics |
| `pnpm lint` | 1 command | 0 | 0 | `lint-final.log`; zero errors/warnings |
| `pnpm test` | **1,870 cases** | **0** | **11** | `test-final.log`; 286 files passed, 0 failed, 2 skipped; 1,881 total cases |
| `pnpm build` | 1 command | 0 | 0 | `build-final.log`; API bundle built successfully |
| `git diff --check` | 1 command | 0 | 0 | `diff-check-final.log` is empty |
| `git diff --cached --check` | 1 command | 0 | 0 | `staged-diff-check-final.log` is empty |

The full suite's 11 skips are existing opt-in local fixture gates: 4 cases in `email-auth-v1-server-pg17.test.ts` and 7 in `remediation11-live-postgres.test.ts`. Their opt-in variables were not enabled; they are **not counted as passes**. The required upload-specific PG17 suite ran separately with all 17 cases passing. Focused and PG17 runs overlap full-suite/source coverage and are not added to the full-suite total.

PG17 coverage includes fail-closed readiness, replay/preservation/API-role denials, runtime-role drift, 65 concurrent reservation attempts against the 64-object cap, byte quota, record-after-PUT failure retention, indistinguishable discard, missing-key expiry, deletion retry/confirmation/exactly-once refund, recent-upload protection, microsecond pagination, attachment protection, concurrent reclaimers, publication/expiry serialization, and timeout retention. Provider operations were injected synthetic functions, not real provider DELETE calls.

Runner evidence reports `disposable_fixture_removed: true`. Subsequent process inspection found **zero PostgreSQL processes**, and no `/tmp/circles-cba06-pg17-*` directory remained. `post-validation-postgres.txt` is empty. No fixture cluster remains running.

### Preserved historical results (superseded, not hidden)

All pre-existing logs were inspected. The interrupted system-pnpm background run had check/lint/format/build exit 0, but **1,868 passed / 1 failed / 11 skipped** of 1,880 tests (285 files passed / 1 failed / 2 skipped). The sole failure was the missing environment-contract declaration repaired here. Those older system-pnpm passes were not accepted as pinned-toolchain final proof.

`focused-initial.log` records **18 passed / 0 failed / 0 skipped** focused cases, followed by an earlier PG17 attempt with **15 passed / 2 failed / 0 skipped** and successful fixture cleanup. Those earlier fixture defects had been corrected before this handoff; `pg17-second.log` then records **17 passed / 0 failed / 0 skipped**, but predates the final migration preflight. `check-initial.log` contains no TypeScript errors. Only `pg17-final.log` above proves the final migration bytes.

Machine-readable final exits: `final-exit-status.tsv`. Commit/file/checksum evidence: `commit.log`, `commit-message.txt`, `committed-files.tsv`, `post-commit-status.txt`, `migration-0029.sha256`, and `final-toolchain.log`.

## Owner actions and remaining limits

1. **Owner must approve live migration 0029** through the private migration workflow after integration review, then separately authorize its application and verify exact v2 readiness under `circles_app_runtime`. This task does not authorize live DDL. Preserve the ledger/tombstones in private backup and recovery inventories.
2. **Owner must supply a separate owner-issued storage operator key** with deletion scope as server-only `CIRCLES_STORAGE_OPERATOR_KEY`. Runtime forge GET/PUT credentials must never be substituted or exposed through Expo/browser configuration, logs, reports, or Git.
3. **Owner must supply and approve a documented provider deletion implementation** matching `StorageOperatorDelete`. No endpoint/client was guessed. It must honor cancellation and idempotently return `{ deleted: true }` only for confirmed physical absence of the exact key, including an already-deleted object.
4. Before any live operation, review private candidates and validate approved nonproduction provider receipts/accounting. Invocation is finite and server-private; no public endpoint, automatic scheduler, deployment activation, provider-inventory import, or background service was added. Historical objects already missing from metadata before ledger backfill require separate owner/provider inventory review.

**Without either the owner key or approved plugin, deletion reports `deletion_unavailable`, performs no provider operation, retains stored bytes, and releases no quota.** Expiry can revoke eligible metadata and retain a charged retry state; it does not claim physical reclamation. Real provider/account/native-device execution and all live effects remain unproven and intentionally gated. No unresolved failing final check remains.
