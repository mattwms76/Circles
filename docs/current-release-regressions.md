# Current-feature regressions and recovery rehearsal

## Reproducible local run

Install the locked dependencies with genuine pnpm9.12.0 on Node22.23.4. Install real PostgreSQL16 and PostgreSQL17 binaries under `/usr/lib/postgresql/{16,17}/bin`, plus `age`, `age-keygen` and `tar`. No provider credentials, DSN or `.env` is needed. The dedicated CI workflow installs/verifies both majors, preserves the frozen lockfile and stores actual source-specific logs, JUnit and evidence; that workflow is implemented, not claimed to have run remotely.

```sh
node scripts/run-release-regressions.mjs --suite all
# Independent finite subsets:
node scripts/run-release-regressions.mjs --suite current-http
node scripts/run-release-regressions.mjs --suite auth-provider
node scripts/run-release-regressions.mjs --suite recovery
```

The runner accepts only these fixed suites. It constructs a new synthetic environment, never forwards real DSNs/secrets, uses per-run private caches, and gives each operation a bounded deadline. API3000 and Metro8081 are not occupied. Fixtures use private disposable clusters, bind no provider and close pools/listeners/clusters in finalizers. Successful logs report completed finalizers; failed/timeout cleanup is marked unverified rather than invented. Generated evidence never closes a provider, hosting, device or store requirement.

## What is real and what is doubled

The current HTTP fixture uses Express/tRPC, actual production context/JWT/session verification, current services, bounded PostgreSQL queries, source SQL and the genuine restricted runtime-role pool. Only the connection owner is supplied by the synthetic fixture. It tests anonymous/provider-bearer/forged-actor/revoked-session rejection, actor-specific bounded export/cursor/private-relation negatives, destructive proof/foreign email/actor injection negatives, immutable-subject one-use Google deletion proof and post-erasure receipt privacy. It also exercises exact current mandatory/foundation catalog truth, protected audit mutation denial and missing durable-table refusal on both majors.

The inherited lifecycle tests continue to cover late login/link and password-recovery ordering, capability replay/expiry and durable outbox/provider-erasure behavior. Google protocol tests use locally generated signing keys and synthetic fetch doubles. The added exchange tests pin the URL, callback and PKCE verifier, reject invalid codes before fetch, handle refused/bodyless/oversize/malformed responses and never call Google/JWK endpoints. No provider bearer is accepted as a Circles session. These are **provider-contract fixtures**, not real Google, email or age-provider acceptance.

## Current migration coverage and limits

`tests/helpers/release-current-pg-fixture.ts` is the single selected current application-feature migration inventory, with immutable source-file SHA256 recorded by the rehearsal. It replays the current feature successors through0065 and available predecessor health pairs unchanged. An explicitly labelled synthetic initial browser-deny policy reconstruction and reduced0030 prerequisite support the private fixture; neither is a production migration or a full historical admin/cron installation.

Meaningful refusals remain tests:0022 refuses the current0015 integer receipt primary key; the complete application recovery DML verifier refuses the takedown UPDATE grant currently restated by0045/0060. No grant is changed or check disabled to manufacture readiness. Historical daily-policy/receipt wrappers, admin/provider/public policies and the final current health successor require owner-approved actual catalog review and isolated complete-source replay. They remain **pending**. This fixture's positive successor-catalog assertions must not be described as a passing complete historical operational migration chain.

## Actual all-account media/archive rehearsal

`rehearse-current-recovery.mjs` accepts only `--pg-major 16|17`, creates its own keys/objects/accounts and never reads caller DSNs/provider material. For two synthetic accounts it creates authenticated ciphertext frames using a dedicated key and the real legacy session derivation. Both accounts have references from all nine registered sources: profiles/avatar, profiles/cover, circles/image, posts/media, video posters, messages/media, stream thumbnails, live-chat avatars and held Story media. No actor-owned source is dropped to narrow the scope.

The script uses the actual exporter/importer, age recipient/identity tooling and tar; verifies checksum, two restored objects and eighteen restored references on both PG majors; creates an encrypted database+media archive using real pg_dump; checks the recovered database checksum; reconstructs the exact accepted source schema and uses real pg_restore to restore original account/reference IDs and sequence values with constraints/triggers active. Transient capability tables remain empty. It removes the synthetic plaintext staging, private keys, objects and every cluster afterward. Output records only safe counts, hashes, source migration identities, execution status and limitations. It is not a production archive or generic production importer.

Why replay source schema before data? PG dump deparses a BETWEEN expression into nested AND. Parsing that text on restore can flatten the constraint AST, changing `pg_get_constraintdef` and the exact expected catalog digest despite equivalent logic. The rehearsal keeps the gate unchanged and rebuilds from immutable reviewed source first; its fixed data ordering is explicitly specific to this synthetic dataset. An operator must separately review the complete production dependency/import plan, archived schema source/version and exact catalog, rather than using this dataset-specific ordering on arbitrary production data.

## Acceptance outputs

`deployment/phases-1-9-acceptance.template.json` is the 49-criterion pending-only evidence template. The validator requires a closed inventory, native identities/ports/theme, current source commit/tree binding, a reviewer reference, correct evidence boundary, recent observation time and local artifact SHA256/signing/provenance references. Provider/device/schema evidence cannot be replaced by fixture evidence. Local byte hashing rejects missing, changed, unsigned, wrong-platform and symlinked artifacts; it does not independently inspect package signing or prove that a physical device/provider/store action happened.

The legacy release checker now requires this phases1–9 attestation for store gating and actual artifact bytes at its CLI. JS exports, Preview, fixtures or an unsigned archive remain insufficient. Complete exact-source CI, a full owner-reviewed private schema rollout/recovery, real Google/email/age/Live/storage/push, persistent hosting, signed physical-device acceptance and store actions all remain pending until actually observed.
