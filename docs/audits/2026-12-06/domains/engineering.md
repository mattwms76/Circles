# Engineering audit: testing, operations, recovery and release readiness

**Baseline:** `73be3283f19ed7d612faba5b982976bc9b42c1ce`, tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`; reviewed 6 December 2026. This was a read-only source audit, not deployment, a penetration test, provider verification or native-device acceptance.

## Summary

The combined app has substantial reliability engineering: credential-free CI, explicit PostgreSQL requirements, source-bound health/recovery contracts, guarded process ownership, durable maintenance jobs, safe readiness DTOs and release evidence gates that distinguish synthetic checks from external acceptance. Fresh isolated TypeScript, zero-warning lint, API compilation, environment-template/CI-environment and recovery-manifest checks passed. Three selected test files passed **23/23 cases**. Offline API recovery discovery found **43/43 supported queries and no inventory drift**.

There is **one newly reproduced implementation defect**: Expo's custom environment loader still reads local `.env` despite the isolation flags, and overwrites explicitly empty injected settings. This compromises the claimed local build/check isolation, but this audit did **not** demonstrate bundled-secret leakage or production exposure. The frozen audit checkout has no `.env` and remained clean.

Release acceptance remains open. The known hosted pre-step CI failures and unavailable original admin/provider/cron installer material are **existing boundaries, not new regressions**. Current exact0067 health and generalized selected-source DB/media recovery are implemented; neither is a substitute for full original-lineage or production release proof.

## Reviewed scope and evidence

Repository references below are relative to the frozen commit. A source link can be formed using `https://github.com/mattwms76/Circles/blob/73be3283f19ed7d612faba5b982976bc9b42c1ce/` followed by the path and line anchor.

- **Project and build:** `package.json`, `.nvmrc`, `.npmrc`, `pnpm-lock.yaml` baseline checksums, `app.config.ts`, `eas.json`, `tsconfig.json`, `Dockerfile`, `.dockerignore`, `public/_headers`, `scripts/build-published-web.sh`, `scripts/check-static-build-env.mjs`, `scripts/load-env.js`, `scripts/check-env.mjs`, and declared dependency policy/consumer tests. No package installation, registry audit or dependency mutation was performed.
- **CI/testing:** all three `.github/workflows/` files, `.github/dependabot.yml`, `vitest.config.mts`, `tests/helpers/require-postgres.setup.ts`, `scripts/verify.mjs`, release regression/isolation runners, selected readiness tests, published-build tests, container source contracts, exact0067 tests and generalized recovery HTTP/PG tests. Test counts are not line/branch coverage; no new coverage instrumentation or full strict-suite run was attempted.
- **API/configuration:** `server/_core/index.ts`, `readiness.ts`, `database-contracts.ts`, `env.ts`, `runtimeSecurity.ts`, `local-dev.ts`, `server/db.ts:1–180`, `scripts/lib/local-bootstrap.mjs`, and the native API-config consumer in `constants/oauth.ts`/`lib/_core/api.ts`.
- **Recovery:** `scripts/recover-api.mjs` target binding, definition/discovery, verification and orchestration paths; `scripts/check-current-recovery.mjs`; all of `scripts/application-content-recovery.mjs` and `scripts/lib/application-content-catalog.mjs`; replay adapter; `operations/migrations/0067_circles_ops_current_health.sql` anchors and security pre/postflight; current health/recovery runbooks and associated tests. Large historical recovery utilities were scoped through their current integrations/runbooks rather than re-audited as independent products.
- **Operations/observability:** preview proxy, foreground supervisor ownership/readiness/drain/retry paths and associated process-group test, persistent API service template, maintenance scheduler and media-deletion scheduler tests, server/client reporter implementations/tests, pure synthetic watchdog evaluator, current maintenance banner/status, hosting and operations-release runbooks.

## Existing strengths

### Reproducible, appropriately separated validation

Node **22.23.4** and pnpm **9.12.0** are declared; frozen installs, digest-pinned images/actions, read-only repository permissions, disabled checkout credential persistence and PR-separated dependency caching are present (`package.json:135–138`; `.github/workflows/ci.yml:9–49,90–119`; `Dockerfile:1–25`). Dependency overrides and installed-consumer regression tests exist, rather than treating version strings alone as compatibility proof (`package.json:139–183`; `tests/dependency-security.test.ts:44–113`). The recorded 2 December zero-advisory audit and ESLint compatibility/support gate in `docs/dependency-security.md:5,47–72` are **retained repository evidence**, not a fresh security assessment here; no new CVE claim is made.

Strict CI explicitly requires both PostgreSQL majors and `age`, preventing missing infrastructure from silently converting relevant database/recovery suites into skips (`tests/helpers/require-postgres.setup.ts:5–50`). Local `verify` deliberately permits a warned non-PG fallback; that weaker laptop gate must not be relabeled strict release evidence (`scripts/verify.mjs:43–75`). Render tests have their own alias-aware project, and release-current/generalized recovery E2E have separate discovery/configuration. The release runner creates stripped child environments, binds an evidence ledger to source, bounds subprocesses and removes its private cache (`scripts/run-release-regressions.mjs:30–89,164–209`; `scripts/lib/release-isolation.mjs:1–25`). Some tests are source contracts; the recovery E2E additionally uses real HTTP, shipped JWT/durable session checks and restricted PostgreSQL, while explicitly doubling only connection plumbing (`tests/application-content-recovery.e2e.ts:33–46,275–395`). Those different layers are not interchangeable.

### Liveness is not mistaken for data readiness

`/api/health` is process liveness; `/api/ready` uses restricted-role catalog/permission evidence, mandatory current columns/foundation fingerprint and shared rate-limit readiness. Optional Live and media capability readiness are separate booleans (`server/_core/index.ts:622–630`; `readiness.ts:43–77,92–178`; `database-contracts.ts:21–109`). Failed queries do not disclose driver text. Production Live needs both release acceptance and platform enablement, not just configured relay settings. The selected tests freshly confirmed null/unrestricted-role/critical-contract/rate-store refusal and independent Live/media composites.

API ingress has bounded headers, URI/body/batch/concurrency budgets, pre-parser admission, private no-store responses and trusted-hop-only TLS behavior (`server/_core/index.ts:43–68,103–107,324–403,537–612`). The process-local gate is explicitly defense in depth, not a distributed edge/WAF guarantee. The preview proxy forwards only `/api/` to fixed loopback API3000, strips caller forwarding/identity headers, streams bodies and tears down aborted upstreams (`scripts/preview-api-proxy.cjs:5–41,144–242`). Actual published routing and edge controls still need operator acceptance.

### Recovery and cleanup refuse unsupported authority

API recovery validates the canonical target before reading bearer files, refuses redirects, separates anonymous denials from positive reads, treats missing IDs/live context as incomplete, and requires strict completeness (`scripts/recover-api.mjs:2525–2567,3622–3804,4428–4529`). Apply preflights the database/schema before the existing named service restart; verify-only never restarts or opens the database (`:4476–4574`). Offline discovery here found no current query-definition drift.

0067 requires explicit owner approval, exact predecessor body/definition/ACL/search path and unique anchors; it preserves function OID/security metadata after replacement (`operations/migrations/0067_circles_ops_current_health.sql:820–858`). Tests retain the authentic predecessor, assert unchanged boundaries/history, reject reapplication/drift and preserve deliberately false missing-policy/import-marker results (`tests/current-daily-health-0067.test.ts:36–57,59–205`). Its presence does not prove production activation.

Generalized recovery uses a live tool-owned source capability, exact replay/source/catalog binding, bounded explicit-column row pages and exact sequence state. Sessions/pending capabilities are recreated empty, while identity/security/erasure histories persist. Restore uses bound row data rather than archive SQL, checks every FK including NOT VALID constraints, verifies exact rows/sequences/catalog before commit, authenticates original-key ciphertext and destroys the isolated target (`scripts/application-content-recovery.mjs:38–55,146–206,248–375,474–646`; `scripts/lib/application-content-catalog.mjs:124–179`). Tests include actor-separated restored reads, provider/forged/revoked denial and cross-major refusal (`tests/application-content-recovery.e2e.ts:275–405`). No restore was freshly executed in this audit.

Maintenance runs under transaction-scoped advisory locks, bounded batches, nonoverlap and category-only failures. Deletion requires genuine provider authority, while reclamation remains able to inspect abandoned reservations without it (`server/maintenance-scheduler.ts:109–218,232–334`; `tests/media-deletion-scheduler.test.ts:62–119,182–220`). Existing privacy holds and database story-purge ownership must be retained.

### Process and release boundaries are honest

The supervisor verifies PID/start-tick/process-group identity, refuses busy listeners, records readiness degradation without restart churn, bounds restart retries, and records a clean stop only after its owned group is empty (`scripts/lib/dev-supervisor-core.mjs:148–229,1224–1317,1382–1540`; `tests/supervisor-group-drain.test.ts:123–212`). It is foreground Linux/procfs tooling, not proof of reboot persistence. The hardened systemd template is not an installed service (`operations/supervision/circles-api.service.example:1–37`).

Release checkers bind phase evidence to source, age and required evidence boundary; pending/synthetic/device-export substitutions cannot close acceptance, and store CLI success also requires actual artifact bytes (`scripts/check-phase-acceptance.mjs:288–452,454–488`; `scripts/check-release-readiness.mjs:609–647,841–897`). They explicitly remain owner attestations, not independently observed provider/device/store outcomes. Native IDs `com.circlesapp.circles`, scheme `circles`, light style and API3000/Metro8081 remain unchanged (`app.config.ts:9–24,88–114`; `scripts/check-phase-acceptance.mjs:9–17`). JS exports and EAS profile declarations do not certify signed installation, Hermes/device permissions or network behavior.

## Material findings

### ENG-01 — Custom Expo loader bypasses dotenv isolation and empty-value priority

**Medium · reproduced defect · high confidence.**

**Trigger:** Run an export/config-importing check from a workspace containing `.env` while `EXPO_NO_DOTENV=1` and/or `CIRCLES_DISABLE_DOTENV=1`; alternatively, intentionally inject an empty public setting while `.env` contains a stale value.

**Trace/evidence:** `app.config.ts:1–2` always imports `scripts/load-env.js`. That loader reads `.env` unconditionally (`scripts/load-env.js:9–29`), tests truthiness rather than absence (`:24–27`) and repeats truthiness-based public alias mapping (`:32–48`). The static build checks its environment **before** invoking Expo, then sets the Expo disable flag (`scripts/build-published-web.sh:16–18,30–35`); `scripts/check-static-build-env.mjs:5–12` does not intercept a later load. The synthetic reproduction had both flags set and a passing pre-import static gate, but loaded a synthetic server setting, replaced an explicitly empty `EXPO_PUBLIC_API_BASE_URL`, and failed the gate after import. The temporary fixture was removed in `finally`.

**Impact:** Claimed credential-free local config/build isolation is not dependable when local `.env` exists. Stale public configuration can enter the native manifest (`app.config.ts:76–92`), which the native client consumes (`constants/oauth.ts:20–31,102–115`). Browser API requests have the existing same-origin countermeasure. This is not evidence that server secrets were serialized: `app.config.ts:74–92` has a public subset, `.env` is absent in the audit checkout, and production API bootstrap is separate. The protected API loader correctly preserves empty injected values and excludes legacy database URLs (`scripts/lib/local-bootstrap.mjs:13–16,55–71`); its protection does not fix the Expo loader. Existing published-build tests check output/script shape, not this temporary `.env`/disabled-flag condition (`tests/published-web-build.test.ts:30–70`).

**Recommendation:** Make the custom Expo loader skip filesystem loading under the explicit disable flags; preserve injected values using `=== undefined`, including alias handling. Add isolated temporary `.env` regressions for both flags, empty settings, canonical-versus-legacy mapping and config serialization. Keep development loading opt-in/appropriately protected and do not change app identity or rotate secrets as a workaround.

### ENG-02 — Exact-source hosted and external release acceptance is incomplete

**High · validation gap · high confidence about the missing proof; no established runtime defect.**

**Trigger:** Promote this source, claim a signed/store-ready release, or enable production Live using local/source/synthetic evidence alone.

**Evidence:** Parent's fresh read-only status confirmation at **08:41 UTC** in `../ci-status.json` records only automatic push runs [47544528222](https://github.com/mattwms76/Circles/actions/runs/47544528222) and [47544528217](https://github.com/mattwms76/Circles/actions/runs/47544528217), both completed failure for this exact SHA. Existing evidence records zero job steps, unavailable logs/403 annotations and an unestablished cause. No new hosted run or success was obtained. Release source explicitly requires successful exact CI, signed artifacts, physical devices, links/accessibility/network/provider/hosting/schema outcomes (`scripts/check-phase-acceptance.mjs:162–243`; `deployment/operations-release.md:9–19`). The fresh checks here do not establish those outcomes.

**Impact:** Availability, signed-native integration, original installation parity and real-account/provider behavior remain unqualified for release. This is a **known gate**, not a newly caused CI bug or evidence of a production outage.

**Recommendation:** Retain pending acceptance and existing feature switches. Through a separately authorized release operation, establish the hosted failure cause from actual provider evidence and obtain exact-source successful CI plus approved signed-artifact/device/provider/hosting/migration observations. Do not infer cause from the very short failed run or substitute this audit's narrow checks for the full release gate.

### ENG-03 — Recovery is intentionally selected-source/same-major, not full installation recovery

**Medium · intentional limit · high confidence.**

**Trigger:** Request the `full` profile, cross-major import, an archive exceeding declared bounds, or disaster recovery requiring the absent original private admin/provider/cron installation.

**Evidence:** `scripts/application-content-recovery.mjs:51–55,146–159,627–644` explicitly refuses full lineage and always reports `full_r5_complete: false`. The selected profile restores 70 retained tables and 42 sequences, recreates five present capability/session tables empty and reports eight missing admin relations in tests (`tests/application-content-recovery.e2e.ts:130–157`). Same-major imports are supported; PG16↔17 exact owner-ACL drift is refused (`:397–405`). The actual 0067 tests preserve false original-policy/import-marker gates (`tests/current-daily-health-0067.test.ts:137–166`). Missing original executable installers/jobs cannot be reconstructed from catalog hashes (`docs/current-daily-health-0067.md:38–48`).

**Impact:** The reduced-profile rehearsal cannot establish complete service disaster recovery, even though generalized application-row/media recovery is already implemented and valuable. There is no demonstrated silent data-loss defect; unsupported conditions fail closed.

**Recommendation:** Keep the refusals and explicit coverage. Before full R4/R5 acceptance, obtain authentic owner-held executable lineage/provider/cron material and approved full backup/restore evidence. Admit any cross-major privilege/catalog transition separately; never normalize away MAINTAIN ACL drift, invent policies/import markers, force the incompatible 0022 candidate through, or label the existing synthetic profile a production backup service.

## Specific enhancements beyond the implemented baseline

### 1. Owner-only reliability console with durable job freshness — M

**User benefit:** Matt can distinguish process downtime, core data degradation, disabled capabilities and stalled deletion/erasure/live cleanup without inspecting sensitive logs or waiting for user reports.

**Current baseline:** Safe readiness booleans, local supervisor status/logs, maintenance outcome categories and a pure synthetic freshness evaluator exist. The latter explicitly has no scheduler/database reads or alert delivery (`operations/security-tools/sec27-health-watchdog-evaluator.mjs:2–7,33–58`). The app already has a maintenance banner; this proposal is not another generic maintenance notice.

**New delta:** Add a narrow operator-only aggregate reader and durable per-job completion/failure timestamps, lease state, bounded pending counts and oldest-due age. Present deployment/source binding and independently show core/Live/media/job freshness. Optionally add owner-approved deduplicated incident/recovery delivery with tested outage handling; no restart or cleanup action in the console.

**Dependencies:** An approved private additive operations schema/reader grant; scheduler outcome instrumentation; existing operator authorization; explicitly selected persistent alert execution/transport if enabled; extend health/recovery contracts and tests together.

**Privacy/age/account safeguards:** No user IDs, DOBs, media/object keys, private-circle titles, content, tokens or DSNs in aggregates or alerts. Separate operator authority from ordinary app admin/member access. No teenager-specific drill-down or membership exposure.

**Proposed metric:** In synthetic blocked-job and provider-outage drills, every missed configured completion deadline produces one incident within the configured detection budget and one recovery transition; zero duplicate deliveries during a sustained incident and zero forbidden fields in captured payloads. These are proposed acceptance measures, not observed product metrics.

**Source refs:** `server/_core/readiness.ts:64–77`; `server/maintenance-scheduler.ts:232–334`; `server/log.ts:10–45`; watchdog evaluator above.

### 2. User-controlled, previewable support diagnostics packet — M

**User benefit:** A member experiencing a failed sign-in, inaccessible media or live reconnect can share useful technical context without exposing private-circle activity or reproducing the issue repeatedly.

**Current baseline:** A maximum of 20 sanitized client breadcrumbs and pluggable reporters exist (`lib/error-reporter.ts:9–66`); connectivity is a reachability hint, not authorization/readiness (`lib/connectivity.ts:13–17,52–74`). There is no reviewed user-facing diagnostic export flow.

**New delta:** Add an explicit “Prepare support diagnostics” action containing build/source identifier, platform, allowlisted boundary/error categories, connectivity hint and safe capability booleans, with a preview and manual save/share/cancel. Exclude raw errors even though the pluggable reporter callback currently receives them. Do not silently upload or perform mutations to create a diagnostic context.

**Dependencies:** Shared allowlisted diagnostic schema, accessible account/support UI, localized copy, bounded serializer/retention, safe local export/share capability and negative payload tests. Fix ENG-01 before trusting a build's environment-isolation claim.

**Privacy/age/account safeguards:** No URLs/query strings, bearer/cookies, content/drafts, device identifiers, account IDs, recipient IDs or DOB. Clear account-bound breadcrumbs on account change/logout before gathering the packet. Explicit consent and preview apply equally to teens; no new contact channel or automatic external telemetry.

**Proposed metric:** A synthetic fault matrix generates a schema-valid packet with the intended category/build context for every supported scenario, while seeded secrets/private content/account-switch breadcrumbs appear in zero exported packets; cancel produces zero transfers.

**Source refs:** `lib/error-reporter.ts:16–57,68–86`; `tests/error-reporter.test.ts:17–35`; `lib/connectivity.ts:52–74`; `components/platform-maintenance-notice.tsx:14–26`.

### 3. Release evidence collector, not another attestation checklist — M

**User benefit:** Matt can see exactly which tested binary/source is qualified and avoid releasing a build that passed only JS export or an obsolete checklist.

**Current baseline:** Phase/release validators already check exact-source, freshness and evidence boundaries and hash local native artifact bytes. EAS preview/store profiles are declared, but real native/provider/device outcomes remain external (`scripts/check-phase-acceptance.mjs:288–452`; `eas.json:5–17`).

**New delta:** Add a read-only local collector that extracts actual signed APK/AAB/IPA identity/version/signing-certificate metadata, correlates artifact hashes with source/CI/build receipts, and generates a ready-to-review qualification view. Identify mismatched top-level release and phase artifact digests, missing observed journeys and stale evidence. Keep manual operator sign-off and visibly distinguish extracted facts from attestations; never claim a certificate alone proves device or store acceptance.

**Dependencies:** Approved platform artifact inspection tools, defined evidence schema and private receipt storage, parent-authorized CI/build metadata acquisition, existing validators and native acceptance plan. No automatic dispatch, signing, store submission or deployment.

**Privacy/age/account safeguards:** Store only non-secret binary identity/digests and opaque evidence references, not signing private keys, provider credentials, real device IDs, account data or recorded teen/private-circle journeys. Restricted operator review; preserve current native IDs and scheme rather than invent new ones.

**Proposed metric:** All deliberately swapped-source, unsigned, wrong-identity, digest-disagreement, missing-device and stale-evidence fixtures remain blocked; a complete approved fixture correlates every claimed artifact to actual bytes without changing the existing external-proof boundary.

**Source refs:** `scripts/check-phase-acceptance.mjs:359–449`; `scripts/check-release-readiness.mjs:650–760,866–897`; `scripts/verify-native-readiness.mjs:191–269`; `app.config.ts:9–24`.

## Fresh checks actually executed

All execution used `bash <audit-workspace>/run-isolated-check.sh engineering …`, which supplies stripped environment and engineering-owned HOME/TMP/cache. The initial direct invocation of the wrapper failed **126 / permission denied** before any check ran; invoking the same reviewed wrapper through Bash resolved this audit-tooling permission issue without changing it.

The following sequential commands each exited **0**:

```sh
node scripts/check-env.mjs --template
node scripts/check-env.mjs --mode ci
node scripts/check-current-recovery.mjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/eslint/bin/eslint.js . --max-warnings=0
node_modules/.bin/esbuild server/_core/index.ts --platform=node --packages=external --bundle --format=esm --outfile="$XDG_CACHE_HOME/api/index.mjs"
```

Recovery source contract hash: `93692cefc40dce26e9418ee99dbc43af6a99cda0f13d06c7bb6c5af128dc6127`; assurance explicitly `not_supplied`, external outcomes false. API compile output was engineering-cache-only, not `repo/dist`, approximately 1.1 MB. Compilation is not a running API/readiness result.

```sh
node node_modules/vitest/vitest.mjs run tests/backend-readiness.test.ts tests/readiness.test.ts tests/release-isolation.test.ts --maxWorkers=1 --reporter=default
```

**3 files, 23 cases passed, no reported failures/skips**, 2.64 seconds. These selected tests used doubles and opened no app/PG/provider service. The setup only verified required local tooling; it is not fresh database execution evidence.

```sh
node --input-type=module -e 'import {deriveEndpointInventory} from "./scripts/recover-api.mjs"; const v=deriveEndpointInventory(process.cwd()); console.log(JSON.stringify({queries:v.endpoints.length,supported:v.endpoints.filter(x=>x.supported).length,drift:v.drift}));'
```

**43 queries, 43 supported; missingConfigured/unsupported/classificationMismatch all empty.** Offline source discovery only; no endpoint contacted.

The loader reproduction ran `node --input-type=module -e` under the same wrapper, created a private temporary `.env` containing only synthetic sentinel values, set `EXPO_PUBLIC_API_BASE_URL` explicitly empty, imported the unchanged absolute `scripts/load-env.js` from that temporary cwd, and removed the fixture in `finally`. Actual boolean output was:

```json
{
  "disableFlagsSet": true,
  "staticGateBefore": true,
  "syntheticServerSettingLoaded": true,
  "explicitEmptyPublicSettingReplaced": true,
  "staticGateAfter": false
}
```

Exit **0** means the reproduction completed, not that the isolation behavior was correct. Node also emitted a module-type performance warning; this is not a security finding. A final read-only `git status --porcelain` was empty; `.env` existence check returned absent. Owned temporary fixture cleanup completed; no listeners, clusters, jobs or provider sessions were created.

## Boundaries and citations

The retained 5 December design evidence reports 492 files/3,896 strict cases, full static/API checks and unsigned platform exports. It was not rerun here. Fresh format checks, full strict/HTTP/PG/recovery suites, container build, Expo export, signed/native/device/accessibility/link/network acceptance, hosting/ingress/service installation, production migrations and provider operations were deliberately not executed.

No external search or advisory lookup was materially needed. Accordingly, there are no newly researched external guidance citations or speculative CVE findings; ordinary implementation claims use frozen source references. Hosted CI links above come from the parent's saved fresh read-only status inspection, not subagent provider calls.
