# Database-policy owner runbook — prepared, not activated

Scope: B29, B37, B33, B30 and B35. These payloads were rehearsed only on disposable PostgreSQL 17 with synthetic rows. No live database/provider was contacted, no runtime DSN was changed, and nothing was deployed. A migration-file presence or passing synthetic drill is **not** approval or proof of live activation.

## Required decisions and approvals

Approve the exact reviewed file hashes, not a directory-wide migration command. Apply only the explicitly approved numbered files; `0029` and other workers' changes are outside this package. Do not rerun historic migrations `0000`–`0027`. The custom approval settings below are accidental-activation rails, not authorization boundaries against a privileged operator.

| Payload | Owner must explicitly accept |
| --- | --- |
| `0028_circles_legacy_public_privacy.sql` | Operational-only reads of legacy UUID-era `public.circles`, `public.profiles`, `public.follows`; no app/browser/admin reads, including old self-read clients; non-operational table **and column** grants revoked, including write grants. |
| `0030_circles_security_retention.sql` | Session/OAuth horizons and holds below, the OAuth DELETE guard, and **future automatic deletion at 03:45 UTC**. Installation itself deletes no application rows, but installing this migration authorizes the named destructive cron job. |
| `0031_circles_live_history_policy.sql` | Seven future-write FKs, RESTRICT/tombstone retention and two nullable clear-on-delete links; no historical validation or row repair. Its manual ephemera purge needs a separate explicit invocation/approval. |
| `0032_circles_app_login_activation.sql` | Exact dedicated login identity, private credential provisioning, SET-only runtime authority, connection limit 20, and a separately authorized consumer cutover. This migration alone changes no DSN. |

Inventory every authorized consumer first: app API, Circles-Admin, backup/restore and continuity scripts, operational tools, scheduled jobs, retired/mobile/web clients and third-party integrations. The reviewed app, Admin and backup source has no known consumer of the three legacy public tables. That does not certify unknown external/retired clients. Keep each consumer's operational/admin/backup credentials separate; never give them the app login to make a test pass. Do not rotate shared `postgres`, JWT, OAuth signing or media keys as a shortcut.

Product/legal/incident-response approval remains necessary for the exact horizons. No persisted auth-intent table exists in the reviewed source; this package does not invent one or claim to purge external provider state. The existing validated same-circle pin FK is already present in the captured November catalog and is preserved, not reinstalled by `0031`.

## Offline reproduction

Use Node 22.23.4, pnpm 9.12.0 and PostgreSQL 17. Do not install dependencies when `node_modules` already exists. Clear the environment for each command; include only the explicitly required local tool paths:

```sh
env -i HOME=/tmp \
  PATH="/usr/lib/postgresql/17/bin:$(dirname "$(command -v node)"):/usr/bin:/bin" \
  /usr/bin/python3 -B operations/tests/dbpolicy-approval.pg17.py
```

The drill accepts no target DSN, binds a fresh local PG17 cluster to loopback/random port, uses synthetic application rows, tests real SCRAM password authentication, and stops/removes its cluster and disposable credential files in `finally`. Its cron catalog/scheduler is a **synthetic adapter**, not a pg_cron worker. It does not prove provider pooler support, UTC worker execution or production retention performance. The metadata fixture records the SHA256 of the offline November catalog; exact columns, constraints, indexes, exported policy expressions, RLS flags and grants are compared, including closed constraint/index/policy inventories. Captured source bootstrap discrepancies are reconstructed only inside the disposable fixture, never fixed in a live database. The fixture also applies the separately approved upload migration `0029` first, and one check runs the API's own OAuth start/callback SQL from `server/_core/oauth-pending-state.ts` as `circles_app_runtime` under the `0030` guard (the pre-fix row-locking cleanup is refused with 42501 because the runtime role has no UPDATE grant).

## Owner preflight, after separate authorization

A trusted owner must capture fresh bounded **metadata-only** evidence and compare it with the reviewed snapshot. Preserve an encrypted backup/PITR recovery point and protected copies of affected ACLs/policies, FKs, role/membership state, routine definitions and the complete cron rows before applying anything. Do not export application rows to this task.

Confirm all expected roles and schemas exist, the dedicated login is staged without unreviewed authority, and `circles_app_runtime` is NOLOGIN/NOINHERIT/nonprivileged with no parent memberships. Confirm the live pin FK is still validated and same-parent. Review unknown legacy grants/clients before revocation. Confirm real pg_cron is installed, `cron.timezone` is explicitly UTC/GMT/Etc/UTC, jobs 1–7 are the reviewed jobs and job 7 remains the active 03:15 UTC health job. `0030` refuses unknown/non-UTC timezone rather than silently changing it. Do not set a non-UTC cluster-wide cron timezone to UTC as an incidental migration side effect.

**Backup scope must move with the schema.** The private `Circles-backups` restore validator pins the current reviewed catalog (exact schema, table, constraint, policy, trigger and routine inventories). Before applying any of `0028`, `0030`, `0031` or `0032` (or upload migration `0029`), prepare and review a matching backup-scope update for exactly the approved set — for example the new `circles_retention` schema and OAuth delete trigger, the seven `live_*_fkey` constraints, the legacy public policies and the widened upload state CHECK — and confirm a manual backup plus isolated restore against a rehearsal of that state. Otherwise every subsequent scheduled backup fails closed.

All four migrations require a trusted connection whose `session_user` **and** `current_user` are `postgres`, with this exact setting in that same controlled session:

```sql
SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';
```

Use a protected file-based runner with stop-on-error, not secrets in CLI arguments, chat, shell tracing, logs or Git. After any ambiguous execution result, inspect bounded metadata before considering a rerun. Known installed routine definitions may rerun exactly; unknown body/default/security/search-path/volatility/owner/ACL/overload drift refuses. Never change embedded function fingerprints just to bless unknown state. Roll back the failed transaction before further inspection.

## Retention and holds

`0030` installs `circles_retention.holds`, a private RLS/FORCE-RLS registry usable only by the owner. Holds use targets `all`, `sessions`, `oauth` or `live`, a `record_key`, a required nonsecret reason and optional `hold_until` (NULL means indefinite). Keys are `*` for target/global holds, session/state fingerprints for specific security rows, and `stream:<id>` / `host:<id>` for live rows. Serialize hold administration with purge operations; hold writes and purge eligibility use conflicting table locks. Never log fingerprint keys in ordinary operational reports.

The security helper defaults to dry-run. It requires an explicit non-NULL mode and batch size 1–100, uses row locks with SKIP LOCKED, and reports aggregate counts only. Sessions require `expiresAt` older than 30 days **and**, when present, `revokedAt` older than 30 days. Every revoked row is conservatively treated as a possible revoke-all watermark and retained while a same-account/app session created before that cutoff remains future-valid. Active, recent and held records are retained. OAuth rows require expiry older than 24 hours. The DELETE trigger imposes that horizon/holds on existing opportunistic expired-state cleanup too; unexpired single-use consumption remains allowed, including for a held row. Holds do not authorize credential reuse.

Owner inspection commands after approved installation:

```sql
SELECT * FROM circles_retention.purge_security_state(true, 100);
SELECT * FROM circles_retention.purge_live_ephemera(
  'PURGE_LIVE_EPHEMERA_APPROVED_V1', true, 100);
```

These return at most two and three aggregate rows respectively. Approve each destructive manual invocation independently before changing `true` to `false`. Each security call deletes at most 100 sessions plus 100 OAuth rows; the scheduled call is one batch per day, not an unbounded backlog loop. Each live call deletes at most 100 viewers, 100 signals and 100 inactive leases, honoring global/live/stream/host holds. Viewers/signals must belong to an ended stream older than 30 days (with the selected row's relevant age also older than 30 days); leases must have an old heartbeat and NULL/old-ended stream. Orphan viewer/signal history is not silently swept. Streams and chat are retained indefinitely pending an explicit future policy; there is **no live ephemera cron job**.

Installing `0031` leaves existing orphan rows untouched because its seven FKs are NOT VALID. New FK violations refuse. Host-bearing stream/lease parents and viewer/signal/chat stream parents are RESTRICT; physical deletion must stop in favor of a separately reviewed tombstone/account-erasure workflow. `streams.circleId` clears when a circle is deleted, and the nullable active-host lease stream pointer clears when its stream is deleted. The migration creates no tombstone fields or anonymization workflow. Historical orphan investigation/validation, other participant identity relationships and eventual chat/stream retention remain separate owner decisions.

## Dedicated-login provisioning and cutover

1. On a trusted offline machine, run `scripts/generate-app-login-verifier.mjs` with an explicit new private output directory, the reviewed project direct/session-pooler hostname and port 5432. It does no network I/O. The directory is 0700; `verifier.sql` and `connection.txt` are 0600. It writes nothing on successful stdout/stderr and refuses an existing directory. The SQL file contains a verifier, not the plaintext password. Treat **both** files as secrets. The connection file is not a command to connect or change service configuration.
2. After exact owner approval, supply `verifier.sql` through a protected operational file runner in the approved session. It embeds `0032`. Confirm the file's embedded migration matches the approved source hash before running it. Review audit/statement logging so a SCRAM verifier is not exposed. Do not generate or place real credentials in this task/worktree/results folder.
3. Verify role flags, connection limit 20, sole membership in `circles_app_runtime` with ADMIN FALSE / INHERIT FALSE / SET TRUE, and absence of direct app/admin/backup authority. A matching already-active role/verifier is an idempotent no-op; a differing active verifier refuses rather than rotating a password. Provider/pooler acceptance of this login must be proven using its protected credentials, not assumed from the local SCRAM test.
4. Before touching the active DSN, use the proposed login through the real supported session pooler with verified TLS and the existing runtime pool initialization. Query `RUNTIME_PRINCIPAL_READINESS_SQL` **after SET ROLE** on that connection and require `hasExpectedRuntimePrincipal(evidence, 'circles_app_login') === true`. Required evidence is `session_principal='circles_app_login'`, `runtime_role='circles_app_runtime'`, `may_set_runtime_role=true`. The function's default remains `circles_app_bootstrap`; a default readiness result or generic `/api/health` is **not** proof of this chosen login. Test pool reconnect/reuse and deny admin, operational helper and auth-catalog access.
5. Only a separately authorized operator may change the app consumer's protected DSN and restart/deploy that consumer. Do not change Admin or backup DSNs. Verify `/api/ready` plus real authorized read-only application/OAuth-store operations; verify admin and backup separation independently. Record exact-source rollout evidence. This package has performed none of these provider/runtime/native checks.

## Rollback / stop procedure — also separately approved

**First stop future deletion.** For `0030`, identify the exact named job and verify its definition, then unschedule only `circles-security-retention-v1` (for example `cron.unschedule('circles-security-retention-v1')` after verifying the installed extension's signature). Do not alter job 7 or jobs 1–6. A current invocation may still be running: inspect and, if separately authorized, cancel only that invocation; unscheduling does not undo it. Add a global indefinite hold as a defense before further diagnosis. Keep hold records as incident evidence.

- **0028:** Restore only the privately captured, specifically approved ACLs (including column ACLs) and policy definitions in a bounded transaction; remove only the two new policies if exact definitions match. Restoring broad browser reads reopens privacy exposure, so rollback is not automatically safe. No application data restoration is required; revoked write grants are restored only if explicitly approved.
- **0030:** Prefer disabling the named job and retaining holds/guard while diagnosing. If a full removal is approved, drop only the exact OAuth DELETE trigger and the two introduced security routines without CASCADE after confirming no unexpected dependencies. Keep/export protected hold metadata before any owner-approved table/schema removal; never use DROP SCHEMA CASCADE. Removing the guard restores the previous opportunistic immediate-expiry cleanup behavior. Already purged security rows cannot be recovered with SQL rollback; use an approved encrypted backup/PITR procedure, and do not resurrect expired/consumed credentials into a live auth flow.
- **0031:** Stop manual live purge invocations; retain holds. Drop only the seven `live_*_fkey` constraints listed verbatim in this migration and `purge_live_ephemera(text,boolean,integer)` after exact-definition review, without CASCADE. Preserve the existing `circles_pinned_post_same_circle_db17_fkey` and its target unique key. Cleared nullable links and previously purged ephemera require approved recovery evidence/backup, not guessed parent links. Existing history rows were not deleted by installation.
- **0032 / cutover:** Revert only the app consumer to the privately retained pre-cutover configuration through the approved deployment procedure, verify it, then disable this dedicated login (`ALTER ROLE circles_app_login NOLOGIN`), revoke its runtime membership and clear its dedicated password if reverting to the detached staged baseline. NOLOGIN/revocation does not evict existing sessions: inventory and terminate only this principal's sessions after approval. Retain the staged role; do not drop it blindly. Keep Admin/backup logins and shared keys untouched. Restoring the previous privileged app DSN is a temporary incident fallback, not the completed least-privilege outcome. A reactivation with a new verifier is a new approved credential change.

## Evidence boundaries

Fresh live metadata, external-client compatibility, product/legal retention approval, live FK validation, actual pg_cron worker timing/execution, provider pooler login/TLS, all-consumer credential inventory and real read-only cutover checks remain owner work. A time-delayed cron worker run, native/provider sign-in and production backup restoration were not tested. Unknown object drift must be escalated, not normalized. The results-folder `DECISIONS.md` and `SUMMARY.md` record rehearsal outcomes and exact migration hashes/commit separately.
