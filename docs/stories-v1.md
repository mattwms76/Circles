# Stories v1

Stories are independent of Moments and the normal post feed. The Home portrait row opens a full-screen viewer for real active Stories, with unread/watched rings and an Add story entry. The composer offers Story alongside Moment, Circle and Go Live. Stories accept text, an owned validated photo, or an owned validated MP4, with a caption of at most 2,000 Unicode code points. Per-author publication is bounded to 30 Stories in a rolling 24-hour window, including deleted publications; ambiguous retries use the same operation identity.

## Viewing and watched status

The viewer offers segmented progress, previous/next taps and swipes, press-to-pause, close, photo/video/text, safe-area captions, and loading/retry/expired states. Playback pauses on background, blur or a held press. Still Stories use a five-second segment; videos are bounded to 30 seconds of viewer playback. Watched status is recorded only after loaded content has actually been visible in the active viewer for the defined 750 ms threshold. Merely requesting/prefetching the rail or author page never records a view. The first watched timestamp is immutable and repeat watch calls are idempotent. Watched status is private to the requesting account; this is not creator-facing analytics.

Global Stories are visible to signed-in accounts. Circle Stories require current approved membership, including in public circles. Guests see creation/sign-in affordances, not Story content or watched records. Account-scoped query inputs and response identity checks prevent a previous account's cached content or asynchronous completion from becoming current authority. The backend independently derives the actor from validated request context, rejects injected actor IDs and rechecks SDK session authority at write boundaries.

## 24-hour expiry is visibility, not physical erasure

The database owns publication and expiry defaults. `expiresAt = createdAt + interval '24 hours'`; runtime privileges cannot change these timestamps, content, media, operation hash or audience. Retrying publication, watching and soft deletion never renew a Story. Author, rail, watch and media-reference queries enforce expiry against database time; the viewer additionally filters using the supplied server clock.

Expiry removes a Story from circulation. It does **not** promise physical row/file erasure after 24 hours. Author-only soft deletion removes circulation without losing the retry identity. Retained Story references conservatively prevent storage reclamation; independently authorized references and existing upload-owner access remain governed by the existing media policy. A present-but-drifted Stories schema fails safe rather than making a retained object appear unattached. No cleanup job, quota release or provider deletion is added.

## Prepared activation, not an applied migration

The optional feature lives in the new private `circles_stories` schema, with `stories` and `story_views`. Existing `circles_app` table counts, operations health functions and cron schedules are unchanged. Public, anon, authenticated and service_role schema/table access is denied. Forced RLS and exact private runtime policies apply, with column-level INSERT and soft-delete-only UPDATE grants. Database/API roles alone do not supply per-person identity; resource authorization is performed by the private API.

Candidate SQL: `operations/migrations/0033_circles_stories.sql`.

SHA-256: `7750a9e069a6fb7ce7434e36391963b40e1c59ac9e2df29afe502e57c985abc2`.

**0033 has not been applied to the live database.** Approval of migrations 0028–0032 does not approve 0033. No production Story, watched row, account or membership has been created for validation. Stories readiness returns false until the exact catalog contract is present, and the composer checks it before uploading or publishing. The new controls can be inspected in Preview, but real persistent Stories remain gated.

Before production activation:

1. Review and approve the exact 0033 name and SHA-256 above. Any payload revision requires a new hash and approval.
2. Extend the private `Circles-backups` producer, catalog/TOC validation and native restore coverage for exactly `operations/recovery/stories-backup-scope.json`. Existing backup main does **not** include this new schema. Prove a healthy backup and disposable restore first; no workflow dispatch is implied by this document.
3. Perform a fresh bounded catalog-only preflight with schema-qualified SELECTs and LIMIT. Confirm the target, current runtime/schema privileges, absence of the new schema, migration prerequisites, backup head and recovery coverage. Do not inspect private application rows to populate a demo.
4. Apply only the exactly approved SQL through an authorized owner-controlled migration path. Recheck Stories catalog readiness, denied API roles and unaffected core health/cron metadata. This is a separate approved live operation, not an automatic startup action.
5. Exercise creation/view/watch with an explicitly authorized real account and observed iOS/Android build/device. Browser rendering and unsigned JavaScript exports are not native playback, camera, SecureStore or OAuth proof. Hosting and publication remain separately owner-gated.

## Source validation

Run `pnpm test:e2e:stories` for real HTTP → tRPC → service → disposable PostgreSQL 17. The fixed runner creates its own loopback-only marker-verified fixture, strips inherited credentials, rejects arbitrary DSNs/configs and removes its cluster in finally. Test-only identity injection stays in `e2e/stories.e2e.ts`, not application code. The new suite is wired into the existing credential-free GitHub CI job. Unit suites separately cover navigation/clock, publication identity, rail/composer wiring, optional media-reference safety and the pinned SQL/recovery scope.

Validation results are recorded below after the final integrated source is checked. No provider storage continuity, live migration, native device journey, production backup or publication is inferred from synthetic tests.

## Completed integrated evidence — 13 November 2026

- Real HTTP → tRPC → production service → disposable PostgreSQL 17: **17/17 passed**, including actual timestamp/role checks, session signature + persisted single/account-wide revocation rechecks, per-viewer watched persistence, media-reference expiry/circle privacy, concurrent idempotency, tombstoned retries, post-revocation receipt recovery, pagination, and publication budget. The fixed runner removed its fixture and reported no production access/write.
- Independent read-only integration review found three issues; blur transient-feedback fencing, Circle receipt reconciliation after membership removal, and definitive cap-error classification are fixed and have focused regressions. Activation-transition tests are synthetic reducers/guards, not mounted native navigation proof.
- Isolated Chromium Web journey using the actual local Metro bundle, a fresh browser and **interception of every API request**: cap rejection retains editable draft/Close/Publish; ambiguous submission retries the identical UUID/payload, enters the text viewer, acknowledges watched once after visible content, and exposes Close. Upload calls were zero in these text fixtures. This proves mounted Web behavior with synthetic responses, not a browser-to-real-DB session or production OAuth. Optional developer replay: `python3 e2e/stories-browser-smoke.py cap` and `python3 e2e/stories-browser-smoke.py retry` with local Metro on 8081 and Python Playwright/Chromium installed; this optional Web smoke is not part of hosted CI.
- Plain unsigned **iOS and Android JavaScript exports passed** with `expo export --platform ios --platform android --no-bytecode`. The separate Hermes-bytecode attempt failed in this sandbox's compiler executable before successful plain-JS export; it is retained as failed tooling evidence, not relabeled as a native build. No signed binary, real device install, camera/decoder/gesture/SecureStore/OAuth journey is claimed.

Credential-cleared full serial gates and hosted exact-source CI are recorded in the feature PR after their final results. Raw fixture/runtime/browser logs remain outside Git. The application ships no synthetic account, test-auth switch, demo Story or automatic migration.

Final local gate result: TypeScript, zero-warning full ESLint, repository formatting and API build passed; the serial unit pass completed **295 files / 1,964 tests**, with 4 explicit opt-in PostgreSQL suites (22 cases) skipped in that unit mode. The separately executed Stories HTTP/PG17 suite now passes **18/18**, adding an actual parent-lock wait → concurrent committed receipt → author membership revocation race without exposing/restoring Story visibility. The narrowly affected backend/lifecycle/AST tests were rechecked after that last transaction fix. Hosted CI will run the exact saved feature source and the separate credential-free PG17 suites. The only canonical/mirror difference is the unchanged pre-existing GitHub `.manus-starter-init.json` marker; it is preserved rather than imported into this project's canonical bootstrap configuration.

## Saved source and hosted CI

[Stories PR #9](https://github.com/mattwms76/Circles/pull/9) contains feature commit `b3a8a790a8c61921ebca11c21cbb0149549b9089`. Hosted [Circles CI run 43405688173](https://github.com/mattwms76/Circles/actions/runs/43405688173) and [container validation run 43405688196](https://github.com/mattwms76/Circles/actions/runs/43405688196) both completed successfully. Canonical application source was pushed at `45581be26f890e6181cd78913125c01f533e0393`; the final documentation-only checklist/provenance closure does not change the code covered by those runs. Application/source files are equal apart from the intentionally preserved old GitHub starter-init marker. Canonical push acceptance is verified; no distinct Version-history/checkpoint-recording receipt is exposed by the currently available tools, so it is not independently attested here.

The real Preview API returns HTTP 200 for health/readiness and **Stories ready:false**, as expected while 0033 remains unapplied. The real route manifest includes the viewer route. The embedded preview contains no seeded Story or fake account, the Expo QR setting remains absent, hosting is unselected, auto-publish is false, and nothing has been deployed. Production activation and observed native validation remain open.
