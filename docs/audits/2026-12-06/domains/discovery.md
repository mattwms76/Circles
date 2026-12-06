# Feed, discovery and notifications

**Read-only domain audit for Matt · 6 December 2026**\
**Frozen source:** `73be3283f19ed7d612faba5b982976bc9b42c1ce`, tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`. All implementation references below are relative to `repo/` at this commit. [Source checkpoint](https://github.com/mattwms76/Circles/commit/73be3283f19ed7d612faba5b982976bc9b42c1ce).

## Summary

This domain already supports meaningful, bounded browsing: chronological feed filters, searchable people/circles/moments/live, ranked people recommendations, explicit pagination, genuine feed-end copy, an account-scoped Updates inbox, category/circle suppression, and installation-owned privacy-preserving native pushes. The current design improvements are real baseline features, not recommendations to implement again.

I found **two source-confirmed medium-severity seams and one low-severity hook defect reproduced synthetically**: activity actor filtering can hide safety notices while leaving unread badges that the empty inbox cannot clear; a stale people cursor offers a retry that reuses the invalid cursor instead of refreshing; and failed native registration is remembered as if registered. No production exposure, actual delivery failure, or native acceptance is inferred. Nineteen narrow cases passed in this audit; the retained historical whole-suite results were not rerun.

## Scope and behavior traced

### Home, Discover, Your circles and profile discovery

- **Home:** `app/(tabs)/index.tsx:53–76,153–172,200–332` and `hooks/server/use-home-screen-data.ts:10–20`. For you, Following and Your circles are exposed; Saved is implemented for the self-profile. Pages are 20 items with explicit Show more. For you is currently **reverse chronological**, not a personalized post rank: `server/social-feed.ts:249–265,340–355`. Following restricts authors to follows; Your circles restricts to approved memberships; Saved restricts bookmarked post IDs, always combined with visibility predicates (`267–316`). This is a product baseline, not a ranking bug.
- **Discover:** `app/(tabs)/discover.tsx:64–198,296–339,341–757`; `hooks/server/use-discover-screen-instance-data.ts:5–21`. Search reaches people, circles, post text and live titles. It is bounded (80 input characters on Discover; up to 120 in server social schemas), literal-LIKE escaped, and submitted directly through query keys on each change. All four data families are requested regardless of selected tab; there is no debounce in this hook. This is an observed efficiency opportunity, not a demonstrated load failure. The overview previews people and two circles, with See all people already present. Follow controls are desired-state, route/account-generation scoped, single-flight, and refresh relevant views (`discover.tsx:101–163,201–270`).
- **People rank:** `server/social-profiles.ts:67–235`. Unfollowed people come first; score is 100 times distinct allowlisted shared-interest overlap plus 10 times distinct two-hop intermediaries capped at nine, then stable numeric ID. The rank query exports IDs/cursor validity only; the final public DTO has no interests, scores or intermediary identities (`server/social-core.ts:646–692`). Search matches name/handle, not private interests. Ranking is recomputed at each page; existing traversal tests explicitly cover a **static** ranked set, not a stable snapshot under follow/rank changes (`e2e/people-recommendations.e2e.ts:310–340`).
- **Circles:** `app/(tabs)/circles.tsx:49–63,178–260,264–368`; `server/social-circles-core.ts:128–161,198–278`. Text/category and joined-only filters are actual server filters. Your circles excludes pending applications; unfiltered same-space discovery intentionally exposes private-circle **teaser metadata**, not Home text/rules/pins or private posts. A filter-miss is distinguished from having no joined circles, with Clear search and category already implemented. The displayed directory count is the loaded row count, not an independently queried total.
- **Profiles:** `components/profile-screen.tsx:602–650,677–719,864–994`; `hooks/server/use-profile-query.ts:14–24`; `hooks/server/use-profile-feed.ts:13–23`; `server/social-profiles.ts:53–65`. Exact profile reads apply shared age/block visibility before public projection. Query hashing includes viewer identity. Own Saved is not proposed as new. Feed items are author-checked for the visible profile; displayed moment stats distinguish loaded/incomplete states. Own settings already expose interest editing and notification preferences (`profile-screen.tsx:528–545`).

### Privacy, pagination and incomplete versus empty

Social reads use `spaceProcedure` (`server/social-router-people.ts:32–145`); guest browsing does **not** imply anonymous content access. Shared visibility rejects ineligible/suspended viewers, opposite current age bands, either-direction blocks and suspended authors; content's creation space prevents teen-era posts from migrating into Adult Space after a birthday (`server/age-space.ts:75–95,102–159,191–205`). Feed SQL additionally checks takedowns, circle space and public-or-approved private membership (`server/social-feed.ts:218–247`). Muted authors are omitted in aggregate feeds, while an explicitly requested author's profile feed intentionally bypasses that mute clause (`249–265`). Blocking remains different from muting.

Feed mapping rechecks content/author visibility and private circle membership under the parent SHARE lock, treating removal races as ineligible rather than leaking a private continuation (`server/social-feed.ts:47–65,171–215,318–355`; `server/social-comments.ts:51–73`; `server/social-core.ts:279–315,332–345,490–539`). The production paged route uses `collectAuthorizedFeedPage`, **not** the legacy ten-scan-batch helper; the legacy helper's scan ceiling is not a new feed cap finding. Date/ID cursors retain database microseconds. Limit-plus-one authorization yields true continuation rather than inferring completion from page length.

The shared display resolver retains loaded pages after recoverable failures but discards them for explicit UNAUTHORIZED/FORBIDDEN (`lib/paged-display.ts:26–78`). Home/Circles/Discover/profile count a continuation as content even if an eligible page has no visible items, preventing a false empty state (`index.tsx:62–69`; `circles.tsx:55–62`; `discover.tsx:166–196`; `profile-screen.tsx:642–650`). Home never shows end copy while retry recovery is needed and joins rather than cancels competing refreshes (`lib/feed-ui-helpers.ts:284–350`). These are verified strengths.

Live discovery is a bounded legacy array: `server/live-handlers-lifecycle.ts:90–120` selects at most 100 before availability/private-circle output filtering, and maps in bounded concurrency (`148` onward). Discover uses `getBoundedLoadedCollection` and labels a full returned array as continuation-unavailable (`lib/feed-ui-helpers.ts:149–179`; `components/discover/discover-collection-controls.tsx:33–45`). **Qualification:** it does not receive a server scan-completion flag; post-selection filtering can produce fewer than 100 visible streams after the SQL cap. Therefore a short returned list is not formal proof that every eligible live stream was scanned. This is an existing bounded discovery limitation; no actual large live population or production omission was observed. A future live-list cursor/explicit completion flag should replace inferred array completion when this surface is expanded.

Account-switch protection is not limited to these hooks' input keys: `lib/actor-boundary.ts:62–80,105–133` cancels/removes all non-auth.me queries and mutation state; `hooks/circles-provider/use-circles-actor-boundary.ts:46–108` gates replacement admission on private-cache cleanup; `components/circles-provider/circles-provider-view.tsx:100–101` remounts the actor subtree. Lack of an explicit viewer ID on each Home/Discover query is **not**, by itself, an account-leak finding.

### Updates, preferences and push

`server/activity-router.ts:17–75`, `server/activity-service.ts:59–67,317–387,389–562` and `app/updates/index.tsx:176–345,381–465` provide bounded recipient-only descending-ID pages, viewer-affinity assertions, a fresh destination resolver, durable explicit read actions and an aggregate server watermark. Visiting/resolving does not silently mark read. Current response affinity and settled-query authority gate interactions (`lib/activity-ui.ts:84–166`; hooks `use-activity-inbox-data.ts:5–23`, `use-activity-badge-data.ts:4–11`). Deleted/revoked targets become generic unavailable rows without actor/circle names; comment destinations repeat protected resource checks (`activity-service.ts:199–299,389–408`).

Category and circle choices are **future event creation** controls, not retroactive deletion. Comment emission checks current approved circle membership and category/circle/person mute/block eligibility in the source transaction (`server/activity-events.ts:110–159,181–223`); a recorded comment is the prerequisite for its realtime hint and push (`server/social-comments.ts:181–216`). Preference writes serialize with emission and preserve independently omitted fields (`activity-service.ts:564–650`). Safety outcomes intentionally bypass social category/circle mutes and hide actor names (`activity-events.ts:35–67`; `activity-service.ts:277–282`). The generic safety-policy intention is undermined by the list predicate in finding DISC-01.

Native pushes register lazily with a persisted device-only random installation proof, serialized durable owner changes, bounded server registration rate and authenticated owner/proof comparisons (`lib/push-registration.ts:6–39,52–99,111–144`; `server/push-router.ts:11–68`; `server/push-notifications.ts:159–240`). Sign-out disables proof-owned tokens, and sign-out everywhere disables the account's tokens (`push-notifications.ts:243–256`). Actual `notifyUserPush` deliberately discards event-specific payloads: only generic localized Circles copy is sent, no event kind, message content or destination ID (`259–307`; `server/locale-copy.ts:45–50`). The optional legacy message-preview helper is **not** proof that current sends expose previews. Generic cold-start taps route to the protected Updates inbox; unknown/external/malformed payloads are rejected (`lib/push-routing.ts:16–55`). Sending is best-effort, HTTPS/deadline bounded and chunks 100; ticket-reported dead tokens are disabled. Accepted tickets are not device-delivery proof (`push-notifications.ts:101–148,267–311`).

## Existing strengths

1. Shared age, block, suspension, creation-space and takedown predicates are used before feed selection and repeated during protected post output; private-circle membership races have explicit parent-lock countermeasures.
2. Public directory DTOs do not expose private recommendation inputs or circle Home content. Private teasers and pending membership are intentionally distinct from content authorization and approved joining.
3. Explicit paging/completion, retained-content retry and loaded-versus-total distinctions are already implemented. Home has a genuine stopping point rather than automatic endless loading.
4. Actor cache eviction plus keyed remount protects discovery state across account changes; follow and activity operations suppress stale completions.
5. Updates are recipient-owned, metadata-only, deduplicated and explicit-read, with watermark-bounded mark-all. Social preferences suppress future source events transactionally, not just their displayed badges.
6. Installation proof/owner comparison and generic localized push payloads reduce account-handover disclosure; notification taps cannot select arbitrary external routes.

## Material findings

### DISC-01 — Actor hiding can suppress safety notices and leave an unread badge the empty inbox cannot clear

**Classification:** source-confirmed defect. **Severity:** medium. **Confidence:** high for the source behavior; SQL-shape checked, not reproduced against PostgreSQL or real accounts.

**Trigger:** a recipient has an unread event, then either person blocks the actor/recipient, the actor is suspended, or an actor's current age band changes. For safety outcomes this can also happen before a new moderation notice is listed. The actor remains non-null.

**Evidence and end-to-end effect:**

- `server/activity-service.ts:324–338` applies `actorId IS NULL OR viewerCanSeeUserSql(...)` to **all** kinds, including moderation. `server/age-space.ts:145–159` makes a block, band change or suspension fail that predicate.
- The intended countermeasure is already explicit: safety notices bypass social mutes and should always teach the member about removal/appeal outcomes (`server/activity-events.ts:35–39`); actor identities are not exposed for moderation (`activity-service.ts:277–282`). The unconditional list actor gate nevertheless drops the notice before mapping it.
- `getActivityUnread` aggregates **all recipient rows**, without the list predicate (`activity-service.ts:356–366`). `server/dm-safety-service.ts:73–178` clears follows/requests/live participation when blocking but does not mark or delete activity rows. Existing future-emission suppression does not repair old unread rows.
- The bell consumes that count (`components/activity-badge.tsx:23–52`). If filtering removes every listed row, `app/updates/index.tsx:392–398` renders Nothing new yet, while Mark all read only exists in the nonempty branch (`399–431`). Therefore an unread bell can persist with no visible read-all action. With some visible rows, bounded mark-all can clear those hidden older rows; that is not a complete remedy for the empty case.
- `tests/activity-identity-and-watermark.test.ts:28–41` checks one recipient aggregate; the inspected activity E2E covers revoked/deleted targets but not actor-hidden empty inbox/count parity (`e2e/activity.e2e.ts:696–737`). The fresh owned seam test compiles actual Drizzle WHERE expressions and confirms this mismatch.

**Impact:** a misleading, effectively uncleareable attention cue in the empty case; more materially, the normal Updates path can omit the recipient's removal/appeal outcome despite withholding the actor's identity. No private content disclosure is asserted.

**Recommendation:** define kind-aware eligibility once. Keep non-identifying recipient-owned safety outcomes visible, subject to appropriate target/recipient policy, independently of actor visibility. Reuse social list eligibility for the user-facing unread count; preserve a separately sound bounded watermark for mark-all. If any intentionally hidden unread rows remain, offer an explicit safe read-all recovery even with no visible items. Add blocked/suspended/graduated actor tests for comment and moderation kinds, empty/mixed inboxes, count parity and newer-arrival watermark preservation. Do not weaken protected destination authorization or reveal a hidden actor to solve it.

### DISC-02 — Invalid people cursors offer a permanent retry of the invalid page, not the required refresh

**Classification:** source-confirmed defect. **Severity:** medium. **Confidence:** high for the source/state transition; not a full rendered HTTP reproduction.

**Trigger:** after loading a People page, its last cursor profile is deleted, suspended, becomes hidden by another person's block, or otherwise falls out of the scoped search/rank before Show more. The retained cursor no longer has a ranked anchor.

**Evidence and countermeasures:**

- The server deliberately refuses a missing/ineligible anchor with BAD_REQUEST and “People recommendations changed. Refresh to continue.” (`server/social-profiles.ts:168–218`). This protects scoped cursor validity; it should remain. Existing E2E explicitly verifies missing/self/search-ineligible cursor refusal (`e2e/people-recommendations.e2e.ts:327–339`).
- The shared resolver recognizes only UNAUTHORIZED/FORBIDDEN specially; a BAD_REQUEST fetch-next error becomes retained content with `retryMode: next` (`lib/paged-display.ts:30–38,70–75`). The owned test reproduces exactly that state.
- Discover's retry for that state calls `people.fetchNextPage()` again; it calls `people.refetch()` only for a refresh-classified error (`app/(tabs)/discover.tsx:546–559`). The error control has only the supplied retry action (`components/discover/discover-collection-controls.tsx:49–79`); the People footer also reuses fetchNextPage (`discover.tsx:569–576`).

**Impact:** normal retry cannot rebuild the first page/cursor, so discovery may remain stuck behind loaded recommendations until a query reset, search change or remount. This is not a privacy bypass and does not invalidate static pagination correctness.

**Recommendation:** return a stable machine-readable cursor-invalid reason and make this next-page error offer **Refresh recommendations** that restarts/rebuilds the ranked pages. Retain ordinary network retry behavior for transient errors, and do not silently reuse an out-of-scope anchor. Test page one → anchor hidden/deleted → next-page refusal → refresh → successful continuation without duplicate items.

### DISC-03 — Failed push registration is remembered as registered for the current account/locale

**Classification:** reproduced synthetic defect. **Severity:** low. **Confidence:** high for mounted-hook behavior; no actual native failure/delivery test.

**Trigger:** the first current-account registration returns null because token retrieval, secure credential persistence, or the register API failed transiently. The same actor and locale remain signed in; later normal rerenders/credential refresh occur.

**Evidence and countermeasures:**

- `lib/push-registration.ts:64–99` returns null for permission/nonregistration conditions **and** caught failures. This safely preserves sign-in and polling; it does not establish registration success.
- `hooks/circles-provider/use-circles-live.ts:127–142` stores `pushRegisteredFor.current = key` **before** registration, ignores its result, and blocks subsequent same-key attempts. Changing locale/account or calling logout's `forgetPushRegistration` provides a later retry (`use-circles-live.ts:168–170`; `hooks/circles-provider/use-circles-logout.ts:60–64`), but ordinary recovery for the existing session does not.
- Existing credential tests cover storage failure returning null (`tests/push-registration.test.ts:103–109`), and the provider render test covers successful locale/account changes (`tests/push-locale-provider.render.test.tsx:43–57`), not transient-failure recovery.
- The owned real-React mounted-hook test makes registration return null and rerenders with a new utility dependency/credential generation for the same actor/locale. Only one registration attempt occurs. Its renderer was unmounted in `finally`; native/storage/provider modules were mocked.

**Impact:** optional remote wakeups can remain unregistered for the rest of that mounted session despite connectivity/storage recovery. In-app/realtime/polling behavior remains available; this does not justify high severity or a production-delivery claim.

**Recommendation:** distinguish pending, confirmed, denied/unavailable and retryable failure outcomes. Mark the account/locale key confirmed only after successful registration; retry retryable failures on a bounded foreground/connectivity recovery or an explicit settings action, without repeatedly prompting after permission denial. Preserve serialized installation ownership and reject stale account completions. Add failure → recovery, denial-no-reprompt, locale change and account-handover tests.

## Three useful enhancements—not current features repeated

Effort is an **S/M/L engineering judgment**, not a promised timeline. Success measures below are proposed evaluation criteria, not existing product metrics.

### 1. Participation-fit discovery filters

**User benefit:** help a person choose a circle that fits how they want to participate—learn quietly, share work, exchange practical help—rather than only its topic or member count.

**Current baseline:** circles already have category/text search and joined-only filtering; onboarding already recommends public circles with interest-match reasons. Those features are implemented (`server/social-circles-core.ts:198–278`; `server/onboarding-service.ts:201–239`); merely adding interest recommendations/reasons would be redundant.

**Exact new delta:** add optional, owner-maintained **public** participation-style and community-language fields, using small allowlists. Add these filters to the Circles directory and an explicit, dismissible “What would you like to do?” selector in discovery. Missing fields mean unspecified, not an invented owner promise. Link a selected result to its existing authorized Home/rules/prompt experience; never auto-join or post.

**Effort:** M. **Dependencies:** shared circle DTO/filter contracts; additive private migration and current schema health/recovery inventory; scoped owner editor; server filtered paging; bilingual filter copy; analytics/evaluation instrumentation.

**Privacy/age/account safeguards:** separately consent owner fields for public teaser use; do not derive them from private posts, member identities or behavior. Keep normal same-space eligibility, private content gates, pending-member status and account-scoped temporary choices. No precise location, inferred sensitive interests, unsafe contact routing or automatic joining.

**Proposed success metric:** measure the proportion of explicitly filtered discovery visits that lead to a voluntary eligible join/request **and** a later useful action in that circle (e.g. resource access or an intentional contribution), with abandonment and prompt/rules comprehension as guardrails; do not optimize minutes scrolling. Start with moderated task-completion testing if product telemetry is not available.

**Source anchors:** `app/(tabs)/circles.tsx:178–249`; `server/social-circles-core.ts:148–161,198–278`; `server/onboarding-service.ts:201–239`.

### 2. An explicit “Since my last check” finite circle catch-up

**User benefit:** return to a few communities, understand what changed, and leave confidently without scanning the entire reverse-chronological feed.

**Current baseline:** Your circles provides a chronological eligible-post feed and honest end-of-loaded-collection copy; it does not have a deliberate last-checked checkpoint or a finite cross-circle change summary (`server/social-feed.ts:282–300,340–355`; `app/(tabs)/index.tsx:297–331`). Updates focuses on events directed at the recipient, not all changes in joined circles.

**Exact new delta:** add an opt-in catch-up view grouping a bounded set of **currently authorized** new moments by approved circle since the account's last deliberate checkpoint. Let the user open a group, reply/save using existing controls, then explicitly choose **Done checking** to advance the checkpoint. Offer “Older moments” separately. Distinguish no new eligible moments, incomplete/loading, failed refresh and exhausted catch-up; do not claim every item was read.

**Effort:** M. **Dependencies:** recipient-owned per-space checkpoint contract/storage; snapshot upper bound plus existing precise cursor logic; circle grouping DTO; source revalidation; finite summary UI and offline/retry tests.

**Privacy/age/account safeguards:** store no automatic dwell/read inference and never mark Updates read or publish on the user's behalf. Scope checkpoints to account/current age space; clear private cached summaries on actor change; recheck membership/takedown/block visibility before projection and opening. Do not disclose counts for inaccessible/private former memberships or transfer teen history into Adult Space.

**Proposed success metric:** evaluate successful “find the important change and respond/save/open a resource” task completion and self-reported confidence when selecting Done. Record duplicate/missing eligible-item rates under pagination/revocation as reliability guardrails; do not target longer sessions or more push opens.

**Source anchors:** `server/social-feed.ts:171–215,218–247,282–300,340–355`; `app/(tabs)/index.tsx:297–331`; `lib/actor-boundary.ts:105–133`.

### 3. Delivery controls independent of inbox preferences

**User benefit:** keep useful community updates available while choosing when the phone may interrupt, without muting the underlying activity entirely.

**Current baseline:** category/circle settings control creation of future social Updates; OS permission is requested during signed-in native registration. Current device sends use generic copy and default sound. There is no user-facing Circles push-only pause/quiet-window policy in the reviewed path (`components/activity-preferences.tsx:100–101,229–249,378–385`; `lib/push-registration.ts:64–74`; `server/push-notifications.ts:65–75,259–307`).

**Exact new delta:** add independent **Push off / Allowed hours / Paused until** account preferences and a device-permission/registration status panel with an explicit retry action. Enforce pause/quiet-window rules at send selection using the user's chosen IANA time zone; suppressed optional wakeups stay in the inbox and are **not** replayed as a burst afterward. This initial version needs no new scheduled digest/cron job. Explain that OS-level permission and Circles preferences are distinct.

**Effort:** M. **Dependencies:** additive private preference contract/migration/health inventory; privacy-safe generic send policy; time-zone/DST validation; explicit registration outcome from DISC-03; native OS-settings/status adapters and real-device acceptance.

**Privacy/age/account safeguards:** keep recipient-owned safety outcomes in Updates independently of social mutes (repair DISC-01), explain delivery consequences clearly, and preserve generic payloads/installation ownership. Never expose actor, private circle, old-account content or event IDs in lock-screen copy. Account-switch resets status; no permission nagging, automatic marketing or notification streaks.

**Proposed success metric:** test zero optional sends during configured pauses/windows across DST and account transitions; evaluate reduction in self-reported unwanted interruptions without reducing users' ability to find/acknowledge consequential safety notices. These are proposed measures, not claimed results.

**Source anchors:** `components/activity-preferences.tsx:100–101,229–249,378–385`; `server/activity-events.ts:35–39,181–223`; `server/push-notifications.ts:65–75,259–307`; `lib/push-registration.ts:52–99`; `hooks/circles-provider/use-circles-live.ts:127–142`.

## Actual checks, evidence and limits

Source was inspected once by domain path/call-chain, with focused follow-ups for the three seams. I read the required audit context, baseline, source inventory, the relevant Expo/security skills and account UI guidance, plus the retained design outcome. I did not run searches or rely on external claims; **external citations: none needed**. Repository commit links identify frozen code, not external security/market research.

**Fresh executed check:**

```sh
bash <audit-workspace>/run-isolated-check.sh discovery \
  node <pinned-pnpm-cli> \
  exec vitest run \
  --config <audit-workspace>/checks/discovery/vitest.config.mts \
  --reporter=default
```

The stripped owned config deliberately omits global PostgreSQL setup, uses only the owned discovery cache, serial file execution and read-only dependency links. **Outcome: 4 files, 19 tests passed, exit 0**: existing feed paging controls (11), existing social pagination (5), owned SQL-shape/invalid-cursor checks (2), owned mounted push-failure check (1). A react-test-renderer deprecation notice was emitted, not a failure. The initial direct wrapper invocation failed with exit 126 because the shared wrapper is non-executable; invoking it through `bash` succeeded without modifying its permissions. Receipt: `<audit-workspace>/checks/discovery/check-output.txt`.

The SQL seam test uses real service-built predicates and mocked results; it is **not** real SQL execution or a production reproduction. The cursor test exercises the real display-state resolver; its screen callback is source-traced. The push check mounts the real hook with mocked native/provider dependencies; it establishes retry behavior only. No server, PostgreSQL cluster or background job was started; the only renderer was unmounted and no owned process remained.

**Reviewed tests, not freshly executed:** people rank contract and HTTP E2E; activity backend/event/identity/watermark and UI repair tests; activity HTTP E2E; discover and directory retry tests; social page mapping; native registration/locale-provider and recipient-membership tests. These countermeasures informed findings but their inherited outcomes are not represented as today's checks.

**Open boundaries:** no authenticated browser/device flow, VoiceOver/TalkBack, physical iOS/Android push token/permission/secure-store lifecycle, actual Expo ticket/receipt/device delivery, provider configuration, database migration installation, hosting/signing or production state was checked. The prior exact-source 492-file/3,896-case strict suite and synthetic web/native JS exports remain **retained 5 December evidence only**. Absent original private admin/provider/cron material and unexplained historical CI failure before recorded steps are known acceptance boundaries, not new discovery bugs. No source edits, commits, pushes, MCP/browser/provider/production calls or full suite were performed.
