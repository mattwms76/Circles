# Source-bound synthetic application-content recovery

This tool is an additional generalized application row/sequence archive/import path. It does **not** rename the existing two-object reference-projection rehearsal as complete recovery. It has no production source or target mode, provider client, dotenv load, target DSN, arbitrary SQL importer, or auth-provider account reconstruction.

## Supported source profile and explicit remaining boundary

`selected-current-feature-source-v1` creates its own disposable PostgreSQL 16 or 17 source using the existing current-feature fixture, followed by **unmodified original 0025 media-budget SQL** and the existing exact-predecessor-guarded `operations/remediation/media_objects_key_regex_compat.sql` in its own transaction. The latter is an admitted original source compatibility repair, not importer normalization: the unrepaired original `{0,511}` regex is rejected by PostgreSQL ARE when inserting real bytea media. Both source and target execute the same genuine guarded repair and preserve its exact resulting definition; no SQL file is edited. The adapter is private to the new tool; no historical migration or existing fixture is rewritten. The admitted replay and its adapter files are checksum-bound, as is the complete current source recovery manifest. Full original operational lineage remains unsupported: asking for profile `full` fails with `content_full_original_lineage_unavailable`.
The integrated adapter also replays the genuine DB-14 health/receipt companions, the admitted 0027 predecessor, and the exact 0067 successor on both owned fixtures. Their exact paths and checksums are included in the archive binding. The resulting daily-health body must survive restore unchanged; its source-derived fingerprint is asserted by the recovery tests.

The profile contains **75 actual tables**. **70 are archived with every physical row and every declared column**, including removed/held content, immutable identity mappings, moderation/safety histories, provider-erasure retry records, security authority clocks, media reservation ledgers and operational health/retention history. Empty tables are present as explicit zero-row entries, not omitted. Five session/pending-capability relations are recreated empty:

- `circles_app.applicationSessions`
- `circles_auth.oauth_pending_states`
- `circles_auth.google_flows`
- `circles_auth.google_handoffs`
- `circles_auth.google_deletion_proofs`

Durable security authorities, erasure jobs/receipts, age verification requests, identity mappings and write receipts are **not** deleted or fabricated. Provider-owned auth accounts, provider storage versions not exported, and provider live rooms are excluded. Synthetic identity mappings are application rows, not invented provider accounts. A preserved legacy media derivation secret is used only to authenticate original encrypted media; it is never installed as a restored authentication signing secret or used to revive a session.

The eight declared `circles_admin` tables remain absent from this profile: `audit`, `auth_subjects`, `entity_state`, `operators`, `report_reviews`, `sessions`, `settings`, and `supabase_sessions`. For a future admitted full profile, the two admin session tables must also be recreated empty. The provider-baseline test fixture explicitly fabricates installation state; it is not an authentic original admin installer and is not replayed. Full recovery still requires the original private admin installer/executable helper bodies and original provider-auth/cron catalog, including the real jobs 1–7. Genuine public setup and the available DB-14/0027/0067 source are present and admitted; they cannot reconstruct missing admin bodies from hashes. The actual 0015 business UNIQUE and 0018 bigint identity PK are preserved; incompatible 0022 stays refused. These drills do not install pg_cron, and installing that extension alone would not supply the missing original job definitions. These are precise source/material prerequisites, not a generic provider-credential excuse.

Accordingly, **full R5 remains open**. All tool results explicitly carry `full_r5_complete: false` and list missing relations/prerequisites. Current successful reduced-profile evidence must not be relabeled complete historical lineage or production-content recovery.

## Archive and importer

`withApplicationRecoverySource({pgMajor, profile}, callback)` creates/owns the source. Its live source capability is branded in an internal WeakSet; the exporter rejects arbitrary clients, invented source objects and expired capabilities. The callback may populate only this synthetic source. `exportApplicationContentArchive` accepts that capability, a private local directory containing original-key ciphertext, private synthetic key material, an age recipient file, and a new private `.age` output path. It writes an encrypted archive to that path and leaves the intended archive there; the disposable source is destroyed when the callback returns.

Each table is paginated with explicit columns and bounded queries. PostgreSQL `row_to_json(... )::text` is retained as **text**, so bigint integers beyond JavaScript precision, timestamp microseconds, JSON values, nullable tombstones and complete column tuples survive without JavaScript reserialization. Primary keys supply ordering when declared; an exact whole-tuple text sort preserves duplicate multiplicity for real relations such as `circleInviteAcceptances`, which has UNIQUE rather than a fabricated primary key. All 42 actual sequences, including called/uncalled state and the private security-order sequence, are recorded exactly; restore does not repair or guess sequence state.

The outer age archive contains typed row data, exact catalog metadata, original sequence state, explicit coverage, source/replay checksums, and a nested age media package. The nested package authenticates the existing CIRMED01 AES-GCM frames, both preserved derivations when used, original storage keys and all physical DB reference surfaces. No plaintext media is written. Database-resident `circles_publish.mediaObjects.bytes` must also be original-key CIRMED01 ciphertext matching the authenticated object inventory; orphan, unclaimed, foreign-key or plaintext bytea media is unsupported and fails closed, rather than being silently passed as full media recovery. Private transient key files and decrypted archive buffers used by the rich synthetic drill are removed/zeroed on its exit; immutable JavaScript strings are not claimed to be securely erasable memory.

The importer always creates an isolated source-replayed target. It never executes archive SQL. It verifies lineage before target creation, verifies exact source catalog before data restore, and uses only fixed identifiers from the admitted catalog with bound JSON values. CHECK/NOT NULL/UNIQUE constraints remain active. To restore histories without re-firing publication, retention or cleanup side effects, a **transaction-local replica trigger mode** is used inside the owned, unexposed target. No trigger definitions/enabled modes, grants, RLS policies or source constraints are changed. All FKs—including original NOT VALID FKs—are explicitly checked on source and restored data; MATCH SIMPLE/FULL are supported, unfamiliar FK modes fail closed. Exact all-row, sequence and catalog equality must pass before commit. Source-schema-first replay avoids constraint deparse/reparse AST drift; definitions are not normalized to make a gate pass.

The original source-created catalog is stored privately when ownership begins. Unknown tables/namespaces, catalog/ACL/owner/definition drift, unfamiliar relation kinds, domain/generated-column shapes, non-origin trigger modes, missing inventory, altered source files/lineage, invalid rows/FKs/sequences, media-reference/object/key drift, and archive decryption failure are refused. Limits are intentional: 100,000 retained rows, 48 MiB serialized row content, 10,000 metadata rows per catalog category, and 96 MiB encrypted package payload. Larger or unsupported inputs fail; this is not an unbounded production backup service.

## Finite commands and API

Use the repository's declared Node 22 toolchain and `--import tsx`. A stripped synthetic environment is mandatory; the guard rejects inherited database/provider/secret configuration. One example from the repository root is:

```sh
env -i HOME=/private/synthetic-home TMPDIR=/private/synthetic-tmp \
  PATH=/home/ubuntu/.nvm/versions/node/v22.23.4/bin:/usr/bin:/bin \
  NODE_ENV=test CIRCLES_DISABLE_DOTENV=1 EXPO_NO_DOTENV=1 \
  JWT_SECRET=synthetic-release-signing-material-never-a-provider-or-production-secret \
  CIRCLES_APP_ID=circles-release-synthetic \
  node --import tsx scripts/rehearse-application-content-recovery.mjs --pg-major 17
```

The finite rehearsal generates rich synthetic application data and fresh synthetic age/media keys, exports the generalized archive and imports it. It closes/destroys both source and target and removes its temporary archive/material; it emits only counts/hashes/coverage and does **not** claim HTTP observation. To retain an archive, call the exporter API with a private output path outside a caller-owned ephemeral seed directory, using that caller's synthetic recipient material:

```js
import {
  withApplicationRecoverySource,
  SELECTED_LINEAGE,
  exportApplicationContentArchive,
} from "./scripts/application-content-recovery.mjs";
await withApplicationRecoverySource(
  { pgMajor: 17, profile: SELECTED_LINEAGE },
  async (source) => {
    // Seed only source.fixture.owner with deliberately synthetic application rows.
    // Material and objects below are synthetic, private, local, original-key ciphertext.
    await exportApplicationContentArchive({
      source,
      sourceDirectory: "/private/synthetic-objects",
      keyMaterialFile: "/private/synthetic-media-keys.json",
      recipientFile: "/private/synthetic-recipient",
      outputFile: "/private/retained-synthetic-content.age",
    });
  },
);
```

Standalone import accepts only its owned-target arguments:

```sh
node --import tsx scripts/application-content-recovery.mjs --import-isolated \
  --archive-file /private/retained-synthetic-content.age \
  --identity-file /private/synthetic-identity.agekey --pg-major 17
node --import tsx scripts/application-content-recovery.mjs --check-full-prerequisites
```

The prerequisite check intentionally exits 1 while full lineage is unsupported. Archive/identity files and output directory must be owned, private, regular/non-symlink paths. The import target is destroyed on both success and failure; this is a drill, not persistent deployment.

## Actual application authorization evidence and integration

`tests/application-content-recovery.e2e.ts`, run with `vitest.application-content-recovery.config.mjs`, exercises the same archive/import engine on real PostgreSQL 16/17 outside ordinary unit discovery. Its global setup requires the existing exact stripped synthetic environment; it does not weaken that guard or inject production authority. It includes real Express/tRPC transport, shipped SDK JWT and durable PG session checks, request context, application account authorization and restricted PG reads. Only `getDb`/connection plumbing is redirected to the owned restored fixture. Fresh synthetic Circles sessions are issued after all archived session/pending rows are proven empty. Actor A and B see only their restored content; guests/provider bearers/forged actors/private-section injection/revoked sessions are rejected. Native/provider/physical-device acceptance is not inferred.

The tests additionally exercise cross-major exact-catalog refusal, multi-page data, bigint IDs, microseconds, receipt tombstones, membership/message watermarks, original-key media, scoped grant denial, archive/lineage/catalog/row/FK/sequence/key drift and genuine constraint deparse/reparse rejection. Successful CLI row checks alone are never called HTTP proof. PG16→17 and PG17→16 currently fail closed because PG17 adds the owner MAINTAIN (`m`) table privilege to the exact ACL. This is an observed metadata difference, not a constraint that is removed or normalized. Same-major PG16 and PG17 imports are supported independently; cross-major import requires separately admitted exact privilege/catalog migration.

No source manifest, historical migration, auth framework, server service or main/design repository is edited by this tool at runtime. Integration explicitly regenerated the source manifest with 0067 and the generalized recovery engine, admitted the genuine health replay, and added retained holds/recreate-empty auth to the inventory. Archives from a different source/replay contract intentionally fail; generate fresh synthetic archives rather than bypassing lineage validation. `scripts/run-release-regressions.mjs --suite recovery` now runs both health/recovery test files and both independent same-major drills. Never add a production DSN mode or normalize away catalog drift to close a checklist.
