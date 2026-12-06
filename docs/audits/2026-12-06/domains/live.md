# Live video, scheduling and network resilience

**Audit date:** 6 December 2026. **Frozen source:** `73be3283f19ed7d612faba5b982976bc9b42c1ce`, tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`.

## Summary

The live stack has a strong application-authority baseline: current membership and age-space checks, serialized admission, separate host/viewer generations, production transport fail-closure, bounded signaling, and durable generation-specific SFU cleanup. Scheduling now has explicit circle selection, exact selected-plan linkage, current-time previews, confirmations and account-scoped recovery; these are existing features, not recommendations.

Two material implementation issues remain in the reviewed domain. A non-terminal live-list refetch failure can unmount healthy media and end the host's broadcast. Native SFU background termination disconnects/leaves but retains the native audio-session lease until component unmount. The latter was reproduced with the actual source-transpiled adapter and shared session using synthetic modules, not a device. Real provider, native and cross-network acceptance remains an explicitly documented validation gap, not a newly introduced code defect.

The intentional **one host / four P2P viewers** boundary is preserved and is not a security finding. No production, provider, browser, MCP, signing, deployment, Git mutation or full-suite operation was performed.

## Reviewed implementation and end-to-end behavior

All references below are repository-relative at the frozen commit. A source permalink can be constructed as `https://github.com/mattwms76/Circles/blob/73be3283f19ed7d612faba5b982976bc9b42c1ce/<path>#L<line>`.

- **API and authority:** `server/live-router.ts`, `live-schemas.ts`, `live-handlers-lifecycle.ts`, `live-handlers-transport.ts`, `live-service-rules.ts`, `live-service-locks.ts`, `live-service-signals.ts`, `live-transport.ts`, `live-realtime-audience.ts` and `drizzle/live-schema.ts`.
- **Client lifecycle and networks:** `app/live/[id].tsx`, `app/live/schedule.tsx`, `hooks/server/use-live-stream-list.ts`, `use-scheduled-streams.ts`, `components/live-media-session.ts`, `live-media-core.ts`, `live-media.native.tsx`, `live-media.web.tsx`, `live-media-shared.ts`, `live-media-terminal.ts`, `live-sfu-room.ts`, `live-ui.ts`, `capture-lifecycle.ts`, `lib/live-audio-session.ts`, `lib/fnd001-query-display-state.ts`, `lib/stream-schedule-options.ts` and `shared/live-scheduling.ts`.
- **Providers, scheduling and workers:** `server/turn-config.ts`, `turn-credentials.ts`, `livekit-config.ts`, `livekit-rooms.ts`, `livekit-webhook.ts`, `scheduled-streams.ts`, `live-cleanup.ts`, `live-maintenance.ts`, `maintenance-scheduler.ts`, `live-stream-ending.ts`, `account-live-deletion.ts`; relevant `server/_core/index.ts` startup/stop registration and `server/push-notifications.ts` reminder delivery; `operations/migrations/0063_circles_live_cleanup.sql`, `operations/relay/turnserver.conf`, `scripts/verify-turn-relay.mjs` allocation/TLS mechanics and `docs/turn-relay-deployment.md` operational boundaries.
- **Tests and evidence contracts:** `tests/live-ui-integration.test.ts`, `capture-lifecycle.test.ts`, `live-sfu-cleanup.test.ts`, `live-recovery.test.ts`, `live-scheduling-postgres.e2e.ts`, `scheduled-streams-real-postgres.test.ts`, `live-cleanup-postgres.e2e.ts` lifecycle cases, `live-lifecycle-race.test.ts` generation cases, `live-host-admission.test.ts`, `livekit-config.test.ts`, `livekit-webhook.test.ts`, plus `docs/live-provider-network-acceptance.md` and `native-e2e/live-device-evidence.md`. Historical design outcome and earlier live observations were used only as retained context and rechecked against current source.

**Flow traced:** create checks feature/transport availability, locks circle and host lease, inserts an unready stream and links a selected schedule in the same transaction (`live-handlers-lifecycle.ts:165–234`). Join rechecks current circle/host access under the stream lock, replaces the actor's generation, enforces the transport's viewer cap and only then mints credentials (`live-handlers-transport.ts:59–265`; `live-service-rules.ts:190–237`). The client admits that generation, captures host media, publishes if SFU, and sets readiness only after the successful server heartbeat (`live-media-session.ts:1007–1102`). P2P hosts reconcile current peer authority before polling; SFU viewers subscribe without publishing and rejoin a newer host room only after current application authority (`live-media-session.ts:826–864, 939–1004, 1108–1138`). End/leave persist immutable cleanup before post-commit provider I/O; independent expiry, reconciliation and leased cleanup workers cover abandoned hosts and failed deletion.

## Existing strengths

1. **Authorization is not delegated to a cached card or provider.** Router affinity rejects a mismatched `viewerScope` before work (`live-router.ts:58–76`). Circle access takes the parent lock and checks current space/private membership before stream/lease work (`live-service-locks.ts:80–123`). Host visibility includes takedown and user-visibility checks (`:133–154`). Signal sender identity comes from context, and both participants' roles, leases and current host join are checked (`live-handlers-transport.ts:555–645`).
2. **Replacement sessions are generation-isolated.** Host/viewer joins serialize on the same stream row; stale leave/end/heartbeat cannot revoke newer media (`live-handlers-transport.ts:77–162, 166–255, 395–468`; `live-service-locks.ts:307–435`). Tests explicitly cover stale reads, delayed cleanup, host end and heartbeat (`tests/live-lifecycle-race.test.ts:75–225`). Client generation-operation fences suppress late results during recovery (`live-media-core.ts:218–240`; `live-media-session.ts:601–649`).
3. **Production does not silently downgrade to STUN-only media.** Unsafe/partial provider settings fail live availability; transport is server-selected (`live-transport.ts:35–69`; `turn-config.ts:201–242`; `livekit-config.ts:161–188`). Long-lived keys stay server-side. TURN grants last ten minutes; SFU grants are room/generation-scoped, host camera/microphone only, with viewers hidden/subscribe-only and no data publication (`turn-config.ts:262–305`; `livekit-config.ts:233–308`). Token tests verify actual SDK claims locally (`tests/livekit-config.test.ts:116–208`), not provider enforcement.
4. **Cleanup is durable and independent of surviving account rows.** Immutable room/identity targets have no subject FK and cannot be redirected through runtime UPDATE grants (`0063_circles_live_cleanup.sql:1–2, 38–60`). Claims use `SKIP LOCKED`, random tokens, lease expiry and capped backoff; absent provider configuration does not mark jobs complete (`live-cleanup.ts:79–230`). Provider listing precedes the locked current-authority snapshot; host-generation mismatch prevents applying an old snapshot to a new room (`live-maintenance.ts:52–201`). Recent completed removals are rearmed to cover old still-valid join tokens (`live-cleanup.ts:245–270`). This is not a claim of instantaneous token revocation.
5. **Independent worker registration and bounded expiry exist.** Expiry is a separate priority page that does not wait for provider listing (`live-maintenance.ts:204–235`); three live jobs run on independent 15-second intervals without requiring storage deletion capability (`:296–339`). Cluster advisory locks and per-process overlap suppression are implemented (`maintenance-scheduler.ts:232–334`), with shutdown tied to API server closure (`server/_core/index.ts:657–662`).
6. **Scheduling lifecycle is materially improved.** Selected start matches actor, circle, title, cancellation/start state and the 24-hour linkage window under a row lock (`scheduled-streams.ts:187–241`). The real-HTTP/reduced-PG test source covers another actor, changed title, wrong scope, cancelled/missing selection and role revocation rollback (`tests/live-scheduling-postgres.e2e.ts:140–295`). Account/credential keys and lifecycle guards keep drafts/results from a replacement account (`scheduled-streams-panel.tsx:45–67, 126–169, 243–358`). The reminder is a single claimed best-effort attempt, not guaranteed delivery; UI says attempted (`:620–623`) and the push sender intentionally uses generic localized payloads (`push-notifications.ts:259–312`).

## Material findings

### LIVE-01 — A non-terminal live-list refetch error can end a healthy host broadcast

**Severity:** Medium. **Classification:** Source-confirmed defect; installed-query/helper seam reproduced synthetically. **Confidence:** High in source control flow; no full authenticated route/device reproduction.

**Trigger:** A host has successfully admitted/captured media, then `live.list` has a transport/refetch error while the room is still live. Native/fallback polling or a realtime-triggered refetch can supply the failed read. The current query uses `retry:false` (`hooks/server/use-live-stream-list.ts:11–21`).

**Evidence:** The room's only stream lookup is a row in the broad list (`app/live/[id].tsx:139–145`). `resolveFnd001QueryDisplayState` chooses error before retained content (`lib/fnd001-query-display-state.ts:24–28`). That branch renders an error instead of the subtree containing `LiveMedia` (`app/live/[id].tsx:454–480`). Adapter unmount calls `session.stop()` (`live-media.web.tsx:219–224`; `live-media.native.tsx:391–401`). Stop drains and releases; a host with an owned generation dispatches end (`live-media-session.ts:1165–1185, 1204–1218`; `live-media-core.ts:351–359`). The server accepts a current host generation and commits ending (`live-service-locks.ts:307–357`).

The installed React Query check confirmed retained stream `7`, `isError:true`, `isLoading:false`, and display `error`. The existing established-media warning countermeasure (`live-media-core.ts:162–178`; `tests/live-recovery.test.ts:82–124`) applies inside the transport, not to the enclosing list branch. Generation CAS correctly blocks stale cleanup, but this unmount owns the current generation, so it does not prevent this end. The earlier repository audit's MSG-01 described this family of issue; this finding independently confirms it remains in the current source, not that it was newly introduced by design work.

**Impact:** A transient metadata read can stop the live moment for every viewer; a viewer also loses media unnecessarily. Separately, the broad list's newest-100 cap (`live-handlers-lifecycle.ts:115–120`) means absence from that list is not necessarily proof that a particular session ended; no actual traffic-volume occurrence is asserted.

**Recommendation:** Give the live route a target-specific, currently authorized session query and keep an admitted transport mounted through non-terminal metadata transport errors with an inline warning/retry. Do not indiscriminately preserve protected stale data: explicit current authorization/liveness denial, credential change, takedown or authoritative end must still stop media. Add a mounted-route test with an active host, retained data and failed refetch asserting zero `live.end` calls, followed by explicit denial/end asserting teardown.

### LIVE-02 — Native SFU terminal background handling retains its audio-session lease

**Severity:** Medium. **Classification:** Reproduced synthetic defect in source lifecycle; not native hardware proof. **Confidence:** High for missing release; platform-specific audio consequences remain unobserved.

**Trigger:** A native SFU participant has acquired `AudioSession`, then the app becomes inactive/background while the same adapter remains mounted. A failed SFU setup after acquisition is another affected release path worth including in the repair tests.

**Evidence:** SFU loading acquires the owned audio lease (`live-media.native.tsx:255–279`). Native AppState routes inactive/background to shared termination (`:329–348`). Shared terminal handling stops transports/tracks and sends exact-generation end/leave (`live-media-session.ts:329–351, 866–889`), but neither the shared stop path nor the native `showRemoteTracks(null)` releases audio. The only normal audio release is in effect cleanup, after `session.stop()` (`live-media.native.tsx:391–400`). The route deliberately remains mounted to display an error/rejoin action (`app/live/[id].tsx:480–550`).

The actual source-transpiled native adapter, shared session and audio coordinator, with mocked hooks/AppState/Room/native modules, produced:

```text
AFTER_BACKGROUND {audioStart:1,audioStop:0,disconnect:1,leave:1,trackStop:0}
AFTER_UNMOUNT    {audioStart:1,audioStop:1,disconnect:1,leave:1,trackStop:0}
```

This was a **viewer fixture**: zero `trackStop` is expected because it never captured local tracks. It does not establish continued microphone capture. The coordinator's protection against old cleanup stopping a replacement is sound (`lib/live-audio-session.ts:6–31`; `tests/live-ui-integration.test.ts:104–144`); the adapter simply does not invoke its release on this terminal path. Existing capture/cleanup tests verify other teardown layers (`tests/capture-lifecycle.test.ts:45–148`; `tests/live-sfu-cleanup.test.ts:81–144`) and all 13 narrow cases passed.

**Impact:** The logically ended native SFU session retains an OS audio-session resource until navigation/unmount or a keyed retry. Depending on the actual platform/runtime, that can retain call-audio routing/focus or interfere with other audio; those device effects were not measured. Camera/microphone track stoppage and generation cleanup remain separate, implemented safeguards.

**Recommendation:** Add an idempotent adapter-owned terminal/disposal hook that drains and releases the exact audio lease on terminal stop and failed setup, including a lease whose asynchronous start resolves late. Reuse the serialized coordinator so old cleanup cannot stop replacement audio; do not wait for API/provider cleanup before initiating local disposal. Test background/inactive while mounted, delayed start, connect failure and account replacement, then verify physical-device routing/focus and release.

### LIVE-03 — Real native/provider/cross-network acceptance remains open

**Severity:** Medium. **Classification:** Validation gap, already acknowledged. **Confidence:** High in the evidence boundary; not evidence that deployment is broken.

**Trigger/impact:** Before treating Live as release-ready on actual iOS/Android or an activated TURN/SFU environment, mock contracts and unsigned JS exports do not establish permission prompts, media forwarding, provider disconnection latency, blocked-UDP TCP/TLS fallback, Wi-Fi/cellular recovery, native audio behavior or real push receipt.

**Evidence:** `docs/live-provider-network-acceptance.md:1–15, 17–33` explicitly distinguishes synthetic checks and seven pending provider/network scenarios. `native-e2e/live-device-evidence.md:1–21, 23–37` requires physical builds and authenticated fixture accounts. The source's native Expo Go guard avoids joining/publishing (`live-media.native.tsx:227–249`). The retained design outcome also keeps native/provider/release gates open (`Circles-design-implementation-outcome.md:85–91`). Existing PG cleanup tests use provider doubles (`tests/live-cleanup-postgres.e2e.ts:307–448`); they are not LiveKit execution.

**Recommendation:** After owner authorization and the two lifecycle repairs, execute the existing isolated evidence procedures on exact-source builds. Preserve the scenario budgets as proposed acceptance targets, not outage guarantees. Include actual relay-selected media, two credential-refresh periods, exact-generation revoke/replacement, independent heartbeat loss, provider failure/recovery and physical audio teardown. No new production fixture, bypass, admin reconstruction or provider activation was attempted here.

## Useful new enhancements

Effort letters are relative engineering judgments, not cost or delivery promises. Metrics below are proposed evaluation criteria, not observed product results.

### 1. Circle event board with private, opt-in “Remind me” — M

**Current baseline:** Hosts alone can list their schedules; circle scope, exact start linkage and a claimed host reminder already exist (`live-router.ts:193–206`; `scheduled-streams.ts:101–179`; `scheduled-streams-panel.tsx:577–657`).

**Exact new delta/user benefit:** Add a bounded audience-visible upcoming-events query for eligible circle members and an explicit per-account reminder subscription. Show title/start/status on circle home with a user-initiated open action; RSVP interest is not a reserved media slot. Members can plan attendance without the host reposting timing information.

**Dependencies:** Additive event-subscription schema and exact health/recovery updates; current circle/user visibility predicates; cancel/start status propagation; existing push preferences and worker claim/outbox semantics. Keep one host/four P2P viewers unchanged and explain full-room behavior.

**Privacy/age/account safeguards:** Private-circle/age eligibility must be checked both when displaying and before reminder delivery; revoke subscriptions after block, removal, suspension, graduation or account deletion. No public attendee roster or auto-join. Keep lock-screen pushes generic and account-affine; tapping must reauthorize.

**Proposed metric:** In an isolated eligibility matrix, 100% of cancelled/revoked/foreign-space events suppress reminder/open access; measure eligible users' successful schedule-to-event lookup completion and reminder opt-out success.

### 2. Edit/reschedule with an explicit local date/time picker — M

**Current baseline:** Five relative presets and exact timezone previews exist, as do refresh/ambiguous-write recovery and cancel confirmation; no update procedure exists (`stream-schedule-options.ts:28–91`; `live-router.ts:193–206`; `scheduled-streams-panel.tsx:243–358, 518–575`).

**Exact new delta/user benefit:** Add host-only desired-state title/start updates for an unstarted, uncancelled plan and a calendar/clock entry within the existing five-minute/30-day window. Show timezone/DST resolution and require confirmation before applying a change. This accommodates a chosen meeting time without cancel/recreate losing the plan's identity.

**Dependencies:** Shared version/updated-at contract; serialized schedule update versus cancel/start; reminder re-arming rules; accessible cross-platform picker and stale-version conflict UI; migration/health/recovery inventory updates. If audience reminders are added, update notices must obey opt-in preferences.

**Privacy/age/account safeguards:** Identity from current context; actor/credential-scoped drafts; same-circle membership recheck; no silent audience transfer; reject changes after start/cancellation. Never auto-publish at the scheduled time.

**Proposed metric:** Fixture DST/timezone round-trips match the confirmed instant; racing edit/cancel/start has exactly one accepted current state; users can change an eligible event with no duplicate plan/reminder attempt.

### 3. Opt-in live captions with no automatic transcript retention — L

**Current baseline:** Video/audio and live chat/status announcements exist, but no live speech-caption track/DTO is implemented. SFU viewers cannot publish data (`livekit-config.ts:285–297`); the room wrapper only handles host video/audio (`live-sfu-room.ts:195–223`).

**Exact new delta/user benefit:** Let the host explicitly enable speech captions, and let viewers show/hide a readable, scalable caption panel with language/quality labeling. Captions make the single-host moment useful for deaf/hard-of-hearing participants and people who cannot hear audio clearly. This is separate from ordinary post-caption disclosure already delivered elsewhere.

**Dependencies:** Evaluate local recognition versus an explicitly approved speech processor; host-generation-bound bounded caption DTOs; authorized delivery through Circles rather than enabling unrestricted provider data publication; native/browser recognition support, localization and accessibility testing. Recording/archive is a separate future consent decision, not part of this feature.

**Privacy/age/account safeguards:** Explicit host notice/consent before any speech processing; same private-circle/age authorization as live media; no captions in discovery/push logs; bounded transient buffers erased on end, revocation and account switch. No automatic retained transcript or viewer microphone permission.

**Proposed metric:** With consenting synthetic speech fixtures, measure word accuracy and caption delay against a declared language-specific acceptance target; require zero caption delivery after current-authority denial and full deletion of transient buffers on teardown.

### 4. Explicit viewer “Audio only / Save data” mode — M

**Current baseline:** Host P2P adaptive video parameters and SFU adaptive streaming/dynacast already exist (`live-media-session.ts:93–140`; `live-sfu-room.ts:146–163`). Capture still requests camera+microphone; SFU viewer readiness specifically waits for video (`live-media-session.ts:898–919`).

**Exact new delta/user benefit:** Add a viewer-only preference that actually stops receiving video while keeping authorized host audio and chat available. Explain the mode and allow an explicit return to video. This improves participation on expensive/weak connections without pretending existing adaptive bitrate is new.

**Dependencies:** SFU selective video subscription; host-authorized P2P per-viewer renegotiation; audio-mode readiness/status semantics, volume/accessibility controls and teardown tests. Apply LIVE-02's native audio ownership fix first.

**Privacy/age/account safeguards:** Viewer remains subscribe-only with no capture/publish privilege; current generations and circle/age/account fences unchanged. Audio-only must not bypass end/revocation or background-stop policy. Do not change the four-viewer cap or expose who is listening.

**Proposed metric:** On the same controlled media fixture, audio-only receives zero steady-state video bytes and fewer total received bytes than video mode, with uninterrupted authorized audio; revocation/end still stop playback and release native audio.

## Fresh checks and limits

All successful executions used the credential-free live-owned wrapper through `bash`, Node 22.23.4, read-only shared dependencies, and cache paths under `checks/live`.

1. `bash <audit-workspace>/run-isolated-check.sh live node <audit-workspace>/checks/live/native-audio-check.cjs` — **exit 0**. Source-transpiled native adapter/shared session/audio coordinator reproduced retained audio ownership after background and release after unmount. Mock React hooks, native modules, Room and API; no network/device. All timers and effect cleanup closed in `finally`.
2. `bash <audit-workspace>/run-isolated-check.sh live node node_modules/vitest/vitest.mjs run --config <audit-workspace>/checks/live/narrow.config.mjs` — **3 files / 13 tests passed**, zero skips/failures: capture lifecycle 4, live UI integration 7, SFU cleanup 2. No PostgreSQL global setup, real provider or native runtime.
3. `bash <audit-workspace>/run-isolated-check.sh live node <audit-workspace>/checks/live/list-refetch-check.cjs` — **exit 0**. Installed QueryObserver plus the actual source display helper confirmed retained live data with error branch selection. Query subscription, observer and client were disposed. Full route teardown/end is source-traced, not rendered by this check.

Initial harness-only failures are retained honestly: direct wrapper execution refused with exit 126 because it is not executable; invoking through `bash` resolved that without changing permissions. Two synthetic loader setup runs exited 1 (missing TypeScript filename caused generic-as-JSX parsing; unrelated theme dependency resolution). The audit harness was corrected in its owned cache only; these were not app test failures.

`git rev-parse HEAD` matched the required commit, final `git status --short` was empty, and a final process inspection found no owned finite-check process. No fixture database or persistent service was started. Other tests cited above were **read**, not freshly rerun. The 5 December outcome's 3,896 strict cases, 14 scheduling HTTP/PG cases and unsigned exports remain attributed historical evidence and are not counted as today's results. Historical pre-step CI failure and unavailable original private admin/provider/cron lineage were not recast as new bugs.

No external research was needed: this report makes source/evidence-bound claims and product recommendations only. External citation list is intentionally empty; provider/standards references embedded in retained repository documents were not independently reverified here.
