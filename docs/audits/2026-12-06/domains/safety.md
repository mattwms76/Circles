# Moderation, privacy, age and retention — Circles

The current implementation has substantial safety controls, not just report buttons. This review found **one reproduced authorization defect**: a same-age-space nonmember can report a private circle’s live stream that they are not authorized to access. The remaining observations are an intentional retention limit, an age-assurance configuration risk, and a UGC release-validation gap—not demonstrated production exposure.

**Baseline:** frozen commit `73be3283f19ed7d612faba5b982976bc9b42c1ce`, tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`; read-only review on 6 December 2026. File references below are relative to that source. No source changes, Git mutations, browser/MCP/provider/production operations, or full-suite run were performed. Authentication/session internals remain the accounts reviewer’s domain; this report reviews business authority and safety consequences.

## Existing strengths and end-to-end behavior

### Reporting and moderation authority

Member reports use authenticated, age-gated procedures and a fixed reason list. The platform queue is admin-only; circle moderation separately requires a current owner/moderator membership in the exact circle. Circle review locks the parent before inspecting the case, rechecks age-space membership, rejects stale account affinity, and prevents authors deciding their own case or appeal. Exact decision retries converge; conflicting retries cannot rewrite a final decision. Reporter identity does not enter the circle detail DTO. Evidence: `server/safety-router.ts:24–73`, `server/_core/trpc.ts:87–107`, `server/moderation-service.ts:86–126,277–349,357–442,592–650`.

Reporting remains possible after blocking for people and a participant’s own direct-message evidence. Other people’s direct conversations are not reportable. Platform report filings, including re-filings, spend a per-reporter rolling budget under an advisory transaction lock. A re-report cannot reopen a resolved report; circle aggregates also retain final status. This avoids report-count-driven automatic punishment and prevents one reporter repeatedly reopening the same resolved deletion hold. Evidence: `server/social-messages-thread.ts:457–556`, `server/safety-reports.ts:12–76`, `server/moderation-events.ts:68–91`; corresponding existing tests: `tests/phase1-platform-safety.test.ts:207–267,515–570`.

### Blocking, mute, takedown and appeals

Blocking is bidirectional for visibility, removes follows, closes pending/accepted DM requests, and records a durable cutoff so unblocking does not revive old “they replied before” consent. New first-contact requests carry no message text, require recipient consent, and serialize the daily admission budget. Mute is one-way and silent; notifications are filtered by current visibility and mute state. Evidence: `server/dm-safety-service.ts:69–179,245–420,459–496,503–547,608–631`. Existing test inventory includes cross-space refusal, concurrent first-contact admission, block/unblock consent, and notification suppression in `tests/phase1-dm-safety.test.ts` and `tests/phase1-dm-mute-rate.test.ts`; those files were inspected for coverage, not freshly executed.

A circle appeal does not undo an independent admin takedown or an author deletion. An overturn updates the case to kept, but restoration copy is derived from an ordinary current authorized content read—not from appeal status alone. Missing content and revoked membership therefore do not expose a protected post or promise restoration. Evidence: `server/content-removal.ts:24–85`, `server/removed-content-hold.ts:122–165,229–240`, `server/moderation-service.ts:332–349,639–650`; existing HTTP/PostgreSQL assertions: `tests/moderation-appeal-status.test.ts:199–281`. The workspace latches known authority loss and will not re-enable controls from older cached data: `hooks/moderation-workspace/use-moderation-authority.ts:54–91,125–142`.

### Age-space privacy

The band is derived on each read; 16–17 and 18+ are separated, while under-16 declarations are refused. Stored content/upload creation space prevents teen-era content migrating into Adult Space on a birthday. Anonymous and ineligible viewers fail closed in the shared visibility predicates. Birth dates are private and immutable through the ordinary app; under-minimum refusal stores no child DOB, and its normalized-email hash prevents the same email simply changing sign-in method to retry. Evidence: `server/age-space.ts:20–26,63–95,107–159,220–239`, `server/age-service.ts:54–99,115–149`, `server/age-refusal.ts:19–25,63–79`. This is pseudonymous refusal evidence, not an assurance that a hash is anonymous or that declared DOB proves real age.

Provider-backed verification is already implemented: durable server-created correlation, leased attempts, strict response identity/band matching, and pending/fail-closed behavior. It must not be proposed as a wholly missing new feature. Evidence: `server/age-verification.ts:77–172,175–201`, `server/age-pending.ts:55–153`. Teen graduation already creates an explicitly chosen new adult circle containing only basic circle metadata, not members or teen posts, with idempotent completion: `server/teen-graduation.ts:190–295`.

Private media authorization checks session, creation age-space, uploader visibility and approved private-circle membership. It re-reads references under parent locks and again before byte enqueue. Already-enqueued bytes cannot be recalled after a later revocation, an explicitly documented limit rather than a new bypass. Evidence: `server/_core/storageProxy.ts:71–79,140–157,387–499`.

### Erasure, held evidence and operator boundaries

Export/deletion deliberately remain available through protected account procedures rather than social age gates, including refused accounts; safety suspension/open reports can defer deletion while export remains available. No-successor circle deletion refuses retained third-party evidence instead of fabricating a successor or dropping the hold. Under-16 erasure clears personal rows while retaining a bare refusal shell and verifies the scrub did not silently leave rows behind. Evidence: `server/account-service.ts:292–395,450–501,663–683,710–775`; existing tests: `tests/phase1-account-deletion.test.ts:512–643` and `tests/privacy-retention-real-postgres.test.ts:158–309`.

Removed posts have a 90-day clock, pending appeals postpone purge, and purge rechecks under locks, keeps case/action/tombstone identity, and queues media only after physical references are released. Stories use an owner-only purge, including an open-report hold. Shared hidden/expired Story references still prevent premature object deletion. These are current fixes, not missing TODO work. Evidence: `server/removed-content-hold.ts:97–165,185–218`, `server/removed-content-purge.ts:36–149`, `operations/migrations/0061_circles_privacy_retention.sql:160–231`; existing tests: `tests/removed-content-hold-real-postgres.test.ts:155–390`, `tests/privacy-retention-real-postgres.test.ts:413–545`.

Safety action history is append-only to the restricted runtime role, and ban enforcement survives deletion of its issuer. Provider erasure captures immutable subjects before account mappings cascade, returns a truthful local/upstream receipt, leases retries, and hashes successful provider subjects rather than claiming upstream deletion on failure. Google upstream identity erasure is explicitly unavailable, not falsely complete. Evidence: `tests/phase1-platform-safety.test.ts:485–512`, `operations/migrations/0061_circles_privacy_retention.sql:151–155`, `server/provider-erasure.ts:25–85,88–126,133–191`, `server/account-service.ts:804–829`.

The mobile runtime does not gain the separate operator panel’s credentials or broad control-plane tables. Platform settings consume a bounded, exact DTO and fail closed when an enabled integration is unavailable. Full original private admin/provider/cron material is a known external boundary; its absence is **not** a newly found code defect. Evidence: `server/platform-settings.ts:24–39,53–98,121–151,222–230`, `docs/app-admin-parity.md:5,34,56`.

## Material findings

### SAFETY-01 — Nonmembers can file reports against inaccessible private live streams

**Medium · reproduced defect · high confidence.** Trigger: an age-eligible same-space account knows or guesses the numeric ID of a private-circle live stream hosted by another visible account, without an approved membership.

`liveStreamSubject` selects only host, circle ID and space, checks host visibility or a same-space block exception, then checks only the circle’s age space. It never checks circle privacy or reporter membership (`server/safety-service.ts:41–74`). `safety.report` consequently accepts the target and creates an open platform report (`server/safety-router.ts:32–50`, `server/safety-service.ts:87–99`). By contrast, ordinary private live audience admission checks approved membership and returns NOT_FOUND (`server/live-service-locks.ts:85–115`; used by `server/live-handlers-transport.ts:70–82`). The retention trigger locks the circle but does not authorize the reporter (`operations/migrations/0061_circles_privacy_retention.sql:93–128`).

The owned synthetic check proved that outsider 1 failed the private-circle audience check, yet `safety.report` for stream 70 succeeded and stored an open report against host 2. A teen and a missing stream ID both returned NOT_FOUND. The new report made `circle_has_retained_evidence(50)` true. This gives an existence oracle for otherwise inaccessible streams and allows out-of-audience reports to defer the host’s account deletion or the circle’s deletion (`server/account-service.ts:663–683`; migration 0061:71–85). It does **not** grant stream/media access, expose the title to the reporter, trigger automatic suspension, or demonstrate production exploitation. The existing 30-filings budget and admin review mitigate scale and punishment, but do not authorize the target.

**Recommendation:** add a shared reportable-live audience check, serialized with the circle’s privacy/membership boundary, while preserving legitimate reporting after blocking. Require approved membership for private-circle streams, not necessarily a current live viewer lease, since reports may concern recently witnessed behavior. Add outsider/pending/removed-member negatives and member/public/global/block-exception positives. Existing platform safety tests cover cross-age/missing/private-DM targets but do not cover this private-live nonmember case (`tests/phase1-platform-safety.test.ts:207–267`).

### SAFETY-02 — Some removed content has a deadline but no permanent-deletion path

**Medium · intentional limit · high confidence.** Trigger: a removed message or a removed comment whose parent post remains, or a taken-down live record, remains in a surviving circle after its `purgeAfter` deadline and review completion.

All removals can receive a deadline, but the application purge selects only `targetType = 'post'` and marks comments only when their parent post cascades (`server/removed-content-purge.ts:47–67,114–135`). The owner Story purge handles Stories separately (`operations/migrations/0061_circles_privacy_retention.sql:174–225`). The current policy expressly states comments, messages and live streams are not deleted by that job (`docs/phase1-safety.md:111`). The circle deletion predicate treats their unpurged takedowns as retained evidence regardless of the elapsed deadline (`operations/migrations/0061_circles_privacy_retention.sql:52–69`).

**Impact:** the displayed/general 90-day hold should not be interpreted as universal erasure. Some hidden content can remain indefinitely; an author-deleted message can keep a circle deletion blocked even after its nominal deadline. The known own-account erasure exception and post cascades still apply. This is a documented lifecycle limit, not a new claim that the hold, scheduler or database recovery is broken.

**Recommendation:** approve per-target retention semantics and implement bounded closure for non-post targets before describing all removals as a uniform 90-day policy. Preserve pending-review exceptions, third-party evidence, author-deletion nonrestorability, and physical media reference checks. See enhancement 4.

### SAFETY-03 — UGC policy/contact/filtering acceptance is not established by the current source

**Medium · validation gap · medium-high confidence.** Trigger: preparing an App Store/Google Play release or promising an operational safety response based only on implemented reporting APIs.

The reviewed age/suspension screen offers account controls but no safety-support link; suspension copy states a rule breach without a review/contact route (`components/age-gate.tsx:86–147`, `lib/i18n/catalog/en/ageGate.ts:15–16`). Age correction and held account deletion instruct the person to contact support (`server/age-service.ts:95–99`, `server/account-service.ts:678–682`). Current signup/onboarding/UGC entry-point and schema inspection did not establish a versioned global terms acceptance gate or a published support destination. Report reasons and circle rules are not substitutes for global policy acceptance. Source review also did not establish an approved pre-post objectionable-material filtering method or staffed response acceptance; file-format checks and post-publication takedowns alone do not prove those operational requirements.

Apple 1.2 requires a filtering method, reports with timely responses, blocking, and published contact information. Google’s full UGC policy requires terms/user-policy acceptance before creating/uploading UGC, definition/prohibition of objectionable behavior, and effective ongoing moderation. [1] [2] External terms, contact pages, provider filtering and operator staffing may be supplied outside this frozen mobile repository; those were not inspected. This finding is **not** a store rejection, legal determination, or reclassification of missing original admin material as a code bug. Neither official page establishes a universal 24-hour response SLA.

**Recommendation:** obtain a release-level evidence checklist covering published policies/contact, actual acceptance before UGC, objectionable-content handling, and a witnessed report→review→user follow-up journey. Make support reachable from refusal/pending/suspension/held-erasure states without granting social access. See enhancements 1–2.

### SAFETY-04 — Declared age is the default assurance boundary

**Medium · conditional risk · high confidence in source, deployment exposure unknown.** Trigger: a release requires stronger assurance of actual age but retains the default verifier/flag, and a person declares an inaccurate DOB or uses a different email after an under-16 refusal.

`selfDeclaredAgeAccessEnabled` depends only on `CIRCLES_REQUIRE_VERIFIED_AGE !== 'true'`; its default permits self-declared access, independent of environment (`server/age-space.ts:39–56,229–238`). Startup defaults to the self-declared verifier (`server/age-verification.ts:36–45,176–182`). Same-email refusal persistence and immutable DOB are meaningful countermeasures, but do not verify real-world age or link a new unrelated identity. Verified-only mode and an HTTP provider already exist; pending/error outcomes do not grant access.

**Recommendation:** explicitly approve the age-assurance level for the intended audience and deployment, test the chosen configuration, and document the refusal/correction process. If verified-only is required, exercise configured-provider success, rejection, timeout and birthday transitions before release. Do not call the default a confirmed legal/store violation: Apple creator-content age-restriction wording permits verified **or declared** age. [1]

## Specific enhancements beyond the current baseline

### 1. Safety Center with report receipts and reachable support — M

**User benefit:** a person who reported harm, is suspended, entered a wrong DOB, or has deferred erasure can find a private next step rather than seeing only confirmation or “contact support.”

**Current baseline:** anonymous reporting, own-data export of filed reports, circle-removal appeal activity and upstream erasure receipts already exist. There is no reviewed general reporter-facing status journey or reachable safety contact in the blocking age screens. **New delta:** add account-scoped report receipts with minimal submitted/in-review/closed status and approved plain-language outcome; add a configured contact/review request route accessible outside `spaceProcedure`. Do not expose reporter identities, staff notes or a reported person’s private content, and do not create a second upstream-erasure receipt store.

**Dependencies:** approved support destination and staffing ownership, a minimal status DTO plus additive persistence where needed, translations/accessibility, current account-affinity and credential-generation guards. **Safeguards:** refused/suspended users can contact support without browsing; account switching cancels drafts/completions; rate-limit contact submissions without impeding urgent guidance; keep push text generic and retain no unnecessary attachments/DOB. **Proposed metric:** all refused/pending/suspended/held-erasure synthetic journeys reach the correct support action with zero social-access grants; measure successful status retrieval and user follow-up completion after instrumentation, without inventing current rates. Sources: `components/report-controls.tsx:32–79`, `components/age-gate.tsx:86–147`, `server/account-service.ts:678–682`, `server/provider-erasure.ts:88–126`.

### 2. Versioned, server-enforced community-policy acknowledgment — M

**User benefit:** clear rules and privacy/retention explanations before sharing, rather than learning them only after removal or refusal.

**Current baseline:** fixed report reasons, circle rules and an age step exist; reviewed UGC entry points do not establish an app-wide versioned acceptance record. **New delta:** an accessible global policy/terms screen, explicit acknowledgment, and server checks before new post/story/message/upload creation; re-acknowledge only material policy revisions. Explain removal retention and the self-declared/verified age boundary accurately. This is not a replacement for circle-specific rules or moderation.

**Dependencies:** owner-approved policy text and age/retention decisions, minimal consent-version/timestamp migration, shared server write predicate, localized UI, export/scrub registry and health-contract updates. **Safeguards:** acknowledgment must not imply permission for profiling or marketing; store no read-time or engagement telemetry; allow export, erasure and support without acceptance; prevent old-account draft submission after account switches. **Proposed metric:** every synthetic UGC creation surface refuses unacknowledged/current-version-mismatched accounts and admits a valid current acknowledgment; no unrelated read/export/erase regression. Sources: `server/age-gate.ts:18–35`, `server/safety-router.ts:32–50`, `server/social-posts.ts:852–887`, `server/account-data-registry.ts:550–600`; policy support [2].

### 3. Independent review/escalation for stalled circle appeals — L

**User benefit:** an appeal has a route forward when the only eligible moderator is its author, no reviewer remains, or the author requests a second review of the original moderator’s decision.

**Current baseline:** one immutable appeal per case, author self-review forbidden, any current nonauthor moderator may decide; with no eligible reviewer the appeal remains pending. **New delta:** an explicitly requested second-review/escalation state, reviewer assignment and an overdue-review cue, with a tightly approved platform handoff rather than automatic overturn/removal. The original reviewer should not be the designated independent reviewer. This does not propose rebuilding the absent original operator panel or treating it as installed.

**Dependencies:** approved cross-product platform safety authority/DTO contract, reviewer availability and conflict rules, append-only assignment/decision events, an actual separately authorized operator surface, retention and notice changes. **Safeguards:** minimum evidence only; ordinary adults never gain Teen Space browsing; operator access is explicit and audited; no reporter identity disclosure; preserve pending-appeal holds, independent admin takedowns and immutable retries. **Proposed metric:** every eligible synthetic escalation produces exactly one assigned review while unauthorized/self/conflicting reviewers are denied; once live instrumentation is authorized, track unassigned pending appeals and decision latency against an owner-chosen service goal. Sources: `server/moderation-service.ts:527–590,592–650`, `server/removed-content-purge.ts:36–44,100–104`, `docs/app-admin-parity.md:5,56`.

### 4. Complete non-post retention closure and intelligible hold status — L

**User benefit:** deletion means predictable eventual cleanup, and a circle owner knows why deletion remains deferred without learning someone else’s evidence.

**Current baseline:** locked post purge, owner-only Story purge, tombstones and reference-aware media jobs exist; standalone comments/messages/live records do not share a complete deadline-to-purge path. **New delta:** approved per-target purge rules, bounded/idempotent non-post cleanup, minimal hold categories and next-review dates, and redacted overdue-purge counters. Do not replace the existing jobs or waive holds to make a test pass.

**Dependencies:** retention-policy approval, target/FK inventory, migration and exact health updates, scheduler integration, media deletion/reference store, restricted-role PostgreSQL concurrency tests. **Safeguards:** preserve necessary pending-review/appeal holds and audit records; author-deleted content cannot be restored; keep account erasure’s existing exception explicit; no private report/body data in owner status or metrics; never release objects still referenced by hidden content. **Proposed metric:** all supported due/nonheld synthetic targets purge exactly once and their eligible last-reference objects queue once; every pending-review/shared-reference fixture remains intact; measure redacted deadline-to-purge lag after authorized deployment. Sources: `server/removed-content-purge.ts:47–149`, `operations/migrations/0061_circles_privacy_retention.sql:52–85,174–225`, `tests/privacy-retention-real-postgres.test.ts:448–519`.

## Reviewed paths and fresh checks

Implementation reviewed: `server/safety-{router,service,reports}.ts`; `server/moderation-{router,service,events}.ts`; `server/content-removal.ts`; `server/dm-safety-service.ts`; `server/social-router-safety.ts`; reporting/deletion portions of `server/social-posts.ts` and `server/social-messages-thread.ts`; `server/age-{space,gate,service,refusal,verification,pending}.ts`; `server/teen-graduation.ts`; `server/removed-content-{hold,purge}.ts`; deletion/scrub portions of `server/account-service.ts`; retention/export exclusions in `server/account-data-registry.ts`; `server/provider-erasure.ts`; `server/platform-settings.ts`; business-role middleware in `server/_core/trpc.ts`; private audience portions of `server/live-service-locks.ts` and `server/live-handlers-transport.ts`; relevant portions of `server/_core/storageProxy.ts`; migration `0061_circles_privacy_retention.sql`; `components/{age-gate,account-data-controls,report-controls,safety-actions,person-safety-menu}.tsx`; scope/workspace authority hooks; relevant shared age/report/hold contracts and current docs.

Test source inspected: `tests/phase1-platform-safety.test.ts`, `tests/removed-content-hold-real-postgres.test.ts`, `tests/privacy-retention-real-postgres.test.ts`, selected current appeal/account-deletion assertions, and coverage inventories for age/DM/moderation tests listed above. Reading a test is not a fresh pass claim.

The only behavioral execution was the owned narrow reproduction:

```sh
bash ../run-isolated-check.sh safety node node_modules/vitest/vitest.mjs run \
  --config <audit-workspace>/checks/safety/vitest.config.mjs
```

Final outcome: **1 file / 1 case passed**, proving the defect and its cross-age/missing-ID controls, using current router/service code and a disposable PostgreSQL 17 fixture with restricted runtime queries and synthetic caller context. It was not an authenticated real-account/native/production test. The first direct wrapper invocation returned permission denied; invoking via Bash preserved permissions. Two initial harness imports failed before any test case ran; these were owned-check setup failures, not app failures. The corrected globals configuration then completed in 3.39 seconds. `afterAll` called the fixture stop routine; a subsequent `find` of the owned TMP directory found no fixture directories/postmaster PID. `git status --short` returned no changes.

Read-only `rg`, `wc`, file/config inspection and the above cleanup/status checks supported this report. No full type/lint/build/test/release/CI suite was run. Historical design validation remains retained prior evidence only. Missing original admin/provider/cron installation, exact-source historical CI pre-step failures, production retention drains/backups, provider acceptance and signed/native behavior remain unverified external boundaries; none are presented as new code defects.

## References

Both official pages were searched/opened on 6 December 2026. They support the specific UGC requirements above, not actual Circles compliance or an inferred fixed response deadline.

[1]: https://developer.apple.com/app-store/review/guidelines/ "Apple App Review Guidelines — Safety 1.2 and creator-content age restrictions"
[2]: https://support.google.com/googleplay/android-developer/answer/9876937?hl=en "Google Play full User Generated Content policy"
