# CBA-06 media upload lifecycle

## Admission and durable accounting

`social.upload` validates and encrypts input, then **durably reserves provider capacity before calling `storagePut`**. The reservation charges the encrypted object length, including the 36-byte Circles framing overhead. The hard account aggregate remains **64 charged objects** and **512 MiB reserved bytes**. Admission is conditional and transactional, so concurrent application instances cannot bypass either limit.

A reservation begins as `put_started`: an object may exist even if PUT fails, is cancelled, or follow-up metadata cannot be recorded. Acknowledged PUT transitions to `uploaded`; the successful `socialUploads` transaction transitions to `recorded`. Failure after PUT retains both the storage key and the charge. Missing metadata, account removal, discard and expiry **never refund quota**.

## Retry-safe discard

`discardUnusedUpload`/`social.discardUpload` is a desired-state operation. Repeating the same canonical URL returns `{ success: true }`. A foreign or nonexistent upload returns the identical no-op response and changes no metadata, preventing existence disclosure. Invalid/noncanonical URLs still fail validation.

For an owned metadata row, discard holds the same `FOR UPDATE` lock as attachment publication. A durable `claimedAt` marker, or any current profile avatar/cover, circle cover, post, video-post poster (0058 `postVideoPosters`), message or stream-thumbnail reference, causes `CONFLICT`. Only an unclaimed, unreferenced row is removed. This revokes attachment/read authorization, **not the encrypted object**. The reservation remains available for reclamation. Live thumbnail publication now also retains a durable claim, as do the other attachment paths.

## Schema gate and migration

0025 created the exact, private `circles_media."socialUploadBudgets"` and `"socialUploadReservations"` ledger and backfilled known metadata as charged reservations. Historical objects whose metadata was already absent at that point cannot be reconstructed from the ledger; they remain an owner/provider-inventory task. Do not replay 0025 merely because older documentation called it prepared.

**New prepared migration:** `operations/migrations/0029_circles_upload_reclamation.sql`. It extends only the reservation state's CHECK domain with `expired` and `deleted`. There are no new columns, tables, grants, RLS policies, jobs, provider calls, data deletions or quota adjustments. It is replayable and preserves existing rows. The file includes rollback guidance: disable reclamation first, retain accounting tombstones, and never rewrite `deleted` into a charged state. Narrowing the CHECK domain requires there to be no rows in either new state.

Upload admission accepts exactly the old v1 catalog or the v2 reclamation catalog, with the same exact columns/constraints/indexes/ACLs/forced-RLS/runtime policies. The v2 variant is `cba06_circles_media_reclamation_v2`. `reconcileExpiredMediaUploads` requires **v2**; absent migration or schema/privilege drift fails closed before expiry/deletion. The core `circles_app` health inventory is unchanged. Live application is not authorized by a successful local rehearsal.

## Bounded, actionable reconciliation

The server-private `listMediaUploadReconciliationCandidates` inventory remains read-only. It now includes old unclaimed recorded/pending metadata and retryable `expired` reservations as well as uncertain/orphaned PUTs and discarded metadata. Its classification is one of `unknown_after_put_attempt`, `orphaned_after_put`, `pending_metadata`, `discarded_metadata`, or `expired`. A candidate is not deletion authorization: references are rechecked under the publication lock.

The server-private **`reconcileExpiredMediaUploads(db, options)`** processes a bounded inventory page:

- Only reservations strictly older than **24 hours** are eligible. A recent/active upload is not expired. A supplied `now` is an internal test/operator clock, never an end-user request parameter.
- `limit` defaults to and is capped at **200**. Cursor order is `(putStartedAt, reservationId)`; the returned cursor preserves PostgreSQL microseconds through `putStartedAtExact` and must be passed back unchanged.
- Each candidate has a separate transaction: lock metadata first, then its reservation; recheck state, age, canonical key/URL, owner, claim and every attachment location. Concurrent publishers, discarders and reclaimers use compatible locks.
- Eligible metadata is removed and the reservation becomes **`expired`**. This is a durable, charged retry state, not a refund or physical deletion claim.
- Results contain the reservation ID, owner, exact storage key/URL, byte count, timestamps/classification and an action: `deletion_unavailable`, `deletion_failed`, `deleted`, `attached` or `no_longer_eligible`. This private list is suitable for reviewed operator retry/reclamation, **not public logging or discovery DTOs**. Provider errors/keys are not returned.
- Work stops starting candidates after `maxDurationMs` (default/hard maximum **30 seconds**), returning a continuation cursor even if it stops mid-page. Each provider attempt is separately bounded at **5 seconds**, or the remaining batch time if shorter. Existing database query/lock timeouts also apply; the work budget is not a hard cancellation of an in-progress database query.
- A failed, ambiguous, cancelled or timed-out provider call leaves the reservation **charged and expired**. Retry a fresh scan to retry earlier failures; use a continuation cursor to finish the current scan. Never persist a cursor forever as a substitute for rescanning failed rows.

There is **no public tRPC endpoint, automatic schedule, background worker, provider-inventory import or deployment activation**. An authorized operator invokes this finite server function explicitly after review. This is bounded expiry/reconciliation, not an autonomous deletion outbox.

## Physical deletion: owner action required

Normal runtime `CIRCLES_STORAGE_SECRET` credentials support GET/PUT only. They cannot list/delete provider objects and are **never** substituted for deletion authority. No DELETE URL is inferred from the runtime signer service.

To enable physical reclamation, the owner must:

1. Approve/apply **0029** through the private migration workflow after integration review; verify v2 readiness under `circles_app_runtime`. Preserve/include the ledger and tombstones in private encrypted backups and recovery inventories. **Update the backup contract first:** the private `Circles-backups` late-scope contract (`scripts/late_scope_manifest.json` and `scripts/late_scope_contract.py`) pins the exact three-state 0025 `social_upload_reservations_state_check`, so applying 0029 without a matching, reviewed backup-scope update makes every subsequent backup fail closed.
2. Obtain a separate **owner-issued config-plane key with storage deletion scopes**, store it server-side as **`CIRCLES_STORAGE_OPERATOR_KEY`**, and keep it out of Git, Expo/browser configuration, reports and logs. `.env.example` intentionally contains no value.
3. Supply an approved `StorageOperatorDelete` implementation as `options.providerDelete`. The plugin receives `{ storageKey, operatorKey, signal }`; it must use the documented owner-authorized provider surface, honor cancellation and idempotently return **`{ deleted: true }` only when the exact object's physical absence is confirmed**, including already-deleted objects. Ambiguous outcomes must throw, not invent a success receipt. The approved provider endpoint/client is deliberately not guessed or included in this repair.
4. Review the private candidate list, then invoke bounded pages and validate provider receipts/accounting on approved nonproduction objects before enabling live operation. Do not configure a recurring scheduler implicitly.

**Without either the key or plugin**, the function reports `deletion_unavailable`. It can mark eligible metadata/reservations expired, but invokes no provider operation, changes no stored bytes, and releases **no quota**.

With both gates present, deletion occurs while holding the metadata/publication lock and reservation lock. Attachment checks happen **inside the same transaction before provider deletion and again before quota release**. App publication cannot race through removed metadata. `claimedAt` remains sticky even if current content references disappear; current legacy references are also checked. Historical attachments whose claim and reference history were already erased cannot be recovered from current metadata and require separate operator inventory review.

Only explicit physical-deletion confirmation plus the final attachment checks permits one atomic budget decrement and state transition to **`deleted`**. This retained tombstone prevents repeated/concurrent runs from refunding twice. A database failure after provider deletion rolls back accounting; retry must confirm the already-absent object idempotently. Objects that are currently attached or durably claimed are never eligible for deletion or release.

## Isolated validation

Run the fixed disposable PostgreSQL 17 runner with an empty credential environment:

```sh
env -i PATH="$(dirname "$(command -v node)"):/usr/bin:/bin" \
  HOME=/tmp LANG=C.UTF-8 LC_ALL=C.UTF-8 CI=1 NODE_ENV=test \
  VITE_CONFIG_NATIVE_IGNORE_WARNING=true \
  node e2e/cba06-media-upload-budget.runner.mjs
```

It creates a fresh loopback PG17 cluster, applies prerequisite migrations, activates 0025 and replays 0029 **only in synthetic fixtures**, and stops/removes the cluster. Coverage includes fail-closed admission/reclamation, legacy preservation and exact readiness, runtime-role drift/API-role denial, concurrent quota admission, record-after-PUT failure retention, repeated/foreign discard, key-absent expiry, deletion failure/retry/confirmed release, recent-upload protection, microsecond pagination, attached-content safety, concurrent reclamation, publication-vs-expiry serialization and delete timeout retention. Provider behavior is injected; **no real provider, production database, account/native runtime or physical deletion is exercised**.

`tests/upload-reclamation.test.ts` additionally covers the five original reference locations; `tests/post-video-posters-real-postgres.test.ts` covers the video-poster reference (claim on publish, authorization through its post, release on post deletion), sticky claims, invalid URL handling and the independent deletion-key/plugin confirmation contract. Real owner-key/provider integration and approved live migration remain open.
