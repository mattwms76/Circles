Matt, fix the email-link revocation race before expanding the app. Then close the bounded privacy, notification and live-session lifecycle defects below. Circles already has a substantial community and safety foundation; its next useful product step is to make community knowledge easier to find and media easier to understand, not to add another feed or rebuild features that already work.

For a first small enhancement batch, I recommend a **searchable, manager-curated resource library** and **author-written photo descriptions with remembered manual-paced Stories**. Keep that batch separate from defect correction and release qualification. It can improve everyday usefulness without introducing a new provider, automatic publishing or a wider audience boundary.

**Exact-source note — 6 December 2026:** All implementation claims and repository-relative `file:line` references in this report concern [commit `73be3283f19ed7d612faba5b982976bc9b42c1ce`](https://github.com/mattwms76/Circles/commit/73be3283f19ed7d612faba5b982976bc9b42c1ce), tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`, the combined features/design D0–D7 checkpoint directly above parent `758bbb1525aecbdcfc1ce89e4b1157998b3807c0`. This was read-only: no implementation, deployment, remote CI dispatch or production/provider/device operation was authorized or performed. All ten domain reviews completed; none failed. Findings describe this source and the stated isolated checks, not observed production exposure.

Navigate to [fix priorities](#fix-priorities), [accounts](#1-accounts-authentication-and-onboarding), [communities](#2-circles-membership-and-owner-tools), [discovery and notifications](#3-feed-discovery-and-notifications), [publishing and media](#4-publishing-stories-and-media), [messaging](#5-messaging-requests-and-offline-continuity), [live](#6-live-video-scheduling-and-network-resilience), [safety](#7-moderation-privacy-age-and-retention), [experience](#8-design-accessibility-navigation-and-localization), [data architecture](#9-api-data-integrity-and-performance), [engineering and release](#10-testing-operations-recovery-and-release-readiness), or the [ranked enhancements](#ranked-product-enhancements).

## Fix priorities

**First: stop revoked authority installing a new login method.** ACC-01 is the highest-severity confirmed implementation issue. Email connection can commit its identity mapping after the initiating session is revoked. Rejecting the immediate replacement token does not undo that mapping. Repair the transaction-time authority check and test that delayed provider proof cannot insert the mapping after either single-session revocation or logout-all.

**Next: make current denials and terminal actions take effect consistently.** Close native logout admission before awaiting push cleanup; hide Circle member caches after a current concealed-parent denial; require reportable private-live audience authority; preserve healthy live media through non-terminal metadata failures; and release native audio ownership on terminal stop. These are ACC-02, COM-01, SAFETY-01, LIVE-01 and LIVE-02. They have different causes and should not be “fixed” by globally retaining all stale data or globally discarding all retained data.

**Then: repair misleading recovery and read behavior.** Make safety Updates and unread counts agree, refresh invalid People cursors, separate message-history reads from governance writes, and fix the Expo environment loader’s isolation behavior. Include the smaller avatar, inbox-preview, invite-link, registration, locale and recovery-button repairs in this focused pass. These are bounded corrections to existing functionality, not product launches.

**Before a release claim:** obtain successful exact-source hosted CI and the missing signed-device, assistive, provider/network, hosting and schema observations. Establish the actual safety contact, policy acceptance and operational moderation journey. Approve retention and age-assurance choices explicitly. Missing acceptance is not proof of a vulnerability, and local passes cannot replace it.

The collected reports contain 17 confirmed source or isolated-reproduction defects, six conditional risks, two intentional limits and six validation observations. Four overlapping device/provider/hosted validation observations are consolidated into one release gate here, leaving **28 distinct audit items**. That count is a tracking aid, not an app score; severity and consequence matter more than totals.

## 1. Accounts, authentication and onboarding

### What is already strong

Google sign-in and explicit linking, durable revocable sessions, current-session and account-wide logout, password recovery, optional private onboarding, account-safe cache transitions and erasure receipts already exist. Provider identities are not automatically merged just because email addresses match. Sessions are stored before token return and fail closed on missing authority or infrastructure errors (`server/_core/email-identity.ts:259–403`; `server/_core/sdk.ts:343–505,618–650`). Google linking already revalidates the original session under transaction locks (`server/_core/google-identity.ts:20–73`).

Account replacement fences private query/mutation state and keyed descendants rather than merely swapping a token (`hooks/circles-provider/use-circles-actor-boundary.ts:46–109`; `components/circles-provider/circles-provider-view.tsx:98–104`). Onboarding is optional, actor-owned and non-publishing (`server/onboarding-service.ts:71–193,252–358`). These safeguards should remain intact.

### ACC-01 — Revoked sessions can leave a newly connected email credential

**High · confirmed source defect with isolated sequencing confirmation.** A valid session starts email connection for a verified, unlinked password identity. If that initiating session or all sessions are revoked while provider verification is delayed, the mapping can still commit when the request completes. The security scenario requires possession of a valid session and control of the new verified credential; this is not anonymous linking.

The route authenticates once, then calls `linkToExistingUser` before replacement-session issuance (`server/_core/email-auth.ts:436–473`). The mapping transaction locks subject/user conflicts and the numeric actor but receives no initiating-session binding or captured authority generation (`server/_core/email-identity.ts:354–403,413–427`). Account-wide generation rejects superseded session creation afterward (`server/_core/application-sessions.ts:69–86`), but a later fresh sign-in resolves the installed mapping (`server/_core/email-identity.ts:274–279`).

**User impact and repair:** an owner can revoke sessions yet be left with an added login method. Carry the original durable session proof and account authority into the mapping transaction and recheck both before accepting or inserting the binding, following the existing Google pattern. Preserve lock order and immutable conflict rules. Test delayed provider proof against single-session revocation and logout-all, asserting no mapping insertion—not only a rejected token.

The fresh stripped-source check observed one initiating authentication, simulated logout-all, link commitment and then superseded-session rejection. Store/provider adapters were synthetic; no HTTP, real provider or PostgreSQL exploit reproduction occurred.

### ACC-02 — Ordinary native sign-out waits before closing admission

**Medium · confirmed source defect with isolated callback confirmation.** Ordinary iOS/Android sign-out awaits push unregistration before beginning the credential-admission barrier or setting logout-pending (`hooks/circles-provider/use-circles-logout.ts:50–68`). Push cleanup is bounded to 4,000 ms; the caller ignores its false result, and the underlying raced attempt is not cancelled (`lib/push-registration.ts:103–134`). The profile sign-out action has no independent single-flight gate (`components/profile-screen.tsx:551–563`).

During that bounded wait, authenticated work and repeated taps remain possible. No indefinite failure or actual content leak was observed. Enter a synchronous, single-flight logout fence before any await. Prepare only exact push-cleanup authority beforehand, or use a cleanup-only path that cannot reopen normal authentication. Keep truthful cleanup failure and logout-only recovery. A fresh deferred-push check confirmed neither admission fencing nor pending state began until push settlement; physical native behavior was not tested.

### ACC-03 — A lost deletion response can strand its receipt

**Medium · conditional reliability risk.** The raw erasure receipt is generated during deletion and only its fingerprint is stored (`server/provider-erasure.ts:73–86`). It is returned after irreversible local deletion; client retention starts only after the request resolves (`server/account-service.ts:704–708,741–830`; `components/account-deletion-continuation.tsx:101–119,144–145`). Post-deletion status requires that raw receipt (`server/account-router.ts:22–34`).

If commit succeeds but its response is lost, durable provider jobs still survive, but the person may see an ambiguous error and lack independent receipt access. The supported fallback after a received response does not cover this case. Prepare and durably retain an account-bound deletion-operation capability before final execution, then reconcile idempotently. Keep fresh proof at execution, minimal public status, expiry, retention holds and A-to-guest privacy fencing. The capability must never become authentication or appear in URLs/logs. This interruption scenario was source-traced, not reproduced.

Both account seam checks completed successfully in one finite stripped-source command. Real-provider recovery, native cold/warm returns and multi-device/multi-instance acceptance remain unexecuted. [Detailed accounts evidence](domains/accounts.md).

## 2. Circles, membership and owner tools

### What is already strong

Circles already has filtered discovery, private admission and cancellation, approval/decline, removal/unban, roles, invitations, Home welcome/rules, a single pinned post, prompts, atomic eligible-owner transfer and teen graduation. Private invitations remain pending approval; token possession does not bypass current age, block, ban or membership rules. Hash-only invitation tokens and per-user acceptance receipts prevent duplicate consumption or resurrection of cancelled membership (`server/social-circle-invites.ts:74–136,192–375`).

Manager writes reload current authority under the parent lock. Home text and pin operations are independent, and edits require fresh route/account-matching authority (`server/social-circles-membership.ts:315–534,604–643`; `server/social-circles-home.ts:35–175`; `lib/circle-home-ui.ts:45–110`). Retention-aware deletion ends live streams before removing their parent and cancels schedules (`server/social-circles-settings.ts:211–262`).

### COM-01 — A denied member-page refresh can retain cached identities

**Medium · isolated resolver reproduction, with source-traced rendering.** After an age transition or circle deletion, the server can correctly conceal the unavailable parent with `NOT_FOUND`. If a member-page refresh returns that denial before the separate cached parent query settles, Members and Manage Members can still show retained names, handles and roles.

The backend checks current parent access (`server/age-space.ts:288–290,392–400`; `server/social-circles-membership.ts:256–272`). The display classifiers recognize only `UNAUTHORIZED` and `FORBIDDEN` as authority denials (`lib/paged-display.ts:26–38,54–75`; `lib/circle-pages.ts:45–69`). Cached readable scope then reaches member rendering (`hooks/circle-screen/use-circle-data.ts:59–68,79–119`; `components/circle-screen/circle-members-tab.tsx:24–115`). The fresh pure resolver returned retained content for `NOT_FOUND` and terminal error for the `FORBIDDEN` control.

This is local retained display, not new unauthorized retrieval or a working cross-age mutation. The independent parent error hides the body, account replacement resets it, and foreground revalidation runs every 15 seconds; no actual stale duration was measured (`components/circle-screen/circle-screen-view.tsx:128–144`; `lib/source-query-invalidation.ts:7,472–507`). Treat current-parent `NOT_FOUND` as terminal specifically on these Circle-scoped surfaces, hide controls/rows and require fresh matching success to reopen. Preserve retained data for genuine transient failures; do not globally reinterpret every unrelated `NOT_FOUND`.

### COM-02 — HTTPS invites are excluded from native verified-link paths

**Low · confirmed source/configuration defect.** Web sharing generates `/invite/<token>`, but Android intent filters and generated iOS associations include only `/circle/`, `/live/` and `/chat/` (`shared/circle-invites.ts:17–22`; `components/circle-screen/circle-invites-manager.tsx:140–154,204–207`; `app.config.ts:60–61,122–135`; `server/_core/app-links.mjs:9–14,52–68`). A fresh prefix check matched neither platform’s configured paths for a valid invite.

Android URI filters constrain matching paths, and Apple associations define URL-pattern matches.[1] [2] Add `/invite/` to both coordinated lists and contract tests, then observe exact-host cold/warm signed-device handoff. Preserve bounded token parsing, explicit acceptance, age gates and browser fallback. Custom-scheme invitations and the browser landing are separate existing mechanisms; this finding does not show they are broken or that deployed association infrastructure failed.

Fresh checks passed five selected invite/Home tests in two files, with eight deliberately filtered skips, plus the two resolver/configuration checks above. Existing real-PG/HTTP admission tests were inspected, not rerun. [Detailed community evidence](domains/communities.md).

## 3. Feed, discovery and notifications

### What is already strong

Home is chronological with explicit paging and stopping points, not an unimplemented personalization engine. Circles filters and People recommendations already exist. Protected post projection repeats age, block, takedown and private-membership checks under parent locks (`server/social-feed.ts:171–247,249–355`). Public profile DTOs omit private interests, rank scores and intermediary identities (`server/social-profiles.ts:67–235`; `server/social-core.ts:646–692`).

Updates is recipient-owned, metadata-only and explicitly read; mark-all uses a server watermark. Future category/circle suppression is serialized with source emission. Push installation ownership is proof-bound, and actual sends use generic localized copy—not private event previews (`server/activity-service.ts:317–387,389–650`; `server/activity-events.ts:181–223`; `server/push-notifications.ts:159–240,259–307`).

### DISC-01 — Hidden actors can hide safety outcomes and strand unread badges

**Medium · confirmed source defect; SQL-shape checked with mocked results.** An unread event whose actor becomes blocked, suspended or other-age-band is dropped by the list’s unconditional actor-visibility predicate—even for moderation outcomes whose actor identity is already withheld (`server/activity-service.ts:324–338,277–282`; `server/age-space.ts:145–159`). Unread count still aggregates all recipient rows (`server/activity-service.ts:356–366`). If no rows remain visible, the empty inbox lacks the Mark all read control, which exists only in its nonempty branch (`app/updates/index.tsx:392–431`).

The person can miss a removal/appeal outcome and see an uncleareable empty-inbox attention cue. No content disclosure is alleged. Define kind-aware eligibility once: preserve non-identifying recipient safety outcomes independently of actor visibility, align the visible social unread count with list eligibility, retain a sound watermark and provide explicit empty-state recovery for any deliberately hidden unread records. Test blocked/suspended/graduated actors, empty/mixed inboxes and newer arrivals. Do not reveal a hidden actor or weaken destination authorization to repair the badge.

### DISC-02 — People retry reuses the invalid cursor

**Medium · confirmed source/state-transition defect.** If the last ranked profile on a loaded page disappears or becomes ineligible, the server correctly rejects continuation with `BAD_REQUEST` and asks for refresh (`server/social-profiles.ts:168–218`). The resolver instead classifies it as next-page retry, and Discover calls `fetchNextPage` again (`lib/paged-display.ts:30–38,70–75`; `app/(tabs)/discover.tsx:546–576`). Normal retry can remain stuck until query reset/remount.

Return a stable invalid-cursor reason and offer Refresh recommendations that rebuilds ranked pages. Preserve ordinary transient retries. The actual resolver state was checked freshly; the screen callback was source-traced, not exercised through authenticated HTTP.

### DISC-03 — Failed push registration is remembered as success

**Low · reproduced mounted-hook defect with native/provider doubles.** Registration returns null for both nonregistration conditions and transient failures, but the hook records the actor/locale key before awaiting it and ignores the result (`lib/push-registration.ts:64–99`; `hooks/circles-provider/use-circles-live.ts:127–142`). A fresh mounted test returned null and rerendered the same actor/locale; only one attempt occurred.

Remote wakeups can stay unregistered for that mounted session despite recovery. Restart, locale/account changes or logout permit later attempts, and in-app/realtime/polling remain available. Separate pending, confirmed, denied/unavailable and retryable states; confirm only after success and permit bounded recovery or explicit retry without repeated permission prompts. Preserve serialized installation ownership and stale-account rejection.

Fresh validation passed four files/19 cases: 16 existing paging cases and three owned seam cases. No actual SQL execution, token delivery or native permission flow was tested. Live discovery also retains an intentional bounded-array limitation: SQL caps candidates before visibility filtering, so a short visible list cannot certify a complete scan (`server/live-handlers-lifecycle.ts:90–120`). No large-population omission was observed; use explicit cursor/completion semantics if expanding that surface, alongside LIVE-01’s target-specific lookup. [Detailed discovery evidence](domains/discovery.md).

## 4. Publishing, Stories and media

### What is already strong

Post/comment receipts bind actor, normalized payload and audience; retries preserve an immutable operation and do not recreate protected content after revocation (`server/social-posts.ts:408–454,584–601`; `server/social-comments.ts:138–208`). A durable **text** outbox already exists. Media publication is not falsely represented as durable offline delivery.

Raster uploads are decoded and re-encoded; MP4 inspection is bounded. Media is encrypted at rest, then decrypted by the API for an authorized response—this is not end-to-end encryption (`server/social-router-inputs.ts:220–323`; `server/social-core.ts:87–183`). Proxy serving checks current references and holds private-parent locks through synchronous byte enqueue (`server/_core/storageProxy.ts:414–499,636–665`). Cleanup checks all references, and current deletion/reclamation runners are registered (`server/media-upload-attachments.ts:8–47`; `server/maintenance-scheduler.ts:127–158`).

Stories distinguish circulation expiry from physical retention. Watches require loaded-visible time; captions and Previous/Pause/Next already exist (`server/story-media-references.ts:48–74`; `server/stories-service.ts:640–693`; `components/stories-viewer-playback.tsx:125–213,612–615,674–711`).

### CONTENT-01 — Direct profile writes can attach video as an avatar

**Low · confirmed source defect, not a live-request reproduction.** The shipped photo picker rejects video, but the profile API accepts the general media URL and checks ownership without requiring raster MIME (`server/social-router-people.ts:147–168`; `server/social-profiles.ts:259–273`; `server/social-core.ts:600–643`). Avatars render as an Image (`components/circles-ui.tsx:233–241`). An account directly attaching its own valid MP4 can create incompatible profile-photo state, not access someone else’s media.

Require raster MIME inside the profile transaction before update/claim. Test owned-MP4 rejection, normalized-image acceptance and unchanged prior avatar after rejection, preserving ownership/deletion checks.

### CONTENT-02 — Original-video fallback preserves auxiliary bytes

**Medium · conditional privacy risk.** When compression is unavailable, fails or is not selected, the composer uploads original bytes. Metadata removal is requested only for a selected native encode; MP4 validation preserves the original buffer (`lib/video-compression.native.ts:18–29,48–100`; `hooks/create/use-create-media.ts:282–321`; `server/social-router-inputs.ts:257–260`).

If the original contains sensitive ancillary metadata, authorized recipients obtaining full plaintext bytes can receive it. A fresh synthetic MP4 with a harmless auxiliary marker passed actual validation and encryption/decryption unchanged. That was not a genuine geolocation fixture and does not establish that normal recordings contain location data. Define authoritative bounded sanitization/remux policy, or offer an explicit original-file warning/choice. Preserve playback metadata and test synthetic annotations without logging real files/locations.

### CONTENT-03 — Played feed video lacks an offscreen/focus pause policy

**Medium · conditional lifecycle risk.** After deliberate Play, a retained card’s player loops without a viewport/focus signal (`components/post-video.tsx:30–51,99–112`; `components/post-card/post-card-media.tsx:13–19`; `components/virtual-list.tsx:7–17,55–75`). It may continue audio/decoder work after scrolling away or leaving a retained screen. Actual device playback, battery or network effects were not measured.

Pass activity to feed players, pause when inactive, preserve position and avoid automatic audio resume; consider one deliberately active clip. Keep lazy initial loading. Mounted transitions and physical browser/native observations are needed. Story/recording-preview pause policies already exist and should not be rebuilt (`components/stories-viewer-video.tsx:88–107`; `components/recorded-video-preview.tsx:36–43`).

### CONTENT-04 — One optional Stories HTTP assertion contradicts retention

**Low · validation inconsistency, not an observed hosted failure.** `e2e/stories.e2e.ts:137–142,455` changes timestamps but expects the physical media reference to disappear. The current implementation intentionally retains that reference, even after serving expiry (`server/story-media-references.ts:48–74`). Align the optional test: expiry denies serving; retained evidence still blocks deletion; an authorized last-reference purge permits release. Do not change retention to satisfy the obsolete assertion.

Fresh execution passed four selected cases across two unit files, with 15 cases intentionally filtered out, plus the MP4 byte-preservation check. No camera/decoder/device/provider/HTTP suite was executed. [Detailed publishing evidence](domains/content.md).

## 5. Messaging, requests and offline continuity

### What is already strong

Message insertion, media claim, recency and immutable receipt commit together; notifications follow as best-effort work (`server/social-messages-thread.ts:180–317`). First-contact requests carry no message text, and block/decline cutoffs prevent old replies restoring consent (`server/dm-safety-service.ts:245–495`). A denied chat hides transcript/composer and can only reconcile an already submitted operation; absence cannot fresh-send through that shell (`components/chat-screen/chat-screen-view.tsx:155–174`; `hooks/chat-screen/use-chat-actions.ts:253–294`).

Read watermarks are ID-based and held across unbridged rollover gaps. The explicit text outbox is durable, FIFO and receipt-first, with observable storage/cleanup failures (`lib/live-chat-realtime-apply.ts:16–119`; `lib/text-outbox.ts`; `lib/text-outbox-storage-core.ts`). Native realtime uses incremental XHR with renewal and polling fallback; obsolete “polling-only” comments do not describe the implementation (`lib/realtime-client.ts:32–351`). Typing and post reactions already exist.

### MSG-A01 — Inbox preview can show an older message

**Low · reproduced in a stripped PostgreSQL ordering fixture.** Messages use transaction-start `defaultNow`, while conversation serialization and transcript delivery use ID order. The preview alone orders by `createdAt DESC,id DESC` (`drizzle/schema.ts:53–54,432–440`; `server/social-messages-thread.ts:251–259,114–123`; `server/social-messages-access.ts:69–92,237–249`). Two overlapping transactions can therefore give the newest ID an older timestamp.

The fresh socket-only PG17 fixture returned transcript IDs `[1,2]` but preview ID `1`. This can mislead someone scanning the inbox; it does not establish send loss or broken watermarks. Order the authorized preview by ID descending, retain visibility/takedown filters and add reverse-timestamp/concurrent-send parity tests. Inspect the plan before adding an index. The fixture stripped authentication and unrelated schema; production frequency is unknown.

Fresh client execution passed four files/28 cases covering read coordination, rollover and text-outbox logic/integration doubles. MSG-A02’s actual SecureStore, interrupted-write, lock/restart, XHR/network-switch and cleanup outcomes remain part of the consolidated release gate in section 10—not a separately observed native bug. Do not promise power-loss atomicity, secure deletion or backup survival beyond the documented storage contract (`lib/text-outbox-storage-core.ts:57–61`; `docs/phases-1-9-device-acceptance.md:3,11,25,29`). [Detailed messaging evidence](domains/messaging.md).

## 6. Live video, scheduling and network resilience

### What is already strong

Live rechecks current actor, age/private membership and host visibility under serialized admission. Host/viewer generations isolate replacement lifecycles; stale leave/end cannot revoke a newer generation (`server/live-service-locks.ts:80–154,307–435`). Production fails closed on missing/partial transport configuration. Grants keep long-lived keys server-side; viewers are subscribe-only (`server/live-transport.ts:35–69`; `server/livekit-config.ts:233–308`).

Durable immutable cleanup targets survive deleted account/stream rows, with leased retries and independent expiry/reconciliation workers (`server/live-cleanup.ts:79–270`; `server/live-maintenance.ts:204–235,296–339`). Scheduling already has circle selection, exact selected-plan start linkage, timezone previews, cancellation confirmation and account-scoped recovery. Its host reminder is a claimed best-effort attempt, not guaranteed delivery (`server/scheduled-streams.ts:187–241`; `components/live/scheduled-streams-panel.tsx:243–358,620–623`). One host/four P2P viewers is an intentional product boundary, not a security finding.

### LIVE-01 — A metadata refetch failure can end healthy live media

**Medium · confirmed source chain with isolated query/helper reproduction.** An admitted host’s room is found only through broad `live.list`. On a non-terminal refetch error, the display helper prioritizes error over retained data and the route replaces the media subtree (`hooks/server/use-live-stream-list.ts:11–21`; `app/live/[id].tsx:139–145,454–480`; `lib/fnd001-query-display-state.ts:24–28`). Unmount stops the session; the current host generation dispatches `live.end`, which the server can accept (`components/live-media.web.tsx:219–224`; `components/live-media.native.tsx:391–401`; `components/live-media-session.ts:1165–1185,1204–1218`; `components/live-media-core.ts:351–359`; `server/live-service-locks.ts:307–357`).

A transient metadata error can therefore end the moment for all viewers; viewers also unnecessarily lose media. The fresh installed QueryObserver/helper check confirmed retained stream data plus error selected the error branch; the full route teardown/end was source-traced, not rendered. This issue family was previously noted and independently remains in the frozen source; it is not attributed to the design work.

Use a target-specific currently authorized session query. Keep admitted media mounted through non-terminal metadata transport errors with inline retry, but tear down on explicit current denial, authoritative end, takedown or account change. Add mounted-route tests proving no `live.end` on failed retained-data refetch and teardown on real denial/end. Broad-list absence, including its candidate cap, must not stand in for target liveness.

### LIVE-02 — Terminal native SFU handling retains its audio lease

**Medium · reproduced source lifecycle defect with native/Room/API doubles.** SFU setup acquires an audio lease; inactive/background handling terminates shared transport, but normal audio release occurs only on adapter unmount (`components/live-media.native.tsx:255–279,329–348,391–400`; `components/live-media-session.ts:329–351,866–889`). The route can remain mounted to show error/rejoin (`app/live/[id].tsx:480–550`).

A fresh source-transpiled viewer fixture recorded one audio start, zero audio stops after background, and one stop after unmount. This does not imply continued microphone capture: that viewer fixture never captured local tracks. Actual OS routing/focus effects were not measured. Add idempotent adapter-owned terminal disposal for exact audio ownership, failed setup and late-resolving acquisition. Initiate local release independently of remote cleanup and preserve the coordinator so old disposal cannot stop replacement audio (`lib/live-audio-session.ts:6–31`).

Three fresh lifecycle/integration/cleanup files passed 13 cases, alongside the two seam checks. LIVE-03’s physical custom/signed-build, TURN/SFU, blocked-UDP, relay-selected media and Wi-Fi/cellular observations remain unexecuted release acceptance, consolidated in section 10 (`docs/live-provider-network-acceptance.md:1–33`; `native-e2e/live-device-evidence.md:1–37`). [Detailed live evidence](domains/live.md).

## 7. Moderation, privacy, age and retention

### What is already strong

Moderation is current-role, parent-locked and immutable, with self-review prevention and convergent exact retries. An appeal overturn cannot undo an independent admin takedown or author deletion (`server/moderation-service.ts:86–126,357–442,592–650`; `server/content-removal.ts:24–85`). Reporting remains possible after blocking for legitimate person/own-DM evidence. Filing budgets are serialized and cannot reopen resolved platform reports (`server/safety-reports.ts:12–76`).

Private immutable DOB, recorded age-space separation, creation-space filtering and same-email refusal persistence are implemented. Provider verification already has correlated fail-closed flows (`server/age-service.ts:54–149`; `server/age-space.ts:63–159`; `server/age-verification.ts:77–201`). Account export/erasure remains available outside social age gates. Post/Story retention and reference-aware evidence holds are real safeguards, not cleanup omissions to bypass (`server/account-service.ts:450–501,710–829`; `operations/migrations/0061_circles_privacy_retention.sql:40–155,160–231`).

### SAFETY-01 — Nonmembers can report inaccessible private live streams

**Medium · reproduced with current router/service code and restricted-role synthetic PostgreSQL.** A same-space account knowing or guessing a private stream ID can file an open report without approved membership. `liveStreamSubject` checks host visibility and circle age space, but not private audience membership (`server/safety-service.ts:41–74,87–99`; `server/safety-router.ts:32–50`). Ordinary live access correctly requires that membership (`server/live-service-locks.ts:85–115`).

The fresh fixture denied the outsider’s live audience check yet accepted its report, stored an open report and made the circle retention predicate true. Cross-age and missing-ID controls were denied. Report success distinguishes existence, and the resulting open report can defer host/circle deletion (`server/account-service.ts:663–683`; `operations/migrations/0061_circles_privacy_retention.sql:71–85,93–128`). It does not grant media access, disclose the title or automatically suspend the host; no production exploitation was tested.

Reuse serialized reportable-live audience authority. Require approved private membership while preserving legitimate reporting after blocking; do not require a current viewer lease for recently witnessed behavior. Test outsiders, pending/removed members and legitimate member/public/global/block-exception cases. The one fresh test file/case passed with synthetic caller context; its disposable cluster was stopped and removed.

### SAFETY-02 — Some removal deadlines do not lead to permanent deletion

**Medium · intentional lifecycle limit, not a new purge regression.** The purge job selects posts; standalone removed comments/messages/live records lack a corresponding complete deadline-to-purge path. Stories have a separate owner-only purge (`server/removed-content-purge.ts:47–67,114–135`; `operations/migrations/0061_circles_privacy_retention.sql:174–225`; `docs/phase1-safety.md:111`). Unpurged non-post takedowns remain retained circle evidence even after the deadline (`0061_circles_privacy_retention.sql:52–69`).

Do not describe the 90-day post hold as universal erasure. Hidden records can persist and continue deferring circle deletion. Approve per-target rules, then add bounded idempotent non-post closure and minimal intelligible hold status. Preserve pending review/appeals, author-deletion nonrestorability, minimal audit evidence, own-account erasure exceptions and last-reference checks. This is lifecycle-completion work, not permission to waive holds.

### SAFETY-03 — Policy, contact and moderation operations need release proof

**Medium · validation/product-policy gap, not a legal determination or observed store rejection.** Reviewed blocking screens offer account controls but no reachable safety-support route; correction/held-erasure copy says to contact support (`components/age-gate.tsx:86–147`; `server/age-service.ts:95–99`; `server/account-service.ts:678–682`). Source did not establish versioned global policy acceptance before UGC, an approved objectionable-content filtering method or staffed response acceptance. External owner-managed policies/services may exist; they were not inspected.

Apple’s UGC guidance calls for filtering, reporting with timely responses, blocking and published contact information. Google’s full UGC policy includes terms/user-policy acceptance before creation/upload and effective ongoing moderation.[3] [4] Neither establishes a universal 24-hour response deadline. Before release, establish approved policies/contact, explicit server-enforced acknowledgment for new UGC and a witnessed report→review→follow-up journey. Support must be reachable from refused, pending, suspended and held-erasure states without granting social access. Report receipts/Safety Center are a useful extension of that required service, not a substitute for staffing or existing erasure receipts.

### SAFETY-04 — Recorded age is not independently established age by default

**Medium · conditional deployment/product-policy risk.** `CIRCLES_REQUIRE_VERIFIED_AGE !== 'true'` permits self-declared access; startup defaults to that verifier (`server/age-space.ts:39–56,229–238`; `server/age-verification.ts:36–45,176–182`). Immutable DOB and same-email refusal do not prove real-world age or connect every unrelated future identity.

Approve the intended assurance level and test its actual deployment configuration. If verified-only is required, exercise existing provider success/rejection/timeout and birthday cases, plus a clear correction/refusal path. The adapter is already implemented; do not sell it as new. Production settings were not inspected. Apple’s cited creator-content wording permits verified or declared age, so this default alone does not establish a store-policy violation.[3]

[Detailed safety evidence](domains/safety.md).

## 8. Design, accessibility, navigation and localization

### What is already strong

Keep the warm light-only design. Shared controls generally have meaningful names, hit geometry, busy/disabled semantics, web focus and accessible action colors (`components/circles-ui.tsx:255–487,560–628`; `lib/ui-accessibility.ts:14–63`). Navigation has actual web destination links, skip/main/navigation semantics and pushed-screen recovery. Composer dirty-draft protection, controlled chat anchoring, multiline editing and consequential confirmations already exist (`components/app-shell.tsx:140–188,486–523,639–652`; `lib/design-d2-draft-ownership.ts:16–98`; `components/chat-screen/chat-thread.tsx:68–162,246–295`).

English/Spanish catalogs and serialized in-place locale persistence are implemented. Status feedback has platform-specific announcement paths without forcing focus; that is consistent with W3C’s status-message intent, though actual assistive behavior remains unobserved.[5] (`lib/i18n/index.ts:86–140`; `components/status-message.tsx:26–72`; `lib/status-announcement.ts:38–112`).

### EXP-01 — Spanish selection does not update web document language

**Medium · confirmed source defect; synthetic CLI-template evidence.** Locale changes rerender UI but do not set the document’s language. Metadata sets title only, and the configured single-document template defaults to English (`components/screen-metadata.tsx:4–9`; `app/_layout.tsx:61–65`; `app.config.ts:140–144`; installed `node_modules/@expo/cli/build/src/start/server/webTemplate.js:52–84`). The fresh template check returned `en`.

Programmatic page language lets assistive technology choose pronunciation rules.[6] Spanish text can retain an English default; actual speech was not observed. Add a web-only locale-subscribed document-language owner and appropriate initial HTML language. Test saved preference hydration and en→es→en, including routes outside AppShell, without remounting protected navigation.

### EXP-02 — A few Updates/invite paths bypass locale

**Low · reproduced source-extracted Updates defect; source-confirmed date-format seam.** Accessible Updates labels insert literal `unread`; circle detail inserts literal `In` (`app/updates/index.tsx:49–65,164–167`; `lib/activity-ui.ts:234–241`). Fresh Spanish output retained both English fragments. Invite expiry uses `toLocaleString()` without the app formatting locale (`app/invite/[token].tsx:212–214`; `components/circle-screen/circle-invites-manager.tsx:198–202`).

Catalog those fixed fragments and pass `getFormattingLocale` to expiry formatting. Test app-versus-device locale and Spanish visible/accessible labels. Preserve user-authored names, tokens and actual expiry. This is a narrow consistency fix, not a finding that Spanish itself is missing.

### EXP-03 — The crash recovery button bypasses accessible colors

**Medium · confirmed source defect with deterministic contrast calculation.** The sole enabled recovery action uses white 15px text on decorative coral (`components/error-boundary.tsx:79–88,116–126`; `theme.config.js:15,23`). The repository function calculated 3.295:1, versus 6.610:1 for existing action tokens. W3C’s normal-text threshold is 4.5:1, with large/inactive/decorative exceptions not applying to this default-size enabled web label.[7]

Use the existing `action`/`actionText` pair in the low-dependency fallback, not a full heavy control dependency. Add an exceptional-surface contrast assertion and observe focused/pressed states. Keep decorative coral and light style; this is not a request to redesign the palette.

Fresh checks passed four files/31 cases for locale persistence/preferences and navigation/shared states, plus the label/template and color checks. EXP-04’s physical VoiceOver/TalkBack, focus/isolation, maximum text, back gestures, keyboard and safe-area acceptance remains in the consolidated release gate—not a conformance certification from synthetic tests. [Detailed experience evidence](domains/experience.md).

## 9. API, data integrity and performance

### What is already strong

Ingress bounds run before expensive parsing. Context distinguishes invalid sessions from infrastructure failure, and restricted runtime-role checkout is verified (`server/_core/index.ts:43–68,324–379,554–612`; `server/_core/context.ts:19–43`; `server/runtime-role-pool.ts:519–545,592–628,666–679`). The database runtime role is server authority, not individual-viewer row security; application actor/resource checks remain essential.

Payload-bound write receipts, content-free tombstones, precise bounded cursors and metadata-only realtime are already implemented. Protected reads reauthorize candidates instead of trusting a cursor/cache; realtime hints lead back to authorized reads (`server/social-write-receipts.ts:74–289`; `server/social-messages-inbox.ts:95–242`; `server/realtime-bus.ts:220–249,399–442`). Existing indexes and admission bounds should not be reported as absent.

### DATA-01 — Reading message history invokes write-time governance

**Medium · reproduced actual-service control flow with a synthetic database seam.** `social.messages` is a query, but `listMessages` requests the protected-mutation lock option. It reaches governance repair with `freezeWrites:true` (`server/social-router-messages.ts:62–70`; `server/social-messages-thread.ts:75–87`; `server/social-messages-access.ts:191–207`; `server/social-core.ts:293–304`). An ineligible owner can cause ownership/role writes, or no successor can trigger a new-publication restriction that refuses existing history (`server/circle-governance.ts:35–68`).

Opening/polling history can therefore change governance or deny otherwise permitted reads; it also takes an unnecessary exclusive parent lock. Automatic age-safe handoff is intentional—the read invoking it is the defect. Use the existing protected-read SHARE-lock path (`server/social-core.ts:307–315`) and keep repair/freeze on writes and authorized lifecycle work. Test zero writes from history, permitted history during write freeze and removal-wins behavior. Three fresh cases confirmed successor writes, no-successor refusal and an eligible-owner no-write control; this was not real SQL/HTTP locking validation.

### DATA-02 — A bounded feed can still do association-wide work

**Medium · conditional scale risk, not measured production slowness.** Feed selection loads all follow/membership/bookmark IDs into arrays/`IN` clauses, then sequentially hydrates admitted posts. Each projection repeats profile/count work (`server/social-feed.ts:267–315,47–65,188–201,354–355`; `server/social-core.ts:490–567,646–679`). A 50-card maximum and finite timeouts bound some work, not relation cardinality or total round trips.

Large personal collections or higher database latency can increase allocation and response time. Replace relation preloads with indexed `EXISTS`/joins; batch admitted-card hydration, deduplicate authors and aggregate counts. Preserve final current-authority checks and avoid cross-actor private DTO caches. Measure plans, query count, allocation and latency under synthetic cardinalities before setting service targets or choosing caching.

### DATA-03 — A small history page materializes the full retained roster

**Medium · conditional scale risk.** History resolves all participant rows in 200-row batches before its bounded message query. The final array remains unbounded by page size, with a 1,500 ms between-query deadline (`server/social-messages-thread.ts:92–120`; `server/social-message-recipients.ts:6–48`). The displayed group “Seen” state needs only any other currently approved reader beyond the ID (`server/social-message-rules.ts:45–77`). Notification selection/fanout also grows with the roster (`server/social-message-recipients.ts:50–90`; `server/social-messages-thread.ts:297–315`).

Old/departed participation and fallback polling can magnify auxiliary work; a small page may fail solely on receipt resolution. No production timeout frequency was measured. Compute authorized receipt aggregates for admitted message IDs without materializing everyone; separate paged notification delivery and consider the existing connected-subscriber pattern for hints. Preserve current approval/block/age filtering, durable history and best-effort post-commit fanout; do not blindly prune participants or silently truncate receipts.

Only DATA-01’s three-case stripped check ran freshly. Actual plans, production cardinalities, multi-instance behavior and installed grants were not inspected. [Detailed data evidence](domains/data.md).

## 10. Testing, operations, recovery and release readiness

### What is already strong—and what passed freshly

Toolchain/dependencies, image/actions and CI permissions are pinned or constrained. Strict setup requires PostgreSQL 16/17 and `age` rather than silently skipping essential coverage. Liveness and restricted-role data readiness are separate; optional Live/media readiness is separate again (`package.json:135–183`; `.github/workflows/ci.yml:9–49,90–119`; `tests/helpers/require-postgres.setup.ts:5–50`; `server/_core/readiness.ts:43–178`).

Fresh isolated engineering checks passed TypeScript without emit, zero-warning ESLint, API compilation, environment-template and CI-environment checks, and the current recovery-manifest check. Three selected readiness/isolation files passed 23 cases. Offline endpoint discovery found 43 queries/43 supported, with no configured/unsupported/classification drift. Compilation was not a running API, and offline discovery contacted no endpoints. Formatting, containers, exports, full strict suites and recovery drills were not rerun.

Across the domain checks, direct wrapper invocation initially failed with permission denied before checks ran; reviewers used the unchanged wrapper through Bash. Several owned loader/import/CLI/quoting preparation attempts also failed before actual cases; corrected narrow runs are identified above and in domain reports. These were audit-harness failures, not failed app tests or incomplete reviews. Filtered test skips in communities/content were deliberate selection, not a claim of a fresh zero-skip full suite. Disposable fixture clusters and finite check resources were reported cleaned up.

The **492-file/3,896-case strict success is retained evidence from 5 December**, not fresh execution in this audit. Its scheduling/email HTTP checks, unsigned web/iOS/Android JS exports and synthetic RN Web matrix also remain historical. Neither those exports nor today’s narrow checks demonstrate signed native, provider or production readiness.

### ENG-01 — Expo’s custom loader defeats explicit dotenv isolation

**Medium · reproduced with synthetic temporary settings.** `app.config.ts:1–2` always imports a loader that reads `.env` despite disable flags and uses truthiness instead of undefined-only priority (`scripts/load-env.js:9–48`). The static gate runs before Expo; it cannot stop this later import (`scripts/build-published-web.sh:16–18,30–35`; `scripts/check-static-build-env.mjs:5–12`). The fresh fixture set both disable flags, yet a synthetic server value loaded and an explicitly empty public value was replaced.

Build/check isolation is unreliable in a workspace containing `.env`, and stale public settings can enter native configuration. No bundled-secret leak was demonstrated: only a public subset is serialized, browser API calls retain same-origin behavior, and the frozen checkout has no `.env` (`app.config.ts:74–92`; `constants/oauth.ts:20–31,102–115`). Skip filesystem loading under explicit disable flags, preserve injected empty values with undefined-only checks including aliases, and add temporary-file/config serialization regressions. Do not change native identity or rotate secrets as a workaround.

### Consolidated release gate — ENG-02, LIVE-03, MSG-A02 and EXP-04

**High release-confidence priority · unexecuted/incomplete acceptance, not a confirmed vulnerability.** The parent’s saved 08:41 UTC read-only inspection records exact-source automatic runs [47544528222](https://github.com/mattwms76/Circles/actions/runs/47544528222) and [47544528217](https://github.com/mattwms76/Circles/actions/runs/47544528217) as completed failures, with no newer success. Recorded evidence has zero job steps, unavailable logs/403 annotations and no established cause. Do not infer a code/build/billing cause from that evidence or call it a new regression.

Release validators already require exact-source successful CI and external acceptance (`scripts/check-phase-acceptance.mjs:162–243`; `deployment/operations-release.md:9–19`). A separately authorized release operation should obtain the actual hosted cause and successful exact-source evidence, then bind signed artifact bytes/source to observed journeys. Keep pending acceptance and existing Live switches until then.

The required observations include SecureStore lock/interruption and lost-acknowledgment restart reconciliation; A→B replacement while work is pending; logout cleanup retry; deep-link cold/warm entry; camera/media permissions; Spanish and maximum text; VoiceOver/TalkBack, keyboard/back/focus behavior; and actual push receipt. Live additionally needs real relay-selected media through credential refreshes, blocked-UDP TCP/TLS fallback, Wi-Fi/cellular changes, exact-generation replacement/revocation, provider outage/recovery and native audio teardown. Hosting, ingress/service installation and schema/grant observations remain separate. Existing plans specify these boundaries (`docs/phases-1-9-device-acceptance.md:3–31`; `docs/live-provider-network-acceptance.md:1–33`; `native-e2e/live-device-evidence.md:1–37`). This report did not execute them.

### ENG-03 — Selected recovery is not full installation recovery

**Medium · intentional supported-scope limit.** Exact0067 health and generalized selected-source DB/media recovery are already implemented. The latter explicitly refuses full lineage, reports `full_r5_complete:false`, recreates session/capability state empty and refuses incompatible cross-major exact owner-ACL drift (`scripts/application-content-recovery.mjs:51–55,146–159,627–644`; `tests/application-content-recovery.e2e.ts:130–157,397–405`). Current health tests deliberately preserve false missing original-policy/import-marker gates (`tests/current-daily-health-0067.test.ts:137–166`).

These are honest fail-closed boundaries, not demonstrated silent data loss. Authentic original private admin/provider/cron executable installation material is absent; catalog hashes cannot reconstruct it (`docs/current-daily-health-0067.md:38–48`). Obtain owner-held lineage and approved full backup/restore evidence before full recovery acceptance. Do not fabricate policies/jobs/import markers, normalize away PG17 `MAINTAIN` ACL drift or relabel selected-source rehearsal as full disaster recovery.

[Detailed engineering evidence](domains/engineering.md).

## Ranked product enhancements

These ten proposals are ranked by practical user value, fit with the collected source evidence and dependency risk—not assumed adoption, budget or delivery dates. **M** means a coordinated cross-layer change using existing foundations; **L** means broader lifecycle, storage or media work with more acceptance risk. They are engineering judgments, not estimates in weeks. Measures below are proposed acceptance or usability criteria, not current product results.

Bug fixes above, lost-deletion-acknowledgment repair, policy acknowledgment, reachable safety support, retention closure and external release acceptance are **not optional product-roadmap substitutes**. Complete or explicitly qualify those obligations separately.

### 1. Searchable, manager-curated circle resource library — new capability · M

**User job:** find the guide, FAQ or useful discussion without scrolling the feed or asking again. Home already has welcome/rules and one pinned post; personal Saved is not a shared knowledge collection (`shared/circle-home.ts:23–31`; `server/social-circles-home.ts:35–83,134–175`; `server/social-posts.ts:653–678`).

Add a bounded searchable library with curator titles/tags and ordering, referencing existing same-circle posts. Keep the single pin as a spotlight. Start without external links, file ingestion or automatic extraction; that reconciles the overlapping community/data recommendations into the smaller useful first scope.

It needs an additive resource schema/index, manager desired-state operations, paged search and accessible bilingual editing. Every read must reauthorize parent membership/age and linked post block/takedown visibility. Never duplicate protected post bodies or leak private titles/tags into discovery/invite previews. Include export/deletion and current health/recovery inventory updates. **Success:** users complete seeded resource-finding tasks with fewer steps than chronological-feed browsing; bounded pagination is complete and denied/foreign/removed targets are never disclosed.

### 2. Authored photo descriptions and remembered manual-paced Stories — accessibility enhancement · M first slice

**User job:** understand a photo with a screen reader and finish reading a Story without racing its timer. Captions, media-type/author labels and Previous/Pause/Next already exist; there is no distinct description field or remembered manual progression preference (`shared/social.ts:27–45`; `shared/stories.ts:7–9,17–27`; `components/stories-viewer-playback.tsx:674–711`).

Add an optional bounded author-written description separate from the caption, plus an account-scoped manual-advance preference. Keep completed videos until explicit Next, authoritative expiry or denial. This is an improvement to implemented media reading, not “adding captions” or “adding Pause.” Stage timed author-edited video caption cues/transcripts later as an **L** extension; no automatic transcription provider is needed initially.

Dependencies include DTO/schema and receipt/draft integration, authorized accessible image names, serialized preferences and native/web assistive acceptance. Description visibility/lifetime must exactly match the media. Do not send photos to an external service, extend expiry or inflate watches. **Success:** authorized described images expose the right description, denied images expose none; manual mode makes zero timer/video-ended automatic Next transitions, and consenting assistive-user tasks demonstrate photo understanding and complete reading.

### 3. Authorized search inside one conversation — new capability · M

**User job:** retrieve a decision, instruction, address or link without repeated history paging. Inbox search already matches people/circle names, not message bodies (`server/social-messages-inbox.ts:155–168`; `server/social-router-messages.ts:62–71`).

Add bounded indexed single-conversation text search, a stable result cursor and Jump to result with authorized surrounding context. Search alone must not advance read watermarks. This improves retrieval without introducing another channel or external index.

It needs current conversation/age/block/takedown predicates, additive index/DTO contracts, transcript anchoring and actor-scoped result lifecycle. Clear results on denial/account replacement; do not persist search terms or send them to analytics/external indexing. Preserve denied receipt-only behavior and complete DATA-01’s read-path repair first. **Success:** propose at least 90% completion of seeded specified-message tasks without manual history paging, zero unauthorized/removed fixture disclosures, and a latency budget established from synthetic workloads before rollout.

### 4. Explicit finite circle catch-up — new capability · M

**User job:** return to a community, find what changed and deliberately finish. Chronological Your circles and recipient Updates already exist; neither is an explicit member/circle feed checkpoint (`server/social-feed.ts:249–356`; `server/activity-router.ts:47–74`).

Add a private per-circle checkpoint, bounded since-checkpoint pages and explicit Done checking tied to a server-issued delivered/snapshot boundary. Start in one circle; a grouped cross-circle overview can reuse the same contract later. Keep older moments separate and distinguish empty, incomplete and failed states. This merges the discovery/data proposals rather than building competing checkpoints.

Dependencies are insertion/snapshot semantics, idempotent monotonic acknowledgment, pagination and account/export/deletion lifecycle tests. No inferred dwell/read state, public reading habits, streaks or pressure notifications. Reauthorize every item and invalidate former-space/membership access. **Success:** insertion/deletion/revocation/account-switch fixtures never acknowledge unseen or newer-than-boundary items; usability tasks find the relevant change and let people finish confidently with fewer steps.

### 5. Push delivery controls independent of Updates preferences — enhancement · M

**User job:** keep useful information available without letting the phone interrupt at unwanted times. Existing category/circle preferences suppress future social Updates; they are not push-only quiet hours (`components/activity-preferences.tsx:100–101,229–249,378–385`; `server/push-notifications.ts:65–75,259–307`).

Add Push off, Allowed hours and Paused until, plus device permission/registration status and explicit retry. Enforce the chosen IANA timezone at send selection; keep suppressed wakeups in-app and never replay a burst afterward. Initial scope needs no digest scheduler.

Repair DISC-01 and DISC-03 first. Add private preferences, DST-aware policy tests and native status adapters. Preserve safety-outcome availability in Updates, generic lock-screen copy and installation ownership; avoid permission nagging. **Success:** zero optional sends inside configured pauses/disallowed windows across DST/account transitions, and users can configure/undo interruptions while still finding consequential safety outcomes.

### 6. Private admission workspace — enhancement · M

**User job:** hosts decide with context; applicants know whether they are pending, declined or cancelled. Approval/decline/cancel already exist, but pending people share a member collection and lack an application/decision journey (`server/social-circles-membership.ts:256–310,487–533,604–643`; `components/circle-screen/circle-manage-members.tsx:49–90,138–150`).

Add a separate oldest-first pending queue, one optional bounded why-join answer and applicant-only status/decision receipt. Do not add autoapproval or another invite system.

It needs application/decision storage, paginated DTOs and integration with current serialized admission and lifecycle/export/deletion. Optional plain text must not solicit DOB, school, contact information or identity documents. Show it only to the applicant/current authorized same-space managers, never discovery; do not expose decision authors by default. **Success:** compare request-to-decision time and repeated applications before a first decision in an opt-in pilot, with inappropriate application-content reports as a guardrail. First establish a baseline rather than inventing one.

### 7. Member-facing circle event board with opt-in reminders — new audience capability · M

**User job:** plan attendance without relying on repeated timing posts. Hosts already schedule, select circle scope, link the exact plan at start and receive a best-effort reminder. Members do not have the reviewed upcoming-events/subscription query (`server/live-router.ts:193–206`; `server/scheduled-streams.ts:101–179`; `components/live/scheduled-streams-panel.tsx:577–657`).

Expose a bounded currently eligible member event board and explicit Remind me subscription. Display start/cancel/status; opening remains user-initiated. Interest is not a reserved media slot and does not change P2P capacity.

Dependencies include subscriptions, current eligibility at display/send, cancellation/start propagation and bounded claimed delivery integrated with delivery controls. No public attendee roster, auto-join or event details on the lock screen. Revoke on removal/block/suspension/graduation/deletion and reauthorize on open. Complete the Live lifecycle repairs and external acceptance before relying on attendance journeys. **Success:** cancelled/revoked/foreign-space fixtures suppress reminders/access, and eligible users can locate the intended event and opt out reliably. This is not a proposal to implement scheduling again.

### 8. Contextual message replies — new messaging capability · M

**User job:** show which question or instruction a response answers in a busy chat. Message DTOs have no reply relation, and bubbles currently provide Report/Delete rather than Reply (`shared/social.ts:64–72`; `drizzle/schema.ts:432–474`; `components/chat-screen/chat-thread.tsx:304–523`).

Add an optional same-conversation reply target, compact currently authorized preview, cancelable composer target and Jump to original. Keep one chronological transcript rather than introducing nested channels.

Dependencies include additive relation/DTO changes, same-parent authorization, receipt-hash compatibility and outbox serialization versions. An unsettled operation’s target must remain immutable. Never retain copied quote text after takedown/revocation; handle deleted pointers with unavailable state and preserve denied receipt-only recovery. **Success:** same-parent/foreign-target/delete/takedown/lost-response fixtures all hold, and seeded group tasks need fewer clarification-only follow-ups than their measured baseline.

### 9. Recognize and selectively end my sessions — new self-service control · M

**User job:** remove a lost/shared device without ending every trusted session. Current-session and logout-all already exist, but there is no own-session inventory/selective revoke UI (`server/_core/application-sessions.ts:89–176`; `server/routers.ts:108–131`; `app/account/security.tsx:148–208`).

Add a paginated own-account list with current-session marker, issuance/expiry and optional user-assigned device label, plus revoke another session. Do not describe inferred hardware/location as verified.

It needs minimal metadata and actor-bound transactional list/revoke routes, native/web controls and multi-session acceptance. Never expose tokens/fingerprints or another account’s sessions; avoid precise IP/location retention. Keep controls available outside social age admission. Complete ACC-01/ACC-02 first. **Success:** every selected session is denied on its next protected request, unselected sessions stay valid, and cross-account inventory/revocation fixtures reveal nothing; test the lost-device task with users before setting a product target.

### 10. Recoverable media drafts — new continuity capability · L

**User job:** recover a photo/video Moment or Story after restart without losing caption/audience or publishing twice. Durable text queueing and in-screen immutable retries already exist; selected media and upload trackers remain composer state (`hooks/create/use-create-lifecycle.ts:64–82`; `hooks/create/use-create-text-queue.ts:35–77`; `hooks/create/use-create-submit.ts:90–128,230–272`).

Add explicit Save media draft, protected account-owned file/manifest storage, restart restore and review/retry/discard. Persist acknowledged upload identity and original publication identity. Start with whole-file retry, not promises of chunk resume, unattended publishing or bulk-video storage in SecureStore.

Dependencies include protected native/browser storage and key lifecycle, crash-safe manifests, existing receipts and coordinated unclaimed-upload reclamation (`server/media-upload-reclamation.ts:104–170`). Require opt-in retention/expiry, acknowledged logout/erasure cleanup and zero A-to-B restoration. Fresh publication rechecks current authority; revoked work can only reconcile its original receipt. Never widen a lost circle audience to global. **Success:** all acknowledged drafts in a restart/network-loss matrix restore only to their owner, committed attempts settle to at most one publication identity, and confirmed discard removes owned files. This comes later because it introduces a larger durable-private-media lifecycle.

## A coherent first batch and later directions

Keep stabilization and product evaluation as separate workstreams. The first must-fix slice is ACC-01 plus immediate admission/denial and terminal lifecycle repairs; release qualification remains independently open even if those fixes pass locally. Deletion acknowledgment, policy/contact and retention work need their own explicit acceptance, not a roadmap label that postpones them indefinitely.

For the first product slice, constrain the resource library to existing same-circle post references. Pair it with authored photo descriptions and remembered Story pacing, without transcription or new media hosting. Both improve the usefulness of content already being shared, reuse current presentation/authority foundations and can be tested with a small seeded resource-finding and assistive-reading task set. Preserve the existing light-only style, native identities, navigation preferences and audience boundaries.

After those tasks demonstrate value, move to conversation search, finite catch-up and delivery controls before broader collaboration features. The ranking is a recommendation to evaluate, not an instruction to start ten implementations. If direct feedback points elsewhere, use the stated user jobs and measures to choose the next slice rather than assuming demand.

Later directions already supported by the reviews include consent-based successor nomination rather than surprise role transfer; conflict-aware Home text revisions and consistent mounted-draft leave review; explicit audience-impact confirmation before privacy widening; editable local-date/time schedules; live captions and genuine audio-only reception; native-friendly email recovery return; and independent escalation for stalled appeals. They extend existing functions and should not be presented as missing foundations. Keep external speech processing, cross-age operator access and durable-media recovery behind their separate consent/authority designs.

For Matt’s operations, an aggregate-only reliability console with durable job freshness and a read-only artifact evidence collector could reduce support/release uncertainty. They are operator-tool improvements, not replacements for real observation or full recovery lineage. A user-previewed diagnostics packet is another later support improvement; it must exclude content, URLs, credentials, account/device IDs and prior-account breadcrumbs, and never upload silently.

The [collected results and prioritized titles](audit-results.json) retain all ten domain reports, their original findings and checks, the consolidated release mapping and explicit empty incomplete-domain list. No code changes are included in this delivery.

## References

These official sources were searched and opened by the collected domain reviewers on 6 December 2026. They support the narrow platform/standards claims beside their citations; they do not establish actual deployed behavior, store acceptance, legal compliance or accessibility certification.

[1]: https://developer.android.com/training/app-links/create-deeplinks "Android Developers — Create deep links"
[2]: https://developer.apple.com/documentation/xcode/supporting-associated-domains "Apple Developer — Supporting associated domains"
[3]: https://developer.apple.com/app-store/review/guidelines/ "Apple App Review Guidelines — Safety 1.2 and creator-content age restrictions"
[4]: https://support.google.com/googleplay/android-developer/answer/9876937?hl=en "Google Play full User Generated Content policy"
[5]: https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html "W3C Understanding SC 4.1.3 Status Messages"
[6]: https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html "W3C Understanding SC 3.1.1 Language of Page"
[7]: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html "W3C Understanding SC 1.4.3 Contrast Minimum"
