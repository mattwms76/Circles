# Database-policy decisions — 12 November 2026

**Status: prepared and locally rehearsed only.** Nothing was applied to a live database/provider, no runtime DSN/cutover was changed, and nothing was pushed. This package does not turn owner-dependent backlog items into completed live activations. The committed owner procedure is `operations/remediation/dbpolicy-owner-runbook.md`.

## B29 / legacy privacy — migration 0028

**Alternatives:** (a) retain broad authenticated discovery/self-profile/follow reads; (b) apply the earlier unactivated self-read candidate using the legacy UUID identity mapping; (c) expose a new compatibility view/API; (d) retire application access to the legacy tables while retaining operational records.

**Prepared choice:** (d), operational-only legacy reads. The reviewed current app, Circles-Admin and backup sources have no identified real consumer of `public.circles`, `public.profiles` or `public.follows`. Keeping the older browser-readable surface would preserve unnecessary sensitive-data exposure; inventing a compatibility API or a new identity bridge has no demonstrated consumer requirement. The owner must still inventory retired/external clients and explicitly approve loss of legacy self-read behavior. This is a recommendation, not evidence that unknown clients do not exist.

**Existing-data effects:** no rows are deleted, rewritten or moved. Private `circles_app` policies/data are untouched. The three historical authenticated SELECT policy identities are retained but made false; a restrictive operational-only SELECT policy and service-role read policy are added. Every non-operational table and column grant is revoked, including write grants, not merely browser SELECT. `postgres` and `service_role` operational access is retained. Row-level read restrictions and grant revocation are intentionally layered. Unknown definitions of the new policies refuse on rerun. Future accidental non-operational grants do not bypass the restrictive SELECT predicate.

**Why / rollback:** prefer minimizing an unused exposure while preserving evidence/records. Restoring the captured grants/policies is technically reversible, but reopening broad browser access is a new privacy decision and requires approval. Do not claim existing legacy DML policies themselves were changed; ACL revocation can still disable legacy writes.

## B37 / security retention — migration 0030

**Alternatives:** (a) retain all state forever; (b) the earlier unactivated proposal with immediate expired OAuth cleanup and 90/180-day session horizons but no schedule; (c) fixed-time deletion without holds/cutoff-marker protection; (d) short operational horizons with conservative revocation-watermark retention, holds and bounded scheduled work.

**Prepared choice:** (d): sessions become eligible only when expiry is older than 30 days and any revocation time is also older than 30 days. Every revoked record is treated conservatively as a potential revoke-all cutoff marker and survives while a same-account/app session created before its cutoff remains future-valid. OAuth pending states become eligible only 24 hours after expiry. Owner/legal/incident-response signoff for these exact horizons is still open; the prior proposal was not an approved policy.

**Existing-data effects at installation:** no application rows are purged. A private, RLS/FORCE-RLS hold registry, aggregate-only dry-run-first helper, and OAuth BEFORE DELETE guard are installed. Runtime cleanup of recently expired/held OAuth state now retains the row; unexpired single-use consumption remains allowed. No provider state is deleted, and no persisted auth-intent table was found or invented.

**Future-data effects:** installing the approved payload registers **automatic deletion**, one batch at 03:45 UTC daily. It is not a harmless schema-only preparation after installation. The named job caps each run at 100 sessions and 100 OAuth records, skips independently locked rows, and honors active global/target/key holds. Existing cron rows 1–7, especially the 03:15 health job, remain unchanged. The migration refuses non-UTC/unknown cron timezone and does not change cluster timezone. Source/ACL/owner/overload drift in both retention routines, or unexpected trigger definition/enabled state, refuses instead of being overwritten.

**Why / rollback:** reduce stale security-state exposure without deleting usable credentials, breaking revoke-all semantics or defeating an incident hold. Disable/unschedule only the named new job first; inspect any running invocation. Prefer retaining hold metadata and the guard while investigating. Removing a helper/job cannot restore purged rows. An approved backup/PITR path is needed; never resurrect expired/consumed credentials casually. The synthetic cron adapter verifies SQL registration/catalog preservation, not a real pg_cron worker, actual future execution or provider performance.

## B33 / live relationships and history — migration 0031

**Alternatives:** (a) cascade deletion through streams/chat/viewers/signals; (b) delete or normalize all orphan history and immediately validate FKs; (c) retain all ephemeral data indefinitely with no integrity constraints; (d) add non-cascading future-write integrity, preserve history and approve ephemeral cleanup separately.

**Prepared choice:** (d). Seven NOT VALID FKs restrict stream/lease host deletion and viewer/signal/chat stream deletion, while nullable `streams.circleId` and lease `streamId` clear on future parent deletion. Physical parent deletion may now refuse; retaining the parent row is the tombstone-compatible approach. No new tombstone fields or anonymization workflow are invented. The already validated same-circle pin FK and its composite target unique key were present in the captured November catalog; this migration does not reinstall or weaken them. The drill separately rejects cross-circle pins and proves clear-on-post-delete semantics.

**Existing-data effects at installation:** no row deletion, repair, historical validation or rewrite. Existing orphan chat/history remains. NOT VALID enforces subsequent relevant writes without certifying historical rows. Existing validated constraints are not downgraded. Unknown same-name relationship definitions, including a CASCADE variant, refuse.

**Separately approved future deletion:** `purge_live_ephemera` requires `PURGE_LIVE_EPHEMERA_APPROVED_V1`, defaults to dry-run, and is not scheduled. It caps each target at 100 rows and honors global/live/stream/host holds. Old viewers/signals require a matching ended stream older than 30 days and the selected age predicate; inactive leases require old heartbeats and NULL/old-ended stream. Orphan viewer/signal rows are not swept. Stream rows and chat remain indefinitely, even after an ephemeral purge. Routine definition/owner/ACL/overload drift refuses before replacement.

**Why / rollback:** irreversible cascades would destroy safety/history evidence and imply product approval that was never given. Preserve rows and force explicit deletion/tombstone decisions. A rollback can remove only the seven new FKs/manual helper after exact-state review; preserve the pre-existing same-circle pin contract. Cleared nullable links and purged ephemera cannot be reconstructed by dropping constraints. Historical orphan validation, identity relationships outside these seven FKs, account-erasure/tombstone implementation, and eventual stream/chat retention remain owner decisions.

## B30 / B35 / dedicated login — migration 0032 and offline helper

**Alternatives:** (a) keep using privileged shared `postgres` indefinitely; (b) rotate shared database/JWT/media secrets to force separation; (c) give one new login inherited app/admin/backup authority; (d) activate the staged dedicated app login with only explicit SET-runtime authority, and cut over one inventoried consumer at a time.

**Prepared choice:** (d), `circles_app_login` as LOGIN NOINHERIT, connection limit 20 and sole SET-only membership in the existing NOLOGIN `circles_app_runtime`. No superuser/createdb/createrole/replication/bypass-RLS authority and no direct private object authority is accepted. A mismatched already-active role/verifier refuses; an exact repeat is a no-op, not a password rotation. Separate operational/admin/backup principals remain separate.

**Existing-data effects:** no application data changes, no live credentials generated here, no runtime DSN change and no service restart. After future approval, the generated private verifier payload activates this one role, sets its SCRAM verifier and sets runtime membership/CONNECT authority. It does not rotate `postgres`, JWT/OAuth/media keys or provider storage credentials.

**Offline helper:** generates a random password and SCRAM-SHA-256 verifier without reading environment secrets or contacting a provider. A new directory must be 0700 and its SQL/connection files 0600; success emits nothing and overwrite is refused. Real SCRAM authentication and privilege boundaries are proved only with disposable local credentials that are removed with the cluster. Provider session-pooler login, TLS acceptance and cutover remain unproved.

**Readiness choice:** preserve current source defaults rather than silently changing unrelated runtime configuration. `PROPOSED_RUNTIME_BOOTSTRAP_PRINCIPAL` remains `circles_app_bootstrap`, while connection configuration supports `circles_app_login`. Activation must explicitly require `hasExpectedRuntimePrincipal(evidence, 'circles_app_login')`, after SET ROLE on the proposed connection. A default evaluator result or process-only health response cannot certify this login.

**Why / rollback:** eliminate the app's shared privileged connection path without breaking admin/backup or unknown consumers. Inventory and independently approve all consumers first. A rollback restores only the app's protected prior configuration, verifies it, then disables/revokes the dedicated role and addresses only its existing sessions after approval. Shared key rotation is not a rollback strategy.

## Drill repair and evidence decisions

The expanded fixture comparison correctly exposed a real source-versus-captured-catalog discrepancy: `circles_home_rules_check` in source has a wider Unicode whitespace set than the November metadata. The fixture now reconstructs the captured expression verbatim only in its disposable database, rather than deleting/normalizing expression differences in the comparison. It also reconstructs captured FORCE-RLS flags and adds the missing `posts` composite-key dependency before same-parent FKs. Exact comparisons remain; closed constraint/index/policy inventories additionally reject extras. The captured export has no policy-role field, so it is not claimed to prove that field independently; the existing source policy and daily-health contracts enforce role identity.

Canonical PG17 `pg_get_functiondef` SHA256 guards cover routine body, argument names/defaults, return shape, language, security attributes, volatility and SET configuration, with explicit owner/ACL/overload checks. Drift tests mutate installed synthetic definitions and prove refusal leaves the drifted state untouched; only the fixture test itself explicitly restores known definitions. No fingerprint was adjusted to accept an unknown routine. All local operations used credential-free `env -i`; final pnpm runs use 9.12.0 rather than the earlier worker's system pnpm.

Owner work is still open: exact hash approval, unknown-client inventory, retention/legal signoff, fresh live metadata, live worker behavior, protected credentials/provider support, actual cutover and rollback rehearsal. No live migration or provider result is inferred from local success.
