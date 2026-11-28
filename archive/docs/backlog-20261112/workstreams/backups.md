# Backup scope / media continuity — B64 and B11

## Result

Committed on `the previous platform/backup-scope-2026-11-12` in the `mattwms76/Circles-backups` repository (later merged into `the previous platform/backup-hardening-2026-11-12`, which is pushed):

**`b9efedcb8c2770c07541ad7c00e4f631c3d05d46`** — `Extend encrypted backup scope with private media ledger recovery`

Author and committer: `the previous platform <dev-agent@the previous platform.ai>`. The commit has exactly one `Co-authored-by: the previous platform <dev-agent@the previous platform.ai>` trailer. The worktree is clean. No pushes, workflow dispatches, production/database/provider access, credential rotations, secret updates or release publication were performed.

## Review and implemented scope

Reviewed the interrupted `validate_restore.py` owner patch and retained it: only exact latest 44/45 profiles omit `--no-owner`, preserving the pinned `circles_admin_native_executor` ownership of SECURITY DEFINER routines instead of making them owned by `postgres`. Older profiles retain `--no-owner`. Manifest checksums, trusted producer binding, complete pinned TOCs and archive-body checks still precede disposable-target proof, database recreation and restore. The role bootstrap remains password-free and NOLOGIN; `roles.sql` is never executed. The previously failing complete restored-schema re-dump regression now passes without weakening checks.

The latest scope includes `circles_media.socialUploadReservations` and `socialUploadBudgets` in schema, data, catalog and exact 44/45 inventory validation. Pinned late-scope migrations 0023–0027 verify ledger ownership/ACLs/RLS/policies/constraints, live-chat indexes, health routine, and inbox insertion-stamp columns/helper/triggers. All five bundled SQL files were byte-compared with the read-only application checkout and match. No applied source migration was edited or applied to production.

Latest snapshots include deterministic per-table SHA256 row digests. Restore order is pre-data → data → post-data, preserving original inbox stamps while restoring all constraints and triggers. A bounded offline importer/verifier checks exported provider-ciphertext key/size/SHA256 against marker-proven isolated-restored ledger metadata, including all reservation states and budget/upload reconciliation. It does not fetch provider objects, decrypt, upload, modify accounting or delete storage.

The README now clearly documents active versus historical scope, media-ledger backup and verification, plaintext proxy versus provider-ciphertext exports (`objectBytes = plaintext bytes + 36`), private inputs/report handling and caps, explicit proof limits, and owner activation/key-custody/export gates.

## Changed files — 17

- `README.md`
- `scripts/backup.py`
- `scripts/current_feature_toc_manifest.json`
- `scripts/current_recovery_contract.py`
- `scripts/validate_restore.py`
- `scripts/test_current_feature_native_restore.py`
- `scripts/export_media_ledger.py`
- `scripts/late_scope_contract.py`
- `scripts/late_scope_manifest.json`
- `scripts/media_continuity.py`
- `scripts/test_late_scope_native_restore.py`
- `scripts/test_media_continuity.py`
- `scripts/fixtures/late-scope/0023_circles_ops_policy_health.sql`
- `scripts/fixtures/late-scope/0024_circles_live_chat_bounds.sql`
- `scripts/fixtures/late-scope/0025_circles_media_upload_budget.sql`
- `scripts/fixtures/late-scope/0026_circles_inbox_snapshot.sql`
- `scripts/fixtures/late-scope/0027_circles_ops_inbox_snapshot_health.sql`

`scripts/release_backup.py`, `scripts/test_release_backup.py`, and historical `scripts/auxiliary_toc_manifest.json` are unchanged. The separately owned release-helper work must be integrated independently by the parent.

## Exact checks and evidence

All execution checks used `env -i` with an explicit PostgreSQL 17 PATH, HOME, CI=1, TMPDIR=/tmp and PYTHONDONTWRITEBYTECODE=1; no inherited database, Supabase, Circles or provider credentials were forwarded.

```sh
env -i \
  PATH=/usr/lib/postgresql/17/bin:/usr/local/bin:/usr/bin:/bin \
  HOME="$HOME" CI=1 TMPDIR=/tmp PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s scripts -p 'test_*.py'
```

- Full verbose discovery after owner-patch review: **162 run, 159 passed, 3 skipped, 0 failures, 0 errors**, exit 0; 13.867 seconds. Evidence: `full-tests-final.log` and `full-tests-final.exit`.
- Exact workflow command, rerun after all README edits: **162 run, 159 passed, 3 skipped, 0 failures, 0 errors**, exit 0; 15.198 seconds. Evidence: `full-tests-workflow.log` and `final-checks.log`.
- `test_current_feature_native_restore...test_02_native_restore_is_marker_proven_and_preserves_current_feature_data`: **PASS**.
- `test_current_feature_native_restore...test_04_current_metadata_tamper_is_rejected_after_isolated_restore`: **PASS**. These marker-only scopes now retain the explicit sanitized PG17 toolchain rather than falling back to the system PG16 client.
- Eight latest-scope native tests: **PASS**, including `test_08_redump_restored_schema_matches_complete_object_sets_and_rows`; 22 offline media tests: **PASS**.
- Three skips are the pre-existing historical 37/38 archive-generator replays in `Pg17FixtureReplayTests`; active collectors deliberately refuse generation of historical inventories. They do not establish latest-reader historical restore proof. Recover those checkpoints with the verified exact producer commit, not an assumed latest reader.
- `git diff --check`, staged diff check and post-commit `git show --format= --check HEAD`: **PASS**.
- Protected-file diff check: **PASS**; no changes to either release helper/test or the historical auxiliary allowlist.
- After both suite runs: **no ubuntu-owned PostgreSQL processes and no current/ledger/native PG17 fixture directories remained**. No unrelated processes or services were stopped. Evidence: `final-review.log` and `final-checks.log`.
- Commit/file/stat/clean-worktree evidence: `commit.log`.

## Backlog disposition and unresolved owner steps

**B11:** the local isolated ledger restore and offline ciphertext-integrity/ledger-coverage rehearsal are implemented and passing. Full encrypted media/key recovery remains **open / owner-gated**. Verification proves only that supplied ciphertext files match the supplied inventory and restored ledger/accounting. It does not prove authenticated decryption, app authorization, provider completeness, provider restoration or age/signing/media-key custody. Opaque synthetic ciphertext-shaped fixtures are not cryptographic recovery evidence.

**B64:** backup scope preparation and local proof are complete; operational closure remains **open / owner-gated**. No hosted exact-source receipt, live activation, native/account/browser/TURN/provider journey or production migration approval was performed or implied.

Required owner actions, in coordination with parent review/integration:

1. Rotate the database password through the approved owner process and update the stale repository `SUPABASE_DATABASE_URL` Actions secret; coordinate authorized consumers without exposing credentials.
2. Manually run **Encrypted Circles backup** on trusted integrated `main`; verify the latest-scope export/isolated restore/encryption/private Release, exact three assets, checksums and immutable producer/tag. Confirm the watchdog's own **issue #1 closes after recovery**.
3. Observe a subsequent successful **scheduled** 03:35 UTC backup and healthy 05:05 UTC watchdog result; retain actual hosted run/Release/source receipts privately.
4. Preserve the offline age identity (`Circles-Backup-Restore-Key.txt`) and all needed old identities, plus the existing signing/media derivation material. Current social-media keys derive from `CIRCLES_SESSION_SECRET` with `circles-media-v1`; do not confuse database-password rotation with signing/media-key rotation or lose old-ciphertext readability.
5. Supply an approved **all-user provider-ciphertext storage export capability** and complete key/size/SHA256 inventory with an authorized consistency/completeness procedure against the database checkpoint. Authenticated plaintext proxy responses are insufficient. Obtain separate approval for protected key-custody, decryption and application-authorization recovery tests.

There are no unresolved local test failures. Intentional historical skips and the independent hosted/provider/key-custody owner gates remain explicit.
