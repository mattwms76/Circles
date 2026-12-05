# Circles release owner checklist

This is a checklist, not an execution record. Historical deployment/catalog statements in earlier versions are not evidence for the current source. All production, provider, hosting, device, signing and store outcomes remain **pending** until freshly observed against the integrated source. Repository implementation does not authorize a purchase, migration, deployment, provider call, push notification, signing or submission.

## Preserve the approved application

Keep Expo 58/React/React Native and the installed native-module versions. Keep `Circles`, `circles`, `com.circlesapp.circles` for both native identifiers, the warm existing design, light-only theme, hidden scrollbars/navigation, API **3000** and Metro **8081**. The configured app-link host defaults to `vibie.social`; that source setting does not prove DNS, association files or ownership. Do not rename identifiers or reinitialize the managed resource to produce a green checklist.

## Source and private database

- Record the final integrated Git commit and source-tree digest. Run the frozen install, TypeScript, zero-warning scoped lint, formatter, environment-template check, API build, complete retained test suite, exact-source CI, and Web/iOS/Android JS exports. An export is not a native build.
- Run `node scripts/run-release-regressions.mjs --suite all` on Node **22.23.4**, with the locked pnpm **9.12.0** dependencies, actual PG16/PG17, age and tar installed. The runner strips inherited environment values and creates bounded synthetic fixtures. Review the generated logs/JUnit/evidence ledger under `artifacts/release-regressions/`; do not promote its synthetic evidence to provider/device evidence.
- Obtain owner approval and an encrypted current-scope backup before any real schema action. Review the immutable approved SQL and actual current catalog. Private PostgreSQL remains authoritative; do not substitute Supabase public application tables or manufactured production fixtures.
- Apply only separately approved current successors and verify the exact readiness/recovery/catalog contract, including column grants, append-only audit DML, relationships, indexes, policies, sequences, routine identities, current daily-health successor and empty transient capabilities. Schema mutation is **pending**, not performed by this repository task.
- Resolve the historical receipt-key candidate and takedown UPDATE privilege-contract discrepancy against the actual owner-approved catalog. The local selected-feature drill deliberately refuses those unsupported historical claims. Do not disable the verifier or edit expected fingerprints merely to pass.

## Backup and restore

Follow `docs/current-release-regressions.md`. The current fixture rehearsal uses actual age/tar/pg_dump/pg_restore, both dedicated and legacy media derivations, all-account original keys, and every currently registered media reference source, including held Stories. It is a synthetic selected-feature rehearsal, not an all-production-data restore.

Before a real release, inventory every private schema and durable account column, media provider objects and media derivation material; exclude and recreate empty raw OAuth/device/proof capability data. Review key custody, complete archive scope and checksums. Perform an owner-approved isolated complete recovery, verify all original keys/references and the exact source schema, and record the current catalog evidence. No live data, bucket contents or provider settings have been touched here.

## Providers and hosting

Google is included in the approved scope; its opt-in real client/callback/issuer/subject/linking/deletion rehearsal is still pending. Email/password provider, age provider, mail/push, storage, TURN/SFU and upstream erasure are likewise pending real-provider configuration and acceptance. Use `.env.example` and the source provider adapters; do not paste credentials into evidence, logs, links, a public bundle or this checklist. Keep unavailable paths fail-closed and erasure progress honest.

Review a stable HTTPS host, same-origin browser API, static route fallback, `/media/` authorization, OAuth callback, verified ingress/TLS and links. Keep API3000/Metro8081 internally fixed. Reboot and child-crash supervision must be tested on the actual persistent hosting environment; a sandbox background process or managed-resource outage is not persistent-host proof. Run no hosting/native/provider action from this checklist without separate authorization.

## Native and store acceptance

Follow `docs/phases-1-9-device-acceptance.md` on real physical iOS and Android devices using custom signed native builds, not Expo Go, JS exports, simulators or mocks. Check source identity and exact artifact SHA256, provenance and signing records; inspect the signed package manifest/Info.plist and signing verification using the platform's actual tooling. Record observation references without signing keys or account data.

Generate `deployment/phases-1-9-acceptance.template.json` with `node scripts/check-phase-acceptance.mjs --template`. It intentionally starts with `pending` and `null` evidence. Complete the owner-reviewed evidence, then attach it as `phaseAcceptance` to the legacy value-free release attestation. Run both gates with actual local artifact bytes:

```sh
node scripts/check-phase-acceptance.mjs --input /private/acceptance.json --artifacts-dir /private/artifacts
node scripts/check-release-readiness.mjs --input /private/release-readiness.json --artifacts-dir /private/artifacts
```

A zero exit verifies structured owner attestations and local artifact bytes, not independent provider/device/store outcomes. The checker cannot verify a signing identity or store receipt merely from text. Keep every external item pending until its own genuine evidence exists. Only after owner-approved real device/network/provider acceptance may the existing Live acceptance gates be enabled. Signing, store enrolment, payment, upload and submission are separately authorized owner actions and remain pending.
