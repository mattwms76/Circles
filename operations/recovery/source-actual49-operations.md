# Actual49 source operational and recovery successor

This is a **dirty local, additive operational successor**, not a historical repin, live migration, managed receipt or full external-platform-equivalent database. Its baseline is immutable app commit `b22afaf8b0908afa7be2590e61d212f2cab58e0e` / tree `70f6be10ffef1f3db10e42d8b5d78113ffd8d7be`: 59 actually executed source SQL files, including root `drizzle/0005_content_space.sql`, plus the exact existing Admin security installer and minimal synthetic Auth fixture. It has 49 app tables, 320 app columns, 130 base app policies, and 49 ENABLE/FORCE RLS tables. Reviewed complete app-side G08/G09/G10/G11 overlays are separate finite additions.

## Interfaces

`operations/migrations/0061_circles_source_actual49_operations.sql` creates only `circles_ops.source_actual49_catalog_exact() RETURNS boolean`. It is postgres-owned, SECURITY DEFINER, has fixed `search_path=pg_catalog`, 15-second statement/2-second lock settings, no arguments, no dynamic target, and false on catalog failure/cancellation. The installation postflight refuses a nonmatching source/runtime catalog; an existing same-signature function is refused rather than replaced. It is **owner-only**, with explicit PUBLIC, API, app-runtime, Admin-runtime and native-executor EXECUTE revocation. It grants no role schema access.

The predicate covers the whole exact app catalog, source function bodies/configuration/ACLs, triggers, relation/column/sequence privileges, runtime role and membership posture, app schema ACL, permanent relation posture, usable indexes, and all 36 app sequence definitions with identity/ownership dependencies. Sequence parameters are decimal strings to preserve bigint precision; no mutable `last_value` is collected. It does not read application rows, certify source-private schemas outside app, certify historical migration application, or accept native Admin function bodies.

`server/_core/source-operations-contract.ts` exports the **same fixed predicate** as `SOURCE_ACTUAL49_CATALOG_SQL`, plus `SOURCE_ACTUAL49_MARKERS_SQL`. `getSourceOperationalStatus(database, deadlineMs)` in `database-contracts.ts` is fresh and fail-closed, returning `{ required, ready }`. Any current-only relation/field/reaction-enum marker requires the entire exact49 predicate. Explicit absence returns `{ required:false, ready:false }`: compatibility with the old floor, not current coverage. Missing/malformed/error/deadline evidence returns `{ required:true, ready:false }`. There is no positive cache or runtime access to `circles_ops`.

`checkBackendReadiness` composes this gate with the historical restricted-role floor/critical contract, OAuth, shared rate-limit store, optional email identity, media and live settings. The public readiness DTO remains unchanged. Process `/api/health` remains liveness, not data readiness. Native Admin source/capability acceptance is independently owned by the parent; this operational check cannot activate a native feature.

## Finite optional overlays

The source catalog may contain the exact **complete** app-side policy/grant/trigger sets described by reviewed G08, G09, G10 and G11 units. Any policy marker selects its whole corresponding overlay. Every selected policy body, grant/column/sequence ACL and trigger must match, and the remainder must equal the base catalog. Partial sets, extra reads, changed bodies, grant options and unreviewed extras refuse health. Parent exact capabilities remain the authority for native functions, actor binding, provider MFA and dependencies.

The repaired successor also models two confirmed installer seams. Immutable Admin0012 removes only the historical Admin-runtime `users.openId` column SELECT: presence of its named lookup helper selects that exact removal, and the helper's source body, signature, result, language, volatility, owner, security-definer/set posture, configuration and normalized EXECUTE ACL must match the reviewed source. Revocation without its exact marker, marker without revocation, expanded ACLs and extra overloads refuse. This does not grant or invoke identity access.

The optional unchanged old-hold001 installer contributes exactly two executor policies (`circles_admin_native_exec_contenttakedowns` ALL true/true and `circles_admin_native_exec_moderationappeals` SELECT true) and four table ACL entries: SELECT/INSERT/DELETE on `contentTakedowns`, SELECT on `moderationAppeals`. Any of those policy markers requires the complete exact overlay. No table-level UPDATE, grant option, partial set or additional policy/body is accepted. Together the six finite overlays have 64 catalog combinations; these allowances are not deployment or native capability acceptance.

## Four immutable refused histories

| History                                        | Retained refusal boundary                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `0016_audit_remediation.sql`                   | Original parser error at `WITH ORDINALITY AS ordinality.key(...)`; later external prerequisites were not reached. |
| `0022_circles_publish_receipt_primary_key.sql` | Incompatible composite-PK branch; actual0018 identity-surrogate receipt key remains.                              |
| `0028_circles_legacy_public_privacy.sql`       | External UUID legacy public tables absent; no fabricated baseline.                                                |
| `0032_circles_app_login_activation.sql`        | Required precomputed SCRAM verifier absent; no password read/generated and staged NOLOGIN app login remains.      |

`fullExternalPlatformEquivalent` is always false. These files remain unchanged and explicitly excluded/refused, not silently marked applied. The immutable prior SQL, old daily wrappers/function OIDs/owners/definitions/ACLs, ops schema/table/sequence grants, cron identities/schedules/commands, membership edges and operational history are preserved. No job is created or executed.

## Recovery inventory and checker

`source-actual49-recovery-inventory.json` covers all **62 source/private tables**, their source metadata/functions/triggers/ACLs, **39 source/private sequences**, complete per-table lifecycle review inventory, and optional app-side overlay descriptors. It distinguishes baseline SQL provenance from the uncommitted successor's migration/runtime hashes and carries no current managed receipt. `source-actual49-baseline-provenance.json` preserves the original executed/refused source order. `source-actual49-sequence-definitions.json` is actual local catalog metadata only, not data continuity.

Run `node scripts/check-source-actual49-recovery.mjs`. The closed checker verifies the inventory's canonical hash, exact baseline SQL hashes including all four refusals, the successor SQL/runtime hashes, and unchanged historical manifest hash. It has bounded regular-file input, no database/network/provider/credential/dotenv access, and accepts no external-attestation or target/activation flags. Success is `SOURCE_ACTUAL49_INVENTORY_PASS_RECOVERY_UNEXECUTED`, never restored or externally equivalent.

Historical `database-recovery-manifest.json`, DB12/CBA06 source pins and their old checker remain historical. The historical checker now labels `current_source_coverage:false`; old attestation success is not current actual49 coverage.

## Required separately authorized recovery acceptance

Preserve durable safety state, suspension semantics, source takedown precedence, earliest hold/retention clocks, tombstones, pending/decided appeals, source audit history, identity/FK semantics and media reference ownership. Do not restore expired session authority, OAuth single-use state or live leases/transport authority: session/OAuth invalidation and inert/empty live state must be separately designed and tested. Rate-limit/device/push/provider state needs explicit owner lifecycle review, not automatic reactivation.

Still unexecuted: actual encrypted backup/dump/restore, synthetic row/sequence ID continuity, session/Auth invalidation, provider Auth/MFA and storage/object/derivation-key continuity, offline key custody, native iOS/Android/account/device acceptance, live target migration and deployment. No global recovery reader, importer, credential baseline, provider operation, schedule or activation is supplied.

## Focused local evidence and reproduction

The finite credential-free `operations/tests/source-actual49-operations.pg17.py` uses only reviewed PostgreSQL17.11 binaries, an owned private Unix socket with no TCP listener, a fresh allowlisted environment, fixed time/output bounds, unchanged whole-source fixture, and strict stop/status/marker/removal cleanup. It reuses the reviewed worker lifecycle without modifying worker code or repeating native/provider drills. Its 64 app-side overlay states use generated exact descriptors, including the exact identity-marker fixture; full native installers are not exercised by that synthetic combination suite.

The bounded outside-repository `/home/ubuntu/circles-cross-app/operational-seam/rehearse-seam.py` separately installs the actual immutable current49 fixture, current binder, Admin0004/0009/0010/0012, corrected G06 reader, G09/G10/G11 and original G08 SQL, both with and without unchanged optional old hold001. It checks actual combined-cohort runtime/owner health and refusal/rollback boundaries using metadata only. It does not invoke native actions, run HTTP or repeat parent capability acceptance. Preserved prerepair refusals and new successful evidence are separate.

```bash
# Use a NEW outside-repository evidence directory; no user DSN or password accepted.
env -i PATH=/usr/bin:/bin LANG=C.UTF-8 TZ=UTC \
  python3 operations/tests/source-actual49-operations.pg17.py \
  /home/ubuntu/circles-cross-app/central-operations/NEW-PG17-EVIDENCE

# No dependency/lock changes; frozen package manager is pnpm9.12.0.
corepack pnpm exec vitest run tests/source-actual49-readiness.test.ts \
  tests/backend-readiness.test.ts tests/database-remediation-db14.test.ts \
  tests/ready-endpoint.test.ts
node --test scripts/test-check-source-actual49-recovery.mjs \
  scripts/test-check-database-recovery-manifest.mjs
```

Original evidence remains in `/home/ubuntu/circles-cross-app/central-operations/implementation.md` and `descriptor.json`; the integration repair and current successor hashes are in `/home/ubuntu/circles-cross-app/operational-seam/implementation.md` and `manifest.json`. These commands are local checks, not apply/deployment instructions. No Git, provider, managed initialization/attachment, dependency or lock mutation is authorized by this document.
