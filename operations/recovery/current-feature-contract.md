# Current feature recovery contract

`current-feature-recovery-manifest.json` and `scripts/check-current-recovery.mjs` are a checksum-bound **source scope**, separate from the historical 27-table DB-12 manifest. The historical manifest and its original evidence remain unchanged and must not be presented as current feature-complete assurance.

The current scope enumerates mandatory application and Story/publish relations, optional durable identity/media-ledger state, preserved admin/operational history, OAuth state to recreate empty, migration checksums, exact runtime DML and a complete reviewed policy set. A changed or missing source file, migration, relation, column or policy contract invalidates it. The checker has no database/provider client. It labels any supplied complete redacted evidence `owner_attested_not_independently_verified`, never observed restore proof.

```sh
node scripts/check-current-recovery.mjs
node scripts/check-current-recovery.mjs --evidence-file /private/recovery-evidence.json
```

Source regeneration is deliberate and does not apply migrations or attest a backup:

```sh
node scripts/check-current-recovery.mjs --write-source-manifest
```

## Readiness and recovery verifier

`shared/database-mandatory-contract.mjs` makes every current mandatory table and column an explicit catalog requirement. Core `critical_contract_ready` incorporates it; a high diagnostic table count from unrelated relations cannot compensate for a missing mandatory relation or column. Existing exact critical type/constraint/trigger contracts remain intact. Additional columns may be compatible with core readiness, while the operator recovery gate retains an exact application-column inventory.

`shared/database-recovery-contract.mjs` carries the current baseline through 0060. Append-only audit/report-attempt/age records, read-only migration markers, selectively mutable safety/share records and ordinary all-DML tables have explicit distinct grants. `scripts/recover-api.mjs` checks the complete current policy set, including legitimate restrictive deny policies and preserved reviewed admin policies; unknown, missing, altered, permissive-replacement or role-drift policies fail. The identity sequence inventory includes the safety/audit sequences omitted by the earlier verifier.

The recovery CLI remains portable as one file, so its declarations intentionally mirror the shared module. `operations/tests/recovery-contract.node.mjs` requires their equality. Do not edit only one copy or widen runtime grants/remove deny policies to satisfy the gate.

## Integration after actual 0061–0066 acceptance

No exact later fields are guessed in this patch. For each accepted migration, obtain its author's actual schema/table/column/type/nullability/default/ordinal/FK/index/routine/grant/sequence/RLS/policy delta and then:

1. Extend `shared/database-recovery-contract.mjs` and the mirrored declarations in `scripts/recover-api.mjs`. Preserve explicit per-table/column mutation contracts, including immutable DOB and append-only audit boundaries. Add a reviewed complete policy variant only for a real accepted state, never by namespace/policy-count wildcard.
2. Extend `shared/database-mandatory-contract.mjs` with every mandatory actual relation/column. Optional configured features keep their existing exact dedicated readiness gates. Extend exact type/constraint/routine readiness in `server/_core/database-contracts.ts` where the feature depends on it.
3. Add actual auxiliary durable and recreate-empty state to `buildCurrentRecoveryManifest`. Auth pending/handoff tables need an explicit empty-after-restore rule; durable security/erasure/age/live cleanup/write receipts must not be omitted. Regenerate the manifest **after** source reconciliation.
4. Extend the admitted fixture migration chain in actual dependency order. `scripts/lib/recovery-migration-replay.mjs` commits the guarded 0048 enum additions individually and rejects unfamiliar mixed layouts; it is a fixture helper, not a production migration CLI. The existing safety fixture's omitted 0048 and substituted 0031 relationships still need parent reconciliation into the final accepted full-chain drill. Do not call this unit's deliberately selected baseline/age/audit/reaction drill a full-chain test.
5. Compare a current operational health-function replacement with its exact predecessor; preserve unrelated function body, ownership, search path, ACLs, history and schedules. This patch does not replace historical health functions or invent later health SQL before the actual feature deltas exist.
6. Run strict PG16/17 schema/catalog/HTTP drills on the integrated source. Current local tests cover actual PG catalog predicates and selected real migrations, plus real age/media-reference import; they do not prove full application-database recovery, app authorization after restore or provider activation.

## Evidence that remains external

A source contract does not establish real archive contents, provider-owned auth recovery, all object versions, owner key custody, a full private database restore, production schema activation, health-job installation or release. Those outcomes require their actual approved targets and evidence. This source task made no provider calls, production writes, live migrations, deployments, remote pushes or key/signing changes.
