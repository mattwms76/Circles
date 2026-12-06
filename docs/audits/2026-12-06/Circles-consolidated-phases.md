# Circles — consolidated improvement phases

**Recommended order: stabilize in phases 1–6, add capabilities in phases 7–11, and qualify each intended release through phase 12.** Release preparation starts alongside phase 1; it is not postponed until every optional feature is built. Later source development can continue while an external gate is blocked, but that gate cannot be marked passed.

This plan combines the [whole-app audit and enhancement recommendations](Circles-whole-app-audit-and-enhancements.md) of combined source `73be3283f19ed7d612faba5b982976bc9b42c1ce`. It is a proposed roadmap, not implementation or deployment authorization. Existing features—including Google sign-in, invitations, Circle Home/rules/pins, Spanish, text outbox, reactions, typing, scheduling, current 0067 health and selected-source recovery—are extended where needed, not rebuilt or described as absent.

## Phase 1 — account security and immediate logout protection

**Goal:** revoking access must prevent a late operation from installing another login method.

- Repair the email-link race by revalidating the initiating durable session and account security authority inside the identity-mapping transaction, including both single-session revocation and logout-all.
- Enter a synchronous, single-flight logout fence before awaiting push cleanup. Keep cleanup narrowly scoped and preserve logout-only recovery on failure.
- Preserve the existing Google callback, deletion-continuation and account-replacement coordinators.

**Acceptance:** delayed-provider races insert no credential mapping after revocation; ordinary actions are fenced before the first logout await; repeated taps cannot launch competing logout operations; A-to-B transitions disclose no old-account state.

**Audit coverage:** ACC-01, ACC-02. This is the first implementation priority.

## Phase 2 — resource authorization and genuinely read-only queries

**Goal:** current access denial hides retained private state, and reading does not perform governance writes.

- Treat concealed-parent `NOT_FOUND` as terminal on Circle member and manager surfaces. Retain pages only for genuine transient failures and reopen after fresh matching authority.
- Require approved private-circle reportable-live audience access, while preserving legitimate reporting after blocking and without demanding a current viewer lease for recently witnessed behavior.
- Move message history to protected-read locking. Keep automatic owner repair and publication freezes in write/lifecycle paths rather than read queries.

**Acceptance:** removed/aged-out/deleted-parent scenarios hide cached member identities and controls; outsiders cannot create reports against inaccessible private streams; history reads perform no role/owner writes and permitted history remains readable during a publication freeze. Verify actual PostgreSQL lock/removal races, not only mocked call order.

**Audit coverage:** COM-01, SAFETY-01, DATA-01. Depends on phase 1's account authority contract.

## Phase 3 — notifications, discovery and messaging recovery

**Goal:** users see truthful outcomes and recovery actions that can actually recover.

- Align Updates eligibility with unread counting. Keep non-identifying recipient safety outcomes available even when the acting account becomes hidden; add explicit empty-inbox unread recovery.
- Refresh ranked People pages when a continuation cursor becomes invalid instead of retrying the same invalid page.
- Track push registration as pending/confirmed/denied/unavailable/retryable rather than assuming every attempted registration succeeded. Provide bounded recovery without permission nagging.
- Order inbox previews consistently with message-ID delivery order.
- Add `/invite/` to coordinated Android verified-link and iOS association paths, preserving custom-scheme/browser fallbacks and explicit acceptance.

**Acceptance:** blocked/suspended/graduated actor cases have consistent visible unread state; new arrivals survive bounded mark-all; invalid-cursor recovery resumes without duplicates; transient registration failures can recover; reversed timestamps do not show the wrong latest message; exact-host invitation handoff is subsequently observed on signed devices.

**Audit coverage:** DISC-01, DISC-02, DISC-03, MSG-A01, COM-02. Depends on phases 1–2.

## Phase 4 — live-session and media lifecycle reliability

**Goal:** transient failures do not end healthy sessions, while terminal events promptly release owned resources.

- Use target-specific current live-session authority rather than a broad discovery list as the sole room lookup. Preserve admitted media through non-terminal metadata failures; still stop on explicit denial, authoritative end, takedown or account replacement.
- Release the exact native SFU audio lease on terminal stop and failed setup, including late-resolving acquisition. Old cleanup must never stop replacement audio.
- Require raster-only avatar media inside the profile transaction.
- Pause played feed video when offscreen, unfocused or backgrounded, preserving position without automatic audio resume.
- Establish a bounded original-video metadata policy: sanitize auxiliary metadata where supported, or present an explicit original-file warning/choice. Preserve required playback data.
- Correct the optional Stories expiry test: serving expiry is not physical reference deletion; only an authorized final-reference purge permits release.

**Acceptance:** mounted-route tests show no host end on transient metadata failure; terminal/failed/delayed-start cases release their own audio exactly once; rejected avatars leave prior state intact; inactive players pause; synthetic metadata fixtures follow the chosen policy; retained evidence remains protected. Actual platform/provider behavior stays pending until observed.

**Audit coverage:** LIVE-01, LIVE-02, CONTENT-01 through CONTENT-04. Conditional media risks must be verified on target platforms, not presented as measured battery or location exposure.

## Phase 5 — accessibility, localization and build isolation

**Goal:** recovery surfaces remain readable, selected language is programmatically correct, and builds honor trusted settings.

- Set initial and current web document language from the active locale, including hydration and routes outside AppShell.
- Catalog residual Updates fragments and format invitation dates with the selected app locale.
- Apply existing accessible action colors to the crash-recovery control; retain the warm light-only design.
- Make the custom Expo loader respect explicit dotenv-disable flags and injected empty values, including aliases. Test temporary `.env` loading and configuration serialization with synthetic values.

**Acceptance:** English↔Spanish changes update text, dates and document language without resetting private navigation/drafts; normal-size recovery text meets the applicable contrast target; disabled loading never imports local settings; intentionally empty injected settings remain empty. Do not infer actual assistive conformance or secret leakage from these synthetic checks.

**Audit coverage:** EXP-01, EXP-02, EXP-03, ENG-01. Can run alongside phases 3–4 with separate ownership.

## Phase 6 — safety, deletion and retention closure

**Goal:** consequential actions remain understandable and recoverable, with approved policy rather than invented operational promises.

- Prepare and durably retain a non-authenticating deletion-operation capability before final execution; reconcile the same committed receipt after a lost response. Keep fresh proof and actor-to-guest privacy safeguards.
- Approve per-target retention rules, then add bounded non-post purge closure for supported comments/messages/live records. Preserve pending appeals/review, audit requirements, own-erasure exceptions and shared-media references.
- Provide a reachable Safety Center/support route, minimal private report receipts/status and intelligible deletion-hold next steps, including refused/suspended states without social access.
- Establish owner-approved global rules and versioned server-enforced acknowledgment before new UGC. Confirm objectionable-content handling and an operational report→review→follow-up process.
- Explicitly choose the intended age-assurance policy and test the existing verifier configuration. Do not mistake recorded age for independently proven age.
- Design independent escalation for stalled/conflicted appeals through a narrowly authorized platform handoff; do not fabricate the missing original admin installation or grant ordinary adults Teen Space browsing.

**Acceptance:** lost acknowledgments reconcile one deletion/receipt; prepared state never falsely reports deletion; due nonheld targets purge once while held/reference-bound targets remain protected; unsupported users can reach support without gaining social access; policy acknowledgment is checked on each relevant creation surface. Policy text, support destination, staffing, retention decisions and any stronger age provider require actual owner choices and observations.

**Audit coverage:** ACC-03, SAFETY-02, SAFETY-03, SAFETY-04. This is safety/lifecycle completion, not an optional growth feature. Its policy decisions can begin during phase 1.

## Phase 7 — useful community knowledge and accessible reading

**Goal:** make content already shared easier to find, understand and maintain.

- Build a searchable, paginated manager-curated resource library referencing existing same-circle posts, with short titles/tags and explicit order. Keep the existing single pin as a spotlight; exclude external-link/file ingestion from the first version.
- Add author-written photo descriptions separate from captions.
- Add a remembered manual-paced Stories preference without extending expiry or inflating watch acknowledgments.
- Add conflict-aware revisions for Circle Home text, keeping pin state independent, and preserve local drafts when another manager saves first.
- Extend unsaved-change review to mounted profile/Circle Home editors; add clear audience-impact review before publication or privacy widening.

**Acceptance:** members find seeded resources with fewer steps than feed browsing; library titles/results never leak outside current authority; described photos expose appropriate accessible content; manual mode never advances on a timer/video end; stale Home saves cannot silently overwrite; Keep editing preserves exact owned values and Cancel performs no unintended writes.

**Dependencies:** relevant phases 1–6 corrections and additive schema/health/recovery/export coverage. **Recommended first optional product slice:** resource library plus photo descriptions/manual Story pacing; collaboration/editor additions can follow within this phase.

## Phase 8 — searchable, contextual and reconnect-safe conversations

**Goal:** help members retrieve and understand discussions without weakening existing delivery safeguards.

- Add bounded search inside one authorized conversation and Jump to result/context. Searching alone must not advance read watermarks.
- Add same-conversation contextual replies with a currently authorized preview and Jump to original, keeping one chronological transcript.
- Add an explicit missed-message catch-up action with bounded progress/cancel/retry that bridges delivery gaps before advancing read state.
- Version queued payloads and receipt hashing where reply metadata changes immutable operations. Removed/denied targets become unavailable rather than surviving as copied private quotations.

**Acceptance:** foreign/removed/revoked search results and reply targets disclose nothing; search/replies preserve account/age scope; lost-response retries never duplicate sends; no watermark crosses an unbridged gap; catch-up resumes from the correct delivered boundary.

**Dependencies:** phases 1–3, especially read-only message authority and preview consistency. Assess the large-roster query work from phase 12 before increasing retrieval load.

## Phase 9 — intentional participation and community governance

**Goal:** support useful return visits and membership decisions without pressure-driven engagement.

- Add explicit per-circle catch-up checkpoints and Done checking tied to server-delivered snapshot boundaries. A grouped cross-circle summary can follow, not compete with a separate checkpoint system.
- Add private admission queues, an optional bounded why-join answer and applicant-only decision receipts. Keep private approval explicit.
- Add consent-based successor nomination/acceptance alongside existing immediate eligible transfer and emergency governance safeguards.
- Add optional public owner-maintained participation-style/community-language fields and discovery filters, without inferring traits from private member activity.
- Add push-only off/allowed-hours/pause controls separate from in-app Updates preferences, including registration status/retry. Respect IANA timezone/DST choices and avoid delayed replay bursts.

**Acceptance:** checkpoints never mark unseen/newer content caught up; former members and former age spaces remain inaccessible; application text stays private and does not solicit sensitive identity/contact data; nominees gain no role before explicit valid finalization; quiet hours suppress optional wakeups without hiding consequential in-app outcomes.

**Dependencies:** phases 2–3 and phase 6 policy/retention contracts; reuse phase 7 community UI. No streaks, automatic joining/posting, public reading histories or inferred precise location.

## Phase 10 — richer events and resilient media participation

**Goal:** extend existing scheduling/live/media foundations rather than rebuilding them.

- Add a member-facing circle event board and explicit opt-in reminders, with current eligibility checked at display and send. Interest does not reserve a media slot.
- Add host-only edit/reschedule and explicit local date/time entry for existing plans, with version conflicts and correct timezone/DST confirmation.
- Add genuine viewer audio-only reception that stops receiving video, rather than merely hiding it.
- Add opt-in live captions and later authored timed video captions/transcripts. Any external speech processing needs explicit consent, provider choice and a defined transient/retained-data policy.
- Add explicit protected media draft saving/restoration with caption/audience/original operation identity, review/retry/discard and coordinated upload reclamation. Start with whole-file retry, not unattended publishing or promised chunk resume.

**Acceptance:** cancelled/revoked events suppress access/reminders; edit/cancel/start races converge without duplicate plans; audio-only mode actually eliminates steady-state received video; captions stop on denial/end and are not silently retained; acknowledged drafts restore only to their owner and committed attempts settle to one publication identity. Validate physical storage/network behavior before promising durability.

**Dependencies:** phases 1–6, phase 9 notification policy and applicable phase 12 provider/device qualification. Preserve single-host/current capacity limits unless a separate capacity change is deliberately selected.

## Phase 11 — self-service security, support and operator tools

**Goal:** let members and Matt diagnose problems without exposing private activity.

- Add own-session inventory and selective revocation, with optional user-assigned labels; never expose tokens/fingerprints or invent verified device/location identity.
- Add an explicit native-friendly email reset/confirmation return using short-lived one-time device/flow-bound results, not provider/session tokens in custom-scheme links or automatic sign-in/linking.
- Add a previewable, user-controlled diagnostic packet containing only allowlisted build/platform/error/capability context, with save/share/cancel and no silent upload.
- Add an operator-only aggregate reliability console showing durable job freshness, bounded backlog age/counts and safe failure categories. Any incident/recovery alerts require a separately configured persistent execution/transport choice; no automatic restart controls are implied.
- Add a read-only release evidence collector correlating actual artifact bytes, identity/signing metadata, source and observed acceptance receipts.

**Acceptance:** selected session revocation denies only its intended sessions; stale/foreign/replayed recovery returns are refused; diagnostics contain zero seeded private content/credentials/prior-account context and Cancel transfers nothing; operator tools expose no private member/Teen Space drill-down; wrong-source/unsigned/stale-evidence release fixtures remain blocked.

**Dependencies:** phases 1, 5–6 and relevant provider/artifact permissions. Implement source tooling without automatically enabling telemetry, monitoring, alerts, signing or release actions.

## Phase 12 — performance, full recovery and release qualification

**Goal:** demonstrate that the exact intended release works at declared scale and on actual supported surfaces.

- Measure representative synthetic plans, query counts, memory and latency before optimizing. Replace association-wide feed ID preloads/per-card work with bounded joins/batches and eliminate full retained-roster materialization where receipt aggregates suffice. Preserve current authorization and audit history.
- Re-run frozen dependencies, whole types, zero-warning lint, formatting, environment checks, API build and the affected strict/HTTP/PostgreSQL suites against the final executable source. Keep failure evidence; do not weaken gates.
- Establish the actual cause of pre-step hosted CI failures through available GitHub evidence and obtain successful exact-source CI. The current cause remains unestablished; do not assume a code, billing or runner defect.
- Obtain the authentic original private admin/provider/cron installation material and admit full operational replay/restore. Current 0067 and generalized selected-source same-major recovery are already implemented. Preserve missing-lineage and cross-major exact-ACL refusals until genuinely addressed.
- Perform owner-approved signed iOS/Android, assistive, deep-link, SecureStore/process-loss, media/push, Google/email, age/erasure and real TURN/SFU cross-network acceptance, including replacement-generation and background/audio teardown cases.
- Verify trusted hosting/ingress/service ownership, actual private schema/grants, backup/key custody and artifact identity. Production migrations, provider activation, signing, deployment and store submission are separate explicitly approved operations—not automatic consequences of finishing source work.

**Acceptance:** documented scale workloads meet owner-selected budgets without private-state leakage; exact-source CI and actual signed-artifact receipts exist; intended release journeys pass on the named devices/providers/networks; complete recovery is either authentically demonstrated or clearly remains a release-blocking unsupported promise. No synthetic fixture, unsigned JS export or checklist is relabeled physical/provider/production proof.

**Audit coverage:** DATA-02, DATA-03, ENG-02, ENG-03, MSG-A02, LIVE-03, EXP-04, plus requalification after every selected phase. Performance baselining and external prerequisite collection start early; final acceptance applies only to the capabilities actually included in that release.

## Sequencing and completion rules

Start with **phase 1**, then establish phase 2's authority/read contracts. Phases 3–5 can proceed with isolated ownership once those contracts settle. Begin phase 6 policy decisions and phase 12 external prerequisite collection in parallel. Do not wait for every optional feature to make the existing app safe or to qualify a smaller release.

After stabilization, choose phase 7's small first product slice. Follow with phase 8 retrieval and phase 9 catch-up/controls based on user-task feedback, then phase 10's broader media work and phase 11 tools as needed. Session inventory or reliability visibility may be pulled forward after their prerequisites; phase numbers express a coherent default, not a rigid all-or-nothing dependency chain.

For each selected phase, track **source implemented**, **isolated validation passed** and **external acceptance observed** separately. Additive schema changes must update exact health/recovery inventories and lifecycle/export/deletion contracts together. Preserve app identifiers, existing private-account/age/membership fences, the warm light-only design, navigation preferences and current port conventions. This document does not start implementation or change any repository.
